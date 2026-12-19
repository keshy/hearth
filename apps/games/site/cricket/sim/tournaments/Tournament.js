import { makeEnum } from "../core/Enum.js";
import { assignInit, sum } from "../core/MathUtil.js";
import { MatchFormat } from "../model/Enums.js";
import { FormatRules } from "../rules/FormatRules.js";
import { InningsEndReason } from "../rules/Innings.js";
import { ResultType } from "../rules/Match.js";

export const TournamentKind = makeEnum("FranchiseLeague", "OdiWorldCup", "T20WorldCup", "TestSeries");

export class Fixture {
  constructor(init = {}) {
    this.id = "";
    this.stage = "League";
    this.group = "";
    this.homeId = "";
    this.awayId = "";
    this.stadiumId = "";
    this.played = false;
    this.winnerId = null;
    this.tied = false;
    this.homeRuns = 0;
    this.homeBalls = 0;
    this.awayRuns = 0;
    this.awayBalls = 0;
    this.summary = "";
    assignInit(this, init);
  }

  static fromJSON(o) { return new Fixture(o); }
}

export class Standing {
  constructor(init = {}) {
    this.teamId = "";
    this.group = "";
    this.played = 0;
    this.won = 0;
    this.lost = 0;
    this.tied = 0;
    this.points = 0;
    this.runsFor = 0;
    this.ballsFaced = 0;
    this.runsAgainst = 0;
    this.ballsBowled = 0;
    assignInit(this, init);
  }

  get netRunRate() {
    return (this.ballsFaced === 0 ? 0 : (this.runsFor * 6) / this.ballsFaced) -
      (this.ballsBowled === 0 ? 0 : (this.runsAgainst * 6) / this.ballsBowled);
  }
}

export class Tournament {
  constructor(init = {}) {
    this.name = "";
    this.kind = TournamentKind.FranchiseLeague;
    this.format = MatchFormat.T20;
    /** @type {string[]} */
    this.teamIds = [];
    /** @type {Fixture[]} */
    this.fixtures = [];
    /** Team id, "drawn" for a level Test series, or null while in progress. */
    this.championId = null;
    this.seriesLength = 0;
    /** @type {Map<string, string>} team id → stadium id */
    this.homeGrounds = new Map();
    /** @type {string[]} */
    this.neutralVenues = [];
    assignInit(this, init);
    if (!(this.homeGrounds instanceof Map)) this.homeGrounds = new Map(Object.entries(this.homeGrounds || {}));
  }

  get rules() {
    switch (this.kind) {
      case TournamentKind.FranchiseLeague: return FormatRules.T20(true);
      case TournamentKind.OdiWorldCup: return FormatRules.ODI();
      case TournamentKind.T20WorldCup: return FormatRules.T20();
      default: return FormatRules.Test();
    }
  }

  get isComplete() { return this.championId != null; }
  /** The next unplayed fixture, or null. */
  get next() { return this.fixtures.find((f) => !f.played) ?? null; }

  /** @param {import("../model/Roster.js").Team[]} teams exactly 10 */
  static franchiseLeague(name, teams) {
    if (teams.length !== 10) throw new Error("The franchise league format needs 10 teams.");
    const t = new Tournament({ name, kind: TournamentKind.FranchiseLeague, format: MatchFormat.T20 });
    for (const team of teams) {
      t.teamIds.push(team.id);
      t.homeGrounds.set(team.id, team.homeStadiumId);
    }

    // Two groups of five: twice vs own group, twice vs the paired team, once vs the rest = 14 games each.
    const ids = t.teamIds;
    const pairs = [];
    for (let g = 0; g < 2; g++) {
      for (let i = 0; i < 5; i++) {
        for (let j = i + 1; j < 5; j++) {
          pairs.push([ids[g * 5 + i], ids[g * 5 + j]]);
          pairs.push([ids[g * 5 + j], ids[g * 5 + i]]);
        }
      }
    }
    for (let i = 0; i < 5; i++) {
      for (let j = 0; j < 5; j++) {
        if (i === j) {
          pairs.push([ids[i], ids[5 + j]]);
          pairs.push([ids[5 + j], ids[i]]);
        } else if (j > i) pairs.push([ids[i], ids[5 + j]]);
        else pairs.push([ids[5 + j], ids[i]]);
      }
    }

    t._addRoundRobin(interleave(pairs), "League", "");
    return t;
  }

