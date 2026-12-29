// Smoke, dust, snow spray, sparks and the black lines tyres leave.

import * as THREE from "three";
import { mat, haze, drawn, clock } from "./gfx.js";

export class Smoke {
  constructor(max = 700) {
    this.n = max; this.i = 0; this.live = new Float32Array(max * 12); // x y z  vx vy vz  age life size grow | colour alpha
    const g = (this.geo = new THREE.InstancedBufferGeometry()), q = new THREE.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute("position", q.attributes.position); g.setAttribute("uv", q.attributes.uv);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage); this.b = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("iA", this.a); g.setAttribute("iB", this.b); g.instanceCount = 0;
    const tex = drawn(256, 256, (c) => {
      let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 90; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 74, R = 18 + r() * 34, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, gr = c.createRadialGradient(x, y, 0, x, y, R); gr.addColorStop(0, "rgba(255,255,255,.10)"); gr.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = gr; c.fillRect(0, 0, 256, 256); }
    });
    this.lit = { value: new THREE.Color(1, 1, 1) };
    this.m = new THREE.ShaderMaterial({ uniforms: { ...haze, t: { value: tex }, lit: this.lit }, transparent: true, depthWrite: false,
      vertexShader: "attribute vec4 iA, iB; varying vec2 u; varying vec4 c; varying vec3 vHaze; void main(){ float a = iB.w * 6.0 + iA.x; vec2 p = mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * iA.w; vec4 mvPosition = viewMatrix * vec4(iA.xyz, 1.0); mvPosition.xy += p; vHaze = mvPosition.xyz * mat3(viewMatrix); u = uv; c = iB; gl_Position = projectionMatrix * mvPosition; }",
      fragmentShader: THREE.ShaderChunk.fog_pars_fragment + "varying vec2 u; varying vec4 c; uniform sampler2D t; uniform vec3 lit; void main(){ float a = texture2D(t, u).a * c.w; if (a < 0.004) discard; gl_FragColor = vec4(c.rgb * lit, a); " + THREE.ShaderChunk.fog_fragment + " }" });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 8;
  }
  puff(x, y, z, vx, vy, vz, life, size, grow, col, alpha) {
    const o = this.i * 12, L = this.live; this.i = (this.i + 1) % this.n;
    L[o] = x; L[o + 1] = y; L[o + 2] = z; L[o + 3] = vx; L[o + 4] = vy; L[o + 5] = vz; L[o + 6] = 0; L[o + 7] = life; L[o + 8] = size; L[o + 9] = grow; L[o + 10] = col; L[o + 11] = alpha;
  }
  update(dt) {
    const L = this.live, A = this.a.array, B = this.b.array; let k = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * 12; if (L[o + 7] <= 0) continue; const t = (L[o + 6] += dt) / L[o + 7]; if (t >= 1) { L[o + 7] = 0; continue; }
      const dr = Math.exp(-dt * 1.6); L[o + 3] *= dr; L[o + 5] *= dr; L[o + 4] *= dr; L[o] += (L[o + 3] + 0.5) * dt; L[o + 1] += L[o + 4] * dt; L[o + 2] += (L[o + 5] + 0.3) * dt;
      A[k * 4] = L[o]; A[k * 4 + 1] = L[o + 1]; A[k * 4 + 2] = L[o + 2]; A[k * 4 + 3] = L[o + 8] + L[o + 9] * Math.sqrt(t);
      const c = L[o + 10]; B[k * 4] = ((c >> 16) & 255) / 255; B[k * 4 + 1] = ((c >> 8) & 255) / 255; B[k * 4 + 2] = (c & 255) / 255; B[k * 4 + 3] = L[o + 11] * Math.min(1, t * 12) * (1 - t) ** 1.5; k++;
    }
    this.geo.instanceCount = k; this.a.needsUpdate = this.b.needsUpdate = true; this.mesh.visible = k > 0;
  }
}

export class Sparks {
  constructor(max = 260) {
    this.n = max; this.i = 0; this.p = new Float32Array(max * 7); const g = (this.geo = new THREE.BufferGeometry()); g.setAttribute("position", (this.a = new THREE.BufferAttribute(new Float32Array(max * 6), 3).setUsage(THREE.DynamicDrawUsage))); g.setAttribute("color", (this.c = new THREE.BufferAttribute(new Float32Array(max * 6), 3).setUsage(THREE.DynamicDrawUsage)));
    this.mesh = new THREE.LineSegments(g, mat(new THREE.LineBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), null, "spark")); this.mesh.frustumCulled = false; this.mesh.renderOrder = 9;
  }
  burst(x, y, z, vx, vy, vz, n) { for (let k = 0; k < n; k++) { const o = this.i * 7, P = this.p; this.i = (this.i + 1) % this.n; P[o] = x; P[o + 1] = y; P[o + 2] = z; P[o + 3] = vx * 0.7 + (Math.random() - 0.5) * 7; P[o + 4] = vy + Math.random() * 4; P[o + 5] = vz * 0.7 + (Math.random() - 0.5) * 7; P[o + 6] = 0.25 + Math.random() * 0.5; } }
  update(dt) {
    let any = false; const P = this.p, A = this.a.array, C = this.c.array;
    for (let i = 0; i < this.n; i++) {
      const o = i * 7, q = i * 6; if (P[o + 6] <= 0) { A.fill(0, q, q + 6); continue; } any = true; P[o + 6] -= dt; P[o + 4] -= 9.8 * dt; P[o] += P[o + 3] * dt; P[o + 1] += P[o + 4] * dt; P[o + 2] += P[o + 5] * dt;
      const k = Math.max(0, P[o + 6]) * 14; for (let j = 0; j < 3; j++) { A[q + j] = P[o + j]; A[q + 3 + j] = P[o + j] - P[o + 3 + j] * 0.022; } C[q] = k; C[q + 1] = k * 0.5; C[q + 2] = k * 0.12; C[q + 3] = C[q + 4] = C[q + 5] = 0;
    }
    this.mesh.visible = any; this.a.needsUpdate = this.c.needsUpdate = true;
  }
}

