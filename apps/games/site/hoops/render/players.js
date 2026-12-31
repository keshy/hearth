// Puts the simulation's players on screen: picks their motion, then corrects feet, hands and eyes.
import * as THREE from "../vendor/three.module.js";
import { makeBody, buildFor } from "./body.js";
import { Mover } from "./motion.js";
import { dress } from "./look.js";
import { COURT } from "../sim/court.js";

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const a = V(), b = V(), c = V(), d = V(), e = V(), f = V(), q1 = Q(), q2 = Q(), q3 = Q(), up = new THREE.Vector3(0, 1, 0);
const shoulder = V(), wristAt = V(), wristGoal = V(), elbow = V(), levelHead = new THREE.Euler(0, 0, 0, "YXZ"), neutral = Q();
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)), wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
const smooth = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const lerp = (from, to, t) => from + (to - from) * t;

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
    this.at = { x: player.p.x, z: player.p.z, face: player.face }; this.v = { x: 0, z: 0 }; this.turn = 0; this.lean = 0;
    this.gaze = { yaw: 0, pitch: 0 };
    this.restArms = 1;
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
    this.look(p, game, focus, pace, guarding, dt);
    this.arms(p, game, pace, guarding, dt);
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

  /** Look up the floor while handling the ball, and track nearby play within a comfortable angle. */
  look(p, game, focus, pace, guarding, dt) {
    const { neck, head } = this.bones, face = this.at.face, move = this.v;
    head.getWorldPosition(a);
    const eyeY = a.y + 0.045 * this.scale, action = p.act?.type, holding = game.holder === p;
    let yaw = pace > 0.6 ? clamp(wrap(Math.atan2(move.x, move.z) - face), -0.48, 0.48) * (guarding ? 0.24 : 0.72) : 0;
    let pitch = 0, target, targetY, attention, turnLimit = 0.80, liftLimit = 0.34;

    if (action === "shot" || action === "fake" || (holding && game.phase === "free")) {
      target = game.rim(p.team);
      attention = 1;
      liftLimit = 0.61;
    } else if (holding) {
      target = game.rim(p.team);
      attention = 0.44;
      turnLimit = 0.52;
      liftLimit = 0.24;
    } else if (action === "pass" && game.ball.from === p && game.ball.target) {
      target = game.ball.target.p;
      targetY = game.ball.target.data.height * 0.84;
      attention = 1;
    } else if (action === "jump" || action === "reach") {
      target = focus || game.ball.p;
      attention = 1;
      liftLimit = 0.64;
    } else if (game.phase === "live" || game.phase === "tip" || game.phase === "inbound") {
      const carrier = game.holder;
      target = carrier?.p || focus || game.ball.p;
      targetY = carrier ? carrier.data.height * 0.80 + carrier.h : Math.max(target.y, eyeY - 0.26);
      // A runner glances at play while keeping most of their attention ahead.
      attention = lerp(0.82, guarding ? 0.60 : 0.28, smooth((pace - 0.45) / 3));
    }

    if (target) {
      const x = target.x - a.x, z = target.z - a.z, range = Math.hypot(x, z);
      const to = range > 0.12 ? wrap(Math.atan2(x, z) - face) : 0;
      const visible = 1 - smooth((Math.abs(to) - 0.95) / 0.80);
      const weight = attention * visible;
      yaw = lerp(yaw, clamp(to, -turnLimit, turnLimit), weight);
      pitch = clamp(Math.atan2((targetY ?? target.y) - eyeY, Math.max(0.22, range)), -0.30, liftLimit) * weight;
    }
    const ease = 1 - Math.exp(-dt * 12);
    this.gaze.yaw = lerp(this.gaze.yaw, yaw, ease);
    this.gaze.pitch = lerp(this.gaze.pitch, pitch, ease);

    // The captured neck may already be twisted. Give the head an absolute
    // heading and share that turn with the neck to keep the eyes level.
    const aim = q1.setFromEuler(levelHead.set(-this.gaze.pitch, face + this.gaze.yaw, 0));
    const chest = neck.parent.getWorldQuaternion(q2), turn = q3.copy(chest).slerp(aim, 0.44);
    neck.quaternion.copy(chest.invert().multiply(turn));
    head.quaternion.copy(turn.invert().multiply(aim));
    neck.updateWorldMatrix(false, true);
  }

  /** Keep the captured swing, but give ordinary movement a lower shoulder and wrist line. */
  settleArms(p, pace, guarding, forward, left, dt) {
    const action = p.act?.type;
    if (action === "shot" || action === "jump" || action === "fake") { this.restArms = 0; return; }
    this.restArms = lerp(this.restArms, 1, 1 - Math.exp(-dt * 13));
    const h = p.data.height, running = smooth((pace - 0.28) / 2.6);
    const stance = guarding ? 1 - smooth((pace - 1.9) / 2.8) : 0;
    for (const [s, n] of [["L", 1], ["R", -1]]) {
      const upperArm = this.bones[`upperArm${s}`], foreArm = this.bones[`foreArm${s}`], hand = this.bones[`hand${s}`];
      upperArm.getWorldPosition(shoulder);
      hand.getWorldPosition(wristAt).sub(shoulder);
      const spread = wristAt.dot(left) * n, swing = wristAt.dot(forward), drop = -wristAt.y;
      const outward = lerp(clamp(spread * 0.28, h * 0.024, h * 0.064), clamp(spread, -h * 0.028, h * 0.09), running);
      const ahead = lerp(h * 0.026 + clamp(swing, -h * 0.08, h * 0.10) * 0.25, clamp(swing, -h * 0.17, h * 0.20), running);
      const below = lerp(clamp(h * 0.225 + drop * 0.10, h * 0.235, h * 0.283), clamp(drop, h * 0.092, h * 0.30), running);
      const guardWidth = clamp(spread, h * 0.075, h * 0.15), guardAhead = clamp(swing, h * 0.075, h * 0.19);
      wristGoal.copy(shoulder)
        .addScaledVector(left, n * lerp(outward, guardWidth, stance))
        .addScaledVector(forward, lerp(ahead, guardAhead, stance));
      wristGoal.y -= lerp(below, clamp(drop, h * 0.15, h * 0.285), stance);
      elbow.copy(left).multiplyScalar(n * 0.42).addScaledVector(up, -0.76).addScaledVector(forward, -0.38).normalize();
      reach(upperArm, foreArm, hand, wristGoal, elbow, this.restArms);
      hand.quaternion.slerp(neutral, this.restArms * 0.70);
    }
  }

  /** Hands meet the ball: dribbling, holding, shooting, passing, reaching and contesting. */
  arms(p, game, pace, guarding, dt) {
    const ball = game.ball.p, act = p.act, holding = game.holder === p, tall = p.data.height, r = COURT.ballRadius;
    const fwd = V().set(Math.sin(this.at.face), 0, Math.cos(this.at.face)), left = V().set(Math.cos(this.at.face), 0, -Math.sin(this.at.face));
    this.settleArms(p, pace, guarding, fwd, left, dt);
    const want = { L: 0, R: 0 }, put = (s, x, y, z, w = 1) => { this.targets[s].set(x, y, z); want[s] = w; };
    const centre = V().set(ball.x, ball.y, ball.z), wrist = 0.165 * this.scale;
    const ballSide = (ball.x - this.at.x) * left.x + (ball.z - this.at.z) * left.z;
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
      // Reach down for the bounce, then bring the wrist back to the hip.
      const s = p.hand > 0 ? "R" : "L", low = tall * 0.36;
      put(s, centre.x - fwd.x * 0.09, Math.max(centre.y + r * 0.84, low), centre.z - fwd.z * 0.09, 0.98);
    } else if (holding) {
      put("R", centre.x - left.x * (r + 0.015) - fwd.x * 0.10, centre.y - 0.02, centre.z - left.z * (r + 0.015) - fwd.z * 0.10);
      put("L", centre.x + left.x * (r + 0.015) - fwd.x * 0.10, centre.y - 0.02, centre.z + left.z * (r + 0.015) - fwd.z * 0.10);
    } else if (act?.type === "pass") {
      const w = 1 - smooth((act.t - 0.12) / 0.22), out = 0.34 + 0.24 * smooth(act.t / 0.08);
      const y = Math.min(tall * 0.68, this.bones.upperChest.getWorldPosition(a).y - 0.13);
      for (const [s, n] of [["L", 1], ["R", -1]]) put(s, this.at.x + fwd.x * out + left.x * 0.13 * n, y, this.at.z + fwd.z * out + left.z * 0.13 * n, w);
    } else if (act?.type === "jump" || (act?.type === "shot" && act.kind === "dunk")) {
      const w = act.type === "jump" ? smooth(act.t / 0.14) * (1 - smooth((act.t - act.long + 0.22) / 0.2)) : 1 - smooth((act.t - act.releasedAt - 0.25) / 0.25), y = tall * 1.22 + p.h, near = centre.distanceTo(this.group.position) < 3.4;
      for (const [s, n] of [["L", 1], ["R", -1]]) { const h = V().set(this.at.x + fwd.x * 0.2 + left.x * 0.15 * n, y, this.at.z + fwd.z * 0.2 + left.z * 0.15 * n); if (near && act.type === "jump") h.lerp(centre, clamp(1.3 - h.distanceTo(centre), 0, 0.85)); put(s, h.x, h.y - wrist * 0.4, h.z, w * (act.type === "jump" || s === "R" ? 1 : 0)); }
    } else if (act?.type === "reach") {
      put(ballSide > 0 ? "L" : "R", centre.x, clamp(centre.y, 0.6, 1.3), centre.z, Math.sin(clamp(act.t / act.long, 0, 1) * Math.PI) * 0.9);
    } else if (game.ball.state === "pass" && game.ball.target === p) {
      const near = 1 - smooth((centre.distanceTo(a.set(this.at.x, tall * 0.65, this.at.z)) - 0.7) / 1.8);
      const y = clamp(centre.y - 0.06, tall * 0.48, tall * 0.91 + p.h);
      for (const [s, n] of [["L", 1], ["R", -1]]) put(s, this.at.x + fwd.x * 0.42 + left.x * 0.13 * n, y, this.at.z + fwd.z * 0.42 + left.z * 0.13 * n, near * 0.9);
    } else if (guarding && game.holder?.act?.type === "shot") {
      // A nearby defender raises one hand when the ball comes up to shoot.
      const shooter = game.holder, shot = shooter.act, x = shooter.p.x - p.p.x, z = shooter.p.z - p.p.z;
      const near = 1 - smooth((Math.hypot(x, z) - 0.85) / 1.15);
      const raised = smooth((shot.t / shot.ideal - 0.42) / 0.44);
      if (near > 0 && x * fwd.x + z * fwd.z > 0.12) {
        const side = ballSide > 0 ? 1 : -1, palm = side > 0 ? "L" : "R";
        put(palm, this.at.x + fwd.x * 0.30 + left.x * side * 0.14, tall * 1.18 + p.h, this.at.z + fwd.z * 0.30 + left.z * side * 0.14, near * raised);
      }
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
