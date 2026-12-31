import { Bands, Geometry, LengthBand, LineBand } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { SimRandom } from "../core/SimRandom.js";
import { Vec3 } from "../core/Vec3.js";
import { AssistLevel, IncomingBall, ShotResolver } from "../batting/ShotResolver.js";
import { ShotCommand } from "../batting/ShotCatalog.js";
import { BowlingIntent, DeliveryPlanner } from "../bowling/DeliveryPlanner.js";
import { DeliveryProfiles } from "../bowling/DeliveryProfiles.js";
import { Umpiring } from "../decisions/Umpiring.js";
import { FielderState, FieldingSim, RunningPolicy } from "../fielding/FieldingSim.js";
import {
  BallCondition, ContactQuality, DismissalType, ExtraType, Footwork, Handedness, MatchFormat, ShotType,
} from "../model/Enums.js";
import { BallPhysics, TrajectorySample } from "../physics/BallPhysics.js";
import { PitchConditions } from "../physics/PitchConditions.js";
import { BallOutcome, Dismissal } from "../rules/BallOutcome.js";

/** XORs a C# ulong seed (number or BigInt) with a constant. */
function seedXor(seed, k) {
  return BigInt.asUintN(64, BigInt(seed)) ^ k;
}

export class DeliveryContext {
  constructor(init = {}) {
    /** @type {import("../model/Roster.js").Player} */
    this.bowler = null;
    this.striker = null;
    this.nonStriker = null;
    this.keeper = null;
    /** @type {import("../model/Roster.js").Player[]} */
    this.fielders = [];
    /** @type {import("../fielding/FieldSetting.js").FieldSetting|null} */
    this.field = null;
    this.pitch = new PitchConditions();
    this.ball = BallCondition.New;
    /** @type {import("../rules/FormatRules.js").FormatRules} */
    this.rules = null;
    this.freeHit = false;
    this.bouncersThisOver = 0;
    this.boundaryRadius = Geometry.defaultBoundaryRadius;
    this.assist = AssistLevel.Pro;
    this.running = RunningPolicy.normal;
    /** 0 = fresh, 1 = spent (from the bowler's spell). */
    this.bowlerFatigue = 0;
    /** 0–1 from a batter's sledge: rattled (loses control) and fired up (steams in harder). */
    this.bowlerNeedle = 0;
    this.bowlerFire = 0;
    /** C# ulong: number or BigInt. */
    this.seed = 0;
    assignInit(this, init);
  }

  get maxBouncersPerOver() { return this.rules.format === MatchFormat.T20 ? 1 : 2; }
}

/** Phase 1 output: the ball in flight, before the batter acts. */
export class IncomingDelivery {
  constructor(init = {}) {
    /** @type {DeliveryContext} */
    this.context = null;
    /** @type {import("../bowling/DeliveryPlanner.js").DeliveryPlan} */
    this.plan = null;
    /** @type {TrajectorySample[]} */
    this.path = [];
    this.bounced = false;
    this.bouncePoint = Vec3.zero;
    this.bounceTime = 0;
    this.length = LengthBand.FullToss;
    this.line = LineBand.WideLeg;
    this.batterXAtStumps = 0;
    this.heightAtStumps = 0;
    this.heightAtCrease = 0;
    this.batterXAtCrease = 0;
    this.timeAtCrease = 0;
    this.speedKph = 0;
    this.movement = 0;
    this.isSpinner = false;
    this._states = [];
    assignInit(this, init);
  }

  /** Records a copy of the state (internal). */
  record(s) { this._states.push(s.clone()); }

  /** Time and ball state when the ball first reaches world Z. Returns { time, state }. */
  atZ(z) {
    const states = this._states;
    for (let i = 1; i < states.length; i++) {
      if (states[i].position.z >= z) {
        const a = states[i - 1];
        const b = states[i];
        const span = b.position.z - a.position.z;
        const t = span <= 0 ? 0 : (z - a.position.z) / span;
        const s = b.clone();
        s.position = Vec3.lerp(a.position, b.position, t);
        s.time = a.time + (b.time - a.time) * t;
        return { time: s.time, state: s };
      }
    }
    const last = states[states.length - 1].clone();
    return { time: last.time, state: last };
  }

