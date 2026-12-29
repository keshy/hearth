// The road itself and what's built along it: markings, kerbs, barriers,
// bridges, the tunnel, signs and the start and finish.

import * as THREE from "three";
import { mat, drawn } from "./gfx.js";
import { LIGHT, PLACE } from "../core/places.js";

const hex = (c) => new THREE.Color(c);

// Collects triangles for one mesh.
class Mesher {
  constructor() { this.P = []; this.N = []; this.U = []; this.I = []; this.C = []; this.n = 0; }
  v(x, y, z, nx, ny, nz, u, v, c) { this.P.push(x, y, z); this.N.push(nx, ny, nz); this.U.push(u, v); if (c) this.C.push(...c); return this.n++; }
  quad(a, b, c, d) { this.I.push(a, b, c, c, b, d); }
  // A box with its corner at the middle of the bottom; ax = its length direction (x, z).
  box(x, y, z, ax, az, l, h, w, c, us = 1) {
    const F = [[ax, 0, az], [-az, 0, ax]], hl = l / 2, hw = w / 2, p = (a, b, k) => [x + ax * a * hl - az * b * hw, y + k * h, z + az * a * hl + ax * b * hw];
    const face = (q, n, uu, vv) => { const i = q.map((r, j) => this.v(...r, ...n, (j & 1) * uu * us, (j >> 1) * vv * us, c)); this.quad(...i); };
    face([p(-1, 1, 0), p(1, 1, 0), p(-1, 1, 1), p(1, 1, 1)], F[1], l, h); face([p(1, -1, 0), p(-1, -1, 0), p(1, -1, 1), p(-1, -1, 1)], F[1].map((v) => -v), l, h);
    face([p(1, 1, 0), p(1, -1, 0), p(1, 1, 1), p(1, -1, 1)], F[0], w, h); face([p(-1, -1, 0), p(-1, 1, 0), p(-1, -1, 1), p(-1, 1, 1)], F[0].map((v) => -v), w, h);
    face([p(-1, 1, 1), p(1, 1, 1), p(-1, -1, 1), p(1, -1, 1)], [0, 1, 0], l, w); face([p(-1, -1, 0), p(1, -1, 0), p(-1, 1, 0), p(1, 1, 0)], [0, -1, 0], l, w);
  }
  mesh(m, shadow = true) {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(this.U, 2));
    if (this.C.length) g.setAttribute("color", new THREE.Float32BufferAttribute(this.C, 3));
    g.setIndex(this.I); g.computeBoundingSphere();
    const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; o.matrixAutoUpdate = false; return o;
  }
}

