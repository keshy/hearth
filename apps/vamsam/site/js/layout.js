// Where everyone goes: a row for each generation, couples side by side,
// children under their parents, as few crossed lines as can be found quickly.
//
// layout(g, ids) gives {at: Map id → {x, row}, families: [{parents, kids}],
// couples: [[a, b]], rows}. x is in card widths, row 0 is the oldest.

import { untangle } from "./untangle.js";

// before is an earlier answer's {key, x}. People stay where they stood then,
// and make room for whoever is new; they only change places to save a crossing.
export function layout(g, ids, { before = null, effort = 1 } = {}) {
  const here = new Set(ids);
  const P = (id) => g.get(id);
  const rel = (id, k) => P(id)[k].filter((x) => here.has(x));
  if (!here.size) return { at: new Map(), families: [], couples: [], rows: 0, key: "", x: {} };

  // Two people with a child stand together whether or not they're down as a couple.
  const beside = (id) => [...new Set([...rel(id, "partners"), ...rel(id, "children").flatMap((k) => rel(k, "parents"))])].filter((x) => x !== id);

  // ---- couples share a row, unless one is the other's ancestor ----
  const group = new Map([...here].map((id) => [id, id]));
  const find = (x) => { while (group.get(x) !== x) x = group.get(x); return x; };
  const kidsOf = (r) => [...here].filter((x) => find(x) === r).flatMap((x) => rel(x, "children")).map(find);
  const reaches = (a, b) => {
    const seen = new Set(), todo = kidsOf(a);
    while (todo.length) { const x = todo.pop(); if (x === b) return true; if (!seen.has(x)) { seen.add(x); todo.push(...kidsOf(x)); } }
    return false;
  };
  for (const id of here) for (const q of beside(id)) {
    const a = find(id), b = find(q);
    if (a !== b && !reaches(a, b) && !reaches(b, a)) group.set(b, a);
  }
  const roots = [...new Set([...here].map(find))];
  const members = new Map(roots.map((r) => [r, []]));
  for (const id of here) members.get(find(id)).push(id);
  const down = new Map(), upw = new Map();
  for (const r of roots) {
    down.set(r, [...new Set(members.get(r).flatMap((x) => rel(x, "children")).map(find))].filter((x) => x !== r));
    upw.set(r, [...new Set(members.get(r).flatMap((x) => rel(x, "parents")).map(find))].filter((x) => x !== r));
  }

  // ---- rows ----
  // Walk out from one household: parents one row up, children one down. That
  // keeps brothers, sisters and cousins level however far back each side goes.
  const row = new Map();
  for (const start of roots) {
    if (row.has(start)) continue;
    const mine = [start];
    row.set(start, 0);
    for (const r of mine) {
      for (const [list, by] of [[upw, -1], [down, 1]]) for (const n of list.get(r)) if (!row.has(n)) { row.set(n, row.get(r) + by); mine.push(n); }
    }
    // Where someone married into another generation, children still go below.
    for (let round = 0, moved = true; moved && round < mine.length; round++) {
      moved = false;
      for (const r of mine) for (const d of down.get(r)) if (row.get(d) <= row.get(r) && !reaches(d, r)) { row.set(d, row.get(r) + 1); moved = true; }
    }
    const top = Math.min(...mine.map((r) => row.get(r)));
    for (const r of mine) row.set(r, row.get(r) - top);
  }
  const low = Math.min(...row.values());
  for (const r of roots) row.set(r, row.get(r) - low);
  const rows = Math.max(...row.values()) + 1;

  // ---- order within a row ----
  // In a couple, whoever has more partners stands between them.
  for (const m of members.values()) {
    if (m.length < 3) continue;
    const start = [...m].sort((a, b) => beside(a).length - beside(b).length)[0], line = [], seen = new Set();
    const walk = (x) => { if (seen.has(x)) return; seen.add(x); line.push(x); beside(x).filter((y) => m.includes(y)).forEach(walk); };
    walk(start); m.forEach(walk);
    m.splice(0, m.length, ...line);
  }
  const order = Array.from({ length: rows }, () => []);
  // Start from a walk down the families, so relatives begin near each other.
  const placed = new Set();
  const place = (r) => {
    if (placed.has(r)) return;
    placed.add(r);
    order[row.get(r)].push(r);
    down.get(r).forEach(place);
    upw.get(r).forEach(place);
  };
  [...roots].sort((a, b) => row.get(a) - row.get(b) || (P(a).at - P(b).at)).forEach(place);

  const x = new Map(); // person → x
  const width = (r) => members.get(r).length;
  const GAP = 0.55; // between households
  const spread = (blocks) => { let at = 0; for (const r of blocks) { members.get(r).forEach((m, i) => x.set(m, at + i)); at += width(r) + GAP; } };
  order.forEach(spread);
  const mid = (ids) => ids.reduce((s, i) => s + x.get(i), 0) / ids.length;
  const eldestFirst = (a, b) => (P(a).born || "9999").localeCompare(P(b).born || "9999") || P(a).at - P(b).at;

  // want is where a household would like its middle to be.
  const want = (r, dir) => {
    const pulls = [];
    for (const m of members.get(r)) {
      const off = members.get(r).indexOf(m) - (width(r) - 1) / 2;
      if (dir !== "down") { const ps = rel(m, "parents"); if (ps.length) pulls.push(mid(ps) - off); }
      if (dir !== "up") { const ks = rel(m, "children"); if (ks.length) pulls.push(mid(ks) - off * 0.2); }
    }
    return pulls.length ? pulls.reduce((a, b) => a + b, 0) / pulls.length : null;
  };
  const centre = (r) => mid(members.get(r));

  // settle gives a row the positions nearest to those wanted, in this order
  // and without overlaps (least squares, by pooling neighbours that collide).
  const settle = (blocks, dir) => {
    let off = 0;
    const pools = [];
    const offs = blocks.map((r, i) => { if (i) off += (width(blocks[i - 1]) + width(r)) / 2 + GAP; return off; });
    blocks.forEach((r, i) => {
      const w = want(r, dir);
      let pool = { sum: (w ?? centre(r)) - offs[i], n: 1, from: i };
      if (w === null) pool = { sum: pool.sum * 0.05, n: 0.05, from: i };
      while (pools.length && pools.at(-1).sum / pools.at(-1).n > pool.sum / pool.n) { const q = pools.pop(); pool = { sum: q.sum + pool.sum, n: q.n + pool.n, from: q.from }; }
      pools.push(pool);
    });
    pools.forEach((p, k) => {
      const to = pools[k + 1]?.from ?? blocks.length;
      for (let i = p.from; i < to; i++) {
        const c = p.sum / p.n + offs[i];
        members.get(blocks[i]).forEach((m, j) => x.set(m, c + j - (width(blocks[i]) - 1) / 2));
      }
    });
  };
  // A couple stands so that each is on the side of their own parents.
  const turn = (r) => {
    const m = members.get(r);
    if (m.length !== 2) return;
    const [a, b] = m.map((i) => { const ps = rel(i, "parents"); return ps.length ? mid(ps) : null; });
    const c = centre(r);
    if ((a ?? c) > (b ?? c) + 1e-6) { m.reverse(); m.forEach((i, j) => x.set(i, c + j - 0.5)); }
  };
  const lines = () => {
    const out = [];
    for (const id of here) { const ps = rel(id, "parents"); if (ps.length) out.push([row.get(find(ps[0])), mid(ps), x.get(id), row.get(find(id)), ps.join()]); }
    return out;
  };
  const crossings = () => {
    const ls = lines();
    let n = 0;
    for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) {
      const a = ls[i], b = ls[j];
      if (a[4] !== b[4] && a[0] < b[3] && b[0] < a[3] && (a[1] - b[1]) * (a[2] - b[2]) < -1e-9) n++;
    }
    return n + ls.reduce((s, l) => s + Math.abs(l[1] - l[2]), 0) * 1e-3;
  };

  const key = [...here].sort().map((id) => [id, P(id).born, rel(id, "parents").sort(), rel(id, "partners").sort()].join()).join(";");
  const stood = (id) => before?.x?.[id], known = [...here].filter((id) => Number.isFinite(stood(id))).length;
  const steady = known > 0 && known >= here.size / 2, same = steady && before.key === hash(key);

  let best = null;
  const keep = () => { const c = crossings(); if (!best || c < best.c - 1e-9) best = { c, x: new Map(x), order: order.map((o) => [...o]), members: new Map([...members].map(([k, v]) => [k, [...v]])) }; };
  const rounds = steady ? 0 : here.size > 250 ? 10 : 24;
  if (steady) resume();
  for (let i = 0; i < rounds; i++) {
    const dir = i % 2 ? "down" : "up";
    const seq = dir === "up" ? order.keys() : [...order.keys()].reverse();
    for (const n of seq) {
      const blocks = order[n];
      if (dir === "up") blocks.forEach(turn);
      const to = new Map(blocks.map((r) => [r, want(r, dir) ?? centre(r)]));
      blocks.sort((a, b) => {
        const d = to.get(a) - to.get(b);
        if (Math.abs(d) > 1e-6) return d;
        const kid = (r) => members.get(r).find((m) => rel(m, "parents").length) ?? r;
        return eldestFirst(kid(a), kid(b));
      });
      settle(blocks, dir);
    }
    keep();
  }
  if (best) {
    order.forEach((_, i) => { order[i] = best.order[i]; });
    best.members.forEach((v, k) => members.set(k, v));
  }
  const byParents = new Map();
  for (const id of [...here].sort(eldestFirst)) {
    const ps = rel(id, "parents"), k = [...ps].sort().join();
    if (!ps.length) continue;
    if (!byParents.has(k)) byParents.set(k, { parents: ps, kids: [] });
    byParents.get(k).kids.push(id);
  }
  if (!same) untangle(order, members, [...byParents.values()], { effort, gentle: steady });
  order.forEach(spread);
  // With the order fixed, pull everyone between their parents and children.
  for (let i = 0; i < 12; i++) for (const n of i % 2 ? [...order.keys()].reverse() : order.keys()) settle(order[n], "both");

  // resume puts each row back in the order it was in. Someone new goes beside
  // the brother or sister next in age, else near their parents or children.
  function resume() {
    const spot = new Map([...here].filter((id) => Number.isFinite(stood(id))).map((id) => [id, stood(id)]));
    const mean = (l) => { const v = l.map((i) => spot.get(i)).filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const nextTo = (id) => {
      const kin = [...new Set(rel(id, "parents").flatMap((p) => rel(p, "children")))].filter((s) => spot.has(s)).sort(eldestFirst), elder = kin.filter((s) => eldestFirst(s, id) < 0).at(-1), younger = kin.find((s) => eldestFirst(s, id) > 0);
      if (elder && younger && spot.get(elder) > spot.get(younger)) return spot.get(elder) - 0.01;
      return elder ? spot.get(elder) + 0.01 : younger ? spot.get(younger) - 0.01 : mean(rel(id, "parents")) ?? mean(rel(id, "children"));
    };
    for (let left = [...here].filter((id) => !spot.has(id)), n = -1; left.length && left.length !== n;) {
      n = left.length;
      // A husband or wife goes on the outside, away from their partner's family.
      left = left.filter((id) => { const mate = members.get(find(id)).find((m) => spot.has(m)), v = mate !== undefined ? spot.get(mate) + 0.02 : nextTo(id); if (v === null) return true; spot.set(id, v); return false; });
    }
    for (const m of members.values()) if (m.length === 2 && m.every((i) => spot.has(i))) m.sort((a, b) => spot.get(a) - spot.get(b));
    order.forEach((r, i) => { const at = new Map(r.map((h, j) => [h, mean(members.get(h).filter((m) => Number.isFinite(stood(m)))) ?? mean(members.get(h)) ?? 1e6 + j])); order[i] = [...r].sort((a, b) => at.get(a) - at.get(b)); });
  }

  const lo = Math.min(...x.values()), hi = Math.max(...x.values());
  const at = new Map([...here].map((id) => [id, { x: x.get(id) - (lo + hi) / 2, row: row.get(find(id)) }]));
  const families = new Map();
  for (const id of here) {
    const ps = rel(id, "parents").sort((a, b) => x.get(a) - x.get(b));
    if (!ps.length) continue;
    const k = ps.join();
    if (!families.has(k)) families.set(k, { parents: ps, kids: [] });
    families.get(k).kids.push(id);
  }
  const couples = [];
  for (const id of here) for (const q of rel(id, "partners")) if (id < q) couples.push([id, q].sort((a, b) => x.get(a) - x.get(b)));
  return { at, families: [...families.values()], couples, rows, key: hash(key), x: Object.fromEntries([...x].map(([id, v]) => [id, Math.round((v - (lo + hi) / 2) * 100) / 100])) };
}

const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0; return `${s.length}-${h.toString(36)}`; };
