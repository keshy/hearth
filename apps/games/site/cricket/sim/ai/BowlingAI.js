import { makeEnum } from "../core/Enum.js";
import { Geometry } from "../core/Geometry.js";
import { BowlingIntent } from "../bowling/DeliveryPlanner.js";
import { DeliveryProfiles } from "../bowling/DeliveryProfiles.js";
import { FieldPresets } from "../fielding/FieldSetting.js";
import { Weakness } from "../batting/BatterForm.js";
import { BallCondition, BowlingSide, DeliveryType, Handedness, MatchFormat, PlayerRole } from "../model/Enums.js";

export const MatchPhase = makeEnum("Powerplay", "Middle", "Death", "TestNewBall", "TestOldBall");

export class BowlingAI {
  /** @param {import("../rules/Innings.js").Innings} innings */
  static phase(innings) {
    const rules = innings.rules;
    if (!rules.isLimitedOvers) {
      const oversSinceNew = rules.newBallAfterOvers > 0 ? innings.currentOver % rules.newBallAfterOvers : innings.currentOver;
      return oversSinceNew < 20 ? MatchPhase.TestNewBall : MatchPhase.TestOldBall;
    }
    const over = innings.currentOver;
    if (over < (rules.format === MatchFormat.T20 ? 6 : 10)) return MatchPhase.Powerplay;
    if (over >= rules.oversPerInnings - (rules.format === MatchFormat.T20 ? 4 : 8)) return MatchPhase.Death;
    return MatchPhase.Middle;
  }

  /**
   * @param {import("../batting/BatterForm.js").BatterForm|null} form the striker's state, for a plan of attack
   * @param {number} bouncersLeft bouncers still allowed this over
   * @returns {BowlingIntent}
   */
  static choose(bowler, batter, phase, ball, rng, form = null, bouncersLeft = 1) {
    const skills = bowler.bowling;
    const spinner = DeliveryProfiles.isSpin(skills.type);
    const sign = batter === Handedness.Right ? 1 : -1;

    const options = skills.repertoire.length > 0
      ? skills.repertoire
      : DeliveryProfiles.for(skills.type).map((p) => p.type);
    const usable = options.filter((d) => !DeliveryProfiles.get(d).needsOldBall || ball === BallCondition.Old);
    const attack = form ? planAttack(form, usable, skills, spinner, phase, bouncersLeft, rng) : null;
    const delivery = attack?.delivery ?? pickDelivery(options, skills.type, phase, ball, rng);
    const profile = DeliveryProfiles.get(delivery);

    let length = attack?.length ?? profile.suggestedLength;
    if (!attack && phase === MatchPhase.Death && !spinner && delivery === DeliveryType.Stock) length = rng.chance(0.5) ? 1.2 : 7.5;
    length += rng.nextGaussian() * 0.4;

    let line = attack?.line ?? (delivery === DeliveryType.WideYorker ? 0.6 : spinner ? 0.05 : 0.15);
    line += rng.nextGaussian() * 0.06;
    const variation = 0.55 + 0.3 * rng.nextFloat();
    line -= BowlingAI.allowance(profile, variation, bowler.bowlingArm);

    return new BowlingIntent({
      delivery,
      side: BowlingSide.OverTheWicket,
      targetX: line * sign,
      targetZ: Geometry.strikerStumpsZ - length,
      effort: attack?.effort ?? (phase === MatchPhase.Death ? 0.85 : 0.78),
      variation,
      releaseError: rng.nextGaussian() * (0.012 + 0.035 * (1 - skills.accuracy / 100)),
    });
  }

  /** How far inside the target line to pitch a ball so its movement brings it back to where it's wanted (batter frame, m). */
  static allowance(profile, variation, arm) {
    const armSign = arm === Handedness.Right ? 1 : -1;
    const seam = Number.isNaN(profile.seam) ? 0 : profile.seam;
    return (0.14 * profile.swing + 0.06 * seam + 0.1 * profile.turn * armSign) * variation;
  }

  /**
   * Picks the next over's bowler: rested, under the over limit, best suited to the phase.
   * @param {import("../model/Roster.js").Player[]} xi
   * @param {(id: string) => number} [tiredness] spell fatigue 0–1 by player id
   */
  static pickBowler(innings, xi, phase, pitch, tiredness = null) {
    let best = null;
    let bestScore = -Number.MAX_VALUE;
    for (const p of xi) {
      if (!p.canBowl || p.role === PlayerRole.WicketKeeper) continue;
      if (innings.canBowlNextOver(p.id) != null) continue;
      const card = innings.bowlers.find((b) => b.playerId === p.id) ?? null;
      const s = p.bowling;
      const spin = DeliveryProfiles.isSpin(s.type);

      const quality = (s.accuracy + (spin ? s.turn : (s.swing + s.seam) / 2)) / 200;
      const middle = phase === MatchPhase.Middle || phase === MatchPhase.TestOldBall;
      const suit = spin ? (middle ? 0.3 : -0.2) + pitch.grip * 0.4 : (middle ? 0 : 0.3);
      const fatigue = (card == null ? 0 : card.completedOvers * 0.04) + (tiredness ? 0.6 * tiredness(p.id) : 0);
      const economy = card == null || card.legalBalls < 12 ? 0 : -(card.economy - 7) * 0.03;
      const score = quality + suit - fatigue + economy + (p.role === PlayerRole.Bowler ? 0.1 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = p;
      }
    }

    // Frontline bowlers exhausted: turn to a part-timer.
    if (best) return best;
    const partTimers = xi
      .filter((p) => p.role !== PlayerRole.WicketKeeper && innings.canBowlNextOver(p.id) == null)
      .sort((a, b) => b.bowling.accuracy - a.bowling.accuracy);
    return partTimers[0] ?? null;
  }

