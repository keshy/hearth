// The guru's singing voice. Seven recorded syllables are cut into single
// cycles of the voice, and laid out again closer together or farther apart:
// that moves the pitch wherever the melody goes and keeps the voice's own
// colour (the method's called PSOLA).

import { pitchLine } from "./line.js";

export function createSinger(rate, samples, clips) {
  // sing returns the phrase as sound at the singer's rate. It starts lead
  // seconds before the first beat, to leave room for the "S" of Sa.
  function sing(raga, notes, sa, beat) {
    const line = pitchLine(raga, notes, beat);
    const lead = 0.3, tail = 0.25;
    const out = new Float32Array(Math.ceil((lead + line.end + tail) * rate));
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // No voice holds perfectly still: a slow drift of a few cents, a slower
    // one in loudness.
    const a = rnd() * 6, b = rnd() * 6;
    const drift = (t) => 0.035 * Math.sin(2 * Math.PI * 1.7 * t + a) + 0.03 * Math.sin(2 * Math.PI * 3.1 * t + b);
    notes.forEach((n, i) => {
      const c = clips[n.s];
      const t0 = line.starts[i], len = n.d * beat, last = i === notes.length - 1;
      const t1 = t0 + len + (last ? tail * 0.6 : 0.02);
      const x = (k) => (k >= 0 && k < c.len ? samples[c.at + k] : 0);
      // What comes before the voice, exactly as it was said.
      const fade = 240;
      for (let k = 0; k < c.voice; k++) {
        const at = Math.round((lead + t0) * rate) - c.voice + k;
        if (at < 0) continue;
        out[at] += x(k) * Math.min(1, k / fade, (c.voice - k) / fade);
      }
      // The voice: the start of the syllable once, then to and fro in its
      // steady middle for as long as the note lasts.
      const marks = c.marks;
      const steady = Math.floor(marks.length * 0.28), top = marks.length - 3;
      const attack = Math.min((marks[steady] - marks[0]) / rate, len * 0.6);
      const speed = (marks[steady] - marks[0]) / rate / attack;
      let j = 0, dir = 1, wander = steady;
      for (let t = t0; t < t1;) {
        const hz = 440 * 2 ** ((sa + line.at(t) + drift(t) + (rnd() - 0.5) * 0.05 - 69) / 12);
        const cycle = rate / hz;
        const into = t - t0;
        if (into < attack) {
          const want = marks[0] + into * speed * rate;
          while (j + 1 < steady && marks[j + 1] <= want) j++;
          wander = j;
        } else {
          const own = (marks[wander + 1] || marks[wander] + cycle) - marks[wander];
          j = Math.round(wander);
          wander += dir * (cycle / own) * (0.9 + rnd() * 0.2);
          if (wander >= top) { wander = top; dir = -1; }
          if (wander <= steady) { wander = steady; dir = 1; }
          j = Math.max(steady, Math.min(top, Math.round(wander)));
          wander = Math.max(steady, Math.min(top, wander));
        }
        const own = Math.max(20, (marks[j + 1] ?? marks[j] + (marks[j] - marks[j - 1])) - marks[j]);
        // In at the start, out at the end.
        const g = Math.min(1, into / 0.012 + 0.2, Math.max(0, (t1 - t) / (last ? 0.18 : 0.035))) * Math.min(1.6, cycle / own);
        const mid = (lead + t) * rate, at = Math.round(mid);
        const half = Math.round(own);
        // Between samples, so the pitch stays true on high notes.
        const part = mid - at;
        for (let k = -half; k <= half; k++) {
          const o = at + k;
          if (o < 0 || o >= out.length) continue;
          const s = marks[j] + k - part, f = Math.floor(s), r = s - f;
          out[o] += (x(f) * (1 - r) + x(f + 1) * r) * g * (0.5 + 0.5 * Math.cos((Math.PI * k) / half));
        }
        t += cycle / rate;
      }
    });
    return { sound: out, lead, line };
  }
  return { sing, rate };
}

export async function loadSinger(base = "assets/") {
  const [wav, info] = await Promise.all([fetch(`${base}voice.wav`).then((r) => r.arrayBuffer()), fetch(`${base}voice.json`).then((r) => r.json())]);
  const ints = new Int16Array(wav, 44, Math.floor((wav.byteLength - 44) / 2));
  return createSinger(info.rate, Float32Array.from(ints, (v) => v / 32768), info.clips);
}
