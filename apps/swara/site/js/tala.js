// The beat behind a bhajan: a small hand drum tuned to Sa, and the little
// brass cymbals. Made here, sample by sample.

// Each pattern is one bar in half beats: G deep and open, D both hands,
// N ringing rim, T light tap, k flat slap, . nothing. Cymbals: o open, x shut.
export const TALAS = {
  3: { name: "Three beats", drum: "D T N G T N", bells: "o . x . x ." },
  4: { name: "Four beats (Keherwa)", drum: "D T N T k N G N", bells: "o . x . o . x ." },
  6: { name: "Six beats (Rupaka)", drum: "D . N T G . N T N T k T", bells: "o . x . o . x . x . x ." },
  7: { name: "Seven beats (Triputa)", drum: "D . N T k T G . N T G T N k", bells: "o . x . x . o . x . o . x ." },
};

const HITS = {
  G: { secs: 0.5, low: 1, ring: 0 }, D: { secs: 0.55, low: 1, ring: 0.8 }, N: { secs: 0.4, low: 0, ring: 1 }, T: { secs: 0.12, low: 0, ring: 0.35 }, k: { secs: 0.09, low: 0, ring: 0, slap: 1 },
  o: { secs: 1.1, bell: 1 }, x: { secs: 0.16, bell: 0.8 },
};

function hit(c, kind, sa) {
  const h = HITS[kind], rate = 24000, n = Math.round(rate * h.secs), b = c.createBuffer(1, n, rate), d = b.getChannelData(0);
  // The ringing skin is tuned to Sa, wherever that falls near middle C.
  const hz = 440 * 2 ** ((60 + (((Math.round(sa) % 12) + 12) % 12) - (sa % 12 > 6 ? 12 : 0) - 69) / 12);
  let low = 0, was = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, end = Math.min(1, (n - i) / 400);
    let v = 0;
    if (h.low) {
      // The deep side bends down as the heel of the hand leaves it.
      low += (2 * Math.PI * (74 + 46 * Math.exp(-t * 14))) / rate;
      v += 0.8 * Math.sin(low) * Math.exp(-t * 7) * Math.min(1, t / 0.004);
    }
    if (h.ring) v += h.ring * 0.42 * [1, 2, 3, 4.02].reduce((s, k, j) => s + (Math.sin(2 * Math.PI * hz * k * t) * Math.exp(-t * (9 + j * 7))) / (1 + j * 0.7), 0) * Math.min(1, t / 0.001);
    const noise = Math.random() * 2 - 1;
    if (h.slap || h.ring) { const hp = noise - was; v += hp * (h.slap ? 0.3 : 0.12) * Math.exp(-t * (h.slap ? 70 : 220)); }
    was = noise;
    if (h.bell) v += h.bell * 0.16 * [2637, 5510, 7130, 8840].reduce((s, f, j) => s + (Math.sin(2 * Math.PI * f * t) + Math.sin(2 * Math.PI * (f + 7) * t)) * Math.exp(-t * ((kind === "x" ? 34 : 4.5) + j * 3)) / (1 + j), 0) * Math.min(1, t / 0.001);
    d[i] = v * end;
  }
  return b;
}

export class Tala {
  constructor(sound) { this.sound = sound; this.made = {}; this.live = new Set(); }

  strike(kind, at, sa, loud = 1) {
    const c = this.sound.ctx, id = `${kind}/${HITS[kind].bell ? 0 : sa}`;
    const src = c.createBufferSource(), g = c.createGain();
    src.buffer = this.made[id] ||= hit(c, kind, sa);
    g.gain.value = loud;
    src.connect(g).connect(this.sound.dry);
    src.start(at);
    this.live.add(src);
    src.onended = () => this.live.delete(src);
  }

  // half plays what falls on one half beat: k counts them from the downbeat.
  half(bar, k, at, sa, loud = 0.4) {
    const p = TALAS[bar], i = ((k % (bar * 2)) + bar * 2) % (bar * 2);
    const d = p.drum.split(" ")[i], b = p.bells.split(" ")[i];
    // Nobody's hands are a machine's.
    if (d !== ".") this.strike(d, at + Math.random() * 0.006, sa, loud * (i % 2 ? 0.6 : 1) * (0.9 + Math.random() * 0.15));
    if (b !== ".") this.strike(b, at, sa, loud * 0.55);
  }

  stop() { for (const s of this.live) try { s.stop(); } catch { /* ended */ } this.live.clear(); }
}
