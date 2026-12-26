// Working out what somebody sang or played. Sound arrives as frames {t, at}:
// at is semitones above Sa, or null for silence. judge lines them up with a
// phrase, without minding the speed; transcribe writes down whatever it was.

import { semis, nearest } from "./theory.js";

export const FRAME = 0.022;
const FAR = 2.5; // semitones; anything farther off counts the same

// line finds which note of the phrase each frame most likely belongs to: they
// come in order, and one may be left out, at a price.
function line(at, want) {
  const n = want.length, m = at.length;
  const SKIP = 14, MOVE = 0.4;
  const cost = (i, f) => Math.min(FAR, Math.max(0, Math.abs(at[f].at - want[i].at) - want[i].loose)) ** 2;
  let row = Float64Array.from({ length: n }, (_, i) => i * SKIP + cost(i, 0));
  const back = [new Int16Array(n)];
  for (let f = 1; f < m; f++) {
    const next = new Float64Array(n), b = new Int16Array(n);
    for (let i = 0; i < n; i++) {
      let best = row[i], from = i;
      for (let j = 1; j <= Math.min(3, i); j++) {
        const c = row[i - j] + (j - 1) * SKIP + (at[f].fresh ? 0 : MOVE);
        if (c < best) { best = c; from = i - j; }
      }
      next[i] = best + cost(i, f);
      b[i] = from;
    }
    row = next;
    back.push(b);
  }
  let i = 0;
  for (let k = 1; k < n; k++) if (row[k] + (n - 1 - k) * SKIP < row[i] + (n - 1 - i) * SKIP) i = k;
  const total = row[i] + (n - 1 - i) * SKIP;
  const belongs = new Array(m);
  for (let f = m - 1; f >= 0; f--) { belongs[f] = i; i = back[f][i]; }
  return { total, belongs };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };

// voiced drops the silences and marks the first frame after each.
function voiced(frames) {
  const out = [];
  let gap = true;
  for (const f of frames) {
    if (f.at === null || f.at === undefined) { gap = true; continue; }
    out.push({ ...f, fresh: gap || !!f.fresh });
    gap = false;
  }
  return out;
}

// judge returns null if there was nothing to hear, or {score 0..1, notes,
// extra, octave}. Each note is {result, cents, heard, secs}: result is
// "good", "low", "high" (nearly), "wrong" (heard says which note it was) or
// "missed". easy widens what counts as good, for the very young.
export function judge(raga, notes, frames, { easy = false } = {}) {
  const at = voiced(frames);
  if (at.length < 4) return null;
  const want = notes.map((n) => ({ at: semis(raga, n), loose: n.g === "shake" ? 1.2 : 0 }));
  // Any octave will do, so long as it's the same one throughout.
  let best = null;
  for (const o of [0, -12, 12, -24, 24]) {
    const moved = at.map((f) => ({ ...f, at: f.at - o }));
    const l = line(moved, want);
    if (!best || l.total < best.total - 1e-6) best = { ...l, octave: o / 12, moved };
  }
  const { belongs, moved } = best;
  const own = notes.map(() => []);
  moved.forEach((f, k) => own[belongs[k]].push(f));
  // The same note twice in a row: share out what was held between them.
  for (let i = 0; i < notes.length; i++) {
    let j = i;
    while (j + 1 < notes.length && want[j + 1].at === want[i].at) j++;
    if (j > i) {
      const all = own.slice(i, j + 1).flat();
      const parts = j - i + 1;
      for (let k = 0; k < parts; k++) own[i + k] = all.slice(Math.floor((k * all.length) / parts), Math.floor(((k + 1) * all.length) / parts));
      i = j;
    }
  }
  const good = easy ? 60 : 38, close = easy ? 110 : 85;
  let extra = 0;
  const out = notes.map((n, i) => {
    const f = own[i];
    if (f.length < 3) return { result: "missed", cents: null, secs: 0 };
    // The start and end of a note slide; the middle is what was meant.
    const cut = f.length > 8 ? Math.floor(f.length * 0.2) : 0;
    const mid = f.slice(cut, f.length - cut);
    const off = median(mid.map((x) => x.at)) - want[i].at;
    const cents = Math.round(off * 100);
    const room = want[i].loose * 100;
    const secs = f.length * FRAME;
    // Another note along the way, held long enough to be meant.
    let run = 0;
    for (const x of f) {
      if (Math.abs(x.at - want[i].at) > 0.7 + want[i].loose && Math.abs(off) < 0.7) { if (++run === 9) extra++; } else run = 0;
    }
    const a = Math.abs(cents);
    if (a <= good + room) return { result: "good", cents, secs };
    if (a <= close + room) return { result: cents < 0 ? "low" : "high", cents, secs };
    return { result: "wrong", cents, secs, heard: nearest(raga, want[i].at + off) };
  });
  const points = { good: 1, low: 0.6, high: 0.6, wrong: 0.1, missed: 0 };
  const score = Math.max(0, out.reduce((t, n) => t + points[n.result], 0) / out.length - extra * 0.08);
  return { score, notes: out, extra, octave: best.octave, frames: own, pace: pace(notes, out) };
}

