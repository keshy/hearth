// The family, worked out from what's stored. No page, no network: the tests
// run this on its own.
//
// A stored person:
//   {id, tree, name, aka, sex: "f"|"m"|"", born, died, dead, place, work, about,
//    home: {city, country, lat, lng}, as in home.js; place is where they're from,
//    story, parents: [id], partners: [id], photo, loop, talk, manner, voice, facts,
//    into, not: [id], at}
// Dates are "1950", "1950-03" or "1950-03-12". `into` says this is the same
// person as another, whose record comes first. Nothing is copied when two
// people are joined, so parting them again loses nothing. `not` lists people
// they've been said not to be.

import { cleanHome } from "./home.js";

// clipsOf lists every clip a portrait keeps: its usual loop, the one for when
// it speaks (act), and those they're replacing. talk was an older kind.
export const clipsOf = (loop) => [loop?.idle, loop?.act, loop?.actWas, loop?.talk, loop?.was?.idle, loop?.was?.talk].filter(Boolean);

export const PLAIN = ["name", "aka", "sex", "born", "died", "dead", "place", "home", "work", "about", "story", "photo", "loop", "talk", "manner", "voice", "facts"];

export function newId(now = Date.now()) {
  // The server runs this too (see api.js), and has no crypto there.
  const r = globalThis.crypto?.getRandomValues ? [...crypto.getRandomValues(new Uint8Array(4))] : [1, 2, 3, 4].map(() => Math.floor(Math.random() * 256));
  return now.toString(36) + r.map((b) => (b % 36).toString(36)).join("");
}

// Everyone is spread over 32 stored values, by the end of their id.
export const shardOf = (id) => `people-${String(parseInt(id.at(-1), 36) % 32).padStart(2, "0")}`;

// build turns stored people and trees into something to walk around in.
export function build(records, trees = []) {
  const raw = new Map(Object.entries(records));
  const who = (id) => {
    const seen = new Set();
    while (raw.get(id)?.into && raw.has(raw.get(id).into) && !seen.has(id)) { seen.add(id); id = raw.get(id).into; }
    return id;
  };
  const people = new Map();
  for (const [id] of raw) {
    const main = who(id);
    if (!people.has(main)) people.set(main, { id: main, all: [], parents: [], partners: [], children: [], trees: [] });
    const p = people.get(main);
    if (id === main) p.all.unshift(id); else p.all.push(id);
  }
  const push = (list, x) => { if (!list.includes(x)) list.push(x); };
  const known = (list) => (list || []).filter((x) => raw.has(x)).map(who);
  for (const p of people.values()) {
    for (const id of p.all) {
      const r = raw.get(id);
      for (const k of PLAIN) if (p[k] === undefined && r[k] !== undefined) p[k] = r[k];
      push(p.trees, r.tree);
      for (const x of known(r.parents)) if (x !== p.id) push(p.parents, x);
      for (const x of known(r.partners)) if (x !== p.id) push(p.partners, x);
    }
    p.name ??= "";
    p.sex ??= "";
    p.at = raw.get(p.id).at || 0;
  }
  for (const p of people.values()) {
    for (const x of p.parents) push(people.get(x).children, p.id);
    for (const x of p.partners) push(people.get(x).partners, p.id);
  }

  // Trees that share a person, or are linked through one, are one tree.
  const up = new Map(trees.map((t) => [t.id, t.id]));
  const top = (t) => { while (up.has(t) && up.get(t) !== t) t = up.get(t); return t; };
  const born = (t) => trees.find((x) => x.id === t)?.at ?? Infinity;
  const unite = (a, b) => {
    a = top(a); b = top(b);
    if (a === b) return;
    if (born(b) < born(a)) [a, b] = [b, a];
    up.set(a, a); up.set(b, a);
  };
  for (const p of people.values()) {
    for (const t of p.trees) unite(p.trees[0], t);
    for (const x of [...p.parents, ...p.partners]) unite(p.trees[0], people.get(x).trees[0]);
  }
  for (const p of people.values()) p.tree = top(p.trees[0]);
  const groups = trees.filter((t) => top(t.id) === t.id).map((t) => ({
    ...t, joined: trees.filter((x) => x.id !== t.id && top(x.id) === t.id).map((x) => x.name),
    size: [...people.values()].filter((p) => p.tree === t.id).length,
  }));
  return {
    raw, people, who, trees: groups, treeOf: top,
    get: (id) => people.get(who(id)),
    list: (tree) => [...people.values()].filter((p) => !tree || p.tree === top(tree)),
    siblings: (id) => {
      const p = people.get(who(id));
      return p ? [...new Set(p.parents.flatMap((x) => people.get(x).children))].filter((x) => x !== p.id) : [];
    },
  };
}

