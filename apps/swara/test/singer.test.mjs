import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSinger } from "../site/js/singer.js";
import { detect, toMidi } from "../site/js/pitch.js";
import { parse, ragaById, semis } from "../site/js/theory.js";
import { judge } from "../site/js/judge.js";

const at = (f) => new URL(`../site/assets/${f}`, import.meta.url);
const info = JSON.parse(readFileSync(at("voice.json")));
const wav = readFileSync(at("voice.wav"));
const samples = Float32Array.from({ length: (wav.length - 44) >> 1 }, (_, i) => wav.readInt16LE(44 + i * 2) / 32768);
export const singer = createSinger(info.rate, samples, info.clips);

export function hear(sound, rate, sa) {
  const frames = [], step = Math.round(rate * 0.022);
  for (let i = 0; i + 1024 < sound.length; i += step) {
    const d = detect(sound.subarray(i, i + 1024), rate);
    frames.push({ t: i / rate, at: d.hz && d.rms > 0.01 ? toMidi(d.hz) - sa : null });
  }
  return frames;
}

test("the guru sings every swara in tune, in low and high voices", () => {
  const r = ragaById("shankarabharanam");
  for (const sa of [48, 53, 57, 60, 64]) for (const text of ["S R G M P D N S':2", "S' N D P M G R S:2", "S:0.5 G:0.5 R:0.5 M:0.5 G P:2"]) {
    const notes = parse(text);
    const { sound } = singer.sing(r, notes, sa, 0.6);
    assert.ok(sound.every((v) => Number.isFinite(v)));
    const j = judge(r, notes, hear(sound, singer.rate, sa));
    assert.ok(j.score > 0.95 && j.octave === 0, `Sa ${sa} ${text}: ${JSON.stringify(j.notes.map((n) => n.result + n.cents))}`);
    const peak = sound.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak < 1.4 && peak > 0.2, `peak ${peak}`);
  }
});
