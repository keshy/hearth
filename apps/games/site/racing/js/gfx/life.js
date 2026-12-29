// Trees, bushes, grass and buildings.

import * as THREE from "three";
import { mat, haze } from "./gfx.js";
import { rng } from "../core/track.js";
import { LIGHT } from "../core/places.js";

// Each tree is a photograph chosen, from eight, by where you're looking from,
// lit by the direction its leaves face.
function plantMaterial(sheet, nor, info, L, opts = {}) {
  const u = { sheet: { value: sheet }, nor: { value: nor }, dim: { value: new THREE.Vector4(info.w, info.h, info.base, info.rows) }, glow: { value: opts.glow ?? 0.5 }, hue: { value: new THREE.Color(...(opts.tint || [1, 1, 1])) } };
  const head = `attribute vec4 iPos; attribute vec2 iRot; varying vec3 vT; varying vec2 vQ; varying vec3 vR, vF; uniform vec4 dim;`;
  const body = (sun) => `
    vec3 bp = iPos.xyz; float sz = iPos.w;
    vec3 toC = ${sun ? "hzL" : "cameraPosition - bp"}; float az = atan( toC.x, toC.z ); vec2 f2 = normalize( toC.xz + vec2( 1e-5, 0.0 ) );
    vR = vec3( f2.y, 0.0, -f2.x ); vF = vec3( f2.x, 0.0, f2.y );
    float va = fract( ( az + iRot.x * 6.2831853 ) / 6.2831853 + 2.0 ) * 8.0; vT = vec3( floor( va ), fract( va ), iRot.y ); vQ = position.xy;
    vec3 transformed = bp + vR * ( position.x - 0.5 ) * dim.x * sz + vec3( 0.0, ( position.y * dim.y - dim.z ) * sz, 0.0 );
    transformed.xz += ( ${sun ? "vec2(0.0)" : "vec2( sin( uTime * 1.1 + bp.x ), cos( uTime * 0.9 + bp.z ) )"} ) * 0.012 * sz * position.y * position.y;`;
  const frag = `varying vec3 vT; varying vec2 vQ; varying vec3 vR, vF; uniform sampler2D sheet, nor; uniform vec4 dim; uniform float glow; uniform vec3 hue;
    vec2 cell( float i ) { i = mod( i, 8.0 ); return vec2( ( mod( i, 4.0 ) + clamp( vQ.x, 0.004, 0.996 ) ) * 0.25, 1.0 - ( floor( i * 0.25 ) + 1.0 - clamp( vQ.y, 0.004, 0.996 ) ) / dim.w ); }`;
  const m = mat(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true }), (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\n" + head).replace("#include <begin_vertex>", body(false)).replace("#include <beginnormal_vertex>", "vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + frag + "vec3 nn; float occ;")
      .replace("#include <map_fragment>", `
        float dz = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ); vec2 c = cell( vT.x + step( dz, smoothstep( 0.25, 0.75, vT.y ) ) );
        vec2 gx = dFdx( vQ ) * vec2( 0.25, 1.0 / dim.w ), gy = dFdy( vQ ) * vec2( 0.25, 1.0 / dim.w ); vec4 t = textureGrad( sheet, c, gx, gy ); float al = clamp( ( t.a - 0.36 ) / 0.3 + 0.5, 0.0, 1.0 ) * step( vQ.y, 0.985 ); if ( al < 0.06 ) discard;
        nn = textureGrad( nor, c, gx, gy ).xyz; occ = nn.z; vec2 q = nn.xy * 2.0 - 1.0; nn = normalize( vR * q.x + vec3( 0.0, q.y, 0.0 ) + vF * sqrt( max( 0.05, 1.0 - dot( q, q ) ) ) );
        diffuseColor = vec4( t.rgb * hue * ( 0.8 + 0.4 * vT.z ), al );`)
      .replace("#include <normal_fragment_begin>", "vec3 nw = normalize( nn + hzL * glow ); vec3 normal = normalize( ( viewMatrix * vec4( nw, 0.0 ) ).xyz ); vec3 nonPerturbedNormal = normal;")
      .replace("#include <aomap_fragment>", "reflectedLight.indirectDiffuse *= mix( 0.45, 1.1, occ ); reflectedLight.directDiffuse *= mix( 0.5, 1.12, occ );")
      .replace("uniform vec3 hue;", "uniform vec3 hue; uniform vec3 hzL;");
    s.uniforms.hzL = opts.sun;
  }, "plant");
  const d = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  d.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { hzL: opts.sun });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 hzL;\n" + head).replace("#include <begin_vertex>", body(true));
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\n" + frag).replace("#include <map_fragment>", "if ( texture2D( sheet, cell( vT.x ) ).a < 0.4 ) discard;");
  };
  d.customProgramCacheKey = () => "plantDepth";
  return { m, d };
}

