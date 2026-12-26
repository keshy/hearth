// The pitch of a phrase as one flowing line. Staff notes are steps; a singer
// isn't. Everything that sounds a phrase or draws its curve uses this.

import { semis, ladder } from "./theory.js";

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// pitchLine returns {starts, end, at(t)}: when each note begins in seconds,
// and how many semitones above Sa the line is at any moment.
export function pitchLine(raga, notes, beat) {
  const starts = [];
  let t = 0;
  for (const n of notes) { starts.push(t); t += n.d * beat; }
  const end = t;
  const tones = notes.map((n) => semis(raga, n));
  const scale = ladder(raga, -24, 36).map((n) => semis(raga, n));
  const above = tones.map((x) => scale.find((y) => y > x));
  const below = tones.map((x) => [...scale].reverse().find((y) => y < x));
  function at(time) {
    let i = 0;
    while (i + 1 < notes.length && starts[i + 1] <= time) i++;
    const n = notes[i], len = n.d * beat, into = time - starts[i];
    const to = tones[i], before = i ? tones[i - 1] : to;
    if (n.g === "slide") {
      // Leans on the note it comes from (or the one below), then glides up.
      const from = before !== to ? before : below[i];
      return from + (to - from) * ease((into - len * 0.12) / Math.min(0.45, len * 0.5));
    }
    if (n.g === "shake") {
      const shakes = Math.max(2, Math.round(len / 0.32));
      return to + (Math.min(2, above[i] - to) * (1 - Math.cos((2 * Math.PI * shakes * into) / len))) / 2;
    }
    let p = before + (to - before) * ease(into / 0.07 + 0.35);
    // A held note is alive, just barely.
    if (into > 0.5) p += 0.12 * Math.min(1, (into - 0.5) * 2) * Math.sin(2 * Math.PI * 5.2 * (into - 0.5));
    return p;
  }
  return { starts, end, at };
}