  batterX(worldX) { return Umpiring.batterX(worldX, this.context.striker.battingHand); }
}

export class DeliveryReport {
  constructor(init = {}) {
    /** @type {IncomingDelivery} */
    this.incoming = null;
    /** @type {import("../batting/ShotCatalog.js").ShotIntent} */
    this.intent = null;
    /** @type {import("../batting/ShotResolver.js").ShotResult} */
    this.shot = null;
    /** @type {import("../fielding/FieldingSim.js").FieldingResult|null} */
    this.fielding = null;
    /** @type {import("../decisions/Umpiring.js").BallTracking|null} */
    this.tracking = null;
    this.outcome = new BallOutcome();
    this.hitPad = false;
    this.beaten = false;
    this.nearMissStumps = false;
    this.playedOn = false;
    this.caughtBehind = false;
    /** Edged to a slip. */
    this.caughtAtSlip = false;
    this.wasBouncer = false;
    this.headHighNoBall = false;
    this.deadBallTime = 0;
    /** The striker's FormModifiers for this ball (set by the session), or null. */
    this.form = null;
    assignInit(this, init);
  }
}

export class DeliverySimulator {
  /** @returns {IncomingDelivery} */
  static bowl(ctx, intent) {
    const rng = new SimRandom(ctx.seed);
    if (ctx.bowlerFatigue > 0) {
      // A tired bowler loses a yard of pace and some control.
      const tired = new SimRandom(seedXor(ctx.seed, 0x7135ED00n));
      const f = ctx.bowlerFatigue;
      intent = new BowlingIntent({ ...intent, effort: intent.effort * (1 - 0.15 * f), releaseError: intent.releaseError + tired.nextGaussian() * 0.022 * f });
    }
    if (ctx.bowlerNeedle > 0 || ctx.bowlerFire > 0) {
      const riled = new SimRandom(seedXor(ctx.seed, 0x51ED6E00n));
      const n = ctx.bowlerNeedle, f = ctx.bowlerFire;
      intent = new BowlingIntent({
        ...intent,
        effort: Math.min(1, intent.effort * (1 + 0.05 * f)),
        releaseError: intent.releaseError + riled.nextGaussian() * (0.03 * n + 0.008 * f),
      });
    }
    const plan = DeliveryPlanner.plan(intent, ctx.bowler, ctx.striker.battingHand, ctx.ball, ctx.pitch, rng);
    const incoming = new IncomingDelivery({
      context: ctx,
      plan,
      speedKph: plan.speedKph,
      isSpinner: DeliveryProfiles.isSpin(ctx.bowler.bowling.type),
    });

    const flightRng = new SimRandom(seedXor(ctx.seed, 0xB0B0B0B0n));
    const s = plan.release.clone();
    const distance = Math.abs(Geometry.strikerStumpsZ - s.position.z);
    incoming.record(s);
    incoming.path.push(new TrajectorySample(s.position, s.time));
    let step = 0;
    const endZ = Geometry.strikerStumpsZ + (ctx.field != null && ctx.field.keeperStandingUp ? 1.0 : 15);

    while (s.position.z < endZ && s.time < 4) {
      BallPhysics.step(s, plan.flight, ctx.pitch, distance);
      if (s.position.y <= Geometry.ballRadius && s.velocity.y < 0) {
        if (!incoming.bounced) {
          incoming.bounced = true;
          incoming.bouncePoint = s.position;
          incoming.bounceTime = s.time;
        }
        BallPhysics.bounce(s, plan.flight, ctx.pitch, flightRng, BallPhysics.isOnPitch(s.position));
      }
      incoming.record(s);
      if (++step % 5 === 0) incoming.path.push(new TrajectorySample(s.position, s.time));
    }
    incoming.path.push(new TrajectorySample(s.position, s.time));

    const atCrease = incoming.atZ(Geometry.strikerPoppingZ);
    const atStumps = incoming.atZ(Geometry.strikerStumpsZ);
    incoming.timeAtCrease = atCrease.time;
    incoming.heightAtCrease = atCrease.state.position.y;
    incoming.batterXAtCrease = incoming.batterX(atCrease.state.position.x);
    incoming.heightAtStumps = atStumps.state.position.y;
    incoming.batterXAtStumps = incoming.batterX(atStumps.state.position.x);
    incoming.length = Bands.length(incoming.bouncePoint.z, incoming.bounced);
    incoming.line = Bands.line(incoming.batterXAtStumps);

    // How much the ball deviated from a straight line through release and bounce.
    const rel = plan.release.position;
    const straightX = incoming.bounced
      ? rel.x + (incoming.bouncePoint.x - rel.x) *
        ((Geometry.strikerStumpsZ - rel.z) / Math.max(incoming.bouncePoint.z - rel.z, 0.1))
      : atStumps.state.position.x;
    // Each extra centimetre troubles the batter a little less than the last, so a big ripper is hard, not unplayable.
    // Movement in the air counts from the line the ball set out on, and more the later it comes.
    const v0 = plan.release.velocity;
    const turnAt = incoming.bounced ? incoming.bouncePoint : atStumps.state.position;
    const inAir = Math.abs(turnAt.x - (rel.x + (v0.x / v0.z) * (turnAt.z - rel.z)));
    const deviation = Math.abs(atStumps.state.position.x - straightX) + inAir * (0.5 + 0.5 * plan.flight.swingLateness);
    incoming.movement = deviation / (deviation + 0.45);
    return incoming;
  }

