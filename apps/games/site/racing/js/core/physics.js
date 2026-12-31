// How a car drives: a rigid body on four sprung wheels, tyres that trade grip
// between turning and pulling, an engine with real torque through real gears.
// Fixed 240 steps a second so it behaves the same on every screen.

import { SURF } from "./track.js";

export const H = 1 / 240;
const G = 9.81, RHO = 1.2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const WHEELS = ["fl", "fr", "rl", "rr"];
export const PANEL = Object.freeze({ front: 0, rear: 1, left: 2, right: 3, roof: 4 });
export const cleanPanels = () => [0, 0, 0, 0, 0];
const collisionWear = (strength) => 0.015 + strength ** 1.4 * 0.95;

// Everything worked out once per car model.
export function carSpec(c, geo) {
  const w = geo.wheels, a = (w.fl[2] - w.rl[2]) / 2;
  const zcg = (2 * c.wf - 1) * a;
  const S = { ...c, a, L: 2 * a, zcg, wheels: WHEELS.map((k) => ({ x: w[k][0], z: w[k][2] - zcg, r: w[k][3] })), lo: geo.lo, hi: geo.hi };
  S.track = (Math.abs(w.fl[0]) + Math.abs(w.rl[0])) ;
  const vm = c.vmax / 3.6, P = c.kw * 1000;
  // Drag that makes the real top speed the real top speed.
  S.cda = Math.min(1.1, Math.max(0.42, (P * 0.885 - 0.0125 * (c.kg * G + c.df * vm * vm) * vm) / (0.5 * RHO * vm ** 3)));
  S.limit = vm * 1.004;
  const r = S.r = c.drive === "awd" ? (S.wheels[0].r + S.wheels[2].r) / 2 : S.wheels[c.drive === "fwd" ? 0 : 2].r;
  // Gears: first tops out at v1, last reaches top speed near peak power.
  const kTop = c.ev ? (c.red * Math.PI / 30) * r / (vm * 1.02) : ((lerp(c.rpmP, c.red, 0.55) * Math.PI) / 30) * r / vm;
  const k1 = ((c.red * Math.PI) / 30) * r / (c.v1 / 3.6), n = c.gears;
  S.ratios = Array.from({ length: n }, (_, i) => (n === 1 ? kTop : k1 * (kTop / k1) ** ((i / (n - 1)) ** 0.86)));
  S.rev = S.ratios[0] * 0.95;
  S.idle = c.ev ? 0 : c.snd.cyl === 12 ? 900 : 850;
  const lenZ = geo.hi[2] - geo.lo[2], wid = geo.hi[0] - geo.lo[0], hgt = geo.hi[1];
  S.I = [c.kg * (lenZ ** 2 + hgt ** 2) / 12 * 0.95, c.kg * (lenZ ** 2 + wid ** 2) / 12 * 0.92, c.kg * (wid ** 2 + hgt ** 2) / 12 * 1.1];
  S.halfW = Math.min(wid, 2.05) / 2 - 0.06; S.lenF = geo.hi[2] - zcg; S.lenR = -geo.lo[2] + zcg;
  const fq = lerp(1.7, 2.7, clamp((c.mu - 0.86) / 0.5, 0, 1));
  S.susp = [0, 1, 2, 3].map((i) => {
    const m = c.kg * (i < 2 ? c.wf : 1 - c.wf) / 2, k = m * (2 * Math.PI * fq) ** 2;
    return { N0: m * G, k, c: 2 * Math.sqrt(k * m) * 0.62, arb: k * (i < 2 ? 0.55 : 0.38) };
  });
  S.alpha = lerp(0.165, 0.115, clamp((c.mu - 0.86) / 0.5, 0, 1)); // slip angle of most grip
  S.kappa = 0.1;
  S.brake = c.kg * G * Math.min(1.25, c.mu * 1.08);
  return S;
}

// Torque (Nm) at the crank with the throttle wide open.
export function torque(S, rpm) {
  if (S.ev) { const w = Math.max(1, (rpm * Math.PI) / 30); return Math.min(S.nm, (S.kw * 1000) / w); }
  const nmP = (S.kw * 1000) / ((S.rpmP * Math.PI) / 30);
  if (rpm < S.rpmT) { const t = clamp(rpm / S.rpmT, 0, 1); return S.nm * (0.5 + 0.5 * (1 - (1 - t) ** 2.2)); }
  if (rpm < S.rpmP) { const t = (rpm - S.rpmT) / (S.rpmP - S.rpmT); return lerp(S.nm, nmP, t ** 1.7); }
  if (rpm > S.red) return 0;
  return nmP * (1 - 0.32 * ((rpm - S.rpmP) / Math.max(200, S.red - S.rpmP)) ** 2);
}

export const ASSISTS = {
  easy: { steer: 1, tc: 1, abs: 1, stab: 1 },
  sport: { steer: 0.75, tc: 0.55, abs: 1, stab: 0.42 },
  pro: { steer: 0.3, tc: 0, abs: 0, stab: 0 },
};

// A conservative corner speed estimate from the centreline and road grip.
export function bendPace(track, spec, curvature) {
  const lateralGrip = spec.mu * (track.wet?.mu ?? 1) * G * 0.72;
  return Math.min(spec.limit, Math.sqrt(lateralGrip / Math.abs(curvature)));
}

