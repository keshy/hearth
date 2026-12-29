// Photos, home videos and recordings, made ready on the device: a portrait
// cropped from a photo, stills out of a video, and clean speech as WAV.

const toBlob = (canvas, q = 0.88) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("couldn't read that picture"))), "image/jpeg", q));
export const base64 = (blob) => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(",")[1]);
  r.onerror = () => no(new Error("couldn't read that file"));
  r.readAsDataURL(blob);
});
const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: Math.round(w), height: Math.round(h) });

export async function openImage(fileOrURL) {
  const img = new Image();
  const url = typeof fileOrURL === "string" ? fileOrURL : URL.createObjectURL(fileOrURL);
  img.src = url;
  try { await img.decode(); } catch { throw new Error("this browser can't open that picture; try a JPEG or PNG"); } finally { if (typeof fileOrURL !== "string") setTimeout(() => URL.revokeObjectURL(url), 1000); }
  return img;
}

// portraits cuts the chosen 3:4 part out of a photo, large and small.
// view is {x, y, w} in the photo's own pixels.
export async function portraits(img, view) {
  const cut = async (w) => {
    const c = canvas(w, w * 4 / 3), g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(img, view.x, view.y, view.w, view.w * 4 / 3, 0, 0, c.width, c.height);
    return toBlob(c, w > 600 ? 0.9 : 0.85);
  };
  return { photo: await cut(Math.min(1200, Math.max(480, view.w))), thumb: await cut(480) };
}

// stillFor puts a 3:4 portrait in the middle of the 9:16 picture the video
// model needs, over a blurred copy of itself. Only the middle is ever shown,
// so the loop lines up exactly with the portrait it came from.
export async function stillFor(img) {
  const c = canvas(720, 1280), g = c.getContext("2d");
  g.filter = "blur(40px)";
  g.drawImage(img, -240, -80, 1200, 1440);
  g.filter = "none";
  g.drawImage(img, 0, 160, 720, 960);
  return toBlob(c, 0.92);
}

// shrunk is a whole picture (a page of an old family record) small enough to send.
export async function shrunk(file, side = 2000) {
  const img = await openImage(file), s = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight)), c = canvas(img.naturalWidth * s, img.naturalHeight * s), g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return toBlob(c, 0.85);
}

// framesOf takes stills spread through a video.
export async function framesOf(file, n = 6) {
  const v = document.createElement("video"), url = URL.createObjectURL(file);
  Object.assign(v, { muted: true, playsInline: true, preload: "auto", src: url });
  const on = (name) => new Promise((ok, no) => {
    const late = setTimeout(() => no(new Error("this browser can't play that video")), 15000);
    v.addEventListener(name, () => { clearTimeout(late); ok(); }, { once: true });
    v.addEventListener("error", () => { clearTimeout(late); no(new Error("this browser can't play that video")); }, { once: true });
  });
  try {
    await on("loadeddata");
    if (!Number.isFinite(v.duration)) { const seek = on("seeked"); v.currentTime = 1e6; await seek; } // recordings made in a browser don't say how long they are
    const length = Number.isFinite(v.duration) ? v.duration : v.currentTime, out = [];
    for (let i = 0; i < n; i++) {
      const seeked = on("seeked");
      v.currentTime = Math.min(length - 0.05, (length * (i + 0.5)) / n);
      await seeked;
      const s = Math.min(1, 768 / Math.max(v.videoWidth, v.videoHeight)), c = canvas(v.videoWidth * s, v.videoHeight * s);
      c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
      out.push(await toBlob(c, 0.8));
    }
    return out;
  } finally {
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  }
}

// speechOf takes the sound out of a recording or video: mono WAV, at most
// `most` seconds. Null if there isn't any.
export async function speechOf(blob, most = 120, rate = 24000) {
  let heard;
  try { heard = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(await blob.arrayBuffer()); } catch { return null; }
  if (heard.duration < 0.3) return null;
  const secs = Math.min(most, heard.duration), off = new OfflineAudioContext(1, Math.floor(secs * rate), rate), src = off.createBufferSource();
  src.buffer = heard;
  src.connect(off.destination);
  src.start();
  const data = (await off.startRendering()).getChannelData(0);
  let peak = 0;
  for (const x of data) peak = Math.max(peak, Math.abs(x));
  if (peak < 0.005) return null;
  return { blob: wav(data, rate, Math.min(4, 0.9 / peak)), seconds: secs };
}

export function wav(data, rate, gain = 1) {
  const out = new DataView(new ArrayBuffer(44 + data.length * 2)), text = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); out.setUint32(4, 36 + data.length * 2, true); text(8, "WAVEfmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); text(36, "data"); out.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) { const v = Math.max(-1, Math.min(1, data[i] * gain)); out.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
  return new Blob([out.buffer], { type: "audio/wav" });
}

