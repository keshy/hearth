import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gather, find, search, shape, facts, phraseOf, origins, maker, kin, called } from "../site/js/ragas.js";
import { STORIES } from "../site/js/stories.js";
import { semis, ragaById, RAGAS } from "../site/js/theory.js";
import { staff, keyboard } from "../site/js/draw.js";
import { firstString } from "../site/js/sound.js";

const all = await gather(async () => JSON.parse(readFileSync(new URL("../site/assets/ragas.json", import.meta.url))));
const first = (q) => search(all, q)[0]?.raga.name;

test("every raga can be drawn, played and described", () => {
  assert.ok(all.length > 900);
  assert.equal(new Set(all.map((r) => r.id)).size, all.length);
  for (const r of all) {
    const phrase = phraseOf(r), scale = [...r.upward, ...r.downward];
    assert.ok(phrase.length > 4, r.id);
    for (const n of [...scale, ...phrase]) assert.ok(Number.isFinite(semis(r, n)), `${r.id} ${n.s}`);
    // A phrase keeps to its raga's own notes.
    for (const n of phrase) assert.ok(scale.some((x) => called(r, x) === called(r, n)), `${r.id} has no ${called(r, n)}`);
    for (const line of [r.upward, r.downward, phrase]) assert.doesNotMatch(staff(r, line, { sa: 67, letters: true, full: true, across: 300 }), /NaN|undefined/, r.id);
    assert.doesNotMatch(keyboard(r, 60, {}), /NaN|undefined/, r.id);
    assert.doesNotMatch([...facts(r), ...origins(r), maker(r)].join(" "), /NaN|undefined|null/, r.id);
    assert.equal(ragaById(r.id).id, r.id);
  }
});

test("the 72 parents are all there, each with its own seven notes", () => {
  const parents = all.filter((r) => r.parent);
  assert.deepEqual(parents.map((r) => r.mela).sort((a, b) => a - b), Array.from({ length: 72 }, (_, i) => i + 1));
  assert.equal(new Set(parents.map((r) => JSON.stringify(Object.entries(r.notes).sort()))).size, 72);
  for (const r of parents) assert.equal(shape(r).count, 7, r.name);
});

test("the ragas the lessons teach have the same notes in the catalogue", () => {
  for (const r of RAGAS) assert.deepEqual({ ...find(r.id)?.notes }, { ...r.notes }, r.id);
});

test("every story belongs to a raga", () => {
  for (const id of Object.keys(STORIES)) assert.ok(find(id), id);
});

test("a raga is found however it's spelled, by number, notes, song or mood", () => {
  assert.equal(first("sankarabaranam"), "Shankarabharanam");
  assert.equal(first("thodi"), "Todi");
  assert.equal(first("29"), "Shankarabharanam");
  assert.equal(first("S R2 G3 P D2"), "Mohanam");
  assert.equal(first("sa ri ga pa da"), "Mohanam");
  assert.equal(first("endaro mahanubhavulu"), "Shree");
  assert.ok(search(all, "dikshitar").length > 100);
  assert.match(search(all, "sad")[0].why, /sad/);
  assert.equal(search(all, "xqzzt").length, 0);
});

test("relatives share notes, and the drone never sours a raga", () => {
  assert.ok(kin(find("mohanam")).twins.some((r) => r.name === "Bhoopali"));
  for (const r of all) {
    const s = firstString(r);
    assert.ok(s === 12 || Object.values(r.notes).includes(s), r.id);
  }
});
