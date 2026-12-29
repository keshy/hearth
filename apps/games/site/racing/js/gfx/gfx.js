// The renderer: linear light in half floats, bloom, a filmic finish, and haze
// that thickens low down and glows toward the sun.

import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

// ---- haze, on every material ----

THREE.ShaderChunk.fog_pars_vertex = "varying vec3 vHaze;";
THREE.ShaderChunk.fog_vertex = "vHaze = mvPosition.xyz * mat3( viewMatrix );";
THREE.ShaderChunk.fog_pars_fragment = `varying vec3 vHaze;
uniform vec3 hzCol, hzSun, hzDir; uniform vec4 hzP;
vec3 hazeColour( vec3 d ) { float s = max( dot( d, hzDir ), 0.0 ); return mix( hzCol, hzSun, 0.75 * pow( s, 5.0 ) + 0.25 * pow( s, 40.0 ) ); }
vec3 hazeAmount( vec3 v ) {
  float d = length( v ), k = v.y / hzP.y, a = abs( k ) < 1e-3 ? 1.0 : ( 1.0 - exp( - k ) ) / k;
  float t = hzP.x * d * exp( - max( cameraPosition.y - hzP.z, 0.0 ) / hzP.y ) * a;
  return 1.0 - exp( - t * vec3( 0.86, 1.0, 1.2 ) );
}`;
THREE.ShaderChunk.fog_fragment = `gl_FragColor.rgb = mix( gl_FragColor.rgb, hazeColour( normalize( vHaze ) ), hazeAmount( vHaze ) );`;

export const haze = {
  hzCol: { value: new THREE.Color() }, hzSun: { value: new THREE.Color() }, hzDir: { value: new THREE.Vector3(0, 1, 0) },
  hzP: { value: new THREE.Vector4(0, 400, 0, 0) },
};
export const clock = { value: 0 };

// Every material goes through here so it knows about the haze (and so a patch
// to its shader can be named, which three needs to tell variants apart).
export function mat(m, patch, key = "") {
  m.fog = false;
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, haze, { uTime: clock }); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uTime;"); patch?.(s); };
  m.customProgramCacheKey = () => key || (patch ? patch.toString().length + "" : "plain");
  return m;
}

export const HAZE_V = "varying vec3 vHaze;";

const fsV = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";
const pass = (uniforms, frag) => new THREE.ShaderMaterial({ uniforms, vertexShader: fsV, fragmentShader: "varying vec2 vUv;\n" + frag, depthTest: false, depthWrite: false });

export const QUALITY = {
  low: { px: 1, msaa: 0, shadow: 1024, cube: 0, grass: 0, trees: 700, rate: 1, bloom: true },
  medium: { px: 1.25, msaa: 2, shadow: 2048, cube: 128, grass: 0.5, trees: 1300, rate: 1, bloom: true },
  high: { px: 1.6, msaa: 4, shadow: 4096, cube: 256, grass: 1, trees: 2200, rate: 2, bloom: true },
  ultra: { px: 2, msaa: 4, shadow: 4096, cube: 512, grass: 1.6, trees: 3200, rate: 2, bloom: true },
};