  /** @param {Iterable<string>} venues stadium ids */
  static odiWorldCup(name, teams, venues) {
    const t = new Tournament({ name, kind: TournamentKind.OdiWorldCup, format: MatchFormat.ODI, neutralVenues: [...venues] });
    t.teamIds.push(...teams.map((x) => x.id));
    const pairs = [];
    for (let i = 0; i < t.teamIds.length; i++) {
      for (let j = i + 1; j < t.teamIds.length; j++) pairs.push([t.teamIds[i], t.teamIds[j]]);
    }
    t._addRoundRobin(interleave(pairs), "League", "");
    return t;
  }

  /** @param {Iterable<string>} venues stadium ids; teams must be exactly 20 */
  static t20WorldCup(name, teams, venues) {
    if (teams.length !== 20) throw new Error("The T20 World Cup format needs 20 teams.");
    const t = new Tournament({ name, kind: TournamentKind.T20WorldCup, format: MatchFormat.T20, neutralVenues: [...venues] });
    t.teamIds.push(...teams.map((x) => x.id));

    // Seeded snake into four groups of five.
    const groups = [[], [], [], []];
    for (let i = 0; i < 20; i++) {
      const row = Math.trunc(i / 4);
      const col = row % 2 === 0 ? i % 4 : 3 - (i % 4);
      groups[col].push(t.teamIds[i]);
    }
    for (let g = 0; g < 4; g++) {
      const pairs = [];
      for (let i = 0; i < 5; i++) {
        for (let j = i + 1; j < 5; j++) pairs.push([groups[g][i], groups[g][j]]);
      }
      t._addRoundRobin(pairs, "Group", String.fromCharCode(65 + g));
    }
    return t;
  }

  static testSeries(name, home, away, matches) {
    const t = new Tournament({ name, kind: TournamentKind.TestSeries, format: MatchFormat.Test, seriesLength: matches });
    t.teamIds.push(home.id);
    t.teamIds.push(away.id);
    for (let i = 0; i < matches; i++) {
      t.fixtures.push(new Fixture({ id: `test${i + 1}`, stage: `Test ${i + 1}`, homeId: home.id, awayId: away.id, stadiumId: home.homeStadiumId }));
    }
    return t;
  }

  // PascalCase aliases of the factories.
  static FranchiseLeague(name, teams) { return Tournament.franchiseLeague(name, teams); }
  static OdiWorldCup(name, teams, venues) { return Tournament.odiWorldCup(name, teams, venues); }
  static T20WorldCup(name, teams, venues) { return Tournament.t20WorldCup(name, teams, venues); }
  static TestSeries(name, home, away, matches) { return Tournament.testSeries(name, home, away, matches); }

  /**
   * Records a played fixture. Two C# overloads in one:
   *   record(fixture, match)                       — from a finished rules Match
   *   record(fixture, winnerId, tied, homeRuns, homeBalls, awayRuns, awayBalls, summary)
   */
  record(f, matchOrWinnerId, tied, homeRuns, homeBalls, awayRuns, awayBalls, summary) {
    if (matchOrWinnerId != null && typeof matchOrWinnerId === "object") {
      this.recordMatch(f, matchOrWinnerId);
      return;
    }
    this.recordScore(f, matchOrWinnerId ?? null, tied, homeRuns, homeBalls, awayRuns, awayBalls, summary);
  }

  /** @param {import("../rules/Match.js").Match} match */
  recordMatch(f, match) {
    const home = match.inningsList.filter((i) => i.battingTeamId === f.homeId);
    const away = match.inningsList.filter((i) => i.battingTeamId === f.awayId);
    const ballsFor = (list) => sum(list, (i) =>
      i.endReason === InningsEndReason.AllOut && i.rules.isLimitedOvers ? i.rules.oversPerInnings * i.rules.ballsPerOver : i.legalBalls);

    this.recordScore(f, match.result.type === ResultType.Win ? match.result.winnerTeamId : null, match.result.type === ResultType.Tie,
      sum(home, (i) => i.runs), ballsFor(home), sum(away, (i) => i.runs), ballsFor(away), match.result.summary);
  }

