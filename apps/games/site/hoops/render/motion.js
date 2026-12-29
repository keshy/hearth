// Motion matching: a few times a second each player jumps to the captured frame that best fits how he
// is standing and where he is going, and the join is smoothed over. Shots play their own clips.
import * as THREE from "../vendor/three.module.js";

const ASSETS = new URL("../assets/", import.meta.url);
const KINDS = ["idle", "run", "dribble", "defend", "act"];
const AHEAD = [6, 12, 20];                         // frames into the future that are compared
const DIMS = 4 + 6 + 2 + AHEAD.length * 4;         // feet, foot speeds, hip speed, path and heading
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawOf = (x, y, z, w) => Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y));

export async function loadMotion(body) {
  const [info, bin] = await Promise.all([
    fetch(new URL("motion.json", ASSETS)).then((r) => r.json()),
    fetch(new URL("motion.bin", ASSETS)).then((r) => r.arrayBuffer()),
  ]);
  return prepare(info, bin, body);
}

/** Unpacks the clips, adds a mirrored copy of each, and works out what matching compares. */
export function prepare(info, bin, body) {
  const nb = info.bones.length, total = info.frames * 2, ints = new Int16Array(bin), bytes = new Uint8Array(bin), stride = info.stride / 2;
  const hips = new Float32Array(total * 3), quat = new Float32Array(total * nb * 4), planted = new Uint8Array(total), clipOf = new Uint16Array(total);
  const swap = info.bones.map((n) => info.bones.indexOf(/[LR]$/.test(n) && n !== "L" ? n.slice(0, -1) + (n.endsWith("L") ? "R" : "L") : n)).map((i, k) => (i < 0 ? k : i));
  const clips = [];
  for (const mirror of [0, 1]) for (const c of info.clips) {
    const start = c.start + mirror * info.frames;
    clips.push({ ...c, start, end: start + c.frames, mirror, code: KINDS.indexOf(c.kind) });
    for (let f = 0; f < c.frames; f++) {
      const from = (c.start + f) * stride, to = start + f, flip = mirror ? -1 : 1;
      hips[to * 3] = ints[from] * info.unit * flip; hips[to * 3 + 1] = ints[from + 1] * info.unit; hips[to * 3 + 2] = ints[from + 2] * info.unit;
      const on = bytes[(c.start + f) * info.stride + 6];
      planted[to] = mirror ? ((on & 1) << 1) | (on >> 1) : on;
      clipOf[to] = clips.length - 1;
      for (let b = 0; b < nb; b++) {
        const q = from + 4 + (mirror ? swap[b] : b) * 4, o = (to * nb + b) * 4;
        quat[o] = ints[q] / 32767; quat[o + 1] = (ints[q + 1] / 32767) * flip; quat[o + 2] = (ints[q + 2] / 32767) * flip; quat[o + 3] = ints[q + 3] / 32767;
      }
    }
  }

  // Feet, by walking down the skeleton.
  const index = (n) => body.bones.findIndex((b) => b.name === n), rest = body.joints.athletic, q = new THREE.Quaternion(), v = new THREE.Vector3(), w = new THREE.Quaternion();
  const chains = ["L", "R"].map((s) => [`thigh${s}`, `shin${s}`, `foot${s}`].map((n) => ({ bone: info.bones.indexOf(n), off: new THREE.Vector3(...rest[index(n)]).sub(new THREE.Vector3(...rest[body.bones[index(n)].parent])) })));
  const feet = new Float32Array(total * 6), yaw = new Float32Array(total), root = new Float32Array(total * 2), lift = new Float32Array(total), ankle = rest[index("footL")][1];
  for (let f = 0; f < total; f++) chains.forEach((chain, s) => {
    w.fromArray(quat, f * nb * 4); let x = hips[f * 3], y = hips[f * 3 + 1], z = hips[f * 3 + 2];
    for (const { bone, off } of chain) { v.copy(off).applyQuaternion(w); x += v.x; y += v.y; z += v.z; w.multiply(q.fromArray(quat, (f * nb + bone) * 4)); }
    feet.set([x, y, z], f * 6 + s * 3);
  });
  for (const c of clips) {
    // The root is the hips with the sway and swing taken out: where the player as a whole is, and faces.
    const raw = []; let last = 0;
    for (let f = c.start; f < c.end; f++) { const o = f * nb * 4, a = yawOf(quat[o], quat[o + 1], quat[o + 2], quat[o + 3]); last = f === c.start ? a : last + wrap(a - last); raw.push(last); }
    for (let i = 0; i < c.frames; i++) {
      let a = 0, x = 0, z = 0, k = 0;
      for (let j = Math.max(0, i - 6); j <= Math.min(c.frames - 1, i + 6); j++) { const g = Math.exp(-((j - i) ** 2) / 18); a += raw[j] * g; x += hips[(c.start + j) * 3] * g; z += hips[(c.start + j) * 3 + 2] * g; k += g; }
      const f = c.start + i;
      yaw[f] = a / k; root[f * 2] = x / k; root[f * 2 + 1] = z / k;
      lift[f] = Math.max(0, Math.min(feet[f * 6 + 1], feet[f * 6 + 4]) - ankle - 0.03);
    }
  }

  // What is compared, all seen from the root.
  const feature = new Float32Array(total * DIMS), usable = new Uint8Array(total), speed = new Float32Array(total);
  for (const c of clips) for (let f = c.start; f < c.end; f++) {
    const cos = Math.cos(yaw[f]), sin = Math.sin(yaw[f]), local = (x, z) => [x * cos - z * sin, x * sin + z * cos], o = f * DIMS;
    const n = Math.min(c.end - 1, f + 1), p = Math.max(c.start, f - 1), dt = Math.max(1, n - p) / info.rate;
    const L = local(feet[f * 6] - root[f * 2], feet[f * 6 + 2] - root[f * 2 + 1]), R = local(feet[f * 6 + 3] - root[f * 2], feet[f * 6 + 5] - root[f * 2 + 1]);
    feature.set([...L, ...R], o);
    for (const s of [0, 1]) { const k = s * 3, m = local((feet[n * 6 + k] - feet[p * 6 + k]) / dt, (feet[n * 6 + k + 2] - feet[p * 6 + k + 2]) / dt); feature.set([m[0], (feet[n * 6 + k + 1] - feet[p * 6 + k + 1]) / dt, m[1]], o + 4 + s * 3); }
    const hv = local((root[n * 2] - root[p * 2]) / dt, (root[n * 2 + 1] - root[p * 2 + 1]) / dt);
    feature.set(hv, o + 10); speed[f] = Math.hypot(...hv);
    AHEAD.forEach((a, i) => {
      // Past the end of a clip, carry on as it was going.
      const t = Math.min(c.end - 1, f + a), over = (f + a - t) / info.rate, at = local(root[t * 2] - root[f * 2], root[t * 2 + 1] - root[f * 2 + 1]), h = yaw[t] - yaw[f];
      feature.set([at[0] + hv[0] * over, at[1] + hv[1] * over, Math.sin(h), Math.cos(h)], o + 12 + i * 4);
    });
    usable[f] = c.kind !== "act" && f < c.end - 7 ? 1 : 0;
  }
  // Even out the units, then weight what matters: the path first, then not sliding the feet.
  const weight = new Float32Array(DIMS), WEIGHTS = [1, 1, 1, 1, 0.8, 0.6, 0.8, 0.8, 0.6, 0.8, 1.6, 1.6, 0.9, 0.9, 0.8, 0.8, 1.2, 1.2, 1, 1, 1.4, 1.4, 1.2, 1.2];
  for (let d = 0; d < DIMS; d++) {
    let m = 0, s = 0, n = 0;
    for (let f = 0; f < total; f++) if (usable[f]) { m += feature[f * DIMS + d]; n++; }
    m /= n;
    for (let f = 0; f < total; f++) if (usable[f]) s += (feature[f * DIMS + d] - m) ** 2;
    weight[d] = (WEIGHTS[d] / Math.max(0.05, Math.sqrt(s / n))) ** 2;
  }
  const acts = Object.fromEntries([0, 1].flatMap((mirror) => clips.filter((c) => c.name && c.mirror === mirror).map((c) => [c.name + (mirror ? "L" : "R"), c])));
  return { ...info, nb, total, hips, quat, planted, clips, clipOf, yaw, root, lift, feature, usable, speed, weight, acts };
}

