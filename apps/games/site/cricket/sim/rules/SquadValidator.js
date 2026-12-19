import { toMap } from "../core/MathUtil.js";
import { PlayerRole } from "../model/Enums.js";

export class SquadIssue {
  constructor(isError, message) {
    this.isError = isError;
    this.message = message;
  }

  toString() { return (this.isError ? "Error: " : "Warning: ") + this.message; }
}

/** Validates a playing XI before a match (used by the management portal). */
export class SquadValidator {
  /**
   * @param {import("../model/Roster.js").MatchSquad} squad
   * @param {import("../model/Roster.js").Team} team
   * @param {Map<string, import("../model/Roster.js").Player>} players
   * @param {import("./FormatRules.js").FormatRules} rules
   * @returns {SquadIssue[]}
   */
  static validate(squad, team, players, rules) {
    players = toMap(players);
    const issues = [];
    const xi = squad.playingXI;

    if (xi.length !== 11) issues.push(new SquadIssue(true, `Playing XI has ${xi.length} players; it needs 11.`));
    if (new Set(xi).size !== xi.length) issues.push(new SquadIssue(true, "A player is selected more than once."));

    for (const id of [...xi, ...squad.bench]) {
      if (!players.has(id)) issues.push(new SquadIssue(true, `Unknown player '${id}'.`));
      else if (!team.squadPlayerIds.includes(id)) {
        issues.push(new SquadIssue(true, `${players.get(id).shortName} is not in the ${team.name} squad.`));
      }
    }

    if (xi.some((id) => squad.bench.includes(id))) issues.push(new SquadIssue(true, "A player is in both the XI and the bench."));

    if (!squad.wicketKeeperId || !xi.includes(squad.wicketKeeperId)) {
      issues.push(new SquadIssue(true, "Pick a wicketkeeper from the playing XI."));
    }
    if (!squad.captainId || !xi.includes(squad.captainId)) {
      issues.push(new SquadIssue(true, "Pick a captain from the playing XI."));
    }

    const selected = xi.filter((id) => players.has(id)).map((id) => players.get(id));

    if (rules.maxOverseasInXI > 0 && team.country) {
      const overseas = selected.filter((p) => p.nationality !== team.country).length;
      if (overseas > rules.maxOverseasInXI) {
        issues.push(new SquadIssue(true, `${overseas} overseas players selected; the limit is ${rules.maxOverseasInXI}.`));
      }
    }

    const bowlers = selected.filter((p) => p.canBowl && p.role !== PlayerRole.Batter).length;
    if (bowlers < 5) issues.push(new SquadIssue(false, `Only ${bowlers} frontline bowling options; 5 or more is recommended.`));

    if (rules.impactPlayer && squad.impactSubstituteId && !squad.bench.includes(squad.impactSubstituteId)) {
      issues.push(new SquadIssue(true, "The Impact Player substitute must come from the bench."));
    }

    return issues;
  }
}
