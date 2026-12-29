// What a car looks like: lacquered metallic paint that mirrors the world
// around it, glass, lit lamps, turning wheels.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mat, drawn } from "./gfx.js";
import { BodyDamage } from "./body-damage.js";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map();
const once = (k, f) => { if (!cache.has(k)) cache.set(k, f().catch((e) => { cache.delete(k); throw e; })); return cache.get(k); };

export const carGeo = (id, base = "./") => once("geo:" + id, async () => (await fetch(`${base}cars/${id}.json`)).json());
export const carModel = (id, lo, base = "./") => once((lo ? "lo:" : "hi:") + id, async () => (await loader.loadAsync(`${base}cars/${id}${lo ? ".lo" : ""}.glb`)).scene);

// The live reflection: a small cube camera's view of the world round the car.
export const mirror = { cube: { value: null }, on: { value: 0 }, boost: { value: 1 } };

function shine(m, key, amount = 1) {
  return mat(m, (s) => {
    s.uniforms.liveCube = mirror.cube; s.uniforms.liveOn = mirror.on; s.uniforms.liveK = { value: amount }; s.uniforms.liveB = mirror.boost;
    if (m.userData.paint) s.uniforms.flake = { value: 1 };
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      uniform samplerCube liveCube; uniform float liveOn, liveK, liveB; varying vec3 vObj;
      vec3 live( vec3 v, vec3 n, float rough, vec3 other ) { if ( liveOn < 0.5 ) return other; vec3 r = inverseTransformDirection( reflect( -v, n ), viewMatrix ); return mix( other, textureLod( liveCube, vec3( -r.x, r.yz ), rough * 7.0 ).rgb * liveB, liveK ); }
      float hf( vec3 p ) { return fract( sin( dot( p, vec3( 12.9898, 78.233, 45.164 ) ) ) * 43758.5453 ); }`);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vObj;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvObj = position;");
    let maps = THREE.ShaderChunk.lights_fragment_maps;
    maps = maps.replace("radiance += iblRadiance;", "radiance += live( geometryViewDir, geometryNormal, material.roughness, iblRadiance );")
      .replace("clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );", "clearcoatRadiance += live( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness, getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) );");
    s.fragmentShader = s.fragmentShader.replace("#include <lights_fragment_maps>", maps);
    if (m.userData.paint) s.fragmentShader = s.fragmentShader.replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      { float d = length( vHaze ); vec3 c = floor( vObj * 700.0 ); vec3 f = vec3( hf( c ), hf( c + 7.0 ), hf( c + 13.0 ) ) - 0.5; normal = normalize( normal + f * 0.10 * ( 1.0 - smoothstep( 1.2, 7.0, d ) ) ); }`);
  }, "car:" + key + (m.userData.paint ? ":p" : ""));
}

