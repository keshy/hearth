// Speaking for a portrait: in the person's own voice if one was made from a
// recording (ElevenLabs), else a Gemini voice close to theirs, else the
// device's. It reads a sentence or two at a time, so it starts soon.
import { stockVoice } from "./ask.js";

// pieces splits a reply at sentence ends into parts of a comfortable length.
export function pieces(text, most = 240) {
  const out = [];
  for (const s of String(text).replace(/\s+/g, " ").trim().match(/[^.!?…।]+[.!?…।]*["”’)]*\s*/g) || []) {
    let rest = s;
    while (rest.length > most) { const at = rest.lastIndexOf(" ", most); out.push(rest.slice(0, at > 40 ? at : most)); rest = rest.slice(at > 40 ? at + 1 : most); }
    if (out.length > 1 && out.at(-1).length + rest.length <= most) out[out.length - 1] += rest; else out.push(rest);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

export function createSpeaker({ onLevel, onState }) {
  const audio = new Audio();
  let ctx, hear, buf, run = 0, raf = 0;

  // Browsers only let sound start from a tap; call this in one.
  function unlock() {
    if (!ctx) {
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
      hear = ctx.createAnalyser();
      buf = new Float32Array(512);
      ctx.createMediaElementSource(audio).connect(hear);
      hear.connect(ctx.destination);
      audio.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
      audio.play().catch(() => {});
    }
    ctx.resume().catch(() => {});
  }
  function meter() {
    if (hear && !audio.paused) { hear.getFloatTimeDomainData(buf); onLevel(Math.min(1, Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length) * 5)); }
    raf = requestAnimationFrame(meter);
  }

  async function clip(p, own, text) {
    const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let res = own ? await post(`/_api/voice/${own}/say`, { text }) : null;
    if (!res?.ok) res = await post("/_api/speech", { text, voice: stockVoice(p), style: (p.voice?.style || "warmly and unhurried, like a grandparent talking with family").slice(0, 190) });
    if (!res.ok) throw new Error(`no voice (${res.status})`);
    return URL.createObjectURL(await res.blob());
  }
  const play = (url, mine) => new Promise((ok) => {
    if (mine !== run) return ok();
    let guard = setTimeout(end, 12000);
    function end() { clearTimeout(guard); audio.onended = audio.onerror = audio.onloadedmetadata = null; URL.revokeObjectURL(url); ok(); }
    audio.onloadedmetadata = () => { if (Number.isFinite(audio.duration)) { clearTimeout(guard); guard = setTimeout(end, audio.duration * 1000 + 2000); } };
    audio.onended = audio.onerror = end;
    audio.src = url;
    audio.play().catch(end);
  });
  const device = (text, mine) => new Promise((ok) => {
    if (!globalThis.speechSynthesis || mine !== run) return ok();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.92;
    u.onend = u.onerror = ok;
    speechSynthesis.speak(u);
  });

  // own is the id the person's own voice is kept under, if they have one.
  async function speak(p, own, text) {
    const mine = ++run, parts = pieces(text);
    if (!parts.length) return;
    onState(true);
    cancelAnimationFrame(raf);
    meter();
    try {
      const fetchPart = (i) => { const c = clip(p, own, parts[i]); c.catch(() => {}); return c; };
      let next = fetchPart(0);
      for (let i = 0; i < parts.length && mine === run; i++) {
        let url;
        try { url = await next; } catch { await device(parts.slice(i).join(" "), mine); return; }
        if (i + 1 < parts.length) next = fetchPart(i + 1);
        await play(url, mine);
      }
    } finally {
      if (mine === run) { cancelAnimationFrame(raf); onLevel(0); onState(false); }
    }
  }
  function stop() {
    run++;
    audio.pause();
    audio.onended?.();
    globalThis.speechSynthesis?.cancel();
    cancelAnimationFrame(raf);
    onLevel(0);
    onState(false);
  }
  return { speak, stop, unlock };
}
