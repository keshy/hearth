// What API keys can read and do here. The server runs this file itself (see
// internal/web/gwops.go), so no DOM, fetch or crypto: a function gets the
// request and the stored values, and an action returns what to save. Nothing
// here removes anyone, and photos, recordings and voices aren't offered.

import { cleanHome } from "./home.js";
import { kin } from "./kin.js";
import { nameMatch } from "./match.js";
import { addRelative, build, goodDate, isDead, linkRelative, RELATIVES, shardOf, step } from "./model.js";

const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
// The family from what's stored.
const told = (data) => build(Object.assign({}, ...Object.keys(data).filter((k) => k.startsWith("people-")).map((k) => data[k])), data.trees?.list || []);
const one = (g, id, field = "id") => (typeof id === "string" && g.get(id)) || refuse(`${field}: nobody here has the id ${String(id).slice(0, 40)}; family lists them`, 404);
const city = (h) => (h ? { city: h.city, country: h.country } : undefined);
const brief = (p) => ({ id: p.id, name: p.name || undefined, aka: p.aka, sex: p.sex || undefined, born: p.born, died: p.died, living: !isDead(p), from: p.place, home: city(p.home), work: p.work });

// ---------- reading ----------
export function family({ tree } = {}, data) {
  const g = told(data);
  if (tree && !g.trees.some((t) => t.id === g.treeOf(tree))) refuse(`no tree with the id ${tree}`, 404);
  return {
    trees: g.trees.filter((t) => t.size).map((t) => ({ id: t.id, name: t.name, people: t.size, joinedWith: t.joined })),
    people: g.list(tree).map((p) => ({ ...brief(p), tree: p.tree, parents: p.parents, partners: p.partners, children: p.children })),
  };
}

export function person({ id, to }, data) {
  const g = told(data), p = one(g, id), them = to && one(g, to, "to"), names = (ids) => ids.map((x) => ({ id: x, name: g.get(x).name || "not known yet" }));
  return {
    ...brief(p), tree: p.tree, relation: them ? kin(g, them.id, p.id) || "no relation known" : undefined,
    parents: names(p.parents), partners: names(p.partners), children: names(p.children), siblings: names(g.siblings(p.id)),
    about: p.about, story: p.story, facts: p.facts?.map((f) => ({ text: f.text, url: f.url || undefined })),
  };
}

export function whereabouts(_params, data) {
  const g = told(data), by = new Map(), unknown = [];
  for (const p of g.list().filter((x) => x.name)) {
    if (!p.home?.city) { unknown.push({ id: p.id, name: p.name }); continue; }
    const k = `${p.home.city}|${p.home.country}`;
    if (!by.has(k)) by.set(k, { ...city(p.home), people: [] });
    by.get(k).people.push({ id: p.id, name: p.name, living: !isDead(p) });
  }
  return { cities: [...by.values()].sort((a, b) => b.people.length - a.people.length), unknown };
}

// ---------- changing ----------
const WORDS = { name: 80, aka: 80, from: 120, work: 120 };
function fields(body) {
  const out = {};
  for (const [k, max] of Object.entries(WORDS)) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== "string" || !body[k].trim()) refuse(`${k} must be some text`);
    if (body[k].trim().length > max) refuse(`${k} can be at most ${max} characters`);
    out[k === "from" ? "place" : k] = body[k].trim();
  }
  for (const k of ["born", "died"]) {
    if (body[k] === undefined) continue;
    out[k] = goodDate(body[k]) || refuse(`${k} must be like 1952, 1952-08 or 1952-08-15`);
  }
  if (body.sex !== undefined) out.sex = ["f", "m"].includes(body.sex) ? body.sex : refuse("sex is f or m");
  if (body.living !== undefined) {
    if (typeof body.living !== "boolean") refuse("living is true or false");
    if (body.living && body.died) refuse("someone living has no date of death");
    out.dead = !body.living;
  }
  if (body.died) out.dead = true;
  if (body.home !== undefined) out.home = cleanHome({ city: body.home?.city, country: body.home?.country }) || refuse("home needs a city and a two-letter country code, like {\"city\": \"Madurai\", \"country\": \"IN\"}");
  return out;
}
const memory = (v) => {
  if (typeof v !== "string" || !v.trim()) refuse("text is required");
  return v.trim().length > 4000 ? refuse("a memory can be at most 4000 characters") : v.trim();
};
const relation = (r) => (RELATIVES.some(([k]) => k === r) ? r : refuse(`relation is one of ${RELATIVES.map(([k]) => k).join(", ")}`));
// The model says plainly why something can't be; pass that on.
const attempt = (fn) => { try { return fn(); } catch (e) { return refuse(e.message); } };

// kept turns steps into the stored values they change, and the family after.
function kept(data, steps) {
  const save = {};
  for (const s of steps) {
    const key = shardOf(s.id), people = (save[key] ||= { ...(data[key] || {}) }), p = step(people[s.id], s);
    if (p) people[s.id] = p; else delete people[s.id];
  }
  return { save, g: told({ ...data, ...save }) };
}
const seen = (g, id) => person({ id }, { trees: { list: [] }, "people-": Object.fromEntries(g.raw) });

export function addPerson(body, data, _who, now = Date.now()) {
  const g = told(data), to = one(g, body.to, "to"), rel = relation(body.relation), f = fields(body);
  if (!f.name) refuse("name is required");
  if (body.about !== undefined) f.about = memory(body.about);
  // The same relative told twice is one person.
  const kinds = { mother: to.parents, father: to.parents, wife: to.partners, husband: to.partners, partner: to.partners, son: to.children, daughter: to.children, sister: g.siblings(to.id), brother: g.siblings(to.id) };
  const same = kinds[rel].map(g.get).find((p) => p.name && nameMatch({ name: f.name }, p) >= 0.9);
  if (same) return { save: {}, answer: { already: true, person: person({ id: same.id }, data) } };
  const r = attempt(() => addRelative(g, to.id, rel, f, { now })), after = kept(data, r.steps);
  return { save: after.save, answer: { already: false, alsoLinkedTo: r.also.filter(Boolean), person: seen(after.g, r.id) } };
}

export function updatePerson(body, data) {
  const p = one(told(data), body.id), set = fields(body);
  if (!Object.keys(set).length) refuse("say what to change: name, aka, sex, born, died, living, from, home or work");
  if (set.dead === false && p.died) refuse(`${p.name} has a date of death here; change that in Vamsam`);
  const after = kept(data, [{ id: p.id, set }]);
  return { save: after.save, answer: { person: seen(after.g, p.id) } };
}

export function addMemory(body, data) {
  const p = one(told(data), body.id), text = memory(body.text);
  if (String(p.about || "").includes(text)) return { save: {}, answer: { already: true, person: person({ id: p.id }, data) } };
  const about = [p.about, text].filter(Boolean).join("\n");
  if (about.length > 12000) refuse(`there's no room for more about ${p.name}`);
  const after = kept(data, [{ id: p.id, set: { about } }]);
  return { save: after.save, answer: { already: false, person: seen(after.g, p.id) } };
}

export function linkPeople(body, data) {
  const g = told(data), to = one(g, body.to, "to"), p = one(g, body.id), rel = relation(body.relation);
  const after = kept(data, attempt(() => linkRelative(g, to.id, rel, p.id)));
  return { save: after.save, answer: { person: seen(after.g, p.id) } };
}
