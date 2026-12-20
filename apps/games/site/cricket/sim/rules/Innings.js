import { makeEnum } from "../core/Enum.js";
import { assignInit, idiv } from "../core/MathUtil.js";
import { DismissalType, ExtraType } from "../model/Enums.js";
import { DismissalLaws } from "./BallOutcome.js";

export class BatterCard {
  constructor(init = {}) {
    this.playerId = "";
    this.runs = 0;
    this.balls = 0;
    this.fours = 0;
    this.sixes = 0;
    this.batted = false;
    /** @type {import("./BallOutcome.js").Dismissal|null} */
    this.dismissal = null;
    assignInit(this, init);
  }

  get isOut() { return this.dismissal != null; }
  get strikeRate() { return this.balls === 0 ? 0 : (this.runs * 100) / this.balls; }
}

export class BowlerCard {
  constructor(init = {}) {
    this.playerId = "";
    this.legalBalls = 0;
    this.runs = 0;
    this.wickets = 0;
    this.maidens = 0;
    this.wides = 0;
    this.noBalls = 0;
    assignInit(this, init);
  }

  get completedOvers() { return idiv(this.legalBalls, 6); }
  get oversText() { return `${idiv(this.legalBalls, 6)}.${this.legalBalls % 6}`; }
  get economy() { return this.legalBalls === 0 ? 0 : (this.runs * 6) / this.legalBalls; }
}

export class Extras {
  constructor(init = {}) {
    this.wides = 0;
    this.noBalls = 0;
    this.byes = 0;
    this.legByes = 0;
    this.penalty = 0;
    assignInit(this, init);
  }

  get total() { return this.wides + this.noBalls + this.byes + this.legByes + this.penalty; }
}

export const InningsEndReason = makeEnum("None", "AllOut", "OversComplete", "TargetReached", "Declared", "MatchTimeUp");

export class BallResult {
  constructor(init = {}) {
    /** @type {import("./BallOutcome.js").BallOutcome} */
    this.outcome = null;
    this.strikerId = null;
    this.bowlerId = null;
    this.teamRuns = 0;
    this.wasFreeHit = false;
    this.wicketFell = false;
    this.incomingBatterId = null;
    this.overCompleted = false;
    this.maiden = false;
    this.inningsEnded = false;
    /** DismissalType or null. */
    this.disallowedDismissal = null;
    assignInit(this, init);
  }
}

/** Applies ball outcomes and enforces the Laws for a single innings. */
export class Innings {
  /**
   * @param {string[]} battingOrder
   * @param {import("./FormatRules.js").FormatRules} rules
   * @param {number|null} target
   */
  constructor(battingTeamId, bowlingTeamId, battingOrder, rules, target = null) {
    if (battingOrder.length < 2) throw new Error("Need at least two batters.");
    this.battingTeamId = battingTeamId;
    this.bowlingTeamId = bowlingTeamId;
    this.rules = rules;
    this.target = target ?? null;

    this.runs = 0;
    this.wickets = 0;
    this.legalBalls = 0;
    this.extras = new Extras();
    this.batters = battingOrder.map((id) => new BatterCard({ playerId: id }));
    /** @type {BowlerCard[]} */
    this.bowlers = [];

    this.strikerIndex = 0;
    this.nonStrikerIndex = 1;
    this.nextBatterIndex = 2;
    this.currentBowlerId = null;
    this.previousOverBowlerId = null;
    this.freeHitNext = false;
    this.endReason = InningsEndReason.None;

    this._runsConcededThisOverByBowler = 0;
    this._legalBallsThisOver = 0;

    this.batters[0].batted = true;
    this.batters[1].batted = true;
  }

  get isComplete() { return this.endReason !== InningsEndReason.None; }
  get currentOver() { return idiv(this.legalBalls, this.rules.ballsPerOver); }
  get ballInOver() { return this._legalBallsThisOver; }
  get isOverInProgress() { return this._legalBallsThisOver > 0; }
  get oversText() { return `${idiv(this.legalBalls, this.rules.ballsPerOver)}.${this.legalBalls % this.rules.ballsPerOver}`; }
  get striker() { return this.batters[this.strikerIndex]; }
  get nonStriker() { return this.batters[this.nonStrikerIndex]; }
  get runRate() { return this.legalBalls === 0 ? 0 : (this.runs * this.rules.ballsPerOver) / this.legalBalls; }
  get maxWickets() { return this.batters.length - 1; }

