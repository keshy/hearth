// A front-foot drive posed backwards from the ball (sample; the match does not use it yet).
//
// planDrive() starts from where and which way the ball is struck and works back through the body:
// bat on the ball, hands on the bat, shoulders within reach of the hands, hips under the shoulders,
// feet under the hips. poseDrive() then plays the shot at any time around contact. It is a pure
// function of time, so it can be scrubbed, slowed down and replayed.
//
// Space: the rig's "Body" space. +X is the back-foot side, -X is down the pitch, +Y up, +Z the way
// the batter faces (the off side). Left-handers are mirrored rigs, so they need nothing special.

import { THREE, Mathf, V, v3, Q } from "../core/Unity.js";
import { aim, rawPos, solveTwoBone, toRaw } from "./Rig.js";

const SWEET = 0.62;          // bottom hand to sweet spot, along the bat
const FACE = 0.05;           // ball centre to the bat's axis: ball radius plus half the blade
const TRUNK = 0.55;          // hips to the middle of the shoulders
const LEG = 0.85, HIP_X = 0.095, HIP_Y = -0.07;
const ANKLE = 0.048;         // ankle joint above the ground
const BALL_OF_FOOT = 0.13;   // ankle to the ball of the foot, which the back foot pivots on
const PALM = 0.045;          // wrist to the middle of the glove
const ARM = 0.56 + PALM;
const TOP_HAND = 0.095;      // top hand above the bottom hand on the handle
const SHOULDER = 0.2;
const MAX_STRIDE = 0.95;

const yawed = (v, deg) => Q.rotate(Q.euler(0, deg, 0), v);
const flat = (v) => v3(v.x, 0, v.z);

/** Smooth curve through [time, value, slope?] keys (numbers or vectors), at rest at both ends. */
function curve(keys) {
  const vec = typeof keys[0][1] === "object";
  const add = vec ? V.add : (a, b) => a + b, mul = vec ? V.mul : (a, s) => a * s;
  const sub = vec ? V.sub : (a, b) => a - b, zero = vec ? V.zero : 0;
  const slope = keys.map((k, i) => {
    if (k[2] !== undefined) return k[2];
    if (i === 0 || i === keys.length - 1) return zero;
    const a = keys[i - 1], b = keys[i + 1], h0 = k[0] - a[0], h1 = b[0] - k[0];
    const s0 = mul(sub(k[1], a[1]), 1 / h0), s1 = mul(sub(b[1], k[1]), 1 / h1);
    return mul(add(mul(s0, h1), mul(s1, h0)), 1 / (h0 + h1));
  });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (t > keys[i][0]) continue;
      const h = keys[i][0] - keys[i - 1][0], s = (t - keys[i - 1][0]) / h, s2 = s * s, s3 = s2 * s;
      return add(add(mul(keys[i - 1][1], 2 * s3 - 3 * s2 + 1), mul(slope[i - 1], (s3 - 2 * s2 + s) * h)),
        add(mul(keys[i][1], 3 * s2 - 2 * s3), mul(slope[i], (s3 - s2) * h)));
    }
    return keys[keys.length - 1][1];
  };
}

/** Pulls p to within r of centre. */
function within(p, centre, r) {
  const d = V.sub(p, centre), m = V.magnitude(d);
  return m <= r ? p : V.add(centre, V.mul(d, r / m));
}

/** The smaller of two heights, rounded off where they cross so the hips never jolt. */
const softMin = (a, b, r = 0.02) => (a + b - Math.sqrt((a - b) ** 2 + r * r)) / 2;

/** Hip-joint height that leaves a leg extended by `ext` between a hip and an ankle at these ground positions. */
function hipHeight(hip, ankle, ext) {
  const across = V.magnitude(flat(V.sub(hip, ankle)));
  return ankle.y + Math.sqrt(Math.max(0.09, (LEG * ext) ** 2 - across * across));
}

