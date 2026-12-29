// Puts the simulation's players on screen: picks their motion, then corrects feet, hands and eyes.
import * as THREE from "../vendor/three.module.js";
import { makeBody, buildFor } from "./body.js";
import { Mover } from "./motion.js";
import { dress } from "./look.js";
import { COURT } from "../sim/court.js";

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const a = V(), b = V(), c = V(), d = V(), e = V(), f = V(), q1 = Q(), q2 = Q(), q3 = Q(), up = new THREE.Vector3(0, 1, 0);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)), wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };

/** Turns a bone in the world by the rotation that takes direction `from` to `to`. */
function swing(bone, from, to) {
  q1.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(q2); bone.parent.getWorldQuaternion(q3);
  bone.quaternion.copy(q3.invert().multiply(q1).multiply(q2));
}

/** Bends a two-bone limb so its end reaches `target`, with the joint pointing toward `pole`. */
function reach(top, mid, end, target, pole, weight = 1) {
  if (weight <= 0.001) return;
  top.updateWorldMatrix(true, false); mid.updateWorldMatrix(false, false); end.updateWorldMatrix(false, false);
  a.setFromMatrixPosition(top.matrixWorld); b.setFromMatrixPosition(mid.matrixWorld); c.setFromMatrixPosition(end.matrixWorld);
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c), goal = d.copy(c).lerp(target, weight), away = e.copy(goal).sub(a), far = clamp(away.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.996);
  away.normalize(); goal.copy(a).addScaledVector(away, far);
  const along = (l1 * l1 - l2 * l2 + far * far) / (2 * far), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  // The joint's side: where it already points, pulled toward the pole.
  f.copy(b).sub(a); f.addScaledVector(away, -f.dot(away)); if (f.lengthSq() > 1e-6) f.normalize();
  f.lerp(pole, 0.6 * weight); f.addScaledVector(away, -f.dot(away)); if (f.lengthSq() < 1e-6) f.set(0, -1, 0); f.normalize();
  const joint = f.multiplyScalar(out).add(a).addScaledVector(away, along);
  swing(top, b.clone().sub(a), joint.clone().sub(a));
  mid.updateWorldMatrix(true, false); end.updateWorldMatrix(false, false);
  b.setFromMatrixPosition(mid.matrixWorld); c.setFromMatrixPosition(end.matrixWorld);
  swing(mid, c.clone().sub(b), goal.clone().sub(b));
}

export class Figure {
  constructor(assets, player, team, away, detail) {
    this.assets = assets; this.member = player.member; this.data = player.data;
    this.dressed = dress(assets.body, team, player.data, away, detail);
    this.body = makeBody(assets.body, { height: player.data.height + 0.03, build: buildFor(player.data.height, player.data.weight), materials: this.dressed.materials, detail });
    this.group = this.body.group; this.bones = this.body.bones; this.scale = this.body.scale;
    this.mover = new Mover(assets.motion, player.id * 7 + player.data.number.length);
    this.list = assets.motion.bones.map((n) => this.bones[n]);
    this.lock = { L: null, R: null }; this.ease = { L: 0, R: 0 }; this.slip = { L: V(), R: V() };
    this.hands = { L: 0, R: 0 }; this.targets = { L: V(), R: V() };
    this.at = { x: player.p.x, z: player.p.z, face: player.face }; this.v = { x: 0, z: 0 }; this.turn = 0; this.lookAt = V(); this.gaze = 0; this.lean = 0;
    this.group.position.set(this.at.x, 0, this.at.z);
    if (this.dressed.look.band) this.addBand(team, away);
  }

