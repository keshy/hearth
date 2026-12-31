// One race, time trial or drive: who's in it, where they are, and what the
// clock says. Runs the same with or without graphics.

import { CAR } from "./cars.js";
import { Car, carSpec, cleanPanels, collide, bendPace, ASSISTS, H, PANEL } from "./physics.js";
import { Driver, DRIVERS, steerToward } from "./driver.js";
import { rng } from "./track.js";
import { RoadAssist } from "./road-assist.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// A level stretch of the Nordschleife with room beyond the timing line.
export const DRAG_STRIP = Object.freeze({ track: "nordschleife", start: 19776, distance: 402.336 });

// Someone else's car, driven on their own device. We hear about it twenty
// times a second and carry it forward in between.
export class Remote {
  constructor(spec, track) {
    this.S = spec; this.T = track; this.p = [0, 0, 0]; this.v = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.w = [0, 0, 0]; this.m = new Float64Array(9);
    this.loc = {}; this.speed = 0; this.vf = 0; this.steer = 0; this.in = { steer: 0, gas: 0, brake: 0, hand: 0 }; this.rpm = spec.idle; this.gear = 1; this.boost = 0; this.hits = [];
    this.damage = cleanPanels();
    this.wh = spec.wheels.map(() => ({ c: 0, om: 0, spin: 0, slip: 0, on: true, surf: null, x: 0, y: 0, z: 0, N: 0 }));
    this.remote = true; this.seen = false; this.at = 0; this.slip = 0; this.o = [0, 0, 0]; this.s = null; this.scrape = 0;
  }
  hear(d, t) { // d: see pack(); t: when it was true, on our clock
    if (this.s && t <= this.at) return;
    this.s = d; this.at = t; this.last = 0;
    if (!this.seen || Math.hypot(d[0] - this.p[0], d[1] - this.p[1], d[2] - this.p[2]) > 14) { this.p = d.slice(0, 3); this.q = d.slice(3, 7); this.seen = true; }
    this.v = d.slice(7, 10); this.w = d.slice(10, 13); this.steer = d[13]; this.in.gas = d[14]; this.in.brake = d[15]; this.rpm = d[16]; this.gear = d[17]; this.slip = d[18]; this.lamp = d[19];
    restoreDamage(this, d);
  }
  step(dt, now) {
    if (!this.s) return;
    const d = this.s, a = clamp(now - this.at, 0, 0.35), k = 1 - Math.exp(-dt * 9), p = this.p, v = this.v;
    for (let i = 0; i < 3; i++) { p[i] += v[i] * dt * (now - this.at > 0.35 ? 0 : 1); p[i] += (d[i] + v[i] * a - p[i]) * k; }
    // Turn it on by its spin, then ease toward that.
    const [x, y, z, w] = d.slice(3, 7), hx = this.w[0] * a * 0.5, hy = this.w[1] * a * 0.5, hz = this.w[2] * a * 0.5, t = [x + hx * w + hy * z - hz * y, y + hy * w + hz * x - hx * z, z + hz * w + hx * y - hy * x, w - hx * x - hy * y - hz * z];
    const q = this.q, dot = q[0] * t[0] + q[1] * t[1] + q[2] * t[2] + q[3] * t[3], sg = dot < 0 ? -1 : 1; let l = 0;
    for (let i = 0; i < 4; i++) { q[i] += (t[i] * sg - q[i]) * k; l += q[i] * q[i]; } l = Math.sqrt(l); for (let i = 0; i < 4; i++) q[i] /= l;
    Car.prototype.mat.call(this);
    const m = this.m; this.speed = Math.hypot(...v); this.vf = v[0] * m[2] + v[1] * m[5] + v[2] * m[8]; this.vl = v[0] * m[0] + v[1] * m[3] + v[2] * m[6];
    this.T.locate(p[0], p[2], this.loc.i ?? -1, this.loc);
    const S = this.S;
    this.wh.forEach((wl, i) => {
      const g = S.wheels[i], hy2 = g.r - S.h; wl.om = this.vf / g.r; wl.spin += wl.om * dt; wl.slip = this.slip * (i > 1 ? 1 : 0.6);
      wl.x = p[0] + m[0] * g.x + m[1] * (hy2 - g.r) + m[2] * g.z; wl.y = p[1] + m[3] * g.x + m[4] * (hy2 - g.r) + m[5] * g.z; wl.z = p[2] + m[6] * g.x + m[7] * (hy2 - g.r) + m[8] * g.z; wl.N = 3000;
      if ((this.n = (this.n || 0) + 1) % 7 === 0) { const o = (this.co ||= {}); this.T.contact(wl.x, wl.z, wl.y + 0.4, (wl.loc ||= {}), o); wl.surf = o.surf; }
    });
  }
  origin(o) { return Car.prototype.origin.call(this, o); }
}

