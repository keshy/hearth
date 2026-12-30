// Hearing: how high a sound is, many times a second. This is the McLeod
// pitch method: compare the sound with itself a little later, and the delay
// at which it matches best is one cycle long.

const MIN_HZ = 75, MAX_HZ = 1300;

// detect returns {hz, clarity, rms} for a stretch of sound, hz null when
// there's no clear note in it.
export function detect(buf, rate) {
  const n = buf.length;
  let power = 0;
  for (let i = 0; i < n; i++) power += buf[i] * buf[i];
  const rms = Math.sqrt(power / n);
  if (rms < 0.004) return { hz: null, clarity: 0, rms };
  const from = Math.max(2, Math.floor(rate / MAX_HZ)), to = Math.min(Math.floor(n * 0.6), Math.ceil(rate / MIN_HZ));
  const nsdf = new Float32Array(to + 1);
  // m is the energy of the two stretches being compared.
  let m = 2 * power;
  for (let lag = 1; lag <= to; lag++) {
    m -= buf[lag - 1] * buf[lag - 1] + buf[n - lag] * buf[n - lag];
    if (lag < from - 1) continue;
    let ac = 0;
    for (let i = 0, e = n - lag; i < e; i++) ac += buf[i] * buf[i + lag];
    nsdf[lag] = m > 0 ? (2 * ac) / m : 0;
  }
  // The best point of each hump, after the curve first goes below zero.
  const peaks = [];
  let lag = from;
  while (lag < to && nsdf[lag] > 0) lag++;
  let best = -1;
  for (; lag < to; lag++) {
    if (nsdf[lag] <= 0) { if (best > 0) peaks.push(best); best = -1; continue; }
    if (nsdf[lag] >= nsdf[lag - 1] && nsdf[lag] > nsdf[lag + 1] && (best < 0 || nsdf[lag] > nsdf[best])) best = lag;
  }
  if (best > 0) peaks.push(best);
  if (!peaks.length) return { hz: null, clarity: 0, rms };
  const top = Math.max(...peaks.map((p) => nsdf[p]));
  // The first hump nearly as good as the best: later ones are octaves below.
  const p = peaks.find((x) => nsdf[x] >= top * 0.9);
  const a = nsdf[p - 1], b = nsdf[p], c = nsdf[p + 1];
  const bend = a - 2 * b + c;
  const at = bend ? p + (0.5 * (a - c)) / bend : p;
  return { hz: b > 0.8 ? rate / at : null, clarity: b, rms };
}

export const toMidi = (hz) => 69 + 12 * Math.log2(hz / 440);
export const toHz = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Mic listens until stopped, calling onFrame({t, midi, rms}) about 45 times a
// second: t in seconds, midi null between notes. The browser's clean-up for
// phone calls is off, since it mangles music.
export class Mic {
  constructor(ctx) {
    this.ctx = ctx;
    this.onFrame = null;
  }

  async open() {
    if (this.stream) return;
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.an = this.ctx.createAnalyser();
    this.an.fftSize = 2048;
    this.source.connect(this.an);
    this.buf = new Float32Array(2048);
    this.floor = 0.004;
    this.timer = setInterval(() => this.look(), 22);
  }

  look() {
    this.an.getFloatTimeDomainData(this.buf);
    const f = detect(this.buf, this.ctx.sampleRate);
    // The room's own noise: falls quickly, rises slowly.
    this.floor += (f.rms - this.floor) * (f.rms < this.floor ? 0.2 : 0.002);
    this.level = f.rms;
    if (!this.onFrame) return;
    const loud = f.rms > Math.max(0.006, Math.min(0.02, this.floor * 2.2));
    this.onFrame({ t: this.ctx.currentTime, midi: f.hz && loud ? toMidi(f.hz) : null, rms: f.rms, clarity: f.clarity });
  }

  close() {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.source?.disconnect();
    this.stream = null;
  }
}
