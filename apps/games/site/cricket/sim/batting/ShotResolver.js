import { makeEnum } from "../core/Enum.js";
import { Bands, Geometry, LengthBand, LineBand } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { Vec3 } from "../core/Vec3.js";
import { ContactQuality, Footwork, Handedness, ShotType, TimingGrade } from "../model/Enums.js";
import { ShotCatalog, ShotCommand } from "./ShotCatalog.js";
import { DetMath } from "../core/DetMath.js";

export const AssistLevel = makeEnum("Beginner", "Pro", "Legend");

export class ShotResult {
  constructor(init = {}) {
    /** @type {import("./ShotCatalog.js").ShotSpec} */
    this.shot = null;
    this.timing = TimingGrade.Missed;
    this.timingError = 0;
    this.contact = ContactQuality.Middle;
    this.contactZ = 0;
    this.contactTime = 0;
    this.contactPoint = Vec3.zero;
    this.exitVelocity = Vec3.zero;
    this.exitSpin = Vec3.zero;
    this.directionDeg = 0;
    this.elevationDeg = 0;
    assignInit(this, init);
  }

  get madeContact() {
    const c = this.contact;
    return c === ContactQuality.Middle || c === ContactQuality.InsideEdge || c === ContactQuality.OutsideEdge ||
      c === ContactQuality.TopEdge || c === ContactQuality.BottomEdge;
  }
}

/**
 * Everything about the incoming ball the batter can react to. C# struct.
 * atZ(z) returns { time, state } (state is a BallState).
 */
export class IncomingBall {
  constructor(init = {}) {
    this.length = LengthBand.FullToss;
    this.line = LineBand.WideLeg;
    this.bounceZ = 0;
    this.bounced = false;
    this.spinner = false;
    this.movement = 0;
    /** @type {(z: number) => { time: number, state: import("../physics/BallPhysics.js").BallState }} */
    this.atZ = null;
    assignInit(this, init);
  }

  clone() { return new IncomingBall(this); }
}

export class ShotResolver {
  static contactZ(shot, footwork) {
    if (footwork === Footwork.Advance) return Geometry.strikerPoppingZ - 1.6;
    const foot = footwork === Footwork.Auto ? shot.foot : footwork;
    return foot === Footwork.Back ? Geometry.strikerPoppingZ + 0.45 : Geometry.strikerPoppingZ - 0.55;
  }

  static timingWindowScale(timingSkill, assist) {
    const a = assist === AssistLevel.Beginner ? 1.6 : assist === AssistLevel.Legend ? 0.75 : 1;
    return (0.75 + (0.5 * timingSkill) / 100) * a;
  }

  static grade(error, scale) {
    const e = Math.abs(error) / scale;
    if (e <= 0.018) return TimingGrade.Perfect;
    if (e <= 0.045) return TimingGrade.Good;
    if (e <= 0.09) return error < 0 ? TimingGrade.Early : TimingGrade.Late;
    if (e <= 0.15) return error < 0 ? TimingGrade.VeryEarly : TimingGrade.VeryLate;
    return TimingGrade.Missed;
  }

  /** form: the batter's FormModifiers for this ball (a set, focused batter when omitted). */
  static resolve(intent, batter, ball, assist, rng, form = null) {
    const bandLength = intent.footwork === Footwork.Advance && ball.bounced
      ? Bands.length(ball.bounceZ + 1.6)
      : ball.length;
    const shot = ShotCatalog.select(intent, bandLength, ball.line, ball.spinner);
    const batterSign = batter.battingHand === Handedness.Right ? 1 : -1;
    const skills = batter.batting;

    const contactZ = ShotResolver.contactZ(shot, intent.footwork);
    const { time: idealTime, state: stateAtContact } = ball.atZ(contactZ);
    const incomingSpeed = stateAtContact.velocity.length;

    const result = new ShotResult({
      shot,
      contactZ,
      contactTime: idealTime,
      contactPoint: stateAtContact.position,
    });

    if (intent.command === ShotCommand.Leave || intent.swingTime == null) {
      result.timing = TimingGrade.Missed;
      result.contact = ContactQuality.Miss;
      return result;
    }

    const error = intent.swingTime + shot.swingDuration - idealTime;
    result.timingError = error;
    result.timing = ShotResolver.grade(error, ShotResolver.timingWindowScale(skills.timing, assist) * (form?.windowMult ?? 1));

    const suit = ShotCatalog.suitability(shot, bandLength, ball.line, ball.spinner);
    const tech = (skills.technique + (ball.spinner ? skills.vsSpin : skills.vsPace)) / 200;
    const falseMult = (form?.falseMult ?? 1) * (form?.lapse ? 2.6 : 1);
    result.contact = rollContact(result.timing, shot, suit, tech, intent.power, ball, falseMult, rng, intent.lofted);

    if (!result.madeContact) return result;

    const scale = ShotResolver.timingWindowScale(skills.timing, assist) * (form?.windowMult ?? 1);
    computeExit(result, intent, shot, skills, incomingSpeed, error, tech, batterSign, rng, Math.abs(error) / scale, suit, ball.spinner);
    return result;
  }
}

