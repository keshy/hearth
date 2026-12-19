import { Mathf, V } from "../core/Unity.js";
import { Conv } from "../core/Conv.js";

/** A time-stamped ball path in Unity space, sampled by linear interpolation. */
export class BallTrack {
  constructor() {
    this._t = [];
    this._p = [];
  }

  get start() { return this._t.length > 0 ? this._t[0] : 0; }
  get end() { return this._t.length > 0 ? this._t[this._t.length - 1] : 0; }
  get count() { return this._t.length; }
  get last() { return this._p.length > 0 ? this._p[this._p.length - 1].clone() : V.zero; }

  add(time, pos) {
    if (this._t.length > 0 && time <= this._t[this._t.length - 1]) time = this._t[this._t.length - 1] + 1e-4;
    this._t.push(time);
    this._p.push(pos.clone());
  }

  /** samples: TrajectorySample[] ({ position: Vec3 (sim), time }). */
  addSim(samples, offset, until = Number.MAX_VALUE) {
    for (const s of samples) {
      if (s.time + offset > until) break;
      this.add(s.time + offset, Conv.toUnity(s.position));
    }
  }

  at(time) {
    const t = this._t, p = this._p;
    if (t.length === 0) return V.zero;
    if (time <= t[0]) return p[0].clone();
    if (time >= t[t.length - 1]) return p[p.length - 1].clone();
    let lo = 0, hi = t.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (t[mid] <= time) lo = mid; else hi = mid;
    }
    const k = (time - t[lo]) / Math.max(t[hi] - t[lo], 1e-5);
    return V.lerp(p[lo], p[hi], k);
  }

  velocityAt(time) {
    const h = 0.02;
    return V.div(V.sub(this.at(time + h), this.at(time - h)), 2 * h);
  }

  /** Appends a ballistic arc from the current end (used for throws and balls carrying into the crowd). */
  addArc(from, to, t0, t1, apex) {
    const n = 24;
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      const p = V.lerp(from, to, k);
      p.y += 4 * apex * k * (1 - k);
      this.add(Mathf.lerp(t0, t1, k), p);
    }
  }

  /** Free flight with drag and damped bounces; returns where it first lands (with .t, its time), or null. */
  addBallistic(from, velocity, t0, duration, floorY = 0.036) {
    const p = from.clone();
    const v = velocity.clone();
    const dt = 1 / 60;
    let land = null;
    for (let t = dt; t <= duration; t += dt) {
      v.y -= 9.81 * dt;
      v.multiplyScalar(1 - 0.08 * dt);
      p.addScaledVector(v, dt);
      if (p.y < floorY) {
        p.y = floorY;
        if (!land) { land = p.clone(); land.t = t0 + t; }
        v.y = -v.y * 0.35;
        v.x *= 0.7;
        v.z *= 0.7;
      }
      this.add(t0 + t, p);
    }
    return land;
  }
}
