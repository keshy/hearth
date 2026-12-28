// Spotting the same person in two trees. It only ever suggests: names repeat
// down a family, so a person decides.
import { year } from "./model.js";

const TITLES = new Set(["mr", "mrs", "ms", "miss", "dr", "sri", "smt", "shri", "late", "prof", "thiru", "thirumathi", "selvi", "jr", "sr"]);

// fold brings different spellings of a name together: Sheela and Shila,
// Lakshmi and Laxmi, Karthik and Kartik.
export function fold(name) {
  return String(name || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\s]/gu, " ").split(/\s+/).filter((w) => w && !TITLES.has(w))
    .map((w) => w.replace(/x/g, "ks").replace(/([tdbkgp])h/g, "$1").replace(/sh/g, "s").replace(/ee|ea/g, "i").replace(/oo/g, "u").replace(/w/g, "v").replace(/z/g, "s").replace(/y$/, "i").replace(/(.)\1+/g, "$1"));
}

function close(a, b) {
  if (a === b) return 1;
  if (a.length === 1 || b.length === 1) return a[0] === b[0] ? 0.4 : 0; // an initial
  if (Math.min(a.length, b.length) < 4 || a[0] !== b[0]) return 0; // Arun isn't Tarun
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  const s = 1 - row[b.length] / Math.max(a.length, b.length);
  return s >= 0.8 ? s : 0;
}

// alike is 0 to 1. One name matching out of one is worth less than two of two.
export function alike(a, b) {
  const A = fold(a), B = fold(b);
  if (!A.length || !B.length) return 0;
  const [few, many] = A.length <= B.length ? [A, B] : [B, A];
  const left = [...many];
  let sum = 0;
  for (const w of few) {
    let at = -1, best = 0;
    left.forEach((x, i) => { const c = close(w, x); if (c > best) { best = c; at = i; } });
    if (at < 0) return 0; // a name that fits nothing: Meena Ravi isn't Meena Gopal
    left.splice(at, 1);
    sum += best;
  }
  if (!few.some((w) => w.length > 1)) return 0;
  return (sum / few.length) * (few.length > 1 ? 1 : many.length > 1 ? 0.55 : 0.7);
}

const names = (p) => [p.name, p.aka].filter(Boolean);
export const nameMatch = (p, q) => Math.max(0, ...names(p).flatMap((a) => names(q).map((b) => alike(a, b))));

// likeness scores two people; 4 or more is worth asking about.
export function likeness(g, a, b) {
  const p = g.get(a), q = g.get(b);
  if (p.sex && q.sex && p.sex !== q.sex) return 0;
  const n = nameMatch(p, q);
  if (!n) return 0;
  let score = 3 * n;
  for (const [k, same] of [["born", 2], ["died", 1.5]]) {
    const x = year(p[k]), y = year(q[k]);
    if (!x || !y) continue;
    if (x === y) score += same; else if (Math.abs(x - y) <= 2) score += 0.5; else if (Math.abs(x - y) > 5) return 0; else score -= 1;
  }
  if (p.place && q.place && fold(p.place).some((w) => fold(q.place).includes(w))) score += 0.5;
  for (const k of ["parents", "partners", "children"]) {
    const left = q[k].map(g.get);
    for (const x of p[k].map(g.get)) {
      const at = left.findIndex((y) => y.id === x.id || nameMatch(x, y) >= 0.55);
      if (at >= 0) { score += 1.5; left.splice(at, 1); }
    }
  }
  return score;
}

const toldApart = (g, p, q) => p.all.some((x) => q.all.some((y) => g.raw.get(x).not?.includes(y) || g.raw.get(y).not?.includes(x)));

// suggestions pairs people in one tree with the same people in others, the
// likeliest first, each person once.
export function suggestions(g, tree) {
  const mine = g.list(tree).filter((p) => p.name), rest = g.list().filter((p) => p.tree !== g.treeOf(tree) && p.name);
  const out = [];
  for (const p of mine) for (const q of rest) {
    const score = likeness(g, p.id, q.id);
    if (score >= 4 && !toldApart(g, p, q)) out.push({ a: p.id, b: q.id, score });
  }
  const used = new Set();
  return out.sort((x, y) => y.score - x.score).filter(({ a, b }) => !used.has(a) && !used.has(b) && used.add(a) && used.add(b));
}

// joinPlan is everyone who'd become one person if a and b are: them, and
// from there their parents, partners, children and so on with the same names.
export function joinPlan(g, a, b) {
  const pairs = [], taken = new Set(), todo = [[g.get(a), g.get(b)]];
  while (todo.length) {
    const [p, q] = todo.shift();
    if (p.id === q.id || taken.has(p.id) || taken.has(q.id)) continue;
    taken.add(p.id); taken.add(q.id);
    pairs.push({ a: p.id, b: q.id });
    for (const k of ["parents", "partners", "children"]) {
      for (const x of p[k].map(g.get)) {
        const y = q[k].map(g.get).filter((c) => !taken.has(c.id) && c.id !== x.id && !(x.sex && c.sex && x.sex !== c.sex) && !toldApart(g, x, c))
          .map((c) => [nameMatch(x, c), c]).sort((m, n) => n[0] - m[0])[0];
        const apart = y && year(x.born) && year(y[1].born) && Math.abs(year(x.born) - year(y[1].born)) > 5;
        if (y && y[0] >= 0.55 && !apart) todo.push([x, y[1]]);
      }
    }
  }
  return pairs;
}

export const joinSteps = (pairs) => pairs.map(({ a, b }) => ({ id: b, set: { into: a } }));
export const apartSteps = (g, a, b) => [{ id: g.who(a), add: { not: [g.who(b)] } }];
// partSteps undoes joins: everyone folded into this person stands alone again.
export const partSteps = (g, id) => g.get(id).all.slice(1).flatMap((x) => [{ id: x, set: { into: null }, add: { not: [g.who(id)] } }]);