// ---------- changes ----------
// A change is a list of small steps, each touching one stored person:
//   {id, make: {...}}  a new person      {id, set: {field: value}}
//   {id, add: {parents|partners|not: [id]}}   {id, drop: {...}}   {id, gone: true}
// Steps say what should be true, not what was, so running one twice or after
// someone else's edit does no harm.

const copy = (v) => JSON.parse(JSON.stringify(v));
export function step(person, s) {
  if (s.gone) return null;
  const p = person ? copy(person) : s.make ? { id: s.id, ...copy(s.make) } : null;
  if (!p) return null;
  for (const [k, v] of Object.entries(s.set || {})) if (v === null) delete p[k]; else p[k] = v;
  for (const [k, ids] of Object.entries(s.add || {})) p[k] = [...new Set([...(p[k] || []), ...ids])];
  for (const [k, ids] of Object.entries(s.drop || {})) if (p[k]) p[k] = p[k].filter((x) => !ids.includes(x));
  return p;
}

export function applySteps(records, steps) {
  const out = { ...records };
  for (const s of steps) {
    const p = step(out[s.id], s);
    if (p) out[s.id] = p; else delete out[s.id];
  }
  return out;
}

export const RELATIVES = [
  ["mother", "Mother", "f"], ["father", "Father", "m"], ["wife", "Wife", "f"], ["husband", "Husband", "m"], ["partner", "Partner", ""],
  ["daughter", "Daughter", "f"], ["son", "Son", "m"], ["sister", "Sister", "f"], ["brother", "Brother", "m"],
];

const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== "" && v !== undefined && v !== null && v !== false));

// addRelative says what to store for "add a mother to her". Returns
// {id, steps, also}: also names people it linked besides.
export function addRelative(g, id, rel, fields, { newID = newId, now = Date.now() } = {}) {
  const me = g.get(id);
  const [, , sex] = RELATIVES.find(([r]) => r === rel);
  const nid = newID();
  const make = (more = {}, f = fields) => ({ id: nid, make: { ...clean({ sex, ...f }), tree: me.trees[0], at: now, ...more } });
  const also = [];

  if (rel === "mother" || rel === "father") {
    // A parent we only knew must exist (from adding a brother) gets a name.
    const blank = me.parents.map(g.get).find((p) => !p.name && (!p.sex || p.sex === sex));
    if (blank) return { id: blank.id, steps: [{ id: blank.id, set: clean({ sex, ...fields }) }], also };
    if (me.parents.length > 1) throw new Error(`${me.name} already has two parents here`);
    const other = me.parents[0];
    // Brothers and sisters with the same one known parent get this one too.
    const kids = [me, ...(other ? g.siblings(id).map(g.get).filter((s) => s.parents.length === 1 && s.parents[0] === other) : [])];
    also.push(...kids.slice(1).map((k) => k.name));
    const steps = [make(other ? { partners: [other] } : {})];
    for (const k of kids) steps.push({ id: k.id, add: { parents: [nid] } });
    return { id: nid, steps, also };
  }
  if (["wife", "husband", "partner"].includes(rel)) {
    const steps = [make({ partners: [me.id] })];
    // Children with only one known parent, if this is the only partner.
    if (!me.partners.length) {
      for (const k of me.children.map(g.get)) {
        if (k.parents.length === 1) { steps.push({ id: k.id, add: { parents: [nid] } }); also.push(k.name); }
      }
    }
    return { id: nid, steps, also };
  }
  if (rel === "son" || rel === "daughter") {
    const parents = me.partners.length === 1 ? [me.id, me.partners[0]] : [me.id];
    return { id: nid, steps: [make({ parents })], also: parents.slice(1).map((x) => g.get(x).name) };
  }
  // A brother or sister needs a parent to hang from, named or not.
  if (me.parents.length) return { id: nid, steps: [make({ parents: [...me.parents] })], also };
  const pid = newID();
  return { id: nid, steps: [{ id: pid, make: { name: "", tree: me.trees[0], at: now } }, make({ parents: [pid] }), { id: me.id, add: { parents: [pid] } }], also };
}

