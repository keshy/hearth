// Synthesises every sound effect at startup so the game ships without audio assets. Each function
// returns a Clip ({ name, data: Float32Array, rate }); AudioDirector turns them into AudioBuffers.

const Rate = 44100;

// Deterministic like the C# System.Random(7): same sounds every run.
let seed = 7;
function rnd() {
  seed = (seed + 0x6D2B79F5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const Noise = () => rnd() * 2 - 1;
const { sin, exp, PI, max, abs, ceil } = Math;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const TAU = 2 * PI;

function make(name, seconds, f, gain = 1) {
  const n = ceil(seconds * Rate);
  const data = new Float32Array(n);
  let peak = 1e-4;
  for (let i = 0; i < n; i++) {
    data[i] = f(i / Rate);
    peak = max(peak, abs(data[i]));
  }
  const norm = gain / peak;
  for (let i = 0; i < n; i++) data[i] *= norm;
  return { name, data, rate: Rate };
}

function normalize(data, gain) {
  let peak = 1e-4;
  for (let i = 0; i < data.length; i++) peak = max(peak, abs(data[i]));
  for (let i = 0; i < data.length; i++) data[i] *= gain / peak;
  return data;
}

/** Crossfades the tail into the head so a buffer loops without a click. */
function loopable(data, fade) {
  const n = data.length;
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    data[i] = data[i] * k + data[n - fade + i] * (1 - k);
  }
  return data.slice(0, n - fade);
}

/** Two-pole resonant band-pass (RBJ biquad), for formants and crowd bands. */
class BandPass {
  constructor(freq, q) { this.set(freq, q); this.x1 = this.x2 = this.y1 = this.y2 = 0; }
  set(freq, q) {
    const w = TAU * freq / Rate, alpha = sin(w) / (2 * q), a0 = 1 + alpha;
    this.b0 = alpha / a0; this.b2 = -alpha / a0; this.a1 = -2 * Math.cos(w) / a0; this.a2 = (1 - alpha) / a0;
  }
  step(x) {
    const y = this.b0 * x + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

export const SfxSynth = {
  Rate,

  batCrack(pitch = 1) {
    let lp = 0;
    return make("BatCrack", 0.35, (t) => {
      const click = Noise() * exp(-t / 0.006);
      lp += (Noise() - lp) * 0.3;
      const body = (sin(TAU * 1180 * pitch * t) * 0.6 + sin(TAU * 2370 * pitch * t) * 0.3
        + sin(TAU * 640 * pitch * t) * 0.4) * exp(-t / 0.045);
      return click * 0.9 + body + lp * 0.2 * exp(-t / 0.02);
    }, 0.95);
  },

  batThud() {
    return make("BatThud", 0.22, (t) =>
      (sin(TAU * 520 * t) * 0.7 + sin(TAU * 880 * t) * 0.3) * exp(-t / 0.03) + Noise() * 0.5 * exp(-t / 0.004), 0.7);
  },

  edge() {
    return make("Edge", 0.18, (t) => sin(TAU * 2900 * t) * exp(-t / 0.018) + Noise() * 0.6 * exp(-t / 0.003), 0.6);
  },

  bounce() {
    let lp = 0;
    return make("Bounce", 0.2, (t) => {
      lp += (Noise() - lp) * 0.08;
      return sin(TAU * 140 * t) * exp(-t / 0.035) + lp * 2.5 * exp(-t / 0.015);
    }, 0.45);
  },

  pad() {
    let lp = 0;
    return make("Pad", 0.25, (t) => {
      lp += (Noise() - lp) * 0.05;
      return sin(TAU * 190 * t) * exp(-t / 0.05) + lp * 3 * exp(-t / 0.03);
    }, 0.6);
  },

  stumps() {
    const hits = [0, 0.035, 0.07, 0.12, 0.19];
    const freqs = [1250, 980, 1420, 1100, 1600];
    return make("Stumps", 0.5, (t) => {
      let s = 0;
      for (let i = 0; i < hits.length; i++) {
        const u = t - hits[i];
        if (u < 0) continue;
        s += sin(TAU * freqs[i] * u) * exp(-u / 0.03) * (1 - i * 0.15);
      }
      return s + Noise() * 0.3 * exp(-t / 0.01);
    }, 0.8);
  },

  gloveCatch() {
    return make("Glove", 0.15, (t) => Noise() * exp(-t / 0.008) + sin(TAU * 300 * t) * exp(-t / 0.03), 0.6);
  },

  whoosh() {
    let lp = 0, hp = 0;
    return make("Whoosh", 0.25, (t) => {
      const n = Noise();
      lp += (n - lp) * 0.25;
      hp = lp - hp * 0.6;
      const env = sin(clamp01(t / 0.25) * PI);
      return hp * env * env;
    }, 0.35);
  },

  /** Seamless crowd bed: band-limited noise with a slow murmur. */
  crowdLoop(seconds = 8) {
    let lp1 = 0, lp2 = 0;
    const n = ceil(seconds * Rate);
    const data = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / Rate;
      lp1 += (Noise() - lp1) * 0.06;
      lp2 += (lp1 - lp2) * 0.2;
      const murmur = 0.75 + 0.15 * sin(TAU * t * 0.5) + 0.1 * sin(TAU * t * 1.37);
      data[i] = lp2 * murmur;
    }
    return { name: "CrowdLoop", data: normalize(loopable(data, Rate / 2), 0.5), rate: Rate };
  },

  /** Web extra: a babble of individual voices (band-passed noise gated into syllables) to layer over the bed. */
  crowdChatter(seconds = 9, voices = 14) {
    const n = ceil(seconds * Rate);
    const data = new Float32Array(n);
    for (let v = 0; v < voices; v++) {
      const bp = new BandPass(350 + rnd() * 900, 3 + rnd() * 4);
      const rate = 3 + rnd() * 3.5, phase = rnd() * TAU, amp = 0.4 + rnd() * 0.6;
      let gate = 0, pauseUntil = 0;
      for (let i = 0; i < n; i++) {
        const t = i / Rate;
        if (t > pauseUntil && rnd() < 0.6 / Rate) pauseUntil = t + 0.4 + rnd() * 1.2;
        const talking = t > pauseUntil ? max(0, sin(TAU * rate * t + phase)) : 0;
        gate += (talking - gate) * 0.004;
        data[i] += bp.step(Noise()) * gate * amp;
      }
    }
    return { name: "CrowdChatter", data: normalize(loopable(data, Rate / 2), 0.5), rate: Rate };
  },

  cheer(seconds = 3.5) {
    let lp = 0, lp2 = 0;
    return make("Cheer", seconds, (t) => {
      lp += (Noise() - lp) * 0.22;
      lp2 += (lp - lp2) * 0.5;
      const env = clamp01(t / 0.25) * exp(-max(0, t - 0.6) / 1.2);
      let voices = 0;
      for (let v = 0; v < 6; v++) voices += sin(TAU * (380 + v * 47) * t + v) * 0.04;
      return (lp2 + voices * (0.6 + 0.4 * sin(t * 13))) * env;
    }, 0.9);
  },

  applause(seconds = 3) {
    const n = ceil(seconds * Rate);
    const data = new Float32Array(n);
    const claps = Math.floor(seconds * 260);
    for (let c = 0; c < claps; c++) {
      const start = Math.floor(rnd() * (n - 800));
      const amp = 0.3 + rnd() * 0.7;
      const env = exp(-(start / Rate) / (seconds * 0.6));
      for (let i = 0; i < 700; i++) data[start + i] += Noise() * amp * env * exp(-i / 90);
    }
    return { name: "Applause", data: normalize(data, 0.7), rate: Rate };
  },

  /** A crowd "ooh" for near misses and beaten edges. */
  ooh(seconds = 1.6) {
    const phases = [], freqs = [];
    for (let v = 0; v < 24; v++) { freqs[v] = 150 + rnd() * 140; phases[v] = rnd() * 6; }
    let lp = 0;
    return make("Ooh", seconds, (t) => {
      let s = 0;
      const glide = 1 + 0.25 * clamp01(t / 0.5) - 0.35 * clamp01((t - 0.6) / 1);
      for (let v = 0; v < 24; v++) {
        const ph = TAU * freqs[v] * glide * t + phases[v];
        s += sin(ph) + 0.4 * sin(2 * ph) + 0.2 * sin(3 * ph);
      }
      lp += (s - lp) * 0.15;
      const env = clamp01(t / 0.15) * exp(-max(0, t - 0.4) / 0.5);
      return lp * env;
    }, 0.6);
  },

  /** Web extra: fielders and crowd going up for an appeal ("Howzat!"): a rising, opening vowel. */
  appeal(seconds = 1.5) {
    const N = 18, freqs = [], phases = [];
    for (let v = 0; v < N; v++) { freqs[v] = 170 + rnd() * 160; phases[v] = rnd() * TAU; }
    const f1 = new BandPass(600, 5), f2 = new BandPass(1100, 6);
    return make("Appeal", seconds, (t) => {
      const glide = 1 + 0.35 * clamp01(t / 0.35) - 0.2 * clamp01((t - 0.7) / 0.8);
      let saw = 0;
      for (let v = 0; v < N; v++) {
        const x = (freqs[v] * glide * t + phases[v] / TAU) % 1;
        saw += 2 * x - 1;
      }
      // "how" (o) opening to "zat" (a).
      const k = clamp01((t - 0.15) / 0.3);
      if ((t * Rate) % 64 < 1) { f1.set(450 + 300 * k, 5); f2.set(800 + 450 * k, 6); }
      const env = clamp01(t / 0.08) * exp(-max(0, t - 0.45) / 0.35);
      return (f1.step(saw) + 0.7 * f2.step(saw) + Noise() * 0.15) * env;
    }, 0.8);
  },

  /** Web extra: a terrace chant — three sung syllables and claps, twice. */
  chant() {
    const N = 16, freqs = [], phases = [];
    for (let v = 0; v < N; v++) { freqs[v] = 190 + rnd() * 50; phases[v] = rnd(); }
    const beat = 0.42;
    // Syllable start (beats), length (beats), formants, pitch multiplier.
    const syl = [[0, 0.8, 300, 2300, 1], [1, 0.8, 300, 2300, 1], [2, 1.6, 750, 1200, 1.12]];
    const f1 = new BandPass(500, 5), f2 = new BandPass(1500, 7);
    const bar = 4 * beat, bars = 2;
    return make("Chant", bar * bars + 0.6, (t) => {
      const tb = t % bar, b = tb / beat;
      let s = 0;
      const cur = t < bar * bars ? syl.find((x) => b >= x[0] && b < x[0] + x[1]) : null;
      if (cur) {
        const u = (b - cur[0]) / cur[1];
        const env = clamp01(u / 0.12) * clamp01((1 - u) / 0.25);
        let saw = 0;
        for (let v = 0; v < N; v++) saw += 2 * ((freqs[v] * cur[4] * t + phases[v]) % 1) - 1;
        if ((t * Rate) % 128 < 1) { f1.set(cur[2], 5); f2.set(cur[3], 7); }
        s += (f1.step(saw) + 0.5 * f2.step(saw)) * env;
      } else {
        f1.step(0); f2.step(0);
      }
      // Claps on beat 4 and its off-beat.
      for (const cb of [3, 3.5]) {
        const u = tb - cb * beat;
        if (u >= 0 && u < 0.08 && t < bar * bars) s += Noise() * exp(-u / 0.012) * 6;
      }
      return s;
    }, 0.7);
  },

  uiClick() {
    return make("Click", 0.05, (t) => sin(TAU * 1800 * t) * exp(-t / 0.008), 0.3);
  },
};
