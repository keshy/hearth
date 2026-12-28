import test from "node:test";
import assert from "node:assert/strict";
import { TUNEBOOK } from "../site/js/tunes.js";
import { SONGS } from "../site/js/songs.js";
import { here, tidy, song, ready, swaras, alike, fix, typed } from "../site/js/seek.js";
import { semis, write } from "../site/js/theory.js";
import { staff } from "../site/js/draw.js";

test("every song has a note for each syllable, and its lines run on in time", () => {
  for (const s of TUNEBOOK) {
    let at = (s.bar - s.lines[0].lead) % s.bar;
    for (const l of s.lines) {
      assert.equal(l.syl.length, l.groups, `${s.id}: ${l.words}`);
      assert.ok(l.syl.every((y) => y.n > 0) && l.notes.every((n) => Number.isFinite(semis(s.raga, n))), l.words);
      const from = (s.bar - l.lead) % s.bar;
      assert.equal(from, at, `${s.id}: ${l.words} starts on the wrong beat`);
      at = (from + l.beats) % s.bar;
      assert.match(staff(s.raga, l.notes, { bar: s.bar, lead: l.lead, ties: true, letters: true, across: 300 }), /class="bar-ln"/, l.words);
    }
  }
  assert.equal(new Set([...TUNEBOOK, ...SONGS].map((s) => s.id)).size, TUNEBOOK.length + SONGS.length);
});

test("songs already here are found first, however they're spelled", () => {
  assert.equal(here("raghupathi raghava")[0].id, "raghupati");
  assert.equal(here("Twinkle")[0].id, "t-twinkle");
  assert.equal(here("happy birthday to you")[0].id, "t-birthday");
  assert.equal(here("jana gana mana")[0].id, "t-janagana");
  assert.equal(here("munbe vaa").length, 0);
});

const REPLY = { bar: 3, lead: 1, tempo: 100, raga: "", from: "a book", lines: [{ words: "Hap-py birth-day to you", notes: "G3:0.5 G3:0.5 A3:1 G3:1 C4:1 B3:2" }, { words: "hap-py birth-day to you", notes: "G3:0.5 G3:0.5 A3:1 G3:1 D4:1 C4:2" }] };
test("a tune that comes back is made into a song to play", () => {
  const s = ready(song(tidy(REPLY), { title: "Happy Birthday", by: "", year: "" }, tidy(REPLY)));
  assert.equal(write(s.lines[0].notes), "P.:0.5 P.:0.5 D. P. S N.:2");
  assert.deepEqual(s.lines.map((l) => [l.lead, l.sure]), [[1, 1], [1, 1]]);
  // Too many or too few notes for the words, and marks that don't belong.
  const odd = tidy({ lines: [{ words: "one two <b>three</b>", notes: "C4:1 D4:1 E4:1 F4:1+G4:0.7 A4:1 C5:1 D5:1" }, { words: "a b c d", notes: "C4:1 Eb4:1" }, { words: "x", notes: "what?" }] });
  assert.equal(odd.lines.length, 2);
  const o = ready(song(odd, { title: "Odd", by: "", year: "" }));
  for (const l of o.lines) { assert.equal(l.syl.length, l.groups); assert.doesNotMatch(l.words, /[<>]/); }
  assert.equal(tidy({ lines: [] }), null);
});

test("swaras are named from a tune's own scale", () => {
  const minor = [0, 2, 3, 5, 7, 8, 10, 12, 11].map((at) => ({ at, d: 1 })), { notes, name } = swaras([...minor, { at: 10, d: 1 }]);
  assert.deepEqual(notes, { S: 0, R: 2, G: 3, M: 5, P: 7, D: 8, N: 10 });
  assert.equal(minor.map(name).join(" "), "S R G M P D N S' N#");
  assert.equal(alike([0, 2, 4], [5, 7, 9, 0]), 1);
  assert.ok(alike([0, 2, 4, 5], [0, 7, 3, 1]) < 0.4);
});

test("pasted notes are followed exactly, and lines can be put right", () => {
  const s = (t) => song(typed(t), { title: "x", by: "", year: "" });
  assert.deepEqual(s("C C D E\nG F E").lines.map((l) => l.tune), ["S S R G", "P M G"]);
  assert.equal(s("S R G , | P D S'").lines[0].tune, "S R G:2 P D S'");
  assert.equal(typed("la la la S R G"), null);
  const line = { words: "Hap-py birth-day", tune: "S S R S" }, n = { S: 0, R: 2, G: 4 };
  assert.equal(fix(line, "S R G S", n).words, line.words);
  assert.equal(fix(line, "S R G S R", n).tune, "S R G S-R");
  assert.equal(fix(line, "S R", n).words.split(/[ -]/).length, 2);
  assert.equal(fix(line, "S R zz", n), null);
  assert.equal(fix(line, "S M", n), null);
});