export class Car {
  constructor(spec, track, assist = ASSISTS.easy) {
    this.S = spec; this.T = track; this.A = assist;
    this.p = [0, 0, 0]; this.v = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.w = [0, 0, 0];
    this.m = new Float64Array(9);
    this.wh = spec.wheels.map(() => ({ c: 0, om: 0, a: 0, spin: 0, N: 0, sx: 0, sy: 0, slip: 0, on: true, surf: SURF.road, loc: {}, x: 0, y: 0, z: 0, k: 0 }));
    this.loc = {};
    this.gear = 1; this.rpm = spec.idle; this.shift = 0; this.auto = true; this.boost = 0; this.steer = 0; this.draft = 1; this.fuelCut = 0;
    this.in = { steer: 0, gas: 0, brake: 0, hand: 0, up: 0, down: 0 };
    this.hits = []; // [strength, x, y, z, kind] since last read
    this.damage = cleanPanels();
    this.damageTicks = 0;
    this.lastDamage = this.damage.map(() => -Infinity);
    this.impactPeak = cleanPanels();
    this.air = 0; this.upside = 0; this.grip = 1; this.wetT = 0;
    this.handbrakeBlend = 0;
    this.o = { h: 0, surf: null };
    this.frozen = false;
  }

  // Put the car on the road, s metres along, pointing the right way.
  place(s, lat = 0, speed = 0) {
    const r = this.T.at(s, lat);
    const j = this.T.at(s + 3, lat);
    const yaw = Math.atan2(r.tx, r.tz), pitch = -Math.atan2(j.y - r.y, 3), roll = 0;
    // yaw about y, then pitch about the car's x (nose up is negative)
    const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
    this.q = [cy * sp, sy * cp, -sy * sp, cy * cp];
    // lean with the camber
    const b = Math.atan(r.bank) , cb = Math.cos(b / 2), sb = Math.sin(b / 2), [x, y, z, w] = this.q;
    this.q = [x * cb + y * sb, y * cb - x * sb, z * cb + w * sb, w * cb - z * sb];
    this.mat();
    const m = this.m, S = this.S, hcg = S.h;
    this.p = [r.x + m[1] * hcg + m[2] * S.zcg, r.y + m[4] * hcg + m[5] * S.zcg, r.z + m[7] * hcg + m[8] * S.zcg];
    this.v = [m[2] * speed, m[5] * speed, m[8] * speed]; this.w = [0, 0, 0];
    for (const [i, w] of this.wh.entries()) { w.om = speed / S.wheels[i].r; w.loc = { i: r.i }; w.c = 0; w.slip = 0; }
    this.loc = { i: r.i };
    // A rolling recovery needs a gear and revs for its road speed immediately.
    const rpmPerRatio = (speed / S.r) * 30 / Math.PI;
    this.gear = S.ratios.findIndex((ratio) => rpmPerRatio * ratio <= S.red * 0.8) + 1 || S.gears;
    this.rpm = Math.max(S.idle, Math.abs(rpmPerRatio) * S.ratios[this.gear - 1]);
    this.steer = 0; this.upside = 0; this.air = 0; this.shift = 0; this.wetT = 0;
    this.fuelCut = this.boost = 0;
    this.handbrakeBlend = 0;
    this.grip = this.T.wet?.mu ?? SURF.road.mu;
    this.speed = Math.abs(speed); this.vf = speed; this.vl = 0;
  }

  mat() {
    const [x, y, z, w] = this.q, m = this.m; // columns: left(x), up(y), forward(z)
    m[0] = 1 - 2 * (y * y + z * z); m[1] = 2 * (x * y - z * w); m[2] = 2 * (x * z + y * w);
    m[3] = 2 * (x * y + z * w); m[4] = 1 - 2 * (x * x + z * z); m[5] = 2 * (y * z - x * w);
    m[6] = 2 * (x * z - y * w); m[7] = 2 * (y * z + x * w); m[8] = 1 - 2 * (x * x + y * y);
  }

  // Where the picture of the car goes: the point on the ground between its axles.
  origin(o = [0, 0, 0]) {
    const m = this.m, h = -this.S.h, z = -this.S.zcg;
    o[0] = this.p[0] + m[1] * h + m[2] * z; o[1] = this.p[1] + m[4] * h + m[5] * z; o[2] = this.p[2] + m[7] * h + m[8] * z;
    return o;
  }

  changeGear(d) {
    if (this.S.ev || this.gear < 0) return;
    const n = clamp(this.gear + d, 1, this.S.gears);
    if (n === this.gear) return;
    this.gear = n; this.shift = this.S.tier === "Classic" || this.S.tier === "Everyday" ? 0.22 : 0.09; this.shifted = d;
  }

  selectReverse(reverse) {
    if (this.frozen || Math.hypot(...this.v) > 1) return false;
    this.gear = reverse ? -1 : 1;
    this.shift = 0.14;
    return true;
  }

  // The collision normal points away from the object the car hit.
  panelAgainst(nx, nz) {
    const m = this.m, across = nx * m[0] + nz * m[6], along = nx * m[2] + nz * m[8];
    if (Math.abs(across) > Math.abs(along)) return across < 0 ? PANEL.left : PANEL.right;
    return along < 0 ? PANEL.front : PANEL.rear;
  }

