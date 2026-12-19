import { makeEnum } from "../core/Enum.js";
import { assignInit } from "../core/MathUtil.js";
import { BowlerType, Handedness, PlayerRole } from "./Enums.js";

/** Skill ratings, 0–100. */
export class BattingSkills {
  constructor(init = {}) {
    this.technique = 50;
    this.power = 50;
    this.timing = 50;
    this.footwork = 50;
    this.vsPace = 50;
    this.vsSpin = 50;
    this.temperament = 50;
    this.aggression = 50;
    assignInit(this, init);
  }

  static fromJSON(o) { return new BattingSkills(o); }
}

export class BowlingSkills {
  constructor(init = {}) {
    this.type = BowlerType.None;
    this.paceKph = 0;
    this.accuracy = 50;
    this.swing = 50;
    this.seam = 50;
    this.turn = 50;
    this.drift = 50;
    this.variation = 50;
    this.stamina = 50;
    /** @type {number[]} DeliveryType values */
    this.repertoire = [];
    assignInit(this, init);
    this.repertoire = [...this.repertoire];
  }

  static fromJSON(o) { return new BowlingSkills(o); }
}

export class FieldingSkills {
  constructor(init = {}) {
    this.catching = 50;
    this.groundFielding = 50;
    this.throwing = 50;
    this.speed = 50;
    this.keeping = 0;
    assignInit(this, init);
  }

  static fromJSON(o) { return new FieldingSkills(o); }
}

export class Appearance {
  constructor(init = {}) {
    this.bodyType = 0;
    this.head = 0;
    this.skinTone = 0.5;
    this.hair = 0;
    this.facialHair = 0;
    this.helmet = true;
    assignInit(this, init);
  }

  static fromJSON(o) { return new Appearance(o); }
}

export class Player {
  constructor(init = {}) {
    this.id = "";
    this.firstName = "";
    this.lastName = "";
    this.displayName = "";
    this.nationality = "";
    this.role = PlayerRole.Batter;
    this.battingHand = Handedness.Right;
    this.bowlingArm = Handedness.Right;
    this.shirtNumber = 0;
    this.batting = new BattingSkills();
    this.bowling = new BowlingSkills();
    this.fielding = new FieldingSkills();
    this.appearance = new Appearance();
    assignInit(this, init);
    // Nested plain objects (e.g. from JSON or a literal) become skill instances.
    if (!(this.batting instanceof BattingSkills)) this.batting = new BattingSkills(this.batting);
    if (!(this.bowling instanceof BowlingSkills)) this.bowling = new BowlingSkills(this.bowling);
    if (!(this.fielding instanceof FieldingSkills)) this.fielding = new FieldingSkills(this.fielding);
    if (!(this.appearance instanceof Appearance)) this.appearance = new Appearance(this.appearance);
  }

  get canBowl() { return this.bowling.type !== BowlerType.None; }
  get isSpinner() { return this.bowling.type >= BowlerType.OffSpin; }
  get shortName() { return this.displayName ? this.displayName : this.lastName; }

  static fromJSON(o) { return new Player(o); }
}

export class KitColors {
  constructor(init = {}) {
    this.primary = "#FFFFFF";
    this.secondary = "#FFFFFF";
    this.trim = "#000000";
    this.helmet = "#1A237E";
    this.pads = "#FFFFFF";
    assignInit(this, init);
  }

  static fromJSON(o) { return new KitColors(o); }
}

export class KitSet {
  constructor(init = {}) {
    this.test = new KitColors();
    this.limited = new KitColors();
    /** @type {KitColors|null} */
    this.away = null;
    this.logoPath = "";
    this.sponsorPath = "";
    assignInit(this, init);
    if (!(this.test instanceof KitColors)) this.test = new KitColors(this.test);
    if (!(this.limited instanceof KitColors)) this.limited = new KitColors(this.limited);
    if (this.away && !(this.away instanceof KitColors)) this.away = new KitColors(this.away);
  }

  static fromJSON(o) { return new KitSet(o); }
}

export const TeamKind = makeEnum("International", "Franchise", "Custom");

export class Team {
  constructor(init = {}) {
    this.id = "";
    this.name = "";
    this.shortName = "";
    this.kind = TeamKind.International;
    this.country = "";
    this.homeStadiumId = "";
    this.kits = new KitSet();
    /** @type {string[]} */
    this.squadPlayerIds = [];
    assignInit(this, init);
    if (!(this.kits instanceof KitSet)) this.kits = new KitSet(this.kits);
    this.squadPlayerIds = [...this.squadPlayerIds];
  }

  static fromJSON(o) { return new Team(o); }
}

/** The selection for a single match: playing XI (in batting order) plus bench. */
export class MatchSquad {
  constructor(init = {}) {
    this.teamId = "";
    /** @type {string[]} */
    this.playingXI = [];
    /** @type {string[]} */
    this.bench = [];
    this.captainId = "";
    this.wicketKeeperId = "";
    this.impactSubstituteId = "";
    assignInit(this, init);
  }

  clone() {
    return new MatchSquad({ ...this, playingXI: [...this.playingXI], bench: [...this.bench] });
  }

  static fromJSON(o) {
    return new MatchSquad({ ...o, playingXI: [...(o.playingXI || [])], bench: [...(o.bench || [])] });
  }
}