/**
 * Works the shot out from the ball. contact: where the ball meets the bat (world); direction: the way
 * it leaves (world, unit); batSpeed: sweet-spot speed in m/s; the rig must already stand at the crease.
 */
export function planDrive(rig, { contact, direction, batSpeed = 21, swing = 0.22 }) {
  const body = rig._hips.parent;
  body.updateWorldMatrix(true, false);
  const inv = body.matrixWorld.clone().invert();
  const toBody = (p) => toRaw(p).applyMatrix4(inv);
  const C = toBody(contact);
  const d = V.normalized(V.sub(toBody(V.add(contact, direction)), C));
  const dh = V.normalized(flat(d));
  const aimDeg = Math.atan2(dh.z, -dh.x) * Mathf.Rad2Deg;       // 0 straight, 90 square on the off side

  // Feet: the front foot goes to the ball, just inside its line so the bat can come through.
  const back0 = v3(0.21, ANKLE, 0), front0 = v3(-0.21, ANKLE, 0);
  let front = v3(C.x + 0.1, ANKLE, C.z - 0.27);
  front = within(front, front0, MAX_STRIDE);
  front.x = Math.min(front.x, -0.3);
  const toeYaw = -(90 - aimDeg) * 0.6;

  // Everything between the ball and the ground, settled by passing back and forth along the chain.
  const pelvisYaw = aimDeg * 0.3, chestYaw = aimDeg * 0.6;
  let S = v3(C.x + 0.25, 1.38, C.z - 0.35), P = v3((front.x * 0.62 + back0.x * 0.38), 0.85, front.z * 0.62), H, n;
  const across = yawed(v3(-SHOULDER, 0, 0), chestYaw);
  for (let i = 0; i < 40; i++) {
    n = V.normalized(V.projectOnPlane(V.sub(S, C), d));
    H = V.add(V.sub(C, V.mul(d, FACE)), V.mul(n, SWEET));
    // Hands sit a comfortable bent-armed reach below the shoulders, and never out of reach of either arm.
    S = V.lerp(S, V.add(H, v3(0.13, 0.43, -0.16)), 0.25);
    S = V.sub(within(V.add(S, across), V.add(H, V.mul(n, TOP_HAND)), ARM * 0.95), across);
    S = V.add(within(V.sub(S, across), H, ARM * 0.95), across);
    P = V.sub(S, V.mul(V.normalized(V.sub(S, P)), TRUNK));
    const want = v3(front.x * 0.62 + back0.x * 0.38, P.y, front.z * 0.62);
    P = V.lerp(P, want, 0.3);
    const hip = V.add(P, yawed(v3(-HIP_X, 0, 0), pelvisYaw));
    P.y = hipHeight(hip, front, 0.9) - HIP_Y;
    S = V.add(P, V.mul(V.normalized(V.sub(S, P)), TRUNK));
  }

  const T0 = -0.72, LIFT = -0.3, PLANT = -0.13, TOP = -swing;
  const lean0 = v3(-0.04, 0.89, 0.42), P0 = v3(0, 0.86, -0.06);
  const Sof = (p, w) => V.add(p, V.mul(V.normalized(w), TRUNK));
  const load = v3(0.05, 0.87, -0.05), plantP = V.lerp(load, P, 0.8);
  plantP.y = Math.min(load.y, P.y + 0.03);
  const over = v3(front.x * 0.7 + back0.x * 0.3, 0, front.z * 0.7);
  over.y = hipHeight(V.add(over, yawed(v3(-HIP_X, 0, 0), -20)), front, 0.965) - HIP_Y;
  const pelvis = curve([[T0, P0], [LIFT - 0.04, load], [PLANT, plantP], [0, P], [0.2, V.lerp(P, over, 0.75)], [0.46, over]]);
  const trunkC = V.normalized(V.sub(S, P));
  const trunk = curve([[T0, V.normalized(lean0)], [LIFT, V.normalized(v3(0, 0.93, 0.34))], [PLANT, V.lerp(V.normalized(v3(-0.05, 0.92, 0.36)), trunkC, 0.7)],
    [0, trunkC], [0.2, V.normalized(v3(trunkC.x * 0.6, 0.95, trunkC.z * 0.6))], [0.46, V.normalized(v3(-0.1, 0.98, 0.1))]]);

  // Turning: closed on the way to the ball, then hips, shoulders and arms unwind in that order.
  const pYaw = curve([[T0, 0], [LIFT, aimDeg * 0.25 + 6], [-0.17, aimDeg * 0.4 + 6], [0, pelvisYaw - 6], [0.16, -22], [0.46, -34]]);
  const cYaw = curve([[T0, 0], [LIFT, aimDeg * 0.4 + 12], [-0.12, aimDeg * 0.7 + 12], [0, chestYaw], [0.18, -14], [0.46, -48]]);

  // Hands, as offsets from the shoulders so they travel with the body.
  const h0 = V.sub(H, S);
  const hands = curve([[T0, v3(0.02, -0.53, 0.1)], [LIFT, v3(0.17, -0.36, 0.24)], [TOP, v3(0.2, -0.3, 0.2)], [-0.09, V.add(V.mul(h0, 0.75), v3(0.13, -0.08, 0.05))],
    [0, h0], [0.08, V.add(h0, V.add(V.mul(dh, 0.24), v3(0, 0.08, 0)))], [0.2, V.add(V.mul(dh, 0.46), v3(0.02, -0.02, 0.04))], [0.46, v3(-0.13, 0.2, 0.25)]]);

  // The bat turns in the plane of the shot: degrees round from contact, fastest as it meets the ball.
  const whip = ((batSpeed - 5) / SWEET) * Mathf.Rad2Deg;
  const turn = curve([[T0, -14], [LIFT, -120], [TOP, -148, 0], [0, 0, whip], [0.1, 100], [0.22, 150], [0.46, 172]]);
  // Out of that plane: the pick-up goes back over the stumps toward slip, the finish over the front shoulder.
  const side = curve([[T0, v3(0, 0, -0.1)], [TOP, v3(0.15, 0, 0.1)], [-0.08, V.zero], [0.1, V.zero], [0.46, v3(0.35, -0.1, -0.75)]]);

  const lift = Mathf.clamp(V.magnitude(V.sub(front, front0)) * 0.16, 0.03, 0.12);
  return {
    T0, contact: C, d, dh, n, H, S, P, front, front0, back0, aimDeg, toeYaw, PLANT, LIFT,
    pelvis, trunk, pYaw, cYaw, hands, turn, side, lift, Sof,
    heel: curve([[T0, 0], [PLANT, 4], [0, 14], [0.2, 40], [0.46, 58]]),
    backYaw: curve([[T0, 4], [PLANT, 4], [0, -8], [0.2, -34], [0.46, -52]]),
    toBody,
  };
}

