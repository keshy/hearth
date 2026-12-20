// Plays commentary lines with the Web Speech API (offline voices on Apple devices; whatever the
// platform offers elsewhere). The two commentators get different English voices. Captions keep
// working, paced for reading, when speech is off or unavailable.

import { Engine, Time } from "../core/Engine.js";
import { Voice } from "../../sim/commentary/CommentaryBank.js";

const synth = typeof window !== "undefined" ? window.speechSynthesis : null;

// macOS/iOS ship joke voices alongside the real ones.
const Novelty = /\b(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Junior|Ralph|Kathy|Princess|Deranged|Hysterical|Pipe Organ|Grandma|Grandpa|Rocko|Shelley|Sandy|Flo|Eddy|Reed)\b/i;
const Quality = /premium|enhanced|natural|neural|siri/i;

function englishVoices() {
  if (!synth) return [];
  return synth.getVoices().filter((v) => /^en([-_]|$)/i.test(v.lang) && !Novelty.test(v.name));
}

function score(v, langs, names) {
  let s = 0;
  const lang = v.lang.replace("_", "-").toLowerCase();
  const li = langs.findIndex((l) => lang.startsWith(l));
  if (li >= 0) s += 30 - li * 6;
  const ni = names.findIndex((n) => v.name.includes(n));
  if (ni >= 0) s += 18 - ni * 2;
  if (Quality.test(v.name)) s += 25;
  if (v.localService) s += 8;
  return s;
}

export class CommentaryPlayer {
  constructor() {
    /** @type {import("../core/GameSettings.js").GameSettings} */
    this.settings = null;
    this._queue = [];
    this._caption = "";
    this._captionTime = 0;
    this._holdUntil = 0;
    this._utter = null;
    this._utterDeadline = 0;
    this._playByPlayVoice = null;
    this._colourVoice = null;
    this._voicesProbed = false;
    if (synth) synth.addEventListener?.("voiceschanged", () => { this._voicesProbed = false; });
    this._offUpdate = Engine.onUpdate(() => this.update());
  }

  get caption() { return this._caption; }
  get captionTime() { return this._captionTime; }

  /** True if the browser can speak at all. */
  static get speechAvailable() { return !!synth && typeof SpeechSynthesisUtterance !== "undefined"; }

  /** English voice names for the settings picker. */
  static voiceNames() {
    return englishVoices().map((v) => v.name).filter((n, i, a) => a.indexOf(n) === i);
  }

  enqueue(lines) {
    for (const line of lines) {
      // Keep commentary snappy: drop stale low-excitement lines when the queue builds up.
      while (this._queue.length >= 2 && this._queue[0].excitement < line.excitement) this._queue.shift();
      if (this._queue.length >= 3) continue;
      this._queue.push(line);
    }
  }

  /** Replaces whatever is queued with these lines, all of them, in order (the pre-match show). */
  play(lines) {
    this.clear();
    this._queue.push(...lines);
  }

  /** Nothing being said and nothing waiting. */
  get idle() { return !this._busy && this._queue.length === 0; }

  clear() {
    this._queue.length = 0;
    this._holdUntil = 0;
    this._stopSpeaking();
  }

  get _busy() {
    if (this._utter && Time.unscaledTime > this._utterDeadline) this._stopSpeaking();
    return !!this._utter || Time.unscaledTime < this._holdUntil;
  }

  update() {
    if (this._busy || this._queue.length === 0) return;
    this._speak(this._queue.shift());
  }

  _speak(line) {
    this._caption = line.text;
    this._captionTime = Time.time;
    const text = line.text || "";
    // Without a voice the next caption waits long enough to be read.
    this._holdUntil = Time.unscaledTime + Math.min(3.5, 1 + text.length * 0.04);
    const s = this.settings;
    if (s && (!s.commentary || !s.commentaryVoice)) return;
    if (!CommentaryPlayer.speechAvailable || !text) return;
    this._say(text, line.voice === Voice.Colour, line.excitement ?? 0);
  }

  _say(text, colour, excitement, { voice, onDone } = {}) {
    try {
      if (!this._voicesProbed) this._probeVoices();
      const u = new SpeechSynthesisUtterance(text);
      u.voice = voice ?? (colour ? this._colourVoice : this._playByPlayVoice) ?? null;
      if (u.voice) u.lang = u.voice.lang;
      else u.lang = "en-GB";
      u.rate = excitement > 0.7 ? 1.14 : excitement > 0.4 ? 1.05 : 0.98;
      u.pitch = 1 + Math.min(0.15, Math.max(0, excitement - 0.5) * 0.3);
      const s = this.settings;
      u.volume = Math.max(0, Math.min(1, (s?.commentaryVolume ?? 1) * (s?.masterVolume ?? 1)));
      const done = () => {
        if (this._utter === u) this._utter = null;
        onDone?.();
      };
      u.onend = done;
      u.onerror = done;
      this._utter = u;
      this._utterDeadline = Time.unscaledTime + 4 + text.length * 0.12;
      synth.speak(u);
    } catch (e) {
      console.warn(`Commentary voice unavailable: ${e.message}`);
      this._utter = null;
    }
  }

  /** Prefers an English pair with different accents for the two commentators. */
  _probeVoices() {
    const voices = englishVoices();
    if (voices.length === 0) return;
    this._voicesProbed = true;
    const best = (list, langs, names) => list.slice().sort((a, b) => score(b, langs, names) - score(a, langs, names))[0] ?? null;
    const chosen = this.settings?.voiceName ? voices.find((v) => v.name === this.settings.voiceName) : null;
    this._playByPlayVoice = chosen ?? best(voices, ["en-gb", "en-au", "en-in", "en-ie", "en-za", "en-us"], ["Daniel", "Arthur", "Oliver", "Jamie", "Google UK English Male", "Rishi"]);
    const others = voices.filter((v) => v.name !== this._playByPlayVoice?.name);
    const pbpLang = this._playByPlayVoice?.lang.replace("_", "-").toLowerCase().slice(0, 5);
    const colourLangs = ["en-in", "en-au", "en-gb", "en-ie", "en-za", "en-us"].filter((l) => l !== pbpLang).concat(pbpLang ? [pbpLang] : []);
    this._colourVoice = best(others, colourLangs, ["Rishi", "Lee", "Karen", "Moira", "Serena", "Samantha"]) ?? this._playByPlayVoice;
  }

  /** Re-picks voices (after the voice setting changes). */
  refreshVoices() { this._voicesProbed = false; }

  /** Speaks a sample line immediately (settings screen). */
  preview(text = "And that's a glorious cover drive, racing away to the boundary!") {
    this.clear();
    this._probeVoices();
    this._caption = text;
    this._captionTime = Time.time;
    if (CommentaryPlayer.speechAvailable) this._say(text, false, 0.6);
  }

  /**
   * Web extra: a short on-field call ("No ball!", "Wide", "Over") in the colour voice. Skipped
   * rather than queued if a commentator is mid-sentence, so it never delays the commentary.
   */
  callout(text) {
    const s = this.settings;
    if (!CommentaryPlayer.speechAvailable || (s && !s.commentaryVoice) || this._utter || synth.speaking) return;
    this._say(text, true, 0.5);
  }

  _stopSpeaking() {
    this._utter = null;
    try { if (synth && (synth.speaking || synth.pending)) synth.cancel(); } catch { /* ignore */ }
  }

  dispose() {
    this._offUpdate?.();
    this._stopSpeaking();
  }
}
