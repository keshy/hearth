// A body going limp. The joints become points joined by sticks (Verlet
// integration) that fall, fold at the knees and waist, slump against walls
// and come to rest on whatever's below; the skeleton then follows the points.
// It's only for show: nothing in the game depends on where a body ends up.

import * as THREE from "three";
import { aimBone, setWorldQuat } from "./bones.js";

const STEP = 1 / 120;
const PASSES = 8;
const REST = 4; // seconds until a body stops moving for good

// Joint -> how far its skin is from the bone, and how heavy it is.
const POINTS = {
  Hips: [0.115, 3], Spine2: [0.13, 3], Neck: [0.07, 1.5], HeadTip: [0.1, 1.2],
  LeftArm: [0.08, 1.5], RightArm: [0.08, 1.5], LeftForeArm: [0.05, 0.7], RightForeArm: [0.05, 0.7], LeftHand: [0.045, 0.5], RightHand: [0.045, 0.5],
  LeftUpLeg: [0.1, 2], RightUpLeg: [0.1, 2], LeftLeg: [0.065, 1.1], RightLeg: [0.065, 1.1], LeftFoot: [0.06, 0.7], RightFoot: [0.06, 0.7],
  LeftToeBase: [0.035, 0.3], RightToeBase: [0.035, 0.3],
};

const v = (a) => new THREE.Vector3().copy(a);