function makeMat(name, src, o) {
  const [kind] = name.split(":"), map = src.map || null, P = THREE.MeshPhysicalMaterial, S = THREE.MeshStandardMaterial;
  const c = src.color || new THREE.Color(1, 1, 1);
  if (map) map.anisotropy = 8;
  switch (kind) {
    case "paint": {
      const m = new P({ color: o.paint && !map ? o.paint : map ? 0xffffff : c, map, metalness: map ? 0.1 : 0.42, roughness: map ? 0.5 : 0.36, clearcoat: 1, clearcoatRoughness: 0.025, envMapIntensity: 1 });
      if (!map) { const l = m.color.getHSL({}).l; if (l > 0.75) { m.metalness = 0.05; m.roughness = 0.45; } m.userData.paint = 1; }
      return shine(m, map ? "pm" : "p");
    }
    case "glass": return shine(new P({ color: 0x0a0d10, metalness: 0, roughness: 0.03, transparent: true, opacity: 0.66, envMapIntensity: 1.1, specularIntensity: 1, depthWrite: true }), "g");
    case "lens": return shine(new P({ color: 0xffffff, roughness: 0.02, transparent: true, opacity: 0.17, envMapIntensity: 1.2, depthWrite: false }), "g");
    case "headlight": { const m = shine(new S({ color: map ? 0xffffff : 0xdfe4ea, map, metalness: 0.7, roughness: 0.12, emissive: 0xdfeaff, emissiveIntensity: 0 }), "s"); return m; }
    case "taillight": return shine(new S({ color: map ? 0xffffff : 0x8a0508, map, metalness: 0.1, roughness: 0.14, emissive: 0xff0402, emissiveIntensity: 0.05 }), "s");
    case "indicator": return shine(new S({ color: 0xd8700c, metalness: 0.1, roughness: 0.2, emissive: 0xff7a00, emissiveIntensity: 0 }), "s");
    case "rim": { const b = c.r + c.g + c.b; return shine(new S({ color: map ? 0xffffff : b > 1.4 ? 0x9da2a8 : c, map, metalness: map ? 0.4 : 0.92, roughness: 0.26 }), "s"); }
    case "chrome": return shine(new S({ color: 0xd9dcdf, metalness: 1, roughness: 0.09 }), "s");
    case "gloss": return shine(new P({ color: map ? 0xffffff : 0x08090a, map, metalness: 0, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.05 }), "p");
    case "carbon": return shine(new P({ color: 0x101214, metalness: 0.3, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }), "p");
    case "tyre": return shine(new S({ color: map ? 0xb5b5b5 : 0x111213, map, metalness: 0, roughness: 0.82 }), "s", 0);
    case "disc": return shine(new S({ color: 0x84888c, metalness: 0.95, roughness: 0.34 }), "s");
    case "caliper": return shine(new S({ color: map ? 0xffffff : c.r > c.g * 1.5 ? c : 0xb01016, map, metalness: 0.2, roughness: 0.35 }), "s");
    case "interior": return shine(new S({ color: map ? 0xffffff : c.clone().multiplyScalar(0.5), map, metalness: 0, roughness: 0.85, envMapIntensity: 0.45 }), "s", 0);
    default: return shine(new S({ color: map ? 0xffffff : c.r + c.g + c.b > 1.2 ? 0x202224 : c.clone().multiplyScalar(0.7), map, metalness: 0.1, roughness: 0.65 }), "s", 0.4);
  }
}

let blob = null;
const shadowTex = () => blob || (blob = drawn(96, 160, (c, w, h) => { // dark right under the sills, soft past them
  const d = c.createImageData(w, h); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = Math.abs((i + 0.5) / w - 0.5) * 2 * 1.4, y = Math.abs((j + 0.5) / h - 0.5) * 2 * 1.18 * 2.35, qx = Math.max(0, x - 0.72), qy = Math.max(0, y - 2.02), e = Math.hypot(qx, qy) / 0.66, k = Math.max(0, 1 - e); d.data[(j * w + i) * 4 + 3] = 255 * k * k * (3 - 2 * k); } c.putImageData(d, 0, 0);
}), (blob.userData.keep = true), blob);

// Some models use one lamp material front and back, or plain window glass over
// the lamps. Sort triangles by where they sit: ends(m, side) gives one geometry
// per answer of side(y, z) (0 leave alone, 1 front, 2 back).
function ends(m, side) {
  if (m.userData.ends) return m.userData.ends;
  const g = m.geometry, p = g.attributes.position, n = g.index ? g.index.count : p.count, at = (i) => (g.index ? g.index.getX(i) : i), v = new THREE.Vector3(), out = [[], [], []];
  for (let i = 0; i < n; i += 3) { let y = 0, z = 0; const t = [at(i), at(i + 1), at(i + 2)]; for (const k of t) { v.fromBufferAttribute(p, k).applyMatrix4(m.matrixWorld); y += v.y / 3; z += v.z / 3; } out[side(y, z)].push(...t); }
  return (m.userData.ends = out.map((ix) => { if (!ix.length) return null; const o = new THREE.BufferGeometry(); for (const k in g.attributes) o.setAttribute(k, g.attributes[k]); o.setIndex(ix); o.boundingSphere = g.boundingSphere; return o; }));
}

