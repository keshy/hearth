import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SONGS, songById } from "../site/js/songs.js";
import { split, written, spaced } from "../site/js/script.js";
import { createWords, unpack } from "../site/js/singer.js";
import { TALAS } from "../site/js/tala.js";
import { semis, write } from "../site/js/theory.js";
import { judge } from "../site/js/judge.js";
import { hear } from "./singer.test.mjs";

const words = (id) => { const at = (x) => new URL(`../site/assets/words/${id}.${x}`, import.meta.url), i = JSON.parse(readFileSync(at("json"))); return createWords(i.rate, unpack(readFileSync(at("bin"))), i.clips); };

test("every line has a note for each syllable and fills its bars", () => {
  for (const s of SONGS) {
    assert.ok(TALAS[s.bar] && s.from && s.by && s.about, s.id);
    assert.ok(s.order.every((l) => s.lines[l]), s.id);
    for (const l of s.lines) {
      assert.equal(l.syl.length, l.groups, `${s.id}: ${l.words}`);
      assert.ok(l.syl.every((y) => y.n > 0) && l.means, l.words);
      assert.ok(Math.abs(l.beats / s.bar - Math.round(l.beats / s.bar)) < 1e-6, `${s.id}: ${l.words} is ${l.beats} beats`);
      assert.ok(l.notes.every((n) => Number.isFinite(semis(s.raga, n))), write(l.notes));
    }
  }
});

test("a bar of drum and cymbals is a bar long", () => {
  for (const [bar, t] of Object.entries(TALAS)) for (const k of ["drum", "bells"]) assert.equal(t[k].split(" ").length, bar * 2, `${bar} ${k}`);
});

test("words come out right in all three scripts", () => {
  const line = (id, i, script) => spaced(songById(id).lines[i], script, songById(id));
  assert.equal(line("raghupati", 0, "latin"), "Raghupati raaghava raajaa raam");
  assert.equal(line("raghupati", 0, "nagari"), "रघुपति राघव राजा राम");
  assert.equal(line("raghupati", 5, "nagari"), "सब्को सन्मति दे भगवान");
  assert.equal(line("vaishnava", 0, "nagari"), "वैष्णव जन तो तेने कहिये जे");
  assert.equal(line("santatam", 0, "nagari"), "संततं पाहि माम्");
  assert.equal(line("gananatha", 0, "tamil"), "ஸ்ரீ கணநாத ஸிந்தூர வர்ண");
  assert.equal(line("mooshika", 6, "tamil"), "விக்ன விநாயக கஜானன");
  assert.equal(line("kereya", 0, "tamil"), "கெரெய நீரனு கெரெகெ செல்லி");
  assert.equal(line("padumanabha", 7, "nagari"), "यज्ञ शिक्षक राम नाम");
  assert.equal(line("omjai", 0, "nagari"), "ओम जय जगदीश हरे");
  assert.equal(line("omjai", 4, "nagari"), "क्षण में दूर करे");
  assert.equal(line("varaveena", 0, "latin"), "Vara veenaa mridu paani");
  assert.equal(line("varaveena", 0, "nagari"), "वर वीणा मृदु पाणि");
  assert.deepEqual(split("kShmee"), { on: ["k", "Sh", "m"], vowel: "ee", off: [] });
  for (const s of SONGS) for (const l of s.lines) for (const k of ["latin", "nagari", "tamil"]) assert.equal(written(l, k, s).length, l.syl.length);
});

test("the guru sings the words in tune and in time", () => {
  for (const s of SONGS) {
    const w = words(s.id);
    for (const sa of [50, 60]) for (const l of s.lines) {
      const { sound, lead } = w.sing(s.raga, l, sa, s.beat);
      assert.ok(sound.every((v) => Number.isFinite(v)));
      assert.ok(Math.abs(sound.length / w.rate - lead - l.beats * s.beat) < 0.5);
      const peak = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      assert.ok(peak > 0.2 && peak < 1.6, `${s.id} peak ${peak}`);
      const j = judge(s.raga, l.notes, hear(sound, w.rate, sa), { easy: true });
      assert.ok(j && j.score > 0.72, `${s.id} Sa ${sa} ${l.words}: ${j?.score.toFixed(2)} ${j?.notes.map((n) => n.result[0]).join("")}`);
    }
  }
});