/** One player's place in the captured motion. */
export class Mover {
  constructor(data, seed = 0) {
    this.m = data;
    this.frame = data.clips.find((c) => c.kind === "idle").start + (seed % 8);
    this.wait = (seed % 10) * 0.012;
    this.rate = 1; this.act = null;
    this.pose = new Float32Array(data.nb * 4); this.hips = new Float32Array(3);
    this.off = new Float32Array(data.nb * 4); this.offHips = new Float32Array(3); this.fade = 0; this.long = 0.25;
    this.goal = new Float32Array(DIMS);
    for (let i = 3; i < this.off.length; i += 4) this.off[i] = 1;
    this.sample(this.frame, this.pose, this.hips);
  }

  /** Pose at a fractional frame, with the root's travel and heading taken out. */
  sample(frame, pose, hips) {
    const { m } = this, nb = m.nb, c = m.clips[m.clipOf[Math.floor(frame)]], a = Math.floor(frame), b = Math.min(c.end - 1, a + 1), t = frame - a;
    for (let i = 0; i < nb * 4; i++) pose[i] = m.quat[a * nb * 4 + i] * (1 - t) + m.quat[b * nb * 4 + i] * t;
    for (let i = 0; i < nb; i++) norm(pose, i * 4);
    const yaw = m.yaw[a] * (1 - t) + m.yaw[b] * t, h = -yaw / 2, sy = Math.sin(h), cy = Math.cos(h), [x, y, z, w] = pose;
    pose[0] = cy * x + sy * z; pose[1] = cy * y + sy * w; pose[2] = cy * z - sy * x; pose[3] = cy * w - sy * y;
    const lerp = (k) => m.hips[a * 3 + k] * (1 - t) + m.hips[b * 3 + k] * t, dx = lerp(0) - (m.root[a * 2] * (1 - t) + m.root[b * 2] * t), dz = lerp(2) - (m.root[a * 2 + 1] * (1 - t) + m.root[b * 2 + 1] * t), cos = Math.cos(yaw), sin = Math.sin(yaw);
    hips[0] = dx * cos - dz * sin; hips[1] = lerp(1) - (m.lift[a] * (1 - t) + m.lift[b] * t) * (c.kind === "act" ? 1 : 0); hips[2] = dx * sin + dz * cos;
  }