export async function makePlants(gfx, T, base, sun) {
  const meta = await (await fetch(base + "assets/plants/plants.json")).json(), g = new THREE.Group(), L = LIGHT[T.id];
  const cells = new Map(), kinds = new Set(), G = 384;
  T.trees.forEach((t, c) => {
    const names = T.treeKinds[c];
    for (let i = 0, j = 0; i < t.length; i += 5, j++) {
      const k = names[j]; kinds.add(k);
      const key = `${k},${Math.floor(t[i] / G)},${Math.floor(t[i + 2] / G)}`; let a = cells.get(key); if (!a) cells.set(key, (a = [])); a.push(t[i], t[i + 1] - 0.15, t[i + 2], t[i + 3], t[i + 4]);
    }
  });
  const mats = {}, dir = { value: sun.clone().normalize() };
  await Promise.all([...kinds].map(async (k) => {
    const [a, b] = await Promise.all([gfx.load(`${base}assets/plants/${k}.webp`, { repeat: false, aniso: 4 }), gfx.load(`${base}assets/plants/${k}_n.webp`, { repeat: false, srgb: false, aniso: 2 })]);
    mats[k] = plantMaterial(a, b, meta[k], L, { sun: dir, glow: k === "spruce" || k === "young" ? 0.35 : 0.5, tint: k === "palm" ? [0.5, 0.5, 0.42] : { nordschleife: [0.8, 0.86, 0.66], haruna: [0.8, 0.95, 0.8], kolli: [0.85, 1.05, 0.62], monaco: [0.8, 0.82, 0.7] }[T.id] });
  }));
  const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0.5, 0.5, 0);
  const list = [];
  for (const [key, a] of cells) {
    const [k, cx, cz] = key.split(","), n = a.length / 5, ge = new THREE.InstancedBufferGeometry(); ge.index = quad.index; ge.setAttribute("position", quad.attributes.position); ge.setAttribute("normal", quad.attributes.normal); ge.setAttribute("uv", quad.attributes.uv);
    const P = new Float32Array(n * 4), R = new Float32Array(n * 2); let lo = 1e9, hi = -1e9; const r = rng(n * 7 + cx * 31 + cz * 17);
    // Biggest first, so far cells can draw only some of them.
    const ord = [...Array(n).keys()].sort((p, q) => a[q * 5 + 3] * (0.6 + ((q * 7919) % 97) / 97) - a[p * 5 + 3] * (0.6 + ((p * 7919) % 97) / 97));
    ord.forEach((o, i) => { for (let q = 0; q < 4; q++) P[i * 4 + q] = a[o * 5 + q]; R[i * 2] = a[o * 5 + 4]; R[i * 2 + 1] = r(); lo = Math.min(lo, a[o * 5 + 1]); hi = Math.max(hi, a[o * 5 + 1] + a[o * 5 + 3]); });
    ge.setAttribute("iPos", new THREE.InstancedBufferAttribute(P, 4)); ge.setAttribute("iRot", new THREE.InstancedBufferAttribute(R, 2)); ge.instanceCount = n;
    ge.boundingSphere = new THREE.Sphere(new THREE.Vector3((+cx + 0.5) * G, (lo + hi) / 2, (+cz + 0.5) * G), Math.hypot(G * 0.71, (hi - lo) / 2) + 6);
    const m = new THREE.Mesh(ge, mats[k].m); m.customDepthMaterial = mats[k].d; m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData = { n, small: /bush|scrub/.test(k) }; g.add(m); list.push(m);
  }
  g.userData.update = (p, k = 1) => {
    const far = gfx.q.trees;
    for (const m of list) {
      const c = m.geometry.boundingSphere.center, d = Math.max(0, Math.hypot(c.x - p.x, c.z - p.z) - 260) * k, f = m.userData.small ? 420 : far;
      m.visible = d < f; m.castShadow = d < 90;
      if (m.visible) m.geometry.instanceCount = Math.ceil(m.userData.n * Math.min(1, Math.max(0.35, 1.25 - d / (far * 0.8))));
    }
  };
  return g;
}