const r3 = (v) => Math.round(v * 1000) / 1000, r2 = (v) => Math.round(v * 100) / 100;
const DAMAGE_OFFSET = 20;
export function pack(c) {
  return [r2(c.p[0]), r3(c.p[1]), r2(c.p[2]), ...c.q.map((v) => Math.round(v * 1e4) / 1e4), ...c.v.map(r2), ...c.w.map(r2), r3(c.steer), r2(c.in.gas), r2(c.in.brake), Math.round(c.rpm), c.gear, r2(slipOf(c)), c.lamp ? 1 : 0, ...c.damage.map(r2)];
}
export function restoreDamage(car, snapshot) {
  for (let i = 0; i < car.damage.length; i++) {
    const value = snapshot[DAMAGE_OFFSET + i];
    if (Number.isFinite(value)) car.damage[i] = Math.max(car.damage[i], clamp(value, 0, 1));
  }
}
export const slipOf = (c) => { let s = 0; for (const w of c.wh) if (w.on) s = Math.max(s, w.slip || 0); return s; };

export class Race {
  // cfg: { mode: "race"|"trial"|"free"|"drag", laps, skill (0-1), assist, manual, contact, seed }
  // grid: [{ id, name, car, paint, kind: "me"|"bot"|"net" }] in starting order
  // geo: { carId: wheel positions }
  constructor(T, cfg, grid, geo) {
    this.T = T; this.cfg = { laps: 1, skill: 0.75, assist: "easy", contact: true, seed: 1, ...cfg };
    if (!T.loop) this.cfg.laps = 1;
    this.mode = cfg.mode; this.t = -1e9; this.phase = "wait"; this.events = []; this.acc = 0; this.tick = 0; this.now = 0;
    this.strip = this.mode === "drag" ? T.strip : null;
    if (this.mode === "drag" && !this.strip) throw new Error("Drag run needs a prepared strip");
    const r = rng(this.cfg.seed);
    this.all = grid.map((g, i) => {
      const S = carSpec(CAR[g.car], geo[g.car]), e = { ...g, i, prog: 0, lap: 0, done: 0, best: 0, lapT: 0, laps: [], pos: i + 1, ghost: 0, top: 0, far: 0, cut: 0 };
      e.c = g.kind === "net" ? new Remote(S, T) : new Car(S, T, g.kind === "me" ? ASSISTS[this.cfg.assist] : ASSISTS.easy);
      if (g.kind === "me") { this.me = e; e.c.auto = !this.cfg.manual; }
      if (g.kind === "bot") e.d = new Driver(e.c, T, this.cfg.skill * (0.94 + 0.12 * r()), 31 * i + this.cfg.seed);
      this.line(e, i);
      return e;
    });
    this.total = this.strip?.distance ?? (T.loop ? T.length * this.cfg.laps : T.runM);
    this.order = this.all.slice();
    if (this.mode === "free") { this.phase = "go"; this.t = 0; }
  }