// standIn is the nameless parent someone was given so a brother or sister had
// somewhere to hang, if they still have one. takePlace puts a real parent there.
const standIn = (g, kid) => kid.parents.map(g.get).find((p) => !p.name && !p.photo && !p.about);
const takePlace = (g, blank, id) => [
  ...blank.children.filter((k) => !g.get(k).parents.includes(id)).map((k) => ({ id: k, add: { parents: [id] } })),
  ...blank.children.flatMap((k) => g.get(k).all.map((x) => ({ id: x, drop: { parents: blank.all } }))),
  ...blank.partners.flatMap((q) => [{ id: q, add: { partners: [id] } }, ...g.get(q).all.map((x) => ({ id: x, drop: { partners: blank.all } }))]),
  ...blank.all.map((x) => ({ id: x, gone: true })),
];

// linkRelative joins two people who are both here already, or throws why not.
export function linkRelative(g, id, rel, other) {
  const me = g.get(id), them = g.get(other);
  if (me.id === them.id) throw new Error("that's the same person");
  const parent = (p, kid) => {
    if (kid.parents.includes(p.id)) throw new Error("they're linked already");
    const blank = standIn(g, kid);
    if (kid.parents.length > 1 && !blank) throw new Error(`${kid.name} already has two parents here`);
    if ([kid.id, ...(blank?.children || [])].some((k) => above(g, k, p.id))) throw new Error(`${kid.name} is ${p.name}'s ancestor`);
    if (blank && !blank.partners.includes(p.id)) return takePlace(g, blank, p.id);
    return [{ id: kid.id, add: { parents: [p.id] } }];
  };
  if (rel === "mother" || rel === "father") return parent(them, me);
  if (rel === "son" || rel === "daughter") return parent(me, them);
  if (rel === "sister" || rel === "brother") {
    const [from, to] = me.parents.length ? [me, them] : [them, me];
    if (!from.parents.length) throw new Error("add a parent for one of them first");
    if (to.parents.length) throw new Error(`${to.name} already has parents here`);
    if (from.parents.some((x) => above(g, to.id, x))) throw new Error("that would make someone their own ancestor");
    return [{ id: to.id, add: { parents: from.parents } }];
  }
  if (me.partners.includes(them.id)) throw new Error("they're linked already");
  return [{ id: me.id, add: { partners: [them.id] } }];
}

// unlink takes away a link between two people, wherever it's written down.
export function unlink(g, a, b) {
  const A = g.get(a), B = g.get(b);
  return [[A, B], [B, A]].flatMap(([p, q]) => p.all.map((id) => ({ id, drop: { parents: q.all, partners: q.all } })));
}

// above says whether a is b or an ancestor of theirs.
export function above(g, a, b) {
  const seen = new Set(), todo = [g.who(b)];
  while (todo.length) {
    const x = todo.pop();
    if (x === g.who(a)) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    todo.push(...(g.get(x)?.parents || []));
  }
  return false;
}

const DATE = /^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;
export const goodDate = (s) => (DATE.test(String(s ?? "").trim()) ? String(s).trim() : "");
export const year = (s) => (goodDate(s) ? Number(s.slice(0, 4)) : null);
export const isDead = (p) => !!(p.dead || p.died);
export function years(p) {
  const b = year(p.born), d = year(p.died);
  if (b && d) return `${b} – ${d}`;
  if (b) return isDead(p) ? `${b} – ?` : `born ${b}`;
  return d ? `died ${d}` : "";
}
// isChild is true only when we can tell: someone living, born under 18 years ago.
export function isChild(p, now = new Date()) {
  const b = year(p.born);
  return !isDead(p) && b !== null && now.getFullYear() - b < 18;
}

