// Event-driven mix on WebAudio: synthesised one-shots plus a layered crowd (bed, chatter, low
// rumble) that follows match tension, with occasional swells and chants.
//
// Browsers only start audio after a user gesture, so the AudioContext is created (and the
// synthesised clips uploaded) on the first pointerdown/keydown; calls before then are ignored.

import { Engine } from "../core/Engine.js";
import { Mathf } from "../core/Unity.js";
import { ContactQuality } from "../../sim/model/Enums.js";
import { SfxSynth } from "./SfxSynth.js";

const range = (a, b) => a + Math.random() * (b - a);

export class AudioDirector {
  constructor() {
    /** @type {import("../core/GameSettings.js").GameSettings} */
    this.settings = null;
    this.crowdOn = false;
    this._crowdTarget = 0.35;
    this._swell = 0;
    this._tension = 0;
    this._crowdLevel = 0;
    this._clips = null;
    this._buffers = {};
    this._ctx = null;
    this._chantIn = range(20, 40);
    this._chatterDrift = 0;

    // Synthesis takes a moment; do it after the first frame rather than blocking boot.
    this._ready = new Promise((resolve) => setTimeout(() => { this._synthesise(); resolve(); }, 30));

    const unlock = async () => {
      await this._unlock();
      if (this._ctx?.state === "running") {
        window.removeEventListener("pointerdown", unlock, true);
        window.removeEventListener("keydown", unlock, true);
      }
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    this._onVisibility = () => {
      if (!this._ctx) return;
      if (document.hidden) this._ctx.suspend();
      else this._ctx.resume();
    };
    document.addEventListener("visibilitychange", this._onVisibility);

    this._offUpdate = Engine.onUpdate((dt) => this.update(dt));
  }

  _synthesise() {
    if (this._clips) return;
    this._clips = {
      crack: SfxSynth.batCrack(),
      crackLow: SfxSynth.batCrack(0.85),
      thud: SfxSynth.batThud(),
      edge: SfxSynth.edge(),
      bounce: SfxSynth.bounce(),
      pad: SfxSynth.pad(),
      stumps: SfxSynth.stumps(),
      glove: SfxSynth.gloveCatch(),
      whoosh: SfxSynth.whoosh(),
      cheer: SfxSynth.cheer(),
      applause: SfxSynth.applause(),
      ooh: SfxSynth.ooh(),
      click: SfxSynth.uiClick(),
      appeal: SfxSynth.appeal(),
      chant: SfxSynth.chant(),
      crowd: SfxSynth.crowdLoop(),
      chatter: SfxSynth.crowdChatter(),
    };
  }

  async _unlock() {
    let fresh = false;
    if (!this._ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = (this._ctx = new AC());
      this._master = ctx.createGain();
      this._master.connect(ctx.destination);
      this._sfx = ctx.createGain();
      this._sfx.connect(this._master);
      this._crowdBus = ctx.createGain();
      this._crowdBus.gain.value = 0;
      this._crowdBus.connect(this._master);
      fresh = true;
    }
    // resume() must be called inside the gesture (iOS), before any await.
    const resumed = this._ctx.state === "suspended" && !document.hidden ? this._ctx.resume().catch(() => {}) : null;
    if (fresh) {
      await this._ready;
      for (const [k, c] of Object.entries(this._clips)) {
        const b = this._ctx.createBuffer(1, c.data.length, c.rate);
        b.copyToChannel(c.data, 0);
        this._buffers[k] = b;
      }
      this._startCrowd();
    }
    await resumed;
  }

  _startCrowd() {
    const ctx = this._ctx;
    const loop = (buf, rate, gain, filter) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = gain;
      let node = src;
      if (filter) { node.connect(filter); node = filter; }
      node.connect(g);
      g.connect(this._crowdBus);
      src.start(0, Math.random() * buf.duration);
      return g;
    };
    this._bed = loop(this._buffers.crowd, 1, 1);
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 320;
    this._rumble = loop(this._buffers.crowd, 0.5, 0.6, low);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 900;
    band.Q.value = 0.7;
    this._chatter = loop(this._buffers.chatter, 1, 0.25, band);
  }

  get unlocked() { return this._ctx?.state === "running"; }