function rollContact(timing, shot, suit, tech, power, ball, falseMult, rng, loftIntent = false) {
  if (timing === TimingGrade.Missed) return ContactQuality.Miss;

  // False-shot probability: timing sets the base, then technique, movement and shot risk scale it.
  const baseError = timing === TimingGrade.Perfect ? 0.03
    : timing === TimingGrade.Good ? 0.08
    : timing === TimingGrade.Early || timing === TimingGrade.Late ? 0.3
    : 0.6;
  const defensive = shot.type === ShotType.ForwardDefence || shot.type === ShotType.BackDefence;
  // Playing within yourself (low power) keeps the head still and the bat straight.
  let shotRisk = defensive
    ? 0.35
    : (1 + ExtraRisk * Math.max(0, shot.risk - PlainRisk) + 2 * shot.risk * (1 - suit) + (1 - suit)) * (0.5 + 0.5 * clamp(power, 0, 1));
  // Going aerial means committing early and swinging through the line: far less margin for error,
  // and less still when trying to hit it out of the ground.
  if (!defensive && (shot.lofted || loftIntent)) shotRisk *= LoftRisk + LoftPowerRisk * DetMath.ipow(clamp(power, 0, 1), 2);
  const pFalse = Math.min(0.92, baseError * (1.4 - tech) * (1 + 1.5 * ball.movement) * shotRisk * falseMult * (ball.spinner ? 1 : PaceFalse));

  if (rng.nextFloat() >= pFalse) return ContactQuality.Middle;

  const t = shot.type;
  const crossBat = t === ShotType.Pull || t === ShotType.Hook || t === ShotType.Sweep || t === ShotType.SlogSweep ||
    t === ShotType.Slog || t === ShotType.Helicopter || t === ShotType.ReverseSweep || t === ShotType.Paddle;
  const late = timing === TimingGrade.Late || timing === TimingGrade.VeryLate;

  const wMiss = 0.2 + 0.3 * ball.movement;
  const wOutside = ball.line === LineBand.Off || ball.line === LineBand.WideOff ? 0.35 + (late ? 0.25 : 0) + (ball.spinner ? 0 : PaceEdge * ball.movement) : 0.1;
  const wInside = 0.15 + (ball.line === LineBand.Stumps ? 0.1 : 0);
  const wTop = crossBat ? 0.4 : 0.08;
  const wBottom = ball.length === LengthBand.Yorker ? 0.35 : 0.03;

  const total = wMiss + wOutside + wInside + wTop + wBottom;
  let r = rng.nextFloat() * total;
  if ((r -= wMiss) < 0) return ContactQuality.Miss;
  if ((r -= wOutside) < 0) return ContactQuality.OutsideEdge;
  if ((r -= wInside) < 0) return ContactQuality.InsideEdge;
  if ((r -= wTop) < 0) return ContactQuality.TopEdge;
  return ContactQuality.BottomEdge;
}

/** Pace finds the edge a little more often than spin, and more still when the ball is moving. */
const PaceFalse = 1.15;
const PaceEdge = 1.6;

/** What a slog, ramp or reverse costs over a plain shot, even to the right ball. */
const ExtraRisk = 2.5;
const PlainRisk = 0.15;

/** Extra pace (m/s) on a drive lofted off a spinner: there's time to get to the pitch and hit through it. */
const SpinLoftGain = 2.5;
const Drives = new Set([ShotType.StraightDrive, ShotType.OffDrive, ShotType.OnDrive, ShotType.CoverDrive]);

