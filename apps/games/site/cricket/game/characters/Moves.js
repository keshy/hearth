// Cricket moves worked out backwards from the ball: shots, bowling, running, picking up, catching,
// diving and throwing. Each plan returns a function of time giving a body sample for BodySolver.
//
// They only decide how players look. The sim has already decided what happens, so nothing here can
// change a result or put two online devices out of step.

import { Mathf, V, v3 } from "../core/Unity.js";
import { Footwork, ShotType as T } from "../../sim/model/Enums.js";
import {
  ANKLE, ARM, BALL_OF_FOOT, HIP_X, LEG, SHOULDER, TOP_HAND, TRUNK,
  chestOf, curve, dirToBody, flat, hipsHeight, mix, toBody, within, yawed,
} from "./BodySolver.js";

const D2R = Mathf.Deg2Rad;
const ease = (t, a, b) => Mathf.smoothStep(0, 1, (t - a) / (b - a));
const unit = V.normalized;

// ---- Batting ----------------------------------------------------------------------------------

const SWEET = 0.62;          // bottom hand to sweet spot, along the bat
const FACE = 0.05;           // ball centre to the bat's axis: ball radius plus half the blade
const MAX_STRIDE = 0.95;
const START = -0.72, LIFT = -0.3, PLANT = -0.13;

const STANCE_P = v3(0, 0.86, -0.06), STANCE_W = unit(v3(-0.04, 0.89, 0.42));
const BACK0 = v3(0.21, ANKLE, 0), FRONT0 = v3(-0.21, ANKLE, 0);
const TOP_U = unit(v3(0.42, 0.88, 0.12));
// At rest the toe of the bat is tapped down just behind the back foot.
const REST_U = unit(v3(0.24, -0.96, -0.1)), REST_HAND = v3(0.02, -0.53, 0.12);

/** How each kind of shot is played. */
export function shotStyle(type, footwork, lofted = false) {
  const style = { foot: footwork === Footwork.Advance ? "advance" : footwork === Footwork.Back ? "back" : "front", lofted };
  switch (type) {
    case T.ForwardDefence: case T.BackDefence: return { ...style, defend: true, lofted: false };
    case T.Glance: case T.Steer: case T.Ramp: return { ...style, glance: true };
    case T.LateCut: return { ...style, bat: "cross", glance: true };
    case T.SquareCut: case T.UpperCut: case T.Pull: case T.Hook: return { ...style, bat: "cross" };
    case T.Paddle: return { ...style, bat: "cross", kneel: style.foot === "front", glance: true };
    case T.Sweep: case T.SlogSweep: case T.ReverseSweep: return { ...style, bat: "cross", kneel: style.foot === "front" };
    default: return style;
  }
}

/** A foot that takes steps: { t0, t1, to, yaw }. */
function stepper(from, yaw0, steps) {
  return (t) => {
    let at = from, yaw = yaw0, pitch = 0, moving = false;
    for (const s of steps) {
      if (t <= s.t0) break;
      const k = ease(t, s.t0, s.t1), arc = Math.sin(Math.PI * k), far = V.distance(at, s.to);
      const next = V.lerp(at, s.to, k);
      next.y += arc * Mathf.clamp(far * 0.16, 0.01, 0.12);
      moving = k < 1;
      pitch = -14 * arc * k * Math.min(1, far * 2);
      yaw = Mathf.lerp(yaw, s.yaw, k);
      at = next;
    }
    return { at, yaw, pitch, air: moving };
  };
}

/** Side on at the crease, bat down, watching the bowler. */
export function stanceBody() {
  const S = V.add(STANCE_P, V.mul(STANCE_W, TRUNK));
  return {
    P: STANCE_P, w: STANCE_W, pYaw: 0, cYaw: 0, brace: null, hands: null,
    feet: [{ at: FRONT0, yaw: 0, pitch: 0, air: false }, { at: BACK0, yaw: 4, pitch: 0, air: false }],
    bat: { hand: V.add(S, REST_HAND), u: REST_U, face: v3(-1, 0, 0.1), elbows: [v3(-0.7, -0.4, 0.2), v3(0.5, -0.8, -0.3)] },
    look: v3(-15, 1.5, 0),
  };
}

/**
 * A shot, from where and which way the ball is struck. contact, out: world point and unit direction
 * the ball leaves in; the rig stands at its crease and stays there (the feet do the moving).
 * style: { foot: "front" | "back" | "advance", bat: "straight" | "cross", kneel, defend, lofted,
 * glance (the ball is only deflected), edge: metres the ball is off the middle, toward the off side }.
 * waiting: hold the bat up instead of swinging (the shot isn't known yet, or the ball is left).
 */
