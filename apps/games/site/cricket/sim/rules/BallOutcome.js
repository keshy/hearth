import { assignInit } from "../core/MathUtil.js";
import { DismissalType, ExtraType } from "../model/Enums.js";

export class Dismissal {
  constructor(init = {}) {
    this.type = DismissalType.None;
    this.batterOutId = "";
    this.bowlerId = "";
    this.fielderId = "";
    /** For run outs: true if the wicket was broken at the striker's (keeper's) end. */
    this.atStrikersEnd = false;
    assignInit(this, init);
  }

  get creditedToBowler() {
    const t = this.type;
    return t === DismissalType.Bowled || t === DismissalType.Caught || t === DismissalType.Lbw ||
      t === DismissalType.Stumped || t === DismissalType.HitWicket;
  }

  static fromJSON(o) { return o ? new Dismissal(o) : null; }
}

/** What happened on one delivery, as decided by the delivery sim (or the AI/user). */
export class BallOutcome {
  constructor(init = {}) {
    this.extra = ExtraType.None;
    /** Runs physically completed between the wickets. */
    this.runsRun = 0;
    /** 0, 4 or 6. Replaces runsRun when non-zero. */
    this.boundary = 0;
    /** For no-balls: true if runs came off the bat (credited to the batter). */
    this.offBat = true;
    /** @type {Dismissal|null} */
    this.dismissal = null;
    assignInit(this, init);
  }

  get completedRuns() { return this.boundary > 0 ? this.boundary : this.runsRun; }
  get isWicket() { return this.dismissal != null && this.dismissal.type !== DismissalType.None; }
  get isLegal() { return this.extra !== ExtraType.Wide && this.extra !== ExtraType.NoBall; }

  static dot() { return new BallOutcome(); }
  static runs(runs) { return new BallOutcome({ runsRun: runs }); }
  static four() { return new BallOutcome({ boundary: 4 }); }
  static six() { return new BallOutcome({ boundary: 6 }); }
  static wide(extraRuns = 0) { return new BallOutcome({ extra: ExtraType.Wide, runsRun: extraRuns, offBat: false }); }
  static noBall(batRuns = 0) { return new BallOutcome({ extra: ExtraType.NoBall, runsRun: batRuns }); }
  static byes(runs) { return new BallOutcome({ extra: ExtraType.Bye, runsRun: runs, offBat: false }); }
  static legByes(runs) { return new BallOutcome({ extra: ExtraType.LegBye, runsRun: runs, offBat: false }); }

  static out(type, batterOutId, fielderId = "") {
    return new BallOutcome({ dismissal: new Dismissal({ type, batterOutId, fielderId }) });
  }
}

/** Which dismissals are legal for a given delivery (wides, no-balls, free hits). */
export class DismissalLaws {
  static isAllowed(type, extra, freeHit) {
    if (type === DismissalType.None) return true;

    const onlyRunOutFamily = extra === ExtraType.NoBall || freeHit;
    if (onlyRunOutFamily) {
      return type === DismissalType.RunOut || type === DismissalType.ObstructingTheField ||
        type === DismissalType.HitTheBallTwice;
    }

    if (extra === ExtraType.Wide) {
      return type === DismissalType.Stumped || type === DismissalType.RunOut ||
        type === DismissalType.HitWicket || type === DismissalType.ObstructingTheField;
    }

    return true;
  }
}
