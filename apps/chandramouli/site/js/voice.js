// Talking and listening. Listening uses the browser's speech recognition
// (Chrome, Edge and Safari have it). Speaking uses the house's Gemini voice
// (/_api/speech), a sentence or two at a time so it starts quickly, and falls
// back to the device's own voice if that fails.
import { chunks } from "./tutor.js";

const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
export const canListen = !!Recognition;

export const GEMINI_VOICES = [
  ["Puck", "Puck · upbeat"], ["Achird", "Achird · friendly"], ["Sulafat", "Sulafat · warm"], ["Leda", "Leda · youthful"],
  ["Fenrir", "Fenrir · excitable"], ["Aoede", "Aoede · breezy"], ["Kore", "Kore · firm"], ["Charon", "Charon · storyteller"],
];
const STYLE = "in a warm, cheerful, gentle voice, like a kind teacher talking with a young child, at a relaxed pace";

export const speakable = (text) => String(text).replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, "").replace(/\s+/g, " ").trim();

// listen hears one thing said and calls onFinal with the words.
export function listen({ lang = "en-US", onInterim, onFinal, onEnd, onError }) {
  if (!Recognition) { onError?.("This browser can't listen. Try Chrome or Safari."); return () => {}; }
  const rec = new Recognition();
  rec.lang = lang;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = "";
  let stopped = false;
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    onInterim?.((finalText + interim).trim());
  };
  rec.onerror = (e) => {
    if (e.error === "no-speech" || e.error === "aborted") return;
    onError?.(e.error === "not-allowed" || e.error === "service-not-allowed"
      ? "I can't hear you: the microphone is blocked. Ask a grown-up to allow it in the browser."
      : `Listening stopped (${e.error}).`);
  };
  rec.onend = () => {
    const t = finalText.trim();
    if (t && !stopped) onFinal?.(t);
    onEnd?.(!!t && !stopped);
  };
  try { rec.start(); } catch (e) { onError?.(e.message); }
  return () => { stopped = true; try { rec.abort(); } catch { /* already ended */ } };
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
      const done = () => { audio.onended = audio.onerror = null; URL.revokeObjectURL(url); resolve(); };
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
