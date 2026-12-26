import test from "node:test";
import assert from "node:assert/strict";
import { RAGAS, ragaById, parse, write, staffNote, keySignature, ladder, nearest, semis, sthana } from "../site/js/theory.js";
import { detect, toMidi, toHz } from "../site/js/pitch.js";
import { judge, transcribe, Follow, FRAME } from "../site/js/judge.js";

const R = ragaById;

test("phrases read and write the same", () => {
  const text = "S R G:2 P' N. G~ /P:0.5";
  assert.equal(write(parse(text)), text);
  assert.equal(parse("S X"), null);
  assert.equal(parse("S R, G | M").length, 4);
});

test("each raga's notes on the staff, spelled as musicians spell them", () => {
  const names = (id, sa) => ladder(R(id)).slice(0, -1).map((n) => staffNote(R(id), n, sa).name).join(" ");
  assert.equal(names("shankarabharanam"), "C D E F G A B");
  assert.equal(names("mayamalavagowla"), "C D♭ E F G A♭ B");
  assert.equal(names("kalyani"), "C D E F♯ G A B");
  assert.equal(names("hindolam"), "C E♭ F A♭ B♭");
  assert.equal(names("shankarabharanam", 57), "A B C♯ D E F♯ G♯");
  assert.equal(names("shankarabharanam", 65), "F G A B♭ C D E");
  assert.equal(names("mohanam", 63), "E♭ F G B♭ C");
  // In A major the sharps are in the key signature, so aren't written again.
  assert.equal(keySignature(57).letters.length, 3);
  assert.ok(ladder(R("shankarabharanam")).every((n) => staffNote(R("shankarabharanam"), n, 57).sign === null));
  assert.equal(staffNote(R("kalyani"), { s: "M", o: 0 }, 60).sign, 1);
  // Middle C, and the C above it.
  assert.deepEqual([staffNote(R("mohanam"), { s: "S", o: 0 }).step, staffNote(R("mohanam"), { s: "S", o: 1 }).step], [0, 7]);
});

test("swaras by their full names", () => {
  assert.deepEqual(["S", "R", "G", "M", "P", "D", "N"].map((s) => sthana(R("mayamalavagowla"), s)), ["S", "R1", "G3", "M1", "P", "D1", "N3"]);
  assert.equal(sthana(R("kalyani"), "M"), "M2");
  assert.equal(sthana(R("kharaharapriya"), "G"), "G2");
  for (const r of RAGAS) for (const s in r.notes) assert.ok(sthana(r, s), `${r.id} ${s}`);
});

// A voice-like sound: a fundamental weaker than its overtones, some breath.
const tone = (hz, rate, n = 2048, noise = 0.01) => Float32Array.from({ length: n }, (_, i) => {
  let v = 0;
  [0.3, 0.6, 0.35, 0.3, 0.1, 0.12].forEach((a, h) => (v += a * Math.sin((2 * Math.PI * hz * (h + 1) * i) / rate + h)));
  return v * 0.1 + (Math.random() - 0.5) * noise;
});

test("pitch is right to a few cents from a man's low notes to a child's high ones", () => {
  for (const rate of [44100, 48000]) for (let m = 41; m <= 86; m += 1.5) {
    const d = detect(tone(toHz(m), rate), rate);
    assert.ok(d.hz && Math.abs(toMidi(d.hz) - m) < 0.08, `${m} at ${rate}: ${d.hz && toMidi(d.hz)}`);
  }
});

test("silence and noise aren't notes", () => {
  assert.equal(detect(new Float32Array(2048), 48000).hz, null);
  let heard = 0;
  for (let k = 0; k < 40; k++) if (detect(Float32Array.from({ length: 2048 }, () => (Math.random() - 0.5) * 0.3), 48000).hz) heard++;
  assert.ok(heard < 2, `${heard} of 40`);
});