export function planShot(rig, { contact, out, batSpeed = 21, swing = 0.22, style, waiting = false, leave = false }) {
  const { foot = "front", bat = "straight", kneel = false, defend = false, lofted = false, glance = false, edge = 0 } = style;
  const cross = bat === "cross", back = foot === "back";
  let C = toBody(rig, contact);
  const d = dirToBody(rig, out);
  const aim = Math.atan2(d.z, -d.x) * Mathf.Rad2Deg;          // 0 straight, 90 square on the off side, negative to leg
  // The face of the bat. A full-blooded hit goes where the bat goes; anything squarer or finer is partly
  // the ball's own pace coming off an angled face.
  const own = glance ? 0.95 : cross ? (kneel ? 0.6 : 0.85) : Math.abs(aim) > 75 ? 0.6 : 0;
  const f = unit(V.sub(d, V.mul(v3(1, -0.1, 0), own)));
  const fh = V.magnitude(flat(f)) > 0.3 ? unit(flat(f)) : unit(flat(d));
  const A = Mathf.clamp(aim, -75, 95), toLeg = f.z < 0;
  if (edge) {
    // Off the edge: the blade is a few centimetres to one side of the ball.
    let across = V.cross(V.up, f);
    if (V.sqrMagnitude(across) > 1e-3) {
      across = unit(across);
      if (cross) across = V.up; else if (across.z < 0) across = V.neg(across);
      C = V.sub(C, V.mul(across, edge));
    }
  }

  // Feet: to the pitch of the ball on the front foot, back and across on the back foot.
  const step1 = foot === "advance" ? -1.15 : 0;               // how far down the pitch the batter dances
  const steps = [[], []];                                      // left (front), right (back)
  let front, rear = v3(BACK0.x + step1, ANKLE, 0);
  if (!back) {
    front = v3(C.x + (kneel ? 0.16 : 0.1), ANKLE, C.z - 0.27);
    front = within(front, V.add(FRONT0, v3(step1, 0, 0)), MAX_STRIDE);
    front.x = Math.min(front.x, step1 - 0.3);
  }
  const toeYaw = -(90 - Mathf.clamp(aim, -20, 90)) * 0.6;

  // Everything between the ball and the ground, settled by passing back and forth along the chain:
  // hands within reach of the ball, shoulders of the hands, hips under the shoulders, feet under the hips.
  const lean = back ? 0.17 : 0.3;
  let S, P;
  if (cross) S = kneel ? V.add(C, v3(0.5, 0.65, toLeg ? -0.28 : -0.34)) : toLeg ? V.add(C, v3(0.5, 0.3, -0.5)) : V.add(C, v3(-0.35, 0.5, -0.65));
  else S = v3(C.x + 0.25, 1.38, C.z - 0.35);
  P = v3(S.x + 0.15, 0.85, S.z - 0.15);
  const reachIn = cross ? 0.9 : 0.95;
  let H, n, chestYaw = A * 0.6, pelvisYaw = A * 0.3;
  if (glance && !cross) { chestYaw = Mathf.clamp(aim, -40, 40) * 0.5; pelvisYaw = chestYaw * 0.5; }
  for (let i = 0; i < 40; i++) {
    const toS = V.sub(S, C);
    if (cross) toS.y *= Math.abs(f.y) > 0.6 ? 1 : 0.4;
    n = V.projectOnPlane(toS, f);
    n = V.sqrMagnitude(n) > 1e-4 ? unit(n) : unit(V.projectOnPlane(v3(1, 0.4, 0), f));
    H = V.add(V.sub(C, V.mul(f, FACE)), V.mul(n, SWEET));
    // Hands sit a comfortable bent-armed reach from the shoulders, and never out of reach of either arm.
    const nh = V.mul(flat(n), 0.42);
    const rest = cross ? V.add(H, v3(nh.x, 0.3, nh.z)) : V.add(H, v3(0.13, 0.43, -0.16));
    S = V.lerp(S, rest, 0.25);
    if (cross) {
      const to = V.sub(H, S);
      chestYaw = Mathf.clamp(Math.atan2(to.x, to.z) * Mathf.Rad2Deg, -95, 40);
      pelvisYaw = chestYaw * 0.6;
    }
    const across = yawed(v3(-SHOULDER, 0, 0), chestYaw);
    S = V.sub(within(V.add(S, across), V.add(H, V.mul(n, TOP_HAND)), ARM * reachIn), across);
    S = V.add(within(V.sub(S, across), H, ARM * reachIn), across);
    P = V.sub(S, V.mul(unit(V.sub(S, P)), TRUNK));
    if (kneel) {
      const want = v3(front.x * 0.5 + rear.x * 0.5, 0.5, front.z * 0.7);
      P = V.lerp(P, want, 0.35);
      P.y = 0.5;
    } else if (back) {
      const toBall = unit(flat(V.sub(C, S)));
      const want = v3(Mathf.clamp(S.x - toBall.x * lean * 0.6, -0.35, 0.55), 0.88, Mathf.clamp(S.z - toBall.z * lean, -0.55, 0.45));
      P = V.lerp(P, want, 0.4);
      P.y = Mathf.clamp(S.y - TRUNK * 0.93, 0.7, 0.93);
    } else {
      P = V.lerp(P, v3(front.x * 0.62 + rear.x * 0.38, P.y, front.z * 0.62), 0.3);
      P.y = hipsHeight(P, -1, pelvisYaw, front, 0.9);
    }
    S = V.add(P, V.mul(unit(V.sub(S, P)), TRUNK));
  }

  if (back) {
    rear = v3(Mathf.clamp(P.x + 0.2, -0.1, 0.74), ANKLE, P.z + 0.02);
    front = v3(rear.x - 0.42, ANKLE, P.z + (toLeg ? -0.06 : 0.02));
    steps[1].push({ t0: LIFT - 0.06, t1: PLANT - 0.07, to: rear, yaw: toLeg && cross ? -20 : 4 });
    steps[0].push({ t0: LIFT + 0.05, t1: PLANT + 0.03, to: front, yaw: cross && toLeg ? -50 : -12 });
  } else {
    if (step1) {
      steps[0].push({ t0: -0.6, t1: -0.45, to: v3(FRONT0.x + step1 * 0.35, ANKLE, 0.02), yaw: -30 });
      steps[1].push({ t0: -0.47, t1: -0.29, to: rear, yaw: 0 });
    }
    steps[0].push({ t0: LIFT, t1: PLANT, to: front, yaw: toeYaw });
    if (kneel) steps[1].push({ t0: LIFT + 0.05, t1: PLANT + 0.02, to: v3(P.x + 0.5, ANKLE, P.z + 0.02), yaw: -35 });
  }
  const feet = [stepper(FRONT0, 0, steps[0]), stepper(BACK0, 4, steps[1])];

  // Hips and trunk through the shot.
  const w = unit(V.sub(S, P));
  const load = v3(back ? P.x * 0.5 + 0.03 : step1 * 0.6 + 0.05, 0.87, -0.05);
  const plantP = V.lerp(load, P, 0.8);
  if (!kneel) plantP.y = Math.min(load.y, P.y + 0.03);
  let over = P;
  if (!defend && !kneel) {
    over = back ? v3(P.x - 0.06, 0.9, P.z) : v3(front.x * 0.7 + rear.x * 0.3, 0, front.z * 0.7);
    if (!back) over.y = hipsHeight(over, -1, -20, front, 0.965);
  }
  const pelvis = curve([[START, STANCE_P], [LIFT - 0.04, load], [PLANT, plantP], [0, P], [0.2, V.lerp(P, over, 0.75)], [0.46, over]]);
  const tall = kneel || defend ? w : unit(v3(-0.1, 0.98, 0.1));
  const trunk = curve([[START, STANCE_W], [LIFT, unit(v3(0, 0.93, 0.34))], [PLANT, V.lerp(unit(v3(-0.05, 0.92, 0.36)), w, 0.7)],
    [0, w], [0.2, defend || kneel ? w : unit(v3(w.x * 0.6, 0.95, w.z * 0.6))], [0.46, tall]]);

  // Turning: closed on the way to the ball, then hips, shoulders and arms unwind in that order.
  const B = Math.max(A, 0);
  const open = defend ? [pelvisYaw, chestYaw] : glance && !cross ? [pelvisYaw - 8, chestYaw - 15]
    : cross ? (toLeg ? [pelvisYaw - 35, chestYaw - 55] : [pelvisYaw + 5, chestYaw + 22])
      : toLeg ? [-45, -68] : [-34, -48];
  const pYaw = curve([[START, 0], [LIFT, B * 0.25 + 6], [-0.17, Mathf.lerp(B * 0.4 + 6, pelvisYaw, back ? 0.4 : 0)], [0, pelvisYaw - (defend ? 0 : 6)], [0.16, Mathf.lerp(pelvisYaw, open[0], 0.65)], [0.46, open[0]]]);
  const cYaw = curve([[START, 0], [LIFT, B * 0.4 + 12], [-0.12, cross ? Mathf.lerp(12, chestYaw, toLeg ? 0.35 : 0.8) : B * 0.7 + 12], [0, chestYaw], [0.18, Mathf.lerp(chestYaw, open[1], 0.55)], [0.46, open[1]]]);

  // Hands, as offsets from the shoulders so they travel with the body.
  const h0 = V.sub(H, S);
  const top = v3(0.2, -0.3, 0.2);
  const finish = cross ? (toLeg ? yawed(v3(-0.2, 0.06, 0.26), open[1]) : yawed(v3(-0.26, 0.02, 0.32), open[1])) : lofted ? v3(-0.14, 0.24, 0.2) : v3(-0.13, 0.2, 0.25);
  const through = V.add(V.mul(fh, 0.46), v3(0.02, lofted ? 0.06 : -0.02, 0.04));
  const hands = curve(defend || (glance && !lofted)
    ? [[START, REST_HAND], [LIFT, v3(0.14, -0.42, 0.2)], [-swing, v3(0.14, -0.4, 0.2)], [0, h0], [0.12, V.add(h0, V.mul(fh, defend ? 0.02 : 0.12))], [0.46, V.add(h0, V.mul(fh, defend ? 0.02 : 0.15))]]
    : [[START, REST_HAND], [LIFT, v3(0.17, -0.36, 0.24)], [-swing, top], [-0.09, cross ? V.lerp(top, h0, 0.6) : V.add(V.mul(h0, 0.75), v3(0.13, -0.08, 0.05))],
      [0, h0], [0.08, V.add(h0, V.add(V.mul(fh, cross ? 0.18 : 0.24), v3(0, 0.08, 0)))], [0.2, cross ? V.lerp(through, finish, 0.35) : through], [0.46, finish]]);

  // The bat turns in the plane of the shot: degrees round from contact, fastest as it meets the ball.
  const lift = defend ? -70 : glance && !lofted ? -95 : -148;
  const whip = Math.min(((batSpeed - (defend ? 1 : 5)) / SWEET) * Mathf.Rad2Deg, (-lift * 2.6) / swing);
  const turn = curve(defend ? [[START, -14], [LIFT, -60], [-swing, lift, 0], [0, 0, Math.max(60, whip * 0.5)], [0.1, 6, 0], [0.46, 5]]
    : glance && !lofted ? [[START, -14], [LIFT, -85], [-swing, lift, 0], [0, 0, whip], [0.14, 38], [0.46, 50]]
      : cross && !toLeg ? [[START, -14], [LIFT, -120], [-swing, lift, 0], [0, 0, whip], [0.1, 80], [0.24, 115], [0.46, 125]]
        : [[START, -14], [LIFT, -120], [-swing, lift, 0], [0, 0, whip], [0.1, 100], [0.22, 150], [0.46, lofted ? 185 : 172]]);
  // Out of that plane: a finish over the front shoulder.
  const side = curve([[0.1, V.zero], [0.46, defend || glance ? V.zero : cross ? v3(0, 0.45, 0) : v3(0.35, -0.1, -0.75)]]);
  const axis = unit(V.cross(n, f));
  const elbowOut = unit(V.add(V.mul(fh, 0.9), v3(0, cross ? -0.1 : 0.15, 0)));
  const heel = curve(back || defend || kneel ? [[START, 0], [0, kneel ? 60 : 8], [0.46, kneel ? 60 : back ? 14 : 10]] : [[START, 0], [PLANT, 4], [0, 14], [0.2, 40], [0.46, 58]]);
  const rearTurn = curve(back || defend || kneel ? [[PLANT, 0], [0.46, cross && toLeg ? -30 : 0]] : [[PLANT, 0], [0, -12], [0.2, -38], [0.46, -56]]);
  const kneePole = kneel ? v3(-0.5, -1, 0.25) : null;

  const plan = (t, ball = null) => {
    const bodyT = waiting ? Math.min(t, back ? PLANT + 0.03 : PLANT) : t;
    const batT = waiting ? Math.min(t, -swing) : t;
    const p = pelvis(bodyT), tw = unit(trunk(bodyT)), Sn = V.add(p, V.mul(tw, TRUNK));
    // The pick-up is over the stumps and back; it joins the plane of the shot on the way down.
    const phi = turn(batT) * D2R;
    let u = V.add(V.mul(n, -Math.cos(phi)), V.mul(f, Math.sin(phi)));
    const up = ease(batT, START, LIFT) * (1 - ease(batT, -swing, -swing * 0.3));
    u = unit(V.add(V.lerp(u, defend ? unit(v3(0.8, 0.35, 0.1)) : TOP_U, up), side(batT)));
    const travel = V.add(V.mul(n, Math.sin(phi)), V.mul(f, Math.cos(phi)));
    u = unit(V.lerp(u, REST_U, 1 - ease(batT, START, LIFT)));
    let face = V.cross(axis, u);
    if (V.dot(face, travel) < 0) face = V.neg(face);
    let hand = V.add(Sn, hands(batT));
    if (leave) {
      // Out of harm's way: bat and gloves up over the shoulder as the ball goes by.
      const k = ease(t, -0.25, 0);
      hand = V.lerp(hand, V.add(Sn, v3(0.12, -0.02, 0.3)), k);
      u = unit(V.lerp(u, unit(v3(0.35, 0.9, -0.15)), k));
    }
    const early = ease(t, -0.35, -0.05), late = ease(t, -0.1, 0.35);
    const front0 = V.lerp(v3(-0.7, -0.4, 0.2), elbowOut, waiting ? 0 : early);
    const elbows = [V.lerp(front0, defend ? elbowOut : v3(-0.7, 0.1, 0.7), waiting ? 0 : late), V.lerp(v3(0.5, -0.8, -0.3), v3(0.1, -1, 0.35), waiting ? 0 : late)];
    const left = feet[0](bodyT), right = feet[1](bodyT);
    if (!right.air && !back && !kneel) right.yaw += rearTurn(bodyT);
    if (!right.air) right.pitch = Math.max(right.pitch, heel(bodyT));
    if (kneel && t > PLANT - 0.05) right.knee = kneePole;
    // Eyes on the ball, held on the contact spot for a moment after it has gone.
    const eyes = V.add(Sn, V.mul(tw, 0.2));
    const now = ball ? toBody(rig, ball) : C;
    const look = t < 0 || waiting ? now : V.lerp(C, V.add(eyes, V.mul(V.add(unit(flat(d)), v3(0, lofted ? 0.35 : -0.12, 0)), 8)), ease(t, 0.06, 0.36));
    return { P: p, w: tw, pYaw: pYaw(bodyT), cYaw: cYaw(bodyT), feet: [left, right], brace: back ? 1 : 0, bat: { hand, u, face, elbows }, hands: null, look };
  };
  plan.contact = C;
  plan.info = { aim, f, n, H, S, P, front, rear, chestYaw };
  return plan;
}

