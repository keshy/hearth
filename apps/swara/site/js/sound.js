// Everything heard: the guru's voice, piano, violin and flute, and the
// tanpura behind them. Call wake() from a tap, since browsers need one.

import { pitchLine } from "./line.js";
import { loadSinger, loadWords } from "./singer.js";
import { ladder, semis } from "./theory.js";

const NOTES = { piano: "C2 E2 Ab2 C3 E3 Ab3 C4 E4 Ab4 C5 E5 Ab5 C6 E6", violin: "C3 E3 Ab3 C4 E4 Ab4 C5 E5 Ab5 C6", flute: "C3 E3 Ab3 C4 E4 Ab4 C5 E5 Ab5 C6" };
// How sharp each recording is, in cents (measured): a tanpura shows it up.
const SHARP = { piano: [13, 13, 15, 13, 8, 12, 13, 24, 5, 19, 19, 13, 6, 4], violin: [8, 7, 5, -5, 0, 1, 4, 0, 0, 0], flute: [8, 8, 8, 8, 9, 6, 3, 1, 4, 9] };
const PC = { C: 0, E: 4, Ab: 8 };
export const SOUNDS = [["voice", "Singing"], ["piano", "Piano"], ["violin", "Violin"], ["flute", "Flute"]];

export class Sound {
  constructor() {
    this.sets = {};
    this.playing = new Set();
  }

  wake() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      // Tell iPads this page both plays and listens, or the mic turns the
      // loudspeaker down.
      if (navigator.audioSession) try { navigator.audioSession.type = "play-and-record"; } catch { /* older */ }
      this.ctx = new Ctx();
      const c = this.ctx;
      this.out = c.createDynamicsCompressor();
      this.out.threshold.value = -10;
      this.out.ratio.value = 6;
      this.out.connect(c.destination);
      this.dry = c.createGain();
      this.dry.connect(this.out);
      const room = c.createConvolver();
      room.buffer = this.hall(1.6);
      const wet = c.createGain();
      wet.gain.value = 0.22;
      this.dry.connect(room).connect(wet).connect(this.out);
      this.droneGain = c.createGain();
      this.droneGain.gain.value = 0;
      this.droneGain.connect(this.out);
    }
    if (this.ctx.state !== "running") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  get now() { return this.ctx.currentTime; }

  hall(secs) {
    const c = this.ctx, n = Math.round(secs * c.sampleRate), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate;
        // Duller as it dies away.
        lp += ((Math.random() * 2 - 1) - lp) * (0.5 * Math.exp(-t * 2) + 0.08);
        d[i] = t < 0.008 ? 0 : lp * Math.exp(-t * 4.2);
      }
    }
    return b;
  }

  async load(kind) {
    this.sets[kind] ||= (kind === "voice" ? loadSinger() : kind.startsWith("words/") ? loadWords(kind.slice(6)) : Promise.all(NOTES[kind].split(" ").map(async (n, i) => {
      const raw = await fetch(`assets/${kind}/${n}.mp3`).then((r) => r.arrayBuffer());
      const buffer = await new Promise((ok, no) => this.ctx.decodeAudioData(raw, ok, no));
      const d = buffer.getChannelData(0);
      // MP3s begin with a sliver of silence, which would make every note late.
      let skip = 0;
      while (skip < d.length && Math.abs(d[skip]) < 0.002) skip++;
      return { midi: PC[n.slice(0, -1)] + 12 * (Number(n.at(-1)) + 1) + SHARP[kind][i] / 100, buffer, skip: skip / buffer.sampleRate };
    }))).catch((e) => { delete this.sets[kind]; throw e; });
    return this.sets[kind];
  }

  // play sounds a phrase and says when each note starts (in the context's
  // own time), so the page can point along. stop() cuts it short.
  // at is when to begin, if that matters. words is {song, line}: a line of a
  // bhajan (songs.js), which the voice then sings with its words.
  async play(raga, notes, { sa = 60, beat = 0.7, sound = "voice", loud = 1, at = 0, words = null } = {}) {
    this.wake();
    const set = await this.load(sound === "voice" && words ? `words/${words.song}` : sound);
    const c = this.ctx, bus = c.createGain();
    bus.gain.value = loud;
    bus.connect(this.dry);
    const nodes = [];
    let start, line;
    if (sound === "voice") {
      const s = set.sing(raga, words ? words.line : notes, sa, beat);
      const b = c.createBuffer(1, s.sound.length, set.rate);
      b.copyToChannel(s.sound, 0);
      const src = c.createBufferSource();
      src.buffer = b;
      src.connect(bus);
      line = s.line;
      start = Math.max(at, c.currentTime + 0.06 + s.lead);
      src.start(start - s.lead);
      nodes.push(src);
    } else {
      // A piano can't bend a note, so its ornaments are quick little notes.
      const list = sound === "piano" ? flat(raga, notes) : notes;
      line = pitchLine(raga, notes, beat);
      const own = pitchLine(raga, list, beat);
      start = Math.max(at, c.currentTime + 0.1);
      list.forEach((n, i) => nodes.push(this.strike(set, sound, sa + semis(raga, n), start + own.starts[i], n.d * beat, bus, sound === "piano" ? null : (t) => sa + own.at(own.starts[i] + t))));
    }
    const me = {
      start, line, end: start + line.end,
      stop: () => {
        if (!this.playing.delete(me)) return;
        bus.gain.setTargetAtTime(0, c.currentTime, 0.04);
        setTimeout(() => { nodes.forEach((n) => { try { n.stop(); } catch { /* ended */ } }); bus.disconnect(); }, 250);
        me.finish?.();
      },
    };
    this.playing.add(me);
    me.done = new Promise((ok) => {
      me.finish = ok;
      const wait = () => (c.currentTime >= me.end || !this.playing.has(me) ? (this.playing.delete(me), ok()) : setTimeout(wait, 40));
      wait();
    });
    return me;
  }

  strike(set, sound, midi, at, len, bus, bend) {
    const c = this.ctx;
    const s = set.reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a));
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = s.buffer;
    const rate = (m) => 2 ** ((m - s.midi) / 12);
    src.playbackRate.value = rate(midi);
    if (bend) for (let t = 0; t <= len + 0.05; t += 0.012) src.playbackRate.setValueAtTime(rate(bend(Math.min(t, len - 0.001))), at + t);
    const top = sound === "piano" ? 5 : 3.4;
    if (sound === "piano") g.gain.setValueAtTime(top, at);
    else { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(top, at + 0.05); }
    const off = at + len + (sound === "piano" ? 0.08 : -0.02);
    g.gain.setTargetAtTime(0, off, sound === "piano" ? 0.12 : 0.05);
    src.connect(g).connect(bus);
    src.start(at, s.skip);
    src.stop(off + 0.7);
    return src;
  }

  // key sounds one key of the on-screen keyboard until it's let go.
  async key(midi, sound = "piano") {
    this.wake();
    if (sound === "voice") sound = "piano";
    const set = await this.load(sound);
    this.strike(set, sound, midi, this.now + 0.005, sound === "piano" ? 1.1 : 0.7, this.dry);
  }

  stopAll() { for (const p of [...this.playing]) p.stop(); }

  // ---------- tanpura ----------

  // Four strings, Pa (or for ragas without Pa, Ma or Ni), high Sa twice, low Sa,
  // round and round. Each pluck's overtones swell one after another, which is
  // the buzz of the thread under a real one's strings.
  async drone(on, sa = 60, raga = null, level = 0.5) {
    this.wake();
    const c = this.ctx;
    if (!on) { this.droneGain.gain.setTargetAtTime(0, c.currentTime, 0.15); return; }
    const base = 36 + ((((Math.round(sa) % 12) + 12) % 12) + 12 * (sa % 12 > 7 ? 0 : 1));
    const first = !raga ? 7 : firstString(raga);
    const id = `${base}/${first}`;
    if (this.droneId !== id) {
      this.droneId = id;
      const old = this.droneSrc;
      const buffer = tanpura(c, base, first);
      const src = c.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(this.droneGain);
      src.start();
      this.droneSrc = src;
      old?.stop();
    }
    this.droneGain.gain.setTargetAtTime(level, c.currentTime, 0.35);
  }
}

