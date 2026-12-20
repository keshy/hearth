import { test } from "node:test";
import assert from "node:assert/strict";

import { BatterForm } from "../site/cricket/sim/batting/BatterForm.js";
import { ShotIntent } from "../site/cricket/sim/batting/ShotCatalog.js";
import { BowlingIntent } from "../site/cricket/sim/bowling/DeliveryPlanner.js";
import { SimRandom } from "../site/cricket/sim/core/SimRandom.js";
import { DefaultContent } from "../site/cricket/sim/data/DefaultContent.js";
import { MatchEventKind } from "../site/cricket/sim/events/MatchEvents.js";
import { MatchFormat } from "../site/cricket/sim/model/Enums.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { MatchSession, MatchSetup, SessionState } from "../site/cricket/sim/play/MatchSession.js";
import { SledgeResult, Sledging } from "../site/cricket/sim/play/Sledging.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";

const World = DefaultContent.build();
const players = [...World.players.values()];

function session(seed, aiSledging = false) {
  const h = World.team("eng"), a = World.team("ind");
  const rules = FormatRules.T20();
  const s = new MatchSession(new MatchSetup({
    rules, home: h, away: a,
    homeSquad: DefaultContent.pickXI(h, World.players, rules.maxOverseasInXI),
    awaySquad: DefaultContent.pickXI(a, World.players, rules.maxOverseasInXI),
    players: World.players, pitch: new PitchConditions(), userTeamId: null, seed, aiSledging,
  }));
  s.toss(h.id, false);
  return s;
}

/** Plays a ball, optionally with the bowler or batter sledging. */
function ball(s, { bowler = false, batter = false } = {}) {
  if (s.state === SessionState.AwaitingBowler) s.startOver();
  s.bowl(new BowlingIntent({ sledge: bowler }));
  return s.playShot(batter ? new ShotIntent({ swingTime: s.pending.timeAtCrease, sledge: true }) : null);
}

const kinds = (s, kind) => s.events.history.filter((e) => e.kind === kind);

test("sledge: one word per side per over", () => {
  const s = session(11);
  s.startOver();
  assert.ok(s.canSledge(true) && s.canSledge(false));
  ball(s, { bowler: true });
  assert.equal(s.canSledge(true), false);
  assert.equal(s.canSledge(false), true);
  ball(s, { bowler: true });
  assert.equal(kinds(s, MatchEventKind.Sledge).length, 1, "a second sledge in the over is ignored");
  while (s.state !== SessionState.AwaitingBowler) ball(s);
  s.startOver();
  assert.ok(s.canSledge(true));
});

test("sledge: the umpire warns a chirpy side, then awards five penalty runs", () => {
  const s = session(12);
  let warned = -1;
  for (let over = 0; over < 8 && kinds(s, MatchEventKind.PenaltyRuns).length === 0; over++) {
    ball(s, { bowler: true });
    if (warned < 0 && kinds(s, MatchEventKind.UmpireWarning).length) warned = over;
    while (s.state !== SessionState.AwaitingBowler && s.state !== SessionState.InningsBreak) ball(s);
  }
  assert.ok(warned >= 2, `warned after ${warned + 1} overs of sledging`);
  assert.ok(s.sledgeWarned(true));
  assert.equal(kinds(s, MatchEventKind.PenaltyRuns).length, 1);
  assert.equal(s.innings.extras.penalty, 5);
});

test("sledge: nervous batters get needled more than steady ones", () => {
  const byTemper = [...players].sort((a, b) => a.batting.temperament - b.batting.temperament);
  const rate = (p) => {
    let rattled = 0;
    for (let i = 0; i < 400; i++) {
      const form = new BatterForm(p, i, MatchFormat.T20);
      const res = new Sledging().bowlerSledges("t", 0, byTemper.at(-1), p, form, new SimRandom(i + 1));
      if (res.outcome.result === SledgeResult.Rattled) rattled++;
    }
    return rattled / 400;
  };
  const nervy = rate(byTemper[0]), steady = rate(byTemper.at(-1));
  assert.ok(nervy > steady + 0.15, `nervy ${nervy} vs steady ${steady}`);

  const f = new BatterForm(byTemper[0], 3, MatchFormat.T20);
  const before = f.effectiveFocus, beforeAgg = f.modifiers({ length: 3, line: 1, isSpinner: false, movement: 0.1, plan: null }).aggression;
  f.sledged(1, 1);
  assert.ok(f.effectiveFocus < before - 0.1);
  assert.ok(f.modifiers({ length: 3, line: 1, isSpinner: false, movement: 0.1, plan: null }).aggression > beforeAgg);
  assert.ok(f.describe().includes("Needled"));
});

test("sledge: the same sledges replay to the same match", () => {
  const play = () => {
    const s = session(99, true);
    let n = 0;
    while (s.state !== SessionState.InningsBreak && s.state !== SessionState.Finished) ball(s, { bowler: n % 7 === 0, batter: n++ % 11 === 0 });
    return `${s.innings.runs}/${s.innings.wickets} ${s.events.history.filter((e) => e.kind === MatchEventKind.Sledge).map((e) => e.sledge.result).join("")}`;
  };
  assert.equal(play(), play());
});

test("sledge: computer sides chirp now and then over a match", () => {
  let sledges = 0, matches = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const s = session(seed, true);
    while (s.state !== SessionState.Finished) s.simulateBall() ?? s.continueAfterBreak();
    sledges += kinds(s, MatchEventKind.Sledge).length;
    matches++;
  }
  const perMatch = sledges / matches;
  assert.ok(perMatch >= 2 && perMatch <= 16, `${perMatch} sledges per T20`);
});
