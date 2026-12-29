// Plays the songs: a small band of synthesisers and drums, arranged on the
// fly. It holds back while you're cruising and lets go when it matters.

import { SONGS } from "./songs.js";

const SR = 6.28318530718, mtof = (m) => 440 * 2 ** ((m - 69) / 12), rnd = () => Math.random() * 2 - 1;

function make(ctx, sec, fn, ch = 1) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(ch, n, ctx.sampleRate);
  for (let c = 0; c < ch; c++) { const d = b.getChannelData(c), s = {}; for (let i = 0; i < n; i++) d[i] = fn(i / ctx.sampleRate, s, ctx.sampleRate, c); }
  return b;
}
// A plucked string: a burst of noise going round a loop that softens it.
function string(ctx, f, sec, { bright = 0.5, buzz = 0, decay = 0.996, pick = 0.2 }) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0), N = ctx.sampleRate / f, L = Math.floor(N), fr = N - L, r = new Float32Array(L + 2); let l = 0;
  for (let i = 0; i < L + 2; i++) { l += (rnd() - l) * (0.15 + bright * 0.8); r[i] = l; } const q = r.slice(), pk = Math.floor(L * pick); for (let i = 0; i < L + 2; i++) r[i] = q[i] - q[(i + pk) % (L + 2)] * 0.8;
  let p = 0, m = 0, lp = 0; const M = L + 2;
  for (let i = 0; i < n; i++) { const a = r[p], c = r[(p + 1) % M], v = a * (1 - fr) + c * fr; lp += (v - lp) * (0.35 + bright * 0.6); let y = lp * decay; if (buzz && y > 0.04) y = 0.04 + (y - 0.04) * (1 - buzz); r[p] = y; p = (p + 1) % M; m = v + (buzz ? (v - y) * 3 : 0); d[i] = m * Math.min(1, i / 60) * Math.min(1, (n - i) / 2000); }
  let k = 0; for (let i = 0; i < n; i++) k = Math.max(k, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] /= k || 1; return b;
}