  /**
   * @param {{ human?: boolean, manualRuns?: boolean, form?: import("../batting/BatterForm.js").FormModifiers }} opts
   *   manualRuns: leave the running open for finishRuns when the ball stays in the field;
   *   human: the shot came from a player (timing assist applies only then); form: the batter's state.
   * @returns {DeliveryReport}
   */
  static resolve(incoming, intent, opts = {}) {
    const ctx = incoming.context;
    const assist = opts.human === false ? AssistLevel.Pro : ctx.assist;
    const rng = new SimRandom(seedXor(ctx.seed, 0x5EED5EEDn));
    const report = new DeliveryReport({ incoming, intent });
    const limited = ctx.rules.isLimitedOvers;

    const ball = new IncomingBall({
      length: incoming.length,
      line: incoming.line,
      bounceZ: incoming.bouncePoint.z,
      bounced: incoming.bounced,
      spinner: incoming.isSpinner,
      movement: incoming.movement,
      atZ: (z) => incoming.atZ(z),
    });
    const shot = ShotResolver.resolve(intent, ctx.striker, ball, assist, rng, opts.form ?? null);
    report.shot = shot;

    let noBall = incoming.plan.frontFootNoBall;
    if (Umpiring.isHeadHighNoBall(incoming.heightAtCrease, incoming.bounced)) {
      noBall = true;
      report.headHighNoBall = true;
    }
    if (incoming.length === LengthBand.Bouncer && incoming.heightAtCrease > 1.25) {
      report.wasBouncer = true;
      if (limited && ctx.bouncersThisOver >= ctx.maxBouncersPerOver) noBall = true;
    }

    const dismissalsCount = !noBall && !ctx.freeHit;
    const o = report.outcome;
    o.extra = noBall ? ExtraType.NoBall : ExtraType.None;

    if (shot.madeContact) resolveContact(report, ctx, dismissalsCount, !!opts.manualRuns, rng);
    else resolveNoContact(report, ctx, intent, limited, noBall, rng);

    report.deadBallTime = report.fielding != null
      ? Math.max(report.fielding.throwArrivalTime, report.fielding.boundary > 0 ? report.fielding.boundaryTime : 0) + 0.6
      : incoming.timeAtCrease + 0.8;
    return report;
  }