// sing makes frames for a phrase: how sharp each note is, seconds a beat, a
// quick slide between notes and a little wobble.
function sing(raga, notes, { off = () => 0, beat = 0.5, octave = 0, gap = false } = {}) {
  const frames = [];
  let t = 0, last = null;
  notes.forEach((n, i) => {
    const to = semis(raga, n) + octave * 12 + off(i);
    const count = Math.round((n.d * beat) / FRAME);
    for (let k = 0; k < count; k++) {
      const slide = last !== null && k < 3 ? last + ((to - last) * (k + 1)) / 4 : to;
      frames.push({ t: (t += FRAME), at: slide + Math.sin(t * 34) * 0.12 });
    }
    if (gap) for (let k = 0; k < 3; k++) frames.push({ t: (t += FRAME), at: null });
    last = gap ? null : to;
  });
  return frames;
}
const sh = R("shankarabharanam");

test("a phrase sung well is good at any speed and in any octave", () => {
  const p = parse("S R G M P:2 P M G R S:2");
  for (const o of [{}, { beat: 0.25 }, { beat: 1 }, { octave: -1 }, { octave: 1, gap: true }]) {
    const j = judge(sh, p, sing(sh, p, o));
    assert.equal(j.score, 1, JSON.stringify([o, j.notes]));
    assert.equal(j.octave, o.octave || 0);
  }
});

test("it says which note was off, and which way", () => {
  const p = parse("S R G M P");
  const low = judge(sh, p, sing(sh, p, { off: (i) => (i === 2 ? -0.6 : 0) }));
  assert.deepEqual(low.notes.map((n) => n.result), ["good", "good", "low", "good", "good"]);
  assert.ok(Math.abs(low.notes[2].cents + 60) < 15);
  const wrong = judge(sh, p, sing(sh, parse("S R M M P")));
  assert.equal(wrong.notes[2].result === "good", false);
  const left = judge(sh, p, sing(sh, parse("S R P")));
  assert.deepEqual(left.notes.map((n) => n.result), ["good", "good", "missed", "missed", "good"]);
  const jump = judge(sh, parse("S P S"), sing(sh, parse("S D S")));
  assert.equal(jump.notes[1].result, "wrong");
  assert.equal(jump.notes[1].heard.s, "D");
  assert.equal(judge(sh, p, []), null);
});

test("extra notes and uneven rhythm are noticed, a young child gets more room", () => {
  const p = parse("S G P");
  assert.equal(judge(sh, p, sing(sh, p)).extra, 0);
  assert.ok(judge(sh, p, sing(sh, parse("S G:2 M:0.8 P"))).extra >= 1);
  const q = parse("S R G M P");
  const uneven = judge(sh, q, sing(sh, [{ s: "S", o: 0, d: 1 }, { s: "R", o: 0, d: 3 }, { s: "G", o: 0, d: 1 }, { s: "M", o: 0, d: 1 }, { s: "P", o: 0, d: 1 }]));
  assert.deepEqual(uneven.pace.held, [1]);
  const off = sing(sh, q, { off: () => 0.5 });
  assert.ok(judge(sh, q, off, { easy: true }).score > judge(sh, q, off).score);
});

test("following along: it knows where you are, and when you've finished", () => {
  const p = parse("S R G G P");
  const f = new Follow(sh, p, false);
  const seen = [];
  let gap = true;
  for (const x of sing(sh, p, { gap: true, octave: 1 })) { if (x.at === null) { gap = true; continue; } f.hear(x.at, gap); gap = false; if (seen.at(-1) !== f.i) seen.push(f.i); }
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  assert.ok(f.done);
});

test("free playing is written down", () => {
  const p = parse("G P D P:2 G R S:2");
  const m = R("mohanam");
  assert.equal(write(transcribe(m, sing(m, p, { gap: true }))), write(p));
  assert.equal(write(transcribe(m, sing(m, p, { octave: -1, gap: true }))), write(p));
  assert.equal(nearest(m, 5.6).s, "P");
});
