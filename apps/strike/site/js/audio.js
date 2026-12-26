// Sound, synthesized with Web Audio and placed in 3D around you: gunshots
// shaped per weapon class, suppressed shots, footsteps, reloads, hits,
// explosions, the flashbang ring and the bomb's beep. Radio calls ("Bomb
// has been planted") use the browser's speech in the unit's language.

import { WEAPONS } from "./data/weapons.js";

export class Sound {
  constructor() {
    this.ctx = null;
    this.volume = Number(localStorage.getItem("strike.volume") ?? 0.7);
  }

  start() {
    if (this.ctx) return this.ctx.resume();
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.ratio.value = 6;
    this.master.connect(comp).connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  setVolume(v) {
    this.volume = v;
    localStorage.setItem("strike.volume", String(v));
    if (this.master) this.master.gain.value = v;
  }

  // The place around you, quiet enough to hear footsteps over: rain, the sea,
  // or birds and insects. null stops it.
  ambience(what) {
    for (const n of this.around || []) { try { n.stop(); } catch { /* already stopped */ } }
    this.around = [];
    clearInterval(this.birds);
    if (!what || !this.ctx) return;
    const c = this.ctx;
    const bed = (type, freq, gain, swell) => {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = c.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      const g = c.createGain();
      g.gain.value = gain;
      src.connect(f).connect(g).connect(this.master);
      src.start();
      this.around.push(src);
      if (swell) {
        const lfo = c.createOscillator(), depth = c.createGain();
        lfo.frequency.value = swell;
        depth.gain.value = gain * 0.6;
        lfo.connect(depth).connect(g.gain);
        lfo.start();
        this.around.push(lfo);
      }
    };
    if (what.rain) bed("highpass", 2600, 0.03);
    if (what.sea) bed("lowpass", 420, 0.09, 0.13);
    if (what.jungle && !what.rain) {
      bed("bandpass", 5200, 0.008, 7);
      this.birds = setInterval(() => {
        if (Math.random() < 0.55 || c.state !== "running") return;
        const at = this.at || [0, 0, 0], a = Math.random() * 6.28;
        const d = this.out([at[0] + Math.cos(a) * 14, 8, at[2] + Math.sin(a) * 14], 0.25);
        const f = 1800 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) this.tone(d, { freq: f, to: f * (1.2 + Math.random() * 0.3), dur: 0.12, gain: 0.35, start: i * 0.17 });
      }, 2200);
    }
  }

  thunder() {
    if (!this.ctx) return;
    const d = this.out(null, 0.5);
    this.burst(d, { decay: 2.6, attack: 0.25, freq: 140, q: 0.3, type: "lowpass", gain: 1, start: 0.9 + Math.random() });
  }

  // listener follows the camera.
  listen(pos, yaw) {
    const c = this.ctx;
    if (!c) return;
    const L = c.listener;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    if (L.positionX) {
      L.positionX.value = pos[0]; L.positionY.value = pos[1]; L.positionZ.value = pos[2];
      L.forwardX.value = fx; L.forwardY.value = 0; L.forwardZ.value = fz;
      L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0;
    } else {
      L.setPosition(...pos);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
    }
    this.at = pos;
  }

