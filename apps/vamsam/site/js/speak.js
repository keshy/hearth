// Speaking for a portrait: in the person's own voice if one was made
// (ElevenLabs), else a Gemini voice close to theirs, else the device's. It
// reads a sentence or two at a time, so it starts soon, and says what the
// mouth is doing at every moment (see lips.js and face.js).
import { stockVoice } from "./ask.js";
import { follow, loudness, REST, spread } from "./lips.js";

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

const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
// Working out the loudness needs no loudspeaker, so nothing here waits for a tap.
async function hear(buffer) {
  try {
    const sound = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(buffer);
    return { loud: loudness(sound.getChannelData(0), sound.sampleRate), seconds: sound.duration };
  } catch { return null; }
}

export function createSpeaker({ onLevel = () => {}, onState = () => {} } = {}) {
  // An ordinary audio element: it plays with an iPhone on silent, and keeps
  // working after the microphone has been used.
  const audio = new Audio();
  audio.preload = "auto";
  let run = 0, raf = 0, ready = false, talking = false, mouth = null, clock = () => 0;

  // Browsers only let sound start from a tap; call this in one.
  function unlock() {
    if (ready) return;
    ready = true;
    audio.src = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
    audio.play().catch(() => { ready = false; });
  }
  const shape = () => (mouth ? mouth(clock()) : REST);
  function meter() { onLevel(shape().energy); raf = requestAnimationFrame(meter); }

  async function clip(p, own, text) {
    const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let sound, times, res = own ? await post(`/_api/voice/${own}/say`, { text, timings: true }) : null;
    if (res?.ok) {
      const v = await res.json();
      sound = new Blob([bytes(v.audio)], { type: "audio/mpeg" });
      if (v.chars?.length) times = v;
    } else {
      res = await post("/_api/speech", { text, voice: stockVoice(p), style: (p.voice?.style || "warmly and unhurried, like a grandparent talking with family").slice(0, 190) });
      if (!res.ok) throw new Error(`no voice (${res.status})`);
      sound = await res.blob();
    }
    const heard = await hear(await sound.arrayBuffer());
    return { url: URL.createObjectURL(sound), mouth: follow(times || spread(text, heard?.loud, heard?.seconds || text.length / 14), heard?.loud) };
  }
  const play = (c, mine) => new Promise((ok) => {
    if (mine !== run) { URL.revokeObjectURL(c.url); return ok(); }
    let guard = setTimeout(end, 12000);
    function end() { clearTimeout(guard); mouth = null; audio.onended = audio.onerror = audio.onloadedmetadata = audio.onplaying = null; URL.revokeObjectURL(c.url); ok(); }
    audio.onloadedmetadata = () => { if (Number.isFinite(audio.duration)) { clearTimeout(guard); guard = setTimeout(end, audio.duration * 1000 + 2000); } };
    audio.onplaying = () => { mouth = c.mouth; clock = () => audio.currentTime; };
    audio.onended = audio.onerror = end;
    audio.src = c.url;
    audio.play().catch(end);
  });
  const device = (text, mine) => new Promise((ok) => {
    if (!globalThis.speechSynthesis || mine !== run) return ok();
    const u = new SpeechSynthesisUtterance(text), end = () => { mouth = null; ok(); };
    u.rate = 0.92;
    u.onstart = () => { const from = performance.now(); mouth = follow(spread(text, null, text.length / 13)); clock = () => (performance.now() - from) / 1000; };
    u.onend = u.onerror = end;
    speechSynthesis.speak(u);
  });

  // own is the id the person's own voice is kept under, if they have one.
  async function speak(p, own, text) {
    const mine = ++run, parts = pieces(text);
    if (!parts.length) return;
    // Safari otherwise plays through the earpiece or not at all after recording.
    if (navigator.audioSession) navigator.audioSession.type = "playback";
    cancelAnimationFrame(raf);
    let on = false;
    const begin = () => { if (!on && mine === run) { on = talking = true; onState(true); meter(); } };
    try {
      const fetchPart = (i) => { const c = clip(p, own, parts[i]); c.catch(() => {}); return c; };
      let next = fetchPart(0);
      for (let i = 0; i < parts.length && mine === run; i++) {
        let c;
        try { c = await next; } catch { begin(); await device(parts.slice(i).join(" "), mine); return; }
        if (i + 1 < parts.length) next = fetchPart(i + 1);
        begin();
        await play(c, mine);
      }
    } finally {
      if (mine === run) { cancelAnimationFrame(raf); mouth = null; talking = false; onLevel(0); onState(false); }
    }
  }
  function stop() {
    run++;
    audio.pause();
    audio.onended?.();
    globalThis.speechSynthesis?.cancel();
    cancelAnimationFrame(raf);
    mouth = null;
    talking = false;
    onLevel(0);
    onState(false);
  }
  // talking is true from the first word to the last, pauses and all.
  return { speak, stop, unlock, shape, talking: () => talking };
}