// Pa if the raga has it, or the plain Ma. A sharp Ma would sour the whole
// drone, so then it's a high Ni, or Sa once more.
export function firstString({ notes }) {
  return notes.P === 7 ? 7 : notes.M === 5 ? 5 : notes.N === 11 ? 11 : 12;
}

// flat spells ornaments out as short plain notes.
export function flat(raga, notes) {
  const scale = ladder(raga, -24, 36);
  return notes.flatMap((n, i) => {
    const at = scale.findIndex((x) => x.s === n.s && x.o === (n.o || 0));
    if (n.g === "slide" && n.d >= 0.5) {
      const from = i && semis(raga, notes[i - 1]) !== semis(raga, n) ? notes[i - 1] : scale[at - 1];
      return [{ s: from.s, o: from.o || 0, a: from.a, d: 0.25 }, { ...n, g: undefined, d: n.d - 0.25 }];
    }
    if (n.g === "shake" && n.d >= 1 && scale[at + 1]) {
      const out = [];
      for (let t = 0; t < n.d - 0.01; t += 0.25) out.push({ ...((t * 4) % 2 ? scale[at + 1] : { s: n.s, o: n.o || 0, a: n.a }), d: 0.25 });
      return out;
    }
    return [{ ...n, g: undefined }];
  });
}

function tanpura(c, base, first) {
  const rate = 24000, gap = 1.15, secs = gap * 4;
  const n = Math.round(rate * secs);
  const b = c.createBuffer(2, n, rate);
  const L = b.getChannelData(0), R = b.getChannelData(1);
  [base + first, base + 12, base + 12.03, base].forEach((midi, k) => {
    const hz = 440 * 2 ** ((midi - 69) / 12);
    const start = Math.round(k * gap * rate), long = Math.round(rate * 4.4);
    const pan = [0.35, 0.6, 0.42, 0.5][k];
    for (let h = 1; h <= 26 && hz * h < 7500; h++) {
      // Overtone h is loudest a moment after h - 1.
      const peak = 0.03 + h * 0.035, a = 0.05 / h ** 0.55, die = 1.1 + h * 0.05;
      const w = (2 * Math.PI * hz * h * (1 + 0.00002 * h * h)) / rate;
      const cos = 2 * Math.cos(w);
      let y1 = Math.sin(-w), y2 = Math.sin(-2 * w);
      for (let i = 0; i < long; i++) {
        const y = cos * y1 - y2;
        y2 = y1; y1 = y;
        const t = i / rate;
        const env = (t < peak ? 0.25 + (0.75 * t) / peak : 1) * Math.exp(-Math.max(0, t - peak) * die) * Math.min(1, t / 0.01) * Math.min(1, (4.4 - t) * 3);
        const v = y * a * env, at = (start + i) % n;
        L[at] += v * (1 - pan);
        R[at] += v * pan;
      }
    }
  });
  return b;
}
