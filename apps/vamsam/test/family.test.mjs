// The family model: adding, joining trees, kinship and layout. Everyone here
// is made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addRelative, above, applySteps, birthYears, build, fromTelling, goodDate, isChild, linkRelative, unlink } from "../site/js/model.js";
import { kin } from "../site/js/kin.js";
import { alike, apartSteps, joinPlan, joinSteps, partSteps, suggestions } from "../site/js/match.js";
import { layout } from "../site/js/layout.js";

const TREES = [{ id: "t1", name: "Tara's family", at: 1 }, { id: "t2", name: "Nila's family", at: 2 }];

function grower(tree = "t1", records = {}) {
  let n = Object.keys(records).length;
  const newID = () => `${tree}n${++n}`;
  const f = {
    records,
    get g() { return build(f.records, TREES); },
    first(fields) { const id = newID(); f.records = applySteps(f.records, [{ id, make: { tree, at: n, ...fields } }]); return id; },
    add(to, rel, name, more = {}) { const r = addRelative(f.g, to, rel, { name, ...more }, { newID, now: n }); f.records = applySteps(f.records, r.steps); f.also = r.also; return r.id; },
  };
  return f;
}

function threeGenerations() {
  const f = grower();
  const tara = f.first({ name: "Tara Velan", sex: "f", born: "1986" });
  const mum = f.add(tara, "mother", "Kavya Velan", { born: "1958" });
  const dad = f.add(tara, "father", "Arun Velan", { born: "1955-04-02" });
  const bro = f.add(tara, "brother", "Dev Velan", { born: "1989" });
  const gran = f.add(mum, "mother", "Rukmini Das", { born: "1932", died: "2011" });
  const uncle = f.add(mum, "brother", "Mohan Das", { born: "1960" });
  const husband = f.add(tara, "husband", "Ilan Sekar");
  const kid = f.add(tara, "daughter", "Mira Sekar", { born: "2016" });
  const cousin = f.add(uncle, "son", "Kiran Das", { born: "1990" });
  return { f, tara, mum, dad, bro, gran, uncle, husband, kid, cousin };
}

test("adding relatives links the obvious people", () => {
  const { f, tara, mum, dad, bro, gran, uncle, husband, kid } = threeGenerations();
  const g = f.g;
  assert.deepEqual(g.get(tara).parents.sort(), [mum, dad].sort());
  assert.deepEqual(g.get(mum).partners, [dad], "the second parent is the first one's partner");
  assert.deepEqual(g.get(bro).parents.sort(), [mum, dad].sort());
  assert.deepEqual(g.get(uncle).parents, [gran]);
  assert.deepEqual(g.get(kid).parents.sort(), [tara, husband].sort());
  assert.throws(() => f.add(tara, "mother", "Another"), /two parents/);
});

test("a sibling before any parent makes a nameless parent, named later", () => {
  const f = grower();
  const a = f.first({ name: "Asha" }), b = f.add(a, "brother", "Bala");
  assert.equal(f.g.list().length, 3);
  const mum = f.add(a, "mother", "Chitra");
  assert.equal(f.g.list().length, 3, "the nameless parent became the mother");
  assert.deepEqual(f.g.get(b).parents, [mum]);
  const dad = f.add(b, "father", "Dinesh");
  assert.deepEqual(f.also, ["Asha"]);
  assert.deepEqual(f.g.get(a).parents.sort(), [mum, dad].sort());
});

test("a partner becomes the other parent only when it's plain", () => {
  const f = grower();
  const a = f.first({ name: "Asha", sex: "f" }), kid = f.add(a, "son", "Kumar"), first = f.add(a, "husband", "Dinesh");
  assert.deepEqual(f.g.get(kid).parents.sort(), [a, first].sort());
  const second = f.add(a, "husband", "Ezhil");
  assert.equal(f.g.get(kid).parents.includes(second), false);
  const later = f.add(a, "daughter", "Lata");
  assert.deepEqual(f.g.get(later).parents, [a], "with two husbands, nobody guesses the father");
});

test("kinship", () => {
  const { f, tara, mum, dad, bro, gran, uncle, husband, kid, cousin } = threeGenerations();
  const g = f.g, is = (a, b, want) => assert.equal(kin(g, a, b), want);
  is(tara, tara, "you"); is(tara, mum, "mother"); is(tara, gran, "grandmother"); is(kid, gran, "great-grandmother"); is(gran, kid, "great-granddaughter");
  is(tara, bro, "brother"); is(tara, uncle, "uncle"); is(kid, uncle, "great-uncle"); is(uncle, tara, "niece"); is(tara, cousin, "first cousin");
  is(kid, cousin, "first cousin once removed"); is(tara, husband, "husband"); is(husband, mum, "mother-in-law"); is(husband, bro, "brother-in-law");
  is(mum, husband, "son-in-law"); is(husband, gran, "wife’s grandmother"); is(dad, uncle, "brother-in-law"); is(husband, cousin, "wife’s first cousin");
});