  recordScore(f, winnerId, tied, homeRuns, homeBalls, awayRuns, awayBalls, summary) {
    f.played = true;
    f.winnerId = winnerId;
    f.tied = tied;
    f.homeRuns = homeRuns;
    f.homeBalls = homeBalls;
    f.awayRuns = awayRuns;
    f.awayBalls = awayBalls;
    f.summary = summary;
    this._advanceStages();
  }

  /** Points table, sorted by points then net run rate. group null = all groups. */
  table(stage = "League", group = null) {
    const map = new Map();
    for (const f of this.fixtures.filter((x) => x.played && x.stage === stage && (group == null || x.group === group))) {
      const h = getStanding(map, f.homeId, f.group);
      const a = getStanding(map, f.awayId, f.group);
      h.played++; a.played++;
      h.runsFor += f.homeRuns; h.ballsFaced += f.homeBalls; h.runsAgainst += f.awayRuns; h.ballsBowled += f.awayBalls;
      a.runsFor += f.awayRuns; a.ballsFaced += f.awayBalls; a.runsAgainst += f.homeRuns; a.ballsBowled += f.homeBalls;
      if (f.winnerId === f.homeId) { h.won++; a.lost++; h.points += 2; }
      else if (f.winnerId === f.awayId) { a.won++; h.lost++; a.points += 2; }
      else { h.tied++; a.tied++; h.points++; a.points++; }
    }
    for (const f of this.fixtures.filter((x) => x.stage === stage && (group == null || x.group === group))) {
      getStanding(map, f.homeId, f.group);
      getStanding(map, f.awayId, f.group);
    }
    return [...map.values()].sort((x, y) => y.points - x.points || y.netRunRate - x.netRunRate);
  }

  /** Returns { home, away, drawn } (C# tuple). */
  seriesScore() {
    const played = this.fixtures.filter((f) => f.played);
    return {
      home: played.filter((f) => f.winnerId === this.teamIds[0]).length,
      away: played.filter((f) => f.winnerId === this.teamIds[1]).length,
      drawn: played.filter((f) => f.winnerId == null).length,
    };
  }

  /** Plain data for localStorage (homeGrounds becomes an object). */
  toJSON() {
    return {
      name: this.name,
      kind: this.kind,
      format: this.format,
      teamIds: this.teamIds,
      fixtures: this.fixtures,
      championId: this.championId,
      seriesLength: this.seriesLength,
      homeGrounds: Object.fromEntries(this.homeGrounds),
      neutralVenues: this.neutralVenues,
    };
  }

  static fromJSON(o) {
    return new Tournament({
      ...o,
      teamIds: [...(o.teamIds || [])],
      fixtures: (o.fixtures || []).map(Fixture.fromJSON),
      championId: o.championId ?? null,
      homeGrounds: new Map(Object.entries(o.homeGrounds || {})),
      neutralVenues: [...(o.neutralVenues || [])],
    });
  }

  _advanceStages() {
    if (this.fixtures.some((f) => !f.played)) return;

    switch (this.kind) {
      case TournamentKind.FranchiseLeague: this._advanceFranchise(); break;
      case TournamentKind.OdiWorldCup: this._advanceKnockout("League", null); break;
      case TournamentKind.T20WorldCup: this._advanceT20WorldCup(); break;
      case TournamentKind.TestSeries: {
        const { home: h, away: a } = this.seriesScore();
        this.championId = h > a ? this.teamIds[0] : a > h ? this.teamIds[1] : "drawn";
        break;
      }
    }
  }

  _stageFixture(stage) { return this.fixtures.find((f) => f.stage === stage); }
  _lastFixture() { return this.fixtures[this.fixtures.length - 1]; }

  _advanceFranchise() {
    const stage = this._lastFixture().stage;
    if (stage === "League") {
      const top = this.table().slice(0, 4).map((s) => s.teamId);
      this._addKnockout("Qualifier 1", top[0], top[1]);
      this._addKnockout("Eliminator", top[2], top[3]);
    } else if (stage === "Eliminator") {
      const q1 = this._stageFixture("Qualifier 1");
      const el = this._stageFixture("Eliminator");
      const q1Loser = q1.winnerId === q1.homeId ? q1.awayId : q1.homeId;
      this._addKnockout("Qualifier 2", q1Loser, knockoutWinner(el));
    } else if (stage === "Qualifier 2") {
      const q1 = this._stageFixture("Qualifier 1");
      this._addKnockout("Final", knockoutWinner(q1), knockoutWinner(this._stageFixture("Qualifier 2")));
    } else if (stage === "Final") {
      this.championId = knockoutWinner(this._lastFixture());
    }
  }

