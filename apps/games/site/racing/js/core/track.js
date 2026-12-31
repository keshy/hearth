// A real place, as the game knows it: where the road goes, how high the ground
// is anywhere, what grows there, and what you'd hit. No graphics in here, so
// every device (and the tests) agree on all of it.

import { STYLE } from "./places.js";

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (x, z) => (Math.imul(x, 73856093) ^ Math.imul(z, 19349663)) >>> 0;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function undelta(src, rows, cols, y0, q) {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += cols) {
    let v = 0;
    for (let c = 0; c < cols; c++) { v = (v + src[i + c]) & 65535; out[i + c] = y0 + v * q; }
  }
  return out;
}

// Smooth, repeatable bumps for driving on rough ground.
function bump(x, z) {
  return Math.sin(x * 1.7 + Math.sin(z * 0.9) * 2) * Math.sin(z * 1.9 + Math.sin(x * 1.1) * 2);
}

export const SURF = {
  road: { mu: 1, drag: 0, bump: 0, dust: 0 },
  kerb: { mu: 0.95, drag: 0, bump: 0.012, dust: 0 },
  gravel: { mu: 0.72, drag: 0.02, bump: 0.012, dust: 1 },
  grass: { mu: 0.66, drag: 0.035, bump: 0.02, dust: 0.5 },
  dirt: { mu: 0.7, drag: 0.03, bump: 0.022, dust: 1 },
  forest: { mu: 0.62, drag: 0.05, bump: 0.03, dust: 0.6 },
  rock: { mu: 0.78, drag: 0.02, bump: 0.035, dust: 0.7 },
  snow: { mu: 0.42, drag: 0.05, bump: 0.018, dust: 1.2 },
  water: { mu: 0.35, drag: 0.4, bump: 0, dust: 0 },
};