export class Skids {
  constructor(max = 2400) {
    this.n = max; this.i = 0; const g = new THREE.BufferGeometry(), I = new Uint16Array(max * 6); for (let i = 0; i < max; i++) I.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3], i * 6);
    g.setAttribute("position", (this.a = new THREE.BufferAttribute(new Float32Array(max * 12), 3).setUsage(THREE.DynamicDrawUsage))); g.setAttribute("al", (this.b = new THREE.BufferAttribute(new Float32Array(max * 4), 1).setUsage(THREE.DynamicDrawUsage))); g.setIndex(new THREE.BufferAttribute(I, 1));
    this.m = new THREE.ShaderMaterial({ uniforms: { ...haze, col: { value: new THREE.Color(0.012, 0.012, 0.013) } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -14, vertexShader: "attribute float al; varying float a; varying vec3 vHaze; void main(){ a = al; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vHaze = mvPosition.xyz * mat3(viewMatrix); gl_Position = projectionMatrix * mvPosition; }", fragmentShader: THREE.ShaderChunk.fog_pars_fragment + "varying float a; uniform vec3 col; void main(){ gl_FragColor = vec4(col, a * exp(-length(vHaze) * 0.006)); }" });
    this.mesh = new THREE.Mesh(g, this.m); this.mesh.frustumCulled = false; this.last = new Map();
  }
  mark(key, x, y, z, dx, dz, w, al) {
    const L = this.last.get(key), px = -dz * w, pz = dx * w; if (al <= 0.02) { this.last.delete(key); return; }
    if (L && Math.hypot(L[0] - x, L[2] - z) < 0.25) return;
    if (L && Math.hypot(L[0] - x, L[2] - z) < 3.5) {
      const o = this.i * 12, A = this.a.array, B = this.b.array; A.set([L[0] - L[3], L[1] + 0.035, L[2] - L[4], L[0] + L[3], L[1] + 0.035, L[2] + L[4], x - px, y + 0.035, z - pz, x + px, y + 0.035, z + pz], o); B.set([L[5], L[5], al, al], this.i * 4);
      this.a.addUpdateRange(o, 12); this.b.addUpdateRange(this.i * 4, 4); this.a.needsUpdate = this.b.needsUpdate = true; this.i = (this.i + 1) % this.n;
    }
    this.last.set(key, [x, y, z, px, pz, al]);
  }
  flush() { this.a.clearUpdateRanges(); this.b.clearUpdateRanges(); }
}

// Falling snow or drifting mist specks around the camera.
export class Weather {
  constructor(kind) {
    const n = kind === "snow" ? 2600 : 900, P = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) P[i] = Math.random();
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(P, 3));
    this.m = new THREE.ShaderMaterial({ uniforms: { t: clock, c: { value: new THREE.Vector3() }, v: { value: new THREE.Vector3() }, k: { value: kind === "snow" ? 1 : 0 }, h: { value: innerHeight } }, transparent: true, depthWrite: false,
      vertexShader: "uniform float t, k, h; uniform vec3 c, v; varying float a; void main(){ vec3 q = position * 40.0 + vec3(sin(t * 0.6 + position.x * 40.0) * 0.8 + t * 1.2, -t * mix(5.0, 1.4, k), cos(t * 0.5 + position.z * 40.0) * 0.8); q = mod(q - c, 40.0) - 20.0; vec4 m = viewMatrix * vec4(q + c, 1.0); gl_Position = projectionMatrix * m; float d = -m.z; gl_PointSize = clamp(h * 0.022 / max(d, 0.5), 1.0, 7.0) * mix(0.7, 1.0, k); a = smoothstep(20.0, 9.0, length(q)) * smoothstep(0.6, 2.5, d); }",
      fragmentShader: "varying float a; void main(){ float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(0.9, 0.93, 1.0) * 0.8, a * smoothstep(0.5, 0.1, r) * 0.7); }" });
    this.mesh = new THREE.Points(g, this.m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;
  }
  update(p) { this.m.uniforms.c.value.copy(p); }
}