function roadMaterial(T, tx) {
  const st = T.style, L = st.line, wet = T.id === "kolli" ? 0.75 : T.id === "haruna" ? 0.5 : 0;
  const mid = { null: 0, dash: 1, solid: 2, double: 3 }[L.mid] ?? 0;
  const u = { asp: { value: tx.asphalt }, aspN: { value: tx.asphalt_n }, mean: { value: new THREE.Vector3(...tx.mean.asphalt) }, edgeR: { value: hex(L.edge) }, edgeL: { value: hex(L.edgeL || L.edge) }, midC: { value: hex(L.midCol || "#fff") }, kA: { value: hex(st.kerbCol?.[0] || "#c22") }, kB: { value: hex(st.kerbCol?.[1] || "#eee") }, midT: { value: mid }, wet: { value: wet }, winter: { value: st.winter ? 1 : 0 }, len: { value: T.length }, tone: { value: { nordschleife: 0.5, monaco: 0.62, stelvio: 0.8, bigsur: 0.75, jais: 0.5, haruna: 0.6, lofoten: 0.62, kolli: 0.55 }[T.id] }, dirt: { value: new THREE.Color(...(st.winter ? [0.72, 0.76, 0.82] : tx.mean[st.ground.bare].map((v) => v * 0.8))) }, loop: { value: T.loop ? 1 : 0 } };
  return mat(new THREE.MeshStandardMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 a; attribute vec2 b; varying vec4 vA; varying vec2 vB; varying vec3 vW;").replace("#include <fog_vertex>", "#include <fog_vertex>\nvA = a; vB = b; vW = position;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec4 vA; varying vec2 vB; varying vec3 vW; // s, lat, half, line | kerb, bend
      uniform sampler2D asp, aspN; uniform vec3 mean, edgeR, edgeL, midC, kA, kB, dirt; uniform float midT, wet, winter, len, tone, loop; float rR, pud;
      float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + 1.0 ), f.x ), f.y ); }
      float band( float x, float c, float w ) { float f = fwidth( x ) * 0.75 + 0.004; return smoothstep( w * 0.5 + f, w * 0.5 - f, abs( x - c ) ) * min( 1.0, w / f ); }`)
      .replace("#include <map_fragment>", `
      float S = vA.x, lat = vA.y, hf = vA.z, al = abs( lat );
      float n1 = vn( vW.xz * 0.6 ), n2 = vn( vW.xz * 4.0 ), n3 = vn( vec2( S * 0.02, lat * 0.3 ) );
      vec3 A = vec3( dot( texture2D( asp, vW.xz * 0.31 ).rgb / mean, vec3( 0.333 ) ) ), A2 = vec3( dot( texture2D( asp, vW.xz * 0.031 ).rgb / mean, vec3( 0.333 ) ) ); A = mix( vec3( 1.0 ), A, 0.7 );
      vec3 c = vec3( 0.085, 0.086, 0.09 ) * tone * 1.5 * A * mix( vec3( 1.0 ), A2, 0.35 );
      c *= 0.92 + 0.22 * n3;
      float rub = exp( -pow( ( lat - vA.w ) / 1.5, 2.0 ) ); c *= 1.0 - ( 0.16 + 0.22 * smoothstep( 0.008, 0.03, abs( vB.y ) ) ) * rub * ( 1.0 - winter );
      // Old repairs.
      float pt = h21( vec2( floor( S / 23.0 ), step( 0.0, lat ) ) ); if ( pt > 0.86 && fract( S / 23.0 ) < 0.42 ) c *= 0.78;
      float seam = band( lat, 0.03, 0.03 ) * step( midT, 0.5 ); c *= 1.0 - 0.4 * seam;
      rR = 0.86 - 0.1 * rub; pud = 0.0;
      if ( wet > 0.0 ) { float w = smoothstep( 0.42, 0.75, vn( vW.xz * 0.16 ) * 0.65 + n1 * 0.35 ) * wet; pud = w; c *= 1.0 - 0.42 * wet - 0.2 * w; rR = mix( 0.62, 0.09, w ); }
      float worn = smoothstep( 0.12, 0.42, n2 * 0.6 + n1 * 0.4 + 0.12 );
      float e = band( al, hf - 0.28, 0.14 ) * worn; vec3 ec = lat > 0.0 ? edgeR : edgeL; vec3 paint = ec * 0.78; float pm = e * 0.92;
      if ( midT > 0.5 ) {
        float m = midT < 1.5 ? band( lat, 0.0, 0.13 ) * step( fract( S / 9.0 ), 0.42 ) : midT < 2.5 ? band( lat, 0.0, 0.15 ) : max( band( lat, -0.15, 0.11 ), band( lat, 0.15, 0.11 ) );
        m *= worn; paint = mix( paint, midC * 0.8, m ); pm = max( pm, m * 0.92 );
      }
      // Start and finish.
      float q0 = loop > 0.5 ? min( S, len - S ) : 1e4; float q1 = loop > 0.5 ? 1e4 : min( abs( S - 42.0 ), abs( S - ( len - 170.0 ) ) ); float q = min( q0, q1 );
      if ( q < 0.7 && al < hf - 0.3 ) { vec2 ck = floor( vec2( S * 2.857, lat * 2.857 ) ); paint = vec3( mod( ck.x + ck.y, 2.0 ) * 0.8 + 0.02 ); pm = 0.95; }
      if ( winter > 0.5 ) { float sn = smoothstep( 0.5, 0.78, n1 * 0.45 + n2 * 0.2 + 0.42 * smoothstep( hf - 1.3, hf, al ) + 0.24 * exp( -lat * lat * 1.4 ) * n3 ); c = mix( c, vec3( 0.66, 0.7, 0.77 ), sn * 0.8 ); pm *= 1.0 - sn * 0.8; rR = mix( rR, 0.8, sn ); }
      c = mix( c, paint, pm ); rR = mix( rR, 0.6, pm * ( 1.0 - wet ) );
      if ( al > hf - 0.12 ) {
        if ( vB.x > 0.5 && al < hf + 0.95 ) { float k = step( 0.5, fract( S / 2.6 ) ); c = mix( kA, kB, k ) * ( 0.62 + 0.3 * n1 ); c *= 1.0 - 0.35 * rub; rR = 0.55; }
        else {
          float edge = hf + 0.05 + ( n2 - 0.5 ) * 0.18 + ( n1 - 0.5 ) * 0.25; float k = smoothstep( edge - 0.05, edge + 0.05, al );
          c = mix( c, dirt * ( 0.65 + 0.7 * n2 ) * A, k ); rR = mix( rR, 1.0, k );
          if ( al > hf + 0.75 + n1 * 0.55 + ( n2 - 0.5 ) * 0.5 ) discard;
        }
      }
      diffuseColor.rgb = max( c, 0.0 );`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rR;")
      .replace("#include <normal_fragment_maps>", `vec3 an = texture2D( aspN, vW.xz * 0.31 ).xyz * 2.0 - 1.0; float af = 0.55 * ( 1.0 - pud ) * ( 1.0 - smoothstep( 30.0, 160.0, length( vHaze ) ) ); normal = normalize( normal + ( viewMatrix * vec4( an.x * af, 0.0, -an.y * af, 0.0 ) ).xyz );
        if ( vB.x > 0.5 && al > hf - 0.12 ) normal = normalize( normal + ( viewMatrix * vec4( 0.12 * sin( S * 9.0 ), 0.0, 0.12 * cos( S * 9.0 ), 0.0 ) ).xyz );`);
  }, "road");
}

export async function makeRoad(gfx, T, base) {
  const st = T.style, g = new THREE.Group(), tx = { mean: await (await fetch(base + "assets/tex/mean.json")).json() };
  const get = (n, nor) => Promise.all([gfx.load(`${base}assets/tex/${n}.jpg`).then((t) => { tx[n] = t; }), nor && gfx.load(`${base}assets/tex/${n}_n.jpg`, { srgb: false }).then((t) => { tx[n + "_n"] = t; })]);
  await Promise.all([get("asphalt", 1), get("concrete", 1), get("stonewall", 1)]);
  const M = roadMaterial(T, tx), n = T.n, step = 48, lats = [-1, -1, -0.5, 0, 0.5, 1, 1], ext = [-1.75, 0, 0, 0, 0, 0, 1.75];
  const total = T.loop ? n : n - 1, segs = [];
  for (let s = 0; s < total; s += step) {
    const m = Math.min(step, total - s), P = [], N = [], A = [], B = [], I = [];
    for (let k = 0; k <= m; k++) {
      const i = T.idx(s + k), a = T.idx(i - 1), b = T.idx(i + 1), sl = (T.y[b] - T.y[a]) / (2 * T.ds), rx = -T.tz[i], rz = T.tx[i], bk = T.bank[i];
      const l = Math.hypot(sl, 1, bk), nx = (-T.tx[i] * sl + rx * bk) / l, ny = 1 / l, nz = (-T.tz[i] * sl + rz * bk) / l;
      for (let q = 0; q < 7; q++) {
        const la = lats[q] * T.half[i] + ext[q], deck = T.flag[i] & 1;
        const y = T.y[i] - bk * la - (ext[q] && !deck ? 0.16 : 0) + (ext[q] || Math.abs(lats[q]) === 1 ? 0 : 0.012);
        P.push(T.x[i] + rx * la, y + 0.02, T.z[i] + rz * la); N.push(nx, ny, nz); A.push((s + k) * T.ds, la, T.half[i], T.line[i]); B.push(st.kerbs && T.kerb[i] ? 1 : 0, T.k[i]);
      }
      if (k < m) for (let q = 0; q < 6; q++) { const o = k * 7 + q; I.push(o, o + 1, o + 7, o + 1, o + 8, o + 7); }
    }
    const ge = new THREE.BufferGeometry(); ge.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); ge.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3)); ge.setAttribute("a", new THREE.Float32BufferAttribute(A, 4)); ge.setAttribute("b", new THREE.Float32BufferAttribute(B, 2)); ge.setIndex(I); ge.computeBoundingSphere();
    const o = new THREE.Mesh(ge, M); o.receiveShadow = true; o.renderOrder = -1; g.add(o); segs.push(o);
  }

  // Side roads lie on the ground.
  const sideM = mat(new THREE.MeshStandardMaterial({ map: tx.asphalt, color: st.winter ? 0xdfe6ee : 0x9a9a98, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }), null, "side");
  const SM = new Mesher(), loc = {};
  for (const [w, unpaved, pts] of T.side) {
    let prev = null, run = 0;
    for (let q = 0; q < pts.length - 1; q++) {
      const [ax, az] = pts[q], [bx, bz] = pts[q + 1], L = Math.hypot(bx - ax, bz - az) || 1, dx = (bx - ax) / L, dz = (bz - az) / L, k = Math.max(1, Math.ceil(L / 4));
      for (let i = q ? 1 : 0; i <= k; i++) {
        const x = ax + dx * L * (i / k), z = az + dz * L * (i / k); T.locate(x, z, -1, loc);
        if (loc.d < loc.half + 0.6 || unpaved) { prev = null; continue; }
        const at = (l) => { const X = x - dz * l, Z = z + dx * l; return SM.v(X, T.ground(X, Z) + 0.07, Z, 0, 1, 0, X * 0.25, Z * 0.25); };
        const cur = [at(-w), at(0), at(w)];
        if (prev) { SM.quad(prev[0], prev[1], cur[0], cur[1]); SM.quad(prev[1], prev[2], cur[1], cur[2]); }
        prev = cur; run += 4;
      }
    }
    if (SM.n > 60000) { g.add(SM.mesh(sideM, false)); Object.assign(SM, new Mesher()); }
  }
  if (SM.n) g.add(SM.mesh(sideM, false));

  barriers(T, g, tx);
  structures(gfx, T, g, tx);
  signs(T, g);
  return { group: g, tx };
}

function barriers(T, g, tx) {
  const st = T.style, n = T.n, stone = st.edge === "stone";
  const steel = mat(new THREE.MeshStandardMaterial({ color: 0xa9b0b5, metalness: 0.85, roughness: 0.42, side: THREE.DoubleSide }), null, "steel");
  const wall = mat(new THREE.MeshStandardMaterial({ map: tx.stonewall, normalMap: tx.stonewall_n, color: 0xd8d2c6, roughness: 0.95 }), null, "stonewall");
  const conc = mat(new THREE.MeshStandardMaterial({ map: tx.concrete, normalMap: tx.concrete_n, color: 0xffffff, roughness: 0.9 }), null, "conc");
  conc.color.setRGB(3.6, 3.7, 4.6);
  // Outline of each barrier, facing the road: [out from the road, up].
  const beam = [[0.03, 0.42], [0, 0.46], [0.07, 0.53], [0.07, 0.57], [0, 0.64], [0.03, 0.68]], hi = T.id === "nordschleife" || T.id === "monaco";
  const prof = stone ? [[0, -0.5], [0, 0.62], [0.42, 0.64], [0.42, -1.2]] : beam;
  for (let s = 0; s < 2; s++) {
    const sg = s ? 1 : -1; let R = new Mesher(), W = new Mesher();
    const flush = (f) => { if (R.n > (f ? 0 : 12000)) { g.add(R.mesh(stone ? wall : steel)); R = new Mesher(); } if (W.n > (f ? 0 : 12000)) { g.add(W.mesh(conc)); W = new Mesher(); } };
    const lay = (M, i, pf, u) => {
      const e = (T.half[i] + T.railOff) * sg, out = [], rx = -T.tz[i] * sg, rz = T.tx[i] * sg; let v = 0;
      const px = T.x[i] - T.tz[i] * e, pz = T.z[i] + T.tx[i] * e, py = T.y[i] - T.bank[i] * e;
      pf.forEach(([o, h], k) => {
        const [a, b] = [pf[Math.max(0, k - 1)], pf[Math.min(pf.length - 1, k + 1)]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; if (k) v += Math.hypot(o - pf[k - 1][0], h - pf[k - 1][1]);
        out.push(M.v(px + rx * o, py + h, pz + rz * o, -rx * (dy / l), dx / l, -rz * (dy / l), u * 0.5, v * 0.5));
      });
      return out;
    };
    const total = T.loop ? n : n - 1; let last = null, lastW = null;
    for (let k = 0; k <= total; k++) {
      const i = T.idx(k), r = T.rail[s][i], u = k * T.ds;
      if (r === 1) {
        const rows = (hi ? [0, 0.36] : [0]).map((up) => lay(R, i, prof.map(([o, h]) => [o, h + up]), u));
        if (last) rows.forEach((c, q) => { for (let j = 0; j < prof.length - 1; j++) s ? R.quad(last[q][j], c[j], last[q][j + 1], c[j + 1]) : R.quad(c[j], last[q][j], c[j + 1], last[q][j + 1]); });
        last = rows;
        if (!stone && k % 1 === 0) { const e = (T.half[i] + T.railOff + 0.13) * sg; R.box(T.x[i] - T.tz[i] * e, T.y[i] - T.bank[i] * e - 0.6, T.z[i] + T.tx[i] * e, T.tx[i], T.tz[i], 0.07, hi ? 1.65 : 1.26, 0.11, null); }
      } else last = null;
      if (T.flag[i] & 1) {
        const c = lay(W, i, [[0, -0.05], [0, 0.95], [0.3, 0.95], [0.3, -0.9]], u);
        if (lastW) for (let j = 0; j < 3; j++) s ? W.quad(lastW[j], c[j], lastW[j + 1], c[j + 1]) : W.quad(c[j], lastW[j], c[j + 1], lastW[j + 1]);
        lastW = c;
      } else lastW = null;
      if (!last && !lastW) flush();
    }
    flush(true);
  }
}

function structures(gfx, T, g, tx) {
  const st = T.style, conc = mat(new THREE.MeshStandardMaterial({ map: tx.concrete, normalMap: tx.concrete_n, roughness: 0.92, side: THREE.DoubleSide }), null, "conc2");
  conc.color.setRGB(4.2, 4.2, 5);
  for (const [a, b] of T.bridges) {
    const B = new Mesher(), D = T.idx, L = (b - a) * T.ds; let prev = null;
    for (let i = a; i <= b; i++) { // underside of the deck
      const e = T.half[i] + 1.35, row = [[-e, -0.05], [-e, -0.9], [-e * 0.7, -1.5], [e * 0.7, -1.5], [e, -0.9], [e, -0.05]].map(([l, h], k) => B.v(T.x[i] - T.tz[i] * l, T.y[i] + h, T.z[i] + T.tx[i] * l, -T.tz[i] * Math.sign(l) * (k > 1 && k < 4 ? 0 : 1), k > 1 && k < 4 ? -1 : -0.2, T.tx[i] * Math.sign(l) * (k > 1 && k < 4 ? 0 : 1), i * T.ds * 0.25, k * 0.4));
      if (prev) for (let k = 0; k < 5; k++) B.quad(prev[k], prev[k + 1], row[k], row[k + 1]);
      prev = row;
    }
    const at = (s) => T.at(a * T.ds + s);
    const mid = at(L / 2), depth = mid.y - T.ground(mid.x, mid.z);
    if (st.arch && L > 60 && depth > 14) { // the open-spandrel arches of Highway 1
      const span = Math.min(L * 0.72, 118), s0 = (L - span) / 2, rise = Math.min(depth * 0.86, span * 0.36), crown = 2.1;
      for (const side of [-1, 1]) {
        let pr = null;
        for (let k = 0; k <= 30; k++) {
          const u = (k / 30) * 2 - 1, p = at(s0 + (k / 30) * span), dy = -crown - rise * u * u, l = side * (p.half * 0.62), th = 1.5 + 0.9 * u * u, w = 1.1;
          const row = [[l - w, dy], [l + w, dy], [l + w, dy - th], [l - w, dy - th]].map(([q, h], j) => B.v(p.x - p.tz * q, p.y + h, p.z + p.tx * q, -p.tz * (j === 1 || j === 2 ? 1 : -1), j < 2 ? 0.6 : -0.6, p.tx * (j === 1 || j === 2 ? 1 : -1), k * 0.6, j * 0.5));
          if (pr) for (let j = 0; j < 4; j++) B.quad(pr[j], pr[(j + 1) % 4], row[j], row[(j + 1) % 4]);
          pr = row;
          if (k % 3 === 0 && Math.abs(u) > 0.28) B.box(p.x - p.tz * l, p.y + dy - 0.1, p.z + p.tx * l, p.tx, p.tz, 0.75, -dy - 1.2, 1.0, null, 0.25);
        }
      }
      for (const s of [s0 - 1, s0 + span + 1]) { const p = at(s); const gy = Math.min(T.ground(p.x, p.z), p.y - rise) - 3; B.box(p.x, gy, p.z, p.tx, p.tz, 3.2, p.y - 1.3 - gy, p.half * 1.75, null, 0.25); }
    }
    const every = st.arch && L > 60 ? 13 : L > 80 ? 24 : 15, skip = st.arch && L > 60 && depth > 14 ? Math.min(L * 0.72, 118) : 0;
    for (let s = every; s < L - 4; s += every) {
      if (skip && Math.abs(s - L / 2) < skip / 2 + 3) continue;
      const p = at(s), gy = T.ground(p.x, p.z) - 3; if (p.y - gy < 4) continue;
      if (st.arch) for (const q of [-1, 1]) B.box(p.x - p.tz * q * p.half * 0.6, gy, p.z + p.tx * q * p.half * 0.6, p.tx, p.tz, 1, p.y - 1.4 - gy, 1.1, null, 0.25);
      else B.box(p.x, gy, p.z, p.tx, p.tz, 1.6, p.y - 1.4 - gy, p.half * 1.1, null, 0.25);
    }
    g.add(B.mesh(conc));
  }
  const lamp = mat(new THREE.MeshBasicMaterial({ color: 0xffffff }), null, "lamp"); lamp.color.setRGB(5.5, 4.6, 3.2);
  T.lamps = [];
  for (const [a, b] of T.tunnels) {
    const W = new Mesher(), E = new Mesher(); let pr = null; const long = (b - a) * T.ds > 60;
    for (let i = a; i <= b; i++) {
      const e = T.half[i] + T.railOff + 0.02, hgt = 5.4, row = [];
      const pts = [[-e, -0.3, 1, 0], [-e, 3.9, 1, -0.2], [-e * 0.72, hgt, 0.4, -1], [e * 0.72, hgt, -0.4, -1], [e, 3.9, -1, -0.2], [e, -0.3, -1, 0]];
      let v = 0; pts.forEach(([l, h, nl, ny], k) => { if (k) v += Math.hypot(l - pts[k - 1][0], h - pts[k - 1][1]); row.push(W.v(T.x[i] - T.tz[i] * l, T.y[i] + h, T.z[i] + T.tx[i] * l, -T.tz[i] * nl, ny, T.tx[i] * nl, i * T.ds * 0.22, v * 0.22)); });
      // roof, seen from above
      for (const l of [-e - 0.9, e + 0.9]) row.push(W.v(T.x[i] - T.tz[i] * l, T.y[i] + hgt + 0.7, T.z[i] + T.tx[i] * l, 0, 1, 0, i * T.ds * 0.22, l * 0.22));
      for (const l of [-e - 0.9, e + 0.9]) row.push(W.v(T.x[i] - T.tz[i] * l, T.y[i] - 3, T.z[i] + T.tx[i] * l, -T.tz[i] * Math.sign(l), 0, T.tx[i] * Math.sign(l), i * T.ds * 0.22, 1.6));
      if (pr) { for (let k = 0; k < 5; k++) W.quad(pr[k], row[k], pr[k + 1], row[k + 1]); W.quad(pr[6], row[6], pr[7], row[7]); W.quad(pr[8], row[8], pr[6], row[6]); W.quad(pr[7], row[7], pr[9], row[9]); }
      pr = row;
      if (long && (i - a) % 3 === 1) for (const l of [-e * 0.62, e * 0.62]) { E.box(T.x[i] - T.tz[i] * l, T.y[i] + hgt - 0.16, T.z[i] + T.tx[i] * l, T.tx[i], T.tz[i], 2.2, 0.08, 0.28, null); }
      if (i === a || i === b) for (const l of [-1, 1]) W.box(T.x[i] - T.tz[i] * l * (e + 0.6), T.y[i] - 1, T.z[i] + T.tx[i] * l * (e + 0.6), T.tx[i], T.tz[i], 0.9, hgt + 2, 1.2, null, 0.22);
      if (i === a || i === b) W.box(T.x[i], T.y[i] + hgt - 0.05, T.z[i], T.tx[i], T.tz[i], 0.9, 1.1, e * 2 + 2, null, 0.22);
    }
    const m = W.mesh(conc); g.add(m); if (E.n) g.add(E.mesh(lamp, false));
  }
  // The gantry over the start line, and another at the end of a one-way run.
  const banner = (txt, sub) => drawn(1024, 160, (c, w, h) => {
    c.fillStyle = "#0c0e12"; c.fillRect(0, 0, w, h); const s = 20; for (let i = 0; i < w / s; i++) for (let j = 0; j < 2; j++) { c.fillStyle = (i + j) & 1 ? "#fff" : "#111"; c.fillRect(i * s, j * s, s, s); c.fillRect(i * s, h - 2 * s + j * s, s, s); }
    c.fillStyle = "#fff"; c.font = "italic 900 74px 'Avenir Next', 'Segoe UI', sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(txt, w / 2, h / 2 + 2); c.font = "600 22px sans-serif"; c.fillStyle = "#ffb02e"; c.fillText(sub, w * 0.87, h / 2); c.fillText(sub, w * 0.13, h / 2);
  });
  const post = mat(new THREE.MeshStandardMaterial({ color: 0x1b1e24, metalness: 0.6, roughness: 0.4 }), null, "post");
  const gate = (s, txt) => {
    const p = T.at(s), G = new Mesher(), e = p.half + 2.1;
    for (const l of [-e, e]) G.box(p.x - p.tz * l, p.y - 1.5, p.z + p.tx * l, p.tx, p.tz, 0.5, 8.1, 0.5, null);
    G.box(p.x, p.y + 6.5, p.z, p.tx, p.tz, 0.4, 0.18, e * 2, null); g.add(G.mesh(post));
    const b = new THREE.Mesh(new THREE.PlaneGeometry(e * 2, (e * 2 * 160) / 1024), mat(new THREE.MeshStandardMaterial({ map: banner(txt, (PLACE[T.id]?.name || "").replace(/^(Circuit de|Nürburgring|Passo dello|Mount) /, "").toUpperCase()), roughness: 0.5, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0 }), null, "banner"));
    b.material.emissiveMap = b.material.map; b.material.emissiveIntensity = LIGHT[T.id].dark ? 0.5 : 0.12;
    b.position.set(p.x - p.tx * 0.27, p.y + 5.6, p.z - p.tz * 0.27); b.rotation.y = Math.atan2(-p.tx, -p.tz); g.add(b);
    const c = b.clone(); c.position.set(p.x + p.tx * 0.27, p.y + 5.6, p.z + p.tz * 0.27); c.rotation.set(0, Math.atan2(p.tx, p.tz), 0); g.add(c);
  };
  if (T.loop) gate(0, "START · FINISH"); else { gate(T.startAt, "START"); gate(T.endAt, "FINISH"); }
}

function signs(T, g) {
  if (T.id === "monaco" || T.id === "nordschleife") return;
  const st = T.style, chev = drawn(256, 256, (c) => { c.fillStyle = st.winter || T.id === "stelvio" ? "#fff" : "#f7c51e"; c.fillRect(0, 0, 256, 256); c.strokeStyle = T.id === "stelvio" ? "#c4161c" : "#111"; c.lineWidth = 44; c.beginPath(); c.moveTo(90, 26); c.lineTo(176, 128); c.lineTo(90, 230); c.stroke(); c.lineWidth = 8; c.strokeStyle = "#222"; c.strokeRect(4, 4, 248, 248); });
  const cm = mat(new THREE.MeshStandardMaterial({ map: chev, roughness: 0.45, side: THREE.DoubleSide, emissiveMap: chev, emissive: 0xffffff, emissiveIntensity: LIGHT[T.id].dark ? 0.16 : 0.02 }), null, "chev");
  const P = new Mesher(), C = new Mesher(), used = [];
  const plate = (M, x, y, z, fx, fz, w, h, flip) => { const rx = -fz, rz = fx, q = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([a, b]) => M.v(x + (rx * a * w) / 2, y + b * h, z + (rz * a * w) / 2, fx, 0, fz, flip ? (1 - a) / 2 : (1 + a) / 2, b)); M.quad(...q); };
  for (let i = 8; i < T.n - 8; i++) {
    const k = T.k[i]; if (Math.abs(k) < 1 / 48 || (used.length && i - used[used.length - 1] < 3) || T.flag[i]) continue;
    used.push(i);
    const sg = k > 0 ? -1 : 1, e = (T.half[i] + T.railOff + 0.9) * sg, x = T.x[i] - T.tz[i] * e, z = T.z[i] + T.tx[i] * e, y = T.y[i] - T.bank[i] * e;
    // Face the oncoming driver, half turned to the road.
    let fx = -T.tx[i] * 0.75 + T.tz[i] * sg * 0.66, fz = -T.tz[i] * 0.75 - T.tx[i] * sg * 0.66; const l = Math.hypot(fx, fz); fx /= l; fz /= l;
    P.box(x - fx * 0.06, y - 1.6, z - fz * 0.06, fz, -fx, 0.08, 2.7, 0.08, null); plate(C, x, y + 0.85, z, fx, fz, 0.8, 0.8, k < 0);
  }
  if (C.n) { g.add(C.mesh(cm)); g.add(P.mesh(mat(new THREE.MeshStandardMaterial({ color: 0x8a9096, metalness: 0.7, roughness: 0.5 }), null, "pole"))); }
  // Hairpins are numbered, as on the real climbs.
  const label = { stelvio: (i, n) => [`TORNANTE ${n - i}`, "Stelvio"], kolli: (i, n) => [`HAIRPIN ${i + 1}/${n}`, "KOLLI HILLS"], haruna: (i) => [`カーブ ${i + 1}`, "榛名山"], jais: (i) => [`BEND ${i + 1}`, "جبل جيس"] }[T.id];
  if (label) T.hairpins.forEach((s, i) => {
    const p = T.at(Math.max(5, s - 16)), k = T.k[T.idx(Math.round(s / T.ds))], sg = k > 0 ? -1 : 1, l = (p.half + T.railOff + 1.1) * sg, [a, b] = label(i, T.hairpins.length);
    const t = drawn(512, 200, (c, w, h) => { c.fillStyle = T.id === "stelvio" ? "#6b3d1c" : T.id === "kolli" ? "#0b5d3b" : "#0a4a9e"; c.fillRect(0, 0, w, h); c.strokeStyle = "#fff"; c.lineWidth = 8; c.strokeRect(8, 8, w - 16, h - 16); c.fillStyle = "#fff"; c.textAlign = "center"; c.font = "800 62px 'Avenir Next', 'Segoe UI', sans-serif"; c.fillText(a, w / 2, 92); c.font = "500 40px sans-serif"; c.fillText(b, w / 2, 156); });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.74), mat(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: LIGHT[T.id].dark ? 0.2 : 0.03, roughness: 0.5, side: THREE.DoubleSide }), null, "hp"));
    m.position.set(p.x - p.tz * l, p.y + 1.7, p.z + p.tx * l); m.rotation.y = Math.atan2(-p.tx, -p.tz); g.add(m);
    const Q = new Mesher(); for (const o of [-0.8, 0.8]) Q.box(m.position.x + p.tz * o, p.y - 1, m.position.z - p.tx * o, 1, 0, 0.07, 3, 0.07, null); g.add(Q.mesh(cm.clone ? mat(new THREE.MeshStandardMaterial({ color: 0x777c80, roughness: 0.5, metalness: 0.6 }), null, "pole") : cm));
  });
}

export { Mesher };
