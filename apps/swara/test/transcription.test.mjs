import test from "node:test";
import assert from "node:assert/strict";
import { readPitch, scanAudio, swaraFor, transcribeFrames, westernName, writtenNotes } from "../site/js/transcription.js";
import { staff } from "../site/js/draw.js";
import { ragaById } from "../site/js/theory.js";
import { toHz } from "../site/js/pitch.js";

test("an audio melody becomes editable notes with a rest between phrases", () => {
  const rate = 44100;
  const tones = [[null, 0.2], [60, 0.52], [null, 0.23], [64, 0.47], [67, 0.5], [null, 0.2]];
  const pcm = new Float32Array(Math.round(rate * tones.reduce((sum, [, length]) => sum + length, 0)));
  let offset = 0;
  for (const [midi, length] of tones) {
    const n = Math.round(length * rate);
    if (midi !== null) for (let j = 0; j < n; j++) {
      const phase = 2 * Math.PI * toHz(midi) * j / rate;
      pcm[offset + j] = (Math.sin(phase) + 0.21 * Math.sin(2 * phase)) * 0.27;
    }
    offset += n;
  }
  const notes = transcribeFrames(scanAudio([pcm, pcm], rate));
  assert.deepEqual(notes.map((n) => n.midi), [60, null, 64, 67]);
  assert.ok(Math.abs(notes[1].beats - 0.5) <= 0.25);
  assert.deepEqual(transcribeFrames(scanAudio([new Float32Array(rate / 2)], rate)), []);
});

test("changing Sa changes the swaras while the Western notes keep their pitches", () => {
  assert.equal(readPitch("Db4"), 61);
  assert.equal(readPitch("F♯4"), 66);
  assert.equal(readPitch("Rest"), null);
  assert.equal(readPitch("H7"), undefined);
  assert.equal(westernName(61), "C♯4");
  assert.equal(swaraFor(62, 60), "R₂");
  assert.equal(swaraFor(62, 62), "S");
  assert.equal(swaraFor(50, 62), "S.");
  assert.equal(swaraFor(74, 62), "S′");
  const score = staff(ragaById("shankarabharanam"), writtenNotes([{ midi: 61, beats: 0.25 }, { midi: null, beats: 0.5 }, { midi: 62, beats: 0.75 }]), {
    sa: 60, bar: 4, ties: true, plain: true, script: "none", letters: true,
  });
  assert.match(score, /C♯ rest D/);
  assert.match(score, /\uE4E6/);
  assert.doesNotMatch(score, /undefined|NaN/);
  const accidentals = staff(ragaById("shankarabharanam"), writtenNotes([{ midi: 66, beats: 1 }, { midi: 65, beats: 1 }]), { cancelAccidentals: true });
  assert.match(accidentals, /\uE261/, "a natural sign cancels the earlier sharp in the same bar");
});
