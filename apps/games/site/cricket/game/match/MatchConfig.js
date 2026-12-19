import { makeEnum } from "../../sim/core/Enum.js";
import { PitchType } from "../../sim/model/Enums.js";
import { Competition } from "../characters/Kit.js";

export const PracticeMode = makeEnum("None", "Batting", "Bowling");

export class MatchConfig {
  constructor(init = {}) {
    this.home = null;
    this.away = null;
    this.homeSquad = null;
    this.awaySquad = null;
    this.stadium = null;
    this.rules = null;
    this.pitch = PitchType.Balanced;
    this.night = false;
    this.competition = Competition.International;

    /** The user's team, or null to watch the AI play itself. */
    this.userTeamId = null;

    this.tournament = null;
    this.fixture = null;

    this.practice = PracticeMode.None;
    /** For practice: the opposition player who bowls (batting practice) or bats (bowling practice). */
    this.practiceOpponentId = null;

    /** ulong in C#: a Number or a BigInt. */
    this.seed = 1;
    Object.assign(this, init);
  }
}
