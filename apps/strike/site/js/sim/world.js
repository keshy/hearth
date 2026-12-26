// The solid world: a painted map becomes boxes to walk on, bump into and
// shoot through, plus the zones (bomb sites, spawns, rescue) and a walking
// grid the bots find their way on. Meters, y up; the map's x runs east and
// its y becomes z (south).

import { CELL } from "../data/maps.js";

export const U = 0.0254;
export const PLAYER = {
  half: 16 * U, // half the body's width
  height: 72 * U,
  duckHeight: 54 * U,
  eye: 64 * U,
  duckEye: 46 * U,
  step: 18 * U,
  gravity: 800 * U,
  jump: 301.99 * U,
  accelerate: 5.5,
  airAccelerate: 12,
  airWish: 30 * U,
  friction: 5.2,
  stopSpeed: 80 * U,
};

const H = { wall: 6, inside: 3.2, low: 1.0, crate: 1.1, stack: 2.4, barrel: 1.1, roof: 3.2, roofThick: 0.3, sill: 1.0, lintel: 2.1, tree: 6, bed: 0.75 };
const SOLID = new Set(["#", "W", "w", "=", "c", "C", "o", "t", "m", "~"]);
const UNDER = new Set(["c", "C", "o", "m", "="]); // takes the ceiling of the cells round it
const ROOFED = new Set(["r", "a", "b", "h", "W", "w"]);

export function paintGrid(map) {
  const g = Array.from({ length: map.h }, () => Array(map.w).fill("#"));
  for (const [x, y, w, h, ch] of map.paint) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (g[j]?.[i] !== undefined) g[j][i] = ch;
  }
  return g.map((row) => row.join(""));
}

const floorOf = (ch) => (ch >= "1" && ch <= "6" ? (ch.charCodeAt(0) - 48) * 0.4 : 0);

// Merge runs of the same cell into as few boxes as possible.
function mergeCells(grid, test) {
  const runs = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (!test(ch)) { x++; continue; }
      let e = x;
      while (e + 1 < row.length && row[e + 1] === ch) e++;
      runs.push({ x, y, w: e - x + 1, h: 1, ch });
      x = e + 1;
    }
  });
  const out = [];
  const open = new Map();
  for (const r of runs) {
    const key = `${r.x},${r.w},${r.ch}`;
    const prev = open.get(key);
    if (prev && prev.y + prev.h === r.y) prev.h++;
    else {
      open.set(key, r);
      out.push(r);
    }
  }
  return out;
}

export class World {
  constructor(map) {
    this.map = map;
    this.grid = paintGrid(map);
    this.w = map.w;
    this.h = map.h;
    this.size = [map.w * CELL, map.h * CELL];
    this.boxes = [];
    this.roofs = this.roofGrid();
    this.build();
    this.index();
    this.zones();
  }

  cell(x, z) {
    const i = Math.floor(x / CELL);
    const j = Math.floor(z / CELL);
    return this.grid[j]?.[i] ?? "#";
  }

  // Which cells have a ceiling: the indoor ones, and any crate, barrel, bed or
  // counter standing among them.
  roofGrid() {
    const roof = this.grid.map((row) => [...row].map((ch) => ROOFED.has(ch)));
    for (let pass = 0, more = true; more && pass < 8; pass++) {
      more = false;
      const add = [];
      this.grid.forEach((row, j) => [...row].forEach((ch, i) => {
        if (roof[j][i] || !UNDER.has(ch)) return;
        const near = [roof[j - 1]?.[i], roof[j + 1]?.[i], roof[j]?.[i - 1], roof[j]?.[i + 1]].filter(Boolean).length;
        if (near >= 2) add.push([i, j]);
      }));
      for (const [i, j] of add) { roof[j][i] = true; more = true; }
    }
    return roof.map((row) => row.map((r) => (r ? "r" : ".")).join(""));
  }