// pace looks at the rhythm: the notes held much longer or shorter than
// written, compared with how fast they went overall.
function pace(notes, out) {
  const ok = out.map((o, i) => ({ i, rate: o.secs / notes[i].d })).filter((x) => out[x.i].result !== "missed");
  const mid = median(ok.map((x) => x.rate));
  if (!mid || ok.length < 3) return { rushed: [], held: [] };
  // The last note's often cut short or held, and that's fine.
  const inner = ok.filter((x) => x.i < notes.length - 1);
  return { rushed: inner.filter((x) => x.rate < mid * 0.5).map((x) => x.i), held: inner.filter((x) => x.rate > mid * 2.1).map((x) => x.i) };
}

// Follow says, while they're still singing, which note they're up to.
export class Follow {
  constructor(raga, notes, easy) {
    this.want = notes.map((n) => ({ at: semis(raga, n), loose: n.g === "shake" ? 1.2 : 0 }));
    this.ok = easy ? 0.75 : 0.55;
    this.i = 0;
    this.hits = 0;
    this.octave = null;
    this.off = 0;
    this.done = false;
  }

  hear(at, fresh) {
    if (at === null || this.done) return this;
    const near = (i, o) => Math.max(0, Math.abs(at - o - this.want[i].at) - this.want[i].loose);
    if (this.octave === null) {
      const o = [0, -12, 12, -24, 24].find((k) => near(0, k) < this.ok);
      if (o === undefined) { this.off = at - Math.round((at - this.want[0].at) / 12) * 12 - this.want[0].at; return this; }
      this.octave = o;
    }
    const o = this.octave;
    this.off = at - o - this.want[this.i].at;
    if (near(this.i, o) < this.ok) this.hits++;
    else if (this.hits >= 4 && this.i + 1 < this.want.length && near(this.i + 1, o) < this.ok) { this.i++; this.hits = 1; }
    if (fresh && this.hits >= 4 && this.i + 1 < this.want.length && this.want[this.i + 1].at === this.want[this.i].at) { this.i++; this.hits = 1; }
    if (this.i === this.want.length - 1 && this.hits >= 5) this.done = true;
    return this;
  }
}

// transcribe writes down free playing as a phrase in the raga: the nearest
// swara for each steady stretch, with lengths rounded to half beats.
export function transcribe(raga, frames, max = 24) {
  const at = voiced(frames);
  if (at.length < 5) return [];
  const mid = median(at.map((f) => f.at));
  // Bring it to the octave the phrase is written in.
  const o = Math.round((mid - 6) / 12) * 12;
  const runs = [];
  for (let k = 0; k < at.length; k++) {
    const around = at.slice(Math.max(0, k - 2), k + 3).map((f) => f.at - o);
    const n = nearest(raga, median(around));
    const last = runs[runs.length - 1];
    if (last && last.n.s === n.s && last.n.o === n.o && last.n.a === n.a && !at[k].fresh) last.count++;
    else runs.push({ n, count: 1 });
  }
  const real = runs.filter((r) => r.count >= 5);
  if (!real.length) return [];
  const beat = Math.max(8, median(real.map((r) => r.count)));
  return real.slice(0, max).map((r) => ({ s: r.n.s, ...(r.n.a && { a: r.n.a }), o: Math.max(-1, Math.min(1, r.n.o)), d: Math.max(0.5, Math.min(4, Math.round((r.count / beat) * 2) / 2)) }));
}