  out(pos, gain = 1) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = gain;
    if (pos) {
      const p = c.createPanner();
      p.panningModel = "HRTF";
      p.distanceModel = "inverse";
      p.refDistance = 2.5;
      p.rolloffFactor = 1.1;
      p.maxDistance = 200;
      if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; }
      else p.setPosition(...pos);
      g.connect(p).connect(this.master);
    } else g.connect(this.master);
    return g;
  }

  burst(dest, { dur = 0.1, freq = 1500, q = 0.7, type = "bandpass", gain = 1, attack = 0.002, decay, start = 0 }) {
    const c = this.ctx;
    const t = c.currentTime + start;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (decay ?? dur));
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 1.5);
    src.stop(t + (decay ?? dur) + 0.05);
  }

  tone(dest, { freq = 100, to, dur = 0.2, type = "sine", gain = 1, start = 0 }) {
    const c = this.ctx;
    const t = c.currentTime + start;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  shot(id, pos) {
    if (!this.ctx) return;
    const w = WEAPONS[id] || {};
    const d = this.out(pos, pos ? 1.6 : 0.9);
    if (w.silenced) {
      this.burst(d, { dur: 0.07, freq: 2600, q: 0.6, gain: 0.5 });
      this.burst(d, { dur: 0.04, freq: 900, q: 1, gain: 0.3 });
      return;
    }
    const k = w.kind;
    const big = k === "sniper" ? (id === "awp" ? 1.8 : 1.3) : k === "shotgun" ? 1.5 : id === "deagle" ? 1.4 : k === "pistol" ? 0.75 : 1;
    this.burst(d, { dur: 0.05, freq: 3200, q: 0.5, gain: 0.9 });
    this.burst(d, { decay: 0.12 * big + 0.06, freq: k === "pistol" ? 1400 : 900, q: 0.4, gain: 1 });
    this.burst(d, { decay: 0.35 * big, freq: 400, q: 0.3, type: "lowpass", gain: 0.7 * big, start: 0.01 });
    this.tone(d, { freq: 150 * (k === "pistol" ? 1.3 : 1), to: 45, dur: 0.12 * big, gain: 0.9 * big });
    // The crack echoes off the walls.
    if (pos === null || !pos) this.burst(d, { decay: 0.5 * big, freq: 600, q: 0.3, type: "lowpass", gain: 0.12, start: 0.07 });
  }

  step(pos, gain = 0.25) {
    if (!this.ctx) return;
    const d = this.out(pos, gain);
    this.burst(d, { dur: 0.06, freq: 300 + Math.random() * 200, q: 1.2, gain: 0.8 });
    this.burst(d, { dur: 0.03, freq: 2200, q: 1, gain: 0.25, start: 0.01 });
  }

  land(pos) { if (this.ctx) this.burst(this.out(pos, 0.6), { dur: 0.12, freq: 220, q: 1, gain: 1 }); }

  // reload: magazine out, magazine in and the bolt, over secs seconds.
  reload(pos, secs = 1.25) {
    if (!this.ctx) return;
    const d = this.out(pos, pos ? 0.6 : 0.5);
    const at = Math.max(0.5, secs);
    this.burst(d, { dur: 0.03, freq: 3000, q: 4, gain: 0.7, start: at * 0.12 });
    this.burst(d, { dur: 0.05, freq: 1800, q: 3, gain: 0.8, start: at * 0.66 });
    this.burst(d, { dur: 0.04, freq: 2500, q: 5, gain: 0.8, start: at * 0.84 });
  }

  dry() { if (this.ctx) this.burst(this.out(null, 0.5), { dur: 0.02, freq: 4000, q: 6, gain: 0.8 }); }
  click() { if (this.ctx) this.burst(this.out(null, 0.3), { dur: 0.02, freq: 3000, q: 4, gain: 0.6 }); }

  hit(pos, head, helmet, mine) {
    if (!this.ctx) return;
    const d = this.out(mine ? null : pos, mine ? 0.5 : 0.8);
    if (head && helmet) this.tone(d, { freq: 2700, to: 2400, dur: 0.25, gain: 0.5, type: "triangle" });
    else if (head) this.tone(d, { freq: 1200, to: 400, dur: 0.12, gain: 0.5 });
    this.burst(d, { dur: 0.08, freq: 350, q: 1, gain: 0.9 });
  }

  hurt() { if (this.ctx) this.burst(this.out(null, 0.5), { dur: 0.15, freq: 250, q: 0.8, gain: 1 }); }

  knife(pos, hit) {
    if (!this.ctx) return;
    const d = this.out(pos, 0.6);
    this.burst(d, { dur: 0.15, freq: 4000, q: 0.8, type: "highpass", gain: 0.4 });
    if (hit) this.burst(d, { dur: 0.1, freq: 500, q: 1, gain: 1, start: 0.06 });
  }

  boom(pos, kind) {
    if (!this.ctx) return;
    const big = kind === "c4" ? 2.2 : 1;
    const d = this.out(pos, 2.5 * big);
    if (kind === "flash") {
      this.burst(d, { dur: 0.25, freq: 2500, q: 0.4, gain: 1 });
      this.tone(d, { freq: 90, to: 40, dur: 0.2, gain: 0.8 });
      return;
    }
    if (kind === "smoke") {
      this.burst(d, { decay: 2.5, freq: 1500, q: 0.3, type: "lowpass", gain: 0.25, attack: 0.3 });
      return;
    }
    this.burst(d, { decay: 1.6 * big, freq: 500, q: 0.3, type: "lowpass", gain: 1 });
    this.burst(d, { decay: 0.4, freq: 2500, q: 0.3, gain: 0.7 });
    this.tone(d, { freq: 80, to: 25, dur: 1.2 * big, gain: 1.2 });
  }

  ring(secs) {
    if (!this.ctx) return;
    const d = this.out(null, 0.18);
    this.tone(d, { freq: 3600, dur: secs, gain: 0.7 });
  }

  beep(pos, high) {
    if (!this.ctx) return;
    this.tone(this.out(pos, 0.7), { freq: high ? 2600 : 2000, dur: 0.12, gain: 0.6, type: "square" });
  }

  bounce(pos) { if (this.ctx) this.burst(this.out(pos, 0.5), { dur: 0.05, freq: 1800, q: 2, gain: 0.7 }); }
  pickup() { if (this.ctx) this.burst(this.out(null, 0.4), { dur: 0.05, freq: 1500, q: 3, gain: 0.7 }); }
  buy() { if (this.ctx) { const d = this.out(null, 0.3); this.tone(d, { freq: 880, dur: 0.08, gain: 0.4 }); this.tone(d, { freq: 1320, dur: 0.1, gain: 0.4, start: 0.06 }); } }

  // say speaks a radio call in the given language.
  say(text, lang = "en-US") {
    if (!("speechSynthesis" in window) || this.volume === 0) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 1.08;
    u.volume = Math.min(1, this.volume * 1.2);
    const v = speechSynthesis.getVoices().find((x) => x.lang === lang) || speechSynthesis.getVoices().find((x) => x.lang.startsWith(lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}