  // Is this cell a doorway or window in a tall wall: wall at both ends of the
  // gap, and outdoors on one side?
  overDoor(i, j) {
    const at = (a, b) => this.grid[b]?.[a];
    if (!"rw".includes(at(i, j))) return false;
    const outside = (a, b) => { const ch = at(a, b); return ch !== undefined && ch !== "#" && this.roofs[b][a] !== "r"; };
    const wallAlong = (di, dj) => {
      for (let k = 1; k <= 4; k++) {
        const ch = at(i + di * k, j + dj * k);
        if (ch === "#") return true;
        if (!ch || !"rw".includes(ch)) return false;
      }
      return false;
    };
    return (wallAlong(1, 0) && wallAlong(-1, 0) && (outside(i, j - 1) || outside(i, j + 1)))
      || (wallAlong(0, 1) && wallAlong(0, -1) && (outside(i - 1, j) || outside(i + 1, j)));
  }

  roofedAt(x, z) {
    return this.roofs[Math.floor(z / CELL)]?.[Math.floor(x / CELL)] === "r";
  }

  // Open sea: past the rail there's nothing to stand on or to hit.
  voidAt(x, z) {
    const ch = this.grid[Math.floor(z / CELL)]?.[Math.floor(x / CELL)];
    return ch === "~" || (ch === undefined && !!this.map.sea);
  }

  add(min, max, kind, extra = {}) {
    const b = { id: this.boxes.length, min, max, kind, ...extra };
    this.boxes.push(b);
    return b;
  }

  build() {
    const c = CELL;
    const full = (r, y0, y1, kind) => this.add([r.x * c, y0, r.y * c], [(r.x + r.w) * c, y1, (r.y + r.h) * c], kind, { cells: r });
    for (const r of mergeCells(this.grid, (ch) => ch === "#")) full(r, 0, H.wall, "wall");
    for (const r of mergeCells(this.grid, (ch) => ch === "W")) full(r, 0, H.inside, "inside");
    for (const r of mergeCells(this.grid, (ch) => ch === "w")) {
      full(r, 0, H.sill, "sill");
      full(r, H.lintel, H.inside, "lintel");
    }
    for (const r of mergeCells(this.grid, (ch) => ch === "=")) full(r, 0, H.low, "low");
    for (const r of mergeCells(this.grid, (ch) => ch === "C")) full(r, 0, H.stack, "stack");
    for (const r of mergeCells(this.grid, (ch) => ch >= "1" && ch <= "6")) full(r, 0, floorOf(r.ch), "step");
    for (const r of mergeCells(this.roofs, (ch) => ch === "r")) full(r, H.roof, H.roof + H.roofThick, "roof");
    // The wall carries on above doors and windows in the tall outside walls.
    this.grid.forEach((row, j) => [...row].forEach((ch, i) => {
      if (this.overDoor(i, j)) this.add([i * c, H.roof + H.roofThick, j * c], [(i + 1) * c, H.wall, (j + 1) * c], "header");
    }));
    this.grid.forEach((row, j) => {
      [...row].forEach((ch, i) => {
        const cx = (i + 0.5) * c;
        const cz = (j + 0.5) * c;
        if (ch === "c") this.add([cx - 0.85, 0, cz - 0.85], [cx + 0.85, H.crate, cz + 0.85], "crate", { pen: true });
        if (ch === "o") this.add([cx - 0.45, 0, cz - 0.45], [cx + 0.45, H.barrel, cz + 0.45], "barrel", { pen: true });
        if (ch === "t") this.add([cx - 0.4, 0, cz - 0.4], [cx + 0.4, H.tree, cz + 0.4], "tree");
        if (ch === "m") this.add([cx - 0.5, 0, cz - 0.95], [cx + 0.5, H.bed, cz + 0.95], "bed", { pen: true });
      });
    });
    for (const r of mergeCells(this.grid, (ch) => ch === "~")) full(r, 0, 12, "void");
    // The edge of the world.
    const [W, D] = this.size;
    const edge = this.map.sea ? "void" : "edge";
    this.add([-2, 0, -2], [0, 12, D + 2], edge);
    this.add([W, 0, -2], [W + 2, 12, D + 2], edge);
    this.add([-2, 0, -2], [W + 2, 12, 0], edge);
    this.add([-2, 0, D], [W + 2, 12, D + 2], edge);
  }

