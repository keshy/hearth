import { makeEnum } from "../core/Enum.js";
import { LengthBand, LineBand } from "../core/Geometry.js";
import { assignInit } from "../core/MathUtil.js";
import { Footwork, ShotType } from "../model/Enums.js";

export const ShotCommand = makeEnum("Play", "Defend", "Leave");

/**
 * Device-independent batting input. Every control preset (classic keys, mouse drag, touch swipe)
 * produces one of these.
 */
export class ShotIntent {
  constructor(init = {}) {
    this.command = ShotCommand.Play;

    /** Batter-frame angle in degrees: 0 = straight back past the bowler, +90 = square on the
     *  off side, -90 = square on the leg side, ±180 = fine behind the wicket. */
    this.directionDeg = 0;

    this.lofted = false;
    this.footwork = Footwork.Auto;

    /** 0–1. */
    this.power = 0.6;

    /** Sim time (seconds since release) at which the swing was triggered. null = no swing. */
    this.swingTime = null;

    /** Optional explicit ShotType (e.g. a dedicated sweep button). null = pick from direction. */
    this.explicit = null;

    /** The batter has a word with the bowler after this ball. */
    this.sledge = false;
    assignInit(this, init);
  }

  static leave() { return new ShotIntent({ command: ShotCommand.Leave }); }

  static defend(swingTime, f = Footwork.Auto) {
    return new ShotIntent({ command: ShotCommand.Defend, swingTime, footwork: f, power: 0.1 });
  }
}

export class ShotSpec {
  constructor(init = {}) {
    this.type = ShotType.Leave;
    this.name = "";
    this.minDeg = 0;
    this.maxDeg = 0;
    this.lofted = false;
    this.canBeGrounded = true;
    this.foot = Footwork.Auto;
    /** @type {number[]} LengthBand values */
    this.lengths = [];
    /** @type {number[]} LineBand values */
    this.lines = [];
    this.spinOnly = false;

    /** Time from trigger to bat-ball contact. */
    this.swingDuration = 0.2;

    /** Bat speed at full power, m/s. */
    this.maxBatSpeed = 30;

    this.baseElevationDeg = 0.5;

    /** Extra chance of a top/outside edge — cross-batted and improvised shots are riskier. */
    this.risk = 0.1;
    assignInit(this, init);
  }

  get centreDeg() { return (this.minDeg + this.maxDeg) / 2; }
  coversAngle(deg) { return deg >= this.minDeg && deg <= this.maxDeg; }
}

const L = LengthBand;
const N = LineBand;
const FULL = [L.Yorker, L.Full, L.FullToss];
const FULL_GOOD = [L.Full, L.Good, L.FullToss];
const GOOD_SHORT = [L.Good, L.Short];
const SHORT_ONLY = [L.Short, L.Bouncer];
const ANY_LENGTH = [L.FullToss, L.Yorker, L.Full, L.Good, L.Short, L.Bouncer];

const OFF_LINES = [N.Off, N.WideOff];
const STUMPS_OFF = [N.Stumps, N.Off];
const STUMPS_LEG = [N.Stumps, N.Leg];
const LEG_LINES = [N.Leg, N.WideLeg, N.Stumps];
const ANY_LINE = [N.WideLeg, N.Leg, N.Stumps, N.Off, N.WideOff];

function S(t, name, min, max, foot, lengths, lines, { bat = 28, elev = -2.5, swing = 0.2, lofted = false, spin = false, risk = 0.1 } = {}) {
  return new ShotSpec({
    type: t,
    name,
    minDeg: min,
    maxDeg: max,
    foot,
    lengths,
    lines,
    maxBatSpeed: bat,
    baseElevationDeg: elev,
    swingDuration: swing,
    lofted,
    canBeGrounded: !lofted,
    spinOnly: spin,
    risk,
  });
}

