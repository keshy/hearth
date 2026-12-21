import { makeEnum, values } from "../core/Enum.js";
import { LengthBand, LineBand } from "../core/Geometry.js";
import { clamp } from "../core/MathUtil.js";
import { SimRandom, seedMix } from "../core/SimRandom.js";
import { DeliveryProfiles } from "../bowling/DeliveryProfiles.js";
import { ContactQuality, ExtraType, MatchFormat } from "../model/Enums.js";
import { DetMath } from "../core/DetMath.js";

/** A technical flaw a batter carries into a match. Hidden until the fielding side spots it (or scouted it). */
export const Weakness = makeEnum("ShortBall", "Corridor", "FullStraight", "Spin", "LateMovement", "ChangeOfPace");

export const WeaknessNames = {
  [Weakness.ShortBall]: "the short ball",
  [Weakness.Corridor]: "the corridor outside off",
  [Weakness.FullStraight]: "full and straight",
  [Weakness.Spin]: "spin",
  [Weakness.LateMovement]: "late movement",
  [Weakness.ChangeOfPace]: "changes of pace",
};

/** Tuning for how much a batter's state raises the false-shot odds. */
const K = { base: 0.66, unset: 0.8, lax: 0.5, exposure: 1.0 };

/** Small stable hash of a player id, so a player's flaws depend only on the match seed and who they are. */
function idHash(id) {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
  return h;
}

/**
 * The per-delivery effect of a batter's state, consumed by the batting AI (shot choice, swing timing)
 * and the shot resolver (timing window, false-shot odds). All multipliers are 1 for a set, fresh,
 * focused batter facing a ball that doesn't find a weakness.
 */
export class FormModifiers {
  constructor(init = {}) {
    /** Scales the timing window (below 1 = a smaller window). Applies to human batters too. */
    this.windowMult = 1;
    /** Scales the chance of an edge or miss once the timing is graded. */
    this.falseMult = 1;
    /** Scales the AI's swing-timing spread. */
    this.sdMult = 1;
    /** Extra chance the AI misjudges the length. */
    this.misread = 0;
    /** Added to the AI's aggression (pressure and confidence). */
    this.aggression = 0;
    /** Chance this ball catches the batter in a lapse of concentration. */
    this.lapseChance = 0;
    /** Rolled per ball by the session. */
    this.lapse = false;
    /** How strongly this ball finds a weakness (0–1), and which. */
    this.exposure = 0;
    this.weakness = -1;
    Object.assign(this, init);
  }

  static get neutral() { return new FormModifiers(); }
}

/**
 * A batter's state through one innings: getting their eye in, concentration, fatigue, pressure,
 * confidence, and the flaws they carry. Updated after every ball the batter faces, entirely from
 * the deterministic ball result, so online peers and replays agree.
 */
export class BatterForm {
  /**
   * @param {import("../model/Roster.js").Player} player
   * @param {number|bigint} matchSeed
   * @param {number} format MatchFormat
   */
  constructor(player, matchSeed, format) {
    const b = player.batting;
    this.playerId = player.id;
    this.format = format;
    this.technique = b.technique / 100;
    this.temperament = b.temperament / 100;
    this.aggressionSkill = b.aggression / 100;
    this.balls = 0;
    this.runs = 0;
    this.dots = 0;
    this.baseFocus = 0.55 + 0.4 * this.temperament;
    this.focus = this.baseFocus;
    this.confidence = 0.5;
    this.fatigue = 0;
    /** Focus knocked off by a milestone just reached, recovering over the next few balls. */
    this.relief = 0;
    /** Focus lost to a sledge that got under their skin, wearing off over a few balls. */
    this.needle = 0;
    this.lastBeaten = false;

    const rng = new SimRandom(seedMix(matchSeed, 2654435761, idHash(player.id)));
    // Everyone has one flaw; weaker techniques often a second, and feel them more.
    const pool = values(Weakness);
    const count = rng.chance(0.15 + 0.5 * (1 - this.technique)) ? 2 : 1;
    /** @type {{ kind: number, severity: number, scouted: boolean }[]} */
    this.weaknesses = [];
    for (let i = 0; i < count && pool.length; i++) {
      const kind = pool.splice(rng.rangeInt(0, pool.length), 1)[0];
      const severity = clamp(0.2 + rng.nextFloat() * 0.35 + 0.25 * (1 - this.technique), 0.15, 1);
      this.weaknesses.push({ kind, severity, scouted: rng.chance(0.4) });
    }
    /** Weaknesses the fielding side has seen this innings. */
    this.revealed = new Set(this.weaknesses.filter((w) => w.scouted).map((w) => w.kind));
  }