  /** number or null */
  get runsRequired() { return this.target != null ? Math.max(0, this.target - this.runs) : null; }

  /** number or null */
  get ballsRemaining() {
    return this.rules.isLimitedOvers ? this.rules.oversPerInnings * this.rules.ballsPerOver - this.legalBalls : null;
  }

  /** Finds or creates the card for a bowler. */
  bowlerCard(id) {
    let card = this.bowlers.find((b) => b.playerId === id);
    if (!card) {
      card = new BowlerCard({ playerId: id });
      this.bowlers.push(card);
    }
    return card;
  }

  /** Returns null if the bowler may bowl the next over, otherwise the reason they can't. */
  canBowlNextOver(bowlerId) {
    if (bowlerId === this.previousOverBowlerId) return "Cannot bowl consecutive overs.";
    if (this.rules.maxOversPerBowler > 0) {
      const card = this.bowlers.find((b) => b.playerId === bowlerId);
      if (card && card.completedOvers >= this.rules.maxOversPerBowler) {
        return `Has bowled the maximum ${this.rules.maxOversPerBowler} overs.`;
      }
    }
    return null;
  }

  startOver(bowlerId) {
    if (this.isComplete) throw new Error("Innings is complete.");
    if (this.isOverInProgress) throw new Error("Over already in progress.");
    const reason = this.canBowlNextOver(bowlerId);
    if (reason != null) throw new Error(reason);
    this.currentBowlerId = bowlerId;
    this.bowlerCard(bowlerId);
    this._runsConcededThisOverByBowler = 0;
  }

  /** Applies one delivery. Returns a BallResult describing over/innings transitions. */
  apply(o) {
    if (this.isComplete) throw new Error("Innings is complete.");
    if (this.currentBowlerId == null) throw new Error("Call startOver first.");

    const freeHit = this.freeHitNext;
    const result = new BallResult({ outcome: o, wasFreeHit: freeHit, strikerId: this.striker.playerId, bowlerId: this.currentBowlerId });

    if (o.isWicket && !DismissalLaws.isAllowed(o.dismissal.type, o.extra, freeHit)) {
      result.disallowedDismissal = o.dismissal.type;
      o.dismissal = null;
    }

    if (o.isWicket && o.dismissal.type !== DismissalType.RunOut && o.dismissal.type !== DismissalType.ObstructingTheField) {
      o.runsRun = 0;
      o.boundary = 0;
    }

    const bowler = this.bowlerCard(this.currentBowlerId);
    const striker = this.striker;
    const completed = o.completedRuns;
    let teamRuns = 0;
    let bowlerRuns = 0;

    switch (o.extra) {
      case ExtraType.None:
        striker.runs += completed;
        striker.balls++;
        if (o.boundary === 4) striker.fours++;
        if (o.boundary === 6) striker.sixes++;
        teamRuns = completed;
        bowlerRuns = completed;
        break;

      case ExtraType.Wide: {
        const wideRuns = this.rules.widePenalty + completed;
        this.extras.wides += wideRuns;
        bowler.wides++;
        teamRuns = wideRuns;
        bowlerRuns = wideRuns;
        break;
      }

      case ExtraType.NoBall:
        this.extras.noBalls += this.rules.noBallPenalty;
        bowler.noBalls++;
        striker.balls++;
        if (o.offBat) {
          striker.runs += completed;
          if (o.boundary === 4) striker.fours++;
          if (o.boundary === 6) striker.sixes++;
        } else {
          this.extras.noBalls += completed;
        }
        teamRuns = this.rules.noBallPenalty + completed;
        bowlerRuns = teamRuns;
        break;

      case ExtraType.Bye:
        this.extras.byes += completed;
        striker.balls++;
        teamRuns = completed;
        break;

      case ExtraType.LegBye:
        this.extras.legByes += completed;
        striker.balls++;
        teamRuns = completed;
        break;
    }

    this.runs += teamRuns;
    bowler.runs += bowlerRuns;
    this._runsConcededThisOverByBowler += bowlerRuns;
    result.teamRuns = teamRuns;

    if (o.isLegal) {
      this.legalBalls++;
      this._legalBallsThisOver++;
      bowler.legalBalls++;
    }

    if (this.rules.freeHitOnNoBall) {
      this.freeHitNext = o.extra === ExtraType.NoBall || (freeHit && !o.isLegal);
    }

    // Batters swap ends for each run physically completed (not for boundaries).
    if (o.boundary === 0 && o.runsRun % 2 === 1) this._swapStrike();

    if (o.isWicket) this._applyWicket(o.dismissal, bowler, result);

    this._checkInningsEnd();

    if (!this.isComplete && this._legalBallsThisOver >= this.rules.ballsPerOver) {
      result.overCompleted = true;
      result.maiden = this._runsConcededThisOverByBowler === 0;
      if (result.maiden) bowler.maidens++;
      this._legalBallsThisOver = 0;
      this.previousOverBowlerId = this.currentBowlerId;
      this.currentBowlerId = null;
      this._swapStrike();
      if (this.rules.isLimitedOvers && this.currentOver >= this.rules.oversPerInnings) {
        this.endReason = InningsEndReason.OversComplete;
      }
    } else if (this.isComplete && this._legalBallsThisOver >= this.rules.ballsPerOver) {
      result.overCompleted = true;
    }

    result.inningsEnded = this.isComplete;
    return result;
  }

