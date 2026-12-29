// An engine, one bang at a time. Every cylinder fires in its real order at the
// real speed; each bang rings down the exhaust pipes and is heard with the
// intake's breath, the turbo, the gears and, on a trailing throttle, the pops.

const TAU = Math.PI * 2;

// When each cylinder fires (share of two turns) and which bank it's on.
function firing(o) {
  if (o.cyl === 2) return [[0, 0], [0.5, 0]];
  if (o.cyl === 4) return [0, 1, 2, 3].map((i) => [i / 4 + (i % 2) * 0.004, 0]);
  if (o.cyl === 6) return [0, 1, 2, 3, 4, 5].map((i) => [i / 6 + (o.boxer ? (i % 2) * 0.012 : 0), i % 2]);
  if (o.cyl === 12) return Array.from({ length: 12 }, (_, i) => [i / 12, i % 2]);
  // V8s: a cross-plane crank fires unevenly on each side, which is the burble.
  const bank = o.flat > 0.8 ? [0, 1, 0, 1, 0, 1, 0, 1] : [0, 1, 1, 0, 1, 0, 0, 1];
  return bank.map((b, i) => [i / 8, b]);
}

class Pipe { // a delay with a dull, upside-down echo
  constructor(n) { this.b = new Float32Array(4096); this.i = 0; this.n = n; this.l = 0; }
  run(x, fb, damp) {
    const r = this.i - this.n, a = Math.floor(r), f = r - a, b = this.b, y = b[a & 4095] * (1 - f) + b[(a + 1) & 4095] * f;
    this.l += (y - this.l) * damp; const out = x - this.l * fb; b[this.i & 4095] = out; this.i++; return out;
  }
}