export class CarView {
  constructor(spec, geo, paint, { damage = false } = {}) {
    this.spec = spec; this.geo = geo; this.paint = paint || spec.paint;
    this.bodyDamage = damage ? new BodyDamage(geo) : null;
    this.g = new THREE.Group(); this.g.rotation.order = "YXZ";
    this.sets = {};
    this.brake = 0; this.beam = 0;
    const s = new THREE.Mesh(new THREE.PlaneGeometry((geo.hi[0] - geo.lo[0]) * 1.4, (geo.hi[2] - geo.lo[2]) * 1.18), mat(new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, opacity: 0.88, depthWrite: false, color: 0, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -20 }), null, "blob"));
    s.rotation.x = -Math.PI / 2; s.position.set(0, 0.03, (geo.hi[2] + geo.lo[2]) / 2); s.renderOrder = 1; this.blob = s; this.g.add(s);
  }

  // Builds the detailed (or light) version from its model file.
  async load(lo, base = "./") {
    const src = await carModel(this.spec.id, lo, base);
    if (this.sets[lo ? "lo" : "hi"]) return;
    const set = { root: new THREE.Group(), wheels: [], hubs: [], mats: new Map(), depth: [] };
    const W = {};
    for (const k of ["fl", "fr", "rl", "rr"]) {
      const [x, y, z] = this.geo.wheels[k], h = new THREE.Group(), w = new THREE.Group(); h.position.set(x, y, z); h.add(w); set.root.add(h); W[k] = [h, w]; set.hubs.push(h); set.wheels.push(w);
    }
    const add = (m, part, key, geo) => {
      const q = part.match(/^(wheel|hub)_(\w\w)/);
      const panels = q ? null : this.bodyDamage;
      // Each mesh has its own glTF quantisation transform. Keep a separate
      // material uniform for it while sharing the compiled shader program.
      const matKey = panels ? `${key}:${m.id}` : key;
      let mt = set.mats.get(matKey);
      if (!mt) set.mats.set(matKey, (mt = makeMat(key, m.material, { paint: this.paint })));
      const o = new THREE.Mesh(geo, mt); o.applyMatrix4(m.matrixWorld); o.castShadow = !/glass|lens/.test(key); o.receiveShadow = true;
      if (/^(glass|lens)/.test(key)) o.renderOrder = key.startsWith("lens") ? 4 : 3;
      if (panels) {
        const wear = !/^(glass|lens|headlight|taillight|indicator|interior)/.test(key);
        const depth = panels.attach(o, wear);
        if (depth) set.depth.push(depth);
      }
      if (q) (q[1] === "wheel" ? W[q[2]][1] : W[q[2]][0]).add(o); else set.root.add(o);
    };
    src.updateMatrixWorld(true);
    src.traverse((m) => {
      if (!m.isMesh) return;
      const nm = (m.name.includes("|") ? m.name : m.parent.name) || "body", part = nm.split("|")[0], key = m.material.name;
      const body = part === "body" || !/^(wheel|hub)/.test(part), { lo: L, hi: H } = this.geo;
      if (/^(head|tail)light/.test(key)) { const t = key[0] === "t", [o, f, r] = ends(m, (y, z) => (z < 0 ? 2 : t && y < 0.5 ? 0 : 1)); if (o) add(m, part, "gloss:000000", o); if (r) add(m, part, t ? key : "taillight:" + key, r); if (f) add(m, part, t ? "headlight:" + key : key, f); }
      else if (key.startsWith("glass") && body) { const [w, f, r] = ends(m, (y, z) => (y > Math.max(0.9, H[1] * 0.64) || this.spec.id === "punto" ? 0 : z > H[2] - 0.95 ? 1 : z < L[2] + 0.55 ? 2 : 0)); if (w) add(m, part, key, w); if (f) add(m, part, "lens", f); if (r) add(m, part, "taillight:glass", r); }
      else add(m, part, key, m.geometry);
    });
    set.root.visible = false; this.g.add(set.root); this.sets[lo ? "lo" : "hi"] = set;
    this.show(this.which || (lo ? "lo" : "hi"));
  }

  show(w) {
    this.which = w; const s = this.sets[w] || this.sets.hi || this.sets.lo;
    for (const k in this.sets) this.sets[k].root.visible = this.sets[k] === s;
    this.set = s;
  }

  recolour(c) { this.paint = c; for (const s of Object.values(this.sets)) for (const [k, m] of s.mats) if (k.startsWith("paint") && !m.map) { m.color.set(c); const l = m.color.getHSL({}).l; m.metalness = l > 0.75 ? 0.05 : 0.42; m.roughness = l > 0.75 ? 0.45 : 0.36; } }

  setDamage(values) { this.bodyDamage?.set(values); }

  // steer in radians (+ left), spin per wheel, lift per wheel (suspension).
  pose(steer, spin, lift) {
    const s = this.set; if (!s) return;
    for (let i = 0; i < 4; i++) {
      const k = ["fl", "fr", "rl", "rr"][i]; s.hubs[i].position.y = this.geo.wheels[k][1] + (lift ? lift[i] : 0);
      s.hubs[i].rotation.y = i < 2 ? steer : 0; s.wheels[i].rotation.x = spin[i] % 6.28318;
    }
  }

  lamps(brake, beam, rev = 0, k = 1) {
    if (brake === this.brake && beam === this.beam && this.lk === k) return; this.brake = brake; this.beam = beam; this.lk = k;
    for (const s of Object.values(this.sets)) for (const [n, m] of s.mats) {
      if (n.startsWith("taillight")) m.emissiveIntensity = (brake ? 2.6 : beam ? 0.8 : 0.05) * k;
      if (n.startsWith("headlight")) m.emissiveIntensity = (beam ? 7 : 0) * k;
    }
  }

  dispose() {
    for (const s of Object.values(this.sets)) {
      for (const m of s.mats.values()) m.dispose();
      for (const m of s.depth) m.dispose();
    }
    this.g.removeFromParent();
  }
}