  /** Moves to another frame, remembering the difference so it can be eased away. */
  cut(frame, long = 0.25) {
    const now = this.pose.slice(), at = this.hips.slice();
    this.frame = frame;
    this.sample(frame, this.pose, this.hips);
    for (let i = 0; i < this.m.nb; i++) {
      const o = i * 4, [ax, ay, az, aw] = [now[o], now[o + 1], now[o + 2], now[o + 3]], [bx, by, bz, bw] = [-this.pose[o], -this.pose[o + 1], -this.pose[o + 2], this.pose[o + 3]];
      const q = [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], s = q[3] < 0 ? -1 : 1;
      for (let k = 0; k < 4; k++) this.off[o + k] = q[k] * s;
    }
    for (let k = 0; k < 3; k++) this.offHips[k] = at[k] - this.hips[k];
    this.fade = this.long = long;
  }

  /**
   * Moves on by dt. move: { vx, vz, wx, wz, turn, kinds, mirror }: speed now and wanted, both seen from
   * the player (x to his left, z ahead), how fast he is turning, which kinds of clip suit and which hand.
   */
  step(dt, move) {
    const { m } = this;
    if (this.act) {
      this.frame = Math.min(this.act.clip.end - 1.001, this.act.clip.start + this.act.at);
    } else {
      const c = m.clips[m.clipOf[Math.floor(this.frame)]], pace = Math.hypot(move.vx, move.vz), own = m.speed[Math.floor(this.frame)];
      this.rate += ((own > 0.6 && pace > 0.6 ? Math.min(1.35, Math.max(0.75, pace / own)) : 1) - this.rate) * Math.min(1, dt * 8);
      this.frame += dt * m.rate * this.rate;
      this.wait -= dt;
      if (this.wait <= 0 || this.frame >= c.end - 1.5) { this.wait = 0.12; this.match(move, this.frame >= c.end - 3); }
    }
    this.sample(this.frame, this.pose, this.hips);
    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt);
      const t = this.fade / this.long, k = t * t * (3 - 2 * t);
      for (let i = 0; i < m.nb; i++) {
        const o = i * 4, ax = this.off[o] * k, ay = this.off[o + 1] * k, az = this.off[o + 2] * k, aw = 1 - k + this.off[o + 3] * k, [bx, by, bz, bw] = [this.pose[o], this.pose[o + 1], this.pose[o + 2], this.pose[o + 3]];
        this.pose[o] = aw * bx + ax * bw + ay * bz - az * by; this.pose[o + 1] = aw * by - ax * bz + ay * bw + az * bx; this.pose[o + 2] = aw * bz + ax * by - ay * bx + az * bw; this.pose[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
        norm(this.pose, o);
      }
      for (let j = 0; j < 3; j++) this.hips[j] += this.offHips[j] * k;
    }
  }

  match(move, must) {
    const { m, goal } = this, now = Math.min(m.total - 1, Math.floor(this.frame)), F = m.feature, W = m.weight;
    for (let d = 0; d < 10; d++) goal[d] = F[now * DIMS + d];
    goal[10] = move.vx; goal[11] = move.vz;
    AHEAD.forEach((a, i) => {
      // Speed eases from what it is to what's wanted over about a third of a second.
      const t = a / m.rate, k = 0.16, ease = k * (1 - Math.exp(-t / k)), h = move.turn * Math.min(t, 0.45), o = 12 + i * 4;
      goal[o] = move.wx * t + (move.vx - move.wx) * ease; goal[o + 1] = move.wz * t + (move.vz - move.wz) * ease;
      goal[o + 2] = Math.sin(h); goal[o + 3] = Math.cos(h);
    });
    const cost = (f, best) => { let s = 0; for (let d = 0, o = f * DIMS; d < DIMS; d++) { const e = F[o + d] - goal[d]; s += e * e * W[d]; if (s >= best) return s; } return s; };
    let best = Infinity, at = -1;
    for (const c of m.clips) {
      const extra = move.kinds[c.kind];
      if (extra === undefined || (move.mirror !== undefined && c.kind === "dribble" && c.mirror !== move.mirror)) continue;
      for (let f = c.start; f < c.end; f++) if (m.usable[f]) { const s = cost(f, best - extra); if (s + extra < best) { best = s + extra; at = f; } }
    }
    // Staying put is worth a little: needless jumps look nervous.
    const here = m.clips[m.clipOf[now]], stay = here.kind in move.kinds && m.usable[now] && !must ? cost(now, Infinity) + move.kinds[here.kind] : Infinity;
    if (at >= 0 && best < stay * 0.82 - 0.3 && Math.abs(at - now) > 3) this.cut(at);
  }

  /** Plays a one-off clip; call at() each frame with the clip frame it should be on. */
  play(name, hand, at, long = 0.14) {
    const clip = this.m.acts[name + (hand < 0 ? "L" : "R")];
    if (this.act?.clip !== clip) { this.act = { clip, at }; this.cut(clip.start + at, long); } else this.act.at = at;
  }

  stop(long = 0.28) {
    if (!this.act) return;
    this.act = null; this.wait = 0;
    this.pending = long;
  }

  get planted() { return this.m.planted[Math.floor(this.frame)]; }
}

function norm(q, o) { const n = Math.hypot(q[o], q[o + 1], q[o + 2], q[o + 3]) || 1; q[o] /= n; q[o + 1] /= n; q[o + 2] /= n; q[o + 3] /= n; }
