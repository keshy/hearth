// Talking and listening. Listening records the child (16 kHz mono WAV, up to
// 30 seconds, stopping by itself after a pause) and Gemini hears it along
// with the question, so it understands a young child, accents and Tamil.
// Speaking uses the house's Gemini voice (/_api/speech), a sentence or two at
// a time so it starts quickly, and falls back to the device's own voice.
import { chunks } from "./tutor.js";

const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
export const canListen = !!(globalThis.navigator?.mediaDevices?.getUserMedia && Ctx);

export const GEMINI_VOICES = [
  ["Puck", "Puck · upbeat"], ["Achird", "Achird · friendly"], ["Sulafat", "Sulafat · warm"], ["Leda", "Leda · youthful"],
  ["Fenrir", "Fenrir · excitable"], ["Aoede", "Aoede · breezy"], ["Kore", "Kore · firm"], ["Charon", "Charon · storyteller"],
];
const STYLE = "in a warm, cheerful, gentle voice, like a kind teacher talking with a young child, at a relaxed pace";

export const speakable = (text) => String(text).replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "").replace(/\s+/g, " ").trim();

const RATE = 16000;
const MAX_MS = 30000;
const WAIT_MS = 8000; // give up if nothing is said
const PAUSE_MS = 1600; // a pause this long after speaking ends the turn
const LOUD = 0.025;

let ctx = null;
// Call from a tap: browsers only start audio after one.
export function wakeAudio() {
  if (!Ctx) return;
  ctx ||= new Ctx();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
}

// record listens for one turn. onLevel gets 0..1 while recording; onDone gets
// {mime, data} (base64 WAV), or null if nothing was said or it was cancelled.
// Returns {stop(send = true)}.
export function record({ onLevel, onDone, onError }) {
  let finished = false;
  let stream, source, node;
  const pieces = [];
  let began = 0, spokeAt = 0, timer = 0;

  function finish(send) {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    try { node?.disconnect(); source?.disconnect(); } catch { /* gone */ }
    // Letting go of the microphone sends sound back to the loudspeaker on iPads.
    stream?.getTracks().forEach((t) => t.stop());
    onDone?.(send && spokeAt && pieces.length ? { mime: "audio/wav", data: toBase64(wav(pieces, ctx.sampleRate)) } : null);
  }

  (async () => {
    try {
      wakeAudio();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      finished = true;
      onError?.(e.name === "NotAllowedError" ? "I can't hear you: the microphone is blocked. Ask a grown-up to allow it in the browser." : `I can't use the microphone (${e.message}).`);
      onDone?.(null);
      return;
    }
    if (finished) { stream.getTracks().forEach((t) => t.stop()); return; }
    source = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => {
      if (finished) return;
      const buf = new Float32Array(e.inputBuffer.getChannelData(0));
      pieces.push(buf);
      let sum = 0;
      for (const x of buf) sum += x * x;
      const rms = Math.sqrt(sum / buf.length);
      onLevel?.(Math.min(1, rms * 12));
      if (rms > LOUD) spokeAt = performance.now();
    };
    source.connect(node);
    node.connect(ctx.destination);
    began = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      if (now - began > MAX_MS) finish(true);
      else if (spokeAt && now - spokeAt > PAUSE_MS) finish(true);
      else if (!spokeAt && now - began > WAIT_MS) finish(false);
    }, 100);
  })();

  return { stop: (send = true) => finish(send) };
}

// wav joins the recording, brings it down to 16 kHz and adds a WAV header.
export function wav(pieces, rate) {
  const total = pieces.reduce((n, p) => n + p.length, 0);
  const step = rate / RATE;
  const n = Math.floor(total / step);
  const out = new DataView(new ArrayBuffer(44 + n * 2));
  const text = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); out.setUint32(4, 36 + n * 2, true); text(8, "WAVE");
  text(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, RATE, true); out.setUint32(28, RATE * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, "data"); out.setUint32(40, n * 2, true);
  const all = new Float32Array(total);
  let at = 0;
  for (const p of pieces) { all.set(p, at); at += p.length; }
  for (let i = 0; i < n; i++) {
    // Average the samples that fold into this one (a simple low-pass).
    const from = Math.floor(i * step), to = Math.min(total, Math.floor((i + 1) * step)) || from + 1;
    let sum = 0;
    for (let j = from; j < to; j++) sum += all[j];
    const v = Math.max(-1, Math.min(1, sum / Math.max(1, to - from)));
    out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  return new Uint8Array(out.buffer);
}