// The way a set of three joints faces: right, up and the rest.
function facing(l, r, top, out = new THREE.Quaternion()) {
  const x = new THREE.Vector3().subVectors(r, l).normalize();
  const mid = new THREE.Vector3().addVectors(l, r).multiplyScalar(0.5);
  const y = new THREE.Vector3().subVectors(top, mid);
  y.addScaledVector(x, -y.dot(x)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export class Ragdoll {
  // front: the way they faced; vel: how they were moving; push: the direction
  // of the shot; head: it hit them in the head.
  constructor(bones, world, { front, vel = [0, 0, 0], push = null, head = false }) {
    this.bones = bones;
    this.world = world;
    this.front = front;
    this.time = 0;
    this.still = 0;
    this.left = 0;
    this.p = {};
    const at = (n) => bones[n].getWorldPosition(new THREE.Vector3());
    const tip = at("Head").sub(at("Neck")).normalize().multiplyScalar(0.17).add(at("Head"));
    for (const [n, [r, m]] of Object.entries(POINTS)) {
      const pos = n === "HeadTip" ? tip : at(n);
      this.p[n] = { pos, old: v(pos), r, w: 1 / m };
    }
    const p = this.p;
    // Which way everything was turned when it started.
    this.start = { hips: facing(p.LeftUpLeg.pos, p.RightUpLeg.pos, p.Hips.pos).invert(), chest: facing(p.LeftArm.pos, p.RightArm.pos, p.Spine2.pos, new THREE.Quaternion()).invert() };
    this.turned = {};
    this.local = {};
    for (const [n, b] of Object.entries(bones)) {
      this.turned[n] = b.getWorldQuaternion(new THREE.Quaternion());
      this.local[n] = b.quaternion.clone();
    }
    // Sticks keep their length; ropes only stop joints folding too far.
    this.sticks = [];
    const stick = (a, b, stiff = 1) => this.sticks.push([p[a], p[b], p[a].pos.distanceTo(p[b].pos), stiff]);
    const rigid = (...n) => n.forEach((a, i) => n.slice(i + 1).forEach((b) => stick(a, b)));
    rigid("Hips", "LeftUpLeg", "RightUpLeg");
    rigid("Spine2", "LeftArm", "RightArm", "Neck");
    stick("Hips", "Spine2");
    stick("Neck", "HeadTip");
    for (const s of ["Left", "Right"]) {
      const o = s === "Left" ? "Right" : "Left";
      stick(`${s}Arm`, `${s}ForeArm`);
      stick(`${s}ForeArm`, `${s}Hand`);
      stick(`${s}UpLeg`, `${s}Leg`);
      stick(`${s}Leg`, `${s}Foot`);
      stick(`${s}Foot`, `${s}ToeBase`);
      stick(`${s}UpLeg`, `${s}Arm`, 0.12); // a waist that bends, but not freely
      stick(`${s}UpLeg`, `${o}Arm`, 0.12);
      stick(`${s}Leg`, `${s}ToeBase`, 0.15);
    }
    this.apart = [];
    const apart = (a, b, d) => this.apart.push([p[a], p[b], d]);
    const len = (...n) => n.slice(1).reduce((t, x, i) => t + p[n[i]].pos.distanceTo(p[x].pos), 0);
    apart("HeadTip", "LeftArm", 0.2);
    apart("HeadTip", "RightArm", 0.2);
    apart("HeadTip", "Spine2", 0.3);
    apart("LeftLeg", "RightLeg", 0.15);
    apart("LeftFoot", "RightFoot", 0.16);
    for (const s of ["Left", "Right"]) {
      apart(`${s}UpLeg`, `${s}Foot`, len(`${s}UpLeg`, `${s}Leg`, `${s}Foot`) * 0.62);
      apart(`${s}Arm`, `${s}Hand`, len(`${s}Arm`, `${s}ForeArm`, `${s}Hand`) * 0.45);
      apart(`${s}Leg`, "Spine2", 0.56);
      apart(`${s}Hand`, "Spine2", 0.2);
      apart(`${s}Hand`, "Hips", 0.2);
      apart(`${s}ForeArm`, "Spine2", 0.22);
    }
    // Once down, legs and waist ease out straight instead of staying balled up.
    this.ease = [];
    for (const s of ["Left", "Right"]) {
      const thigh = len(`${s}UpLeg`, `${s}Leg`);
      this.ease.push([p[`${s}UpLeg`], p[`${s}Foot`], (thigh + len(`${s}Leg`, `${s}Foot`)) * (0.84 + Math.random() * 0.14)]);
      this.ease.push([p[`${s}Leg`], p.Spine2, (thigh + len("Hips", "Spine2")) * (0.8 + Math.random() * 0.16)]);
    }
    // They keep moving the way they were, knocked along by the shot.
    const jolt = head ? { HeadTip: 3.2, Neck: 1.8, Spine2: 0.9, LeftArm: 0.9, RightArm: 0.9 } : { Spine2: 1.7, LeftArm: 1.7, RightArm: 1.7, Neck: 1.5, HeadTip: 0.9, Hips: 0.7 };
    const twist = (Math.random() - 0.5) * 1.6;
    for (const [n, q] of Object.entries(p)) {
      const k = push ? jolt[n] || 0 : 0;
      const side = n.startsWith("Left") ? twist : n.startsWith("Right") ? -twist : 0;
      const move = [vel[0] * 0.8, vel[1] * 0.5, vel[2] * 0.8];
      const f = push || [Math.random() - 0.5, 0, Math.random() - 0.5];
      for (let i = 0; i < 3; i++) q.old.setComponent(i, q.pos.getComponent(i) - (move[i] + (i === 1 ? 0 : f[i] * (k + side * (n.endsWith("Arm") ? 1 : 0)))) * STEP);
    }
  }

  update(dt) {
    if (this.time > REST || this.still > 0.5) return;
    this.left = Math.min(this.left + dt, 0.1);
    let n = 0;
    for (; this.left >= STEP; this.left -= STEP, n++) this.step();
    if (n) this.pose();
  }

  step() {
    this.time += STEP;
    const pts = Object.values(this.p);
    // Free to fall at first, then heavy, then settling for good.
    const keep = this.time < 0.4 ? 0.996 : this.time < REST - 1 ? 0.98 : 0.95;
    let fastest = 0;
    for (const q of pts) {
      const dx = (q.pos.x - q.old.x) * keep, dy = (q.pos.y - q.old.y) * keep, dz = (q.pos.z - q.old.z) * keep;
      fastest = Math.max(fastest, Math.abs(dx) + Math.abs(dy) + Math.abs(dz));
      q.old.copy(q.pos);
      q.pos.x += dx;
      q.pos.y += dy - 9.8 * STEP * STEP;
      q.pos.z += dz;
    }
    this.still = this.time > 1 && fastest < 0.05 * STEP ? this.still + STEP : 0;
    const { hips, chest: torso } = this.turns();
    const knee = v(this.front).applyQuaternion(hips), chest = v(this.front).applyQuaternion(torso);
    for (let i = 0; i < PASSES; i++) {
      for (const [a, b, d, k] of this.sticks) this.pull(a, b, d, k);
      for (const [a, b, d] of this.apart) if (a.pos.distanceToSquared(b.pos) < d * d) this.pull(a, b, d, 0.5);
      if (this.time > 0.35) for (const [a, b, d] of this.ease) if (a.pos.distanceToSquared(b.pos) < d * d) this.pull(a, b, d, 0.003);
      if (i % 2 === 0) this.joints(knee, chest);
      if (i % 4 === 3) for (const q of pts) this.collide(q);
    }
  }

  pull(a, b, d, k) {
    const x = b.pos.x - a.pos.x, y = b.pos.y - a.pos.y, z = b.pos.z - a.pos.z;
    const len = Math.hypot(x, y, z) || 1e-6;
    const f = ((len - d) / len / (a.w + b.w)) * k;
    a.pos.x += x * f * a.w; a.pos.y += y * f * a.w; a.pos.z += z * f * a.w;
    b.pos.x -= x * f * b.w; b.pos.y -= y * f * b.w; b.pos.z -= z * f * b.w;
  }

  // Knees only bend forward and elbows only back.
  joints(knee, chest) {
    const p = this.p;
    for (const s of ["Left", "Right"]) {
      this.hinge(p[`${s}UpLeg`], p[`${s}Leg`], p[`${s}Foot`], knee, 1);
      this.hinge(p[`${s}Arm`], p[`${s}ForeArm`], p[`${s}Hand`], chest, -1);
    }
  }
  hinge(a, m, b, dir, sign) {
    const mid = v(a.pos).add(b.pos).multiplyScalar(0.5);
    const off = v(m.pos).sub(mid).dot(dir) * sign;
    if (off >= 0) return;
    const f = -off * 0.25 * sign;
    m.pos.addScaledVector(dir, f);
    a.pos.addScaledVector(dir, -f * 0.5);
    b.pos.addScaledVector(dir, -f * 0.5);
  }

  collide(q) {
    const P = q.pos, r = q.r, w = this.world;
    const rub = (k) => { q.old.x += (P.x - q.old.x) * k; q.old.y += (P.y - q.old.y) * k; q.old.z += (P.z - q.old.z) * k; };
    for (const b of w.near(P.x - r, P.z - r, P.x + r, P.z + r)) {
      if (b.kind === "void") continue;
      const cx = Math.min(b.max[0], Math.max(b.min[0], P.x)), cy = Math.min(b.max[1], Math.max(b.min[1], P.y)), cz = Math.min(b.max[2], Math.max(b.min[2], P.z));
      const dx = P.x - cx, dy = P.y - cy, dz = P.z - cz;
      const d = Math.hypot(dx, dy, dz);
      if (d >= r) continue;
      if (d > 1e-6) {
        const k = (r - d) / d;
        P.x += dx * k; P.y += dy * k; P.z += dz * k;
      } else {
        // Its middle is inside: out by the nearest face (never down through one).
        const out = [[P.x - b.min[0], 0, -1], [b.max[0] - P.x, 0, 1], [b.max[1] - P.y, 1, 1], [P.z - b.min[2], 2, -1], [b.max[2] - P.z, 2, 1]].sort((m, n) => m[0] - n[0])[0];
        P.setComponent(out[1], P.getComponent(out[1]) + (out[0] + r) * out[2]);
      }
      rub(0.25);
    }
    if (P.y < r && !w.voidAt(P.x, P.z)) {
      P.y = r;
      rub(0.3);
    }
  }

  // turns is how far the hips and chest have turned since the fall began.
  turns() {
    const p = this.p;
    return {
      hips: facing(p.LeftUpLeg.pos, p.RightUpLeg.pos, p.Hips.pos).multiply(this.start.hips),
      chest: facing(p.LeftArm.pos, p.RightArm.pos, p.Spine2.pos).multiply(this.start.chest),
    };
  }

  // pose bends the skeleton to match the points.
  pose() {
    const p = this.p, B = this.bones;
    const { hips, chest } = this.turns();
    for (const [n, q] of Object.entries(this.local)) B[n].quaternion.copy(q);
    B.Hips.position.copy(B.Hips.parent.worldToLocal(v(p.Hips.pos)));
    setWorldQuat(B.Hips, hips.clone().multiply(this.turned.Hips));
    ["Spine", "Spine1", "Spine2"].forEach((n, i) => setWorldQuat(B[n], hips.clone().slerp(chest, (i + 1) / 3).multiply(this.turned[n])));
    const aim = (bone, child, from, to) => {
      const at = B[bone].getWorldPosition(new THREE.Vector3());
      const childAt = B[child].getWorldPosition(new THREE.Vector3());
      aimBone(B[bone], childAt, at.add(p[to].pos).sub(p[from].pos));
    };
    aim("Neck", "Head", "Neck", "HeadTip");
    for (const s of ["Left", "Right"]) {
      aim(`${s}Arm`, `${s}ForeArm`, `${s}Arm`, `${s}ForeArm`);
      aim(`${s}ForeArm`, `${s}Hand`, `${s}ForeArm`, `${s}Hand`);
      aim(`${s}UpLeg`, `${s}Leg`, `${s}UpLeg`, `${s}Leg`);
      aim(`${s}Leg`, `${s}Foot`, `${s}Leg`, `${s}Foot`);
      aim(`${s}Foot`, `${s}ToeBase`, `${s}Foot`, `${s}ToeBase`);
    }
  }
}
