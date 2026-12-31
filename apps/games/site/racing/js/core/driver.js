// Computer drivers. They drive the same cars by the same physics, looking down
// the racing line and braking for what's coming.

import { rng } from "./track.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// Steering request for a point ahead, expressed as a fraction of wheel travel.
export function steerToward(c, point) {
  const S = c.S, sp = c.speed, m = c.m, x = point.x - c.p[0], z = point.z - c.p[2];
  const fwd = x * m[2] + z * m[8], left = x * m[0] + z * m[6];
  const ld = Math.max(3, Math.hypot(fwd, left)), kap = 2 * left / (ld * ld);
  const mug = S.mu * 9.81 * c.grip + (S.df * sp * sp) / S.kg;
  const max = Math.min(0.61, Math.atan((S.L * mug * 1.05) / Math.max(4, sp * sp)) + S.alpha * 0.98);
  const need = fwd < 0 ? Math.sign(left) * max : Math.atan(S.L * kap * 1.04) + S.alpha * 0.75 * clamp((kap * sp * sp) / mug, -1, 1);
  return clamp(-need / max, -1, 1);
}

export const DRIVERS = ["Mika", "Priya", "Stefan", "Aiko", "Lorenzo", "Ingrid", "Arjun", "Carmen", "Yuki", "Karthik", "Elise", "Tomás", "Freya", "Dev"];

// How fast this car can take every part of the road.
export function pace(T, S, skill = 1) {
  const n = T.n, ds = T.ds, x = new Float32Array(n), z = new Float32Array(n), v = new Float32Array(n);
  for (let i = 0; i < n; i++) { const o = T.line[i] * 0.86; x[i] = T.x[i] - T.tz[i] * o; z[i] = T.z[i] + T.tx[i] * o; }
  const k = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = T.idx(i - 3), b = T.idx(i + 3);
    const ux = x[i] - x[a], uz = z[i] - z[a], wx = x[b] - x[i], wz = z[b] - z[i];
    k[i] = Math.abs(Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz)) / Math.max(1, (Math.hypot(ux, uz) + Math.hypot(wx, wz)) / 2);
  }
  const mu = S.mu * (T.wet?.mu ?? 1) * (0.8 + 0.12 * skill), top = (S.vmax / 3.6) * 0.985;
  for (let i = 0; i < n; i++) {
    let kk = 0; for (let j = -2; j <= 2; j++) kk = Math.max(kk, k[T.idx(i + j)] * (j ? 0.93 : 1));
    // Crests take weight off the tyres.
    const a = T.idx(i - 4), b = T.idx(i + 4), crest = (T.y[a] + T.y[b] - 2 * T.y[i]) / (4 * ds) ** 2;
    const inside = Math.max(0.05, kk * S.kg - mu * S.df * 0.9 + mu * Math.max(0, -crest) * S.kg * 0.6);
    v[i] = Math.min(top, Math.sqrt((mu * (kk > 0.035 ? 0.9 : 1) * 9.81 * S.kg) / inside));
    if (T.half[i] < 4.2) v[i] *= 0.97;
  }
  for (let r = 0; r < (T.loop ? 2 : 1); r++) for (let i = n - 1; i >= 0; i--) {
    const j = T.idx(i + 1); if (j === i) continue;
    const g = (T.y[j] - T.y[i]) / ds, dec = Math.max(2, (mu * 0.74 + g) * 9.81);
    v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * dec * ds));
  }
  return v;
}

export class Driver {
  constructor(car, track, skill, seed = 1) {
    this.car = car; this.T = track; this.skill = skill;
    this.v = pace(track, car.S, skill);
    this.r = rng(seed); this.off = 0; this.want = 0; this.stuck = 0; this.back = 0; this.mood = 1; this.t = 0; this.o = {};
    this.lazy = this.r() * 0.6;
  }

  // Called 60 times a second. cars: everyone; lead: metres ahead of the person
  // being raced (negative when behind), to keep races close.
  update(dt, cars, lead = 0) {
    const c = this.car, T = this.T, l = c.loc, sp = c.speed, o = this.o;
    if (l.s === undefined) return;
    this.t += dt;
    if (this.t > 4) { this.t = 0; this.mood = 0.975 + this.r() * 0.035; this.lazy = (this.r() - 0.5) * 0.8; }
    const s = l.s, look = 4.5 + sp * 0.36;
    // Round slower cars.
    let want = this.lazy * 0.5, slow = 1e9;
    for (const d of cars) {
      if (d === c || d.loc?.s === undefined) continue;
      let gap = d.loc.s - s; if (T.loop) { const L = T.length; gap = ((gap + L * 1.5) % L) - L / 2; }
      if (gap > 1 && gap < 9 + sp * 0.8) {
        const side = d.loc.lat - l.lat, closing = sp - d.speed;
        if (Math.abs(side) < 2.3 && (closing > -1 || gap < 9)) {
          const room = T.half[l.i] - 1.1, right = room - d.loc.lat, left = room + d.loc.lat;
          want = d.loc.lat + (right > left ? 2.5 : -2.5);
          if (gap < 6.5 + Math.max(0, closing) * 0.55 && Math.abs(side) < 1.9) slow = Math.min(slow, d.speed - 0.5);
        }
      } else if (Math.abs(gap) < 4.6 && Math.abs(d.loc.lat - l.lat) < 2.6) want = l.lat + (d.loc.lat > l.lat ? -1.2 : 1.2);
    }
    this.want = want;
    const near = want !== this.lazy * 0.5;
    this.off += clamp((near ? 1 : 0) - this.off, -dt * 0.8, dt * 2.5);
    const u = T.at(s + look), i = u.i, lineLat = T.line[i] * 0.86, lim = u.half - 1.15;
    const lat = clamp(lineLat + (clamp(want, -lim, lim) - lineLat) * this.off + (near ? 0 : this.lazy * 0.4), -lim, lim);
    c.in.steer = steerToward(c, T.at(s + look, lat, o));
    // Speed: the lowest limit just ahead.
    let v = 1e9; for (let k = 0; k <= 3; k++) v = Math.min(v, this.v[T.idx(l.i + Math.round((sp * 0.09 * k) / T.ds))]);
    const catchUp = clamp(1 - lead / 1400, 0.93, 1.05);
    v = Math.min(v * this.mood * catchUp, slow);
    if (Math.abs(l.lat) > l.half) v = Math.min(v, 17);
    const e = v - sp;
    c.in.gas = e > 0 ? clamp(e * 0.55 + 0.25, 0, 1) : 0;
    c.in.brake = e < -0.6 ? clamp(-e * 0.3, 0, 1) : 0;
    c.in.hand = 0;
    // Stuck? Back up, then try again.
    if (!c.frozen && sp < 1.2 && this.back <= 0) { if ((this.stuck += dt) > 1.6) { this.back = 1.5; this.stuck = 0; this.fails = (this.fails || 0) + 1; } } else if (sp > 6) { this.stuck = 0; this.fails = 0; }
    if (this.back > 0) {
      this.back -= dt;
      if (this.back > 0) {
        c.gear = -1;
        c.in.gas = 0.8;
        c.in.brake = 0;
        c.in.steer *= -1;
      } else c.gear = 1;
    }
    c.lost = (this.fails || 0) > 2 || l.d > 45;
  }
}