  declare() {
    if (this.rules.isLimitedOvers) throw new Error("Declarations are only allowed in Tests.");
    this.endReason = InningsEndReason.Declared;
  }

  endForTime() {
    this.endReason = InningsEndReason.MatchTimeUp;
  }

  _applyWicket(d, bowler, result) {
    d.bowlerId = this.currentBowlerId;
    if (!d.batterOutId) d.batterOutId = this.striker.playerId;
    if (d.creditedToBowler) bowler.wickets++;

    const outIndex = this.batters.findIndex((b) => b.playerId === d.batterOutId);
    if (outIndex !== this.strikerIndex && outIndex !== this.nonStrikerIndex) {
      throw new Error(`Batter ${d.batterOutId} is not at the crease.`);
    }

    this.batters[outIndex].dismissal = d;
    this.wickets++;
    result.wicketFell = true;

    if (this.wickets >= this.maxWickets || this.nextBatterIndex >= this.batters.length) {
      this.endReason = InningsEndReason.AllOut;
      return;
    }

    const incoming = this.nextBatterIndex++;
    this.batters[incoming].batted = true;
    result.incomingBatterId = this.batters[incoming].playerId;

    // Run outs: the new batter takes the end where the wicket fell.
    // Everything else (incl. caught, per the 2022 Laws): the new batter is on strike.
    if (d.type === DismissalType.RunOut) {
      const outAtStrikerEnd = d.atStrikersEnd;
      const survivor = outIndex === this.strikerIndex ? this.nonStrikerIndex : this.strikerIndex;
      this.strikerIndex = outAtStrikerEnd ? incoming : survivor;
      this.nonStrikerIndex = outAtStrikerEnd ? survivor : incoming;
    } else if (outIndex === this.strikerIndex) {
      this.strikerIndex = incoming;
    } else {
      this.nonStrikerIndex = incoming;
    }
  }

  /** Penalty runs to the batting side (Law 41), outside any delivery. */
  awardPenalty(runs) {
    this.extras.penalty += runs;
    this.runs += runs;
    this._checkInningsEnd();
  }

  _checkInningsEnd() {
    if (this.isComplete) return;
    if (this.target != null && this.runs >= this.target) this.endReason = InningsEndReason.TargetReached;
  }

  _swapStrike() {
    [this.strikerIndex, this.nonStrikerIndex] = [this.nonStrikerIndex, this.strikerIndex];
  }
}