export class Gfx {
  constructor(canvas, quality = "high") {
    this.canvas = canvas;
    const r = (this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false }));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    this.cam = new THREE.PerspectiveCamera(60, 1, 0.12, 42000);
    this.fs = new THREE.Scene();
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.fs.add(this.quad);
    this.ortho = new THREE.Camera();
    this.exposure = 0.7; this.blur = 0; this.fade = 1; this.flash = 0; this.sat = 1.06;
    this.tex = new THREE.TextureLoader();
    this.pmrem = new THREE.PMREMGenerator(r);
    this.down = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, `uniform sampler2D t; uniform vec2 px; uniform float first;
      vec3 s(vec2 o){ vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(60.0)); return first > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12) : c; }
      void main(){ vec3 a = s(vec2(0)) * 0.25 + (s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1))) * 0.125 + (s(vec2(-2,0)) + s(vec2(2,0)) + s(vec2(0,-2)) + s(vec2(0,2))) * 0.0625;
      if (first > 0.5) { float l = dot(a, vec3(.25,.6,.15)); a *= smoothstep(0.7, 2.6, l * first); }
      gl_FragColor = vec4(a, 1.0); }`);
    this.up = pass({ t: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, `uniform sampler2D t; uniform vec2 px; uniform float k;
      void main(){ vec3 a = vec3(0); for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) a += texture2D(t, vUv + vec2(i, j) * px).rgb * (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0); gl_FragColor = vec4(a / 16.0 * k, 1.0); }`);
    this.up.blending = THREE.AdditiveBlending; this.up.transparent = true;
    this.end = pass({ t: { value: null }, b: { value: null }, ex: { value: 1 }, blur: { value: 0 }, fade: { value: 1 }, flash: { value: 0 }, time: clock, sat: { value: 1 }, asp: { value: 1 }, warm: { value: new THREE.Color(1, 1, 1) } }, `
      uniform sampler2D t, b; uniform float ex, blur, fade, flash, time, sat, asp; uniform vec3 warm;
      float n(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
      vec3 aces(vec3 c){ // Stephen Hill's fit
        const mat3 A = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777), B = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
        c = A * c; c = (c * (c + 0.0245786) - 0.000090537) / (c * (0.983729 * c + 0.4329510) + 0.238081); return clamp(B * c, 0.0, 1.0); }
      void main(){
        vec2 d = vUv - vec2(0.5, 0.47); float r = length(d * vec2(asp, 1.0)) ;
        vec3 c = texture2D(t, vUv).rgb;
        if (blur > 0.001) { float k = blur * smoothstep(0.22, 0.95, r), j = n(gl_FragCoord.xy); vec3 a = vec3(0); for (int i = 0; i < 9; i++) a += min(texture2D(t, vUv - d * k * (float(i) + j) / 9.0).rgb, vec3(12.0)); c = mix(c, a / 9.0, smoothstep(0.0, 0.02, k)); }
        c += texture2D(b, vUv).rgb;
        c *= ex * warm; c *= 1.0 - 0.42 * smoothstep(0.45, 1.25, r);
        c = aces(c * 1.65);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, sat);
        c = mix(vec3(1.0), c, 1.0 - flash) * fade;
        c = mix(12.92 * c, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        gl_FragColor = vec4(c + (n(gl_FragCoord.xy + 3.0) - 0.5) * 0.012, 1.0); }`);
    this.setQuality(quality);
    addEventListener("resize", (this.onResize = () => this.resize()));
  }

  setQuality(q) {
    this.quality = q; this.q = QUALITY[q];
    this.scale = 1;
    this.resize();
  }

  // Sharpness gives way first when a device can't keep up.
  setScale(s) { if (Math.abs(s - this.scale) > 0.02) { this.scale = s; this.resize(); } }

  resize() {
    const w = innerWidth, h = innerHeight, r = this.r, p = Math.min(devicePixelRatio || 1, this.q.px) * this.scale;
    r.setPixelRatio(p); r.setSize(w, h, false);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const W = Math.max(2, Math.round(w * p)), H = Math.max(2, Math.round(h * p));
    this.rt?.dispose(); this.mips?.forEach((m) => m.dispose());
    this.rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: this.q.msaa, depthBuffer: true });
    this.mips = [];
    for (let i = 1, a = W >> 1, b = H >> 1; i <= 6 && b > 8; i++, a >>= 1, b >>= 1) this.mips.push(new THREE.WebGLRenderTarget(a, b, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.W = W; this.H = H;
    this.end.uniforms.asp.value = w / h;
  }

  blit(m, to) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.fs, this.ortho); }

  render(scene, cam = this.cam) {
    const r = this.r;
    r.info.reset();
    r.setRenderTarget(this.rt); r.clear(); r.render(scene, cam);
    let src = this.rt, i = 0;
    for (const m of this.mips) {
      this.down.uniforms.t.value = src.texture; this.down.uniforms.px.value.set(1 / src.width, 1 / src.height); this.down.uniforms.first.value = i++ ? 0 : Math.max(0.51, this.exposure * 1.4);
      this.blit(this.down, m); src = m;
    }
    r.autoClear = false;
    for (let k = this.mips.length - 1; k > 0; k--) {
      const s = this.mips[k]; this.up.uniforms.t.value = s.texture; this.up.uniforms.px.value.set(1 / s.width, 1 / s.height); this.up.uniforms.k.value = 0.72;
      this.blit(this.up, this.mips[k - 1]);
    }
    r.autoClear = true;
    const u = this.end.uniforms; u.t.value = this.rt.texture; u.b.value = this.mips[0].texture; u.ex.value = this.exposure; u.blur.value = this.blur; u.fade.value = this.fade; u.flash.value = this.flash; u.sat.value = this.sat;
    this.blit(this.end, null);
  }

  load(url, { srgb = true, repeat = true, aniso = 8, flip = true } = {}) {
    return this.tex.loadAsync(url).then((t) => {
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(aniso, this.r.capabilities.getMaxAnisotropy()); t.flipY = flip;
      return t;
    });
  }

  // Light from a small sky picture. ground: what the lower half should be
  // instead (sky pictures only have more sky down there).
  async light(url, ground) {
    const t = await new HDRLoader().setDataType(THREE.FloatType).loadAsync(url);
    if (ground) {
      const { data, width: w, height: h } = t.image;
      let r = 0, g = 0, b = 0, n = 0;
      for (let y = 0; y < h / 2; y++) for (let x = 0; x < w; x += 4) { const i = (y * w + x) * 4, k = Math.sin(((h / 2 - y) / h) * Math.PI); r += data[i] * k; g += data[i + 1] * k; b += data[i + 2] * k; n += k; }
      for (let y = h >> 1; y < h; y++) { const k = Math.min(1, (y - h / 2) / (h * 0.03)); for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; data[i] += ((r / n) * ground[0] - data[i]) * k; data[i + 1] += ((g / n) * ground[1] - data[i + 1]) * k; data[i + 2] += ((b / n) * ground[2] - data[i + 2]) * k; } }
    }
    t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true;
    const e = this.pmrem.fromEquirectangular(t); t.dispose();
    return e;
  }
}

// Frees everything under o from the graphics card.
export function dispose(o) {
  o.traverse((m) => {
    m.geometry?.dispose(); m.dispose?.();
    for (const k of [m.material, m.customDepthMaterial].flat()) if (k) { for (const v of Object.values(k)) if (v?.isTexture && !v.userData.keep) v.dispose(); k.dispose(); }
  });
}

// A picture drawn in code.
export function drawn(w, h, fn, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; fn(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  return t;
}