test("names spelled differently still match, different ones don't", () => {
  for (const [a, b] of [["Lakshmi Raman", "Laxmi Raman"], ["Karthik Sheela", "Kartik Shila"], ["Smt. Kavya Velan", "kavya velan"], ["K. Velan", "Kavya Velan"]]) assert.ok(alike(a, b) >= 0.6, `${a} / ${b}: ${alike(a, b)}`);
  for (const [a, b] of [["Meena Ravi", "Meena Gopal"], ["Arun", "Tarun"], ["K V", "K V"], ["", "Arun"]]) assert.equal(alike(a, b), 0, `${a} / ${b}`);
});

test("the same people in two trees are suggested, joined and parted", () => {
  const { f, tara, mum, gran, uncle } = threeGenerations();
  const other = grower("t2");
  const nila = other.first({ name: "Nila Das", sex: "f", born: "1994" });
  const mohan = other.add(nila, "father", "Mohan Das", { born: "1960" });
  const ruk = other.add(mohan, "mother", "Rukmani Das", { born: "1932", photo: { key: "photo-r" } });
  const records = { ...f.records, ...other.records };
  let g = build(records, TREES);
  assert.equal(g.trees.length, 2);
  const found = suggestions(g, "t1");
  assert.deepEqual(found.map((s) => [s.a, s.b]).sort(), [[gran, ruk], [uncle, mohan]].sort());

  const pairs = joinPlan(g, uncle, mohan);
  assert.deepEqual(pairs, [{ a: uncle, b: mohan }, { a: gran, b: ruk }], "joining him brings his mother along");
  const joined = applySteps(records, joinSteps(pairs));
  g = build(joined, TREES);
  assert.equal(g.trees.length, 1);
  assert.equal(g.trees[0].id, "t1", "the older tree gives its name");
  assert.deepEqual(g.trees[0].joined, ["Nila's family"]);
  assert.equal(g.list("t2").length, g.list("t1").length, "either way in, the same tree");
  assert.equal(kin(g, tara, nila), "first cousin");
  assert.equal(g.get(ruk).name, "Rukmini Das");
  assert.equal(g.get(gran).photo.key, "photo-r", "what only one tree knew, both now show");
  assert.deepEqual(g.get(mum).parents, [gran]);
  assert.equal(suggestions(g, "t1").length, 0);

  // Something added while joined; then it turns out they weren't the same.
  g = build(applySteps(joined, [...partSteps(g, uncle), ...partSteps(g, gran)]), TREES);
  assert.equal(g.trees.length, 2);
  assert.equal(g.get(ruk).name, "Rukmani Das");
  assert.equal(suggestions(g, "t1").length, 0, "and it isn't suggested again");
  assert.equal(suggestions(build(applySteps(records, apartSteps(build(records, TREES), uncle, mohan)), TREES), "t1").some((s) => s.a === uncle), false);
});

test("unlinking works on people who were joined", () => {
  const { f, gran, uncle } = threeGenerations();
  const other = grower("t2");
  const mohan = other.first({ name: "Mohan Das" }), ruk = other.add(mohan, "mother", "Rukmini Das");
  const records = applySteps({ ...f.records, ...other.records }, joinSteps([{ a: uncle, b: mohan }, { a: gran, b: ruk }]));
  const g = build(applySteps(records, unlink(build(records, TREES), uncle, gran)), TREES);
  assert.deepEqual(g.get(uncle).parents, []);
});

test("a telling becomes people, and nonsense doesn't", () => {
  const { f, tara, dad, gran } = threeGenerations();
  let n = 0;
  const told = fromTelling(f.g, "t1", {
    people: [
      { ref: "a", id: dad, name: "Someone Else", place: "Thanjavur", born: "1901" },
      { ref: "b", name: "Velan Mudaliar", sex: "m", born: "about 1925", died: "1999", work: "Schoolteacher" },
      { ref: "c", name: "", sex: "f" }, { ref: "d", name: "Ponni", sex: "f", born: "1930-13-40" }, null,
    ],
    links: [
      { type: "parent", a: "b", b: "a" }, { type: "parent", a: "d", b: "a" }, { type: "partner", a: "b", b: "d" },
      { type: "parent", a: "a", b: "b" }, // his own grandfather
      { type: "parent", a: "b", b: tara }, // a third parent
      { type: "parent", a: "ghost", b: "a" }, { type: "enemy", a: "a", b: "b" }, { type: "partner", a: "b", b: "b" },
    ],
  }, { newID: () => `new${++n}`, now: 9 });
  assert.deepEqual(told.people.map((p) => p.name), ["Arun Velan", "Velan Mudaliar", "Ponni"]);
  assert.deepEqual(told.people[0].set, { place: "Thanjavur" }, "gaps are filled, nothing is overwritten");
  assert.deepEqual(told.people[1].fields, { name: "Velan Mudaliar", sex: "m", died: "1999", work: "Schoolteacher" });
  assert.equal(told.links.length, 3);
  assert.equal(kin(told.after, tara, "new1"), "grandfather");
  assert.equal(above(told.after, "new1", tara), true);
  assert.equal(above(told.after, "new1", gran), false);
});