  addBand(team, away) {
    const lift = [0, 0, 0.005, 0.017, 0.036][this.dressed.look.hair] ?? 0, wide = 1 + (lift * 0.85 + 0.003) / 0.082;   // over the hair, not in it
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0815, 0.083, 0.036, 32, 1, true), new THREE.MeshStandardMaterial({ color: away ? team.colors.main : "#f2f2f2", roughness: 0.9, side: THREE.DoubleSide }));
    band.scale.set(wide, 1, 1.25 * wide); band.position.set(0, 0.128, 0.022); band.rotation.x = -0.12; band.castShadow = true;
    this.bones.head.add(band);
  }

  dispose() { this.group.removeFromParent(); this.dressed.dispose(); for (const m of this.body.meshes) m.geometry.dispose(); }

  /** p: the simulation's player; s: { game, ball, dt } with ball the drawn ball's position. */
  update(p, { game, dt, focus }) {
    const act = p.act, holding = game.holder === p, m = this.mover;
    // Follow the simulation, smoothing its small corrections.
    const jump = Math.hypot(p.p.x - this.at.x, p.p.z - this.at.z) > 1.6, k = jump ? 1 : 1 - Math.exp(-dt * 22);
    this.at.x += (p.p.x - this.at.x) * k; this.at.z += (p.p.z - this.at.z) * k;
    const spin = wrap(p.face - this.at.face); this.at.face += spin * (jump ? 1 : 1 - Math.exp(-dt * 14));
    this.turn += (clamp(spin * 7, -5, 5) - this.turn) * Math.min(1, dt * 10);
    this.v.x += (p.v.x - this.v.x) * Math.min(1, dt * 14); this.v.z += (p.v.z - this.v.z) * Math.min(1, dt * 14);
    if (jump) this.lock.L = this.lock.R = null;

    const cos = Math.cos(this.at.face), sin = Math.sin(this.at.face), local = (x, z) => [x * cos - z * sin, x * sin + z * cos];
    const [vx, vz] = local(this.v.x, this.v.z), dx = p.want.x - p.p.x, dz = p.want.z - p.p.z, far = Math.hypot(dx, dz), top = act && act.type !== "cross" ? 0 : Math.min(6.4, far * 2.2) * (p.want.pace ?? 1), [wx, wz] = far > 0.05 ? local((dx / far) * top, (dz / far) * top) : [0, 0];
    const pace = Math.hypot(vx, vz), guarding = game.phase === "live" && p.team !== game.possession;
    const kinds = holding && p.dribble ? { dribble: 0, run: pace > 2.6 ? 0.8 : 9 } : pace < 0.35 && top < 0.5 ? (guarding ? { defend: 0, idle: 3.5 } : { idle: 0, defend: 9 }) : guarding && pace < 4.4 ? { defend: 0, run: 2.2 } : { run: 0, defend: 5, idle: 1 };

    this.playAct(p, act);
    m.step(dt, { vx, vz, wx, wz, turn: this.turn, kinds, mirror: holding ? (p.hand < 0 ? 1 : 0) : undefined });

    // Pose.
    this.list.forEach((bone, i) => bone.quaternion.fromArray(m.pose, i * 4));
    this.bones.hips.position.set(m.hips[0], m.hips[1] + p.h / this.scale, m.hips[2]);
    this.group.position.set(this.at.x, 0, this.at.z); this.group.rotation.y = this.at.face;
    // Lean into a change of speed or direction.
    this.lean += (clamp(((p.v.x - this.v.x) * sin + (p.v.z - this.v.z) * cos) * 0.10, -0.2, 0.2) - this.lean) * Math.min(1, dt * 9);
    this.bones.spine.quaternion.multiply(q1.setFromAxisAngle(a.set(1, 0, 0), this.lean));
    this.group.updateMatrixWorld(true);
    this.feet(p, dt);
    this.look(p, focus, dt);
    this.arms(p, game, dt);
    this.fingers(holding);
  }

  /** Shots and jumps have their own clips, stretched so the release and landing match the simulation. */
  playAct(p, act) {
    const m = this.mover;
    if (act?.type === "shot") {
      const name = act.kind === "free" ? "freethrow" : act.kind === "jumper" ? (p.id % 3 === 2 ? "jumper2" : "jumper") : "layup", clip = m.m.acts[name + "R"], { release } = clip.marks;
      const lead = Math.min(release, { jumper: 21, jumper2: 24, freethrow: 34, layup: 20 }[name]), after = act.released ? act.t - act.releasedAt : 0;
      const at = act.released ? release + after * 30 * (name === "layup" ? 0.85 : 0.9) : release - lead * (1 - clamp(act.t / act.ideal, 0, 1.04));
      m.play(name, 1, clamp(at, 0, clip.frames - 2), 0.13);
    } else if (act?.type === "jump") {
      const clip = m.m.acts.jumperR, { up: rise, release, land } = clip.marks, t = act.t - act.crouch;
      m.play("jumper", 1, t < 0 ? rise - 5 + (act.t / act.crouch) * 4 : t < act.up ? rise + (t / act.up) * (release - rise + 2) : Math.min(clip.frames - 2, release + 2 + ((t - act.up) / act.up) * (land - release - 1)), 0.10);
    } else if (act?.type === "fake") {
      const { release } = m.m.acts.jumperR.marks;
      m.play("jumper", 1, release - 20 + 13 * Math.sin(clamp(act.t / act.long, 0, 1) * Math.PI), 0.12);
    } else if (m.act) { m.act = null; m.wait = 0; m.match({ vx: 0, vz: 0, wx: 0, wz: 0, turn: 0, kinds: { idle: 0, defend: 0, run: 0.5 } }, true); }
  }

  /** Holds a planted foot where it landed, and keeps both feet out of the floor. */
  feet(p, dt) {
    const on = this.mover.planted, ankle = this.assets.body.joints.athletic[this.assets.body.bones.findIndex((x) => x.name === "footL")][1] * this.scale;
    for (const [s, bit] of [["L", 1], ["R", 2]]) {
      const foot = this.bones[`foot${s}`], at = V().setFromMatrixPosition(foot.matrixWorld), down = (on & bit) && p.h < 0.02;
      if (down && !this.lock[s]) { this.lock[s] = V().copy(at).add(this.slip[s]); this.lock[s].y = Math.max(ankle, Math.min(at.y, ankle + 0.03)); }
      if (this.lock[s] && (!down || Math.hypot(this.lock[s].x - at.x, this.lock[s].z - at.z) > 0.32)) { this.slip[s].copy(this.lock[s]).sub(at); this.lock[s] = null; }
      if (this.lock[s]) this.slip[s].copy(this.lock[s]).sub(at); else this.slip[s].multiplyScalar(Math.exp(-dt * 13));
      const goal = V().copy(at).add(this.slip[s]);
      goal.y = Math.max(goal.y, ankle + Math.max(0, p.h - 0.02));
      if (goal.distanceToSquared(at) < 1e-6) continue;
      foot.getWorldQuaternion(q1); const keep = q1.clone();
      reach(this.bones[`thigh${s}`], this.bones[`shin${s}`], foot, goal, c.set(Math.sin(this.at.face), 0.1, Math.cos(this.at.face)).clone());
      foot.parent.getWorldQuaternion(q3); foot.quaternion.copy(q3.invert().multiply(keep));
      foot.updateWorldMatrix(true, true);
    }
  }

  /** Eyes on the ball, within what a neck can do. */
  look(p, focus, dt) {
    if (!focus) return;
    this.lookAt.lerp(focus, 1 - Math.exp(-dt * 7));
    const head = this.bones.head; a.setFromMatrixPosition(head.matrixWorld);
    head.getWorldQuaternion(q1); b.set(0, 0, 1).applyQuaternion(q1);
    c.copy(this.lookAt).sub(a); if (c.lengthSq() < 0.05) return;
    const yaw = clamp(wrap(Math.atan2(c.x, c.z) - Math.atan2(b.x, b.z)), -1.1, 1.1), pitch = clamp(Math.atan2(c.y, Math.hypot(c.x, c.z)) - Math.asin(clamp(b.y / b.length(), -1, 1)), -0.5, 0.7);
    const side = d.crossVectors(up, b).normalize().clone();
    for (const [bone, share] of [[this.bones.neck, 0.35], [head, 0.45]]) {
      bone.getWorldQuaternion(q2); bone.parent.getWorldQuaternion(q3);
      q1.setFromAxisAngle(up, yaw * share).multiply(Q().setFromAxisAngle(side, -pitch * share));
      bone.quaternion.copy(q3.invert().multiply(q1).multiply(q2)); bone.updateWorldMatrix(false, true);
    }
  }

  /** Hands meet the ball: dribbling, holding, shooting, passing, reaching and contesting. */
  arms(p, game, dt) {
    const ball = game.ball.p, act = p.act, holding = game.holder === p, tall = p.data.height, r = COURT.ballRadius;
    const fwd = V().set(Math.sin(this.at.face), 0, Math.cos(this.at.face)), left = V().set(Math.cos(this.at.face), 0, -Math.sin(this.at.face));
    const want = { L: 0, R: 0 }, put = (s, x, y, z, w = 1) => { this.targets[s].set(x, y, z); want[s] = w; };
    const centre = V().set(ball.x, ball.y, ball.z), wrist = 0.165 * this.scale;
    if (holding && act?.type === "shot") {
      const t = clamp(act.t / act.ideal, 0, 1);
      if (act.kind === "dunk") { const s = "R"; put(s, centre.x - fwd.x * 0.09, centre.y + 0.02 - wrist * 0.6, centre.z - fwd.z * 0.09); if (t < 0.45) put("L", centre.x + left.x * r, centre.y - 0.05, centre.z + left.z * r, 1 - t * 2); }
      else {
        // Shooting hand under and behind the ball, the other on its side until it goes.
        const under = smooth(t * 1.4);
        put("R", centre.x - fwd.x * (0.13 + 0.02 * under) - left.x * 0.04 * (1 - under), centre.y - 0.10 - 0.05 * under, centre.z - fwd.z * (0.13 + 0.02 * under) - left.z * 0.04 * (1 - under));
        put("L", centre.x + left.x * (r + 0.02) - fwd.x * 0.08, centre.y - 0.10, centre.z + left.z * (r + 0.02) - fwd.z * 0.08, act.kind === "layup" ? 1 - smooth((t - 0.4) * 3) : 1);
      }
    } else if (holding && p.dribble) {
      // The hand rides the top half of the bounce and waits above for it to come back.
      const s = p.hand > 0 ? "R" : "L", low = tall * 0.36;
      put(s, centre.x - fwd.x * 0.07, Math.max(centre.y + r * 0.9, low + r) + 0.03, centre.z - fwd.z * 0.07, 0.95);
    } else if (holding) {
      put("R", centre.x - left.x * (r + 0.015) - fwd.x * 0.10, centre.y - 0.02, centre.z - left.z * (r + 0.015) - fwd.z * 0.10);
      put("L", centre.x + left.x * (r + 0.015) - fwd.x * 0.10, centre.y - 0.02, centre.z + left.z * (r + 0.015) - fwd.z * 0.10);
    } else if (act?.type === "pass") {
      const w = 1 - smooth((act.t - 0.12) / 0.22), out = 0.34 + 0.24 * smooth(act.t / 0.08), y = tall * 0.68;
      for (const [s, n] of [["L", 1], ["R", -1]]) put(s, this.at.x + fwd.x * out + left.x * 0.13 * n, y, this.at.z + fwd.z * out + left.z * 0.13 * n, w);
    } else if (act?.type === "jump" || (act?.type === "shot" && act.kind === "dunk")) {
      const w = act.type === "jump" ? smooth(act.t / 0.14) * (1 - smooth((act.t - act.long + 0.22) / 0.2)) : 1 - smooth((act.t - act.releasedAt - 0.25) / 0.25), y = tall * 1.22 + p.h, near = centre.distanceTo(this.group.position) < 3.4;
      for (const [s, n] of [["L", 1], ["R", -1]]) { const h = V().set(this.at.x + fwd.x * 0.2 + left.x * 0.15 * n, y, this.at.z + fwd.z * 0.2 + left.z * 0.15 * n); if (near && act.type === "jump") h.lerp(centre, clamp(1.3 - h.distanceTo(centre), 0, 0.85)); put(s, h.x, h.y - wrist * 0.4, h.z, w * (act.type === "jump" || s === "R" ? 1 : 0)); }
    } else if (act?.type === "reach") {
      put(p.id % 2 ? "L" : "R", centre.x, clamp(centre.y, 0.6, 1.3), centre.z, Math.sin(clamp(act.t / act.long, 0, 1) * Math.PI) * 0.9);
    } else if (game.ball.state === "pass" && game.ball.target === p) {
      const near = 1 - smooth((centre.distanceTo(a.set(this.at.x, tall * 0.65, this.at.z)) - 1) / 4);
      for (const [s, n] of [["L", 1], ["R", -1]]) put(s, this.at.x + fwd.x * 0.42 + left.x * 0.13 * n, tall * 0.66, this.at.z + fwd.z * 0.42 + left.z * 0.13 * n, near * 0.9);
    } else if (game.phase === "live" && p.team !== game.possession && game.holder && Math.hypot(game.holder.p.x - p.p.x, game.holder.p.z - p.p.z) < 2.1) {
      // On the ball: one hand low in the dribble, one up in the passing lane.
      const h = game.holder, s = h.hand > 0 ? "L" : "R", o = s === "L" ? "R" : "L", n = s === "L" ? 1 : -1;
      if (h.act?.type === "shot") put(o, this.at.x + fwd.x * 0.3 - left.x * 0.1 * n, tall * 1.18 + p.h, this.at.z + fwd.z * 0.3 - left.z * 0.1 * n, 0.85);
      else { put(s, this.at.x + fwd.x * 0.42 + left.x * 0.34 * n, tall * 0.44, this.at.z + fwd.z * 0.42 + left.z * 0.34 * n, 0.5); put(o, this.at.x + fwd.x * 0.25 - left.x * 0.5 * n, tall * 0.70, this.at.z + fwd.z * 0.25 - left.z * 0.5 * n, 0.45); }
    }
    for (const [s, n] of [["L", 1], ["R", -1]]) {
      this.hands[s] += (want[s] - this.hands[s]) * (1 - Math.exp(-dt * (want[s] > this.hands[s] ? 22 : 9)));
      if (this.hands[s] < 0.01) continue;
      const high = this.targets[s].y > tall * 0.8, pole = V().copy(left).multiplyScalar(0.55 * n).addScaledVector(up, high ? -0.3 : -0.8).addScaledVector(fwd, high ? 0.6 : -0.35).normalize();
      reach(this.bones[`upperArm${s}`], this.bones[`foreArm${s}`], this.bones[`hand${s}`], this.targets[s], pole, this.hands[s]);
      // Palm toward the ball.
      if (holding && (p.dribble ? s === (p.hand > 0 ? "R" : "L") : true)) {
        const hand = this.bones[`hand${s}`]; hand.updateWorldMatrix(true, true);
        a.setFromMatrixPosition(hand.matrixWorld); b.setFromMatrixPosition(this.bones[`fingers${s}`].matrixWorld).sub(a);
        const over = p.dribble ? c.copy(centre).addScaledVector(up, r * 0.95).addScaledVector(fwd, 0.05).sub(a) : c.copy(centre).addScaledVector(fwd, act?.type === "shot" ? -0.02 : 0.06).addScaledVector(up, act?.type === "shot" ? 0.05 : 0.02).sub(a);
        if (over.lengthSq() > 1e-4) swing(hand, b, over.clone().lerp(b, 1 - this.hands[s] * 0.8));
      }
    }
  }

  fingers(holding) {
    for (const [s, n] of [["L", -1], ["R", 1]]) {
      const curl = holding ? 0.12 : 0.34;
      this.bones[`fingers${s}`].quaternion.setFromAxisAngle(a.set(0, 0, 1), curl * n); this.bones[`tips${s}`].quaternion.setFromAxisAngle(a, curl * 1.3 * n);
    }
  }
}