export class Mirror {
  constructor(gfx, size) {
    this.gfx = gfx; this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.cam = new THREE.CubeCamera(0.4, 9000, this.rt); this.face = 0; this.first = true;
    this.blank = new THREE.WebGLCubeRenderTarget(1); mirror.cube.value = this.rt.texture;
  }
  // One side of the cube a frame is plenty at speed.
  update(scene, pos, hide, faces = 1) {
    const r = this.gfx.r, c = this.cam, was = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    // Other cars can't mirror the picture while it's being painted.
    mirror.cube.value = this.blank.texture; mirror.on.value = 0; const seen = hide.map((h) => h.visible); for (const h of hide) h.visible = false;
    if (this.first) { c.update(r, scene); c.children; }
    c.position.copy(pos); c.updateMatrixWorld(true);
    if (c.coordinateSystem !== r.coordinateSystem) { c.coordinateSystem = r.coordinateSystem; c.updateCoordinateSystem(); }
    const n = this.first ? 6 : faces;
    for (let i = 0; i < n; i++) { this.rt.texture.generateMipmaps = i === n - 1; r.setRenderTarget(this.rt, this.face); r.clear(); r.render(scene, c.children[this.face]); this.face = (this.face + 1) % 6; }
    this.first = false; mirror.on.value = 1; mirror.cube.value = this.rt.texture;
    r.setRenderTarget(null); hide.forEach((h, i) => { h.visible = seen[i]; }); r.shadowMap.autoUpdate = was;
  }
  dispose() { this.rt.dispose(); this.blank.dispose(); mirror.on.value = 0; }
}
