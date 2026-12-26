// Turns a body sample ("hips here, hands on the ball, feet there") into joint rotations.
//
// Moves (Moves.js) work out where the hands and feet must be from the ball, and this fits the body to
// them: legs and arms are solved exactly, a heel lifts when a leg would otherwise not reach, and the
// hips drop before a planted foot is pulled off the ground. It only does maths on the joints' own
// rotations, never matrix updates, so a whole field of players is cheap.
//
// Space: the rig's "Body" space. +X the player's right, +Y up, +Z the way they face. Left-handed
// batters are mirrored rigs, so nothing here needs to know.
//
// A sample: { P: hips, w: trunk direction, pYaw, cYaw: hip and chest turn (deg),
//   feet: [left, right] each { at: ankle when flat, yaw, pitch, air, knee },
//   brace: foot the hips must stay within reach of (0, 1 or null),
//   hands: [left, right] each { at: palm, elbow: which way the elbow points },
//   bat: { hand: bottom hand, u: handle-to-toe direction, face } or null, look: point or null }

import { THREE, Mathf, V, v3, Q } from "../core/Unity.js";

export const TRUNK = 0.55;              // hips to the middle of the shoulders
export const THIGH = 0.43, SHIN = 0.42, LEG = THIGH + SHIN;
export const HIP_X = 0.095, HIP_Y = -0.07;
export const ANKLE = 0.048;             // ankle joint above the ground
export const BALL_OF_FOOT = 0.13;       // ankle to the ball of the foot, which a lifting heel pivots on
export const PALM = 0.045;              // wrist to the middle of the hand
export const UPPER_ARM = 0.29, FOREARM = 0.27 + PALM, ARM = UPPER_ARM + FOREARM;
export const SHOULDER = 0.2;
export const TOP_HAND = 0.095;          // top hand above the bottom hand on the handle

const D2R = Mathf.Deg2Rad;
const _inv = new THREE.Matrix4();

export const flat = (v) => v3(v.x, 0, v.z);
export const yawed = (v, deg) => {
  const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R);
  return v3(v.x * c + v.z * s, v.y, v.z * c - v.x * s);
};
/** Pulls p to within r of centre. */
export function within(p, centre, r) {
  const d = V.sub(p, centre), m = V.magnitude(d);
  return m <= r ? p : V.add(centre, V.mul(d, r / m));
}
/** The smaller of two heights, rounded off where they cross so the hips never jolt. */
export const softMin = (a, b, r = 0.02) => (a + b - Math.sqrt((a - b) ** 2 + r * r)) / 2;

/** A world point in the rig's Body space. The rig must already be where it will be drawn. */
export function toBody(rig, p) {
  const root = rig.root;
  root.updateWorldMatrix(true, false);
  const s = rig._hips.parent.scale;
  const q = v3(p.x, p.y, -p.z).applyMatrix4(_inv.copy(root.matrixWorld).invert());
  return v3(q.x / s.x, q.y / s.y, q.z / s.z);
}

/** A world direction in Body space (unit). */
export function dirToBody(rig, d) {
  return V.normalized(V.sub(toBody(rig, d), toBody(rig, V.zero)));
}

