// Listening for one turn, from a voice or a real keyboard (through the
// microphone), a keyboard on a cable or Bluetooth (MIDI, where the browser
// has it), or the keys on the screen. All of them end up as the same frames.

import { Mic } from "./pitch.js";
import { Follow, FRAME } from "./judge.js";

export class Ear {
  constructor(sound) {
    this.sound = sound;
    this.midi = null;
    this.turn = null;
    this.onKey = null; // every key press, turn or not
  }

  async openMic() {
    if (this.mic?.stream) return;
    this.mic = new Mic(this.sound.wake());
    this.mic.onFrame = (f) => this.frame(f);
    await this.mic.open();
  }

  closeMic() { this.mic?.close(); this.mic = null; }

  // openMidi finds a plugged-in keyboard; false if there's none.
  async openMidi() {
    if (this.midi) return this.midi.size > 0;
    if (!navigator.requestMIDIAccess) return false;
    try {
      const access = await navigator.requestMIDIAccess();
      this.midi = access.inputs;
      const hook = () => access.inputs.forEach((i) => { i.onmidimessage = (e) => {
        const [kind, note, hard] = e.data;
        if ((kind & 0xf0) === 0x90 && hard) this.down(note, "midi");
        else if ((kind & 0xf0) === 0x80 || (kind & 0xf0) === 0x90) this.up(note);
      }; });
      hook();
      access.onstatechange = hook;
      return access.inputs.size > 0;
    } catch { return false; }
  }

  // listen waits for one turn and resolves with {frames, reason}: reason is
  // "done", "quiet" (nothing came), or whatever stop() was given.
  listen({ raga, notes = null, sa, beat = 0.7, easy = false, keys = false, onFrame, onStep }) {
    this.stop("replaced");
    const t = { sa, keys, onFrame, onStep, frames: [], presses: [], began: this.sound.now, first: null, lastVoiced: null, run: 0 };
    t.follow = notes ? new Follow(raga, notes, easy) : null;
    t.long = notes ? notes.reduce((s, n) => s + n.d * beat, 0) : 8;
    t.lastLong = notes ? notes.at(-1).d * beat : 1;
    t.pause = notes ? (easy ? 2.2 : 1.8) : 1.8;
    t.beat = beat;
    this.turn = t;
    t.timer = setInterval(() => this.check(), 60);
    return new Promise((ok) => (t.ok = ok));
  }

  stop(reason) {
    const t = this.turn;
    if (!t) return;
    this.turn = null;
    clearInterval(t.timer);
    t.ok({ frames: t.keys ? this.pressed(t) : t.frames, reason, follow: t.follow });
  }

  frame(f) {
    const t = this.turn;
    if (!t || t.keys) return;
    // A struck key jumps in loudness, even when the last one's still ringing.
    const before = (this.loud ||= []);
    const fresh = before.length > 3 && f.rms > 1.8 * Math.min(...before) && f.rms > 0.01 && f.t - (t.struck || 0) > 0.12;
    if (fresh) t.struck = f.t;
    before.push(f.rms);
    if (before.length > 4) before.shift();
    const at = f.midi === null ? null : f.midi - t.sa;
    t.frames.push({ t: f.t, at, fresh });
    if (at !== null) { t.run++; t.lastVoiced = f.t; if (t.run === 4) t.first ??= f.t; } else t.run = 0;
    if (t.follow && at !== null) {
      const i = t.follow.i, was = t.follow.done;
      t.follow.hear(at, fresh || t.run === 1);
      if (t.follow.done && !was) t.doneAt = f.t;
      if (t.follow.i !== i) t.onStep?.(t.follow.i);
    }
    t.onFrame?.(f.t, at, fresh);
  }

  down(midi, from = "screen") {
    this.onKey?.(midi, from, true);
    const t = this.turn;
    if (!t || !t.keys) return;
    const now = this.sound.now;
    t.presses.push({ midi, t: now, end: null });
    t.first ??= now;
    t.lastVoiced = now;
    if (t.follow) {
      const i = t.follow.i;
      for (let k = 0; k < 6; k++) t.follow.hear(midi - t.sa, k === 0);
      if (t.follow.done) t.doneAt ??= now;
      if (t.follow.i !== i || t.presses.length === 1) t.onStep?.(t.follow.i);
    }
    t.onFrame?.(now, midi - t.sa, true);
  }

  up(midi) {
    this.onKey?.(midi, "", false);
    const p = this.turn?.presses.findLast((x) => x.midi === midi && !x.end);
    if (p) p.end = this.sound.now;
  }

  // pressed turns key presses into frames, each lasting until the next.
  pressed(t) {
    const out = [];
    t.presses.forEach((p, i) => {
      const next = t.presses[i + 1]?.t ?? Math.max(p.end || 0, p.t + t.lastLong * 0.8);
      const n = Math.max(6, Math.min(200, Math.round((next - p.t) / FRAME)));
      for (let k = 0; k < n; k++) out.push({ t: p.t + k * FRAME, at: p.midi - t.sa, fresh: k === 0 });
    });
    return out;
  }

  check() {
    const t = this.turn;
    if (!t) return;
    const now = this.sound.now;
    if (t.first === null) { if (now - t.began > (t.keys ? 20 : 10)) this.stop("quiet"); return; }
    const silent = now - t.lastVoiced;
    if (t.keys) {
      const held = t.presses.at(-1).end === null;
      if (t.doneAt && now - t.doneAt > Math.min(1.1, t.lastLong * 0.8)) this.stop("done");
      else if (silent > (held ? 5 : t.follow ? 3 : 2)) this.stop("done");
      return;
    }
    if (t.doneAt && (silent > 0.4 || now - t.doneAt > t.lastLong * 1.15)) this.stop("done");
    else if (silent > t.pause) this.stop("done");
    else if (now - t.first > (t.follow ? t.long * 3 + 8 : 20)) this.stop("done");
  }
}