// ---- Running ----------------------------------------------------------------------------------

/** Metres covered by a full cycle (two steps) at a speed. */
export const strideLength = (v) => Math.max(0.7, v / cadence(v));
/** Strides (left and right) a second: speed comes from longer strides, so the limbs never whirr. */
const cadence = (v) => 0.75 + 0.75 * (1 - Math.exp(-v / 3));

/**
 * Running or walking. phase: cycles completed (advance it by distance / strideLength); dir: travel in
 * Body space; v: m/s. Feet stay where they land because they move back exactly as fast as the body goes
 * forward. carry: a bat in the right hand.
 */
export function gait(phase, v, dir = V.forward, carry = false) {
  const L = strideLength(v), run = Mathf.clamp01((v - 1.5) / 4.5);
  const duty = Math.min(0.62, 0.86 / L), a = (duty * L) / 2;
  const face = Math.atan2(dir.x, dir.z) * Mathf.Rad2Deg;
  // Backwards and sideways, the feet still point mostly the way the body faces.
  const toes = Mathf.clamp(Math.abs(face) > 100 ? 0 : face, -45, 45) * 0.8;
  const forward = dir.z > -0.3;
  const foot = (p, side) => {
    p -= Math.floor(p);
    let x, y = 0, pitch = 0, air = false;
    if (p < duty) {
      const k = p / duty;
      x = a * (1 - 2 * k);
      pitch = k > 0.6 ? ((k - 0.6) / 0.4) * (20 + 25 * run) : 0;
    } else {
      const k = (p - duty) / (1 - duty), s2 = k * k * (3 - 2 * k);
      x = Mathf.lerp(-a, a, s2) - (forward ? Math.sin(k * Math.PI) * 0.12 * run : 0);
      y = Math.sin(Math.PI * k ** 0.8) * (0.07 + 0.3 * run);
      pitch = forward ? Mathf.lerp(20 + 40 * run, -12, k) : 10;
      air = true;
    }
    const at = V.add(V.mul(dir, x), yawed(v3(side * (0.09 - 0.03 * run), 0, 0), toes));
    at.y = ANKLE + y;
    return { at, yaw: toes, pitch, air };
  };
  const w2 = 2 * Math.PI, swing = Math.cos(w2 * phase);        // +1: left foot forward
  const bob = Math.cos(2 * w2 * (phase - duty / 2)) * (0.012 + 0.03 * run);
  const P = v3(0, 0.885 - 0.035 * run - bob, 0);
  const lean = (2 + 13 * run) * D2R;
  const w = unit(V.add(v3(0, Math.cos(lean), 0), V.mul(dir, Math.sin(lean) * (forward ? 1 : 0.4))));
  const S = V.add(P, V.mul(w, TRUNK));
  const twist = swing * (5 + 7 * run);
  const cYaw = toes * 0.6 - twist;
  // The opposite arm goes with the leg, once a stride: up in front, down by the hip behind. A hand with
  // a bat in it stays quieter.
  const hand = (side) => {
    const s = side * swing * (carry && side > 0 ? 0.45 : 1);
    const x = side * (0.24 - 0.05 * run - 0.05 * run * s), y = -0.55 + 0.2 * run + (0.02 + 0.13 * run) * s;
    return { at: V.add(S, yawed(v3(x, y, 0.04 + 0.1 * run + (0.15 + 0.11 * run) * s), cYaw)), elbow: yawed(v3(side * 0.3, -0.25, -1), cYaw) };
  };
  const hands = [hand(-1), hand(1)];
  const s = { P, w, pYaw: toes * 0.8 + twist * 0.6, cYaw, feet: [foot(phase + 0.25 + duty / 2, -1), foot(phase + 0.75 + duty / 2, 1)], brace: null, hands, bat: null, look: null };
  if (carry) {
    const u = unit(yawed(v3(-0.3, -0.5 + 0.06 * swing, 1), cYaw * 0.4));
    s.bat = { hand: hands[1].at, u, face: yawed(v3(1, 0, 0.2), cYaw) };
  }
  return s;
}