  /** 0 on arrival, approaching 1 once the batter has their eye in (roughly 8–15 balls). */
  get settled() {
    const tau = 6 + 9 * (1 - this.technique);
    return 1 - DetMath.exp(-this.balls / tau);
  }

  /** Consecutive dot balls as pressure, 0–1. */
  get pressure() {
    const span = this.format === MatchFormat.Test ? 24 : this.format === MatchFormat.ODI ? 12 : 8;
    return clamp(this.dots / span, 0, 1);
  }

  /** Nerves near a fifty or a hundred. */
  get nerves() {
    const r = this.runs;
    return (r >= 44 && r < 50) || (r >= 90 && r < 100) ? 0.5 * (1 - this.temperament) + 0.1 : 0;
  }

  /** Concentration after fatigue, nerves and post-milestone relief. */
  get effectiveFocus() {
    return clamp(this.focus * (1 - 0.35 * this.fatigue) - this.nerves * 0.25 - this.relief - this.needle, 0.05, 1);
  }

  /** The weaknesses the bowling side may target: spotted or scouted ones. */
  get known() { return this.weaknesses.filter((w) => this.revealed.has(w.kind)); }

  /**
   * How hard this delivery tests each weakness: { kind, exposure } for the strongest one.
   * @param {import("../play/DeliverySimulator.js").IncomingDelivery} inc
   */
  exposureTo(inc) {
    let best = { kind: -1, exposure: 0 };
    for (const w of this.weaknesses) {
      const m = BatterForm.match(w.kind, inc);
      if (m * w.severity > best.exposure) best = { kind: w.kind, exposure: m * w.severity };
    }
    return best;
  }

  /** 0–1: how squarely a delivery tests a kind of weakness. */
  static match(kind, inc) {
    const len = inc.length, line = inc.line, spin = inc.isSpinner;
    switch (kind) {
      case Weakness.ShortBall:
        return spin ? 0 : len === LengthBand.Bouncer ? 1 : len === LengthBand.Short ? 0.75 : 0;
      case Weakness.Corridor:
        return spin || line !== LineBand.Off ? 0 : len === LengthBand.Good ? 0.75 : len === LengthBand.Full ? 0.5 : 0.15;
      case Weakness.FullStraight:
        return line !== LineBand.Stumps ? (line === LineBand.Leg && len <= LengthBand.Full ? 0.3 : 0)
          : len === LengthBand.Yorker ? 1 : len === LengthBand.Full ? 0.85 : len === LengthBand.FullToss ? 0.4 : 0;
      case Weakness.Spin:
        return spin ? 0.55 + 0.45 * clamp(inc.movement / 0.4, 0, 1) : 0;
      case Weakness.LateMovement:
        return spin ? 0 : clamp((inc.movement - 0.12) / 0.35, 0, 1);
      case Weakness.ChangeOfPace: {
        const p = DeliveryProfiles.get(inc.plan?.delivery);
        const off = p ? 1 - p.speedFactor : 0;
        return spin ? clamp(off * 3, 0, 0.6) : clamp((off - 0.04) / 0.14, 0, 1);
      }
    }
    return 0;
  }

  /** @returns {FormModifiers} */
  modifiers(inc) {
    const unset = 1 - this.settled;
    const focus = this.effectiveFocus;
    const lax = 1 - focus;
    const { kind, exposure } = this.exposureTo(inc);
    const fat = this.fatigue;
    const pressure = this.pressure;
    // Normalised so a set, focused batter is a little better than the base model and a new or
    // distracted one clearly worse.
    return new FormModifiers({
      windowMult: 1 / ((1 + 0.08 * unset) * (1 + 0.12 * exposure) * (1 + 0.05 * fat)),
      falseMult: K.base * (1 + K.unset * unset) * (1 + K.lax * lax) * (1 + K.exposure * exposure) * (1 + 0.25 * fat) *
        (1 + 0.25 * pressure * (1 - this.temperament)) * (1.1 - 0.2 * this.confidence) * (1 + 2 * this.needle),
      sdMult: 0.92 * (1 + 0.25 * unset) * (1 + 0.15 * lax) * (1 + 0.3 * exposure) * (1 + 0.1 * fat),
      misread: 0.04 * unset + 0.08 * exposure + 0.03 * lax + 0.15 * this.needle,
      // A needled batter wants to hit the bowler out of the attack.
      aggression: 0.25 * pressure * (1 - this.temperament) + 0.15 * (this.confidence - 0.5) - 0.1 * this.nerves + 0.6 * this.needle,
      lapseChance: 0.002 + 0.012 * lax * lax + 0.006 * fat + 0.12 * this.needle,
      exposure,
      weakness: kind,
    });
  }