test("dates and ages", () => {
  assert.deepEqual(["1950", "1950-03", "1950-02-11", "50", "1950-13", "soon", null].map(goodDate), ["1950", "1950-03", "1950-02-11", "", "", "", ""]);
  assert.equal(isChild({ born: "2016" }, new Date("2026-12-26")), true);
  assert.equal(isChild({ born: "1916", dead: true }), false);
  assert.equal(isChild({}), false, "unknown isn't a guess");
  const { f, husband, gran } = threeGenerations();
  const y = birthYears(f.g, f.g.list());
  assert.equal(y.get(gran), 1932);
  assert.ok(y.get(husband) > 1980 && y.get(husband) < 1992, `${y.get(husband)}`);
});

function checkLayout(g, l, n) {
  assert.equal(l.at.size, n);
  for (const p of g.list()) {
    const me = l.at.get(p.id);
    assert.ok(Number.isFinite(me.x));
    for (const x of p.parents) assert.ok(l.at.get(x).row < me.row, `${p.name} is below their parents`);
  }
  const rows = Map.groupBy(l.at.values(), (a) => a.row);
  for (const r of rows.values()) {
    const xs = r.map((a) => a.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i] - xs[i - 1] > 0.99, `overlap: ${xs[i - 1]} ${xs[i]}`);
  }
}

test("layout puts parents above, couples together, nobody on top of anybody", () => {
  const { f, tara, mum, dad, husband, kid, gran } = threeGenerations();
  const g = f.g, l = layout(g, g.list().map((p) => p.id));
  checkLayout(g, l, 9);
  assert.equal(l.rows, 4);
  for (const [a, b] of [[mum, dad], [tara, husband]]) {
    assert.equal(l.at.get(a).row, l.at.get(b).row);
    assert.ok(Math.abs(Math.abs(l.at.get(a).x - l.at.get(b).x) - 1) < 1e-6, "couples stand together");
  }
  assert.ok(Math.abs(l.at.get(kid).x - (l.at.get(tara).x + l.at.get(husband).x) / 2) < 0.8);
  assert.equal(l.at.get(gran).row, 0);
  assert.equal(layout(g, []).at.size, 0);
});

test("parents named in a telling take a stand-in's place", () => {
  const f = grower(), a = f.first({ name: "Asha" }), b = f.add(a, "sister", "Bama");
  let n = 0;
  const told = { people: [{ ref: "m", name: "Chitra", sex: "f" }, { ref: "d", name: "Dinesh", sex: "m" }], links: [{ type: "parent", a: "m", b: a }, { type: "parent", a: "d", b: a }, { type: "partner", a: "m", b: "d" }] };
  const g = fromTelling(f.g, "t1", told, { newID: () => `new${++n}` }).after;
  assert.equal(g.list().length, 4);
  assert.ok(g.list().every((p) => p.name));
  assert.deepEqual(g.get(a).parents.map((x) => g.get(x).name).sort(), ["Chitra", "Dinesh"]);
  assert.deepEqual(g.get(b).parents.map((x) => g.get(x).name), ["Chitra", "Dinesh"], "and so does the sister who shared the stand-in");
  // The same when linking someone who's already here.
  const e = f.first({ name: "Eela" }), h = build(applySteps(f.records, linkRelative(f.g, a, "mother", e)));
  assert.deepEqual([h.get(a).parents, h.get(b).parents], [[e], [e]]);
});

test("brothers and sisters stay level when one side goes back further", () => {
  const { f, mum, dad, uncle, cousin, tara, gran } = threeGenerations();
  const grandpa = f.add(dad, "father", "Velan Muthu"), old = f.add(f.add(grandpa, "father", "Muthu"), "mother", "Valli");
  const l = layout(f.g, f.g.list().map((p) => p.id)), row = (id) => l.at.get(id).row;
  assert.equal(row(old), 0);
  assert.equal(row(uncle), row(mum));
  assert.equal(row(cousin), row(tara));
  assert.equal(row(gran), row(grandpa));
});