// ---- Bowling ----------------------------------------------------------------------------------

/**
 * How a bowler covers the ground: z of the body (world) at t seconds from release, given a run-up that
 * lasts `runUp` seconds. They set off, run in, and brake hard through the delivery stride.
 */
export function bowlerRun(creaseZ, runUp, topSpeed, spin) {
  const keys = spin
    ? [[-runUp, 0], [-runUp + 0.4, topSpeed], [-0.38, topSpeed], [-0.12, 3.5], [0, 2.8], [0.18, 2.1], [0.6, 1.2], [1.1, 0]]
    : [[-runUp, 0], [-runUp + 0.55, topSpeed], [-0.43, topSpeed], [-0.1, 6], [0, 4.4], [0.18, 3.4], [0.6, 1.9], [1.3, 0]];
  const at = [0];
  for (let i = 1; i < keys.length; i++) at.push(at[i - 1] + ((keys[i][1] + keys[i - 1][1]) / 2) * (keys[i][0] - keys[i - 1][0]));
  const zero = at[keys.findIndex((k) => k[0] === 0)];
  return (t) => {
    if (t <= keys[0][0]) return creaseZ - zero;
    for (let i = 1; i < keys.length; i++) {
      if (t > keys[i][0]) continue;
      const u = t - keys[i - 1][0], v0 = keys[i - 1][1], a = (keys[i][1] - v0) / (keys[i][0] - keys[i - 1][0]);
      return creaseZ + at[i - 1] - zero + v0 * u + 0.5 * a * u * u;
    }
    return creaseZ + at.at(-1) - zero;
  };
}

