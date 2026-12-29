// Sky, ground and sea. The ground is coloured by satellite from afar and by
// photographed grass, rock, snow and gravel close up.

import * as THREE from "three";
import { mat, haze, drawn } from "./gfx.js";
import { LIGHT } from "../core/places.js";

export async function makeSky(gfx, T, base) {
  const meta = (await (await fetch(base + "assets/sky/sky.json")).json())[T.id], L = LIGHT[T.id];
  const map = await gfx.load(`${base}assets/sky/${T.id}.jpg`, { repeat: false, srgb: false });
  map.wrapS = THREE.RepeatWrapping; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter;
  const sun = new THREE.Vector3(...meta.sun);
  if (L.el) { const a = Math.atan2(sun.z, sun.x), e = (L.el * Math.PI) / 180; sun.set(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)); }
  const lim = (c, m) => { const k = Math.max(...c); return c.map((v) => (v * L.sky * m) / Math.max(1, (k * L.sky) / 2.2)); };
  haze.hzCol.value.setRGB(...lim(meta.haze, 1.25)); haze.hzSun.value.setRGB(...lim(meta.hazeSun, 1)); haze.hzDir.value.set(...meta.sun).normalize();
  haze.hzP.value.set(0.69 / L.haze, T.id === "kolli" ? 260 : 900, T.low, 0);
  const m = new THREE.ShaderMaterial({
    uniforms: { ...haze, map: { value: map }, k: { value: meta.scale * L.sky }, sunCol: { value: new THREE.Color(...L.sun).multiplyScalar(L.el || L.dark || T.id === "kolli" ? 0 : L.power * 9) }, low: { value: (meta.low * Math.PI) / 180 } },
    vertexShader: "varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 ); gl_Position = p.xyww; gl_Position.z = p.w * 0.99999; }",
    fragmentShader: THREE.ShaderChunk.fog_pars_fragment.replace("varying vec3 vHaze;", "") + `
      varying vec3 d; uniform sampler2D map; uniform float k, low; uniform vec3 sunCol;
      void main(){ vec3 n = normalize(d); float e = asin(clamp(n.y, -1.0, 1.0));
        vec2 uv = vec2(atan(n.z, n.x) / 6.2831853 + 0.5, (e + low) / (1.5707963 + low));
        vec3 c = pow(texture2D(map, clamp(uv, vec2(-9.0, 0.002), vec2(9.0, 0.998))).rgb, vec3(2.2)) * k;
        vec3 h = hazeColour(n); float s = dot(n, hzDir);
        c = mix(h, c, smoothstep(-0.01, 0.10 + 900.0 * hzP.x * 0.09, n.y));
        c += sunCol * (smoothstep(0.99990, 0.99996, s) + 0.02 * pow(max(s, 0.0), 900.0) + 0.0035 * pow(max(s, 0.0), 60.0));
        gl_FragColor = vec4(c, 1.0); }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), m);
  dome.frustumCulled = false; dome.renderOrder = 5;
  const env = await gfx.light(`${base}assets/sky/${T.id}.hdr`, T.style.winter ? [0.5, 0.52, 0.56] : T.style.dry ? [0.26, 0.2, 0.15] : [0.12, 0.13, 0.09]);
  const light = new THREE.DirectionalLight(new THREE.Color(...L.sun), L.power);
  light.castShadow = true;
  const S = gfx.q.shadow; light.shadow.mapSize.set(S, S);
  const c = light.shadow.camera; c.left = c.bottom = -75; c.right = c.top = 75; c.near = 1; c.far = 700;
  light.shadow.bias = -0.0004; light.shadow.normalBias = 0.06; light.shadow.radius = 1.6; light.shadow.intensity = L.dark ? 0.6 : 0.97;
  return { dome, env, light, sun, L, meta };
}

// Ground shared by near and far: which textures go where.
function groundMaterial(gfx, T, tx, sat, far, splat) {
  const st = T.style, m = tx.mean, g = st.ground, v3 = (a) => new THREE.Vector3(...a), L = LIGHT[T.id];
  const u = {
    sat: { value: sat }, farSat: { value: far }, splat: { value: splat }, tGrass: { value: tx[g.grass] }, tFloor: { value: tx[g.floor] }, tRock: { value: tx[g.rock] }, tBare: { value: tx[g.bare] }, tRockN: { value: tx[g.rock + "_n"] },
    mGrass: { value: v3(m[g.grass]) }, mFloor: { value: v3(m[g.floor]) }, mRock: { value: v3(m[g.rock]) }, mBare: { value: v3(m[g.bare]) },
    ext: { value: new THREE.Vector2(T.wide.ext, T.far.ext) }, tint: { value: v3(st.tint) }, snow: { value: st.winter ? 1 : 0 }, sea: { value: T.sea ? 1 : 0 }, snowline: { value: st.snowline || 1e5 }, rocky: { value: { jais: 0.15, stelvio: 0.05, monaco: 0.06 }[T.id] || 0 },
    green: { value: v3(st.winter ? [0.8, 0.84, 0.9] : st.grass ? st.grass.tint.map((c) => c * 0.34) : [0.3, 0.2, 0.12]) },
  };
  return mat(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, envMapIntensity: 1 }), (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW, vN;").replace("#include <fog_vertex>", "#include <fog_vertex>\nvW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vN = normal;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vW, vN; uniform sampler2D sat, farSat, splat, tGrass, tFloor, tRock, tBare, tRockN; uniform vec3 mGrass, mFloor, mRock, mBare, tint, green; uniform vec2 ext; uniform float snow, sea, snowline;
      float gRough; vec3 gBump; uniform float rocky;
      // How a texture differs from its own average: mostly light and dark, a little colour.
      vec3 rel( vec3 t, vec3 m ) { const vec3 l = vec3( 0.3, 0.6, 0.1 ); float k = dot( t, l ) / dot( m, l ); return mix( vec3( k ), min( t / m, vec3( k * 1.8 ) ), 0.3 ); }
      float h21( vec2 p ) { p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
      float vn( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + 1.0 ), f.x ), f.y ); }
      vec3 two( sampler2D t, vec2 p, float n ) { // two turns of the same picture, patchily mixed, hide the repeat
        vec3 a = texture2D( t, p ).rgb, b = texture2D( t, mat2( 0.8, 0.6, -0.6, 0.8 ) * p * 0.71 + 0.37 ).rgb; return mix( a, b, smoothstep( 0.35, 0.65, n ) ); }`)
      .replace("#include <map_fragment>", `
      if ( sea > 0.5 && vW.y < -0.3 ) discard;
      float dist = length( vHaze ); vec2 p = vW.xz; vec3 N = normalize( vN );
      vec2 su = p / ( 2.0 * ext.x ) + 0.5, fu = p / ( 2.0 * ext.y ) + 0.5;
      float inS = step( max( abs( p.x ), abs( p.y ) ), ext.x - 30.0 );
      vec3 S = mix( texture2D( farSat, vec2( fu.x, 1.0 - fu.y ) ).rgb, texture2D( sat, vec2( su.x, 1.0 - su.y ) ).rgb, inS );
      S = pow( S, vec3( 0.86 ) ) * 1.12;
      vec4 w = inS > 0.5 ? texture2D( splat, su ) : vec4( 0.2, 0.5, 0.3, 0.0 ); // trees, green, bare, built
      float n1 = vn( p * 0.045 ), n2 = vn( p * 0.31 ), n3 = vn( p * 0.011 );
      float slope = 1.0 - N.y, rock = smoothstep( 0.24 - rocky, 0.42 - rocky, slope + ( n2 - 0.5 ) * 0.16 + ( n1 - 0.5 ) * 0.08 );
      float near = 1.0 - smoothstep( 40.0, 420.0, dist );
      vec3 far3 = S, c = S; gRough = 1.0; gBump = vec3( 0.0 );
      if ( dist < 900.0 ) {
        float nn = n1 * 0.7 + n2 * 0.3;
        vec3 G = rel( two( tGrass, p * 0.30, nn ), mGrass ), F = rel( two( tFloor, p * 0.33, nn ), mFloor ), B = rel( two( tBare, p * 0.26, nn ), mBare );
        G *= mix( vec3( 1.0 ), rel( two( tGrass, p * 0.043, n3 ), mGrass ), 0.5 ); F *= mix( vec3( 1.0 ), rel( two( tFloor, p * 0.05, n3 ), mFloor ), 0.4 ); B *= mix( vec3( 1.0 ), rel( two( tBare, p * 0.04, n3 ), mBare ), 0.5 );
        vec3 a3 = pow( abs( N ), vec3( 4.0 ) ); a3 /= a3.x + a3.y + a3.z;
        vec3 q = vW * 0.13; vec3 R = texture2D( tRock, q.zy ).rgb * a3.x + texture2D( tRock, q.xz ).rgb * a3.y + texture2D( tRock, q.xy ).rgb * a3.z;
        vec3 R2 = texture2D( tRock, q.zy * 0.23 ).rgb * a3.x + texture2D( tRock, q.xz * 0.23 ).rgb * a3.y + texture2D( tRock, q.xy * 0.23 ).rgb * a3.z;
        R = mix( vec3( 1.0 ), rel( R, mRock ), 0.75 ) * mix( vec3( 1.0 ), rel( R2, mRock ), 0.6 );
        float sl = dot( S, vec3( 0.3, 0.6, 0.1 ) );
        vec3 cG = G * mix( green, S, 0.35 + 0.65 * ( 1.0 - near ) ) , cF = F * mix( mFloor * 0.62, S, 0.25 + 0.75 * ( 1.0 - near ) ), cB = B * mix( mBare * 0.8, S * 1.1, 0.5 + 0.5 * ( 1.0 - near ) );
        vec3 cR = R * mix( mRock * 1.15, sl * vec3( 1.12, 0.98, 0.82 ) * 1.0 + S * 0.35, 0.5 + 0.3 * ( 1.0 - near ) );
        float t = w.x + w.y + w.z + w.w + 1e-3; w /= t;
        // Crisp, noisy edges between what grows where.
        vec4 e = w + ( vec4( n2, 1.0 - n2, n1, 0.5 ) - 0.5 ) * 0.35 * step( 0.02, w ); e = pow( max( e, 0.0 ), vec4( 3.0 ) ); e /= dot( e, vec4( 1.0 ) ) + 1e-4;
        c = cF * e.x + cG * e.y + cB * ( e.z + e.w );
        c = mix( c, cR, rock );
        if ( snow > 0.5 ) {
          vec3 W = vec3( 0.80, 0.84, 0.90 ) * mix( vec3( 1.0 ), rel( two( tGrass, p * 0.21, nn ), mGrass ), 0.55 ) * ( 0.93 + 0.1 * n1 );
          float r2 = smoothstep( 0.34, 0.52, slope + ( n2 - 0.5 ) * 0.22 + ( n1 - 0.5 ) * 0.16 );
          c = mix( W, cR * vec3( 0.62, 0.66, 0.74 ), r2 ); gRough = mix( 0.75, 1.0, r2 );
        }
        vec3 bn = ( texture2D( tRockN, q.zy ).xyz * a3.x + texture2D( tRockN, q.xz ).xyz * a3.y + texture2D( tRockN, q.xy ).xyz * a3.z ) * 2.0 - 1.0;
        gBump = vec3( bn.x, 0.0, bn.y ) * ( 0.25 + 0.75 * rock ) * ( 1.0 - smoothstep( 200.0, 900.0, dist ) ) * ( snow > 0.5 ? 0.45 : 0.8 );
        c = mix( c, far3, smoothstep( 350.0, 900.0, dist ) * ( snow > 0.5 ? 0.0 : 1.0 ) );
      }
      if ( snow > 0.5 && dist >= 900.0 ) c = vec3( 0.80, 0.84, 0.90 );
      if ( snow > 0.5 ) { float r2 = smoothstep( 0.34, 0.56, slope + ( n1 - 0.5 ) * 0.2 + ( n3 - 0.5 ) * 0.12 ); c = mix( c, mix( vec3( 0.82, 0.85, 0.91 ), vec3( 0.13, 0.14, 0.165 ), r2 ), smoothstep( 300.0, 900.0, dist ) ); }
      c = mix( c, vec3( 0.82, 0.85, 0.9 ), smoothstep( snowline - 60.0, snowline + 160.0, vW.y + ( n1 - 0.5 ) * 200.0 - slope * 420.0 ) );
      // Under trees it's dark.
      c *= 1.0 - 0.22 * w.x * ( 1.0 - snow ) * near;
      diffuseColor.rgb = clamp( c * tint, 0.0, 0.95 );`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRough;")
      .replace("#include <normal_fragment_maps>", "normal = normalize( normal + ( viewMatrix * vec4( gBump, 0.0 ) ).xyz );");
  }, "ground");
}

