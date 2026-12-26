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

// createWords sings a line of a song with its words: clips are its syllables
// (made by tools/make-words.mjs), and line is one line from songs.js. The
// vowel lands on the beat, with its consonant just before, as singers do;
// one syllable can move through several notes.
export function createWords(rate, samples, clips) {
  for (const c of Object.values(clips)) {
    let t = 0;
    c.times = c.marks.map((m) => (t += m));
    // How long its beginning takes: breath, and then the voiced part.
    c.breath = Math.min(c.times[0], Math.round(rate * 0.13)) / rate;
    c.onset = Math.min(0.13, (c.times[c.open] - c.times[0]) / rate);
  }
  const MIN = 0.09; // the least a vowel gets
  function sing(raga, words, sa, beat) {
    const line = pitchLine(raga, words.notes, beat), lead = 0.3, tail = 0.3;
    const out = new Float32Array(Math.ceil((lead + line.end + tail) * rate));
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const a = rnd() * 6, b = rnd() * 6;
    const drift = (t) => 0.035 * Math.sin(2 * Math.PI * 1.7 * t + a) + 0.03 * Math.sin(2 * Math.PI * 3.1 * t + b);
    // When each begins, once it's fitted into the note before it.
    const list = words.syl.map((y, i) => {
      const c = clips[y.text], t0 = line.starts[y.at], before = i ? t0 - line.starts[words.syl[i - 1].at] : 0.6;
      const fit = Math.min(1, Math.max(0, before * 0.45) / (c.breath + c.onset + 1e-6));
      return { c, t0, breath: c.breath * fit, from: t0 - c.onset * fit };
    });
    list.forEach((y, i) => {
      const { c, t0, from, breath } = y, next = list[i + 1], T = c.times;
      const x = (k) => (k >= 0 && k < c.len ? samples[c.at + k] : 0);
      const put = (at, first, n, g = 1) => {
        const fade = Math.min(120, n / 2);
        for (let k = 0; k < n; k++) { const o = at + k; if (o >= 0 && o < out.length) out[o] += x(first + k) * g * Math.min(1, (k + 1) / fade, (n - k) / fade); }
      };
      const nb = Math.round(breath * rate);
      put(Math.round((lead + from) * rate) - nb, T[0] - nb, nb, 1.4);
      const stop = next ? Math.max(t0 + MIN, next.from - next.breath + (next.breath > 0.03 ? 0.01 : 0.045)) : line.end + tail * 0.5;
      // The end of a closed syllable, then what's left is the vowel's.
      const endT = c.ends ? Math.min((T.at(-1) - T[c.close]) / rate, 0.28, (stop - t0) * 0.42) : 0;
      const shut = stop - endT;
      const steady = Math.min(c.close - 6, c.open + Math.max(4, Math.round((c.close - c.open) * 0.22)));
      const settle = Math.min((T[steady] - T[c.open]) / rate, (shut - t0) * 0.5);
      const top = Math.max(steady + 4, Math.min(c.close - 2, steady + 50));
      const near = (t) => { let lo = 0, hi = T.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (T[m] <= t) lo = m; else hi = m - 1; } return lo; };
      let wander = steady, dir = 1, pace = 1;
      for (let t = from; t < stop;) {
        const cycle = rate / (440 * 2 ** ((sa + line.at(Math.max(0, t)) + drift(t) + (rnd() - 0.5) * 0.05 - 69) / 12));
        let j;
        if (t < t0) j = near(T[0] + ((t - from) / (t0 - from)) * (T[c.open] - T[0]));
        else if (t < t0 + settle) { j = near(T[c.open] + ((t - t0) / settle) * (T[steady] - T[c.open])); }
        else if (t < shut) {
          j = Math.max(steady, Math.min(top, Math.round(wander)));
          // Through it once as it was said, then slowly to and fro: any
          // faster and a long note sounds like the syllable said again.
          wander += dir * pace * (cycle / Math.max(20, T[j + 1] - T[j])) * (0.9 + rnd() * 0.2);
          if (wander >= top) { wander = top; dir = -1; pace = 0.35; }
          if (wander <= steady) { wander = steady; dir = 1; }
        } else j = near(T[c.close] + ((t - shut) / endT) * (T.at(-1) - T[c.close]));
        const own = Math.max(20, T[j + 1] - T[j]), half = Math.round(own);
        const g = Math.min(1, (t - from) / (i && breath < 0.03 ? 0.04 : 0.012) + 0.2, Math.max(0, (stop - t) / (!next ? 0.2 : next.breath > 0.03 ? 0.025 : 0.045))) * Math.min(1.6, cycle / own) * (t < t0 ? 1.4 : 1);
        const mid = (lead + t) * rate, at = Math.round(mid), part = mid - at;
        for (let k = -half; k <= half; k++) {
          const o = at + k;
          if (o < 0 || o >= out.length) continue;
          const s = T[j] + k - part, f = Math.floor(s), r = s - f;
          out[o] += (x(f) * (1 - r) + x(f + 1) * r) * g * (0.5 + 0.5 * Math.cos((Math.PI * k) / half));
        }
        t += cycle / rate;
      }
    });
    // Rounds off the odd loud consonant.
    for (let i = 0; i < out.length; i++) { const v = Math.abs(out[i]); if (v > 0.55) out[i] = Math.sign(out[i]) * (0.55 + 0.4 * Math.tanh((v - 0.55) / 0.4)); }
    return { sound: out, lead, line };
  }
  return { sing, rate };
}

// One byte a sample, finer near silence (mu-law).
export const unpack = (bytes) => Float32Array.from(bytes, (b) => { const low = b > 127, k = (low ? 255 - b : b) / 127, v = (256 ** k - 1) / 255; return low ? -v : v; });

export async function loadWords(id, base = "assets/words/") {
  const get = async (f) => { const r = await fetch(base + f); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r; };
  const [bin, info] = await Promise.all([get(`${id}.bin`).then((r) => r.arrayBuffer()), get(`${id}.json`).then((r) => r.json())]);
  return createWords(info.rate, unpack(new Uint8Array(bin)), info.clips);
}

export async function loadSinger(base = "assets/") {
  const [wav, info] = await Promise.all([fetch(`${base}voice.wav`).then((r) => r.arrayBuffer()), fetch(`${base}voice.json`).then((r) => r.json())]);
  const ints = new Int16Array(wav, 44, Math.floor((wav.byteLength - 44) / 2));
  return createSinger(info.rate, Float32Array.from(ints, (v) => v / 32768), info.clips);
}