/**
 * The delivery, from the point the ball leaves the hand. release: world point; crease: world z of the
 * popping crease the front foot lands behind; left: a left-armer; spin: slower, off a few steps.
 * The returned function takes t (seconds from release) and the rig's current stride phase and speed.
 */
export function planBowl(rig, { release, creaseZ, left = false, spin = false }) {
  const m = left ? -1 : 1;                                     // +1: the bowling arm is on the right
  const pace = spin ? 0.55 : 1;
  const BFC = spin ? -0.26 : -0.23, FFC = spin ? -0.12 : -0.1, HOP = BFC - (spin ? 0.12 : 0.2);
  const at = (x, z) => v3(x, 0, creaseZ + z);
  // Where each foot lands on the pitch (world): back foot parallel to the crease, front foot braced
  // behind the line, then the back leg swings through and the bowler runs on.
  const line = release.x - m * 0.14;
  const backLand = at(line + m * 0.05, spin ? -0.95 : -1.5), frontLand = at(line - m * 0.04, -0.08), third = at(line - m * 0.02, spin ? 0.7 : 1.1);
  const fourth = at(line - m * 0.25, spin ? 1.7 : 2.5);
  const mirror = (v) => v3(v.x * m, v.y, v.z);

  // Written for a right-armer, mirrored for a left-armer. Angles: 0 facing the batter, + side-on.
  const pYaw = curve([[HOP, 10], [BFC, 58], [FFC, 38], [0, 0], [0.14, -28], [0.34, -10]]);
  const cYaw = curve([[HOP, 15], [BFC, 74 * (spin ? 1.1 : 1)], [FFC, 62], [0, 6], [0.12, -52 * (0.6 + 0.4 * pace)], [0.24, -58 * (0.6 + 0.4 * pace)], [0.42, -12]]);
  // Leaning back into the gather, then over a braced front leg, falling away from the bowling arm.
  const trunk = curve([[HOP, v3(0, 1, 0.08)], [BFC, v3(0.06, 1, -0.2 * pace)], [FFC, v3(-0.08, 1, -0.1)], [0, v3(-0.36, 1, 0.48)], [0.13, v3(-0.32, 0.8, 0.3 + 0.55 * pace)], [0.24, v3(-0.2, 0.85, 0.25 + 0.5 * pace)], [0.42, v3(0, 1, 0.18)]]);
  const hipsY = curve([[HOP, 0.86], [(HOP + BFC) / 2, 0.9 + 0.14 * pace], [BFC, 0.84], [FFC, 0.84], [0, 0.89], [0.13, 0.84], [0.42, 0.86]]);
  const hipsZ = curve([[HOP, 0], [BFC, -0.05], [FFC, 0], [0, 0], [0.15, 0.05], [0.42, 0]]);
  // Bowling arm: degrees round from hanging down, backwards and up over the top; how straight it is.
  const over = spin ? 1050 : 1500;
  const angle = curve([[HOP, -50], [BFC, 0], [FFC, 88], [0, 186, over], [0.1, 292], [0.24, 338], [0.42, 350]]);
  const reach = curve([[HOP, 0.55], [BFC, 0.75], [FFC, 0.98], [0, 1], [0.1, 0.98], [0.24, 0.85], [0.42, 0.7]]);
  // The other arm goes up at the batter and is pulled down into the hip.
  const lead = curve([[HOP, v3(-0.12, -0.1, 0.4)], [BFC, v3(-0.05, 0.42, 0.34)], [FFC, v3(-0.05, 0.22, 0.5)], [0, v3(-0.1, -0.38, 0.1)], [0.13, v3(-0.05, -0.2, -0.45)], [0.28, v3(-0.05, -0.35, -0.3)], [0.42, v3(-0.05, -0.42, 0.1)]]);

  const from = HOP - 0.06;
  const swingFoot = (t, t0, t1, a, b, high) => {
    const k = Mathf.clamp01((t - t0) / (t1 - t0)), e = Mathf.smoothStep(0, 1, k);
    const p = V.lerp(a, b, e);
    p.y = ANKLE + Math.sin(Math.PI * k) * high + 0.13 * (1 - e) * (high > 0.21 ? 1 : 0);
    return p;
  };
  const plan = (t, run) => {
    const jog = run ?? gait(0, 6);
    if (t <= from) return jog;
    const ground = (p) => { const b = toBody(rig, v3(p.x, 0, p.z)); b.y = ANKLE; return b; };
    const back = ground(backLand), front = ground(frontLand), next = ground(third), last = ground(fourth);
    const bow = left ? 0 : 1, lea = 1 - bow;                   // index of the bowling-side and leading limbs
    const feet = [null, null];
    // Bowling-side foot: lands first, drags its toe, then swings through past the front leg.
    if (t < BFC) feet[bow] = { at: swingFoot(t, HOP, BFC, V.add(jog.feet[bow].at, v3(0, 0, -0.1)), back, 0.2 * pace), yaw: m * 60 * ease(t, HOP, BFC), pitch: 8, air: true };
    else if (t < 0.02) feet[bow] = { at: back, yaw: m * Mathf.lerp(70, 25, ease(t, FFC, 0.02)), pitch: 45 * ease(t, BFC + 0.05, 0.02), air: false };
    else feet[bow] = { at: swingFoot(t, 0.02, 0.27, v3(back.x, 0, Math.max(back.z + 0.1, -0.8)), next, 0.34 * pace + 0.05), yaw: 0, pitch: t < 0.27 ? 45 * (1 - ease(t, 0.02, 0.25)) : 0, air: t < 0.27 };
    // Leading foot: up in the bound, then down hard just behind the line.
    if (t < FFC) {
      const k = ease(t, HOP, FFC), p = V.lerp(jog.feet[lea].at, front, k);
      p.y = ANKLE + Math.sin(Math.PI * Math.min(1, k * 1.02)) * (0.18 + 0.3 * pace);
      feet[lea] = { at: p, yaw: m * 18 * k, pitch: -15 * k, air: true };
    } else if (t < 0.13) feet[lea] = { at: front, yaw: m * 8, pitch: 55 * ease(t, 0.04, 0.13), air: false };
    else feet[lea] = { at: swingFoot(t, 0.13, 0.48, V.add(front, v3(0, 0.1, 0.05)), last, 0.25), yaw: 0, pitch: 55 * (1 - ease(t, 0.13, 0.44)), air: t < 0.48 };

    // At release the body is wherever puts the hand on the ball: under the shoulder, over the front leg.
    const R = toBody(rig, release);
    const w = unit(mirror(trunk(t)));
    const planned = v3(0, hipsY(t), hipsZ(t));
    const target = V.sub(R, V.mul(unit(v3(m * 0.12, 1, 0.18)), ARM * 0.995));
    const shoulderAt = (p) => V.add(V.add(p, V.mul(w, TRUNK)), yawed(v3(m * SHOULDER, 0, 0), m * cYaw(t)));
    const fix = V.sub(target, shoulderAt(planned));
    const near = Math.exp(-((t / 0.09) ** 2));
    const P = V.add(planned, V.mul(v3(fix.x, Mathf.clamp(fix.y, -0.2, 0.14), fix.z), near));
    const S = V.add(P, V.mul(w, TRUNK));
    const shoulder = shoulderAt(P);
    const th = angle(t) * D2R;
    // The arm goes round in a plane tipped slightly toward the stumps, across the body afterwards.
    const across = curveAcross(t) * m;
    let hand = V.add(shoulder, V.mul(unit(v3(across, -Math.cos(th), -Math.sin(th))), ARM * reach(t)));
    hand = V.lerp(hand, R, near * (Math.abs(t) < 0.03 ? 1 : 0.5));
    const leadHand = V.add(V.add(S, yawed(v3(-m * SHOULDER, 0, 0), m * cYaw(t))), mirror(lead(t)));
    const hands = [null, null];
    hands[bow] = { at: hand, elbow: v3(m * 0.4, -0.2, t < FFC ? -0.8 : 0.4) };
    hands[lea] = { at: leadHand, elbow: v3(-m * 0.8, -0.4, 0.1) };
    const s = { P, w, pYaw: m * pYaw(t), cYaw: m * cYaw(t), feet, brace: t > FFC && t < 0.13 ? lea : null, hands, bat: null, look: V.add(S, v3(0, -0.3, 9)) };
    // Out of the run and back into it.
    return t < HOP + 0.06 ? mix(jog, s, ease(t, from, HOP + 0.06)) : t > 0.3 && run ? mix(s, run, ease(t, 0.3, 0.52)) : s;
  };
  const curveAcross = curve([[HOP, 0], [FFC, 0.05], [0, 0.1], [0.1, -0.35], [0.24, -0.75], [0.42, -0.5]]);
  plan.end = 0.52;
  plan.start = from;
  return plan;
}