export class Music {
  constructor(sound) {
    const C = (this.C = sound.ctx); this.snd = sound;
    this.out = C.createGain(); this.out.gain.value = 0; this.lp = C.createBiquadFilter(); this.lp.type = "lowpass"; this.lp.frequency.value = 18000; this.lp.Q.value = 0.4; this.out.connect(this.lp).connect(sound.duck);
    this.drums = C.createGain(); this.drums.gain.value = 0.9; this.drums.connect(this.out);
    this.side = C.createGain(); this.side.connect(this.out); // ducks under the kick
    this.sendD = C.createGain(); const d = C.createDelay(1.5), fb = C.createGain(), df = C.createBiquadFilter(); fb.gain.value = 0.36; df.type = "bandpass"; df.frequency.value = 1700; df.Q.value = 0.4; this.delay = d; this.sendD.connect(d).connect(df).connect(fb).connect(d); df.connect(this.side);
    this.sendR = C.createGain(); const rv = C.createConvolver(); rv.buffer = make(C, 2.6, (t, s) => { s.l = (s.l || 0) + (rnd() - (s.l || 0)) * Math.max(0.12, 0.75 - t * 0.3); return s.l * Math.exp(-t * 2.3) * Math.min(1, t * 80); }, 2); const rg = C.createGain(); rg.gain.value = 0.5; this.sendR.connect(rv).connect(rg).connect(this.side);
    const s = Math.sin; this.D = {
      kick: make(C, 0.4, (t) => Math.tanh((s(SR * (47 * t + 5.4 * (1 - Math.exp(-t * 34)) + 1.6 * (1 - Math.exp(-t * 190)))) * Math.exp(-t * 7.5) * 1.5 + rnd() * Math.exp(-t * 400) * 0.4)) * 0.95),
      snare: make(C, 0.32, (t, q) => { const n = rnd(); q.h = n - (q.l || 0); q.l = (q.l || 0) + (n - (q.l || 0)) * 0.3; return (s(SR * (188 * t + 1.4 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 24) * 0.7 + q.h * Math.exp(-t * 17) * 0.62) * 0.85; }),
      big: make(C, 0.55, (t, q) => { const n = rnd(); q.l = (q.l || 0) + (n - (q.l || 0)) * 0.42; const g = t < 0.27 ? 1 - t * 1.4 : Math.exp(-(t - 0.27) * 38) * 0.62; return (s(SR * (176 * t + 1.6 * (1 - Math.exp(-t * 50)))) * Math.exp(-t * 15) * 0.7 + (n - q.l * 0.6) * g * 0.42) * 0.95; }),
      clap: make(C, 0.3, (t, q) => { const n = rnd(); q.l = (q.l || 0) + (n - (q.l || 0)) * 0.25; let e = Math.exp(-Math.max(0, t - 0.03) * 19) * (t > 0.03 ? 1 : 0); for (const o of [0, 0.011, 0.021]) if (t >= o) e = Math.max(e, Math.exp(-(t - o) * 190)); return (n - q.l) * e * 0.62; }),
      hat: make(C, 0.07, (t, q) => { const n = rnd(), h = n - (q.p || 0); q.p = n; return h * Math.exp(-t * 85) * 0.32; }), open: make(C, 0.3, (t, q) => { const n = rnd(), h = n - (q.p || 0); q.p = n; return h * Math.exp(-t * 13) * 0.27; }),
      crash: make(C, 2.4, (t, q) => { const n = rnd(), h = n - (q.p || 0); q.p = n; return h * Math.exp(-t * 2.1) * 0.3; }), rim: make(C, 0.06, (t) => (s(SR * 1720 * t) + s(SR * 820 * t)) * Math.exp(-t * 110) * 0.35),
      tom: make(C, 0.4, (t) => s(SR * (105 * t + 3 * (1 - Math.exp(-t * 20)))) * Math.exp(-t * 10) * 0.8), ghost: make(C, 0.12, (t) => (rnd() * 0.24 + s(SR * 210 * t) * 0.2) * Math.exp(-t * 42)),
      rise: make(C, 4, (t, q) => { const k = t / 4; q.l = (q.l || 0) + (rnd() - (q.l || 0)) * (0.02 + 0.8 * k * k); return q.l * k * k * 0.55; }), boom: make(C, 2.2, (t) => Math.tanh(s(SR * (34 * t + 7 * (1 - Math.exp(-t * 9)))) * 1.6) * Math.exp(-t * 2.2) * 0.8),
      // Darbuka: doum, tek, ka.
      D: make(C, 0.4, (t) => (s(SR * (92 * t + 1.7 * (1 - Math.exp(-t * 45)))) * Math.exp(-t * 11) * 0.95 + rnd() * Math.exp(-t * 240) * 0.2)), T: make(C, 0.16, (t, q) => { const n = rnd(); q.l = (q.l || 0) + (n - (q.l || 0)) * 0.3; return ((n - q.l) * Math.exp(-t * 55) * 0.5 + s(SR * 930 * t) * Math.exp(-t * 48) * 0.42); }), K: make(C, 0.1, (t, q) => { const n = rnd(); q.l = (q.l || 0) + (n - (q.l || 0)) * 0.3; return ((n - q.l) * 0.36 + s(SR * 760 * t) * 0.22) * Math.exp(-t * 75); }),
      // Mridangam: the bass head bends, the treble head rings in tune.
      mD: make(C, 0.5, (t) => s(SR * (73.4 * t + 1.1 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 7.5) * 0.9 + (s(SR * 293.7 * t) * 0.32 + s(SR * 587.3 * t) * 0.2) * Math.exp(-t * 12)), mT: make(C, 0.35, (t) => (s(SR * 293.7 * t) * 0.5 + s(SR * 587.3 * t) * 0.34 + s(SR * 881 * t) * 0.18) * Math.exp(-t * 13) + rnd() * Math.exp(-t * 260) * 0.3), mt: make(C, 0.09, (t) => (rnd() * 0.4 + s(SR * 640 * t) * 0.35) * Math.exp(-t * 80)), mk: make(C, 0.08, (t) => (rnd() * 0.3 + s(SR * 470 * t) * 0.34) * Math.exp(-t * 90)),
    };
    this.S = { oud: string(C, 146.83, 1.5, { bright: 0.42, decay: 0.9925, pick: 0.12 }), veena: string(C, 146.83, 2.2, { bright: 0.55, buzz: 0.25, decay: 0.9965, pick: 0.1 }), tanpura: string(C, 146.83, 5, { bright: 0.85, buzz: 0.5, decay: 0.9994, pick: 0.5 }), guitar: string(C, 220, 2.6, { bright: 0.75, decay: 0.9985, pick: 0.15 }), slap: string(C, 73.42, 1.2, { bright: 0.62, decay: 0.994, pick: 0.2 }) };
    const w = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; w[i] = Math.tanh(x * 5) * 0.8; } this.curve = w;
    this.level = 0.3; this.live = 0;
  }

  play(id, fade = 0.6) {
    const s = SONGS[id]; if (!s || this.id === id) return; this.halt(0.25); this.id = id; this.s = s; const C = this.C, t = C.currentTime;
    this.step = 0; this.bar = 0; this.at = t + 0.3; this.delay.delayTime.setValueAtTime((60 / s.bpm) * 0.75, t); this.form = null; this.next(id === "garage" ? "calm" : "intro");
    this.out.gain.cancelScheduledValues(t); this.out.gain.setTargetAtTime(id === "garage" ? 0.5 : 0.62, t + 0.25, fade);
    this.arp = s.arp.split(" "); this.lead = s.lead.map((l) => l.split(" "));
    this.timer = setInterval(() => this.run(), 40);
  }
  halt(f = 0.4) { if (!this.timer) return; clearInterval(this.timer); this.timer = null; this.id = null; const t = this.C.currentTime; this.out.gain.cancelScheduledValues(t); this.out.gain.setTargetAtTime(0, t, f / 3); }

  // 0 cruising … 1 everything at stake.
  intensity(v) { this.level = v; }
  // Jump to the big moment at the next bar (last lap, taking the lead).
  surge() { if (this.sec && this.sec !== "drop" && this.sec !== "build") this.want = "build"; }

  next(sec) {
    this.sec = sec; this.left = { intro: 4, verse: 8, build: 2, drop: 16, rest: 4, calm: 8, calm2: 8 }[sec]; this.secBar = 0;
  }
  after() {
    if (this.want) { const w = this.want; this.want = null; return w; }
    if (this.id === "garage") return this.sec === "calm" ? "calm2" : "calm";
    if (this.sec === "intro") return "verse"; if (this.sec === "verse") return this.level > 0.25 ? "build" : "rest"; if (this.sec === "build") return "drop"; if (this.sec === "drop") return this.level > 0.75 ? "drop" : "rest"; return "verse";
  }

  run() {
    const C = this.C; if (C.state !== "running") { this.at = Math.max(this.at, C.currentTime + 0.1); return; }
    if (this.at < C.currentTime - 0.3) this.at = C.currentTime + 0.05;
    while (this.at < C.currentTime + 0.16) { this.tick(this.step, this.at); this.at += 15 / this.s.bpm; if (++this.step === 16) { this.step = 0; this.bar++; this.secBar++; if (--this.left <= 0 || (this.want && this.left > 1)) this.next(this.after()); } }
  }

  hit(name, t, v = 1, rate = 1, pan = 0) { const C = this.C, s = C.createBufferSource(), g = C.createGain(); s.buffer = this.D[name]; s.playbackRate.value = rate; g.gain.value = v; let o = s.connect(g); if (pan) { const p = C.createStereoPanner(); p.pan.value = pan; o = o.connect(p); } o.connect(this.drums); if (name === "snare" || name === "clap" || name === "big" || name === "mT") { const q = C.createGain(); q.gain.value = 0.16; g.connect(q).connect(this.sendR); } s.start(t); }

  note(d) { const s = this.s, n = s.scale.length, o = Math.floor(d / n); return s.root + s.scale[((d % n) + n) % n] + 12 * o; }

  tick(i, t0) {
    const s = this.s, L = this.sec, st = 15 / s.bpm, t = t0 + (i % 2 ? s.swing * st : 0), bar = this.bar, ch = s.chords[bar % s.chords.length], big = L === "drop", calm = L.startsWith("calm"), H = this.level;
    const on = (p, k = i) => p && p[k] !== "." && p[k] !== undefined && p[k];
    const kick = big || (L === "verse" && this.secBar >= 0) || L === "calm2" || (L === "calm" && this.secBar > 3), hats = L !== "rest" && !(L === "intro" && this.secBar < 2);
    if (i === 0) { // colour opens up with the stakes
      const f = L === "intro" ? 900 + this.secBar * 900 : L === "rest" ? 3200 : L === "build" ? 2400 + this.secBar * 3200 : big ? 18000 : calm ? 7000 : 7000 + H * 9000; this.lp.frequency.setTargetAtTime(f, t, L === "build" ? 0.8 : 0.12);
      if (big && this.secBar === 0) { this.hit("crash", t, 0.6); this.hit("boom", t, 0.7); } if (big && this.secBar % 8 === 0 && this.secBar) this.hit("crash", t, 0.42);
      if (L === "build" && this.secBar === 0) this.hit("rise", t, 0.55, 4 / (32 * st));
    }
    if (kick && on(s.kick)) { this.hit("kick", t, big ? 1 : 0.86); const g = this.side.gain; g.setValueAtTime(big ? 0.34 : 0.5, t); g.linearRampToValueAtTime(1, t + st * 2.6); }
    if (L === "build") { if (this.secBar === 0 ? i % 4 === 0 : i % 2 === 0 || i > 7) this.hit("snare", t, 0.25 + 0.45 * ((this.secBar * 16 + i) / 32), 1 + (this.secBar * 16 + i) / 90); }
    if ((kick || L === "verse") && on(s.snare)) this.hit(s.snare[i] === "X" ? "big" : "snare", t, 0.72);
    if (hats && on(s.hat)) this.hit(s.bpm < 115 || s.bpm > 165 ? "hat" : "open", t, big ? 0.6 : 0.42, 1, 0.12); if ((big || H > 0.5 || calm) && hats && on(s.hat2)) this.hit("hat", t, (i % 4 === 0 ? 0.55 : 0.34) * (big ? 1 : 0.7), 1.1, -0.18);
    // Hand drums carry on through the quiet parts.
    const [pn, pp] = s.perc, pr = s.perc2 && bar % 4 === 3 ? s.perc2 : pp, p = on(pr); if (p && L !== "intro") { if (pn === "doum") this.hit(p, t, (big ? 0.85 : 0.68) * (i % 4 ? 0.8 : 1), 1, 0.1); else if (pn === "mridangam") this.hit("m" + p, t, (big ? 0.95 : 0.8) * (i % 4 ? 0.78 : 1), 1, p === "D" ? 0 : 0.2); else if (big || L === "verse" || calm) this.hit(pn, t, 0.5, pn === "tom" ? 1.3 - (i - 13) * 0.18 : 1, 0.2); }
    // Fills.
    if ((big || L === "verse") && this.left === 1 && i >= 12 && s.bpm < 170) this.hit("tom", t, 0.5, 1.5 - (i - 12) * 0.16, (i - 13.5) * 0.25);

    const bp = s.bass[bar % s.bass.length], b = on(bp); if (b && b !== "-" && L !== "intro" && L !== "rest" && !(L === "build" && this.secBar)) { let len = 1; while (i + len < 16 && bp[i + len] === "-") len++; const m = this.note(ch[0]) - 12 + (this.note(+b) - s.root), lo = m > 52 ? m - 12 : m; this.bass(lo, t, st * len * 0.94, s.bassV, big ? 1 : 0.85); }
    if (i === 0) this.pad(ch.map((c) => this.note(c) + 12), t, st * 16, s.pad * (L === "rest" || L === "intro" ? 1.15 : big ? 0.8 : 0.72));
    if (s.drone && i % 16 === 0) { const k = [7, 12, 12, 0][bar % 4]; this.pluck("tanpura", s.root + k - 12 * (k === 0 ? 0 : 0), t, 0.17, 0); this.pluck("tanpura", s.root + 12, t + st * 8, 0.12, 0.3); }
    if (on(s.stab) && L !== "intro" && (big || L === "verse" || calm)) this.stab(ch.map((c) => this.note(c) + 12), t, st * 1.6, s.stabV, big ? 1 : 0.7);
    const ap = this.arp[i]; if (ap !== "." && ap !== undefined && (L !== "calm" || this.secBar > 3)) { const base = this.note(ch[0]) - s.root; let m = this.note(+ap) + (s.arpV === "acid" || s.arpV === "oud" || s.arpV === "veena" ? 0 : base); while (m > s.root + 31) m -= 12; this.arpy(m + 12, t, st * 0.9, s.arpV, big ? 0.9 : L === "intro" || L === "rest" ? 0.95 : 0.7); }
    if (big || L === "rest" || L === "calm2" || (L === "verse" && H > 0.65 && this.secBar > 3)) { const l = this.lead[bar % this.lead.length], n = l[i]; if (n !== "." && n !== "-" && n !== undefined) { let len = 1; while (i + len < 16 && l[i + len] === "-") len++; if (!(L === "rest" && s.leadV === "euro")) this.leadN(this.note(+n) + 12, t, st * len, s.leadV, big ? 1 : 0.6); } }
  }

  osc(type, f, t, end, to, det = 0) { const o = this.C.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.detune.value = det; o.connect(to); o.start(t); o.stop(end); return o; }
  amp(t, a, hold, r, v, to) { const g = this.C.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.setValueAtTime(v, t + Math.max(a, hold)); g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(a, hold) + r); g.connect(to); return g; }
  filt(type, f, q, to) { const x = this.C.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = q; x.connect(to); return x; }
  send(g, d, r) { const C = this.C; if (d) { const q = C.createGain(); q.gain.value = d; g.connect(q).connect(this.sendD); } if (r) { const q = C.createGain(); q.gain.value = r; g.connect(q).connect(this.sendR); } }