export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// createSpeaker reads replies aloud, one at a time.
export function createSpeaker({ settings, onState }) {
  const audio = new Audio();
  audio.preload = "auto";
  let run = 0;
  let unlocked = false;

  // iPads only let pages play sound after a tap; call this from one.
  function unlock() {
    if (unlocked) return;
    unlocked = true;
    audio.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
    audio.play().catch(() => {});
    if (globalThis.speechSynthesis) speechSynthesis.cancel();
    wakeAudio();
  }

  async function fetchClip(text, voice) {
    const res = await fetch("/_api/speech", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, voice, style: STYLE }),
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      throw new Error(b.error || `HTTP ${res.status}`);
    }
    return URL.createObjectURL(await res.blob());
  }

  function playClip(url, my) {
    return new Promise((resolve) => {
      if (my !== run) return resolve();
      audio.src = url;
      let guard = 0;
      const done = () => { clearTimeout(guard); audio.onended = audio.onerror = audio.onloadedmetadata = null; URL.revokeObjectURL(url); resolve(); };
      // A clip that never loads or never says "ended" mustn't stall the talk.
      guard = setTimeout(done, 10000);
      audio.onloadedmetadata = () => {
        if (!Number.isFinite(audio.duration)) return;
        clearTimeout(guard);
        guard = setTimeout(done, audio.duration * 1000 + 1500);
      };
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    });
  }

  function deviceVoice() {
    const voices = speechSynthesis.getVoices();
    const want = settings().deviceVoice;
    return voices.find((v) => v.name === want)
      || voices.find((v) => /Samantha|Google US English|Karen|Moira|Tessa|Rishi|Veena/i.test(v.name) && v.lang.startsWith("en"))
      || voices.find((v) => v.lang.startsWith("en"));
  }

  function sayOnDevice(parts, my) {
    return new Promise((resolve) => {
      if (!globalThis.speechSynthesis) return resolve();
      speechSynthesis.cancel();
      const voice = deviceVoice();
      let i = 0;
      const next = () => {
        if (my !== run || i >= parts.length) return resolve();
        const u = new SpeechSynthesisUtterance(parts[i++]);
        if (voice) u.voice = voice;
        u.rate = 0.95;
        u.pitch = 1.05;
        u.onend = next;
        u.onerror = next;
        speechSynthesis.speak(u);
      };
      next();
    });
  }

  async function speak(text) {
    const my = ++run;
    const parts = chunks(speakable(text));
    if (!parts.length) return;
    onState?.("speaking");
    try {
      const s = settings();
      if (s.engine === "device") {
        await sayOnDevice(parts, my);
        return;
      }
      let next = fetchClip(parts[0], s.voice);
      for (let i = 0; i < parts.length; i++) {
        let url;
        try {
          url = await next;
        } catch (err) {
          console.warn("Gemini voice failed, using the device voice:", err.message);
          await sayOnDevice(parts.slice(i), my);
          return;
        }
        if (i + 1 < parts.length) next = fetchClip(parts[i + 1], s.voice);
        if (my !== run) { URL.revokeObjectURL(url); return; }
        await playClip(url, my);
      }
    } finally {
      if (my === run) onState?.("idle");
    }
  }

  function stop() {
    run++;
    audio.pause();
    audio.onended?.();
    if (globalThis.speechSynthesis) speechSynthesis.cancel();
    onState?.("idle");
  }

  return { speak, stop, unlock, get busy() { return !audio.paused || !!globalThis.speechSynthesis?.speaking; } };
}