  _advanceKnockout(groupStage, group) {
    const stage = this._lastFixture().stage;
    if (stage === groupStage) {
      const top = this.table(groupStage, group).slice(0, 4).map((s) => s.teamId);
      this._addKnockout("Semi-final 1", top[0], top[3]);
      this._addKnockout("Semi-final 2", top[1], top[2]);
    } else if (stage === "Semi-final 2") {
      this._addKnockout("Final", knockoutWinner(this._stageFixture("Semi-final 1")),
        knockoutWinner(this._stageFixture("Semi-final 2")));
    } else if (stage === "Final") {
      this.championId = knockoutWinner(this._lastFixture());
    }
  }

  _advanceT20WorldCup() {
    const stage = this._lastFixture().stage;
    if (stage === "Group") {
      const q = {};
      for (const g of ["A", "B", "C", "D"]) q[g] = this.table("Group", g).slice(0, 2).map((s) => s.teamId);
      const s1 = [q.A[0], q.B[1], q.C[0], q.D[1]];
      const s2 = [q.B[0], q.A[1], q.D[0], q.C[1]];
      this._addGroup(s1, "Super 8", "1");
      this._addGroup(s2, "Super 8", "2");
    } else if (stage === "Super 8") {
      const g1 = this.table("Super 8", "1").slice(0, 2).map((s) => s.teamId);
      const g2 = this.table("Super 8", "2").slice(0, 2).map((s) => s.teamId);
      this._addKnockout("Semi-final 1", g1[0], g2[1]);
      this._addKnockout("Semi-final 2", g2[0], g1[1]);
    } else this._advanceKnockout("Group", null);
  }

  _addGroup(teams, stage, group) {
    const pairs = [];
    for (let i = 0; i < teams.length; i++) {
      for (let j = i + 1; j < teams.length; j++) pairs.push([teams[i], teams[j]]);
    }
    this._addRoundRobin(pairs, stage, group);
  }

  _addKnockout(stage, home, away) {
    this.fixtures.push(new Fixture({
      id: `f${this.fixtures.length + 1}`,
      stage,
      homeId: home,
      awayId: away,
      stadiumId: this._venue(home, this.fixtures.length),
    }));
  }

  _addRoundRobin(pairs, stage, group) {
    for (const [home, away] of pairs) {
      this.fixtures.push(new Fixture({
        id: `f${this.fixtures.length + 1}`,
        stage,
        group,
        homeId: home,
        awayId: away,
        stadiumId: this._venue(home, this.fixtures.length),
      }));
    }
  }

  _venue(homeId, index) {
    const ground = this.homeGrounds.get(homeId);
    if (ground) return ground;
    return this.neutralVenues.length > 0 ? this.neutralVenues[index % this.neutralVenues.length] : "";
  }
}

/** Ties in knockouts are decided by the Super Over, recorded as the winner; fall back to the higher seed. */
function knockoutWinner(f) { return f.winnerId ?? f.homeId; }

function getStanding(map, id, group) {
  let s = map.get(id);
  if (!s) {
    s = new Standing({ teamId: id, group });
    map.set(id, s);
  }
  return s;
}

/** Spreads fixtures so teams don't play back-to-back too often. */
function interleave(pairs) {
  const result = [];
  const remaining = [...pairs];
  const lastPlayed = new Map();
  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestRest = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const [a, b] = remaining[i];
      const rest = Math.min(result.length - (lastPlayed.get(a) ?? -100), result.length - (lastPlayed.get(b) ?? -100));
      if (rest > bestRest) {
        bestRest = rest;
        bestIndex = i;
      }
    }
    const pick = remaining.splice(bestIndex, 1)[0];
    lastPlayed.set(pick[0], result.length);
    lastPlayed.set(pick[1], result.length);
    result.push(pick);
  }
  return result;
}