// fromTelling turns the model's reading of "my father Ravi was born in…" into
// people and steps, keeping only what makes sense. known are people it may
// refer to by id.
export function fromTelling(g, tree, told, { newID = newId, now = Date.now() } = {}) {
  const ids = new Map(), steps = [], people = [], text = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  for (const t of (Array.isArray(told?.people) ? told.people : []).slice(0, 60)) {
    const ref = String(t?.ref ?? ""), name = text(t?.name, 80);
    if (!ref || ids.has(ref)) continue;
    const old = t.id && g.get(String(t.id));
    const fields = clean({ name, aka: text(t.aka, 80), sex: ["f", "m"].includes(t.sex) ? t.sex : "", born: goodDate(t.born), died: goodDate(t.died), dead: t.dead === true, place: text(t.place, 120), home: cleanHome(t.home), work: text(t.work, 120), about: text(t.about, 1500) });
    if (old) {
      ids.set(ref, old.id);
      // Only fill gaps: what's there was put there by someone.
      const set = Object.fromEntries(Object.entries(fields).filter(([k]) => k === "about" ? !String(old.about || "").includes(fields.about) : !old[k]));
      if (set.about && old.about) set.about = `${old.about}\n${set.about}`;
      if (Object.keys(set).length) { steps.push({ id: old.id, set }); people.push({ id: old.id, old: true, name: old.name || name, set }); }
    } else if (name) {
      const id = newID();
      ids.set(ref, id);
      steps.push({ id, make: { ...fields, tree, at: now } });
      people.push({ id, name, fields });
    }
  }
  const links = [], took = new Map();
  let after = build(applySteps(Object.fromEntries(g.raw), steps));
  for (const l of (Array.isArray(told?.links) ? told.links : []).slice(0, 200)) {
    const a = ids.get(String(l?.a ?? "")) ?? (g.get(String(l?.a))?.id), b = ids.get(String(l?.b ?? "")) ?? (g.get(String(l?.b))?.id);
    if (!a || !b || a === b) continue;
    let s, kids = [b];
    if (l.type === "parent") {
      const kid = after.get(b), blank = standIn(after, kid);
      if (kid.parents.includes(a) || (kid.parents.length > 1 && !blank) || above(after, b, a)) continue;
      const fits = blank && !blank.partners.includes(a) && !blank.children.some((k) => above(after, k, a));
      if (kid.parents.length > 1 && !fits) continue;
      // Those who shared the stand-in share the parents who replace them.
      const shared = kid.parents.map((x) => took.get(x)).find(Boolean) || [];
      kids = fits ? [...blank.children] : [b, ...shared.filter((k) => k !== b && after.get(k).parents.length === 1 && !above(after, k, a))];
      if (fits) took.set(a, kids);
      s = fits ? takePlace(after, blank, a) : kids.map((k) => ({ id: k, add: { parents: [a] } }));
    } else if (l.type === "partner") {
      if (after.get(a).partners.includes(b)) continue;
      s = [{ id: a, add: { partners: [b] } }];
    } else continue;
    steps.push(...s);
    for (const k of kids) links.push({ type: l.type, a, b: k });
    after = build(applySteps(Object.fromEntries(after.raw), s));
  }
  return { people, links, steps, after };
}

// ---------- when people lived, roughly ----------
// Birth years, with a guess from their relatives for people without one.
export function birthYears(g, list) {
  const out = new Map(), GEN = 27;
  for (const p of list) { const y = year(p.born); if (y) out.set(p.id, y); }
  for (let round = 0; round < 60; round++) {
    let changed = false;
    for (const p of list) {
      if (out.has(p.id)) continue;
      const guess = [
        ...p.children.map((x) => out.get(x) - GEN), ...p.parents.map((x) => out.get(x) + GEN),
        ...p.partners.map((x) => out.get(x)), ...g.siblings(p.id).map((x) => out.get(x)),
      ].filter(Number.isFinite);
      if (guess.length) { out.set(p.id, Math.round(guess.reduce((a, b) => a + b, 0) / guess.length)); changed = true; }
    }
    if (!changed) break;
  }
  return out;
}