  // Onto the grid, drag strip or road, pointing along the course.
  line(e, i) {
    const T = this.T, row = Math.floor(i / 2), side = i % 2 ? 1 : -1, half = T.at(T.startAt).half, lat = this.mode === "race" ? side * Math.min(1.9, half - 1.5) : this.mode === "free" ? side * 1.4 : 0;
    const s = this.strip?.start ?? (this.mode === "race" ? T.startAt - 4.5 - row * (T.loop ? 9 : 8.5) - (i % 2) * (T.loop ? 3.5 : 2.5) : this.mode === "trial" ? T.startAt - 5 : T.startAt + 6 + row * 9);
    const at = T.loop ? s : Math.max(3, s);
    if (e.kind === "net") { const g = new Car(e.c.S, T); g.place(at, lat); e.c.hear(pack(g), -1); e.c.step(0.001, 0); e.c.s = null; e.c.seen = true; }
    else { e.c.place(at, lat); e.c.frozen = this.mode !== "free"; T.locate(e.c.p[0], e.c.p[2], this.strip ? e.c.loc.i : -1, e.c.loc); }
    if (this.strip) { e.prog = 0; e.last = e.c.loc.s; return; }
    e.prog = at - T.startAt; e.last = at; e.lap = 0;
    if (T.loop) e.last = ((at % T.length) + T.length) % T.length;
  }

  // Everyone's ready: three, two, one.
  countdown(from = 4) { this.phase = "count"; this.t = -from; }

  emit(type, d = {}) { this.events.push({ type, ...d }); }

  // now: seconds on the shared clock (remote cars are timed by it).
  update(dt, now = this.now + dt) {
    this.now = now;
    const before = this.t;
    if (this.phase === "wait") { this.idle(dt); return; }
    this.t += dt;
    if (this.phase === "count") {
      for (const k of [3, 2, 1]) if (before < -k && this.t >= -k) this.emit("beep", { n: k });
      if (this.t >= 0) { this.phase = "go"; this.emit("go"); for (const e of this.all) if (!e.c.remote) e.c.frozen = false; }
    }
    this.acc = Math.min(this.acc + dt, 0.12);
    const car = this.phase === "go" && this.me && !this.me.done ? this.me.c : null;
    const steer = car?.in.steer, gas = car?.in.gas, brake = car?.in.brake;
    this.assistBrake = 0;
    if (this.strip && car && Math.abs(steer) < 0.12 && car.gear > 0 && !car.in.hand && car.loc.s !== undefined) {
      // Drag runs are about the launch and shifts. Correct small lane drift
      // while the steering is near centre, leaving deliberate turns to the player.
      const point = this.T.at(car.loc.s + 5 + car.speed * 0.48, 0, this.stripAim ||= {});
      car.in.steer += clamp(steerToward(car, point), -0.28, 0.28) * (1 - Math.abs(steer) / 0.12);
    } else if (!this.strip && car?.in.arcade) {
      this.roadAssist ??= new RoadAssist(this.T, car.S);
      this.assistBrake = this.roadAssist.apply(car);
    }
    while (this.acc >= H) { this.acc -= H; this.step(); }
    if (car) { car.in.steer = steer; car.in.gas = gas; car.in.brake = brake; }
    for (const e of this.all) if (e.c.remote) e.c.step(dt, now);
    if (this.phase !== "count") for (const e of this.all) this.follow(e, dt);
    this.rank();
  }

  idle(dt) { this.acc = Math.min(this.acc + dt, 0.1); while (this.acc >= H) { this.acc -= H; for (const e of this.all) if (!e.c.remote) e.c.step(); } }