  damagePanel(panel, amount) {
    if (this.frozen || !(amount > 0)) return;
    // A scrape can produce a contact every physics step. Count the strongest
    // contact in each short burst so brushing a wall does not total the car.
    const repeat = this.damageTicks - this.lastDamage[panel] < 30;
    const add = repeat ? Math.max(0, amount - this.impactPeak[panel]) : amount;
    if (!repeat) this.lastDamage[panel] = this.damageTicks;
    this.impactPeak[panel] = repeat ? Math.max(amount, this.impactPeak[panel]) : amount;
    const old = this.damage[panel];
    this.damage[panel] = Math.min(1, old + add * (1 - old * 0.45));
  }

  impact(strength, x, y, z, kind, panel) {
    this.hits.push([strength, x, y, z, kind]);
    const amount = kind === "land" ? Math.max(0, strength - 0.4) * 1.15 : collisionWear(strength);
    this.damagePanel(panel, amount);
  }

  step() {
    this.damageTicks++;
    const S = this.S, m = this.m, p = this.p, v = this.v, w = this.w, A = this.A, inp = this.in;
    this.mat();
    const lx = m[0], ly = m[3], lz = m[6], ux = m[1], uy = m[4], uz = m[7], fx = m[2], fy = m[5], fz = m[8];
    const vf = v[0] * fx + v[1] * fy + v[2] * fz, vl = v[0] * lx + v[1] * ly + v[2] * lz;
    const sp = Math.hypot(v[0], v[1], v[2]);
    this.speed = sp; this.vf = vf; this.vl = vl;

    // Steering: at speed, only as much as the front tyres can use.
    const muG = S.mu * G * this.grip + (S.df * sp * sp) / S.kg;
    const hand = clamp(inp.hand || 0, 0, 1);
    this.handbrakeBlend = Math.max(hand, this.handbrakeBlend - H / 0.65);
    const drifting = vf > 5 ? this.handbrakeBlend : 0;
    const committed = clamp((Math.abs(inp.steer) - 0.28) / 0.52, 0, 1);
    const slideLock = 0.13 * drifting * clamp((35 - sp) / 20, 0, 1);
    // On gravel and grass the tyres need more slip angle to reach peak grip.
    const loose = clamp((0.96 - this.grip) / 0.21, 0, 1);
    const peakSlip = S.alpha * (1 + 0.5 * loose);
    const roadLock = Math.min(0.61, Math.atan((S.L * muG * 1.05) / Math.max(4, vf * vf)) + peakSlip * (A.steer > 0.5 ? 0.98 : 1.35));
    const lim = Math.min(0.65, roadLock + slideLock);
    const requested = -inp.steer * lim; // + is left, like the car's x
    let want = requested;
    if (vf > 6) {
      const beta = Math.atan2(vl, vf), free = 0.05; // sliding: steer into it
      const over = Math.sign(beta) * Math.max(0, Math.abs(beta) - free);
      // Give a deliberate steering input room to bring a sliding car around.
      const assist = (want * over < 0 ? 0.9 - committed * 0.47 : 0.9) * (1 - 0.65 * hand);
      want += clamp(over * A.steer * assist, -0.5, 0.5);
    }
    want = clamp(want, -0.65, 0.65);
    const steerRate = H * (5.5 + 3 * drifting);
    this.steer += clamp(want - this.steer, -steerRate, steerRate);

    // Engine and gearbox.
    const rev = this.gear < 0, sg = rev ? -1 : 1, ratio = rev ? S.rev : S.ratios[this.gear - 1];
    const idleBrake = inp.gas < 0.015 && (rev || sp < 1.2);
    const brake = this.frozen ? 1 : Math.max(inp.brake, idleBrake ? 0.85 : 0), gas = inp.gas * (1 - brake);
    const F = S.drive === "fwd", D4 = S.drive === "awd", a0 = F || D4 ? 0 : 2, a1 = F ? 2 : 4, nd = a1 - a0;
    let om = 0; for (let i = a0; i < a1; i++) om += this.wh[i].om; om /= nd;
    let rpmW = (Math.abs(om) * ratio * 30) / Math.PI;
    const launch = this.frozen ? lerp(S.idle, S.rpmT * 0.75 + S.red * 0.2, inp.gas) : lerp(S.idle, Math.min(S.red * 0.62, Math.max(S.rpmT, 3000)), gas);
    let rpm = S.ev ? rpmW : Math.max(rpmW, (this.gear === 1 || rev) ? launch : S.idle);
    if (this.auto && !rev && !S.ev && this.shift <= 0 && !this.frozen) {
      const kmhUp = S.red * (gas > 0.6 ? 0.985 : lerp(0.5, 0.9, gas));
      const spun = this.wh.slice(a0, a1).some((q) => q.sx > 1.6);
      if (rpmW > kmhUp && this.gear < S.gears && !spun && this.wh[2].on) this.changeGear(1);
      else if (this.gear > 1) {
        const lower = (rpmW * S.ratios[this.gear - 2]) / ratio;
        const thr = brake > 0.1 ? 0.9 : gas > 0.7 ? Math.max(0.72, (S.rpmP / S.red) * 0.93) : 0.5;
        if (lower < S.red * thr && rpmW < S.red * 0.8 && (lower < S.red * thr * 0.97)) this.changeGear(-1);
      }
    }
    if (this.shift > 0) this.shift -= H;
    this.rpm += (rpm - this.rpm) * Math.min(1, H * (this.shift > 0 ? 18 : 40));
    let tq = 0;
    if (this.shift <= 0 && !this.frozen) {
      const spool = S.snd.turbo && !S.snd.whine ? S.snd.turbo : 0;
      this.boost += ((gas > 0.4 ? clamp((rpm - 1500) / (S.rpmT * 0.8), 0.25, 1) : 0) - this.boost) * H * (3.2 - spool);
      const lag = 1 - spool * 0.3 * (1 - this.boost);
      if (rpmW > S.red) this.fuelCut = 0.045;
      if (this.fuelCut > 0) this.fuelCut -= H;
      const gearing = ratio * 0.9;
      const limit = (inp.fullThrust ?? Infinity) * S.kg * S.r;
      const available = torque(S, Math.min(rpm, S.red)) * gearing * lag;
      // Full and Some help soften surplus torque through every gear. Releasing
      // the cap as speed rises makes acceleration surge on the fastest cars.
      const surplus = Math.max(0, available - limit);
      const assisted = Math.min(available, limit) + surplus / (3 * (1 + surplus / limit));
      let drive = this.fuelCut > 0 ? 0 : assisted * gas;
      if (rev) drive *= clamp((5.6 + vf) / 1.6, 0, 1);
      const drag = S.ev ? S.nm * 0.12 * (1 - gas) * clamp(rpmW / 600, 0, 1) : S.nm * 0.13 * (1 - gas) * clamp((rpmW - S.idle) / S.red, 0, 1) * 1.6;
      tq = drive * sg - drag * gearing * Math.sign(om);
      if (Math.abs(vf) > S.limit && tq * vf > 0) tq *= Math.max(0, 1 - (Math.abs(vf) - S.limit) * 0.8);
    }

    // Wheels: springs first.
    let on = 0, Fx = 0, Fy = 0, Fz = 0, Tx = 0, Ty = 0, Tz = 0;
    const o = this.o;
    for (let i = 0; i < 4; i++) {
      const q = this.wh[i], W = S.wheels[i], hy = W.r - S.h;
      const rx = lx * W.x + ux * hy + fx * W.z, ry = ly * W.x + uy * hy + fy * W.z, rz = lz * W.x + uz * hy + fz * W.z;
      const x = p[0] + rx, y = p[1] + ry, z = p[2] + rz;
      this.T.contact(x, z, y, q.loc, o);
      // The slope under the wheel, refreshed now and then.
      if (((this.tick = (this.tick || 0) + 1) & 7) < 2 || q.nx === undefined) {
        const h0 = o.h, s0 = o.surf, e = 0.7;
        const l2 = this.L2 || (this.L2 = {}); l2.i = q.loc.i;
        this.T.contact(x + e, z, y, l2, o); const hx = o.h; l2.i = q.loc.i; this.T.contact(x, z + e, y, l2, o); const hz = o.h;
        const gx = clamp((h0 - hx) / e, -1.6, 1.6), gz = clamp((h0 - hz) / e, -1.6, 1.6), l = Math.hypot(gx, 1, gz);
        q.nx = gx / l; q.ny = 1 / l; q.nz = gz / l; o.h = h0; o.surf = s0;
      }
      q.surf = o.surf; q.x = x; q.y = o.h; q.z = z;
      const up = Math.max(0.3, uy * q.ny + ux * q.nx + uz * q.nz);
      let c = (o.h + W.r - y) * q.ny / up;
      const was = q.on;
      q.on = c > -0.09 && uy > 0.1;
      if (q.on && !was && this.air > 0.25) this.impact(clamp(-v[1] / 8, 0.05, 1), x, o.h, z, "land", i < 2 ? PANEL.front : PANEL.rear);
      if (!q.on) { q.c = Math.max(-0.09, c); q.N = 0; continue; }
      on++;
      const cc = clamp(c, -0.09, 0.16);
      const vz = -((v[0] + w[1] * rz - w[2] * ry) * q.nx + (v[1] + w[2] * rx - w[0] * rz) * q.ny + (v[2] + w[0] * ry - w[1] * rx) * q.nz);
      const mate = this.wh[i ^ 1], U = S.susp[i];
      let N = U.N0 + U.k * cc + U.c * clamp(vz, -3, 3) * (vz > 0 ? 0.8 : 1.15) + U.arb * (cc - clamp(mate.c, -0.09, 0.16));
      if (c > 0.075) N += U.k * 7 * (c - 0.075);
      q.c = c;
      q.N = N = clamp(N, 0, U.N0 * 6);
      q.rx = rx; q.ry = ry - W.r * q.ny; q.rz = rz;
    }
    this.air = on ? 0 : this.air + H;

    // Then grip.
    const dfN = S.df * sp * sp;
    let spinning = 0, grip = 0;
    for (let i = 0; i < 4; i++) {
      const q = this.wh[i], W = S.wheels[i], I = 0.9 * (W.r / 0.33) ** 2 + (i >= a0 && i < a1 ? (0.12 * ratio * ratio) / nd * (this.shift > 0 ? 0.1 : 1) : 0);
      const driven = i >= a0 && i < a1;
      let t = driven ? (D4 ? tq * (i < 2 ? 0.36 : 0.64) / 2 : tq / 2) : 0;
      if (driven) { // limited-slip differential
        const d = this.wh[i ^ 1].om - q.om; t += clamp(d * 90, -1, 1) * Math.min(Math.abs(d) * 60, 420);
      }
      let bk = brake * S.brake * W.r * (i < 2 ? 0.33 : 0.17);
      if (i > 1 && hand) {
        t *= 1 - hand;
        bk = Math.max(bk, hand * S.kg * G * 0.35 * W.r);
      }
      if (this.frozen) bk = 9000;
      if (!q.on) {
        q.om += (t / I) * H; const b = (bk / I) * H; q.om = Math.abs(q.om) < b ? 0 : q.om - Math.sign(q.om) * b;
        q.spin += q.om * H; q.slip *= 0.95; q.sx = 0; q.sy = 0; continue;
      }
      const N = q.N, nx = q.nx, ny = q.ny, nz = q.nz;
      const st = i < 2 ? this.steer : 0, cs = Math.cos(st), sn = Math.sin(st);
      let ax = fx * cs + lx * sn, ay = fy * cs + ly * sn, az = fz * cs + lz * sn;
      const dn = ax * nx + ay * ny + az * nz; ax -= nx * dn; ay -= ny * dn; az -= nz * dn;
      const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
      const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax; // n × forward = left
      const px = v[0] + w[1] * q.rz - w[2] * q.ry, py = v[1] + w[2] * q.rx - w[0] * q.rz, pz = v[2] + w[0] * q.ry - w[1] * q.rx;
      const vlong = px * ax + py * ay + pz * az, vlat = px * bx + py * by + pz * bz;
      const ref = Math.max(Math.abs(vlong), 2.6);
      const load = 1 - 0.1 * clamp(N / S.susp[i].N0 - 1, -0.6, 2);
      const mu = S.mu * q.surf.mu * load, kp = S.kappa * (q.surf.mu < 0.8 ? 1.7 : 1), ap = S.alpha * (q.surf.mu < 0.8 ? 1.5 : 1);
      const Fm = mu * N;
      const sy = vlat / ref / ap;
      // Assists hold the tyre near its best.
      let sx = (q.om * W.r - vlong) / ref / kp;
      if (driven && A.tc && t * sg > 0 && Math.abs(vlong) > 1) {
        // Reserve grip for turning under power, particularly at the front of
        // front- and all-wheel-drive cars, where the same tyres do both jobs.
        if (!rev && committed && !hand) {
          const corner = clamp((Math.abs(sy) - 0.28) / 0.72, 0, 1);
          const capacity = Fm * W.r * (1 - corner * (i < 2 ? 0.74 : 0.46));
          t -= Math.max(0, t - capacity) * A.tc * committed * corner;
        }
        if (sx * sg > 0.9) t *= 1 - A.tc * clamp((sx * sg - 0.9) * 1.6 + Math.max(0, Math.abs(sy) - 0.8) * 0.6, 0, 0.96);
      }
      if (A.abs && bk && !(i > 1 && hand) && sx * Math.sign(vlong || 1) < -0.85 && Math.abs(vlong) > 1.5) bk *= clamp(1 + (sx * Math.sign(vlong) + 0.85) * 1.5, 0.06, 1);
      // Wheel spin settles against the tyre within the step.
      const s1 = Math.hypot(sx, sy), f1 = curve(s1), stiff = (Fm * (s1 > 1e-4 ? f1 / s1 : 1.5)) * W.r / (ref * kp);
      const roll = 0.012 * N * W.r + q.surf.drag * N * W.r;
      let om2 = q.om + (H * (t - Fm * (s1 > 1e-4 ? (f1 * sx) / s1 : 0) * W.r)) / (I + H * stiff * W.r);
      const b = (H * (bk + roll)) / (I + H * stiff * W.r);
      om2 = Math.abs(om2) < b ? 0 : om2 - Math.sign(om2) * b;
      q.om = om2;
      sx = (q.om * W.r - vlong) / ref / kp;
      const s = Math.hypot(sx, sy), f = curve(s);
      const lateralGrip = i > 1 ? 1 - 0.55 * hand : 1;
      const FX = s > 1e-5 ? (Fm * f * sx) / s : 0, FY = s > 1e-5 ? (-Fm * f * sy * lateralGrip) / s : 0;
      q.sx = sx; q.sy = sy; q.k = s;
      const sl = Math.hypot(q.om * W.r - vlong, vlat);
      q.slip = s > 1 ? Math.min(1, (s - 1) * 0.55) * clamp(sl / 4, 0, 1) : 0;
      q.spin += q.om * H;
      spinning = Math.max(spinning, q.slip); grip += q.surf.mu / 4;
      const Nn = N;
      const gx = nx * Nn + ax * FX + bx * FY, gy = ny * Nn + ay * FX + by * FY, gz = nz * Nn + az * FX + bz * FY;
      Fx += gx; Fy += gy; Fz += gz;
      // Roll centre: sideways forces act a little above the ground.
      const ry = q.ry + (S.h * 0.42);
      Tx += ry * gz - q.rz * gy; Ty += q.rz * gx - q.rx * gz; Tz += q.rx * gy - ry * gx;
    }
    this.slip = spinning; this.grip += ((on ? grip : this.grip) - this.grip) * 0.05;

    // Air.
    const drag = 0.5 * RHO * S.cda * sp * this.draft;
    Fx -= v[0] * drag; Fy -= v[1] * drag; Fz -= v[2] * drag;
    if (on) { Fx -= ux * dfN; Fy -= uy * dfN; Fz -= uz * dfN; }
    Fy -= S.kg * G;

    v[0] += (Fx / S.kg) * H; v[1] += (Fy / S.kg) * H; v[2] += (Fz / S.kg) * H;
    // Locked tyres still need a little slip to produce a force in this model.
    // Hold the last bit of creep once the brakes have almost stopped the car.
    if ((idleBrake || this.frozen) && on >= 3 && uy > 0.7 && v[0] ** 2 + v[2] ** 2 < 0.3 ** 2) {
      v[0] = v[2] = 0;
    }
    // Turn: torques in the car's own frame.
    const t0 = (Tx * lx + Ty * ly + Tz * lz) / S.I[0], t1 = (Tx * ux + Ty * uy + Tz * uz) / S.I[1], t2 = (Tx * fx + Ty * fy + Tz * fz) / S.I[2];
    w[0] += (lx * t0 + ux * t1 + fx * t2) * H; w[1] += (ly * t0 + uy * t1 + fy * t2) * H; w[2] += (lz * t0 + uz * t1 + fz * t2) * H;
    if (on >= 2 && A.stab && Math.abs(vf) > 5 && !hand) { // stability control
      const stability = A.stab * (1 - 0.72 * drifting);
      const poweredTurn = committed * gas * (1 - drifting);
      const yr = w[0] * ux + w[1] * uy + w[2] * uz;
      // Full help starts the rotation sooner and settles the path through a
      // change of direction. Handbrake slides taper back into that guidance.
      const arcade = inp.arcade && vf > 5 ? (1 - drifting) * this.grip * (0.38 + 0.62 * committed) : 0;
      const steerForYaw = lerp(clamp(this.steer, -lim, lim), requested, arcade * 0.25);
      const tgt = clamp((vf * Math.tan(steerForYaw)) / (S.L * (1 + (vf / 38) ** 2 * 0.25)), -muG / Math.max(5, vf), muG / Math.max(5, vf));
      const d = (tgt - yr) * stability * (2.6 + 5 * poweredTurn + 3.4 * arcade) * H; w[0] += ux * d; w[1] += uy * d; w[2] += uz * d;
      const bl = vl * stability * (0.55 + poweredTurn * 0.45 + 1.15 * arcade) * H; v[0] -= lx * bl; v[1] -= ly * bl; v[2] -= lz * bl;
    }
    const damp = on ? 1 - 0.12 * H : 1 - 0.5 * H; w[0] *= damp; w[1] *= damp; w[2] *= damp;
    if (!on) { // in the air, a nudge to land wheels first
      const cx = uy > 0 ? 1.4 : 0; w[0] += -uz * cx * H * -1; w[2] += ux * cx * H * -1;
    }
    p[0] += v[0] * H; p[1] += v[1] * H; p[2] += v[2] * H;
    const q = this.q, hx = w[0] * H * 0.5, hy = w[1] * H * 0.5, hz = w[2] * H * 0.5, [a, b, c, d] = q;
    q[0] = a + hx * d + hy * c - hz * b; q[1] = b + hy * d + hz * a - hx * c; q[2] = c + hz * d + hx * b - hy * a; q[3] = d - hx * a - hy * b - hz * c;
    const ql = Math.hypot(q[0], q[1], q[2], q[3]); q[0] /= ql; q[1] /= ql; q[2] /= ql; q[3] /= ql;

    this.shell(on);
    this.walls();
    if (this.wh[0].surf === SURF.water && this.wh[3].surf === SURF.water) this.wetT += H; else this.wetT = 0;
    this.upside = uy < 0.35 && sp < 4 ? this.upside + H : 0;
    if (!(p[0] + p[1] + p[2] + v[0] + v[1] + v[2] + q[3] < 1e9)) { this.broken = true; }
  }

