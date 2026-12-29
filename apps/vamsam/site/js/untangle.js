// Finding the order of a big family with the fewest crossed lines. layout.js
// makes a first arrangement; this improves it, by moving one household along
// its row, turning couples round, and carrying a whole branch (someone's
// in-laws, or one child and everyone below) to the other side.
//
// The same family always comes out the same: chance here is a fixed sequence.

// rows: [[household]], changed in place. members: household → [person], in
// order, changed in place. families: [{parents: [person], kids: [person]}],
// kids eldest first. effort scales how long it looks. With gentle, the rows
// are how the family already stands, and nobody moves unless it saves a crossing.
export function untangle(rows, members, families, { effort = 1, gentle = false } = {}) {
  const H = rows.flat(), hi = new Map(H.map((h, i) => [h, i])), people = [], pi = new Map(), home = [], rowOf = [];
  rows.forEach((r, n) => r.forEach((h) => { rowOf[hi.get(h)] = n; for (const p of members.get(h)) { pi.set(p, people.length); people.push(p); home.push(hi.get(h)); } }));
  const F = families.map((f) => ({ ps: f.parents.map((p) => pi.get(p)), kids: f.kids.map((p) => pi.get(p)) }));
  const ups = H.map(() => []), downs = H.map(() => []), near = H.map(() => new Set());
  F.forEach((f, n) => {
    for (const k of f.kids) { ups[home[k]].push([k, n]); for (const p of f.ps) if (home[p] !== home[k]) { near[home[k]].add(home[p]); near[home[p]].add(home[k]); } }
    for (const h of new Set(f.ps.map((p) => home[p]))) downs[h].push(n);
  });
  let S = { rows: rows.map((r) => r.map((h) => hi.get(h))), line: H.map((h) => members.get(h).map((p) => pi.get(p))) };
  const copy = (s) => ({ rows: s.rows.map((r) => [...r]), line: s.line.map((l) => [...l]) });
  const pos = new Float64Array(people.length), src = new Float64Array(F.length);

  // Places are counted along the row from its middle, so that lines passing
  // more than one row can be compared too.
  const number = (n) => {
    let at = 0;
    for (const h of S.rows[n]) for (const p of S.line[h]) pos[p] = at++;
    for (const h of S.rows[n]) { for (const p of S.line[h]) pos[p] -= at / 2; }
    for (const h of S.rows[n]) for (const f of downs[h]) { let s = 0; for (const p of F[f].ps) s += pos[p]; src[f] = s / F[f].ps.length; }
  };

  // The lines crossed because u stands somewhere to the left of v.
  const cross = (u, v) => {
    let n = 0;
    for (const [, a] of ups[u]) for (const [, b] of ups[v]) if (a !== b && src[a] > src[b] + 1e-9) n++;
    for (const a of downs[u]) for (const b of downs[v]) for (const j of F[a].kids) for (const k of F[b].kids) if (pos[j] > pos[k]) n++;
    return n;
  };
  // All the lines crossed with h's, wherever they are in its row.
  const inside = (h) => {
    let n = 0, left = true;
    for (const o of S.rows[rowOf[h]]) { if (o === h) { left = false; continue; } n += left ? cross(o, h) : cross(h, o); }
    const own = S.line[h].flatMap((p) => ups[h].filter(([k]) => k === p).map(([, f]) => src[f]));
    for (let i = 1; i < own.length; i++) if (own[i - 1] > own[i] + 1e-9) n++;
    return n;
  };
  const pull = (h) => {
    let s = 0, n = 0;
    for (const [, f] of ups[h]) { s += src[f]; n++; }
    if (!n) for (const f of downs[h]) for (const k of F[f].kids) { s += pos[k]; n++; }
    return n ? s / n : null;
  };

  // cost: crossings first; then strangers standing among brothers and
  // sisters, long lines, and the younger before the elder.
  const cost = () => {
    let crossed = 0, soft = 0;
    for (const r of S.rows) {
      const ls = r.flatMap((h) => S.line[h].flatMap((p) => ups[h].filter(([k]) => k === p).map(([, f]) => f)));
      for (let i = 0; i < ls.length; i++) for (let j = i + 1; j < ls.length; j++) if (ls[i] !== ls[j] && src[ls[i]] > src[ls[j]] + 1e-9) crossed++;
    }
    F.forEach((f, n) => {
      let lo = Infinity, hi = -Infinity;
      f.kids.forEach((k, i) => { lo = Math.min(lo, pos[k]); hi = Math.max(hi, pos[k]); soft += Math.abs(pos[k] - src[n]) * 0.004; if (i && pos[f.kids[i - 1]] > pos[k]) soft += 0.01; });
      if (f.kids.length > 1) { const own = new Set(f.kids.map((k) => home[k])); for (const h of S.rows[rowOf[home[f.kids[0]]]]) if (!own.has(h) && pos[S.line[h][0]] > lo && pos[S.line[h][0]] < hi) soft += 0.12; }
    });
    return { crossed, all: crossed + soft / 4 };
  };

  // Only rows beside one that changed need looking at again.
  const stale = new Set(S.rows.keys());
  const touched = (n) => { number(n); for (const m of [n - 1, n, n + 1]) if (S.rows[m]) stale.add(m); };

  // Each household to the best place in its row, the rest staying as they are.
  function sift(n) {
    const r = S.rows[n];
    for (const h of [...r]) {
      const from = r.indexOf(h), aim = pull(h);
      let d = 0, best = 0, to = from, off = aim === null ? 0 : Math.abs(pos[S.line[h][0]] - aim);
      const look = (i) => { const o = aim === null ? 1e9 : Math.abs(pos[S.line[r[i]][0]] - aim); if (d < best || (d === best && !gentle && o < off - 0.5)) { best = d; to = i; off = o; } };
      for (let i = from - 1; i >= 0; i--) { d += cross(h, r[i]) - cross(r[i], h); look(i); }
      d = 0;
      for (let i = from + 1; i < r.length; i++) { d += cross(r[i], h) - cross(h, r[i]); look(i); }
      if (to !== from) { r.splice(from, 1); r.splice(to, 0, h); touched(n); }
    }
  }
  function turn(n) {
    for (const h of S.rows[n]) {
      if (S.line[h].length < 2 || !ups[h].length) continue;
      const was = gentle && inside(h);
      const mean = (p) => { const f = ups[h].find(([k]) => k === p); return f ? src[f[1]] : null; }, l = S.line[h], a = mean(l[0]), b = mean(l.at(-1)), c = (pos[l[0]] + pos[l.at(-1)]) / 2;
      if ((a ?? c) <= (b ?? c) + 1e-9) continue;
      l.reverse();
      touched(n);
      // Turning round moves the children's lines too; not worth it for nothing.
      if (gentle && inside(h) >= was) { l.reverse(); touched(n); }
    }
  }
  function tidy() {
    for (let round = 0; round < 8 && stale.size; round++) {
      const seq = [...stale].sort((a, b) => (round % 2 ? b - a : a - b));
      for (const n of seq) { stale.delete(n); turn(n); sift(n); stale.delete(n); }
    }
    stale.clear();
  }

  // branch is everyone reached from b without going through a, or null if
  // the two are joined some other way as well (cousins who married).
  const branch = (a, b) => {
    const seen = new Set([b]), todo = [b];
    while (todo.length) for (const x of near[todo.pop()]) {
      if (x === a) { if (!seen.has(a)) { const direct = near[a]; let ways = 0; for (const y of direct) if (seen.has(y)) ways++; if (ways > 1) return null; } continue; }
      if (!seen.has(x)) { seen.add(x); todo.push(x); }
    }
    return seen;
  };
  const cuts = [];
  for (let a = 0; a < H.length; a++) for (const b of near[a]) { const t = branch(a, b); if (t && t.size < H.length) cuts.push([a, t]); }

  // carry moves a branch beside the household it hangs from, on one side, or
  // to the end of every row, maybe mirrored.
  function carry([a, t], side, far, mirror) {
    const x = pos[S.line[a][0]];
    let moved = false;
    S.rows.forEach((r, n) => {
      const mine = r.filter((h) => t.has(h));
      if (!mine.length) return;
      if (mirror) { mine.reverse(); for (const h of mine) S.line[h].reverse(); }
      const rest = r.filter((h) => !t.has(h));
      let i = far ? (side < 0 ? 0 : rest.length) : rest.findIndex((h) => (side < 0 ? pos[S.line[h][0]] >= x : pos[S.line[h][0]] > x));
      if (i < 0) i = rest.length;
      rest.splice(i, 0, ...mine);
      if (!mirror && rest.every((h, j) => h === r[j])) return;
      S.rows[n] = rest;
      moved = true;
      stale.add(n - 1).add(n).add(n + 1);
    });
    stale.delete(-1); stale.delete(S.rows.length);
    return moved;
  }

  let seed = 7;
  const chance = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const all = () => S.rows.forEach((_, n) => number(n));
  all();
  let now = cost(), best = now, kept = copy(S);
  const better = (c) => c.crossed < best.crossed || (!gentle && c.all < best.all - 1e-9);
  tidy();
  const first = cost();
  if (better(first)) { best = now = first; kept = copy(S); } else { S = copy(kept); all(); }
  const tries = Math.round(effort * Math.min(400, 40 + cuts.length * 4) * Math.min(1, 150 / H.length));
  for (let i = 0; i < tries && cuts.length && best.crossed; i++) {
    const before = copy(S);
    if (!carry(cuts[chance(cuts.length)], chance(2) ? 1 : -1, chance(3) === 0, chance(2) === 0)) continue;
    all();
    tidy();
    const c = cost();
    // A little worse is allowed early on, as the way out of a dead end.
    if (c.all <= now.all + (1 - i / tries) * (chance(100) / 100)) now = c; else { S = before; all(); }
    if (better(c)) { best = c; kept = copy(S); }
  }
  rows.forEach((r, n) => r.splice(0, r.length, ...kept.rows[n].map((h) => H[h])));
  kept.line.forEach((l, h) => members.get(H[h]).splice(0, l.length, ...l.map((p) => people[p])));
  return best.crossed;
}
