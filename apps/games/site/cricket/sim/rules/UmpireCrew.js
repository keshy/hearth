import { makeEnum } from "../core/Enum.js";
import { assignInit } from "../core/MathUtil.js";

export const UmpireRole = makeEnum("BowlersEnd", "SquareLeg");

export const PitchEnd = makeEnum("Pavilion", "Far");

export class Umpire {
  constructor(init = {}) {
    this.id = "";
    this.name = "";
    this.nationality = "";
    /** The end this umpire stands at for the whole innings. */
    this.homeEnd = PitchEnd.Pavilion;
    assignInit(this, init);
  }
}

/**
 * Two on-field umpires stay at their ends; as the bowling end alternates each over, they swap
 * between standing behind the stumps and standing at square leg.
 */
export class UmpireCrew {
  constructor(init = {}) {
    this.a = new Umpire({ id: "ump_a", name: "Umpire A", homeEnd: PitchEnd.Pavilion });
    this.b = new Umpire({ id: "ump_b", name: "Umpire B", homeEnd: PitchEnd.Far });
    this.third = new Umpire({ id: "ump_tv", name: "TV Umpire" });
    /** The end the first over of the innings is bowled from. */
    this.firstOverFrom = PitchEnd.Pavilion;
    assignInit(this, init);
  }

  bowlingEnd(overIndex) {
    return overIndex % 2 === 0
      ? this.firstOverFrom
      : this.firstOverFrom === PitchEnd.Pavilion ? PitchEnd.Far : PitchEnd.Pavilion;
  }

  bowlersEndUmpire(overIndex) { return this.a.homeEnd === this.bowlingEnd(overIndex) ? this.a : this.b; }

  squareLegUmpire(overIndex) { return this.bowlersEndUmpire(overIndex) === this.a ? this.b : this.a; }

  roleOf(u, overIndex) { return this.bowlersEndUmpire(overIndex) === u ? UmpireRole.BowlersEnd : UmpireRole.SquareLeg; }
}