  // An impulse j (Ns) at r from the middle.
  push(jx, jy, jz, rx, ry, rz) {
    const S = this.S, m = this.m, v = this.v, w = this.w;
    v[0] += jx / S.kg; v[1] += jy / S.kg; v[2] += jz / S.kg;
    const tx = ry * jz - rz * jy, ty = rz * jx - rx * jz, tz = rx * jy - ry * jx;
    const a = (tx * m[0] + ty * m[3] + tz * m[6]) / S.I[0], b = (tx * m[1] + ty * m[4] + tz * m[7]) / S.I[1], c = (tx * m[2] + ty * m[5] + tz * m[8]) / S.I[2];
    w[0] += m[0] * a + m[1] * b + m[2] * c; w[1] += m[3] * a + m[4] * b + m[5] * c; w[2] += m[6] * a + m[7] * b + m[8] * c;
  }

  // Stop the point r (from the middle) moving into a surface facing n.
  bounce(rx, ry, rz, nx, ny, nz, rest, fric) {
    const S = this.S, m = this.m, v = this.v, w = this.w;
    const px = v[0] + w[1] * rz - w[2] * ry, py = v[1] + w[2] * rx - w[0] * rz, pz = v[2] + w[0] * ry - w[1] * rx;
    const vn = px * nx + py * ny + pz * nz;
    if (vn >= 0) return 0;
    const inv = (ax, ay, az) => { // 1/mass felt at r along a
      const tx = ry * az - rz * ay, ty = rz * ax - rx * az, tz = rx * ay - ry * ax;
      const a = tx * m[0] + ty * m[3] + tz * m[6], b = tx * m[1] + ty * m[4] + tz * m[7], c = tx * m[2] + ty * m[5] + tz * m[8];
      return 1 / S.kg + (a * a) / S.I[0] + (b * b) / S.I[1] + (c * c) / S.I[2];
    };
    const j = (-(1 + rest) * vn) / inv(nx, ny, nz);
    let tx = px - vn * nx, ty = py - vn * ny, tz = pz - vn * nz; const tl = Math.hypot(tx, ty, tz);
    let jt = 0; if (tl > 1e-3) { tx /= tl; ty /= tl; tz /= tl; jt = -Math.min(fric * j, tl / inv(tx, ty, tz)); }
    this.push(nx * j + tx * jt, ny * j + ty * jt, nz * j + tz * jt, rx, ry, rz);
    return -vn;
  }

