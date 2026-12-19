import { test } from "node:test";
import assert from "node:assert/strict";

import { DefaultContent, Roster } from "../site/cricket/sim/data/DefaultContent.js";
import { FieldPresets, FieldSetting } from "../site/cricket/sim/fielding/FieldSetting.js";
import { PitchType } from "../site/cricket/sim/model/Enums.js";
import { MatchSquad, Player } from "../site/cricket/sim/model/Roster.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { MatchSession, MatchSetup, SessionState } from "../site/cricket/sim/play/MatchSession.js";
import { ResultType } from "../site/cricket/sim/rules/Match.js";
import { Fixture, Tournament, TournamentKind } from "../site/cricket/sim/tournaments/Tournament.js";

const World = DefaultContent.build();

// Mirrors GameApp.SimulateFixture.
function simulateFixture(roster, f, t, seed) {
  const home = roster.team(f.homeId);
  const away = roster.team(f.awayId);
  const rules = t.rules;
  const stadium = roster.stadium(f.stadiumId);
  const session = new MatchSession(new MatchSetup({
    rules,
    home,
    away,
    homeSquad: DefaultContent.pickXI(home, roster.players, rules.maxOverseasInXI),
    awaySquad: DefaultContent.pickXI(away, roster.players, rules.maxOverseasInXI),
    players: roster.players,
    pitch: new PitchConditions({ type: stadium?.defaultPitch ?? PitchType.Balanced }),
    boundaryRadius: Math.min(80, Math.max(55, stadium?.averageBoundary ?? 68)),
    seed,
  }));
  session.autoToss();
  let guard = 0;
  while (session.state !== SessionState.Finished && guard++ < 8000) session.simulateBall();
  t.record(f, session.match);
  return session;
}

test("smoke: a full T20 and a full Test match finish with a result", (t) => {
  const t20Final = new Tournament({
    name: "Smoke T20",
    kind: TournamentKind.T20WorldCup,
    teamIds: ["eng", "ind"],
    fixtures: [new Fixture({ id: "f1", stage: "Final", homeId: "eng", awayId: "ind", stadiumId: "stjohns" })],
  });
  for (const [tour, seed] of [
    [t20Final, 42],
    [Tournament.testSeries("Smoke Test", World.team("aus"), World.team("rsa"), 1), 17],
  ]) {
    const f = tour.next;
    const s = simulateFixture(World, f, tour, seed);
    assert.equal(s.state, SessionState.Finished);
    assert.notEqual(s.match.result.type, ResultType.InProgress);
    assert.ok(s.match.result.summary.length > 0);
    assert.ok(f.played);
    assert.ok(f.homeRuns + f.awayRuns > 0);
    assert.ok(s.events.history.length > 100);
    assert.ok(tour.isComplete);
    t.diagnostic(`${tour.name}: ${s.match.inningsList.map((i) => `${i.battingTeamId} ${i.runs}/${i.wickets} (${i.oversText})`).join(" | ")} — ${s.match.result.summary}`);
  }
});

test("json: the default roster round-trips", () => {
  const text = JSON.stringify(World);
  const back = Roster.fromJSON(JSON.parse(text));
  assert.equal(JSON.stringify(back), text);
  assert.ok(back.players instanceof Map);
  assert.equal(back.players.size, World.players.size);
  const p = back.players.get(World.teams[0].squadPlayerIds[0]);
  assert.ok(p instanceof Player);
  assert.equal(typeof p.canBowl, "boolean");
  assert.equal(back.team("ind").kits.limited.primary, World.team("ind").kits.limited.primary);
  assert.equal(back.stadium("yarra").averageBoundary, 80);

  const squad = DefaultContent.pickXI(back.team("mum"), back.players, 4);
  const squadBack = MatchSquad.fromJSON(JSON.parse(JSON.stringify(squad)));
  assert.deepEqual(squadBack, squad);

  const field = FieldPresets.deathOvers();
  field.spots[0].playerId = "x";
  const fieldBack = FieldSetting.fromJSON(JSON.parse(JSON.stringify(field)));
  assert.ok(fieldBack instanceof FieldSetting);
  assert.deepEqual(fieldBack, field);
  assert.ok(fieldBack.spots[0].world(0).z < 20);
});

test("json: a tournament round-trips mid-way and carries on", () => {
  const t = Tournament.franchiseLeague("League", World.franchises);
  // Record half the league with made-up scores, then one real simulated fixture.
  for (let i = 0; i < 35; i++) {
    const f = t.next;
    t.record(f, i % 3 === 0 ? f.awayId : f.homeId, false, 150 + i, 120, 140, 120, "");
  }
  simulateFixture(World, t.next, t, 7);

  const text = JSON.stringify(t);
  const back = Tournament.fromJSON(JSON.parse(text));
  assert.equal(JSON.stringify(back), text);
  assert.ok(back.homeGrounds instanceof Map);
  assert.equal(back.homeGrounds.get("mum"), "harbour");
  assert.equal(back.fixtures.filter((f) => f.played).length, 36);
  assert.deepEqual(back.table().map((s) => [s.teamId, s.points]), t.table().map((s) => [s.teamId, s.points]));
  assert.equal(back.next.id, t.next.id);
  assert.equal(back.rules.maxOverseasInXI, 4);

  while (back.next) {
    const f = back.next;
    back.record(f, f.homeId, false, 160, 120, 150, 120, "");
  }
  assert.ok(back.isComplete);
  assert.equal(back.fixtures.length, 74);
});