  // A bucket of boxes per cell, so a body or a bullet only checks what's near.
  index() {
    this.buckets = Array.from({ length: (this.w + 2) * (this.h + 2) }, () => []);
    for (const b of this.boxes) {
      const i0 = Math.max(-1, Math.floor(b.min[0] / CELL)), i1 = Math.min(this.w, Math.floor((b.max[0] - 1e-6) / CELL));
      const j0 = Math.max(-1, Math.floor(b.min[2] / CELL)), j1 = Math.min(this.h, Math.floor((b.max[2] - 1e-6) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.buckets[(j + 1) * (this.w + 2) + (i + 1)].push(b);
    }
    this.stamp = new Uint32Array(this.boxes.length);
    this.tick = 0;
  }

  bucket(i, j) {
    if (i < -1 || j < -1 || i > this.w || j > this.h) return [];
    return this.buckets[(j + 1) * (this.w + 2) + (i + 1)];
  }

  near(minX, minZ, maxX, maxZ) {
    const out = [];
    this.tick++;
    for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++)
      for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++)
        for (const b of this.bucket(i, j)) if (this.stamp[b.id] !== this.tick) { this.stamp[b.id] = this.tick; out.push(b); }
    return out;
  }

  zones() {
    this.spawns = { t: [], ct: [] };
    this.sites = {};
    this.hostageSpots = [];
    this.rescue = [];
    const buy = { t: [], ct: [] };
    this.grid.forEach((row, j) => {
      [...row].forEach((ch, i) => {
        const p = [(i + 0.5) * CELL, 0, (j + 0.5) * CELL];
        if (ch === "T") (this.spawns.t.push(p), buy.t.push([i, j]));
        if (ch === "U") (this.spawns.ct.push(p), buy.ct.push([i, j]));
        if ("AaBb".includes(ch)) (this.sites[ch.toUpperCase()] ||= []).push([i, j]);
        if (ch === "h" || ch === "H") this.hostageSpots.push(p);
        if (ch === "R") this.rescue.push([i, j]);
      });
    });
    // Buy zones reach a few cells past the spawn.
    this.buy = {};
    for (const side of ["t", "ct"]) {
      const s = new Set();
      for (const [i, j] of buy[side]) for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) s.add(`${i + di},${j + dj}`);
      this.buy[side] = s;
    }
    this.siteCenter = {};
    for (const [k, cells] of Object.entries(this.sites)) {
      const cx = cells.reduce((a, [i]) => a + i, 0) / cells.length;
      const cz = cells.reduce((a, [, j]) => a + j, 0) / cells.length;
      this.siteCenter[k] = [(cx + 0.5) * CELL, 0, (cz + 0.5) * CELL];
    }
    this.rescueSet = new Set(this.rescue.map(([i, j]) => `${i},${j}`));
    // The middle of the rescue zones, snapped to a real rescue cell (two
    // zones far apart average to somewhere that's in neither).
    const rc = this.rescue.length ? this.rescue : buy.ct;
    const mid = rc.length ? [rc.reduce((a, [i]) => a + i, 0) / rc.length, rc.reduce((a, [, j]) => a + j, 0) / rc.length] : [0, 0];
    const best = rc.reduce((b, c) => (!b || Math.hypot(c[0] - mid[0], c[1] - mid[1]) < Math.hypot(b[0] - mid[0], b[1] - mid[1]) ? c : b), null);
    this.rescueCenter = best ? this.center(...best) : [0, 0, 0];
  }

  inBuyZone(side, p) {
    return this.buy[side]?.has(`${Math.floor(p[0] / CELL)},${Math.floor(p[2] / CELL)}`);
  }

  siteAt(p) {
    const ch = this.cell(p[0], p[2]);
    return "Aa".includes(ch) ? "A" : "Bb".includes(ch) ? "B" : null;
  }

  nearestRescue(p) {
    let best = null;
    for (const [i, j] of this.rescue) {
      const c = this.center(i, j);
      if (!best || Math.hypot(c[0] - p[0], c[2] - p[2]) < Math.hypot(best[0] - p[0], best[2] - p[2])) best = c;
    }
    return best || this.rescueCenter;
  }

  inRescue(p) {
    return this.rescueSet.has(`${Math.floor(p[0] / CELL)},${Math.floor(p[2] / CELL)}`);
  }

  // ---------- bodies ----------

  overlaps(min, max) {
    const out = [];
    for (const b of this.near(min[0], min[2], max[0], max[2])) {
      if (min[0] < b.max[0] && max[0] > b.min[0] && min[1] < b.max[1] && max[1] > b.min[1] && min[2] < b.max[2] && max[2] > b.min[2]) out.push(b);
    }
    return out;
  }

  // slide moves an upright box (feet at pos) by d along one axis, stopping at
  // whatever it touches. Returns true if something stopped it.
  slide(pos, half, height, axis, d) {
    if (d === 0) return false;
    pos[axis] += d;
    const min = [pos[0] - half, pos[1], pos[2] - half];
    const max = [pos[0] + half, pos[1] + height, pos[2] + half];
    let hit = false;
    for (const b of this.overlaps(min, max)) {
      hit = true;
      if (axis === 1) pos[1] = d > 0 ? b.min[1] - height - 1e-4 : b.max[1] + 1e-4;
      else {
        const lo = axis === 0 ? 0 : 2;
        pos[lo] = d > 0 ? Math.min(pos[lo], b.min[lo] - half - 1e-4) : Math.max(pos[lo], b.max[lo] + half + 1e-4);
      }
    }
    if (axis === 1 && pos[1] < 0) {
      pos[1] = 0;
      hit = true;
    }
    return hit;
  }

  fits(pos, half, height) {
    return this.overlaps([pos[0] - half, pos[1], pos[2] - half], [pos[0] + half, pos[1] + height, pos[2] + half]).length === 0;
  }

  // ---------- rays ----------

  // ray finds the first box a ray from o along unit dir d hits within len.
  // Returns { t, box, normal } or null. skip(box) can let a ray pass a box.
  ray(o, d, len, skip) {
    let best = null;
    if (d[1] < 0) {
      const t = -o[1] / d[1];
      if (t >= 0 && t < len && !this.voidAt(o[0] + d[0] * t, o[2] + d[2] * t)) best = { t, box: null, normal: [0, 1, 0] };
    }
    const end = [o[0] + d[0] * len, o[2] + d[2] * len];
    // Walk the cells the ray crosses.
    let i = Math.floor(o[0] / CELL), j = Math.floor(o[2] / CELL);
    const iEnd = Math.floor(end[0] / CELL), jEnd = Math.floor(end[1] / CELL);
    const si = Math.sign(d[0]), sj = Math.sign(d[2]);
    const tdi = si ? CELL / Math.abs(d[0]) : Infinity, tdj = sj ? CELL / Math.abs(d[2]) : Infinity;
    let tmi = si > 0 ? ((i + 1) * CELL - o[0]) / d[0] : si < 0 ? (i * CELL - o[0]) / d[0] : Infinity;
    let tmj = sj > 0 ? ((j + 1) * CELL - o[2]) / d[2] : sj < 0 ? (j * CELL - o[2]) / d[2] : Infinity;
    this.tick++;
    for (let n = 0; n < 400; n++) {
      for (const b of this.bucket(i, j)) {
        if (this.stamp[b.id] === this.tick) continue;
        this.stamp[b.id] = this.tick;
        if (b.kind === "void" || (skip && skip(b))) continue;
        const h = rayBox(o, d, b.min, b.max);
        if (h && h.t < len && (!best || h.t < best.t)) best = { t: h.t, box: b, normal: h.normal };
      }
      const tNext = Math.min(tmi, tmj);
      if ((i === iEnd && j === jEnd) || (best && best.t < tNext) || tNext > len) break;
      if (tmi < tmj) { i += si; tmi += tdi; } else { j += sj; tmj += tdj; }
    }
    return best;
  }

  clear(a, b) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(...d);
    if (len < 1e-6) return true;
    return !this.ray(a, d.map((v) => v / len), len - 0.05);
  }

  // ---------- the walking grid ----------

  walkable(i, j) {
    const ch = this.grid[j]?.[i];
    return ch !== undefined && !SOLID.has(ch);
  }

  floorAt(i, j) {
    return floorOf(this.grid[j]?.[i] ?? "#");
  }

  cellOf(p) {
    return [Math.floor(p[0] / CELL), Math.floor(p[2] / CELL)];
  }

  center(i, j) {
    return [(i + 0.5) * CELL, this.floorAt(i, j), (j + 0.5) * CELL];
  }

  // path finds cells from a to b (A*), stepping up at most one stair at a time.
  // Thirty bots ask all the time, so it keeps its working arrays between
  // calls: `run` marks which entries belong to this search.
  path(a, b) {
    const [ai, aj] = this.cellOf(a);
    const [bi, bj] = this.cellOf(b);
    if (!this.walkable(bi, bj)) return null;
    const W = this.w, N = W * this.h;
    const S = (this.search ||= { run: 0, seen: new Uint32Array(N), done: new Uint32Array(N), cost: new Float32Array(N), from: new Int32Array(N), heap: [], ways: this.ways() });
    const { seen, done, cost, from, heap, ways } = S;
    const run = ++S.run;
    const start = aj * W + ai, goal = bj * W + bi;
    if (ai < 0 || aj < 0 || ai >= W || aj >= this.h) return null;
    heap.length = 0;
    seen[start] = run;
    cost[start] = 0;
    from[start] = -1;
    push(heap, Math.hypot(bi - ai, bj - aj), start);
    while (heap.length) {
      const k = pop(heap);
      if (k === goal) {
        const out = [];
        for (let c = k; c !== -1; c = from[c]) out.push(this.center(c % W, Math.floor(c / W)));
        return out.reverse();
      }
      if (done[k] === run) continue;
      done[k] = run;
      const w = ways[k] || (k === start ? this.waysFrom(ai, aj) : []);
      for (const nk of w) {
        const di = (nk % W) - (k % W), dj = Math.floor(nk / W) - Math.floor(k / W);
        const c = cost[k] + (di && dj ? 1.414 : 1);
        if (seen[nk] === run && c >= cost[nk]) continue;
        seen[nk] = run;
        cost[nk] = c;
        from[nk] = k;
        push(heap, c + Math.hypot(bi - (nk % W), bj - Math.floor(nk / W)), nk);
      }
    }
    return null;
  }

  // ways lists, for every cell, the neighbours you can walk to.
  ways() {
    const out = [];
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) out.push(this.walkable(i, j) ? this.waysFrom(i, j) : null);
    return out;
  }

  waysFrom(i, j) {
    const out = [];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (!this.walkable(ni, nj)) continue;
      if (di && dj && (!this.walkable(ni, j) || !this.walkable(i, nj))) continue;
      if (this.floorAt(ni, nj) - this.floorAt(i, j) > 0.45) continue;
      out.push(nj * this.w + ni);
    }
    return out;
  }
}