  // The body touching the ground: belly, bumpers, roof.
  shell(on) {
    const S = this.S, m = this.m, p = this.p, uy = m[4];
    if (on === 4 && this.v[1] > -3 && uy > 0.9) return;
    const o = this.o, loc = (this.L3 ||= {});
    for (let k = 0; k < 8; k++) {
      const x = k & 1 ? S.halfW : -S.halfW, y = k & 2 ? S.hi[1] * 0.94 - S.h : 0.2 - S.h, z = k & 4 ? (k & 2 ? 0.5 : S.lenF * 0.92) : k & 2 ? -1.1 : -S.lenR * 0.92;
      const rx = m[0] * x + m[1] * y + m[2] * z, ry = m[3] * x + m[4] * y + m[5] * z, rz = m[6] * x + m[7] * y + m[8] * z;
      loc.i = this.wh[0].loc.i;
      this.T.contact(p[0] + rx, p[2] + rz, p[1] + ry, loc, o);
      const d = o.h - (p[1] + ry);
      if (d <= 0) continue;
      const q = this.wh[0];
      const hit = this.bounce(rx, ry, rz, (q.nx || 0) * 0.6, 1, (q.nz || 0) * 0.6, 0.1, k & 2 ? 0.45 : 0.2);
      p[1] += Math.min(d * 0.3, 0.05);
      if (hit > 1.8) this.impact(clamp(hit / 9, 0.05, 1), p[0] + rx, o.h, p[2] + rz, "scrape", k & 2 ? PANEL.roof : k & 4 ? PANEL.front : PANEL.rear);
    }
  }