const T = ShotType;
const F = Footwork;
const ALL = Object.freeze([
  S(T.ForwardDefence, "Forward defence", -30, 30, F.Front, FULL_GOOD, ANY_LINE, { bat: 6, elev: -6, swing: 0.16, risk: 0 }),
  S(T.BackDefence, "Back-foot defence", -30, 30, F.Back, GOOD_SHORT, ANY_LINE, { bat: 5, elev: -8, swing: 0.14, risk: 0 }),
  S(T.StraightDrive, "Straight drive", -10, 10, F.Front, FULL_GOOD, STUMPS_OFF, { bat: 30 }),
  S(T.OffDrive, "Off drive", 10, 30, F.Front, FULL_GOOD, STUMPS_OFF, { bat: 30 }),
  S(T.CoverDrive, "Cover drive", 30, 70, F.Front, FULL_GOOD, OFF_LINES, { bat: 31, risk: 0.15 }),
  S(T.SquareDrive, "Square drive", 70, 100, F.Front, FULL_GOOD, OFF_LINES, { bat: 29, risk: 0.15 }),
  S(T.SquareCut, "Square cut", 75, 115, F.Back, GOOD_SHORT, OFF_LINES, { bat: 31, elev: -2, risk: 0.15 }),
  S(T.LateCut, "Late cut", 115, 155, F.Back, GOOD_SHORT, OFF_LINES, { bat: 22, elev: -3, risk: 0.2 }),
  S(T.Steer, "Steer to third man", 150, 180, F.Back, ANY_LENGTH, STUMPS_OFF, { bat: 14, elev: -3, swing: 0.16, risk: 0.15 }),
  S(T.UpperCut, "Upper cut", 110, 155, F.Back, SHORT_ONLY, OFF_LINES, { bat: 28, elev: 30, lofted: true, risk: 0.25 }),
  S(T.OnDrive, "On drive", -30, -10, F.Front, FULL_GOOD, STUMPS_LEG, { bat: 29, risk: 0.12 }),
  S(T.Flick, "Flick", -100, -30, F.Front, FULL_GOOD, STUMPS_LEG, { bat: 26, risk: 0.12 }),
  S(T.Glance, "Leg glance", -160, -110, F.Front, ANY_LENGTH, LEG_LINES, { bat: 16, elev: -3, risk: 0.1 }),
  S(T.Pull, "Pull", -115, -45, F.Back, SHORT_ONLY, ANY_LINE, { bat: 32, elev: 5, risk: 0.25 }),
  S(T.Hook, "Hook", -150, -95, F.Back, [L.Bouncer], LEG_LINES, { bat: 31, elev: 22, lofted: true, risk: 0.35 }),
  S(T.Sweep, "Sweep", -115, -60, F.Front, FULL_GOOD, ANY_LINE, { bat: 24, elev: -1, spin: true, risk: 0.25 }),
  S(T.SlogSweep, "Slog sweep", -80, -30, F.Front, FULL_GOOD, ANY_LINE, { bat: 29.7, elev: 30, lofted: true, spin: true, risk: 0.3 }),
  S(T.ReverseSweep, "Reverse sweep", 80, 135, F.Front, FULL_GOOD, ANY_LINE, { bat: 22, elev: -1, spin: true, risk: 0.35 }),
  S(T.Paddle, "Paddle sweep", -180, -125, F.Front, FULL_GOOD, LEG_LINES, { bat: 20, elev: -2, risk: 0.25 }),
  S(T.Ramp, "Ramp", 150, 180, F.Back, GOOD_SHORT, STUMPS_OFF, { bat: 22, elev: 27, lofted: true, risk: 0.3 }),
  S(T.SwitchHit, "Switch hit", 60, 120, F.Front, FULL_GOOD, ANY_LINE, { bat: 28, elev: 25, lofted: true, risk: 0.45 }),
  S(T.Slog, "Slog", -65, -20, F.Front, FULL_GOOD, ANY_LINE, { bat: 31, elev: 32, lofted: true, risk: 0.35 }),
  S(T.InsideOut, "Inside-out loft", 25, 70, F.Front, FULL_GOOD, [N.Leg, N.Stumps], { bat: 29.5, elev: 26, lofted: true, risk: 0.3 }),
  S(T.Helicopter, "Helicopter", -40, -10, F.Back, FULL, STUMPS_LEG, { bat: 33, elev: 28, lofted: true, risk: 0.35 }),
]);

const BY_TYPE = (() => {
  const d = new Map();
  for (const s of ALL) d.set(s.type, s);
  d.set(T.Leave, new ShotSpec({ type: T.Leave, name: "Leave", lengths: ANY_LENGTH, lines: ANY_LINE, maxBatSpeed: 0 }));
  return d;
})();

function nearMiss(allowed, actual) {
  for (const a of allowed) if (Math.abs(a - actual) === 1) return true;
  return false;
}

export class ShotCatalog {
  /** Every playable shot (excludes Leave), in catalogue order. */
  static all = ALL;

  static get(type) { return BY_TYPE.get(type); }

  /** How well a shot suits a delivery (0–1). */
  static suitability(shot, length, line, spinner) {
    if (shot.type === T.Leave) return 1;
    const l = shot.lengths.includes(length) ? 1 : nearMiss(shot.lengths, length) ? 0.5 : 0.15;
    const n = shot.lines.includes(line) ? 1 : 0.45;
    const s = shot.spinOnly && !spinner ? 0.55 : 1;
    return l * n * s;
  }

  /** Maps an intent plus the delivery to a concrete shot from the catalogue. */
  static select(intent, length, line, spinner) {
    if (intent.command === ShotCommand.Leave) return ShotCatalog.get(T.Leave);
    if (intent.explicit != null) return ShotCatalog.get(intent.explicit);

    if (intent.command === ShotCommand.Defend) {
      const back = intent.footwork === F.Back ||
        (intent.footwork === F.Auto && (length === L.Short || length === L.Bouncer));
      return ShotCatalog.get(back ? T.BackDefence : T.ForwardDefence);
    }

    let best = null;
    let bestScore = -Number.MAX_VALUE;
    for (const s of ALL) {
      if (s.type === T.ForwardDefence || s.type === T.BackDefence) continue;
      if (s.type === T.SwitchHit || (s.type === T.Ramp && !intent.lofted)) continue;
      if (s.spinOnly && !spinner) continue;
      // Nothing to hook unless it's quick and climbing.
      if (s.type === T.Hook && (spinner || (length !== L.Short && length !== L.Bouncer))) continue;

      const angleScore = s.coversAngle(intent.directionDeg)
        ? 1
        : -Math.abs(ShotCatalog.angleDelta(intent.directionDeg, s.centreDeg)) / 45;
      if (angleScore < -1) continue;

      const loftScore = intent.lofted === s.lofted ? 0.6
        : intent.lofted && ShotCatalog.isLoftable(s) ? 0.5
        : intent.lofted ? -0.6
        : -0.3;
      const footScore = intent.footwork === F.Auto || intent.footwork === F.Advance || intent.footwork === s.foot ? 0.4 : -0.8;
      const score = angleScore * 2 + loftScore + footScore + ShotCatalog.suitability(s, length, line, spinner);
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best ?? ShotCatalog.get(T.ForwardDefence);
  }

  /** Ground shots that can be hit in the air when the player asks for a loft. */
  static isLoftable(s) { return !s.lofted && (s.maxBatSpeed >= 24 || s.type === T.Paddle); }

  static angleDelta(a, b) {
    let d = (a - b) % 360;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  }
}
