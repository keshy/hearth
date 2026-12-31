// Everything you hear that isn't music: engines, tyres, wind, knocks, the
// place itself. All made here; there are no recordings.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function noise(ctx, sec, kind) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let l = 0, m = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (kind === "brown") { l = (l + 0.02 * w) / 1.02; d[i] = l * 3.5; } else if (kind === "gravel") { m *= 0.985; if (Math.random() < 0.012) m = Math.random(); d[i] = w * m; } else d[i] = w; }
  const f = Math.floor(ctx.sampleRate * 0.05); for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[n - f + i] * (1 - k); } // loops without a click
  return b;
}
function render(ctx, sec, fn) { const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0), sr = ctx.sampleRate; const st = {}; for (let i = 0; i < n; i++) d[i] = fn(i / sr, st, sr); return b; }
const rnd = () => Math.random() * 2 - 1;

export class Sound {
  constructor() {
    const C = (this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: "interactive" }));
    this.master = C.createGain(); this.comp = C.createDynamicsCompressor(); this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.004; this.comp.release.value = 0.18;
    this.master.connect(this.comp); this.comp.connect(C.destination);
    this.sfx = C.createGain(); this.sfx.connect(this.master); this.mus = C.createGain(); this.mus.connect(this.master); this.duck = C.createGain(); this.duck.connect(this.mus);
    this.cars = C.createGain(); this.cars.connect(this.sfx);
    // A tunnel's echo, faded in underground.
    this.echo = C.createConvolver(); const n = C.sampleRate * 2.1, ir = C.createBuffer(2, n, C.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) { const t = i / C.sampleRate; d[i] = rnd() * Math.exp(-t * 3.1) * (t < 0.012 ? 0 : 1) * (0.7 + 0.3 * Math.sin(t * 55)); } } this.echo.buffer = ir;
    this.wet = C.createGain(); this.wet.gain.value = 0; this.cars.connect(this.echo); this.echo.connect(this.wet); this.wet.connect(this.sfx);
    this.N = { white: noise(C, 2.3), brown: noise(C, 3.1, "brown"), gravel: noise(C, 2.7, "gravel") };
    this.B = {
      thump: render(C, 0.5, (t) => Math.sin(6.283 * (52 * t + 9 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 11) * 0.9 + rnd() * Math.exp(-t * 60) * 0.7),
      clang: render(C, 0.9, (t) => ([311, 497, 742, 1130, 1710, 2391].reduce((a, f, i) => a + Math.sin(6.283 * f * t * (1 + i * 0.002)) * Math.exp(-t * (6 + i * 3.4)), 0) * 0.17 + rnd() * Math.exp(-t * 34) * 0.55)),
      crunch: render(C, 0.6, (t, s) => { s.m = (s.m || 0) * 0.994; if (Math.random() < 0.02 * Math.exp(-t * 6)) s.m = 1; return rnd() * (s.m * 0.8 * Math.exp(-t * 5) + Math.exp(-t * 45) * 0.8); }),
      glass: render(C, 0.7, (t, s) => { s.a = (s.a || 0) * 0.9975; if (Math.random() < 0.004 * Math.exp(-t * 5)) { s.a = 0.7; s.f = 2600 + Math.random() * 4200; } return Math.sin(6.283 * (s.f || 0) * t) * s.a * 0.4; }),
      shift: render(C, 0.12, (t) => (rnd() * Math.exp(-t * 120) * 0.5 + Math.sin(6.283 * 170 * t) * Math.exp(-t * 60) * 0.7)),
      beep: render(C, 0.32, (t) => (Math.sin(6.283 * 587 * t) + 0.35 * Math.sin(6.283 * 1174 * t)) * Math.min(1, t * 200) * Math.exp(-t * 9) * 0.6),
      go: render(C, 1.0, (t) => (Math.sin(6.283 * 1174 * t) + 0.4 * Math.sin(6.283 * 1761 * t) + 0.3 * Math.sin(6.283 * 587 * t)) * Math.min(1, t * 200) * Math.exp(-t * 3.6) * 0.6),
      tick: render(C, 0.05, (t) => Math.sin(6.283 * 1850 * t) * Math.exp(-t * 130) * 0.35),
      pick: render(C, 0.28, (t) => (Math.sin(6.283 * 392 * t) * Math.exp(-t * 16) + Math.sin(6.283 * 784 * t) * Math.exp(-t * 22) * 0.6) * 0.4),
      lap: render(C, 0.9, (t) => [[0, 659], [0.09, 880], [0.18, 1318]].reduce((a, [d, f]) => a + (t > d ? Math.sin(6.283 * f * (t - d)) * Math.exp(-(t - d) * 6) : 0), 0) * 0.3),
      whoosh: render(C, 0.7, (t, s) => { const k = Math.sin(Math.PI * t / 0.7) ** 2; s.l = (s.l || 0) + (rnd() - (s.l || 0)) * (0.05 + 0.3 * k); return s.l * k * 0.9; }),
    };
    this.engines = new Map(); this.loops = {}; this.last = {};
    this.ready = C.audioWorklet.addModule(new URL("./engine.worklet.js", import.meta.url)).then(() => { this.ok = true; });
  }

  resume() { if (this.ctx.state !== "running") this.ctx.resume().catch(() => {}); }
  volume(sfx, mus) { this.sfx.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.05); this.mus.gain.setTargetAtTime(mus, this.ctx.currentTime, 0.05); }

  play(name, vol = 1, rate = 1, pan = 0) {
    const C = this.ctx, s = C.createBufferSource(), g = C.createGain(), p = C.createStereoPanner(); s.buffer = this.B[name]; s.playbackRate.value = rate; g.gain.value = vol; p.pan.value = clamp(pan, -1, 1); s.connect(g).connect(p).connect(this.sfx); s.start();
  }

  loop(name, buf, type, f, q, out = this.cars) {
    const C = this.ctx, s = C.createBufferSource(), fl = C.createBiquadFilter(), g = C.createGain(); s.buffer = this.N[buf]; s.loop = true; fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl).connect(g).connect(out); s.start(0, Math.random() * 2);
    return (this.loops[name] = { s, fl, g, set: (v, fr, r) => { const t = C.currentTime; g.gain.setTargetAtTime(v, t, 0.05); if (fr) fl.frequency.setTargetAtTime(fr, t, 0.05); if (r) s.playbackRate.setTargetAtTime(r, t, 0.05); } });
  }

  engine(id, spec, mine) {
    let e = this.engines.get(id); if (e || !this.ok) return e;
    const C = this.ctx, n = new AudioWorkletNode(C, "engine", { numberOfInputs: 0, outputChannelCount: [2], processorOptions: { ...spec.snd, red: spec.red } }), g = C.createGain(), f = C.createBiquadFilter(), p = C.createStereoPanner();
    g.gain.value = 0; f.type = "lowpass"; f.frequency.value = 9000; n.connect(f).connect(g).connect(p).connect(this.cars);
    const P = (k) => n.parameters.get(k); e = { n, g, f, p, spec, mine, rpm: P("rpm"), load: P("load"), boost: P("boost"), speed: P("speed") }; this.engines.set(id, e); return e;
  }
  drop(id) { const e = this.engines.get(id); if (!e) return; this.engines.delete(id); e.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05); setTimeout(() => { e.n.port.postMessage("stop"); e.n.disconnect(); e.p.disconnect(); }, 300); }

  // Just an engine to listen to in the garage.
  rev(spec, rpm, load, vol) { for (const k of [...this.engines.keys()]) if (k !== "g:" + spec.id) this.drop(k); const e = this.engine("g:" + spec.id, spec); if (!e) return; const t = this.ctx.currentTime; e.rpm.setTargetAtTime(rpm, t, 0.02); e.load.setTargetAtTime(load, t, 0.03); e.g.gain.setTargetAtTime(vol, t, 0.05); }

  start(place) {
    if (this.on) this.stop(); this.on = true;
    this.loop("road", "brown", "lowpass", 300, 0.3); this.loop("wind", "white", "bandpass", 500, 0.5, this.sfx); this.loop("skidA", "white", "bandpass", 880, 14); this.loop("skidB", "white", "bandpass", 1320, 18); this.loop("skidC", "white", "bandpass", 640, 3); this.loop("gravel", "gravel", "bandpass", 1500, 0.6); this.loop("scrape", "white", "bandpass", 2600, 3);
    this.loop("air", place.sea ? "white" : "brown", "lowpass", place.sea ? 520 : 420, 0.2, this.sfx);
    this.place = place; this.bird = 1;
  }
  stop() {
    this.on = false; for (const l of Object.values(this.loops)) { l.g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08); setTimeout(() => { try { l.s.stop(); } catch { /* already stopped */ } l.g.disconnect(); }, 500); } this.loops = {};
    for (const k of [...this.engines.keys()]) this.drop(k); this.wet.gain.value = 0;
  }

  // A little life around you: birds by day in the woods, crickets at night.
  chirp(k) {
    const C = this.ctx, t = C.currentTime, o = C.createOscillator(), g = C.createGain(), p = C.createStereoPanner(); p.pan.value = rnd() * 0.9; g.gain.value = 0; o.connect(g).connect(p).connect(this.sfx);
    if (k === "night") { o.frequency.value = 4100 + rnd() * 250; for (let i = 0; i < 7; i++) { g.gain.setTargetAtTime(0.010, t + i * 0.055, 0.004); g.gain.setTargetAtTime(0, t + i * 0.055 + 0.022, 0.006); } o.start(t); o.stop(t + 0.5); return; }
    const f = 2300 + Math.random() * 1900, n = 2 + Math.floor(Math.random() * 5); for (let i = 0; i < n; i++) { const a = t + i * (0.1 + Math.random() * 0.03); o.frequency.setValueAtTime(f * (1 + rnd() * 0.14), a); o.frequency.exponentialRampToValueAtTime(f * (1.1 + Math.random() * 0.3), a + 0.06); g.gain.setTargetAtTime(0.016, a, 0.008); g.gain.setTargetAtTime(0, a + 0.045, 0.012); } o.start(t); o.stop(t + n * 0.14 + 0.2);
  }

  horn(spec, vol = 0.22, pan = 0) {
    const C = this.ctx, t = C.currentTime, g = C.createGain(), p = C.createStereoPanner(), f = C.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 2600; p.pan.value = pan; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015); g.gain.setValueAtTime(vol, t + 0.32); g.gain.linearRampToValueAtTime(0, t + 0.38); f.connect(g).connect(p).connect(this.sfx);
    const b = spec.id === "nano" ? 520 : spec.tier === "Hypercar" ? 370 : 415; for (const k of [1, 1.26]) { const o = C.createOscillator(); o.type = "sawtooth"; o.frequency.value = b * k; o.connect(f); o.start(t); o.stop(t + 0.4); }
  }

  hit(strength, kind, pan = 0, vol = 1) {
    const t = this.ctx.currentTime; if (t - (this.last[kind] || 0) < 0.09) return; this.last[kind] = t; const s = clamp(strength, 0, 1), r = 0.9 + Math.random() * 0.25;
    this.play("thump", (0.25 + s * 1.1) * vol, r * (1.15 - s * 0.3), pan);
    if (kind === "rail" || kind === "car") this.play("clang", (0.12 + s * 0.6) * vol, r * (kind === "car" ? 0.72 : 1), pan); if (kind !== "scrape") this.play("crunch", (0.1 + s * 0.8) * vol, r, pan); if (s > 0.55) this.play("glass", s * 0.7 * vol, r, pan);
  }

  // Called every frame with the listener (position, right-hand direction,
  // velocity) and the cars: [{ id, c, spec, mine }], nearest few are heard.
  update(dt, ear, list, view) {
    if (!this.on || !this.ok) return;
    const C = this.ctx, t = C.currentTime, heard = new Set();
    const near = list.map((e) => { const x = e.c.p[0] - ear.p[0], y = e.c.p[1] - ear.p[1], z = e.c.p[2] - ear.p[2], d = Math.hypot(x, y, z); return { e, d, x, z }; }).filter((q) => q.e.mine || q.d < 170).sort((a, b) => (b.e.mine ? 1 : 0) - (a.e.mine ? 1 : 0) || a.d - b.d).slice(0, 5);
    for (const { e, d, x, z } of near) {
      const n = this.engine(e.id, e.spec, e.mine), c = e.c; if (!n) continue; heard.add(e.id);
      let dop = 1; if (!e.mine && d > 1) { const rv = ((c.v[0] - ear.v[0]) * x + (c.v[2] - ear.v[2]) * z) / d; dop = clamp(1 - rv / 343, 0.75, 1.3); }
      const inside = e.mine && (view === "bonnet" || view === "cockpit");
      n.rpm.setTargetAtTime(c.rpm * dop, t, 0.018); n.load.setTargetAtTime(c.shift > 0 ? 0.05 : clamp(c.in.gas, 0, 1), t, 0.02); n.boost.setTargetAtTime(c.boost || 0, t, 0.03); n.speed.setTargetAtTime(c.speed, t, 0.05);
      n.g.gain.setTargetAtTime(e.mine ? (inside ? 0.62 : 0.56) : 1.9 / (1 + (d / 5.5) ** 1.35), t, 0.04); n.f.frequency.setTargetAtTime(e.mine ? (inside ? 5200 : 10500) : clamp(11000 / (1 + d / 28), 700, 11000), t, 0.06); n.p.pan.setTargetAtTime(e.mine ? 0 : clamp((x * ear.r[0] + z * ear.r[2]) / Math.max(5, d), -0.9, 0.9), t, 0.05);
    }
    for (const k of [...this.engines.keys()]) if (!heard.has(k)) this.drop(k);
    const me = list.find((e) => e.mine)?.c, L = this.loops; if (!me) { L.air.set(0.1); return; }
    const sp = me.speed; let slip = 0, loose = 0, road = 0; for (const w of me.wh) if (w.on) { const s = w.surf, hard = !s || s.dust === 0; if (hard) { slip = Math.max(slip, w.slip || 0); road++; } else loose++; }
    const sk = clamp((slip - 0.03) * 1.25, 0, 1), wob = Math.sin(t * 31) * 26 + Math.sin(t * 13) * 34, base = 760 + slip * 210 + sp * 2.2, wetK = this.place.wet ? 0.35 : 1;
    L.skidA.set(sk * 0.85 * wetK, base + wob); L.skidB.set(sk * 0.5 * wetK, base * 1.52 + wob); L.skidC.set(sk * (0.16 + (1 - wetK) * 0.5), 620 + sp * 4);
    L.road.set((road / 4) * clamp(sp / 45, 0, 1) * 0.5, 180 + sp * 9, 0.8 + sp / 90); L.gravel.set((loose / 4) * clamp(sp / 14, 0, 1) * (this.place.winter ? 0.5 : 1.25), this.place.winter ? 900 : 1300 + sp * 12, 0.6 + sp / 40);
    L.wind.set(clamp((sp / 75) ** 2, 0, 1) * 0.2 * (view === "bumper" ? 1.35 : 1), 320 + sp * 11); L.scrape.set(clamp(me.scrape || 0, 0, 1) * clamp(sp / 12, 0, 1) * 0.32, 2100 + sp * 14);
    L.air.set((this.place.sea ? 0.045 + 0.035 * Math.sin(t * 0.55) : 0.06) * (1 - clamp(sp / 60, 0, 0.7)));
    this.wet.gain.setTargetAtTime(me.loc.flag & 2 ? 0.5 : 0.0, t, 0.12);
    if (this.place.life && (this.bird -= dt) < 0) { this.bird = this.place.life === "night" ? 0.35 + Math.random() * 1.1 : 0.7 + Math.random() * 3.2; if (sp < 45) this.chirp(this.place.life); }
  }
}