  // Barriers, walls, buildings and tree trunks.
  walls() {
    const S = this.S, m = this.m, p = this.p, T = this.T;
    const l = T.locate(p[0], p[2], this.loc.i ?? -1, this.loc);
    const R = S.halfW;
    if (l.d < l.half + 9 && p[1] < l.y + 3.2 && p[1] > l.y - 1.6) {
      for (let s = 0; s < 2; s++) {
        const kind = T.rail[s][l.i];
        if (!kind || (kind === 1 && p[1] > l.y + 1.9)) continue;
        const sg = s ? 1 : -1, off = l.half + T.railOff, dist = l.lat * sg; // how far toward this side
        const inside = Math.abs(dist - off) > 1.6 ? dist < off : this.side?.[s] ?? dist < off;
        (this.side ||= [])[s] = inside;
        const nx = (inside ? 1 : -1) * sg * l.tz, nz = (inside ? -1 : 1) * sg * l.tx; // away from the barrier
        for (let k = 0; k < 4; k++) {
          const x = k & 1 ? R : -R, z = k & 2 ? S.lenF - 0.12 : -S.lenR + 0.12;
          const rx = m[0] * x + m[2] * z, rz = m[6] * x + m[8] * z;
          const la = (rx * -l.tz + rz * l.tx) * sg + dist, pen = inside ? la - off + 0.06 : off + 0.06 - la;
          if (pen <= 0) continue;
          p[0] += nx * Math.min(pen, 0.3); p[2] += nz * Math.min(pen, 0.3);
          const h = this.bounce(rx, 0, rz, nx, 0, nz, 0.18, 0.16);
          if (h > 0.4) this.impact(clamp(h / 12, 0.03, 1), p[0] + rx, p[1], p[2] + rz, kind === 2 ? "wall" : "rail", this.panelAgainst(nx, nz));
          this.scrape = Math.min(1, (this.scrape || 0) + 0.02);
        }
      }
    } else this.side = null;
    this.scrape = Math.max(0, (this.scrape || 0) - H * 6);
    // Rock faces: ground that rises too steeply to drive up.
    if (((this.tick2 = (this.tick2 || 0) + 1) & 1) && l.d > l.half) {
      const foot = p[1] - S.h * m[4];
      for (let k = 0; k < 4; k++) {
        const x = k & 1 ? R : -R, z = k & 2 ? S.lenF : -S.lenR, rx = m[0] * x + m[2] * z, ry = m[3] * x + m[5] * z, rz = m[6] * x + m[8] * z, wx = p[0] + rx, wz = p[2] + rz;
        const g = T.ground(wx, wz) - foot - Math.max(0, ry);
        if (g < 0.55) continue;
        let nx = T.ground(wx - 1, wz) - T.ground(wx + 1, wz), nz = T.ground(wx, wz - 1) - T.ground(wx, wz + 1); const d = Math.hypot(nx, nz);
        if (d < 1.5) continue;
        nx /= d; nz /= d;
        p[0] += nx * 0.03; p[2] += nz * 0.03;
        const h = this.bounce(rx, 0, rz, nx, 0, nz, 0.1, 0.25);
        if (h > 0.6) this.impact(clamp(h / 12, 0.03, 1), wx, p[1], wz, "rock", this.panelAgainst(nx, nz));
      }
    }
    // Solids: three circles along the car.
    const cx = Math.floor(p[0] / 16), cz = Math.floor(p[2] / 16);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const c = T.hit.get((cx + a) * 65536 + cz + b);
      if (!c) continue;
      for (const id of c) {
        for (let k = 0; k < 3; k++) {
          const z = k === 0 ? S.lenF - R : k === 1 ? 0 : -S.lenR + R, rx = m[2] * z, rz = m[8] * z, x = p[0] + rx, y = p[2] + rz;
          let nx, nz, d;
          if (id >= 0) {
            const t = T.trunks[id]; nx = x - t[0]; nz = y - t[1]; d = Math.hypot(nx, nz);
            const pen = R + t[2] - d; if (pen <= 0 || d < 1e-3) continue;
            this.hitAt(nx / d, nz / d, pen, rx, rz, R, "tree");
          } else {
            const e = T.edges[-1 - id], ex = e[2] - e[0], ez = e[3] - e[1], u = clamp(((x - e[0]) * ex + (y - e[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1);
            nx = x - e[0] - ex * u; nz = y - e[1] - ez * u; d = Math.hypot(nx, nz);
            const pen = R - d; if (pen <= 0 || d < 1e-3) continue;
            this.hitAt(nx / d, nz / d, pen, rx, rz, R, "wall");
          }
        }
      }
    }
  }

  hitAt(nx, nz, pen, rx, rz, R, kind) {
    this.p[0] += nx * Math.min(pen, 0.25); this.p[2] += nz * Math.min(pen, 0.25);
    const h = this.bounce(rx - nx * R, 0, rz - nz * R, nx, 0, nz, 0.15, 0.3);
    if (h > 0.4) this.impact(clamp(h / 12, 0.03, 1), this.p[0] + rx - nx * R, this.p[1], this.p[2] + rz - nz * R, kind, this.panelAgainst(nx, nz));
  }
}

// Grip against slip: builds to a peak, then lets go gently.
function curve(s) { return s < 1 ? s * (1.5 - 0.5 * s * s) : 1 - 0.24 * (1 - Math.exp(-(s - 1) * 0.55)); }

// Two cars touching. b may be someone else's car (from the network), which
// only its own driver's device moves; then only a is pushed.
export function collide(a, b, bothOurs) {
  const dx = a.p[0] - b.p[0], dy = a.p[1] - b.p[1], dz = a.p[2] - b.p[2];
  if (dx * dx + dz * dz > 36 || Math.abs(dy) > 1.6) return 0;
  const ra = a.S.halfW, rb = b.S.halfW; let hard = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const za = i === 0 ? a.S.lenF - ra : i === 1 ? 0 : -a.S.lenR + ra, zb = j === 0 ? b.S.lenF - rb : j === 1 ? 0 : -b.S.lenR + rb;
    const ax = a.m[2] * za, az = a.m[8] * za, bx = b.m[2] * zb, bz = b.m[8] * zb;
    let nx = dx + ax - bx, nz = dz + az - bz; const d = Math.hypot(nx, nz), pen = ra + rb - d;
    if (pen <= 0 || d < 1e-3) continue;
    nx /= d; nz /= d;
    const sa = bothOurs ? b.S.kg / (a.S.kg + b.S.kg) : 1, k = Math.min(pen, 0.2);
    a.p[0] += nx * k * sa; a.p[2] += nz * k * sa;
    if (bothOurs) { b.p[0] -= nx * k * (1 - sa); b.p[2] -= nz * k * (1 - sa); }
    const vn = (a.v[0] - b.v[0]) * nx + (a.v[2] - b.v[2]) * nz;
    if (vn >= 0) continue;
    const rx = ax - nx * ra, rz = az - nz * ra, qx = bx + nx * rb, qz = bz + nz * rb;
    const j0 = (-1.2 * vn * a.S.kg * b.S.kg) / (a.S.kg + b.S.kg) * 0.6;
    a.push(nx * j0, 0, nz * j0, rx, 0, rz);
    if (bothOurs) b.push(-nx * j0, 0, -nz * j0, qx, 0, qz);
    hard = Math.max(hard, -vn);
    const strength = clamp(-vn / 10, 0.05, 1);
    a.impact(strength, a.p[0] + rx, a.p[1], a.p[2] + rz, "car", a.panelAgainst(nx, nz));
    if (bothOurs) b.damagePanel(b.panelAgainst(-nx, -nz), collisionWear(strength));
  }
  return hard;
}
