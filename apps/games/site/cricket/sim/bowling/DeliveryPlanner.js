import { Geometry } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { SimRandom } from "../core/SimRandom.js";
import { Vec3 } from "../core/Vec3.js";
import { BallCondition, BowlingSide, CreasePosition, DeliveryType, Handedness } from "../model/Enums.js";
import { BallPhysics, BallState, FlightModel } from "../physics/BallPhysics.js";
import { DeliveryProfiles } from "./DeliveryProfiles.js";

/** Everything the bowler decides for one delivery (from the user's controls or the AI). */
export class BowlingIntent {
  constructor(init = {}) {
    this.delivery = DeliveryType.Stock;
    this.side = BowlingSide.OverTheWicket;
    this.crease = CreasePosition.Normal;

    /** Pitch-marker target in world space (X across, Z along the pitch). */
    this.targetX = 0;
    this.targetZ = Geometry.strikerStumpsZ - 6;

    /** Run-up effort 0–1. Above ~0.85 adds pace but costs accuracy and risks no-balls. */
    this.effort = 0.75;

    /** Swing/seam/spin amount 0–1 from the variation control. */
    this.variation = 0.6;

    /** Release timing error in seconds (0 = perfect, negative = early, positive = late). */
    this.releaseError = 0;

    /** The bowler has a word with the striker before this ball. */
    this.sledge = false;
    assignInit(this, init);
  }
}

export class DeliveryPlan {
  constructor(init = {}) {
    /** @type {BowlingIntent} */
    this.intent = null;
    this.delivery = DeliveryType.Stock;
    /** @type {BallState} */
    this.release = new BallState();
    /** @type {FlightModel} */
    this.flight = new FlightModel();
    this.intendedBounce = Vec3.zero;
    this.aimedBounce = Vec3.zero;
    this.speedKph = 0;
    this.frontFootNoBall = false;
    this.isFullToss = false;
    assignInit(this, init);
  }
}

/** Turns a bowling intent into release conditions that land the ball on (or near) the marker. */
export class DeliveryPlanner {
  static minTargetZ = -4;
  static maxTargetZ = Geometry.strikerStumpsZ - 0.4;

  static plan(intent, bowler, batterHand, ball, pitch, rng) {
    const skills = bowler.bowling;
    const profile = DeliveryProfiles.get(intent.delivery);
    const spinner = DeliveryProfiles.isSpin(skills.type);
    const batterSign = batterHand === Handedness.Right ? 1 : -1;
    const armSign = bowler.bowlingArm === Handedness.Right ? 1 : -1;

    const effort = clamp(intent.effort, 0, 1);
    const variation = clamp(intent.variation, 0, 1);
    const accuracy = skills.accuracy / 100;
    const mastery = clamp(skills.variation / 100 + (profile.type === DeliveryProfiles.stock(skills.type) ? 0.3 : 0), 0, 1);

    // Speed: base pace, effort and the delivery's own factor.
    const baseKph = skills.paceKph > 0 ? skills.paceKph : spinner ? 88 : 130;
    const kph = baseKph * profile.speedFactor * (0.9 + 0.14 * effort) * (1 + 0.01 * rng.nextGaussian());
    const speed = kph / 3.6;

    // Accuracy: release timing, over-effort and delivery difficulty push the ball off the marker.
    const timing = Math.abs(intent.releaseError);
    const overEffort = Math.max(0, effort - 0.85) / 0.15;
    const loose = DeliveryPlanner.looseness(profile, variation);
    const spread = 0.06 + 0.22 * (1 - accuracy) + 0.25 * profile.difficulty * (1 - mastery) + 0.15 * overEffort +
      LooseSpread * loose * (1.5 - accuracy);
    const lengthError = intent.releaseError * 9 + rng.nextGaussian() * spread * 1.4;
    const lineError = Math.sign(intent.releaseError) * timing * 2.5 + rng.nextGaussian() * spread;

    const targetZ = clamp(intent.targetZ, DeliveryPlanner.minTargetZ, DeliveryPlanner.maxTargetZ);
    const intended = new Vec3(intent.targetX, Geometry.ballRadius, targetZ);
    const aimed = new Vec3(intent.targetX + lineError, Geometry.ballRadius, targetZ + lengthError);
    const fullToss = aimed.z > Geometry.strikerStumpsZ - 0.25;

    const noBall = (intent.releaseError > 0.09 && rng.chance(0.35 + 0.4 * overEffort)) ||
      rng.chance(0.004 + 0.03 * overEffort);

    const release = DeliveryPlanner.releasePoint(intent, bowler.bowlingArm, spinner);
    const flight = buildFlight(profile, skills, variation, mastery, batterSign, armSign, ball, rng);
    const spinVec = buildSpin(profile, skills, variation, batterSign, armSign);

    const state = new BallState({ position: release, spin: spinVec });
    if (fullToss) {
      // Aim at waist height at the popping crease instead of bouncing.
      const dest = new Vec3(aimed.x, 0.9, Geometry.strikerPoppingZ);
      state.velocity = solveNoBounce(release, spinVec, dest, speed, flight, pitch);
    } else {
      state.velocity = DeliveryPlanner.solveToBounce(release, spinVec, aimed, speed, flight, pitch);
    }

    return new DeliveryPlan({
      intent,
      delivery: intent.delivery,
      release: state,
      flight,
      intendedBounce: intended,
      aimedBounce: aimed,
      speedKph: kph,
      frontFootNoBall: noBall,
      isFullToss: fullToss,
    });
  }

