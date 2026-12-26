import test from "node:test";
import assert from "node:assert/strict";
import { Lesson, makePhrase, newProgress, note, remark, valid, answer, weakest } from "../site/js/guru.js";
import { STEPS, TUNES } from "../site/js/path.js";
import { ragaById, parse, semis, write, beats } from "../site/js/theory.js";
import { staff, keyboard } from "../site/js/draw.js";

let seed = 5;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const result = (notes, bad = {}) => { const n = notes.map((_, i) => bad[i] || { result: "good", cents: 0 }); return { score: n.filter((x) => x.result === "good").length / n.length, notes: n, extra: 0, pace: { held: [], rushed: [] } }; };

test("every lesson and tune is in its raga and can be drawn", () => {
  for (const s of STEPS) {
    const raga = ragaById(s.raga || TUNES[s.tune].raga);
    const all = [...s.cards.map((c) => c.notes), ...(s.tune ? [...TUNES[s.tune].lines, ...(TUNES[s.tune].easy || [])] : [])];
    for (const text of all) {
      const notes = parse(text);
      assert.ok(notes, `${s.id}: ${text}`);
      for (const n of notes) assert.ok(raga.notes[n.s] !== undefined, `${s.id}: ${n.s} isn't in ${raga.name}`);
      for (const kid of [false, true]) assert.ok(!/NaN|undefined/.test(staff(raga, notes, { kid, letters: true, full: true, sa: 63 })), `${s.id} ${text}`);
    }
    if (s.tune) for (const l of TUNES[s.tune].lines) assert.ok([4, 6, 8].includes(beats(parse(l))), `${s.id} ${l}`);
  }
  assert.ok(!/NaN|undefined/.test(keyboard(ragaById("mohanam"), 60)));
});

test("phrases stay in range, end sensibly and grow with the learner", () => {
  for (const s of STEPS.filter((x) => x.raga)) for (let level = 1; level <= 5; level++) {
    const p = newProgress();
    p.level[s.id] = level;
    for (let k = 0; k < 30; k++) {
      const notes = makePhrase(s, p, { rnd });
      assert.ok(valid(s, write(notes)), `${s.id} ${write(notes)}`);
      assert.ok(beats(notes) % 2 === 0, write(notes));
      if (s.gamaka) assert.ok(notes.some((n) => n.g) || notes.every((n) => n.s === "S"), write(notes));
    }
  }
});

test("what's weak comes up more", () => {
  const s = STEPS.find((x) => x.id === "octave");
  const count = (p) => { let c = 0; for (let k = 0; k < 200; k++) c += makePhrase(s, p, { rnd }).some((n) => n.s === "D"); return c; };
  const strong = newProgress(), weak = newProgress();
  for (const n of "SRGMPN") weak.marks[`shankarabharanam/${n}`] = 0.95;
  weak.marks["shankarabharanam/D"] = 0.05;
  weak.marks["shankarabharanam/P>D"] = 0.05;
  strong.marks["shankarabharanam/D"] = 0.95;
  assert.ok(count(weak) > count(strong) * 1.3, `${count(weak)} ${count(strong)}`);
  assert.deepEqual(weakest(weak, ragaById("shankarabharanam")), ["D", "P>D"]);
});

test("a lesson goes back when it's hard and ends when it's done", () => {
  const p = newProgress();
  const l = new Lesson(STEPS[0], p, { rnd });
  const a = l.next();
  l.finish(result(a.notes, Object.fromEntries(a.notes.map((_, i) => [i, { result: "wrong", cents: -200 }]))));
  const b = l.next();
  assert.equal(b.why, "again");
  assert.equal(write(b.notes), write(a.notes));
  assert.ok(b.slow);
  l.finish(result(b.notes));
  let n = 0;
  while (!l.over && n++ < 40) { const t = l.next(); l.finish(t.kind === "free" ? { score: 1, notes: [] } : result(t.notes), "2026-12-25"); }
  assert.ok(l.over && n <= 10);
  assert.ok(p.done.three && p.level.three > 1 && p.days.length === 1);
  // Always getting it wrong still moves on.
  const h = new Lesson(STEPS[2], newProgress(), { rnd });
  n = 0;
  while (!h.over && n++ < 100) { const t = h.next(); assert.ok(t.kind === "free" || t.notes.length); h.finish(t.kind === "free" ? { score: 1, notes: [] } : result(t.notes, Object.fromEntries(t.notes.map((_, i) => [i, { result: "missed" }])))); }
  assert.ok(h.over);
});

test("a tune goes line by line, then whole", () => {
  const p = newProgress();
  const l = new Lesson(STEPS.find((s) => s.id === "twinkle"), p, { rnd });
  const kinds = [];
  while (!l.over) { const t = l.next(); kinds.push(t.kind); l.finish(result(t.notes)); }
  assert.deepEqual(kinds, ["echo", "echo", "echo", "read", "read", "read", "whole"]);
  assert.ok(p.done.twinkle);
});

test("remarks name the note and the way to go", () => {
  const r = ragaById("shankarabharanam"), notes = parse("S R G M");
  assert.match(remark(result(notes, { 2: { result: "low", cents: -50 } }), notes, r).say, /Ga was a little low \(50 cents.*Lift/);
  assert.match(remark(result(notes, { 2: { result: "wrong", cents: 100, heard: { s: "M", o: 0 } } }), notes, r).say, /heard Ma where it should be Ga.*lower/);
  assert.match(remark(result(notes, { 1: { result: "missed", cents: null } }), notes, r).say, /didn't hear Ri, after Sa/);
  assert.equal(remark(result(notes, { 1: { result: "wrong", cents: -100 }, 2: { result: "low", cents: -60 } }), notes, r, { little: true }).clip, "higher");
});

test("the guru's own answers stay in the raga and come home", () => {
  for (const id of ["mohanam", "hindolam", "kalyani"]) for (const text of ["S", "S G M", "S' N D M", "G S G S G S"]) {
    const r = ragaById(id), theirs = parse(text).filter((n) => r.notes[n.s] !== undefined);
    const a = answer(r, theirs, rnd);
    assert.ok(a.every((n) => r.notes[n.s] !== undefined && semis(r, n) >= 0 && semis(r, n) <= 12));
    assert.equal(a.at(-1).s, "S");
  }
});