  step() {
    this.tick++;
    const A = this.all, me = this.me;
    if (this.tick % 4 === 0) {
      const cars = A.filter((e) => !e.off).map((e) => e.c);
      for (const e of A) {
        if (!e.d) continue;
        e.d.update(1 / 60, cars, this.mode === "race" && this.cfg.close !== false && me && !me.done ? e.prog - me.prog : 0);
        if (e.done) { e.c.in.gas *= 0.3; if (e.c.speed > 22 || !this.T.loop) { e.c.in.gas = 0; e.c.in.brake = Math.max(e.c.in.brake, 0.45); } if (!this.T.loop && e.c.speed < 3) { e.c.in.brake = 1; e.d.stuck = 0; } }
        if (e.c.lost || e.c.broken || e.c.upside > 2.5 || e.c.wetT > 2) this.reset(e);
      }
      // Tucked in behind someone, there's less air to push.
      for (const e of A) {
        if (e.c.remote) continue; let d = 1; const c = e.c;
        if (c.speed > 25) for (const o of A) if (o !== e) { const x = o.c.p[0] - c.p[0], z = o.c.p[2] - c.p[2], f = x * c.m[2] + z * c.m[8], l = Math.abs(x * c.m[0] + z * c.m[6]); if (f > 3 && f < 34 && l < 1.6) d = Math.min(d, 0.68 + (0.32 * f) / 34); }
        c.draft += (d - c.draft) * 0.08;
      }
    }
    for (const e of A) { if (e.c.remote || e.off) continue; e.c.step(); if (e.ghost > 0) e.ghost -= H; }
    if (this.cfg.contact && this.mode !== "trial") for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) {
      const a = A[i], b = A[j]; if (a.ghost > 0 || b.ghost > 0 || a.off || b.off) continue;
      if (a.c.remote && b.c.remote) continue;
      if (b.c.remote) collide(a.c, b.c, false); else if (a.c.remote) collide(b.c, a.c, false); else collide(a.c, b.c, true);
    }
  }

  // How far everyone's come. Cutting across a loop doesn't count.
  follow(e, dt) {
    const T = this.T, s = e.c.loc.s; if (s === undefined) return;
    let d = s - e.last; if (T.loop) { if (d < -T.length / 2) d += T.length; if (d > T.length / 2) d -= T.length; }
    const max = Math.max(12, e.c.speed * dt * 3 + 6);
    if (this.strip && !e.done && Math.abs(d) > max) { this.reset(e); return; }
    if (Math.abs(d) > max && e.c.loc.d < e.c.loc.half + 40) e.cut += d; // jumped to another part of the road
    if (Math.abs(d) <= max || e.c.loc.d < e.c.loc.half + 40) { e.prog += d; e.last = s; }
    if (e.cut > 260 && !e.c.remote && this.mode !== "free") { e.prog -= e.cut; if (e === this.me) this.emit("cut"); const back = T.startAt + e.prog; e.cut = 0; this.reset(e, back); }
    if (e.cut && e.c.loc.d < e.c.loc.half) { e.cutT = (e.cutT || 0) + dt; if (e.cutT > 20) e.cut = e.cutT = 0; }
    e.top = Math.max(e.top, e.c.speed);
    const c = e.c;
    if (this.phase === "go" && !e.done && !c.remote && e.ghost <= 0 && c.vf > 4 &&
        !c.air && !c.broken && c.m[4] > 0.65 && c.loc.d < c.loc.half) {
      const previous = e.recentSpeed ?? c.vf;
      e.recentSpeed = previous + (c.vf - previous) * (1 - Math.exp(-dt / 3));
    }
    if (this.mode === "free" || this.phase !== "go" || e.done) return;
    if (this.strip) {
      if (e.prog >= this.total && d > 0) {
        e.trapSpeed = c.speed;
        this.finish(e, this.t - dt * (e.prog - this.total) / d);
      }
      return;
    }
    // Wrong way?
    if (e === this.me) { const away = c.vf > 4 && c.m[2] * c.loc.tx + c.m[8] * c.loc.tz < -0.4 && c.loc.d < 20; this.wrong = away ? (this.wrong || 0) + dt : 0; }
    const L = T.loop ? T.length : T.runM, lap = Math.floor(e.prog / L);
    if (lap > e.lap && !e.c.remote) {
      const over = (e.prog - lap * L) / Math.max(1, e.c.speed), at = this.t - over, t = at - e.lapT; e.lap = lap; e.lapT = at; e.laps.push(t);
      const best = !e.best || t < e.best; if (best) e.best = t;
      const finished = lap >= this.cfg.laps && this.mode === "race" || (!T.loop && lap >= 1);
      this.emit("lap", { e, t, best, lap, finished });
      if (finished) this.finish(e, at);
    }
  }

  finish(e, t) {
    if (e.done) return;
    e.done = t; this.emit("finish", { e, t });
    if (e === this.me) { e.d = new Driver(e.c, this.T, 0.5, 5); e.c.auto = true; if (e.c.gear < 1) e.c.gear = 1; }
  }

  rank() {
    const o = this.order; o.sort((a, b) => (a.done && b.done ? a.done - b.done : a.done ? -1 : b.done ? 1 : b.prog - a.prog));
    o.forEach((e, i) => { e.pos = i + 1; });
  }

  // Resume at recent on-road pace, with room to react to the next bend.
  reset(e, s = e.c.loc.s ?? e.last) {
    const T = this.T, c = e.c; if (c.remote) return;
    if (c.upside > 1.5) c.damagePanel(PANEL.roof, 0.6);
    if (c.wetT > 1.3 || c.broken) {
      c.damagePanel(PANEL.front, 0.45);
      c.damagePanel(PANEL.rear, 0.35);
    }
    if (this.strip && !e.done) {
      this.line(e, e.i);
      c.lost = c.broken = false; c.side = null;
      e.top = e.cut = e.ghost = this.acc = 0;
      this.countdown(3.2);
      this.emit("reset", { e });
      return;
    }
    if (!T.loop) s = clamp(s, 4, T.length - 12);
    const cruise = clamp(e.recentSpeed ?? 14, 8, 18);
    const { curvature } = T.bendAhead(s, Math.max(12, cruise * 0.8));
    let speed = this.phase === "go" && !e.done ? Math.min(cruise, bendPace(T, c.S, curvature)) : 0;
    if (speed && e === this.me && this.cfg.assist === "easy") {
      this.roadAssist ??= new RoadAssist(T, c.S);
      speed = Math.min(speed, this.roadAssist.speedAt(s + cruise * 0.28));
    }
    c.place(s, clamp(c.loc.lat || 0, -1.5, 1.5), speed); T.locate(c.p[0], c.p[2], c.loc.i, c.loc);
    e.last = c.loc.s; e.ghost = 3; c.lost = c.broken = false; c.side = null; if (e.d) { e.d.fails = e.d.stuck = e.d.back = 0; }
    this.emit("reset", { e });
  }

  // Taking over someone's computer cars when their device goes away.
  adopt(e) {
    const r = e.c, c = new Car(r.S, this.T); c.place(r.loc.s ?? 10, r.loc.lat || 0, Math.min(30, r.speed)); c.lamp = r.lamp; this.T.locate(c.p[0], c.p[2], -1, c.loc);
    c.damage = r.damage.slice();
    e.c = c; e.kind = "bot"; e.last = c.loc.s; e.d = new Driver(c, this.T, this.cfg.skill, e.i + 3); e.lap = Math.max(0, Math.floor(e.prog / (this.T.loop ? this.T.length : this.T.runM)));
  }

  gap(a, b) { return (b.prog - a.prog) / Math.max(12, a.c.speed); }
}