  static pickField(phase, bowler, format) {
    const spinner = DeliveryProfiles.isSpin(bowler.bowling.type);
    if (spinner) {
      return phase !== MatchPhase.Powerplay && (phase === MatchPhase.Death || format === MatchFormat.T20)
        ? FieldPresets.spinDefensive()
        : FieldPresets.spinAttacking();
    }
    switch (phase) {
      case MatchPhase.Powerplay: return FieldPresets.powerplayT20();
      case MatchPhase.Death: return FieldPresets.deathOvers();
      case MatchPhase.TestNewBall: return FieldPresets.paceAttacking();
      default: return FieldPresets.paceBalanced();
    }
  }
}

/**
 * A thinking bowler's plan for the next ball: go after a flaw the side has spotted, attack a new
 * batter's stumps, or dry up the runs when the batter is stuck. Null = bowl the usual ball.
 * Lengths are metres from the striker's stumps; lines are batter-frame metres at the bounce (+ = off).
 */
function planAttack(form, usable, skills, spinner, phase, bouncersLeft, rng) {
  const smart = 0.3 + 0.4 * (skills.accuracy + skills.variation) / 200;
  const has = (d) => usable.includes(d);
  const pick = (...ds) => ds.find((d) => has(d) && rng.chance(0.65)) ?? DeliveryProfiles.stock(skills.type);
  const stock = DeliveryProfiles.stock(skills.type);

  const known = form.known.sort((a, b) => b.severity - a.severity)[0];
  if (known && rng.chance(smart)) {
    switch (known.kind) {
      case Weakness.ShortBall:
        if (spinner) break;
        if (bouncersLeft > 0 && has(DeliveryType.Bouncer) && rng.chance(0.55)) return { delivery: DeliveryType.Bouncer, length: 10.5, line: 0.05 };
        return { delivery: stock, length: 8.6, line: 0.0 };
      case Weakness.Corridor:
        if (spinner) return { delivery: stock, length: 5.2, line: 0.3 };
        return { delivery: pick(DeliveryType.Outswinger, DeliveryType.LegCutter), length: 6.2, line: 0.27 };
      case Weakness.FullStraight:
        if (!spinner && has(DeliveryType.Yorker) && rng.chance(0.45)) return { delivery: DeliveryType.Yorker, length: 1.0, line: 0.0 };
        return { delivery: spinner ? pick(DeliveryType.ArmBall, DeliveryType.Flipper, DeliveryType.Slider) : pick(DeliveryType.Inswinger, DeliveryType.OffCutter), length: 3.4, line: 0.02 };
      case Weakness.Spin:
        if (!spinner) break;
        return { delivery: pick(DeliveryType.LegBreak, DeliveryType.OffBreak, DeliveryType.Googly, DeliveryType.Doosra), length: 5.4, line: 0.12 };
      case Weakness.LateMovement:
        if (spinner) break;
        return { delivery: pick(DeliveryType.Outswinger, DeliveryType.Inswinger, DeliveryType.ReverseSwing, DeliveryType.WobbleSeam), length: 5.4, line: 0.18 };
      case Weakness.ChangeOfPace:
        if (spinner) return { delivery: stock, length: 5.0, line: 0.08, effort: 0.45 };
        return { delivery: pick(DeliveryType.SlowerBall, DeliveryType.KnuckleBall, DeliveryType.OffCutter, DeliveryType.LegCutter), length: 5.2, line: 0.1 };
    }
  }
  // A new batter: make them play, full and at the stumps.
  if (form.settled < 0.4 && rng.chance(0.65 * smart)) {
    if (!spinner && has(DeliveryType.Yorker) && rng.chance(0.2)) return { delivery: DeliveryType.Yorker, length: 1.0, line: 0.02 };
    return { delivery: spinner ? stock : pick(DeliveryType.Inswinger, DeliveryType.Outswinger), length: spinner ? 4.6 : 4.2, line: 0.04 };
  }
  // Stuck batter: keep it tight on off stump and let the pressure do the work.
  if (form.dots >= 3 && phase !== MatchPhase.Death && rng.chance(smart)) {
    return { delivery: stock, length: spinner ? 5.2 : 6.0, line: spinner ? 0.08 : 0.2 };
  }
  return null;
}

function pickDelivery(options, type, phase, ball, rng) {
  const stock = DeliveryProfiles.stock(type);
  const stockChance = phase === MatchPhase.Death ? 0.35 : 0.6;
  if (!options.includes(stock) || rng.nextFloat() > stockChance) {
    const usable = options.filter((d) => !DeliveryProfiles.get(d).needsOldBall || ball === BallCondition.Old);
    if (phase === MatchPhase.Death) {
      const death = usable.filter((d) => d === DeliveryType.Yorker || d === DeliveryType.WideYorker ||
        d === DeliveryType.SlowerBall || d === DeliveryType.KnuckleBall);
      if (death.length > 0 && rng.chance(0.7)) return death[rng.rangeInt(0, death.length)];
    }
    if (usable.length > 0) return usable[rng.rangeInt(0, usable.length)];
  }
  return options.includes(stock) ? stock : options[0];
}