  /**
   * How much control a bowler gives up for big movement, 0–1: nothing up to FreeVariation, all of it at 100%.
   * Balls that go straight on have nothing to gain from the slider, so they never pay.
   */
  static looseness(profile, variation) {
    const moves = profile.swing !== 0 || profile.seam !== 0 || profile.turn !== 0;
    return moves ? Math.max(0, variation - FreeVariation) / (1 - FreeVariation) : 0;
  }

  static releasePoint(intent, arm, spinner) {
    // Over the wicket for a right-armer releases just to the off side of the stumps (+X);
    // round the wicket comes from the other side. Left-armers mirror.
    let x = intent.side === BowlingSide.OverTheWicket ? 0.22 : -0.7;
    x += intent.crease === CreasePosition.Close ? -0.12 * Math.sign(x)
      : intent.crease === CreasePosition.Wide ? 0.35 * Math.sign(x)
      : 0;
    if (arm === Handedness.Left) x = -x;
    const height = spinner ? 1.95 : 2.2;
    return new Vec3(x, height, Geometry.bowlerPoppingZ + 0.35);
  }

  /** Shooting method: aim, simulate to the first bounce, correct, repeat. */
  static solveToBounce(release, spinVec, bounce, speed, flight, pitch) {
    let aim = bounce;
    let velocity = initialGuess(release, aim, speed);

    for (let i = 0; i < 10; i++) {
      velocity = initialGuess(release, aim, speed);
      const landing = firstBounce(release, spinVec, velocity, flight, pitch);
      const error = landing.sub(bounce);
      if (Math.abs(error.x) < 0.01 && Math.abs(error.z) < 0.01) break;
      aim = new Vec3(aim.x - error.x, aim.y, aim.z - error.z);
    }
    return velocity;
  }
}

/** How far the ball moves at full variation. Tuned so 100% on the slider is a big, visible hooping or ripping ball. */
const SwingPower = 4;
const SeamPower = 2.3;
const TurnPower = 1.65;
const DriftPower = 6;

/** Movement above this costs accuracy, up to LooseSpread metres of extra scatter for a middling bowler at 100%. */
const FreeVariation = 0.7;
const LooseSpread = 0.14;

function buildFlight(p, s, variation, mastery, batterSign, armSign, ball, rng) {
  // An ordinary bowler still moves it plenty; the best move it about half as much again.
  const swingSkill = 0.4 + 0.55 * (s.swing / 100);
  const seamSkill = 0.35 + 0.6 * (s.seam / 100);
  const turnSkill = s.turn / 100;

  let swing = p.swing * swingSkill * variation * SwingPower;
  if (p.needsOldBall) swing *= ball === BallCondition.Old ? 1 : ball === BallCondition.Worn ? 0.7 : 0.1;
  else if (p.swing !== 0) swing *= ball === BallCondition.New ? 1 : ball === BallCondition.Worn ? 0.6 : 0.25;

  const seam = Number.isNaN(p.seam) ? (rng.chance(0.5) ? 1 : -1) * 1.2 : p.seam;
  const seamDev = (seam + 0.6 * rng.nextGaussian()) * seamSkill * (0.2 + 0.8 * variation) * SeamPower *
    (ball === BallCondition.New ? 1 : 0.7);

  const turn = p.turn * (0.8 + 0.9 * turnSkill) * (0.15 + 0.85 * variation) * (0.85 + 0.15 * mastery) * TurnPower;

  return new FlightModel({
    swing: swing * batterSign,
    swingLateness: clamp(p.swingLateness + 0.3 * swingSkill * variation, 0, 1),
    seamDeviation: seamDev * batterSign,
    turn: turn * batterSign * armSign,
    bounceKick: p.bounceKick * (0.5 + 0.5 * variation),
  });
}

function buildSpin(p, s, variation, batterSign, armSign) {
  const driftSkill = s.drift / 100;
  const top = (p.topSpin - p.backSpin) * (0.6 + 0.4 * variation);
  const drift = p.driftSpin * (0.5 + 0.5 * driftSkill) * variation * DriftPower * batterSign * armSign;
  return new Vec3(top, drift, 0);
}

function solveNoBounce(release, spinVec, dest, speed, flight, pitch) {
  let aim = dest;
  let velocity = initialGuess(release, aim, speed);
  const rng = new SimRandom(1);
  for (let i = 0; i < 6; i++) {
    velocity = initialGuess(release, aim, speed);
    const s = new BallState({ position: release, velocity, spin: spinVec });
    const end = BallPhysics.simulate(s, flight, pitch, rng, dest.z);
    const error = end.position.sub(dest);
    aim = new Vec3(aim.x - error.x, aim.y - error.y, aim.z);
  }
  return velocity;
}

function firstBounce(release, spinVec, velocity, flight, pitch) {
  const s = new BallState({ position: release, velocity, spin: spinVec });
  const distance = Math.abs(Geometry.strikerStumpsZ - release.z);
  while (s.time < 3) {
    BallPhysics.step(s, flight, pitch, distance);
    if (s.position.y <= Geometry.ballRadius) return s.position;
    if (s.position.z > Geometry.strikerStumpsZ + 5) return s.position;
  }
  return s.position;
}

/** No-drag ballistic guess at the given speed toward a point at ball height. */
function initialGuess(from, to, speed) {
  const delta = to.sub(from);
  const horizontal = delta.horizontal.length;
  let vh = speed;
  let vy = 0;
  for (let i = 0; i < 4; i++) {
    const t = horizontal / vh;
    vy = (delta.y + 0.5 * BallPhysics.gravity * t * t) / t;
    vh = Math.sqrt(Math.max(speed * speed - vy * vy, 1));
  }
  const dir = delta.horizontal.normalized;
  return new Vec3(dir.x * vh, vy, dir.z * vh);
}
