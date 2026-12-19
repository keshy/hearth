import { makeEnum } from "../core/Enum.js";
import { Geometry } from "../core/Geometry.js";
import { BowlingIntent } from "../bowling/DeliveryPlanner.js";
import { DeliveryProfiles } from "../bowling/DeliveryProfiles.js";
import { FieldPresets } from "../fielding/FieldSetting.js";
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

  /** @returns {BowlingIntent} */
  static choose(bowler, batter, phase, ball, rng) {
    const skills = bowler.bowling;
    const spinner = DeliveryProfiles.isSpin(skills.type);
    const sign = batter === Handedness.Right ? 1 : -1;

    const options = skills.repertoire.length > 0
      ? skills.repertoire
      : DeliveryProfiles.for(skills.type).map((p) => p.type);
    const delivery = pickDelivery(options, skills.type, phase, ball, rng);
    const profile = DeliveryProfiles.get(delivery);

    let length = profile.suggestedLength;
    if (phase === MatchPhase.Death && !spinner && delivery === DeliveryType.Stock) length = rng.chance(0.5) ? 1.2 : 7.5;
    length += rng.nextGaussian() * 0.4;

    let line = delivery === DeliveryType.WideYorker ? 0.6 : spinner ? 0.05 : 0.15;
    line += rng.nextGaussian() * 0.06;

    return new BowlingIntent({
      delivery,
      side: BowlingSide.OverTheWicket,
      targetX: line * sign,
      targetZ: Geometry.strikerStumpsZ - length,
      effort: phase === MatchPhase.Death ? 0.85 : 0.78,
      variation: 0.55 + 0.3 * rng.nextFloat(),
      releaseError: rng.nextGaussian() * (0.012 + 0.035 * (1 - skills.accuracy / 100)),
    });
  }

  /**
   * Picks the next over's bowler: rested, under the over limit, best suited to the phase.
   * @param {import("../model/Roster.js").Player[]} xi
   */
  static pickBowler(innings, xi, phase, pitch) {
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
      const fatigue = card == null ? 0 : card.completedOvers * 0.04;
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
