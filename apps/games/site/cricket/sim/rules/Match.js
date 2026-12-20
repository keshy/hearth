import { makeEnum } from "../core/Enum.js";
import { assignInit, idiv, sum } from "../core/MathUtil.js";
import { Innings, InningsEndReason } from "./Innings.js";

export const ResultType = makeEnum("InProgress", "Win", "Tie", "Draw", "NoResult");

export class MatchResult {
  constructor(init = {}) {
    this.type = ResultType.InProgress;
    this.winnerTeamId = null;
    this.byRuns = 0;
    this.byWickets = 0;
    this.byInnings = false;
    this.summary = "";
    assignInit(this, init);
  }
}

export class MatchSide {
  constructor(init = {}) {
    this.teamId = null;
    this.name = null;
    /** @type {string[]} */
    this.battingOrder = null;
    assignInit(this, init);
  }
}

/** Sequences innings for any format and decides the result. */
export class Match {
  constructor(rules, home, away) {
    this.rules = rules;
    this.home = home;
    this.away = away;
    /** @type {Innings[]} */
    this.inningsList = [];
    this.result = new MatchResult();
    this.followOnEnforced = false;
    this._firstToBat = null;
  }

  get current() { return this.inningsList.length === 0 ? null : this.inningsList[this.inningsList.length - 1]; }
  get isOver() { return this.result.type !== ResultType.InProgress; }

  /** Total legal overs bowled in the match (drives Test match days/sessions). */
  get oversBowled() { return idiv(sum(this.inningsList, (i) => i.legalBalls), this.rules.ballsPerOver); }

  get day() {
    return this.rules.oversPerDay === 0 ? 1 : Math.min(this.rules.days, idiv(this.oversBowled, this.rules.oversPerDay) + 1);
  }

  toss(tossWinnerTeamId, electToBat) {
    const winner = tossWinnerTeamId === this.home.teamId ? this.home : this.away;
    const loser = winner === this.home ? this.away : this.home;
    this.tossWinnerId = winner.teamId;
    this.electedToBat = !!electToBat;
    this._firstToBat = electToBat ? winner : loser;
    this._startInnings(this._firstToBat, this.other(this._firstToBat), null);
  }

  other(side) { return side === this.home ? this.away : this.home; }
  side(teamId) { return teamId === this.home.teamId ? this.home : this.away; }

  totalRuns(teamId) { return sum(this.inningsList.filter((i) => i.battingTeamId === teamId), (i) => i.runs); }

  /**
   * Call after the current innings completes. In Tests, pass enforceFollowOn when the
   * bowling side chooses to enforce (only valid if the lead is big enough).
   */
  advance(enforceFollowOn = false) {
    const cur = this.current;
    if (cur == null || !cur.isComplete) throw new Error("Current innings is not complete.");
    if (this.isOver) return;

    if (this.rules.inningsPerSide === 1) this._advanceLimitedOvers();
    else this._advanceTest(enforceFollowOn);
  }

  canEnforceFollowOn() {
    if (this.rules.inningsPerSide !== 2 || this.inningsList.length !== 2) return false;
    const lead = this.inningsList[0].runs - this.inningsList[1].runs;
    return lead >= this.rules.followOnLead;
  }

  /** Ends a Test because time ran out. */
  endForTime() {
    this.current?.endForTime();
    this.result = new MatchResult({ type: ResultType.Draw, summary: "Match drawn" });
  }

  _advanceLimitedOvers() {
    if (this.inningsList.length === 1) {
      const first = this.inningsList[0];
      const chasing = this.side(first.bowlingTeamId);
      this._startInnings(chasing, this.side(first.battingTeamId), first.runs + 1);
      return;
    }

    const a = this.inningsList[0];
    const b = this.inningsList[1];
    if (b.runs > a.runs) this._winByWickets(b);
    else if (a.runs > b.runs) this._winByRuns(this.side(a.battingTeamId), a.runs - b.runs, false);
    else {
      this.result = new MatchResult({
        type: ResultType.Tie,
        summary: this.rules.superOverOnTie ? "Match tied — Super Over" : "Match tied",
      });
    }
  }

  _advanceTest(enforceFollowOn) {
    const n = this.inningsList.length;
    const first = this.side(this.inningsList[0].battingTeamId);
    const second = this.other(first);

    if (n === 1) {
      this._startInnings(second, first, null);
      return;
    }

    if (n === 2) {
      this.followOnEnforced = enforceFollowOn && this.canEnforceFollowOn();
      const next = this.followOnEnforced ? second : first;
      this._startInnings(next, this.other(next), null);
      return;
    }

    if (n === 3) {
      const thirdBatting = this.side(this.inningsList[2].battingTeamId);
      const fourthBatting = this.other(thirdBatting);
      const deficit = this.totalRuns(thirdBatting.teamId) - this.totalRuns(fourthBatting.teamId);
      if (deficit < 0) {
        // Side batting twice in a row is still behind: innings defeat.
        this._winByRuns(fourthBatting, -deficit, true);
        return;
      }
      this._startInnings(fourthBatting, thirdBatting, deficit + 1);
      return;
    }

    const last = this.inningsList[3];
    const lastBatting = this.side(last.battingTeamId);
    const other = this.other(lastBatting);
    const lastTotal = this.totalRuns(lastBatting.teamId);
    const otherTotal = this.totalRuns(other.teamId);

    if (lastTotal > otherTotal) this._winByWickets(last);
    else if (last.endReason === InningsEndReason.AllOut && lastTotal < otherTotal) {
      this._winByRuns(other, otherTotal - lastTotal, false);
    } else if (last.endReason === InningsEndReason.AllOut && lastTotal === otherTotal) {
      this.result = new MatchResult({ type: ResultType.Tie, summary: "Match tied" });
    } else {
      this.result = new MatchResult({ type: ResultType.Draw, summary: "Match drawn" });
    }
  }

  _startInnings(batting, bowling, target) {
    this.inningsList.push(new Innings(batting.teamId, bowling.teamId, batting.battingOrder, this.rules, target));
  }

  _winByWickets(chasingInnings) {
    const wicketsLeft = chasingInnings.maxWickets - chasingInnings.wickets;
    const winner = this.side(chasingInnings.battingTeamId);
    this.result = new MatchResult({
      type: ResultType.Win,
      winnerTeamId: winner.teamId,
      byWickets: wicketsLeft,
      summary: `${winner.name} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? "" : "s"}`,
    });
  }

  _winByRuns(winner, runs, innings) {
    this.result = new MatchResult({
      type: ResultType.Win,
      winnerTeamId: winner.teamId,
      byRuns: runs,
      byInnings: innings,
      summary: innings
        ? `${winner.name} won by an innings and ${runs} run${runs === 1 ? "" : "s"}`
        : `${winner.name} won by ${runs} run${runs === 1 ? "" : "s"}`,
    });
  }
}