// Tufts of grass on the verges, planted ahead of you as you go.
export async function makeGrass(gfx, T, base, sun) {
  const G = T.style.grass; if (!G || !gfx.q.grass) return null;
  const meta = (await (await fetch(base + "assets/plants/plants.json")).json()).grass;
  const map = await gfx.load(base + "assets/plants/grass.webp", { repeat: false });
  const cell = 9, per = Math.round(110 * gfx.q.grass * G.amount), R = 6 + Math.round(gfx.q.grass), cap = (2 * R + 1) ** 2;
  const ge = new THREE.InstancedBufferGeometry(), P = [], U = [], I = [];
  for (let q = 0; q < 2; q++) { const c = Math.cos((q * Math.PI) / 2 + 0.4), s = Math.sin((q * Math.PI) / 2 + 0.4), o = q * 4; for (const [a, b] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) { P.push(a * c, b, a * s); U.push(a + 0.5, b); } I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  ge.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); ge.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2)); ge.setAttribute("normal", new THREE.Float32BufferAttribute(P.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); ge.setIndex(I);
  const A = new Float32Array(cap * per * 4).fill(0), B = new Float32Array(cap * per * 4), ia = new THREE.InstancedBufferAttribute(A, 4).setUsage(THREE.DynamicDrawUsage), ib = new THREE.InstancedBufferAttribute(B, 4).setUsage(THREE.DynamicDrawUsage);
  ge.setAttribute("iA", ia); ge.setAttribute("iB", ib); ge.instanceCount = cap * per; ge.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  const tint = new THREE.Color(...G.tint), dry = new THREE.Color(0.62, 0.5, 0.24), dir = { value: sun.clone().normalize() }, focus = { value: new THREE.Vector3() };
  const m = mat(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, alphaToCoverage: true }), (s) => {
    Object.assign(s.uniforms, { sheet: { value: map }, hzL: dir, focus, rad: { value: R * cell } });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime, rad; uniform vec3 focus; attribute vec4 iA, iB; varying vec4 vG; varying vec2 vQ;")
      .replace("#include <begin_vertex>", `float sz = iA.w * ( 1.0 - smoothstep( rad * 0.55, rad * 0.95, distance( iA.xz, focus.xz ) ) ); float cs = cos( iB.x * 6.28 ), sn = sin( iB.x * 6.28 ); vec3 q = position * vec3( sz * 1.35, sz, sz * 1.35 );
        vec3 transformed = iA.xyz + vec3( q.x * cs - q.z * sn, q.y, q.x * sn + q.z * cs ); transformed.xz += vec2( sin( uTime * 2.3 + iA.x * 0.7 + iA.z * 0.4 ), cos( uTime * 1.9 + iA.z * 0.8 ) ) * 0.10 * sz * position.y; vG = vec4( iB.y, iB.z, position.y, iB.w ); vQ = uv;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec4 vG; varying vec2 vQ; uniform sampler2D sheet; uniform vec3 hzL;")
      .replace("#include <map_fragment>", `vec4 t = texture2D( sheet, vec2( ( floor( vG.x * 4.0 ) + vQ.x ) * 0.25, vQ.y ) ); float al = clamp( ( t.a - 0.35 ) / max( fwidth( t.a ), 0.1 ) + 0.5, 0.0, 1.0 ); if ( al < 0.08 ) discard;
        vec3 gc = mix( vec3( ${tint.toArray().map((v) => v.toFixed(3))} ), vec3( ${dry.toArray().map((v) => v.toFixed(3))} ), vG.y ); diffuseColor = vec4( gc * ( 0.35 + 1.1 * dot( t.rgb, vec3( 1.2 ) ) ) * mix( 0.32, 1.0, vG.z ), al );`)
      .replace("#include <normal_fragment_begin>", "vec3 normal = normalize( ( viewMatrix * vec4( normalize( vec3( 0.0, 1.0, 0.0 ) + hzL * 0.7 ), 0.0 ) ).xyz ); vec3 nonPerturbedNormal = normal;");
  }, "grass" + T.id);
  const mesh = new THREE.Mesh(ge, m); mesh.frustumCulled = false; mesh.receiveShadow = true;
  const slot = new Int32Array(cap * 2).fill(1 << 30), W = 2 * R + 1, loc = {};
  const plant = (k, cx, cz) => {
    const r = rng((Math.imul(cx, 73856093) ^ Math.imul(cz, 83492791)) >>> 0); let hint = -1;
    for (let i = 0; i < per; i++) {
      const x = (cx + r()) * cell, z = (cz + r()) * cell, o = (k * per + i) * 4, c = T.coverAt(x, z), h = r(), v = r(), t = r();
      let s = c === 30 || c === 40 || c === 90 || c === 100 ? 1 : c === 20 ? 0.8 : c === 10 ? 0.7 : c === 50 ? 0.45 : c === 60 ? 0.2 : 0;
      T.locate(x, z, hint, loc); hint = loc.i;
      const e = loc.d - loc.half; if (e < 0.75 + h * 0.6) s = 0; else if (e < 9) s = Math.max(s, 0.75) * (0.55 + 0.45 * Math.min(1, e / 5));
      if (s && (T.flag[loc.i] & 1) && e < 6) s = 0;
      if (s < v * 0.8 || (T.sea && T.ground(x, z) < 1.1) || T.onSide(x, z, 0.4)) { A[o + 3] = 0; continue; }
      A[o] = x; A[o + 1] = T.ground(x, z) - 0.05 + (e < 2 ? 0.0 : 0); A[o + 2] = z; A[o + 3] = (0.22 + 0.42 * h * h) * (0.6 + 0.5 * s);
      B[o] = t; B[o + 1] = r(); B[o + 2] = Math.min(1, G.dry * (0.5 + r() * 1.1)); B[o + 3] = 0;
    }
    for (const a of [ia, ib]) a.addUpdateRange(k * per * 4, per * 4);
  };
  mesh.userData.update = (p) => {
    focus.value.copy(p);
    const cx = Math.floor(p.x / cell), cz = Math.floor(p.z / cell); let done = 0; ia.clearUpdateRanges(); ib.clearUpdateRanges();
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) {
      if (a * a + b * b > (R + 0.5) ** 2) continue;
      const x = cx + a, z = cz + b, k = (((x % W) + W) % W) * W + (((z % W) + W) % W);
      if (slot[k * 2] !== x || slot[k * 2 + 1] !== z) { slot[k * 2] = x; slot[k * 2 + 1] = z; plant(k, x, z); done++; }
    }
    if (done) { ia.needsUpdate = ib.needsUpdate = true; }
  };
  return mesh;
}

// ---- buildings: real footprints and heights, dressed for the place ----

const LOOK = {
  riviera: { walls: ["#e8d3ae", "#f0e4cf", "#e2b98f", "#efd9c4", "#d9c9b0", "#f4efe4", "#e6c3a4"], roof: ["#b0673f", "#c4bdb0", "#a99f93"], bay: 2.9, floor: 3.2, style: 1, gable: 9 },
  alpine: { walls: ["#efe9dc", "#e4dcc8", "#d8cbb0"], roof: ["#5a3b2a", "#4a4642"], bay: 2.6, floor: 2.9, style: 2, gable: 40 },
  rorbu: { walls: ["#8f1f1a", "#9c2a20", "#7d1a18", "#8f1f1a", "#e8e4d8", "#c99a34"], roof: ["#c9d2dc", "#dfe6ee"], bay: 2.3, floor: 2.7, style: 3, gable: 60 },
  cabin: { walls: ["#c9bfa9", "#8a7256", "#b8b2a4", "#6f5a44"], roof: ["#3f4247", "#54483e", "#2f3a4a"], bay: 2.6, floor: 2.8, style: 3, gable: 40 },
  desert: { walls: ["#d9c3a0", "#cdb18a", "#e4d4b8"], roof: ["#bfa988"], bay: 3, floor: 3.2, style: 1, gable: 0 },
  hof: { walls: ["#e9e4d8", "#d7d2c6", "#c8c4ba", "#e4d6b8", "#b9b5ac"], roof: ["#4b4038", "#6b3a2c", "#3a3d42"], bay: 2.7, floor: 2.9, style: 2, gable: 40 },
};

export function makeBuildings(gfx, T) {
  const F = LOOK[T.style.facade] || LOOK.hof, g = new THREE.Group(), cells = new Map(), dark = LIGHT[T.id].dark;
  const col = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, W = F.walls.map(col), Rf = F.roof.map(col);
  for (const [poly, height, type] of T.buildings) {
    const n = poly.length; let area = 0, x0 = 0, z0 = 0; for (let i = 0; i < n; i++) { const [a, b] = poly[i], [c, d] = poly[(i + 1) % n]; area += a * d - c * b; x0 += a / n; z0 += b / n; }
    const P = area < 0 ? poly.slice().reverse() : poly, r = rng(Math.round(x0 * 13 + z0 * 7919));
    let lo = 1e9, hi = -1e9; for (const [x, z] of P) { const y = T.ground(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const base = lo - 1.5, top = hi + height * (0.94 + r() * 0.12), wc = W[Math.floor(r() * W.length)], rc = Rf[Math.floor(r() * Rf.length)], seed = r();
    const key = `${Math.floor(x0 / 256)},${Math.floor(z0 / 256)}`; let c = cells.get(key); if (!c) cells.set(key, (c = { P: [], N: [], C: [], A: [], I: [], n: 0 }));
    const v = (x, y, z, nx, ny, nz, k, u, w, t, lim) => { c.P.push(x, y, z); c.N.push(nx, ny, nz); c.C.push(...k); c.A.push(u, w, t, lim); return c.n++; };
    for (let i = 0; i < n; i++) {
      const [ax, az] = P[i], [bx, bz] = P[(i + 1) % n], L = Math.hypot(bx - ax, bz - az); if (L < 0.2) continue;
      const nx = (bz - az) / L, nz = -(bx - ax) / L, bays = Math.max(1, Math.round(L / F.bay)), ty = L < 1.8 ? 1 : 0;
      const q = [v(ax, base, az, nx, 0, nz, wc, 0, base - hi, seed + ty * 2, top - hi), v(bx, base, bz, nx, 0, nz, wc, bays, base - hi, seed + ty * 2, top - hi), v(ax, top, az, nx, 0, nz, wc, 0, top - hi, seed + ty * 2, top - hi), v(bx, top, bz, nx, 0, nz, wc, bays, top - hi, seed + ty * 2, top - hi)];
      c.I.push(q[0], q[2], q[1], q[1], q[2], q[3]);
    }
    const a = Math.abs(area) / 2;
    if (n === 4 && height < 12 && a < 620 && F.gable && r() * 60 < F.gable + 20) { // pitched roof
      const l0 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), l1 = Math.hypot(P[2][0] - P[1][0], P[2][1] - P[1][1]), s = l0 >= l1 ? 0 : 1, q = [0, 1, 2, 3].map((i) => P[(i + s) % 4]), w = Math.min(l0, l1), h = w * (T.style.winter ? 0.42 : 0.34);
      const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], e1 = m(q[1], q[2]), e0 = m(q[3], q[0]), dx = q[1][0] - q[0][0], dz = q[1][1] - q[0][1], dl = Math.hypot(dx, dz), ox = (dx / dl) * 0.45, oz = (dz / dl) * 0.45;
      const ny = w / 2 / Math.hypot(w / 2, h), side = (A, B, sg) => {
        const nx0 = (dz / dl) * sg, nz0 = -(dx / dl) * sg, nh = h / Math.hypot(w / 2, h), o = 0.5, dn = (o * h) / (w / 2);
        const i = [v(A[0] - ox * sg + nx0 * o, top - dn, A[1] - oz * sg + nz0 * o, nx0 * nh, ny, nz0 * nh, rc, 0, 0, -1, 0), v(B[0] + ox * sg + nx0 * o, top - dn, B[1] + oz * sg + nz0 * o, nx0 * nh, ny, nz0 * nh, rc, dl, 0, -1, 0), v((sg > 0 ? e0 : e1)[0] - ox * sg, top + h, (sg > 0 ? e0 : e1)[1] - oz * sg, nx0 * nh, ny, nz0 * nh, rc, 0, w / 2, -1, 0), v((sg > 0 ? e1 : e0)[0] + ox * sg, top + h, (sg > 0 ? e1 : e0)[1] + oz * sg, nx0 * nh, ny, nz0 * nh, rc, dl, w / 2, -1, 0)];
        c.I.push(i[0], i[2], i[1], i[1], i[2], i[3]);
      };
      side(q[0], q[1], 1); side(q[2], q[3], -1);
      for (const [A, B, E, sg] of [[q[1], q[2], e1, 1], [q[3], q[0], e0, -1]]) { const i = [v(A[0], top, A[1], (dx / dl) * sg, 0, (dz / dl) * sg, wc, 0, 0, seed + 2, 0), v(B[0], top, B[1], (dx / dl) * sg, 0, (dz / dl) * sg, wc, 0, 0, seed + 2, 0), v(E[0], top + h, E[1], (dx / dl) * sg, 0, (dz / dl) * sg, wc, 0, 0, seed + 2, 0)]; c.I.push(i[0], i[2], i[1]); }
    } else {
      const tr = THREE.ShapeUtils.triangulateShape(P.map(([x, z]) => new THREE.Vector2(x, z)), []), k = P.map(([x, z]) => v(x, top, z, 0, 1, 0, rc, x, z, -1, 0));
      for (const [i, j, l] of tr) { const [A, B, C2] = [P[i], P[j], P[l]], cr = (B[0] - A[0]) * (C2[1] - A[1]) - (B[1] - A[1]) * (C2[0] - A[0]); cr > 0 ? c.I.push(k[i], k[l], k[j]) : c.I.push(k[i], k[j], k[l]); }
    }
  }
  const m = mat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), (s) => {
    Object.assign(s.uniforms, { floorH: { value: F.floor }, night: { value: dark ? 1 : 0 }, style: { value: F.style } });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 a; varying vec4 vA;").replace("#include <fog_vertex>", "#include <fog_vertex>\nvA = a;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec4 vA; uniform float floorH, night, style; float win, lit, rr;
      float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float bx( vec2 p, vec2 c, vec2 h ) { vec2 d = abs( p - c ) - h, f = fwidth( p ) + 1e-4; vec2 q = smoothstep( f, -f, d ); return q.x * q.y; }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      win = 0.0; lit = 0.0; rr = 0.92; float seed = fract( vA.z );
      if ( vA.z > -0.5 && vA.z < 1.0 && vA.y > 0.0 ) {
        float fl = vA.y / floorH, nf = floor( vA.w / floorH ); vec2 id = vec2( floor( vA.x ), floor( fl ) ), q = vec2( fract( vA.x ), fract( fl ) ); float h = h21( id + seed * 91.0 );
        float ok = step( id.y, nf - 0.5 );
        vec2 hw = style < 1.5 ? vec2( 0.17, 0.31 ) : vec2( 0.2, 0.2 ); vec2 ce = vec2( 0.5, style < 1.5 ? 0.46 : 0.55 );
        if ( id.y < 0.5 && style < 1.5 ) { hw = vec2( 0.36, 0.38 ); ce.y = 0.42; }
        float fr = bx( q, ce, hw + vec2( 0.035, 0.03 ) ) * ok; win = bx( q, ce, hw ) * ok;
        float mull = bx( q, ce, vec2( 0.012, hw.y ) ) * ok;
        diffuseColor.rgb = mix( diffuseColor.rgb, style > 2.5 ? vec3( 0.85 ) : diffuseColor.rgb * 1.18, fr );
        if ( style < 1.5 && id.y > 0.5 ) { float sh = ( bx( q, ce + vec2( hw.x + 0.095, 0.0 ), vec2( 0.075, hw.y ) ) + bx( q, ce - vec2( hw.x + 0.095, 0.0 ), vec2( 0.075, hw.y ) ) ) * ok; vec3 sc = seed < 0.35 ? vec3( 0.14, 0.24, 0.2 ) : seed < 0.7 ? vec3( 0.3, 0.38, 0.42 ) : vec3( 0.36, 0.26, 0.18 ); diffuseColor.rgb = mix( diffuseColor.rgb, sc * ( 0.8 + 0.2 * step( 0.5, fract( q.y * 14.0 ) ) ), sh );
          float bal = step( 0.45, h21( vec2( id.y, seed * 77.0 ) ) ) * ok; float rail = smoothstep( 0.36, 0.34, q.y ) * smoothstep( 0.02, 0.04, q.y ) * bal; diffuseColor.rgb *= 1.0 - 0.35 * rail * step( 0.5, fract( q.x * 14.0 ) ); diffuseColor.rgb *= 1.0 - 0.3 * bx( q, vec2( 0.5, 0.02 ), vec2( 0.5, 0.02 ) ) * bal; }
        if ( style > 2.5 ) diffuseColor.rgb *= 0.86 + 0.14 * smoothstep( 0.0, 0.12, fract( vA.y * 5.5 ) );
        win *= 1.0 - mull; diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.025, 0.03, 0.038 ) * ( 0.6 + h ), win ); rr = mix( rr, 0.08, win ); lit = win * step( 0.62, h ) * night;
        diffuseColor.rgb *= 0.82 + 0.18 * smoothstep( 0.0, 1.8, vA.y );
      } else if ( vA.z < -0.5 ) { diffuseColor.rgb *= 0.82 + 0.18 * step( 0.12, fract( vA.y * 2.6 ) ); rr = 0.85; }`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rr;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += lit * vec3( 1.0, 0.62, 0.28 ) * 0.9;");
  }, "house");
  for (const c of cells.values()) {
    const ge = new THREE.BufferGeometry(); ge.setAttribute("position", new THREE.Float32BufferAttribute(c.P, 3)); ge.setAttribute("normal", new THREE.Float32BufferAttribute(c.N, 3)); ge.setAttribute("color", new THREE.Float32BufferAttribute(c.C, 3)); ge.setAttribute("a", new THREE.Float32BufferAttribute(c.A, 4)); ge.setIndex(c.I); ge.computeBoundingSphere();
    const o = new THREE.Mesh(ge, m); o.castShadow = o.receiveShadow = true; o.matrixAutoUpdate = false; g.add(o);
  }
  return g;
}
