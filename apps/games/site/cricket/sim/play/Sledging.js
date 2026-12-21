import { makeEnum } from "../core/Enum.js";
import { clamp } from "../core/MathUtil.js";
import { DetMath } from "../core/DetMath.js";

/** How a word with the opposition landed. */
export const SledgeResult = makeEnum("Rattled", "ShrugsOff", "FiredUp", "Warning", "Penalty", "Stopped");

/** Who started it. */
export const SledgeBy = makeEnum("Bowler", "Batter");

export class SledgeOutcome {
  constructor(by, fromId, toId, result) {
    this.by = by;
    this.fromId = fromId;
    this.toId = toId;
    this.result = result;
  }
}

/** Penalty runs for unfair conduct after a warning (Law 41). */
export const SledgePenaltyRuns = 5;

/**
 * Chirping at the opposition through one innings: who has been sledged, how often, and how close the
 * umpires are to stepping in. A team gets one word per over; each one raises its heat, which cools by
 * a third each over. Past the line the umpire warns the side, and after that the fielding side is
 * docked five penalty runs (the batting side is just told to get on with it).
 *
 * Every roll uses the session's sledging stream, so online peers agree.
 */
export class Sledging {
  constructor() {
    /** teamId → { heat, warned, lastOver } */
    this._teams = new Map();
    /** Times each player has been on the receiving end this innings. */
    this._received = new Map();
    /** Bowlers a batter has got at (or who were fired up by it): id → { needle, fire } */
    this._bowlers = new Map();
  }

  static HeatLimit = 2.5;

  _team(id) {
    let t = this._teams.get(id);
    if (!t) this._teams.set(id, t = { heat: 0, warned: false, lastOver: -1, cooledTo: 0 });
    return t;
  }

  /** Cools every side's heat to the given over. */
  cool(over) {
    for (const t of this._teams.values()) {
      if (over > t.cooledTo) { t.heat = Math.max(0, t.heat - (over - t.cooledTo) / 3); t.cooledTo = over; }
    }
  }

  canSledge(teamId, over) { return this._team(teamId).lastOver !== over; }
  warned(teamId) { return this._team(teamId).warned; }
  heat(teamId) { return this._team(teamId).heat; }

  /**
   * Records a sledge by a team and returns the umpire's response: null (none), Warning, or a
   * repeat after the warning (Penalty for the fielding side, Stopped for the batting side).
   */
  _umpire(teamId, over, fielding) {
    const t = this._team(teamId);
    this.cool(over);
    t.lastOver = over;
    t.heat += 1;
    if (t.heat < Sledging.HeatLimit) return null;
    if (!t.warned) { t.warned = true; return SledgeResult.Warning; }
    t.heat = 1;
    return fielding ? SledgeResult.Penalty : SledgeResult.Stopped;
  }

  /**
   * The bowler has a go at the striker. Steady, set batters shrug it off or get fired up; nervous
   * newcomers lose their focus and want to hit back.
   * @param {import("../batting/BatterForm.js").BatterForm} form
   * @param {import("../core/SimRandom.js").SimRandom} rng
   */
  bowlerSledges(teamId, over, bowler, striker, form, rng) {
    const umpire = this._umpire(teamId, over, true);
    const n = this._received.get(striker.id) ?? 0;
    this._received.set(striker.id, n + 1);
    let result;
    if (umpire === SledgeResult.Penalty) result = umpire;
    else {
      const t = form.temperament, set = form.settled;
      // Fast bowlers' words carry more menace.
      const menace = clamp((bowler.bowling.paceKph - 120) / 30, 0, 1) * 0.08;
      const pRattle = clamp((0.2 + 0.5 * (1 - t) + 0.15 * (1 - set) - 0.1 * form.confidence + menace) * DetMath.ipow(0.75, n), 0.05, 0.8);
      const pFire = clamp(0.08 + 0.25 * t + 0.08 * n, 0, 0.5);
      const u = rng.nextFloat();
      result = u < pRattle ? SledgeResult.Rattled : u < pRattle + pFire ? SledgeResult.FiredUp : SledgeResult.ShrugsOff;
      form.sledged(result === SledgeResult.Rattled ? 1 : result === SledgeResult.FiredUp ? -1 : 0, DetMath.ipow(0.8, n));
    }
    return { outcome: new SledgeOutcome(SledgeBy.Bowler, bowler.id, striker.id, result), warning: umpire === SledgeResult.Warning };
  }

  /**
   * The striker answers back. Bowlers short on composure lose their line; others steam in harder.
   * Talking always costs the batter a little concentration.
   */
  batterSledges(teamId, over, striker, bowler, form, rng) {
    const umpire = this._umpire(teamId, over, false);
    const n = this._received.get(bowler.id) ?? 0;
    this._received.set(bowler.id, n + 1);
    form?.distract(0.03);
    let result;
    if (umpire === SledgeResult.Stopped) {
      result = umpire;
      form?.distract(0.04);
    } else {
      const composure = bowler.batting.temperament / 100;
      const pRattle = clamp((0.2 + 0.45 * (1 - composure)) * DetMath.ipow(0.75, n), 0.05, 0.7);
      const pFire = clamp(0.12 + 0.2 * composure + 0.08 * n, 0, 0.5);
      const u = rng.nextFloat();
      result = u < pRattle ? SledgeResult.Rattled : u < pRattle + pFire ? SledgeResult.FiredUp : SledgeResult.ShrugsOff;
      const b = this._bowlers.get(bowler.id) ?? { needle: 0, fire: 0 };
      if (result === SledgeResult.Rattled) b.needle = Math.min(1, b.needle + DetMath.ipow(0.8, n));
      if (result === SledgeResult.FiredUp) { b.fire = Math.min(1, b.fire + 0.8); form?.distract(0.04); }
      this._bowlers.set(bowler.id, b);
    }
    return { outcome: new SledgeOutcome(SledgeBy.Batter, striker.id, bowler.id, result), warning: umpire === SledgeResult.Warning };
  }

  /** The bowler's state from sledging: needle (0–1, loses control) and fire (0–1, extra effort). */
  bowlerState(id) { return this._bowlers.get(id) ?? null; }

  /** Call after each ball the bowler delivers: the effect wears off over a few balls. */
  afterDelivery(id) {
    const b = this._bowlers.get(id);
    if (!b) return;
    b.needle *= 0.65;
    b.fire *= 0.65;
    if (b.needle < 0.03 && b.fire < 0.03) this._bowlers.delete(id);
  }
}