/** Smooth curve through [time, value, slope?] keys (numbers or vectors), at rest at both ends. */
export function curve(keys) {
  const vec = typeof keys[0][1] === "object";
  const add = vec ? V.add : (a, b) => a + b, mul = vec ? V.mul : (a, s) => a * s;
  const sub = vec ? V.sub : (a, b) => a - b, zero = vec ? V.zero : 0;
  const slope = keys.map((k, i) => {
    if (k[2] !== undefined) return k[2];
    if (i === 0 || i === keys.length - 1) return zero;
    const a = keys[i - 1], b = keys[i + 1], h0 = k[0] - a[0], h1 = b[0] - k[0];
    return mul(add(mul(sub(k[1], a[1]), h1 / h0), mul(sub(b[1], k[1]), h0 / h1)), 1 / (h0 + h1));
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

/** Height of the hips that leaves a leg extended by `ext` between a hip and an ankle at these ground positions. */
export function hipsHeight(P, side, yaw, ankle, ext) {
  const hip = V.add(P, yawed(v3(side * HIP_X, 0, 0), yaw));
  const dx = hip.x - ankle.x, dz = hip.z - ankle.z;
  return ankle.y + Math.sqrt(Math.max(0.05, (LEG * ext) ** 2 - dx * dx - dz * dz)) - HIP_Y;
}

/** Blends two samples. */
export function mix(a, b, k) {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const L = Mathf.lerp;
  const foot = (p, q) => ({ at: V.lerp(p.at, q.at, k), yaw: L(p.yaw, q.yaw, k), pitch: L(p.pitch ?? 0, q.pitch ?? 0, k), air: k < 0.5 ? p.air : q.air, knee: q.knee ?? p.knee });
  const hand = (p, q) => ({ at: V.lerp(p.at, q.at, k), elbow: V.lerp(p.elbow, q.elbow, k) });
  return {
    P: V.lerp(a.P, b.P, k), w: V.normalized(V.lerp(a.w, b.w, k)), pYaw: L(a.pYaw, b.pYaw, k), cYaw: L(a.cYaw, b.cYaw, k),
    feet: [foot(a.feet[0], b.feet[0]), foot(a.feet[1], b.feet[1])], brace: b.brace ?? a.brace,
    hands: a.hands && b.hands ? [hand(a.hands[0], b.hands[0]), hand(a.hands[1], b.hands[1])] : b.hands ?? a.hands,
    bat: a.bat && b.bat ? mixBat(a.bat, b.bat, k) : k < 0.5 ? a.bat : b.bat, look: a.look && b.look ? V.lerp(a.look, b.look, k) : b.look ?? a.look,
  };
}

function mixBat(a, b, k) {
  const arms = a.elbows && b.elbows ? a.elbows.map((e, i) => V.lerp(e, b.elbows[i], k)) : b.elbows ?? a.elbows;
  return { hand: V.lerp(a.hand, b.hand, k), u: V.normalized(V.lerp(a.u, b.u, k)), face: V.lerp(a.face, b.face, k), elbows: arms };
}

/** Joins a bone's -Y axis to `dir`, with its front (+Z) turned toward `front`. */
function along(dir, front) {
  const y = V.neg(dir);
  let z = V.projectOnPlane(front, y);
  if (V.sqrMagnitude(z) < 1e-6) z = V.projectOnPlane(Math.abs(y.y) > 0.9 ? V.forward : V.up, y);
  return Q.lookRotation(V.normalized(z), y);
}

/** Middle joint of a two-bone limb from a to target, bending toward pole. */
function bend(a, target, upper, lower, pole) {
  const to = V.sub(target, a);
  const d = Mathf.clamp(V.magnitude(to), Math.abs(upper - lower) + 0.02, upper + lower - 0.001);
  const dir = V.normalized(to);
  let side = V.projectOnPlane(pole, dir);
  if (V.sqrMagnitude(side) < 1e-6) side = V.projectOnPlane(V.up, dir);
  side = V.normalized(side);
  const c = Mathf.clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1);
  const mid = V.add(a, V.add(V.mul(dir, c * upper), V.mul(side, Math.sqrt(1 - c * c) * upper)));
  return { mid, end: V.add(a, V.mul(dir, d)) };
}

/** Middle of the shoulders for a sample. */
export const chestOf = (s) => V.add(s.P, V.mul(s.w, TRUNK));

/** Poses the rig. Returns how far the hands and feet ended from where they were wanted (metres). */
export function applyBody(rig, s) {
  // Hips and trunk.
  const lean = V.normalized(V.lerp(V.up, s.w, 0.35));
  const qHip = Q.mul(Q.fromToRotation(V.up, lean), Q.euler(0, s.pYaw, 0));
  let P = s.P;
  if (s.brace != null) {
    const f = s.feet[s.brace];
    P = v3(P.x, softMin(P.y, hipsHeight(P, s.brace ? 1 : -1, s.pYaw, f.at, 0.99)), P.z);
  }
  const S = V.add(P, V.mul(s.w, TRUNK));
  const lower = V.add(P, Q.rotate(qHip, rig._spine.position));
  const up = V.normalized(V.sub(S, lower));
  const straight = Q.fromToRotation(V.up, up);
  const qSpine = Q.mul(straight, Q.euler(0, Mathf.lerp(s.pYaw, s.cYaw, 0.45), 0));
  const qChest = Q.mul(straight, Q.euler(0, s.cYaw, 0));
  rig._hips.position.copy(P);
  rig._hips.quaternion.copy(qHip);
  rig._spine.quaternion.copy(Q.mul(Q.inverse(qHip), qSpine));
  rig._chest.quaternion.copy(Q.mul(Q.inverse(qSpine), qChest));
  const chest = V.add(lower, V.mul(up, rig._chest.position.y));

  // Legs.
  let footErr = 0;
  s.feet.forEach((f, i) => {
    const [thigh, knee, ankle] = i ? [rig._rHip, rig._rKn, rig._rAnkle] : [rig._lHip, rig._lKn, rig._lAnkle];
    const hip = V.add(P, Q.rotate(qHip, thigh.position));
    let pitch = f.pitch ?? 0, target = f.at;
    if (!f.air) {
      // On the ground a lifted heel pivots on the ball of the foot, as high as the leg needs; past that
      // the toe is dragged along.
      const toe = V.add(f.at, yawed(v3(0, -ANKLE, BALL_OF_FOOT), f.yaw));
      const at = (deg) => {
        const c = Math.cos(deg * D2R), n = Math.sin(deg * D2R);
        return V.add(toe, yawed(v3(0, ANKLE * c + BALL_OF_FOOT * n, ANKLE * n - BALL_OF_FOOT * c), f.yaw));
      };
      if (pitch >= 0) {
        const far = LEG * 0.985;
        if (V.distance(hip, at(pitch)) > far) {
          let lo = pitch, hi = Math.max(pitch, 80);
          for (let n = 0; n < 7; n++) { const m = (lo + hi) / 2; if (V.distance(hip, at(m)) > far) lo = m; else hi = m; }
          pitch = hi;
        }
        target = at(pitch);
        const short = V.distance(hip, target) - far;
        if (short > 0) target = V.add(target, V.mul(V.normalized(flat(V.sub(hip, target))), short * 1.25));
      }
    }
    const forward = yawed(V.forward, f.yaw);
    const pole = f.knee ?? V.add(forward, v3(0, 0.25, 0));
    const { mid, end } = bend(hip, target, THIGH, SHIN, pole);
    const qThigh = along(V.normalized(V.sub(mid, hip)), pole), qShin = along(V.normalized(V.sub(end, mid)), pole);
    thigh.quaternion.copy(Q.mul(Q.inverse(qHip), qThigh));
    knee.quaternion.copy(Q.mul(Q.inverse(qThigh), qShin));
    ankle.quaternion.copy(Q.mul(Q.inverse(qShin), Q.euler(pitch, f.yaw, 0)));
    footErr = Math.max(footErr, V.distance(end, target));
  });

  // Bat, then the hands onto it.
  const shoulders = [rig._lSh, rig._rSh].map((j) => V.add(chest, Q.rotate(qChest, j.position)));
  let hands = s.hands, pulled = 0;
  const k = rig._hips.parent.scale;
  if (s.bat && rig._bat) {
    const { u, face, elbows } = s.bat;
    let H = s.bat.hand;
    if (elbows) {
      const grip = V.mul(u, -TOP_HAND);
      for (let i = 0; i < 6; i++) {
        H = within(H, shoulders[1], ARM * 0.985);
        H = V.sub(within(V.add(H, grip), shoulders[0], ARM * 0.985), grip);
      }
      pulled = V.distance(H, s.bat.hand);
      hands = [{ at: V.add(H, grip), elbow: elbows[0] }, { at: H, elbow: elbows[1] }];
    }
    const y = V.normalized(v3(-u.x * k.x, -u.y * k.y, -u.z * k.z));
    const z = V.projectOnPlane(face, y);
    rig._bat.position.set(H.x * k.x, H.y * k.y, H.z * k.z);
    rig._bat.quaternion.copy(Q.lookRotation(V.sqrMagnitude(z) > 1e-6 ? V.normalized(z) : V.forward, y));
  }
  let handErr = 0;
  hands?.forEach((h, i) => {
    const [arm, elbow, hand] = i ? [rig._rSh, rig._rEl, rig._rightHand] : [rig._lSh, rig._lEl, rig._lHand];
    const { mid, end } = bend(shoulders[i], h.at, UPPER_ARM, FOREARM, h.elbow);
    const front = V.neg(h.elbow);
    const qArm = along(V.normalized(V.sub(mid, shoulders[i])), front), qFore = along(V.normalized(V.sub(end, mid)), front);
    arm.quaternion.copy(Q.mul(Q.inverse(qChest), qArm));
    elbow.quaternion.copy(Q.mul(Q.inverse(qArm), qFore));
    hand.quaternion.identity();
    handErr = Math.max(handErr, V.distance(end, h.at));
  });

  // Eyes.
  if (s.look) {
    const eyes = V.add(chest, V.mul(up, 0.38));
    const to = V.sub(s.look, eyes);
    if (V.sqrMagnitude(to) > 1e-4) {
      let qHead = Q.mul(Q.inverse(qChest), Q.lookRotation(V.normalized(to), V.lerp(V.up, up, 0.35)));
      const a = Q.angle(Q.identity, qHead);
      if (a > 85) qHead = Q.slerp(Q.identity, qHead, 85 / a);
      rig._neck.quaternion.copy(qHead);
    }
  } else rig._neck.quaternion.identity();
  return { handErr, footErr, pulled };
}