test("layout copes with an uncle married to his niece, and with bad data", () => {
  const f = grower();
  const top = f.first({ name: "Paati", sex: "f" }), girl = f.add(top, "daughter", "Uma"), boy = f.add(top, "son", "Siva"), niece = f.add(girl, "daughter", "Devi");
  f.records = applySteps(f.records, [{ id: boy, add: { partners: [niece] } }]);
  const kid = f.add(boy, "son", "Guhan");
  const g = f.g, l = layout(g, g.list().map((p) => p.id));
  checkLayout(g, l, 5);
  assert.equal(l.at.get(boy).row, l.at.get(niece).row);
  assert.equal(l.at.get(kid).row, 3);
  // Somebody recorded as their own grandparent mustn't hang the page.
  f.records = applySteps(f.records, [{ id: top, add: { parents: [kid] } }]);
  assert.equal(layout(f.g, f.g.list().map((p) => p.id)).at.size, 5);
});

test("a big family lays out quickly and without overlaps", () => {
  const f = grower();
  let row = [f.first({ name: "Root", sex: "m" })];
  for (let gen = 0; gen < 6; gen++) {
    const next = [];
    for (const [i, id] of row.entries()) {
      f.add(id, "wife", `W${gen}-${i}`);
      for (let k = 0; k < 2 + ((i + gen) % 2); k++) next.push(f.add(id, k % 2 ? "daughter" : "son", `C${gen}-${i}-${k}`));
    }
    row = next;
  }
  const g = f.g, n = g.list().length, t = performance.now(), l = layout(g, g.list().map((p) => p.id)), ms = performance.now() - t;
  assert.ok(n > 200, `${n}`);
  checkLayout(g, l, n);
  assert.ok(ms < 1500, `${ms} ms for ${n}`);
});

// Lines from parents to children that cross another family's.
function crossed(l) {
  const ls = l.families.flatMap((f, k) => f.kids.map((c) => ({ k, row: l.at.get(c).row, from: f.parents.reduce((s, p) => s + l.at.get(p).x, 0) / f.parents.length, to: l.at.get(c).x })));
  return ls.reduce((n, a, i) => n + ls.slice(i + 1).filter((b) => a.k !== b.k && a.row === b.row && (a.from - b.from) * (a.to - b.to) < -1e-9).length, 0);
}
const everyone = (g) => g.list().map((p) => p.id);

// Brothers and sisters who each marry into a family with parents, brothers
// and sisters of its own, generation after generation.
function inLaws(sibs, deep) {
  const f = grower(), dad = f.first({ name: "Root", sex: "m" });
  f.add(dad, "wife", "Root's wife");
  let from = dad;
  for (let d = 0; d < deep; d++) {
    const kids = Array.from({ length: sibs }, (_, i) => f.add(from, i % 2 ? "daughter" : "son", `K${d}-${i}`));
    for (const [i, k] of kids.entries()) { const m = f.add(k, i % 2 ? "husband" : "wife", `M${d}-${i}`), pa = f.add(m, "father", `F${d}-${i}`); f.add(pa, "wife", `N${d}-${i}`); f.add(m, "sister", `S${d}-${i}`); f.add(k, "son", `C${d}-${i}`); }
    from = kids[1];
  }
  return f;
}

test("branches cross only when there's no other way", () => {
  const two = inLaws(2, 1), three = inLaws(3, 1);
  assert.equal(crossed(layout(two.g, everyone(two.g))), 0, "two in-law families go one on each side");
  // A third has to come in over somebody. Trying every arrangement of this
  // family shows two crossings is the least there can be.
  assert.equal(crossed(layout(three.g, everyone(three.g))), 2);
});

test("people keep their places as the family grows", () => {
  const f = inLaws(2, 3), before = layout(f.g, everyone(f.g)), some = f.g.list().find((p) => p.name === "M1-0").id;
  const same = layout(f.g, everyone(f.g), { before: JSON.parse(JSON.stringify({ key: before.key, x: before.x })) });
  assert.deepEqual([...same.at].map(([id, a]) => [id, a.row]), [...before.at].map(([id, a]) => [id, a.row]));
  const f2 = f.add(some, "brother", "Someone new"), after = layout(f.g, everyone(f.g), { before });
  checkLayout(f.g, after, f.g.list().length);
  assert.ok(crossed(after) <= crossed(before) + 1);
  const ids = [...before.at.keys()], rows = (l) => Map.groupBy(ids, (id) => l.at.get(id).row);
  const order = (l) => [...rows(l).values()].map((r) => r.sort((a, b) => l.at.get(a).x - l.at.get(b).x).join());
  assert.deepEqual(order(same), order(before));
  if (crossed(after) >= crossed(before)) assert.deepEqual(order(after), order(before), "nobody changes places for nothing");
  assert.ok(after.at.has(f2));
});
