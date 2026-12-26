// Slow-motion replays. The recorder copies every joint, the ball and the stumps each frame of a
// delivery, so a replay shows exactly what happened, whatever the match has moved on to since.

import { THREE, Mathf, V } from "../core/Unity.js";

const Stride = 7;
/** Recording rate cap and length: enough for any ball, without growing on a fast screen. */
const MinGap = 1 / 45, MaxFrames = 700;

export class ReplayRecorder {
  constructor() {
    this._nodes = [];
    this._frames = [];
    this._times = [];
    this._pool = [];
  }

  get count() { return this._times.length; }
  get start() { return this._times[0] ?? 0; }
  get end() { return this._times[this._times.length - 1] ?? 0; }

  /** Forgets the last ball and follows these objects (and everything under them). */
  begin(roots) {
    this.clear();
    for (const r of roots) r?.traverse((o) => { if (!o.isMesh || r === o) this._nodes.push(o); });
  }

  clear() {
    this._pool.push(...this._frames);
    this._frames = [];
    this._times = [];
    this._nodes = [];
  }

  record(t) {
    const n = this._times.length;
    if (n >= MaxFrames || this._nodes.length === 0 || (n > 0 && t - this._times[n - 1] < MinGap)) return;
    const size = this._nodes.length * Stride;
    let f = this._pool.pop();
    if (!f || f.length < size) f = new Float32Array(size);
    for (let i = 0, k = 0; i < this._nodes.length; i++, k += Stride) {
      const { position: p, quaternion: q } = this._nodes[i];
      f[k] = p.x; f[k + 1] = p.y; f[k + 2] = p.z;
      f[k + 3] = q.x; f[k + 4] = q.y; f[k + 5] = q.z; f[k + 6] = q.w;
    }
    this._frames.push(f);
    this._times.push(t);
  }

  /** Puts everything back where it was at time t. */
  apply(t) {
    const n = this._times.length;
    if (n === 0) return;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this._times[mid] <= t) lo = mid; else hi = mid; }
    const span = this._times[hi] - this._times[lo];
    const k = span > 0 ? Mathf.clamp01((t - this._times[lo]) / span) : 1;
    const a = this._frames[lo], b = this._frames[hi];
    for (let i = 0, j = 0; i < this._nodes.length; i++, j += Stride) {
      const o = this._nodes[i];
      o.position.set(a[j] + (b[j] - a[j]) * k, a[j + 1] + (b[j + 1] - a[j + 1]) * k, a[j + 2] + (b[j + 2] - a[j + 2]) * k);
      _qa.set(a[j + 3], a[j + 4], a[j + 5], a[j + 6]);
      _qb.set(b[j + 3], b[j + 4], b[j + 5], b[j + 6]);
      o.quaternion.slerpQuaternions(_qa, _qb, k);
    }
  }
}

const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();

/** Vertical field of view (degrees) that fits a width and height (m) at a distance, on any screen shape. */
export function fitFov(width, height, distance) {
  const aspect = window.innerWidth / Math.max(1, window.innerHeight);
  const half = Math.max(height / 2, width / 2 / aspect);
  return Mathf.clamp(2 * Math.atan(half / Math.max(distance, 1)) * Mathf.Rad2Deg, 6, 75);
}

/** A camera that stands at pos and pans with look(), keeping width x height metres in shot. */
export function panShot(pos, look, width, height) {
  return () => {
    const at = look();
    return { pos: pos.clone(), look: at, fov: fitFov(width, height, V.distance(pos, at)) };
  };
}