  bass(m, t, len, v, vol) {
    const f = mtof(m); if (v === "slap") { this.pluck("slap", m, t, 0.5 * vol, 0, len); const g = this.amp(t, 0.004, len * 0.7, 0.05, 0.24 * vol, this.side); this.osc("sine", f, t, t + len + 0.1, g); return; }
    if (v === "reese") { const g = this.amp(t, 0.012, len, 0.09, 0.2 * vol, this.side), x = this.filt("lowpass", 420, 2, g); x.frequency.setValueAtTime(300, t); x.frequency.linearRampToValueAtTime(820, t + len * 0.6); for (const d of [-17, 0, 19]) this.osc("sawtooth", f, t, t + len + 0.12, x, d); const s = this.amp(t, 0.01, len, 0.08, 0.3 * vol, this.side); this.osc("sine", f / (f > 70 ? 2 : 1), t, t + len + 0.1, s); return; }
    const g = this.amp(t, 0.003, len * 0.75, 0.05, 0.3 * vol, this.side), x = this.filt("lowpass", 300, v === "italo" || v === "euro" ? 5 : 3, g), top = { roll: 900, italo: 2100, euro: 2600, drive: 1500 }[v] || 1200; x.frequency.setValueAtTime(top * (0.7 + this.level * 0.6), t); x.frequency.exponentialRampToValueAtTime(170, t + Math.max(0.07, len * 0.95)); this.osc("sawtooth", f, t, t + len + 0.1, x); this.osc(v === "roll" ? "sine" : "square", v === "roll" ? f : f / 2, t, t + len + 0.1, v === "roll" ? g : x);
  }
  pad(ms, t, len, vol) { const g = this.amp(t, 0.22, len * 0.92, 0.5, 0.036 * vol, this.side), x = this.filt("lowpass", 900 + this.level * 1500, 0.6, g); x.frequency.linearRampToValueAtTime(1700 + this.level * 1700, t + len * 0.6); this.send(g, 0, 0.5); ms.slice(0, 4).forEach((m, i) => { const f = mtof(m); this.osc("sawtooth", f, t, t + len + 0.6, x, -9 + i); this.osc("sawtooth", f, t, t + len + 0.6, x, 10 - i); }); }
  stab(ms, t, len, v, vol) {
    if (v === "piano") { for (const m of ms.slice(0, 5)) { const f = mtof(m), g = this.amp(t, 0.003, 0.02, 0.5, 0.075 * vol, this.side); this.send(g, 0.1, 0.2); this.osc("triangle", f, t, t + 0.6, g); const h = this.amp(t, 0.002, 0.01, 0.13, 0.05 * vol, this.side); this.osc("sine", f * 2.001, t, t + 0.3, h); this.osc("sine", f * 4.01, t, t + 0.3, h); } return; }
    const g = this.amp(t, v === "brass" ? 0.018 : 0.004, len * 0.6, 0.12, (v === "brass" ? 0.06 : 0.05) * vol, this.side), x = this.filt("lowpass", 500, v === "dark" ? 6 : 1.5, g), top = v === "dark" ? 1500 : v === "brass" ? 4600 : 3400; x.frequency.setValueAtTime(v === "brass" ? 900 : top, t); if (v === "brass") x.frequency.linearRampToValueAtTime(top, t + 0.05); x.frequency.exponentialRampToValueAtTime(500, t + len + 0.1); this.send(g, 0.16, 0.25);
    for (const m of ms.slice(0, 4)) { const f = mtof(m); this.osc("sawtooth", f, t, t + len + 0.25, x, -8); this.osc("sawtooth", f, t, t + len + 0.25, x, 9); }
  }
  arpy(m, t, len, v, vol) {
    const f = mtof(m); if (v === "oud" || v === "veena") { this.pluck(v, m, t, 0.17 * vol, -0.3); return; }
    if (v === "bell") { const g = this.amp(t, 0.002, 0.02, 0.5, 0.06 * vol, this.side); this.send(g, 0.4, 0.4); this.osc("sine", f, t, t + 0.6, g); const h = this.amp(t, 0.002, 0.01, 0.16, 0.03 * vol, this.side); this.osc("sine", f * 3.01, t, t + 0.3, h); return; }
    const acid = v === "acid", g = this.amp(t, 0.003, len * 0.5, 0.07, (acid ? 0.085 : 0.042) * vol, this.side), x = this.filt("lowpass", 600, acid ? 15 : 3, g), sw = 0.5 + 0.5 * Math.sin((this.bar * 16 + this.step) * 0.049); x.frequency.setValueAtTime((acid ? 700 + sw * 2600 : 2600) * (0.6 + this.level * 0.7), t); x.frequency.exponentialRampToValueAtTime(acid ? 260 : 700, t + len); this.send(g, acid ? 0.18 : 0.3, 0.1); this.osc(acid ? "sawtooth" : "square", acid ? f / 2 : f, t, t + len + 0.12, x);
  }
  leadN(m, t, len, v, vol) {
    const f = mtof(m), C = this.C;
    if (v === "oud") { this.pluck("oud", m, t, 0.36 * vol, 0.15); if (len > 0.3) this.pluck("oud", m, t + len * 0.5, 0.16 * vol, 0.15); return; }
    if (v === "guitar") { const g = this.amp(t, 0.012, len, 0.16, 0.12 * vol, this.side), x = this.filt("lowpass", 3400, 0.8, g), w = C.createWaveShaper(); w.curve = this.curve; w.connect(x); this.send(g, 0.3, 0.35); const pre = C.createGain(); pre.gain.value = 0.7; pre.connect(w); for (const q of [this.osc("sawtooth", f / 2, t, t + len + 0.2, pre, -4), this.osc("sawtooth", f / 2, t, t + len + 0.2, pre, 5)]) { q.frequency.setValueAtTime((f / 2) * 0.945, t); q.frequency.exponentialRampToValueAtTime(f / 2, t + 0.07); this.vib(q, t, len, 9, 5.4); } return; }
    if (v === "flute") { const g = this.amp(t, 0.045, len * 0.95, 0.1, 0.17 * vol, this.side); this.send(g, 0.25, 0.5); const from = this.prevF && this.prevF !== f ? this.prevF : f * 0.95; for (const [k, a] of [[1, 1], [2, 0.22], [3, 0.09]]) { const h = C.createGain(); h.gain.value = a; h.connect(g); const o = this.osc("sine", f * k, t, t + len + 0.15, h); o.frequency.setValueAtTime(from * k, t); o.frequency.exponentialRampToValueAtTime(f * k, t + 0.055); this.vib(o, t, len, 14, 5.1); } this.prevF = f; const n = C.createBufferSource(), nf = this.filt("bandpass", f * 2, 3, g), ng = C.createGain(); n.buffer = this.snd.N.white; n.loop = true; ng.gain.value = 0.09; n.connect(ng).connect(nf); n.start(t, Math.random()); n.stop(t + len + 0.1); return; }
    if (v === "glass") { const g = this.amp(t, 0.06, len * 0.9, 0.7, 0.085 * vol, this.side); this.send(g, 0.35, 0.8); this.osc("sine", f, t, t + len + 0.8, g); this.osc("triangle", f, t, t + len + 0.8, g, 7); const h = this.amp(t, 0.004, 0.05, 0.6, 0.03 * vol, this.side); this.osc("sine", f * 2, t, t + 0.8, h); return; }
    if (v === "vox") { const g = this.amp(t, 0.02, len * 0.85, 0.12, 0.2 * vol, this.side); this.send(g, 0.28, 0.35); const a = this.filt("bandpass", 760, 5, g), b = this.filt("bandpass", 1500, 7, g); a.frequency.linearRampToValueAtTime(520, t + len); b.frequency.linearRampToValueAtTime(1150, t + len); for (const d of [-8, 8]) { const o = this.osc("sawtooth", f, t, t + len + 0.2, a, d); o.connect(b); this.vib(o, t, len, 10, 5.5); } return; }
    if (v === "strings") { const g = this.amp(t, 0.07, len, 0.3, 0.05 * vol, this.side), x = this.filt("lowpass", 4200, 0.5, g); this.send(g, 0.15, 0.6); for (const [k, d] of [[1, -7], [1, 7], [2, 4], [0.5, 0]]) this.vib(this.osc("sawtooth", f * k, t, t + len + 0.4, x, d), t, len, 8, 5.6); return; }
    const euro = v === "euro", g = this.amp(t, 0.005, len * 0.86, 0.09, (euro ? 0.055 : 0.05) * vol, this.side), x = this.filt("lowpass", euro ? 7200 : 3600, 1, g); this.send(g, 0.3, 0.22); for (const [k, d] of euro ? [[1, -14], [1, 0], [1, 14], [2, 6]] : [[1, -12], [1, 11], [0.5, 0]]) this.osc("sawtooth", f * k, t, t + len + 0.15, x, d);
  }
  vib(o, t, len, cents, hz) { if (len < 0.25) return; const C = this.C, l = C.createOscillator(), g = C.createGain(); l.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(cents, t + Math.min(0.4, len)); l.connect(g).connect(o.detune); l.start(t); l.stop(t + len + 0.3); }
  pluck(k, m, t, v, pan = 0, len = 0) { const C = this.C, s = C.createBufferSource(), g = C.createGain(), p = C.createStereoPanner(), base = { oud: 50, veena: 50, tanpura: 50, guitar: 57, slap: 38 }[k]; s.buffer = this.S[k]; s.playbackRate.value = 2 ** ((m - base) / 12); g.gain.value = v; if (len) { g.gain.setValueAtTime(v, t + len); g.gain.exponentialRampToValueAtTime(0.001, t + len + 0.06); } p.pan.value = pan; s.connect(g).connect(p).connect(this.side); this.send(g, k === "slap" ? 0 : 0.18, k === "slap" ? 0 : 0.3); s.start(t); }
}