export async function makeLand(gfx, T, base) {
  const st = T.style, g = st.ground, names = new Set([g.grass, g.floor, g.rock, g.bare]), tx = { mean: await (await fetch(base + "assets/tex/mean.json")).json() };
  const [sat, far] = await Promise.all([gfx.load(`${base}tracks/${T.id}/sat.jpg`, { repeat: false }), gfx.load(`${base}tracks/${T.id}/far.jpg`, { repeat: false }),
    ...[...names].map((n) => gfx.load(`${base}assets/tex/${n}.jpg`).then((t) => { tx[n] = t; })), gfx.load(`${base}assets/tex/${g.rock}_n.jpg`, { srgb: false }).then((t) => { tx[g.rock + "_n"] = t; })]);
  // What grows where, softened so the 10 m squares don't show.
  const C = T.cover, sp = new Uint8Array(C * C * 4);
  for (let i = 0; i < C * C; i++) {
    const c = T.C[i], o = i * 4;
    if (c === 10 || c === 95) sp[o] = 255; else if (c === 20) { sp[o + 1] = 150; sp[o + 2] = 105; } else if (c === 30 || c === 40 || c === 90 || c === 100) sp[o + 1] = 255; else if (c === 50) { sp[o + 3] = 150; sp[o + 1] = 105; } else sp[o + 2] = 255;
  }
  const splat = new THREE.DataTexture(sp, C, C); splat.magFilter = THREE.LinearFilter; splat.minFilter = THREE.LinearMipmapLinearFilter; splat.generateMipmaps = true; splat.needsUpdate = true;
  const M = groundMaterial(gfx, T, tx, sat, far, splat);
  const group = new THREE.Group();

  // Press the ground down a little under the tarmac so it can't poke through.
  const N1 = T.N1, H = Float32Array.from(T.H), S = T.size, cell = T.cell, sunk = new Uint8Array(H.length);
  for (let i = 0; i < T.n; i++) {
    if (T.flag[i] & 1) continue;
    const r = T.half[i] + 0.4;
    for (let x = Math.floor((T.x[i] - r) / cell); x <= (T.x[i] + r) / cell; x++) for (let z = Math.floor((T.z[i] - r) / cell); z <= (T.z[i] + r) / cell; z++) {
      if ((x * cell - T.x[i]) ** 2 + (z * cell - T.z[i]) ** 2 > r * r) continue;
      for (const cx of x % 64 ? [Math.floor(x / 64)] : [x / 64, x / 64 - 1]) for (const cz of z % 64 ? [Math.floor(z / 64)] : [z / 64, z / 64 - 1]) {
        const k = T.chunkAt.get(cx + "," + cz); if (k === undefined) continue;
        const o = k * N1 * N1 + (z - cz * 64) * N1 + (x - cx * 64);
        if (!sunk[o]) { sunk[o] = 1; H[o] -= 0.22; }
      }
    }
  }
  // Four levels of detail share the same points; each chunk has a hem hanging down to hide seams.
  const lods = [1, 2, 4, 8].map((s) => {
    const a = [], n = 64 / s, at = (x, z) => z * s * N1 + x * s;
    for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) a.push(at(x, z), at(x, z + 1), at(x + 1, z), at(x + 1, z), at(x, z + 1), at(x + 1, z + 1));
    const hem = N1 * N1, edge = (side, i) => hem + side * N1 + i * s, top = (side, i) => [at(i, 0), at(i, n), at(0, i), at(n, i)][side];
    for (let q = 0; q < 4; q++) for (let i = 0; i < n; i++) { const A = top(q, i), B = top(q, i + 1), c = edge(q, i), d = edge(q, i + 1); if (q === 0 || q === 3) a.push(A, B, c, B, d, c); else a.push(A, c, B, B, c, d); }
    return new THREE.BufferAttribute(new Uint16Array(a), 1);
  });
  const chunks = [];
  T.chunks.forEach(([cx, cz], k) => {
    const P = new Float32Array((N1 * N1 + 4 * N1) * 3), Q = new Int8Array((N1 * N1 + 4 * N1) * 4), o = k * N1 * N1;
    const h = (x, z) => (x >= 0 && z >= 0 && x < N1 && z < N1 ? T.H[o + z * N1 + x] : T.ground(cx * S + x * cell, cz * S + z * cell));
    let lo = 1e9, hi = -1e9;
    for (let z = 0; z < N1; z++) for (let x = 0; x < N1; x++) {
      const i = z * N1 + x, y = H[o + i]; P[i * 3] = x * cell; P[i * 3 + 1] = y; P[i * 3 + 2] = z * cell; lo = Math.min(lo, y); hi = Math.max(hi, y);
      const nx = h(x - 1, z) - h(x + 1, z), nz = h(x, z - 1) - h(x, z + 1), l = Math.hypot(nx, 2 * cell, nz); Q[i * 4] = (nx / l) * 127; Q[i * 4 + 1] = ((2 * cell) / l) * 127; Q[i * 4 + 2] = (nz / l) * 127;
    }
    for (let q = 0; q < 4; q++) for (let i = 0; i < N1; i++) {
      const f = [i, 64 * N1 + i, i * N1, i * N1 + 64][q], t = N1 * N1 + q * N1 + i;
      P[t * 3] = P[f * 3]; P[t * 3 + 1] = P[f * 3 + 1] - 9; P[t * 3 + 2] = P[f * 3 + 2]; for (let c = 0; c < 4; c++) Q[t * 4 + c] = Q[f * 4 + c];
    }
    const ge = new THREE.BufferGeometry(); ge.setAttribute("position", new THREE.BufferAttribute(P, 3)); ge.setAttribute("normal", new THREE.BufferAttribute(Q, 4, true)); ge.setIndex(lods[3]);
    ge.boundingSphere = new THREE.Sphere(new THREE.Vector3(S / 2, (lo + hi) / 2, S / 2), Math.hypot(S * 0.71, (hi - lo) / 2 + 9));
    const m = new THREE.Mesh(ge, M); m.position.set(cx * S, 0, cz * S); m.receiveShadow = true; m.castShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
    m.userData.c = [(cx + 0.5) * S, (cz + 0.5) * S]; group.add(m); chunks.push(m);
  });

  // The wider country, with a hole where the detailed ground is.
  const ring = (A, cells, ext, y, inside, sink) => {
    const W = cells + 1, s = (2 * ext) / cells, P = new Float32Array(W * W * 3), Q = new Int8Array(W * W * 4), I = [], cov = new Uint8Array(W * W);
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const i = z * W + x, X = x * s - ext, Z = z * s - ext; cov[i] = inside(X, Z) ? 1 : 0;
      P[i * 3] = X; P[i * 3 + 1] = A[i] - (cov[i] ? sink : 0); P[i * 3 + 2] = Z;
      const a = A[x ? i - 1 : i], b = A[x < cells ? i + 1 : i], c = A[z ? i - W : i], d = A[z < cells ? i + W : i], l = Math.hypot(a - b, 2 * s, c - d); Q[i * 4] = ((a - b) / l) * 127; Q[i * 4 + 1] = ((2 * s) / l) * 127; Q[i * 4 + 2] = ((c - d) / l) * 127;
    }
    const t = 16, out = [];
    for (let bz = 0; bz < cells; bz += cells / t) for (let bx = 0; bx < cells; bx += cells / t) {
      const J = [];
      for (let z = bz; z < bz + cells / t; z++) for (let x = bx; x < bx + cells / t; x++) { const a = z * W + x, b = a + 1, c = a + W, d = c + 1; if (cov[a] + cov[b] + cov[c] + cov[d] < 4) J.push(a, c, b, b, c, d); }
      if (J.length) out.push(J);
    }
    const pa = new THREE.BufferAttribute(P, 3), na = new THREE.BufferAttribute(Q, 4, true);
    for (const J of out) {
      const ge = new THREE.BufferGeometry(); ge.setAttribute("position", pa); ge.setAttribute("normal", na); ge.setIndex(new THREE.BufferAttribute(new Uint32Array(J), 1));
      const b = new THREE.Box3(), v = new THREE.Vector3(); for (const i of J) b.expandByPoint(v.fromArray(P, i * 3)); ge.boundingSphere = b.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(ge, M); m.matrixAutoUpdate = false; m.userData.far = true; group.add(m);
    }
  };
  const inNear = (x, z) => T.chunkAt.has(Math.floor(x / S) + "," + Math.floor(z / S)) && T.chunkAt.has(Math.floor((x - 1) / S) + "," + Math.floor((z - 1) / S));
  ring(T.W, T.wide.cells, T.wide.ext, 0, inNear, 5);
  const e = T.wide.ext - 260; ring(T.F, T.far.cells, T.far.ext, 0, (x, z) => Math.abs(x) < e && Math.abs(z) < e, 60);

  group.userData.update = (p, k = 1) => {
    for (const m of chunks) {
      const d = Math.hypot(m.userData.c[0] - p.x, m.userData.c[1] - p.z) * k, l = d < 330 ? 0 : d < 700 ? 1 : d < 1400 ? 2 : 3;
      if (m.userData.l !== l) { m.userData.l = l; m.geometry.setIndex(lods[l]); }
      m.castShadow = d < 420;
    }
  };
  return { group, sat, M };
}