const LoftRisk = 0.5;
const LoftPowerRisk = 1.8;
/** A perfectly middled loft at full power clears most grounds, with little to spare. */
const LoftCarryMax = 1;
/** Carry lost per unit of normalised timing error on a lofted hit: only a true middle clears the rope. */
const LoftCarryLoss = 3.5;
/** Carry lost going aerial to a ball that doesn't suit the shot (a good length on off stump, say). */
const LoftSuitLoss = 0.5;

function computeExit(result, intent, shot, skills, incomingSpeed, error, tech, batterSign, rng, timingOff = 0, suit = 1, spinner = false) {
  const defence = shot.type === ShotType.ForwardDefence || shot.type === ShotType.BackDefence;
  const power = clamp(intent.power, 0, 1);
  const batSpeed = shot.maxBatSpeed * (0.35 + 0.65 * power) * (0.85 + (0.3 * skills.power) / 100);

  const timingMult = result.timing === TimingGrade.Perfect ? 1.05
    : result.timing === TimingGrade.Good ? 0.95
    : result.timing === TimingGrade.Early || result.timing === TimingGrade.Late ? 0.8
    : 0.6;
  const aerial = !defence && (shot.lofted || intent.lofted);
  const carry = Math.max(0.4, LoftCarryMax - LoftCarryLoss * timingOff - LoftSuitLoss * (1 - suit));

  let direction = clamp(intent.directionDeg, shot.minDeg - 15, shot.maxDeg + 15);
  // Late contact sends the ball squarer on the off side, early contact drags it to the leg side.
  direction += error * 170;
  direction += rng.nextGaussian() * (1.5 + 5 * (1 - tech));

  let elevation = shot.baseElevationDeg;
  if (!shot.lofted && intent.lofted && ShotCatalog.isLoftable(shot)) elevation = 26.5 + 6 * (1 - power);
  if (shot.lofted || intent.lofted) elevation += error < 0 ? -error * 160 : -error * 40;
  else if (!defence) {
    // Ground shots stay down when timed; playing early lifts the ball (the chipped catch).
    const popUp = error < 0 ? -error * 90 : 0;
    elevation = clamp(elevation + popUp + rng.nextGaussian() * 2, -5, 14);
  }

  let speed = defence
    ? 4 + 0.12 * incomingSpeed
    : batSpeed * 1.1 + 0.2 * incomingSpeed;
  if (aerial && spinner && Drives.has(shot.type)) speed += SpinLoftGain;
  speed *= aerial ? carry * (1 + 0.05 * rng.nextGaussian()) : timingMult;

  switch (result.contact) {
    case ContactQuality.OutsideEdge:
      // Mostly fine, to the keeper and first slip, thinning out through the cordon to gully.
      direction = 178 - 42 * DetMath.ipow(rng.nextFloat(), 2);
      if (spinner) {
        elevation = defence ? -3 + 8 * rng.nextFloat() : 2 + 10 * rng.nextFloat();
        speed = incomingSpeed * (0.45 + 0.2 * rng.nextFloat()) * (defence ? 0.6 : 1);
      } else {
        // The pace on the ball carries it. Soft hands in defence often make it die before the cordon.
        elevation = defence ? -3 + 13 * rng.nextFloat() : 3 + 12 * rng.nextFloat();
        speed = incomingSpeed * (0.65 + 0.25 * rng.nextFloat()) * (defence ? 0.85 : 1);
      }
      break;
    case ContactQuality.InsideEdge:
      direction = -(140 + 35 * rng.nextFloat());
      elevation = -2 + 6 * rng.nextFloat();
      speed = incomingSpeed * (0.35 + 0.2 * rng.nextFloat());
      break;
    case ContactQuality.TopEdge:
      direction += 40 * rng.nextGaussian();
      elevation = 55 + 20 * rng.nextFloat();
      speed *= 0.55;
      break;
    case ContactQuality.BottomEdge:
      elevation = -12;
      speed *= 0.35;
      break;
  }

  result.directionDeg = direction;
  result.elevationDeg = elevation;

  const th = (direction * Math.PI) / 180;
  const el = (elevation * Math.PI) / 180;
  const horizontal = new Vec3(DetMath.sin(th) * batterSign, 0, -DetMath.cos(th));
  result.exitVelocity = horizontal.mul(DetMath.cos(el)).add(Vec3.up.mul(DetMath.sin(el))).mul(speed);

  // Lofted hits carry back spin, which holds them up in the air a little.
  const side = Vec3.cross(Vec3.up, horizontal);
  result.exitSpin = side.mul(elevation > 10 ? -60 : 20);
}