  /** Settles the runs the player called on a ball resolved with manualRuns. */
  static finishRuns(report, calls) {
    FieldingSim.run(report.fielding, calls);
    report.fielding.awaitingRuns = false;
    scoreRuns(report);
    return report;
  }

  /** @returns {FielderState[]} keeper, bowler, then the field's spots in order. */
  static buildFielders(ctx) {
    const hand = ctx.striker.battingHand;
    const sign = hand === Handedness.Right ? 1 : -1;
    const keeperUp = ctx.field != null && ctx.field.keeperStandingUp;
    const list = [
      new FielderState({
        player: ctx.keeper,
        isKeeper: true,
        position: new Vec3(0.25 * sign, 0, Geometry.strikerStumpsZ + (keeperUp ? 1.0 : 16)),
      }),
      new FielderState({
        player: ctx.bowler,
        isBowler: true,
        recovery: ctx.bowler.isSpinner ? 0.18 : 0.3,
        position: new Vec3(ctx.bowler.bowlingArm === Handedness.Right ? 1.0 : -1.0, 0, Geometry.bowlerPoppingZ + 4.5),
      }),
    ];

    if (ctx.field != null) {
      for (let i = 0; i < ctx.field.spots.length && i < ctx.fielders.length; i++) {
        list.push(new FielderState({ player: ctx.fielders[i], position: ctx.field.spots[i].world(hand) }));
      }
    }
    return list;
  }
}

function resolveContact(report, ctx, dismissalsCount, manualRuns, rng) {
  const shot = report.shot;
  const o = report.outcome;

  if (shot.contact === ContactQuality.InsideEdge || shot.contact === ContactQuality.BottomEdge) {
    const v = shot.exitVelocity;
    if (v.z > 0.5) {
      const t = (Geometry.strikerStumpsZ - shot.contactPoint.z) / v.z;
      const x = Umpiring.batterX(shot.contactPoint.x + v.x * t, ctx.striker.battingHand);
      const y = Math.max(Geometry.ballRadius, shot.contactPoint.y + v.y * t - 4.9 * t * t);
      if (Umpiring.hitsStumps(x, y)) {
        report.playedOn = true;
        if (dismissalsCount) {
          o.dismissal = new Dismissal({ type: DismissalType.Bowled, batterOutId: ctx.striker.id });
          return;
        }
      }
    }
  }

  const fielders = DeliverySimulator.buildFielders(ctx);
  const fielding = FieldingSim.resolve(shot.contactPoint, shot.exitVelocity, shot.exitSpin, fielders, ctx.pitch,
    ctx.boundaryRadius, manualRuns ? new RunningPolicy({ ...ctx.running, manual: true }) : ctx.running, rng);
  report.fielding = fielding;

  if (fielding.caught) {
    if (dismissalsCount) {
      report.caughtBehind = fielding.fielderId === ctx.keeper.id;
      const at = fielders.find((f) => f.player.id === fielding.fielderId)?.position;
      report.caughtAtSlip = !report.caughtBehind && shot.contact === ContactQuality.OutsideEdge && at != null &&
        at.z > Geometry.strikerStumpsZ + 2 && Math.abs(at.x) < 10;
      o.dismissal = new Dismissal({ type: DismissalType.Caught, batterOutId: ctx.striker.id, fielderId: fielding.fielderId });
    }
    return;
  }

  if (fielding.boundary > 0) {
    o.boundary = fielding.boundary;
    return;
  }

  if (!fielding.awaitingRuns) scoreRuns(report);
}

/** Puts the settled running (and any run out) into the outcome. */
function scoreRuns(report) {
  const { fielding, outcome: o } = report;
  const ctx = report.incoming.context;
  o.runsRun = fielding.runsCompleted;
  if (!fielding.runOut) return;
  const outBatter = fielding.runOutStriker ? ctx.striker : ctx.nonStriker;
  o.dismissal = new Dismissal({
    type: DismissalType.RunOut,
    batterOutId: outBatter.id,
    fielderId: fielding.fielderId,
    atStrikersEnd: fielding.runOutAtStrikersEnd,
  });
}