/** Where the bat and hands should be at time t (Body space). */
function batAt(plan, t, S) {
  const phi = plan.turn(t) * Mathf.Deg2Rad;
  const axis = V.normalized(V.cross(plan.n, plan.d));
  let u = V.add(V.mul(plan.n, -Math.cos(phi)), V.mul(plan.d, Math.sin(phi)));
  u = V.normalized(V.add(u, plan.side(t)));
  let face = V.cross(axis, u);
  if (V.dot(face, V.add(V.mul(plan.n, Math.sin(phi)), V.mul(plan.d, Math.cos(phi)))) < 0) face = V.neg(face);
  return { hand: V.add(S, plan.hands(t)), u, face: V.normalized(face) };
}

/**
 * Poses the rig t seconds after contact (negative before it). ball: where the ball is now (world),
 * for the eyes. Returns how well the body met the plan, in metres, for tests.
 */
export function poseDrive(rig, plan, t, ball) {
  const body = rig._hips.parent;
  const raw = (p) => p.clone().applyMatrix4(body.matrixWorld);
  const rawDir = (v) => toRaw(V.sub(raw(v), raw(V.zero)));        // a Body direction as solveTwoBone's Unity-space hint
  body.updateWorldMatrix(true, false);

  // Hips and trunk.
  const k = Mathf.smoothStep(0, 1, (t - plan.LIFT) / (plan.PLANT - plan.LIFT));
  const front = V.lerp(plan.front0, plan.front, k);
  front.y += Math.sin(Math.PI * k) * plan.lift;
  const P = plan.pelvis(t);
  const frontHip = V.add(P, yawed(v3(-HIP_X, 0, 0), plan.pYaw(t)));
  P.y = softMin(P.y, hipHeight(frontHip, front, 0.99) - HIP_Y);
  const w = V.normalized(plan.trunk(t)), S = plan.Sof(P, w);
  const lean = V.normalized(V.lerp(V.up, w, 0.35));
  const qHip = Q.mul(Q.fromToRotation(V.up, lean), Q.euler(0, plan.pYaw(t), 0));
  rig._hips.position.copy(P);
  rig._hips.quaternion.copy(qHip);
  const lower = V.add(P, Q.rotate(qHip, rig._spine.position));
  const up = V.normalized(V.sub(S, lower));
  const straight = Q.fromToRotation(V.up, up);
  const qSpine = Q.mul(straight, Q.euler(0, Mathf.lerp(plan.pYaw(t), plan.cYaw(t), 0.45), 0));
  const qChest = Q.mul(straight, Q.euler(0, plan.cYaw(t), 0));
  rig._spine.quaternion.copy(Q.mul(Q.inverse(qHip), qSpine));
  rig._chest.quaternion.copy(Q.mul(Q.inverse(qSpine), qChest));

  // Legs. The front foot strides to the ball and stays there; the back foot pivots on its toe, and its
  // heel comes up as far as the leg needs.
  const frontYaw = plan.toeYaw * k;
  const land = -14 * Math.sin(Math.PI * k) * k;
  const hipL = V.add(P, Q.rotate(qHip, rig._lHip.position)), hipR = V.add(P, Q.rotate(qHip, rig._rHip.position));
  const backYaw = plan.backYaw(t);
  const toe = V.add(flat(plan.back0), yawed(v3(0, 0, BALL_OF_FOOT), 4));
  const ankleAt = (deg) => {
    const a = deg * Mathf.Deg2Rad;
    return V.add(toe, yawed(v3(0, ANKLE * Math.cos(a) + BALL_OF_FOOT * Math.sin(a), ANKLE * Math.sin(a) - BALL_OF_FOOT * Math.cos(a)), backYaw));
  };
  let heel = plan.heel(t);
  while (heel < 80 && V.distance(hipR, ankleAt(heel)) > LEG * 0.985) heel += 0.5;
  // A long stride drags the back toe along behind once the heel can't rise any more.
  const reach = ankleAt(heel);
  const short = Math.max(0, V.distance(hipR, reach) - LEG * 0.985);
  const back = V.add(reach, V.mul(V.normalized(flat(V.sub(hipR, reach))), short * 1.25));
  const leg = (hip, knee, target, yaw, pitch) => {
    const ankle = knee.children.find((c) => c.name === "Ankle");
    // From the same start every time, so the pose depends only on t and the pads face where the knee bends.
    hip.quaternion.copy(Q.mul(Q.inverse(qHip), Q.euler(0, yaw, 0)));
    knee.quaternion.identity();
    hip.updateMatrixWorld(true);
    solveTwoBone(hip, knee, ankle, raw(target), rawDir(V.add(yawed(V.forward, yaw), v3(0, 0.25, 0))));
    const parent = [rig._hips, hip, knee].reduce((q, j) => q.multiply(j.quaternion), new THREE.Quaternion());
    ankle.quaternion.copy(Q.mul(Q.inverse(parent), Q.euler(pitch, yaw, 0)));
    ankle.updateMatrixWorld(true);
    return rawPos(ankle).distanceTo(raw(target));
  };
  const footErr = Math.max(leg(rig._lHip, rig._lKn, front, frontYaw, land), leg(rig._rHip, rig._rKn, back, backYaw, heel));

  // Bat, then both arms onto the handle.
  body.updateMatrixWorld(true);
  const { hand, u, face } = batAt(plan, t, S);
  const shoulder = (sh) => V.add(S, V.add(Q.rotate(qChest, v3(sh.position.x, 0, 0)), V.zero));
  let H = hand;
  for (let i = 0; i < 6; i++) {
    H = within(H, shoulder(rig._rSh), ARM * 0.985);
    H = V.sub(within(V.sub(H, V.mul(u, TOP_HAND)), shoulder(rig._lSh), ARM * 0.985), V.mul(u, -TOP_HAND));
  }
  const dirRaw = (v) => V.normalized(V.sub(raw(v), raw(V.zero)));
  rig._setBatRaw(raw(H), dirRaw(V.neg(u)), dirRaw(face));
  const through = Mathf.smoothStep(0, 1, (t + 0.1) / 0.45), early = Mathf.smoothStep(0, 1, (t + 0.35) / 0.3);
  const frontElbow = V.lerp(V.lerp(v3(-0.7, -0.4, 0.2), V.add(V.mul(plan.dh, 0.9), v3(0, 0.15, 0)), early), v3(-0.7, 0.1, 0.7), through);
  const backElbow = V.lerp(v3(0.5, -0.8, -0.3), v3(0.1, -1, 0.35), through);
  const arm = (sh, el, h, grip, pole) => {
    // Put the middle of the glove, not the wrist, on the handle.
    sh.quaternion.copy(Q.euler(-50, 0, 0));
    el.quaternion.identity();
    sh.updateMatrixWorld(true);
    let wrist = grip;
    for (let i = 0; i < 3; i++) {
      solveTwoBone(sh, el, h, raw(wrist), rawDir(pole));
      const e = rawPos(el).applyMatrix4(body.matrixWorld.clone().invert());
      wrist = V.add(grip, V.mul(V.normalized(V.sub(e, grip)), PALM));
    }
    solveTwoBone(sh, el, h, raw(wrist), rawDir(pole));
    aim(el, rawPos(h), raw(grip));
    return rawPos(h).distanceTo(raw(wrist));
  };
  const handErr = Math.max(arm(rig._rSh, rig._rEl, rig._rightHand, H, backElbow),
    arm(rig._lSh, rig._lEl, rig._lHand, V.sub(H, V.mul(u, TOP_HAND)), frontElbow));

  // Eyes on the ball, held on the contact spot for a moment after it has gone.
  const neck = V.add(S, Q.rotate(qChest, v3(0, 0.05, 0)));
  const eyes = V.add(neck, V.mul(up, 0.16));
  const now = ball ? plan.toBody(ball) : plan.contact;
  const target = t < 0 ? now : V.lerp(plan.contact, V.add(eyes, V.mul(V.add(plan.dh, v3(0, -0.12, 0)), 8)), Mathf.smoothStep(0, 1, (t - 0.06) / 0.3));
  const look = V.normalized(V.sub(target, eyes));
  let qHead = Q.mul(Q.inverse(qChest), Q.lookRotation(look, V.lerp(V.up, up, 0.35)));
  const angle = Q.angle(Q.identity, qHead);
  if (angle > 88) qHead = Q.slerp(Q.identity, qHead, 88 / angle);
  rig._neck.quaternion.copy(qHead);
  rig.root.updateMatrixWorld(true);
  return { handErr, footErr, k, pulled: V.distance(H, hand), heel };
}
