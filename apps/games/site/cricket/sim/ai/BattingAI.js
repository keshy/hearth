import { LengthBand, LineBand } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { ShotCatalog, ShotCommand, ShotIntent } from "../batting/ShotCatalog.js";
import { ShotResolver } from "../batting/ShotResolver.js";
import { Footwork } from "../model/Enums.js";
import { DetMath } from "../core/DetMath.js";

export class BattingSituation {
  constructor(init = {}) {
    /** 0 = block for a draw, 0.5 = normal, 1 = slog every ball. */
    this.intent = 0.5;
    this.test = false;
    assignInit(this, init);
  }
}

/** Picks a shot and swing timing the way a batter of the given skill would. */
export class BattingAI {
  /**
   * @param {import("../play/DeliverySimulator.js").IncomingDelivery} ball
   * @param {import("../model/Roster.js").Player} batter
   * @param {BattingSituation} situation
   * @returns {ShotIntent}
   */
  /** form: the batter's FormModifiers for this ball (state, weaknesses, a lapse), or null. */
  static choose(ball, batter, situation, rng, form = null) {
    const skills = batter.batting;
    const skill = (skills.technique + (ball.isSpinner ? skills.vsSpin : skills.vsPace)) / 200;
    const aggression = clamp(0.75 * situation.intent + (0.25 * skills.aggression) / 100 + (form?.aggression ?? 0) +
      0.1 * rng.nextGaussian(), 0, 1);

    // Batters sometimes misread length/line, more so against movement, early on, or at a weakness.
    let length = ball.length;
    const line = ball.line;
    if (rng.chance(0.12 * (1 - skill) + 0.15 * ball.movement + (form?.misread ?? 0) + (form?.lapse ? 0.3 : 0))) {
      length = clamp(length + (rng.chance(0.5) ? 1 : -1), 1, 5);
    }

    const intent = new ShotIntent({ power: 0.3 + 0.65 * DetMath.pow(aggression, 1.5) });

    // A lapse can mean shouldering arms to one that is hitting the stumps.
    if (form?.lapse && line === LineBand.Stumps && length >= LengthBand.Good && rng.chance(0.3)) return ShotIntent.leave();
    if (shouldLeave(line, length, aggression, situation, rng)) return ShotIntent.leave();

    const goodLength = length === LengthBand.Good;
    const defend = (goodLength && line === LineBand.Stumps && rng.chance(0.8 - 0.65 * aggression)) ||
      (goodLength && line === LineBand.Off && rng.chance(0.55 - 0.6 * aggression)) ||
      (length === LengthBand.Yorker && rng.chance(0.75 - 0.4 * aggression));
    if (defend) {
      intent.command = ShotCommand.Defend;
      intent.power = 0.1;
    } else {
      intent.lofted = rng.chance(DetMath.pow(aggression, 3) * (length === LengthBand.Good ? 0.35 : 0.65));
      const natural = pickDirection(length, line, ball.isSpinner, aggression, rng);
      intent.directionDeg = ball.context.field != null
        ? findGap(natural, length, line, ball.isSpinner, intent.lofted, ball.context.field, skills, rng)
        : natural;
      if (ball.isSpinner && aggression > 0.7 && rng.chance(0.15)) intent.footwork = Footwork.Advance;
    }

    const spec = ShotCatalog.select(intent, length, line, ball.isSpinner);
    const contactZ = ShotResolver.contactZ(spec, intent.footwork);
    const contactTime = ball.atZ(contactZ).time;
    const sd = (0.012 + 0.075 * (1 - skills.timing / 100) * (1 + 0.8 * ball.movement)) * (form?.sdMult ?? 1) * (form?.lapse ? 1.8 : 1);
    intent.swingTime = contactTime - spec.swingDuration + rng.nextGaussian() * sd;
    return intent;
  }
}

/**
 * Looks for the widest gap among shots that suit the ball, near the batter's natural direction.
 * Ground shots care about ring fielders; lofted shots about the deep fielders.
 */
function findGap(natural, length, line, spinner, lofted, field, skills, rng) {
  const placement = (skills.technique + skills.footwork) / 200;
  let best = natural;
  let bestScore = -Number.MAX_VALUE;
  const probe = new ShotIntent({ lofted });
  for (let angle = -170; angle <= 170; angle += 5) {
    probe.directionDeg = angle;
    const spec = ShotCatalog.select(probe, length, line, spinner);
    if (!spec.coversAngle(angle) && !(lofted && ShotCatalog.isLoftable(spec))) continue;
    const suit = ShotCatalog.suitability(spec, length, line, spinner);
    if (suit < 0.5) continue;

    let gap = 180;
    for (const s of field.spots) {
      const relevant = lofted ? s.distance > 45 : s.distance < 45 || Math.abs(ShotCatalog.angleDelta(s.angleDeg, angle)) < 12;
      if (!relevant) continue;
      gap = Math.min(gap, Math.abs(ShotCatalog.angleDelta(s.angleDeg, angle)));
    }
    const score = Math.min(gap, 30) / 30 + suit * 0.6 - Math.abs(ShotCatalog.angleDelta(angle, natural)) / 120 +
      rng.nextGaussian() * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = angle;
    }
  }
  return best + rng.nextGaussian() * (4 + 10 * (1 - placement));
}

function shouldLeave(line, length, aggression, situation, rng) {
  if (line === LineBand.WideOff) return rng.chance(situation.test ? 0.85 : 0.55 - 0.5 * aggression);
  if (line === LineBand.Off && length >= LengthBand.Good && situation.test) return rng.chance(0.45 - 0.4 * aggression);
  if (length === LengthBand.Bouncer) return rng.chance(0.6 - 0.5 * aggression);
  return false;
}

function pickDirection(length, line, spinner, aggression, rng) {
  const jitter = rng.nextGaussian() * 10;
  switch (length) {
    case LengthBand.Short:
    case LengthBand.Bouncer:
      if (line === LineBand.Off || line === LineBand.WideOff) return 95 + jitter;
      return (length === LengthBand.Bouncer ? -115 : -75) + jitter;
    case LengthBand.Good:
      if (line === LineBand.Off || line === LineBand.WideOff) return 25 + jitter;
      if (line === LineBand.Stumps) return 0 + jitter;
      return -45 + jitter;
    default:
      if (spinner && aggression > 0.6 && rng.chance(0.3)) return -70 + jitter;
      if (line === LineBand.WideOff) return 75 + jitter;
      if (line === LineBand.Off) return 45 + jitter;
      if (line === LineBand.Stumps) return (rng.chance(0.5) ? -18 : 5) + jitter;
      return -60 + jitter;
  }
}