function resolveNoContact(report, ctx, intent, limited, noBall, rng) {
  const incoming = report.incoming;
  const shot = report.shot;
  const o = report.outcome;
  const dismissalsCount = !noBall && !ctx.freeHit;
  const offered = intent.command !== ShotCommand.Leave && intent.swingTime != null;

  const atPad = incoming.atZ(shot.contactZ);
  const padX = incoming.batterX(atPad.state.position.x);
  const padHeight = atPad.state.position.y;
  // Front pad moves across toward off stump; the back pad sits in front of middle and leg.
  let padCentre = shot.shot.foot === Footwork.Front ? 0.13 : -0.03;
  const st = shot.shot.type;
  if (st === ShotType.Sweep || st === ShotType.SlogSweep || st === ShotType.ReverseSweep) padCentre = 0.18;
  if (intent.command === ShotCommand.Leave) padCentre = 0.02;

  const stumpsX = incoming.batterXAtStumps;
  const stumpsY = incoming.heightAtStumps;
  report.beaten = offered;
  report.nearMissStumps = !Umpiring.hitsStumps(stumpsX, stumpsY) &&
    Math.abs(stumpsX) < Geometry.stumpsHalfWidth + Geometry.ballRadius + 0.05 &&
    stumpsY < Geometry.stumpHeight + 0.1;

  if (Math.abs(padX - padCentre) < 0.12 && padHeight < 0.62) {
    report.hitPad = true;
    shot.contact = ContactQuality.Pad;
    const bounceX = incoming.batterX(incoming.bouncePoint.x);
    const tracking = Umpiring.track(bounceX, incoming.bounced, padX, stumpsX, stumpsY, offered);
    report.tracking = tracking;
    if (dismissalsCount && Umpiring.onFieldLbw(tracking, rng)) {
      o.dismissal = new Dismissal({ type: DismissalType.Lbw, batterOutId: ctx.striker.id });
      return;
    }
    if (offered && rng.chance(0.2)) {
      o.extra = noBall ? ExtraType.NoBall : ExtraType.LegBye;
      o.offBat = false;
      o.runsRun = 1;
    }
    return;
  }

  if (Umpiring.hitsStumps(stumpsX, stumpsY)) {
    if (dismissalsCount) {
      o.dismissal = new Dismissal({ type: DismissalType.Bowled, batterOutId: ctx.striker.id });
      return;
    }
    report.nearMissStumps = true;
  }

  // Footwork takes the batter towards the contact line. Only count the part of
  // that step they could reach before the ball arrives at their shot position.
  const stepProgress = offered ? clamp((atPad.time - intent.swingTime) / shot.shot.swingDuration, 0, 1) : 0;
  const sideStep = clamp((padX - Geometry.strikerGuardX) * 0.42, -0.26, 0.34) * stepProgress;
  const stroke = stepProgress > 0 ? { x: padX, height: padHeight, sideStep } : null;
  const wide = !noBall && Umpiring.isWide(incoming.batterXAtCrease, incoming.heightAtCrease, limited, stroke);
  if (wide) {
    o.extra = ExtraType.Wide;
    o.offBat = false;
  }

  const keeperUp = ctx.field != null && ctx.field.keeperStandingUp;
  if (intent.footwork === Footwork.Advance && keeperUp && !ctx.freeHit && !noBall &&
    rng.chance(0.35 + (0.55 * ctx.keeper.fielding.keeping) / 100)) {
    o.dismissal = new Dismissal({ type: DismissalType.Stumped, batterOutId: ctx.striker.id, fielderId: ctx.keeper.id });
    return;
  }

  if (rng.chance((1 - ctx.keeper.fielding.keeping / 100) * 0.05 + (wide ? 0.04 : 0))) {
    const runs = rng.chance(0.3) ? 4 : 1;
    if (runs === 4) o.boundary = 4;
    else o.runsRun = 1;
    if (!wide && !noBall) o.extra = ExtraType.Bye;
    o.offBat = false;
  }
}
