import { assignInit } from "../core/MathUtil.js";
import { MatchFormat } from "../model/Enums.js";

export class PowerplayPhase {
  constructor(fromOver = 0, toOver = 0, maxOutside = 0) {
    this.fromOver = fromOver;
    this.toOver = toOver;
    this.maxFieldersOutsideCircle = maxOutside;
  }

  static fromJSON(o) { return new PowerplayPhase(o.fromOver, o.toOver, o.maxFieldersOutsideCircle); }
}

/** Data-driven rules for a format. Overs are 0-based in code. */
export class FormatRules {
  constructor(init = {}) {
    this.format = MatchFormat.T20;
    this.inningsPerSide = 1;
    this.oversPerInnings = 0;
    this.maxOversPerBowler = 0;
    this.ballsPerOver = 6;
    this.freeHitOnNoBall = false;
    this.superOverOnTie = false;
    this.noBallPenalty = 1;
    this.widePenalty = 1;
    this.reviewsPerInnings = 1;
    this.newBallAfterOvers = 0;
    this.followOnLead = 0;
    this.oversPerDay = 0;
    this.days = 0;
    this.impactPlayer = false;
    this.maxOverseasInXI = 0;
    /** @type {PowerplayPhase[]} */
    this.powerplays = [];
    assignInit(this, init);
    this.powerplays = this.powerplays.map((p) => (p instanceof PowerplayPhase ? p : PowerplayPhase.fromJSON(p)));
  }

  get isLimitedOvers() { return this.oversPerInnings > 0; }

  maxFieldersOutsideCircle(over) {
    for (const p of this.powerplays) {
      if (over >= p.fromOver && over <= p.toOver) return p.maxFieldersOutsideCircle;
    }
    return 9;
  }

  // Keeps the C# names (T20/ODI/Test/For); lowercase aliases follow.
  static T20(ipl = false) {
    return new FormatRules({
      format: MatchFormat.T20,
      oversPerInnings: 20,
      maxOversPerBowler: 4,
      freeHitOnNoBall: true,
      superOverOnTie: true,
      reviewsPerInnings: ipl ? 2 : 1,
      impactPlayer: ipl,
      maxOverseasInXI: ipl ? 4 : 0,
      powerplays: [new PowerplayPhase(0, 5, 2), new PowerplayPhase(6, 19, 5)],
    });
  }

  static ODI() {
    return new FormatRules({
      format: MatchFormat.ODI,
      oversPerInnings: 50,
      maxOversPerBowler: 10,
      freeHitOnNoBall: true,
      superOverOnTie: true,
      reviewsPerInnings: 1,
      powerplays: [new PowerplayPhase(0, 9, 2), new PowerplayPhase(10, 39, 4), new PowerplayPhase(40, 49, 5)],
    });
  }

  static Test() {
    return new FormatRules({
      format: MatchFormat.Test,
      inningsPerSide: 2,
      oversPerInnings: 0,
      maxOversPerBowler: 0,
      freeHitOnNoBall: false,
      reviewsPerInnings: 3,
      newBallAfterOvers: 80,
      followOnLead: 200,
      oversPerDay: 90,
      days: 5,
    });
  }

  static for(format) {
    switch (format) {
      case MatchFormat.T20: return FormatRules.T20();
      case MatchFormat.ODI: return FormatRules.ODI();
      default: return FormatRules.Test();
    }
  }

  static t20(ipl = false) { return FormatRules.T20(ipl); }
  static odi() { return FormatRules.ODI(); }
  static test() { return FormatRules.Test(); }
  static For(format) { return FormatRules.for(format); }

  static fromJSON(o) { return new FormatRules(o); }
}
