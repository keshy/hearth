// Every sound is made here from noise and tones; there are no recordings.

export class Sound {
  constructor() { this.volume = 0.8; this.voice = false; this.mood = 0.25; }

  /** Browsers only allow sound after a tap or key press, so this is called from one. */
  start() {
    if (this.ctx) return this.ctx.resume();
    const c = (this.ctx = new (window.AudioContext ?? window.webkitAudioContext)()); this.out = c.createGain(); this.out.gain.value = this.volume;
    const press = c.createDynamicsCompressor(); this.out.connect(press).connect(c.destination);
    const n = c.sampleRate * 3; this.noise = c.createBuffer(1, n, c.sampleRate); const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // A hall's echo.
    this.hall = c.createConvolver(); const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate); for (const ch of [0, 1]) { const x = ir.getChannelData(ch); for (let i = 0; i < x.length; i++) x[i] = (Math.random() * 2 - 1) * Math.exp(-i / (c.sampleRate * 0.32)); } this.hall.buffer = ir; const wet = c.createGain(); wet.gain.value = 0.16; this.hall.connect(wet).connect(this.out);
    // The crowd: a low murmur that is always there, and a roar on top.
    const layer = (freq, q, level) => { const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true; s.playbackRate.value = 0.7 + Math.random() * 0.3; const f = c.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = q; const g = c.createGain(); g.gain.value = level; s.connect(f).connect(g).connect(this.out); s.start(0, Math.random() * 2); return { f, g }; };
    this.murmur = layer(420, 0.7, 0); this.roar = layer(950, 0.55, 0); this.high = layer(2100, 0.9, 0);
  }

  set level(v) { this.volume = v; if (this.out) this.out.gain.value = v; }
  hush(on) { this.quiet = on; }

  /** Lets the crowd settle toward the state of the game; call every frame. */
  tick(dt) {
    if (!this.ctx) return; this.joy = Math.max(0, (this.joy ?? 0) - dt * 0.32); const t = this.ctx.currentTime, k = this.quiet ? 0.12 : 1;
    this.murmur.g.gain.setTargetAtTime((0.045 + this.mood * 0.06) * k, t, 0.4); this.roar.g.gain.setTargetAtTime(this.joy * 0.30 * k, t, this.joy > 0.6 ? 0.05 : 0.3); this.high.g.gain.setTargetAtTime(this.joy ** 2 * 0.10 * k, t, 0.12);
  }

  burst({ type = "bandpass", freq = 1000, q = 1, level = 0.5, long = 0.1, to, at = 0, pan = 0 }) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at, s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + long); f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(level, t); g.gain.exponentialRampToValueAtTime(0.0005, t + long); this.send(s.connect(f).connect(g), pan); s.start(t, Math.random() * 2, long + 0.05);
  }
  tone({ freq, to, level = 0.4, long = 0.2, wave = "sine", at = 0, pan = 0, hold = 0 }) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(); o.type = wave; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + long);
    const g = c.createGain(); g.gain.setValueAtTime(0.0005, t); g.gain.exponentialRampToValueAtTime(level, t + 0.006); if (hold) g.gain.setValueAtTime(level, t + hold); g.gain.exponentialRampToValueAtTime(0.0005, t + hold + long); this.send(o.connect(g), pan); o.start(t); o.stop(t + hold + long + 0.05);
  }
  send(node, pan) { const p = this.ctx.createStereoPanner?.(); if (p) { p.pan.value = Math.max(-0.8, Math.min(0.8, pan)); node = node.connect(p); } node.connect(this.out); node.connect(this.hall); }

  on(e, game) {
    const x = (e.at?.x ?? e.player?.p?.x ?? 0) / 16;
    switch (e.type) {
      case "dribble": this.tone({ freq: 118, to: 62, level: 0.42, long: 0.11, pan: x }); this.burst({ freq: 900, q: 0.8, level: 0.10, long: 0.035, pan: x }); break;
      case "floor": this.tone({ freq: 112, to: 58, level: Math.min(0.5, e.speed * 0.07), long: 0.12, pan: x }); break;
      case "rim": for (const [f, l] of [[392, 0.16], [871, 0.10], [1390, 0.05]]) this.tone({ freq: f, level: Math.min(1, e.speed * 0.2) * l * 1.6, long: 0.4, wave: "triangle", pan: x }); this.burst({ freq: 260, q: 1.5, level: 0.25, long: 0.07, pan: x }); break;
      case "board": this.tone({ freq: 165, to: 105, level: Math.min(0.5, e.speed * 0.09), long: 0.13, pan: x }); this.burst({ freq: 480, q: 1, level: 0.16, long: 0.06, pan: x }); break;
      case "score": if (e.kind === "dunk") { this.tone({ freq: 95, to: 45, level: 0.7, long: 0.3, pan: x }); for (const f of [310, 640, 1180]) this.tone({ freq: f, level: 0.14, long: 0.7, wave: "triangle", pan: x }); } this.burst({ freq: 3400, to: 1300, q: 0.7, level: e.clean ? 0.42 : 0.26, long: 0.24, pan: x }); this.cheer(e.team === 0 ? (e.points === 3 || e.kind === "dunk" ? 1 : e.kind === "free" ? 0.25 : 0.6) : 0.08); break;
      case "pass": case "catch": this.burst({ freq: 620, q: 1.2, level: 0.14, long: 0.05, pan: x }); break;
      case "block": this.tone({ freq: 150, to: 80, level: 0.5, long: 0.09, pan: x }); this.burst({ freq: 1300, q: 0.8, level: 0.3, long: 0.06, pan: x }); this.cheer(e.player.team === 0 ? 0.85 : 0.1); break;
      case "steal": this.cheer(e.player.team === 0 ? 0.7 : 0.05); break;
      case "bump": this.burst({ freq: 210, q: 1, level: 0.2, long: 0.08, pan: x }); break;
      case "gather": if (Math.random() < 0.7) this.squeak(x); break;
      case "ankles": this.squeak(x); this.squeak(x, 0.09); this.cheer(0.5); break;
      case "miss": if (e.shot.by.team === 0) this.groan(); break;
      case "foul": case "violation": this.whistle(); break;
      case "horn": this.tone({ freq: 233, level: 0.3, wave: "sawtooth", hold: 0.9, long: 0.15 }); this.tone({ freq: 311, level: 0.25, wave: "sawtooth", hold: 0.9, long: 0.15 }); break;
    }
    if (Math.random() < 0.004 && game.phase === "live") this.squeak((Math.random() - 0.5) * 1.2);
  }
  squeak(pan, at = 0) { const f = 1900 + Math.random() * 900; this.tone({ freq: f, to: f * 1.25, level: 0.045, long: 0.07 + Math.random() * 0.05, wave: "sawtooth", pan, at }); }
  whistle() { for (const [f, l] of [[2850, 0.12], [2990, 0.12]]) this.tone({ freq: f, level: l, hold: 0.32, long: 0.06, wave: "square" }); }
  cheer(v) { this.joy = Math.max(this.joy ?? 0, v); }
  groan() { this.burst({ freq: 380, to: 210, q: 1.1, level: 0.16, long: 0.8 }); }
  /** Two notes on the organ, for getting the crowd going. */
  organ() { const n = [392, 440, 494, 587, 494, 587]; n.forEach((f, i) => { for (const m of [1, 2]) this.tone({ freq: f * m, level: 0.07 / m, wave: "triangle", at: i * 0.17, hold: 0.09, long: 0.09 }); }); }
  click() { this.tone({ freq: 640, to: 820, level: 0.08, long: 0.05, wave: "triangle" }); }

  say(text, keen) {
    if (!this.voice || !window.speechSynthesis) return; if (speechSynthesis.speaking) { if (!keen) return; speechSynthesis.cancel(); }
    const u = new SpeechSynthesisUtterance(text); u.rate = keen ? 1.18 : 1.06; u.pitch = keen ? 1.12 : 1; u.volume = Math.min(1, this.volume); u.lang = "en-US"; speechSynthesis.speak(u);
  }
}
