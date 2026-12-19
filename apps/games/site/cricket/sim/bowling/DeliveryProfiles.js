import { assignInit } from "../core/MathUtil.js";
import { BowlerType, DeliveryType } from "../model/Enums.js";

/**
 * How a delivery type behaves, in the batter's frame (+ lateral = toward the batter's off side,
 * i.e. "away"). Swing and seam are defined relative to the batter; turn and drift are for a
 * right-arm bowler and mirror for left-arm bowlers.
 */
export class DeliveryProfile {
  constructor(init = {}) {
    this.type = DeliveryType.Stock;
    this.displayName = "";
    this.forPace = false;
    this.forFingerSpin = false;
    this.forWristSpin = false;
    this.speedFactor = 1;
    this.swing = 0;
    this.swingLateness = 0.3;
    /** NaN = random seam direction (wobble seam). */
    this.seam = 0;
    this.turn = 0;
    this.topSpin = 0;
    this.backSpin = 0;
    this.driftSpin = 0;
    this.bounceKick = 0;
    this.needsOldBall = false;
    /** Default length (distance from the striker's stumps) to suggest for the marker. */
    this.suggestedLength = 6;
    /** Base difficulty: harder deliveries lose more accuracy when mistimed. */
    this.difficulty = 0.3;
    assignInit(this, init);
  }
}

function pace(t, name, { speed = 1, swing = 0, late = 0.3, seam = 0, dip = 0, kick = 0, length = 6.5, needsOld = false, randomSeam = false, difficulty = 0.3 } = {}) {
  return new DeliveryProfile({
    type: t,
    displayName: name,
    forPace: true,
    speedFactor: speed,
    swing,
    swingLateness: late,
    seam: randomSeam ? NaN : seam,
    topSpin: dip,
    backSpin: dip > 0 ? 0 : 90,
    bounceKick: kick,
    needsOldBall: needsOld,
    suggestedLength: length,
    difficulty,
  });
}

function spin(t, name, { speed = 1, turn = 0, swing = 0, top = 0, back = 0, drift = 0, kick = 0, finger = true, wrist = true, difficulty = 0.3 } = {}) {
  return new DeliveryProfile({
    type: t,
    displayName: name,
    forFingerSpin: finger,
    forWristSpin: wrist,
    speedFactor: speed,
    swing,
    turn,
    topSpin: top,
    backSpin: back,
    driftSpin: drift,
    bounceKick: kick,
    suggestedLength: 4.5,
    difficulty,
  });
}

function build() {
  const D = DeliveryType;
  const list = [
    pace(D.Stock, "Stock ball", { seam: 0.6, difficulty: 0.1 }),
    pace(D.Outswinger, "Outswinger", { swing: 1, seam: 0.3, difficulty: 0.35 }),
    pace(D.Inswinger, "Inswinger", { swing: -1, seam: 0.3, difficulty: 0.35 }),
    pace(D.ReverseSwing, "Reverse swing", { swing: -1.1, late: 0.8, needsOld: true, difficulty: 0.5 }),
    pace(D.OffCutter, "Off cutter", { speed: 0.87, seam: -1.4, difficulty: 0.4 }),
    pace(D.LegCutter, "Leg cutter", { speed: 0.87, seam: 1.4, difficulty: 0.45 }),
    pace(D.SlowerBall, "Back-of-hand slower ball", { speed: 0.76, dip: 120, difficulty: 0.5 }),
    pace(D.KnuckleBall, "Knuckle ball", { speed: 0.8, dip: 60, seam: 0.4, difficulty: 0.55 }),
    pace(D.Yorker, "Yorker", { speed: 0.99, length: 0.9, difficulty: 0.5 }),
    pace(D.WideYorker, "Wide yorker", { speed: 0.98, length: 0.9, difficulty: 0.6 }),
    pace(D.Bouncer, "Bouncer", { length: 11, kick: 0.8, difficulty: 0.3 }),
    pace(D.WobbleSeam, "Wobble seam", { seam: 1.2, randomSeam: true, difficulty: 0.3 }),

    spin(D.OffBreak, "Off break", { turn: -1.6, top: 80, drift: 60, finger: true, wrist: false, difficulty: 0.1 }),
    spin(D.ArmBall, "Arm ball", { speed: 1.1, turn: 0, swing: 0.4, finger: true, wrist: false, difficulty: 0.35 }),
    spin(D.Doosra, "Doosra", { turn: 1.5, top: 60, finger: true, wrist: false, difficulty: 0.7 }),
    spin(D.CarromBall, "Carrom ball", { speed: 1.05, turn: 1.1, finger: true, wrist: false, difficulty: 0.6 }),

    spin(D.LegBreak, "Leg break", { turn: 2.0, top: 60, drift: -70, finger: false, wrist: true, difficulty: 0.15 }),
    spin(D.Googly, "Googly", { turn: -1.7, top: 80, finger: false, wrist: true, difficulty: 0.55 }),
    spin(D.Flipper, "Flipper", { speed: 1.1, back: 150, kick: -0.9, finger: false, wrist: true, difficulty: 0.65 }),
    spin(D.Slider, "Slider", { speed: 1.05, back: 60, kick: -0.5, finger: false, wrist: true, difficulty: 0.4 }),
    spin(D.TopSpinner, "Top spinner", { top: 220, kick: 0.9, finger: true, wrist: true, difficulty: 0.35 }),
  ];
  const map = new Map();
  for (const p of list) map.set(p.type, p);
  return map;
}

const PROFILES = build();

export class DeliveryProfiles {
  static get(type) { return PROFILES.get(type); }

  /** All profiles, in declaration order. */
  static get all() { return [...PROFILES.values()]; }

  /** Profiles a bowler type can bowl (C# For). */
  static for(bowler) {
    const out = [];
    for (const p of PROFILES.values()) {
      const ok = DeliveryProfiles.isFingerSpin(bowler) ? p.forFingerSpin : DeliveryProfiles.isWristSpin(bowler) ? p.forWristSpin : p.forPace;
      if (ok) out.push(p);
    }
    return out;
  }

  static isFingerSpin(t) { return t === BowlerType.OffSpin || t === BowlerType.LeftArmOrthodox; }
  static isWristSpin(t) { return t === BowlerType.LegSpin || t === BowlerType.LeftArmWrist; }
  static isSpin(t) { return DeliveryProfiles.isFingerSpin(t) || DeliveryProfiles.isWristSpin(t); }

  /** The stock spin delivery for a bowler type. */
  static stock(t) {
    switch (t) {
      case BowlerType.OffSpin: return DeliveryType.OffBreak;
      case BowlerType.LeftArmOrthodox: return DeliveryType.OffBreak;
      case BowlerType.LegSpin: return DeliveryType.LegBreak;
      case BowlerType.LeftArmWrist: return DeliveryType.LegBreak;
      default: return DeliveryType.Stock;
    }
  }
}