export function rivals(n, tier, seed, used = []) {
  const r = rng(seed), names = DRIVERS.filter((d) => !used.includes(d)), out = [];
  for (let i = 0; i < n; i++) out.push({ name: names.splice(Math.floor(r() * names.length), 1)[0], car: tier[Math.floor(r() * tier.length)], roll: r() });
  return out;
}

// A lap to race against: where the car was, five times a second.
export class Recorder {
  constructor() { this.a = []; this.t = 0; }
  add(t, c) { while (t >= this.a.length * 0.2) this.a.push([...c.origin([0, 0, 0]), ...c.q, c.steer]); }
  code(time, car, paint) { const f = new Float32Array(this.a.length * 8); this.a.forEach((r, i) => f.set(r, i * 8)); const b = new Uint8Array(f.buffer); let s = ""; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return { time, car, paint, n: this.a.length, d: btoa(s) }; }
}
export class Ghost {
  constructor(g) { this.time = g.time; this.car = g.car; this.paint = g.paint; const s = atob(g.d), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); this.f = new Float32Array(b.buffer); this.n = this.f.length / 8; }
  at(t, o) { // o: { p, q, steer }
    const u = clamp(t / 0.2, 0, this.n - 1.001), i = Math.floor(u), k = u - i, f = this.f, a = i * 8, b = a + 8; let l = 0, dot = 0;
    for (let j = 0; j < 3; j++) o.p[j] = f[a + j] + (f[b + j] - f[a + j]) * k;
    for (let j = 3; j < 7; j++) dot += f[a + j] * f[b + j];
    for (let j = 0; j < 4; j++) { o.q[j] = f[a + 3 + j] * (1 - k) + f[b + 3 + j] * k * (dot < 0 ? -1 : 1); l += o.q[j] ** 2; } l = Math.sqrt(l); for (let j = 0; j < 4; j++) o.q[j] /= l;
    o.steer = f[a + 7]; return t / 0.2 < this.n - 1;
  }
}