// ---- Fielding ---------------------------------------------------------------------------------

/** Standing ready: knees bent, hands out in front. depth 0 (upright) to 1 (low). */
export function readyBody(depth = 0.5) {
  const P = v3(0, 0.88 - 0.14 * depth, -0.05 - 0.08 * depth), w = unit(v3(0, 1, 0.18 + 0.45 * depth));
  const S = V.add(P, V.mul(w, TRUNK));
  const foot = (x) => ({ at: v3(x * (0.14 + 0.07 * depth), ANKLE, 0), yaw: x * 12, pitch: 4 * depth, air: false });
  const hand = (x) => ({ at: V.add(S, v3(x * 0.13, -0.5 + 0.06 * depth, 0.2 + 0.1 * depth)), elbow: v3(x, -0.4, -0.5) });
  return { P, w, pYaw: 0, cYaw: 0, feet: [foot(-1), foot(1)], brace: null, hands: [hand(-1), hand(1)], bat: null, look: V.add(S, v3(0, -0.4, 8)) };
}

/** Where a fielder's body goes so both hands are on a ball at B (Body space). */
function reachFor(B) {
  const low = Mathf.clamp01((0.95 - B.y) / 0.9), jump = Math.max(0, B.y - 2.02);
  const by = B.y - jump;
  // Weight between the feet; a low ball is met with the knees, not just the back.
  let P = v3(Mathf.clamp(B.x * 0.45, -0.3, 0.3), Mathf.lerp(0.9, 0.45, low), Mathf.lerp(-0.04, -0.12, low));
  let S = V.add(P, V.mul(unit(v3(B.x * 0.4, 1, 0.1 + low)), TRUNK));
  const Bn = v3(B.x, by, B.z);
  for (let i = 0; i < 24; i++) {
    S = within(S, Bn, ARM * 0.9);
    const gap = V.distance(S, Bn);
    if (gap < 0.32) S = V.add(Bn, V.mul(unit(V.sub(S, Bn)), 0.32));
    const dir = unit(V.sub(S, P));
    dir.y = Math.max(dir.y, 0.24);
    S = V.add(P, V.mul(unit(dir), TRUNK));
    const need = V.sub(within(S, Bn, ARM * 0.9), S);
    P = V.add(P, V.mul(need, 0.5));
    P.y = Mathf.clamp(P.y, 0.4, 0.92);
    P.x = Mathf.clamp(P.x, -0.45, 0.45);
    P.z = Mathf.clamp(P.z, -0.25, 0.4);
  }
  return { P: V.add(P, v3(0, jump, 0)), w: unit(V.sub(S, P)), jump, low };
}

