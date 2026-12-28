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
  const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext, ctx = new Ctx();
  let heard;
  try { heard = await ctx.decodeAudioData(await blob.arrayBuffer()); } catch { return null; } finally { ctx.close(); }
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

export const canRecord = !!(globalThis.navigator?.mediaDevices?.getUserMedia && globalThis.MediaRecorder);

// recorder starts the microphone. Returns {stop() → Blob|null, cancel()}.
// With pause set, it stops by itself after that many quiet milliseconds.
export async function recorder({ pause = 0, most = 180000, onLevel = () => {}, onQuiet = () => {} } = {}) {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  } catch (e) {
    throw new Error(e.name === "NotAllowedError" ? "The microphone is blocked. Allow it for this page in the browser." : `The microphone didn't start (${e.message}).`);
  }
  const rec = new MediaRecorder(stream), bits = [], began = performance.now();
  rec.ondataavailable = (e) => e.data.size && bits.push(e.data);
  const ctx = new (globalThis.AudioContext || globalThis.webkitAudioContext)(), hear = ctx.createAnalyser(), buf = new Float32Array(1024);
  ctx.createMediaStreamSource(stream).connect(hear);
  let spoke = 0;
  const timer = setInterval(() => {
    hear.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((s, x) => s + x * x, 0) / buf.length), now = performance.now();
    onLevel(Math.min(1, rms * 12));
    if (rms > 0.02) spoke = now;
    if (now - began > most || (pause && ((spoke && now - spoke > pause) || (!spoke && now - began > 9000)))) { clearInterval(timer); onQuiet(!!spoke); }
  }, 80);
  rec.start(500);
  const end = () => new Promise((ok) => {
    clearInterval(timer);
    const done = () => { stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); ok(bits.length ? new Blob(bits, { type: rec.mimeType }) : null); };
    if (rec.state === "inactive") done(); else { rec.onstop = done; rec.stop(); }
  });
  return { stop: end, cancel: () => { end(); } };
}