// A small binary heap of [priority, cell].
function push(heap, f, k) {
  let i = heap.push([f, k]) - 1;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (heap[up][0] <= heap[i][0]) break;
    [heap[up], heap[i]] = [heap[i], heap[up]];
    i = up;
  }
}

function pop(heap) {
  const top = heap[0][1];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    for (let i = 0; ;) {
      const l = 2 * i + 1, r = l + 1;
      let m = i;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === i) break;
      [heap[m], heap[i]] = [heap[i], heap[m]];
      i = m;
    }
  }
  return top;
}

export function rayBox(o, d, min, max) {
  let tmin = -Infinity, tmax = Infinity, axis = -1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return null;
      continue;
    }
    let t1 = (min[a] - o[a]) / d[a], t2 = (max[a] - o[a]) / d[a];
    if (t1 > t2) [t1, t2] = [t2, t1];
    if (t1 > tmin) { tmin = t1; axis = a; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  const t = Math.max(0, tmin);
  const normal = [0, 0, 0];
  if (axis >= 0) normal[axis] = d[axis] > 0 ? -1 : 1;
  return { t, normal };
}

// ---------- moving a player, Counter-Strike style ----------

// move advances a body by dt. body: { pos, vel, onGround, duck (0..1) };
// cmd: { fwd, side (-1..1), yaw, jump, duck, walk }; maxSpeed is the weapon's.
export function move(world, body, cmd, dt, maxSpeed) {
  const P = PLAYER;
  // Crouching shrinks the body; standing up needs headroom.
  const wantDuck = cmd.duck ? 1 : 0;
  if (wantDuck > body.duck) body.duck = Math.min(1, body.duck + dt * 8);
  else if (wantDuck < body.duck) {
    const next = Math.max(0, body.duck - dt * 8);
    if (world.fits(body.pos, P.half, height(next))) body.duck = next;
  }
  const h = height(body.duck);

  let speed = maxSpeed;
  if (body.duck > 0.5) speed *= 0.34;
  else if (cmd.walk) speed *= 0.52;
  if (body.frozen) speed = 0;

  const sin = Math.sin(cmd.yaw), cos = Math.cos(cmd.yaw);
  // yaw 0 looks toward -z (north); forward = (-sin, -cos), right = (cos, -sin)
  let wx = -sin * cmd.fwd + cos * cmd.side;
  let wz = -cos * cmd.fwd - sin * cmd.side;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  const wish = Math.min(1, wl) * speed;
  const dir = wl > 0 ? [wx / Math.max(wl, 1e-9), wz / Math.max(wl, 1e-9)] : [0, 0];

  if (body.onGround) {
    // Friction
    const sp = Math.hypot(body.vel[0], body.vel[2]);
    if (sp > 0) {
      const drop = Math.max(sp, P.stopSpeed) * P.friction * dt;
      const k = Math.max(0, sp - drop) / sp;
      body.vel[0] *= k;
      body.vel[2] *= k;
    }
    accelerate(body.vel, dir, wish, P.accelerate, dt);
    if (cmd.jump && !body.jumpHeld && !body.frozen) {
      body.vel[1] = P.jump;
      body.onGround = false;
    }
  } else {
    accelerate(body.vel, dir, Math.min(wish, P.airWish), P.airAccelerate * (wish / Math.max(P.airWish, 1e-6)), dt);
  }
  body.jumpHeld = !!cmd.jump;
  if (!body.onGround) body.vel[1] -= P.gravity * dt;

  // Move across, trying a stair step if something blocks the way.
  const before = [...body.pos];
  const dx = body.vel[0] * dt, dz = body.vel[2] * dt;
  const hx = world.slide(body.pos, P.half, h, 0, dx);
  const hz = world.slide(body.pos, P.half, h, 2, dz);
  if ((hx || hz) && body.onGround) {
    const up = [...before];
    if (!world.slide(up, P.half, h, 1, P.step)) {
      world.slide(up, P.half, h, 0, dx);
      world.slide(up, P.half, h, 2, dz);
      world.slide(up, P.half, h, 1, -P.step - 0.01);
      const gained = Math.hypot(up[0] - before[0], up[2] - before[2]);
      const plain = Math.hypot(body.pos[0] - before[0], body.pos[2] - before[2]);
      if (gained > plain + 1e-4) body.pos.splice(0, 3, ...up);
    }
  }
  if (Math.abs(body.pos[0] - before[0] - dx) > 1e-6) body.vel[0] = (body.pos[0] - before[0]) / dt;
  if (Math.abs(body.pos[2] - before[2] - dz) > 1e-6) body.vel[2] = (body.pos[2] - before[2]) / dt;

  // Then up or down.
  // Standing bodies probe a little below their feet to stay on the ground.
  const vy = body.onGround ? -0.05 : body.vel[1] * dt;
  const hy = world.slide(body.pos, P.half, h, 1, vy);
  if (hy && vy < 0) {
    body.onGround = true;
    body.vel[1] = 0;
  } else {
    if (hy) body.vel[1] = 0;
    body.onGround = false; // walked off an edge, or still in the air
  }
  return body;
}

function accelerate(vel, dir, wish, accel, dt) {
  const current = vel[0] * dir[0] + vel[2] * dir[1];
  const add = wish - current;
  if (add <= 0) return;
  const a = Math.min(accel * wish * dt, add);
  vel[0] += a * dir[0];
  vel[2] += a * dir[1];
}

export const height = (duck) => PLAYER.height - (PLAYER.height - PLAYER.duckHeight) * duck;
export const eyeHeight = (duck) => PLAYER.eye - (PLAYER.eye - PLAYER.duckEye) * duck;