/**
 * Taking the ball with the feet on the ground: a pick-up, a catch, a throw taken over the stumps or the
 * keeper gathering. ball: world point where it reaches the hands; vel: how it is travelling (world).
 * Returns a function of t, seconds from the take.
 */
export function planTake(rig, { ball, vel = V.zero }) {
  const back = curve([[-0.42, 0], [-0.06, 1], [0.05, 1], [0.38, 0]]);
  return (t) => {
    const B = toBody(rig, ball);
    const out = Math.hypot(B.x, B.z);
    if (out > 0.95) { B.x *= 0.95 / out; B.z *= 0.95 / out; }
    const r = reachFor(B);
    const rest = readyBody(0.45);
    const k = Mathf.clamp01(back(t));
    // Hands give with the ball, then bring it in to the chest.
    const give = V.sub(toBody(rig, V.add(ball, V.mul(vel, 0.006))), B);
    const chest = v3(0.05, 0, 0);
    const soft = Mathf.clamp01(t / 0.08), inTo = ease(t, 0.08, 0.36);
    const feet = [
      { at: v3(-0.19 - 0.05 * r.low, ANKLE + r.jump * k, 0.2 * r.low * k), yaw: -8, pitch: 0, air: r.jump * k > 0.02 },
      { at: v3(0.19 + 0.03 * r.low, ANKLE + r.jump * k, -0.2 * r.low * k), yaw: 14, pitch: 50 * r.low * k, air: r.jump * k > 0.02 },
    ];
    const P = V.lerp(rest.P, r.P, k), w = unit(V.lerp(rest.w, r.w, k));
    const S = V.add(P, V.mul(w, TRUNK));
    let at = V.lerp(V.add(S, v3(0, -0.42, 0.34)), B, ease(t, -0.4, -0.05));
    if (t > 0) at = V.lerp(V.add(B, V.mul(give, soft * soft * (3 - 2 * soft))), V.add(S, V.add(chest, v3(0, -0.24, 0.24))), inTo);
    const high = Mathf.clamp01((B.y - 1.3) / 0.4);
    const elbow = (x) => v3(x, Mathf.lerp(-0.3, -0.9, high), -0.4);
    const apart = 0.045;
    return {
      P, w, pYaw: 0, cYaw: Mathf.clamp(B.x * 30, -25, 25) * k, feet, brace: null,
      hands: [{ at: V.add(at, v3(-apart, 0, 0)), elbow: elbow(-1) }, { at: V.add(at, v3(apart, 0, 0)), elbow: elbow(1) }],
      bat: null, look: t < 0.12 ? B : V.lerp(B, v3(0, 1.4, 8), ease(t, 0.12, 0.4)),
    };
  };
}

/** How far from the ball a diver takes off. */
export const DIVE_FROM = 1.75;

/**
 * A full-length dive: off the ground, body along the line to the ball, hands out to it, landing and
 * sliding. The rig stands where it took off from; ball is where the hands meet it (world).
 */