// ---------- the microphone ----------
const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
export const canRecord = !!(globalThis.navigator?.mediaDevices?.getUserMedia && Ctx);
export const noMic = "This browser doesn't let the page use a microphone. Open Vamsam in Safari or Chrome itself, not inside another app.";

const PHONE = /iPhone|iPad/.test(globalThis.navigator?.userAgent || "") || (/Macintosh/.test(globalThis.navigator?.userAgent || "") && globalThis.navigator?.maxTouchPoints > 1);
export function whyNoMic(e) {
  if (e.name === "NotAllowedError" || e.name === "SecurityError") return PHONE ? "The microphone is blocked for this page. Tap the button at the left of the address bar, then Website Settings, and set Microphone to Allow." : "The microphone is blocked. Allow it at the left of the address bar, and check that this browser is allowed under Microphone in the computer's privacy settings.";
  if (e.name === "NotFoundError" || e.name === "OverconstrainedError") return "I can't find a microphone on this device.";
  if (e.name === "NotReadableError" || e.name === "AbortError") return "Another app is using the microphone. Close it and try again.";
  return `The microphone didn't start (${e.message}).`;
}

// listenFor decides when someone has finished: speech is what stands out from
// the room's own noise, so a fan or a quiet voice doesn't fool it.
export function listenFor({ pause = 0, most = 180000, wait = 10000 } = {}) {
  let room = 0.006, spoke = 0, first = 0, any = false;
  return (rms, now) => {
    first ||= now;
    if (rms > 0) any = true;
    room = rms < room ? Math.max(0.0008, room * 0.8 + rms * 0.2) : Math.min(0.05, room * 1.012);
    if (rms > Math.max(0.006, room * 2.6)) spoke = now;
    const done = now - first > most || (pause > 0 && any && (spoke ? now - spoke > pause : now - first > wait));
    return { done, spoke: !!spoke, any };
  };
}

let ear = null; // one listening context for the page, woken by a tap
// recorder starts the microphone; call it straight from a tap. Returns
// {stop() → Blob|null, cancel()}. With pause set, onQuiet({spoke, any}) is
// called after that many quiet milliseconds, or when nothing was said. any is
// false if the device gives us no sound to judge by; the recording may still
// be good, so it's up to the person to say when they're done.
export async function recorder({ pause = 0, most = 180000, onLevel = () => {}, onQuiet = () => {} } = {}) {
  if (!canRecord) throw new Error(noMic);
  // Before anything is waited for, or Safari doesn't count it as the tap's.
  ear ||= new Ctx();
  const awake = ear.state === "running" ? null : ear.resume().catch(() => {});
  if (navigator.audioSession) navigator.audioSession.type = "auto";
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) { throw new Error(whyNoMic(e)); }
  if (ear.state !== "running") await Promise.race([Promise.all([awake, ear.resume().catch(() => {})]), new Promise((ok) => setTimeout(ok, 600))]);

  // Two recordings of the same thing: the sound itself as it's heard, and the
  // browser's own recorder in case the first hears nothing.
  const heard = [], bits = [], judge = listenFor({ pause, most }), began = performance.now();
  let rec = null, over = false, state = { any: false };
  try { rec = new MediaRecorder(stream); rec.ondataavailable = (e) => e.data.size && bits.push(e.data); rec.start(500); } catch { rec = null; }
  const from = ear.createMediaStreamSource(stream), node = ear.createScriptProcessor(2048, 1, 1), mute = ear.createGain();
  mute.gain.value = 0;
  let rms = 0;
  node.onaudioprocess = (e) => {
    if (over) return;
    const d = new Float32Array(e.inputBuffer.getChannelData(0));
    heard.push(d);
    rms = Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
  };
  // Browsers only run what leads to the loudspeaker, so it does, silently.
  from.connect(node); node.connect(mute); mute.connect(ear.destination);
  const timer = setInterval(() => {
    state = judge(rms, performance.now());
    onLevel(Math.min(1, rms * 12));
    if (state.done) { clearInterval(timer); onQuiet(state); }
  }, 60);
  const end = async () => {
    if (over) return null;
    over = true;
    clearInterval(timer);
    if (rec && rec.state !== "inactive") await new Promise((ok) => { rec.onstop = ok; rec.stop(); setTimeout(ok, 1500); });
    for (const n of [from, node, mute]) n.disconnect();
    stream.getTracks().forEach((t) => t.stop());
    const long = (performance.now() - began) / 1000, n = heard.reduce((s, d) => s + d.length, 0);
    if (state.any && n / ear.sampleRate > long * 0.6) {
      const all = new Float32Array(n);
      let at = 0;
      for (const d of heard) { all.set(d, at); at += d.length; }
      return wav(all, ear.sampleRate);
    }
    return bits.length ? new Blob(bits, { type: rec.mimeType }) : null;
  };
  return { stop: end, cancel: () => { end(); } };
}