  update(dt) {
    const master = this.settings?.masterVolume ?? 1;
    const crowd = this.settings?.crowdVolume ?? 0.6;
    this._swell = Mathf.moveTowards(this._swell, 0, dt * 0.35);
    const target = this.crowdOn ? (this._crowdTarget + this._swell) * crowd : 0;
    this._crowdLevel = Mathf.lerp(this._crowdLevel, target, 1 - Math.exp(-3 * dt));
    if (!this._ctx || this._ctx.state !== "running") return;
    const now = this._ctx.currentTime;
    this._master.gain.setTargetAtTime(master, now, 0.05);
    this._crowdBus.gain.setTargetAtTime(this._crowdLevel, now, 0.05);

    // Chatter drifts in and out; the rumble follows swells.
    this._chatterDrift += dt;
    const chatter = 0.18 + 0.12 * Math.sin(this._chatterDrift * 0.21) + 0.08 * Math.sin(this._chatterDrift * 0.53 + 1);
    this._chatter?.gain.setTargetAtTime(chatter * (1 - this._swell), now, 0.3);
    this._rumble?.gain.setTargetAtTime(0.5 + this._swell * 1.2 + this._tension * 0.3, now, 0.2);

    if (this.crowdOn && this._tension >= 0.25) {
      this._chantIn -= dt;
      if (this._chantIn <= 0) {
        this.chant();
        this._chantIn = Mathf.lerp(70, 25, this._tension) + range(0, 20);
      }
    }
  }

  _play(name, volume, pitch = 1, bus = this._sfx) {
    const buf = this._buffers[name];
    if (!buf || !this._ctx || this._ctx.state !== "running" || volume <= 0) return;
    const src = this._ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = pitch;
    const g = this._ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(bus);
    src.start();
  }

  bat(q, power) {
    switch (q) {
      case ContactQuality.Middle:
        this._play(power > 0.6 ? "crack" : "crackLow", Mathf.lerp(0.55, 1, power), range(0.95, 1.05));
        break;
      case ContactQuality.OutsideEdge:
      case ContactQuality.InsideEdge:
      case ContactQuality.TopEdge:
      case ContactQuality.BottomEdge:
        this._play("edge", 0.8, range(0.9, 1.1));
        this._play("thud", 0.4);
        break;
    }
  }

  defend() { this._play("thud", 0.7, range(0.95, 1.05)); }
  bounce(speed) { this._play("bounce", Mathf.clamp01(speed / 30) * 0.7 + 0.15, range(0.9, 1.1)); }
  pad() { this._play("pad", 0.8); }
  stumps() { this._play("stumps", 1); }
  glove() { this._play("glove", 0.7); }
  whoosh() { this._play("whoosh", 0.5, range(0.9, 1.15)); }
  click() { this._play("click", 0.5); }

  cheer(excitement) {
    this._play("cheer", Mathf.lerp(0.4, 1, excitement) * (this.settings?.crowdVolume ?? 0.6) * 1.4, range(0.95, 1.05));
    this._swell = Math.max(this._swell, excitement * 0.5);
  }

  applause(amount) { this._play("applause", Mathf.clamp01(amount) * (this.settings?.crowdVolume ?? 0.6) * 1.3); }
  ooh() { this._play("ooh", 0.8 * (this.settings?.crowdVolume ?? 0.6) * 1.4, range(0.9, 1.1)); }

  /** Web extra: fielders and crowd appeal ("Howzat!"). */
  appeal() {
    this._play("appeal", 0.9 * (this.settings?.crowdVolume ?? 0.6) * 1.4, range(0.92, 1.08));
    this._swell = Math.max(this._swell, 0.25);
  }

  /** Web extra: a terrace chant (also fires on its own when the match is tense). */
  chant() {
    this._play("chant", 0.55 * (this.settings?.crowdVolume ?? 0.6), range(0.96, 1.04));
  }

  /** Crowd bed level follows match tension (0–1). */
  setTension(tension) {
    this._tension = Mathf.clamp01(tension);
    this._crowdTarget = Mathf.lerp(0.3, 0.6, this._tension);
  }

  dispose() {
    this._offUpdate?.();
    document.removeEventListener("visibilitychange", this._onVisibility);
    this._ctx?.close();
    this._ctx = null;
  }
}