export function planDive(rig, { ball }) {
  return (t) => {
    const B = toBody(rig, ball);
    const dir = unit(flat(B)), across = v3(dir.z, 0, -dir.x);
    const far = V.magnitude(flat(B));
    const go = Mathf.clamp01((t + 0.36) / 0.36), out = go * go * (3 - 2 * go);
    const slide = 0.32 * (1 - Math.exp(-Math.max(0, t) * 6));
    const up = ease(t, 0.62, 1.0);
    const rest = readyBody(0.7);
    // Hips fly a little under the ball's height, in line with it, then meet the ground.
    const hipsAtTake = Mathf.clamp(B.y * 0.7, 0.2, 1.05), full = ARM * 0.95 + TRUNK;
    const short = Math.sqrt(Math.max(0.04, full * full - (B.y - hipsAtTake) ** 2));
    const y = t < 0 ? Mathf.lerp(rest.P.y, hipsAtTake, out) + Math.sin(Math.PI * go) * 0.1 : Mathf.lerp(hipsAtTake, 0.17, ease(t, 0, 0.16));
    const P = V.add(V.mul(dir, Math.max(0, far - short) * out + slide), v3(0, y, 0));
    const flatness = t < 0 ? out : 1;
    const w = unit(V.lerp(rest.w, V.add(dir, v3(0, Mathf.lerp((B.y - hipsAtTake) / Math.min(far, short), 0.12, ease(t, 0, 0.18)), 0)), flatness));
    const S = V.add(P, V.mul(w, TRUNK));
    let at = V.lerp(V.add(S, v3(0, -0.35, 0.35)), B, ease(t, -0.36, -0.06));
    if (t > 0) at = V.lerp(at, V.add(V.add(S, V.mul(dir, 0.45)), v3(0, Math.max(0.05 - S.y, -0.2), 0)), ease(t, 0, 0.15));
    const leg = (x) => {
      const trail = V.add(V.add(P, V.mul(dir, -0.74 + 0.05 * x)), V.add(V.mul(across, 0.11 * x), v3(0, t < 0 ? -0.12 * out : -0.05, 0)));
      trail.y = Math.max(0.07, trail.y);
      return { at: V.lerp(rest.feet[x > 0 ? 1 : 0].at, trail, ease(t, x > 0 ? -0.3 : -0.2, 0.02)), yaw: Math.atan2(dir.x, dir.z) * Mathf.Rad2Deg * 0.5 * flatness, pitch: 75 * flatness, air: true };
    };
    const s = {
      P, w, pYaw: 0, cYaw: 0, feet: [leg(-1), leg(1)], brace: null,
      hands: [{ at: V.add(at, V.mul(across, -0.045)), elbow: V.add(V.mul(across, -1), v3(0, -0.3, 0)) }, { at: V.add(at, V.mul(across, 0.045)), elbow: V.add(across, v3(0, -0.3, 0)) }],
      bat: null, look: t < 0.2 ? B : V.add(S, V.add(V.mul(dir, 3), v3(0, 0.4, 0))),
    };
    if (up <= 0) return s;
    // Up onto a knee.
    const kneel = readyBody(0.9), over = V.mul(flat(P), 0.75);
    kneel.P = V.add(V.add(kneel.P, over), v3(0, -0.2, 0));
    kneel.feet = kneel.feet.map((f) => ({ ...f, at: V.add(f.at, over) }));
    kneel.hands = kneel.hands.map((h) => ({ ...h, at: V.add(V.add(h.at, over), v3(0, -0.1, 0)) }));
    return mix(s, kneel, up);
  };
}

/**
 * An overarm throw, facing the target. t: seconds from the ball leaving the hand, which is out in
 * front of the right shoulder.
 */
export function throwBody(t, low = 0) {
  const pYaw = THROW.pYaw(t), cYaw = THROW.cYaw(t), P = THROW.hips(t), w = unit(THROW.trunk(t));
  const S = V.add(P, V.mul(w, TRUNK));
  const step = ease(t, -0.24, -0.07);
  const front = v3(-0.12, ANKLE + Math.sin(Math.PI * step) * 0.12, Mathf.lerp(0.02, 0.52, step));
  const through = ease(t, 0.06, 0.3) * (1 - low);
  // Thrown from the knees when there's no time to get up.
  P.y -= 0.36 * low;
  S.y -= 0.36 * low;
  return {
    P, w, pYaw, cYaw, brace: 0,
    feet: [{ at: front, yaw: 8, pitch: 0, air: step > 0 && step < 1 },
      { at: v3(0.14, ANKLE + Math.sin(Math.PI * through) * 0.1, Mathf.lerp(-0.22, 0.36, through)), yaw: Mathf.lerp(55, 10, ease(t, -0.1, 0.2)), pitch: 45 * ease(t, -0.12, 0.05) * (1 - through), air: through > 0 && through < 1 }],
    hands: [{ at: V.add(S, THROW.lead(t)), elbow: v3(-0.9, -0.4, 0) }, { at: V.add(S, THROW.arm(t)), elbow: V.lerp(v3(0.8, 0.1, -0.5), v3(0.9, -0.2, 0.2), ease(t, -0.08, 0.05)) }],
    bat: null, look: V.add(S, v3(0, 0, 12)),
  };
}
const THROW = {
  pYaw: curve([[-0.36, 10], [-0.2, 55], [-0.06, 25], [0, 0], [0.14, -22], [0.4, -8]]),
  cYaw: curve([[-0.36, 10], [-0.18, 78], [-0.06, 55], [0, 5], [0.12, -45], [0.4, -20]]),
  hips: curve([[-0.36, v3(0, 0.84, -0.04)], [-0.18, v3(0.02, 0.85, -0.12)], [0, v3(-0.02, 0.84, 0.2)], [0.16, v3(-0.03, 0.83, 0.32)], [0.4, v3(-0.01, 0.87, 0.3)]]),
  trunk: curve([[-0.36, v3(0, 1, 0.2)], [-0.18, v3(0.06, 1, -0.16)], [-0.05, v3(-0.05, 1, 0)], [0, v3(-0.18, 1, 0.25)], [0.14, v3(-0.12, 0.85, 0.6)], [0.4, v3(0, 1, 0.2)]]),
  arm: curve([[-0.36, v3(0.12, -0.32, 0.28)], [-0.22, v3(0.3, -0.42, -0.2)], [-0.12, v3(0.34, 0.12, -0.38)], [-0.05, v3(0.42, 0.26, -0.14)], [0, v3(0.28, 0.34, 0.32)], [0.08, v3(0.02, -0.02, 0.58)], [0.2, v3(-0.2, -0.45, 0.3)], [0.4, v3(0.12, -0.46, 0.12)]]),
  lead: curve([[-0.36, v3(-0.08, -0.32, 0.28)], [-0.16, v3(-0.12, 0.05, 0.56)], [0, v3(-0.3, -0.2, 0.2)], [0.14, v3(-0.3, -0.3, -0.2)], [0.4, v3(-0.22, -0.48, 0.08)]]),
};