class Engine extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "rpm", defaultValue: 900, automationRate: "k-rate" }, { name: "load", defaultValue: 0, automationRate: "k-rate" },
      { name: "boost", defaultValue: 0, automationRate: "k-rate" }, { name: "speed", defaultValue: 0, automationRate: "k-rate" }, { name: "on", defaultValue: 1, automationRate: "k-rate" },
    ];
  }
  constructor(opt) {
    super();
    const o = (this.o = { cyl: 4, turbo: 0, whine: 0, deep: 0.4, rasp: 0.5, red: 7000, ...opt.processorOptions });
    this.f = o.ev ? [] : firing(o); this.ph = 0; this.rpm = 900; this.load = 0; this.w = new Float32Array(this.f.length).map(() => 1);
    this.str = this.f.map((_, i) => 1 + Math.sin(i * 7.3) * (o.cyl > 8 ? 0.05 : 0.11)); // no two cylinders quite alike
    const k = sampleRate / 48000, L = 60 + o.deep * 150;
    this.p1 = new Pipe(L * k); this.p2 = new Pipe(L * 1.27 * k); this.p3 = new Pipe((L * 2.6 + 90) * k);
    this.lp = 0; this.lp2 = 0; this.hp = 0; this.hx = 0; this.n1 = 0; this.n2 = 0; this.bp = [0, 0]; this.pop = 0; this.popT = 0; this.bov = 0; this.a = new Float64Array(12); this.sp = 0; this.bo = 0; this.k = k; this.gate = 0; this.last = 0; this.seed = 1; this.jit = 0;
    this.port.onmessage = (e) => { if (e.data === "stop") this.dead = true; };
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 1073741823.5 - 1; }
  process(_, outs, P) {
    if (this.dead) return false;
    const L = outs[0][0], R = outs[0][1] || L, n = L.length, o = this.o, sr = sampleRate, F = this.f, a = this.a;
    const tR = P.rpm[0], tL = P.load[0], tB = P.boost[0], tS = P.speed[0], on = P.on[0];
    // Lifting off the throttle: blow-off valve, then crackle as unburnt fuel lights.
    if (this.last - tL > 0.35) { if (o.turbo && !o.whine && this.bo > 0.45) this.bov = 1; if (tR > o.red * 0.55 && !o.ev) this.popT = 0.5 + o.rasp * 0.7; }
    this.last += (tL - this.last) * 0.25;
    for (let i = 0; i < n; i++) {
      this.rpm += (tR - this.rpm) * 0.0016; this.load += (tL - this.load) * 0.003; this.bo += (tB - this.bo) * 0.0004; this.sp += (tS - this.sp) * 0.0008; this.gate += (on - this.gate) * 0.0005;
      const rpm = this.rpm, ld = this.load, hz = rpm / 60, x = Math.min(1.1, rpm / o.red), N = this.rnd(); let l = 0, r = 0;
      if (o.ev) {
        // Motors sing in steps tied to their speed, over the whirr of one big gear.
        const w = rpm / 60, amp = (0.12 + ld * 0.5) * Math.min(1, w / 14);
        a[0] += (w * 4) / sr; a[1] += (w * 12.06) / sr; a[2] += (w * 9.3) / sr; a[3] += (w * 24.1) / sr; a[4] += (w * 1.0) / sr;
        const q = Math.sin(a[0] * TAU) * 0.30 + Math.sin(a[1] * TAU) * 0.20 * (0.5 + ld) + Math.sin(a[2] * TAU + Math.sin(a[4] * TAU) * 0.6) * 0.26 + Math.sin(a[3] * TAU) * 0.07 * ld;
        this.n1 += (N - this.n1) * 0.12; l = r = q * amp * (1.1 - x * 0.45) + this.n1 * 0.05 * x;
      } else {
        this.jit += (N - this.jit) * 0.002; this.ph += (hz * 0.5 * (1 + this.jit * 0.12)) / sr; if (this.ph >= 1) this.ph -= 1;
        // Bangs. Short and hard with the throttle open, soft and hollow without.
        const wid = (0.55 - 0.18 * ld) / F.length + 0.02 * (1 - x), hard = 0.42 + 0.58 * ld; let b0 = 0, b1 = 0;
        for (let c = 0; c < F.length; c++) {
          let d = this.ph - F[c][0]; if (d < 0) d += 1; if (d >= wid * 2.6) continue;
          const u = d / wid, e = u < 0.16 ? u / 0.16 : Math.exp(-(u - 0.16) * 2.9), v = e * this.str[c] * (1 + N * (0.16 + 0.4 * ld * o.rasp)) - 0.12 * (u > 1 ? 1 : 0);
          if (F[c][1]) b1 += v; else b0 += v;
        }
        // Overrun pops.
        if (this.popT > 0) { this.popT -= 1 / sr; if (this.rnd() > 1 - 0.0009 * o.rasp * (0.4 + x)) this.pop = 0.8 + this.rnd() * 0.6; }
        this.pop *= 0.9972; const pop = this.pop * N * 1.6;
        const fb = 0.5 + 0.16 * o.deep, dm = 0.22 + 0.36 * o.rasp + 0.2 * ld * x;
        let y0 = this.p1.run(b0 * hard + pop, fb, Math.min(0.95, dm)), y1 = this.p2.run(b1 * hard + (F.length > 4 ? 0 : b0 * hard * 0.6) + pop * 0.7, fb, Math.min(0.95, dm));
        const mix = this.p3.run((y0 + y1) * 0.5, 0.32, 0.3);
        // Bite: more overtones as it's pushed.
        const drive = ( 1.5 + 0.9 * ld * (0.4 + 0.6 * o.rasp) + x * 0.35 ) * Math.sqrt( 6 / ( 3 + F.length ) ); y0 = Math.tanh((y0 * 0.75 + mix * 0.45) * drive); y1 = Math.tanh((y1 * 0.75 + mix * 0.45) * drive);
        this.lp += (y0 - this.lp) * (0.09 + 0.36 * o.rasp * (0.35 + 0.65 * x) + 0.2 * ld); this.lp2 += (y1 - this.lp2) * (0.09 + 0.36 * o.rasp * (0.35 + 0.65 * x) + 0.2 * ld);
        // Intake: breath pulled through a throat, following the bangs.
        const f = 0.02 + 0.075 * x * (0.6 + o.rasp * 0.6), q = N * (0.35 + b0 + b1); this.bp[0] += f * this.bp[1]; this.bp[1] += f * (q - this.bp[0] - this.bp[1] * 0.32); const intake = this.bp[1] * ld * (0.22 + 0.42 * x);
        const lvl = (0.52 + 0.3 * ld + 0.3 * x) * (F.length < 6 ? 0.68 : 1); l = this.lp * lvl + intake * 0.5; r = this.lp2 * lvl + intake * 0.5;
        // An octave of weight below for big engines.
        a[5] += (hz * 0.5 * F.length * 0.5) / sr; const sub = Math.sin(a[5] * TAU) * 0.2 * o.deep * (0.4 + ld * 0.6) * (1.1 - x * 0.7); l += sub; r += sub;
        if (o.turbo && !o.whine) { a[6] += (1900 + this.bo * 5200 + x * 1500) / sr; const w = Math.sin(a[6] * TAU) * 0.016 * o.turbo * this.bo * (0.3 + ld); this.n2 += (N - this.n2) * 0.5; const hiss = (N - this.n2) * 0.03 * o.turbo * this.bo * ld; l += w + hiss; r += w - hiss; }
        if (this.bov > 0.002) { this.bov *= 0.99984; a[7] += (900 + this.bov * 1700) / sr; const fl = 0.6 + 0.4 * Math.sin(a[7] * 0.02 * TAU); const h = (N - this.n1) * 0.16 * this.bov * fl * o.turbo; this.n1 += (N - this.n1) * 0.35; l += h; r += h * 0.9; }
        if (o.whine) { a[8] += (hz * 11.4) / sr; a[9] += (hz * 22.9) / sr; const w = (Math.sin(a[8] * TAU) * 0.055 + Math.sin(a[9] * TAU) * 0.03) * o.whine * (0.25 + ld * 0.75) * x; l += w; r += w; }
      }
      // Straight-cut-ish gears, faint, with road speed.
      a[10] += (this.sp * 21) / sr; const gw = Math.sin(a[10] * TAU + Math.sin(a[10] * 0.5 * TAU)) * 0.007 * Math.min(1, this.sp / 30) * (0.4 + ld); l += gw; r += gw;
      const m = (l + r) * 0.5, h = m - this.hx + 0.9965 * this.hp; this.hx = m; this.hp = h; const dc = h - m;
      L[i] = (l + dc) * this.gate * 0.62; R[i] = (r + dc) * this.gate * 0.62;
    }
    for (let j = 0; j < 12; j++) if (a[j] > 1e6) a[j] -= 1e6;
    return true;
  }
}
registerProcessor("engine", Engine);