export class Track {
  static SURF = SURF;
  constructor(meta, road, near, wide, extras, strip = null) {
    if (strip && strip.track !== meta.id) throw new Error("Drag strip belongs to a different track");
    Object.assign(this, meta);
    this.meta = meta;
    this.strip = strip;
    this.style = STYLE[meta.id];
    const n = meta.n;
    this.R = new Float32Array(road);
    const f = (k) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = this.R[i * 6 + k]; return a; };
    this.x = f(0); this.y = f(1); this.z = f(2); this.half = f(3); this.bank = f(4); this.line = f(5);
    this.tx = new Float32Array(n); this.tz = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = this.idx(i - 1), b = this.idx(i + 1), dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    this.N1 = meta.chunk + 1;
    this.size = meta.cell * meta.chunk;
    this.H = undelta(new Uint16Array(near), 0, this.N1, meta.y0, meta.hq);
    this.chunkAt = new Map(meta.chunks.map((c, i) => [c[0] + "," + c[1], i]));
    const W = meta.wide.cells + 1, F = meta.far.cells + 1;
    this.W = undelta(new Uint16Array(wide, 0, W * W), 0, W, meta.wide.y0, meta.wide.hq);
    this.F = undelta(new Uint16Array(wide, W * W * 2, F * F), 0, F, meta.wide.y0, meta.wide.hq);
    this.C = new Uint8Array(wide, (W * W + F * F) * 2, meta.cover * meta.cover);
    this.buildings = extras.buildings;
    this.side = extras.side;
    this.flag = new Uint8Array(n); // 1 bridge, 2 tunnel
    for (const [a, b] of meta.bridges) for (let i = a; i <= b; i++) this.flag[i] |= 1;
    for (const [a, b] of meta.tunnels) for (let i = a; i <= b; i++) this.flag[i] |= 2;
    this.startAt = this.loop ? 0 : 42; this.endAt = this.loop ? this.length : this.length - 170; this.runM = this.endAt - this.startAt;
    this.index();
    if (strip) this.levelDragStrip(strip);
    this.curves();
    this.rails();
    this.solids();
    this.plant();
  }

  idx(i) { const n = this.n; return this.loop ? ((i % n) + n) % n : clamp(i, 0, n - 1); }

  // Grade the drag layout and its shoulders so the quarter-mile is a level
  // launch test, with a smooth approach and runoff into the rest of the circuit.
  levelDragStrip({ start, distance }) {
    const finish = start + distance;
    const level = (this.at(start).y + this.at(finish).y) / 2;
    const from = start - 48, to = finish + 148;
    const eased = (t) => { const k = clamp(t, 0, 1); return k * k * (3 - 2 * k); };
    const grade = (s) => eased(Math.min(s - from, to - s) / 36);
    for (let i = Math.ceil(from / this.ds); i < Math.min(this.n, Math.ceil(to / this.ds)); i++) {
      const amount = grade(i * this.ds);
      this.y[i] += (level - this.y[i]) * amount;
      this.bank[i] *= 1 - amount;
    }

    const a = this.at(from), b = this.at(to), size = this.size, cell = this.meta.cell;
    const minX = Math.floor((Math.min(a.x, b.x) - 20) / size), maxX = Math.floor((Math.max(a.x, b.x) + 20) / size);
    const minZ = Math.floor((Math.min(a.z, b.z) - 20) / size), maxZ = Math.floor((Math.max(a.z, b.z) + 20) / size);
    const loc = {};
    for (let cx = minX; cx <= maxX; cx++) for (let cz = minZ; cz <= maxZ; cz++) {
      const chunk = this.chunkAt.get(`${cx},${cz}`);
      if (chunk === undefined) continue;
      for (let z = 0; z < this.N1; z++) for (let x = 0; x < this.N1; x++) {
        this.locate(cx * size + x * cell, cz * size + z * cell, loc.i ?? -1, loc);
        const amount = grade(loc.s) * eased((loc.half + 7 - loc.d) / 7);
        const i = chunk * this.N1 ** 2 + z * this.N1 + x;
        this.H[i] += (loc.y - 0.18 - this.H[i]) * amount;
      }
    }
  }

  // ---- finding the road ----

  index() {
    const G = (this.gridCell = 32), g = new Map();
    for (let i = 0; i < this.n; i++) {
      const k = Math.floor(this.x[i] / G) * 65536 + Math.floor(this.z[i] / G);
      let a = g.get(k); if (!a) g.set(k, (a = [])); a.push(i);
    }
    this.grid = g;
  }

  nearest(x, z, hint = -1) {
    let bi = -1, bd = 1e18;
    const X = this.x, Z = this.z;
    if (hint >= 0) {
      for (let k = -5; k <= 5; k++) {
        const i = this.idx(hint + k), d = (X[i] - x) ** 2 + (Z[i] - z) ** 2;
        if (d < bd) { bd = d; bi = i; }
      }
      const h = this.half[bi] + 3;
      if (bd < h * h) return bi;
    }
    const G = this.gridCell, cx = Math.floor(x / G), cz = Math.floor(z / G);
    for (let r = 1; r <= 7; r += 3) {
      for (let a = cx - r; a <= cx + r; a++) for (let b = cz - r; b <= cz + r; b++) {
        const c = this.grid.get(a * 65536 + b);
        if (c) for (const i of c) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
      }
      if (bi >= 0 && bd < (r * G) ** 2) return bi;
    }
    for (let i = 0; i < this.n; i += 6) { const d = (X[i] - x) ** 2 + (Z[i] - z) ** 2; if (d < bd) { bd = d; bi = i; } }
    return bi;
  }

  // Where (x, z) is relative to the road: i, t between samples, s along it,
  // lat to the right of the centre, y of the road surface there.
  locate(x, z, hint = -1, o = {}) {
    let i = this.nearest(x, z, hint);
    const a0 = this.idx(i - 1), b0 = this.idx(i + 1);
    const dn = b0 === i ? -1 : (this.x[b0] - this.x[i]) * (x - this.x[i]) + (this.z[b0] - this.z[i]) * (z - this.z[i]);
    if (dn < 0 && a0 !== i) i = a0;
    const j = this.idx(i + 1);
    let dx = this.x[j] - this.x[i], dz = this.z[j] - this.z[i];
    const L2 = dx * dx + dz * dz || 1;
    let t = ((x - this.x[i]) * dx + (z - this.z[i]) * dz) / L2;
    o.over = this.loop ? 0 : i === 0 && t < 0 ? t * Math.sqrt(L2) : j === this.n - 1 && t > 1 ? (t - 1) * Math.sqrt(L2) : 0;
    t = clamp(t, 0, 1);
    const px = this.x[i] + dx * t, pz = this.z[i] + dz * t;
    // Blend the sideways direction between samples so it doesn't jump in bends.
    let tx = this.tx[i] + (this.tx[j] - this.tx[i]) * t, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * t;
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    o.i = i; o.t = t; o.s = (i + t) * this.ds;
    o.tx = tx; o.tz = tz;
    o.lat = (x - px) * -tz + (z - pz) * tx;
    o.d = Math.hypot(x - px, z - pz);
    o.half = this.half[i] + (this.half[j] - this.half[i]) * t;
    o.bank = this.bank[i] + (this.bank[j] - this.bank[i]) * t;
    o.cy = this.y[i] + (this.y[j] - this.y[i]) * t;
    o.y = o.cy - o.bank * clamp(o.lat, -o.half - 1.5, o.half + 1.5);
    o.flag = this.flag[i];
    return o;
  }

  // A point on the road: s metres along, lat to the right.
  at(s, lat = 0, o = {}) {
    let u = s / this.ds;
    if (this.loop) u = ((u % this.n) + this.n) % this.n; else u = clamp(u, 0, this.n - 1.001);
    const i = Math.floor(u), t = u - i, j = this.idx(i + 1);
    const m = (a) => a[i] + (a[j] - a[i]) * t;
    let tx = m(this.tx), tz = m(this.tz); const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    o.i = i; o.tx = tx; o.tz = tz; o.half = m(this.half); o.bank = m(this.bank);
    o.x = m(this.x) - tz * lat; o.z = m(this.z) + tx * lat; o.y = m(this.y) - o.bank * lat;
    return o;
  }

  // ---- ground ----

  ground(x, z) {
    const S = this.size, c = this.meta.cell, cx = Math.floor(x / S), cz = Math.floor(z / S);
    const k = this.chunkAt.get(cx + "," + cz);
    if (k === undefined) return this.wideAt(x, z);
    const u = (x - cx * S) / c, v = (z - cz * S) / c;
    return this.tri(this.H, k * this.N1 * this.N1, this.N1, u, v);
  }

  tri(A, o, w, u, v) {
    const i = Math.min(w - 2, Math.max(0, Math.floor(u))), j = Math.min(w - 2, Math.max(0, Math.floor(v))), fx = clamp(u - i, 0, 1), fz = clamp(v - j, 0, 1);
    const p = o + j * w + i, a = A[p], b = A[p + 1], c_ = A[p + w], d = A[p + w + 1];
    return fx + fz < 1 ? a + (b - a) * fx + (c_ - a) * fz : d + (c_ - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  wideAt(x, z) {
    const { ext, cells } = this.meta.wide, s = (2 * ext) / cells;
    if (Math.abs(x) >= ext || Math.abs(z) >= ext) {
      const e = this.meta.far.ext, q = (2 * e) / this.meta.far.cells;
      return this.tri(this.F, 0, this.meta.far.cells + 1, (x + e) / q, (z + e) / q);
    }
    return this.tri(this.W, 0, cells + 1, (x + ext) / s, (z + ext) / s);
  }

  coverAt(x, z) {
    const e = this.meta.wide.ext, C = this.meta.cover, i = Math.floor(((x + e) / (2 * e)) * C), j = Math.floor(((z + e) / (2 * e)) * C);
    return i < 0 || j < 0 || i >= C || j >= C ? 0 : this.C[j * C + i];
  }

  surfAt(x, z) {
    const st = this.style;
    if (st.winter) return SURF.snow;
    switch (this.coverAt(x, z)) {
      case 10: case 95: return SURF.forest;
      case 30: case 40: case 90: case 100: return SURF.grass;
      case 20: return st.dry ? SURF.dirt : SURF.grass;
      case 50: return SURF.gravel;
      case 60: return st.dry ? SURF.dirt : SURF.rock;
      case 70: return SURF.snow;
      default: return SURF.dirt;
    }
  }

  // What a wheel at (x, z), roughly at height y, is standing on.
  // Fills o with h (height) and surf.
  contact(x, z, y, loc, o) {
    this.locate(x, z, loc.i ?? -1, loc);
    const a = Math.abs(loc.lat), e = loc.half;
    if (!loc.over && a < e + 2.6) {
      const deck = loc.flag & 1;
      if (!deck || (a < e + 1.6 && y > loc.y - 2.5)) {
        if (a < e + 0.15) { o.h = loc.y; o.surf = this.wet || SURF.road; if (a > e - 0.2 && this.style.kerbs && this.kerb[loc.i]) { o.surf = SURF.kerb; o.h += Math.max(0, Math.sin(loc.s * 9)) * 0.02; } return o; }
        if (deck) { o.h = loc.y; o.surf = this.wet || SURF.road; return o; }
        const g = this.ground(x, z), t = clamp((a - e - 0.6) / 2, 0, 1);
        o.surf = this.style.winter ? SURF.snow : a < e + 1.2 ? SURF.gravel : this.surfAt(x, z);
        o.h = loc.y + (g - loc.y) * t + bump(x, z) * o.surf.bump * t;
        return o;
      }
    }
    const g = this.ground(x, z);
    if (this.sea && g < 0.1) { o.h = Math.max(g, -1.6); o.surf = SURF.water; return o; }
    o.surf = this.surfAt(x, z);
    // Side roads are smooth and grippy too.
    if (this.onSide(x, z)) { o.surf = this.wet || SURF.road; o.h = g; return o; }
    o.h = g + bump(x, z) * o.surf.bump;
    return o;
  }

  // ---- the shape of the road ahead ----

  curves() {
    const n = this.n, k = (this.k = new Float32Array(n));
    for (let i = 0; i < n; i++) {
      const a = this.idx(i - 2), b = this.idx(i + 2);
      const s = this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b], c = this.tx[a] * this.tx[b] + this.tz[a] * this.tz[b];
      k[i] = Math.atan2(s, c) / (4 * this.ds); // + turns right
    }
    this.kerb = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (Math.abs(k[i]) > 0.009) for (let j = -4; j <= 4; j++) this.kerb[this.idx(i + j)] = 1;
  }

  bendAhead(s, metres) {
    const start = Math.floor(s / this.ds);
    const end = Math.floor((s + metres) / this.ds);
    let curvature = this.k[this.idx(start)], distance = 0;
    for (let i = start + 1; i <= end; i++) {
      const k = this.k[this.idx(i)];
      if (Math.abs(k) > Math.abs(curvature)) {
        curvature = k;
        distance = i * this.ds - s;
      }
    }
    return { curvature, distance };
  }

  // ---- barriers, only where they'd really be ----

  rails() {
    const n = this.n, st = this.style;
    this.railOff = 1.05;
    this.rail = [new Uint8Array(n), new Uint8Array(n)]; // left, right: 0 none, 1 rail, 2 wall/parapet
    for (let s = 0; s < 2; s++) {
      const sg = s ? 1 : -1, r = this.rail[s];
      for (let i = 0; i < n; i++) {
        if (this.flag[i]) { r[i] = 2; continue; }
        if (st.rails === "all") { r[i] = 1; continue; }
        const e = this.half[i];
        const g = (d) => this.ground(this.x[i] - this.tz[i] * sg * (e + d), this.z[i] + this.tx[i] * sg * (e + d));
        const y = this.y[i];
        if (y - g(8) > 2.6 || y - g(15) > 5.5) r[i] = 1;
      }
      // Join short gaps, forget short stubs.
      const runs = (v, min, to) => { let i = 0; while (i < n) { if ((r[i] > 0) === v) { let j = i; while (j < n && (r[j] > 0) === v) j++; if (j - i < min) for (let k = i; k < j; k++) r[k] = to; i = j; } else i++; } };
      runs(false, 9, 1); runs(true, 6, 0);
      for (let i = 0; i < n; i++) if (this.flag[i]) r[i] = 2;
    }
    // Side roads get a way through.
    const o = {};
    for (const [w, , pts] of this.side) {
      for (let q = 0; q < pts.length - 1; q++) {
        const [ax, az] = pts[q], [bx, bz] = pts[q + 1], L = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.ceil(L / 2));
        for (let c = 0; c <= m; c++) {
          const x = ax + ((bx - ax) * c) / m, z = az + ((bz - az) * c) / m;
          this.locate(x, z, -1, o);
          const a = Math.abs(o.lat);
          if (o.d > o.half + 3.5 || a < o.half - 1 || (o.flag & 3)) continue;
          if (Math.abs(this.ground(x, z) - o.y) > 1.6) continue;
          const gap = Math.ceil((w + 2) / this.ds), r = this.rail[o.lat > 0 ? 1 : 0];
          for (let k = -gap; k <= gap; k++) { const i = this.idx(o.i + k); if (r[i] === 1) r[i] = 0; }
        }
      }
    }
  }

  // ---- things you can hit ----

  solids() {
    this.hit = new Map();
    this.HC = 16;
    this.edges = [];
    const add = (x, z, v) => { const k = Math.floor(x / 16) * 65536 + Math.floor(z / 16); let a = this.hit.get(k); if (!a) this.hit.set(k, (a = [])); if (a[a.length - 1] !== v) a.push(v); };
    this.addSolid = add;
    this.built = new Set(); // 6 m squares with a building in them: nothing grows there
    for (const b of this.buildings) {
      const p = b[0];
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let i = 0; i < p.length; i++) {
        const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length], L = Math.hypot(bx - ax, bz - az);
        x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); z0 = Math.min(z0, az); z1 = Math.max(z1, az);
        const id = this.edges.push([ax, az, bx, bz]) - 1;
        for (let d = 0; d <= L; d += 4) add(ax + ((bx - ax) * d) / (L || 1), az + ((bz - az) * d) / (L || 1), -1 - id);
        add(bx, bz, -1 - id);
      }
      for (let x = x0 - 3; x <= x1 + 3; x += 6) for (let z = z0 - 3; z <= z1 + 3; z += 6) this.built.add(Math.floor(x / 6) * 65536 + Math.floor(z / 6));
    }
    this.sideCells = new Map();
    for (const [w, un, pts] of this.side) for (let q = 0; q < pts.length - 1; q++) {
      const [ax, az] = pts[q], [bx, bz] = pts[q + 1], L = Math.hypot(bx - ax, bz - az) || 1, seg = [ax, az, (bx - ax) / L, (bz - az) / L, L, w, un];
      for (let d = 0; d <= L + 8; d += 8) {
        const x = ax + seg[2] * Math.min(d, L), z = az + seg[3] * Math.min(d, L);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const k = Math.floor(x / 16 + a) * 65536 + Math.floor(z / 16 + b);
          let c = this.sideCells.get(k); if (!c) this.sideCells.set(k, (c = [])); if (!c.includes(seg)) c.push(seg);
        }
      }
    }
  }

  onSide(x, z, pad = 0) {
    const c = this.sideCells.get(Math.floor(x / 16) * 65536 + Math.floor(z / 16));
    if (!c) return false;
    for (const [ax, az, dx, dz, L, w] of c) {
      const t = (x - ax) * dx + (z - az) * dz;
      if (t > -1 && t < L + 1 && Math.abs((x - ax) * -dz + (z - az) * dx) < w + pad) return true;
    }
    return false;
  }

  // Trees where trees really are, one by one, the same for everybody.
  plant() {
    const st = this.style, S = this.size, o = {};
    this.trees = []; // per chunk: Float32Array of x, y, z, size, turn
    this.treeKinds = []; // and what each one is
    const all = (this.trunks = []);
    for (const [cx, cz] of this.meta.chunks) {
      const r = rng(hash2(cx, cz)), out = [], names = [], sp = st.spacing, m = Math.floor(S / sp);
      for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) {
        const x = (cx + (a + r()) / m) * S, z = (cz + (b + r()) / m) * S, p = r(), size = r(), turn = r(), pick = r();
        const c = this.coverAt(x, z);
        const mix = c === 10 || c === 95 ? st.trees : c === 20 ? st.shrubs : c === 30 || c === 40 || c === 100 || c === 90 ? st.meadow : c === 50 ? st.town : c === 60 ? st.bare : null;
        if (!mix || p > mix.p) continue;
        this.locate(x, z, -1, o);
        const clear = Math.abs(o.d) - o.half;
        if (clear < st.verge) continue;
        if (this.built.has(Math.floor(x / 6) * 65536 + Math.floor(z / 6)) || this.onSide(x, z, 1.2)) continue;
        const y = this.ground(x, z);
        if (this.sea && y < 1.2) continue;
        if (Math.hypot(this.ground(x + 2, z) - y, this.ground(x, z + 2) - y) / 2 > (st.steep ?? 1.1)) continue;
        let w = pick, k = mix.of[0];
        for (const q of mix.of) { if ((w -= q[1]) <= 0) { k = q; break; } }
        const h = k[2] + (k[3] - k[2]) * size * size;
        out.push(x, y, z, h, turn); names.push(k[0]);
        if (h > 3 && clear < 160) { const id = all.push([x, z, 0.12 + h * 0.018]) - 1; this.addSolid(x, z, id); }
      }
      this.trees.push(new Float32Array(out)); this.treeKinds.push(names);
    }
  }

  // The soft edge of the world: how far past the limit (x, z) is, 0 inside.
  outside(x, z) { return Math.max(0, Math.max(Math.abs(x), Math.abs(z)) - (this.meta.wide.ext - 150)); }

  nameAt(s) {
    let r = "";
    for (const [a, nm] of this.names) if (a <= s + 1) r = nm;
    return r;
  }
}

async function gunzip(buf) {
  const s = new Response(buf).body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(s).arrayBuffer();
}

export async function loadTrack(id, base = "./tracks/", onBytes = () => {}, strip = null) {
  const get = async (f) => { const r = await fetch(`${base}${id}/${f}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); const b = await r.arrayBuffer(); onBytes(b.byteLength); return b; };
  const [meta, road, near, wide, extras] = await Promise.all([
    get("track.json").then((b) => JSON.parse(new TextDecoder().decode(b))),
    get("road.bin").then(gunzip), get("near.bin").then(gunzip), get("wide.bin").then(gunzip),
    get("extras.bin").then(gunzip).then((b) => JSON.parse(new TextDecoder().decode(b))),
  ]);
  return new Track(meta, road, near, wide, extras, strip);
}