export function makeSea(gfx, T, sat, light) {
  // Ripples: many small waves added up, tiling.
  const n = 256, d = new Uint8Array(n * n * 4), W = [];
  let sd = 5; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) { const f = 2 + Math.floor(r() * r() * 26), a = r() * 6.28; W.push([Math.round(Math.cos(a) * f), Math.round(Math.sin(a) * f), r() * 6.28, 1 / (f + 2)]); }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let a = 0, b = 0; for (const [u, v, p, k] of W) { const c = Math.cos(((u * x + v * y) / n) * 6.2832 + p) * k; a += c * u; b += c * v; }
    const o = (y * n + x) * 4; d[o] = 128 + a * 7; d[o + 1] = 128 + b * 7; d[o + 2] = 255; d[o + 3] = 255;
  }
  const nor = new THREE.DataTexture(d, n, n); nor.wrapS = nor.wrapT = THREE.RepeatWrapping; nor.magFilter = THREE.LinearFilter; nor.minFilter = THREE.LinearMipmapLinearFilter; nor.generateMipmaps = true; nor.anisotropy = 8; nor.needsUpdate = true;
  const u = { nor: { value: nor }, sat: { value: sat }, ext: { value: T.wide.ext }, deep: { value: new THREE.Color(...(T.id === "monaco" ? [0.004, 0.045, 0.075] : T.style.winter ? [0.006, 0.022, 0.034] : [0.005, 0.032, 0.05])) } };
  const m = mat(new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0, envMapIntensity: 1 }), (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW;").replace("#include <fog_vertex>", "#include <fog_vertex>\nvW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; uniform sampler2D nor, sat; uniform float ext; uniform vec3 deep; vec2 wv; float dF;")
      .replace("#include <map_fragment>", `vec2 p = vW.xz; dF = length( vHaze );
        vec2 a = texture2D( nor, p * 0.011 + uTime * vec2( 0.006, 0.004 ) ).xy + texture2D( nor, p * vec2( 0.034, -0.031 ) + uTime * vec2( -0.012, 0.009 ) ).xy - 1.0;
        vec2 b = texture2D( nor, p * 0.13 + uTime * vec2( 0.03, -0.02 ) ).xy - 0.5;
        wv = a * 0.62 + b * 0.5 * ( 1.0 - smoothstep( 60.0, 500.0, dF ) );
        vec2 s2 = p / ( 2.0 * ext ) + 0.5; vec3 S = texture2D( sat, vec2( s2.x, 1.0 - s2.y ) ).rgb; float in1 = step( max( abs( p.x ), abs( p.y ) ), ext - 20.0 );
        float shallow = smoothstep( 0.05, 0.3, S.g ) * in1;
        vec3 c = mix( deep, S * vec3( 0.42, 0.75, 0.75 ) + deep, 0.25 + 0.5 * shallow );
        float foam = smoothstep( 0.42, 0.8, a.x * a.y * 9.0 + shallow * 0.35 ) * smoothstep( 0.16, 0.34, S.r ) * in1;
        diffuseColor.rgb = mix( c, vec3( 0.75, 0.8, 0.82 ), foam * 0.7 );`)
      .replace("#include <normal_fragment_maps>", "float fl = 1.0 / ( 1.0 + dF * 0.0016 ); normal = normalize( ( viewMatrix * vec4( normalize( vec3( wv.x * 0.42 * fl, 1.0, wv.y * 0.42 * fl ) ), 0.0 ) ).xyz ); roughnessFactor = mix( 0.12, 0.32, 1.0 - fl );")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = roughness;");
  }, "sea");
  const g = new THREE.CircleGeometry(40000, 64); g.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = false; mesh.frustumCulled = false;
  return mesh;
}