  /**
   * Updates the state after a ball this batter faced.
   * @param {import("../play/DeliverySimulator.js").DeliveryReport} report
   * @param {FormModifiers} mods what this ball's modifiers were
   */
  afterBall(report, mods) {
    const o = report.outcome;
    if (o.extra === ExtraType.Wide) return;
    const shot = report.shot;
    const runsOffBat = o.offBat ? (o.boundary > 0 ? o.boundary : o.runsRun) : 0;
    const before = this.runs;
    this.balls++;
    this.runs += runsOffBat;
    this.dots = runsOffBat === 0 && o.runsRun === 0 && o.boundary === 0 ? this.dots + 1 : 0;

    // Long innings and hard running wear a batter down; a Test day is a marathon, a T20 a sprint.
    const perBall = this.format === MatchFormat.Test ? 1 / 700 : this.format === MatchFormat.ODI ? 1 / 320 : 1 / 160;
    this.fatigue = clamp(this.fatigue + perBall + 0.005 * (o.boundary > 0 ? 0 : o.runsRun), 0, 0.7);

    this.relief = Math.max(0, this.relief * 0.7 - 0.005);
    this.needle = this.needle * 0.6 < 0.01 ? 0 : this.needle * 0.6;
    this.focus += (this.baseFocus - this.focus) * 0.12;
    const edged = shot != null && (shot.contact === ContactQuality.OutsideEdge || shot.contact === ContactQuality.InsideEdge ||
      shot.contact === ContactQuality.TopEdge || shot.contact === ContactQuality.BottomEdge);
    const beaten = report.beaten || edged || report.nearMissStumps;
    if (o.boundary > 0) {
      this.confidence = clamp(this.confidence + 0.07, 0, 1);
      // A boundary often loosens the next shot, more so for a dasher.
      this.focus -= 0.05 * (0.4 + this.aggressionSkill);
    } else if (beaten) {
      this.confidence = clamp(this.confidence - 0.09, 0, 1);
      this.focus += 0.04;
    } else if (shot?.contact === ContactQuality.Middle) {
      this.confidence = clamp(this.confidence + 0.015, 0, 1);
    }
    if ((before < 50 && this.runs >= 50) || (before < 100 && this.runs >= 100)) this.relief = 0.18;
    this.focus = clamp(this.focus, 0.1, 1);

    // The fielding side learns from what troubled the batter.
    if (mods.weakness >= 0 && mods.exposure > 0.15 && (beaten || o.isWicket)) this.revealed.add(mods.weakness);
    this.lastBeaten = beaten;
  }

  /**
   * A sledge landed: +1 got under their skin, -1 fired them up, 0 shrugged off.
   * @param {number} strength 0–1, less each time the same batter is targeted
   */
  sledged(effect, strength) {
    if (effect > 0) this.needle = Math.min(0.45, this.needle + (0.15 + 0.25 * (1 - this.temperament)) * strength);
    else if (effect < 0) {
      this.focus = clamp(this.focus + 0.06 * strength, 0.1, 1);
      this.confidence = clamp(this.confidence + 0.06 * strength, 0, 1);
    }
  }

  /** Concentration spent on something other than the next ball. */
  distract(amount) { this.focus = clamp(this.focus - amount, 0.1, 1); }

  /** Short status lines for the HUD. */
  describe() {
    const tags = [];
    if (this.settled < 0.45) tags.push("New at the crease");
    else if (this.settled > 0.85 && this.confidence > 0.6) tags.push("Well set");
    if (this.fatigue > 0.45) tags.push("Tiring");
    if (this.pressure >= 0.5) tags.push(`Pressure · ${this.dots} dots`);
    if (this.nerves > 0) tags.push(this.runs < 50 ? "Nervous near 50" : "Nervous in the 90s");
    if (this.relief > 0.05) tags.push("Lost focus after the milestone");
    if (this.needle > 0.05) tags.push("Needled");
    if (this.confidence < 0.3) tags.push("Rattled");
    return tags;
  }
}

/** A bowler's spell: tiredness builds with consecutive overs and fades with rest. */
export class BowlerSpell {
  constructor() {
    this.lastOver = -99;
    this.spell = 0;
  }

  /** Call when the bowler starts an over (0-based over index). */
  startOver(over) {
    const gap = over - this.lastOver;
    // Bowling from one end means every other over; a longer gap is rest.
    this.spell = gap <= 2 ? this.spell + 1 : Math.max(1, this.spell + 1 - Math.floor((gap - 2) / 2) * 2);
    this.lastOver = over;
  }

  /** 0 = fresh, 1 = spent, given the bowler's stamina. */
  fatigue(bowler) {
    const s = bowler.bowling;
    const spin = DeliveryProfiles.isSpin(s.type);
    const comfortable = (spin ? 8 : 4) + (spin ? 6 : 5) * s.stamina / 100;
    return clamp((this.spell - comfortable) / 4, 0, 1);
  }
}
