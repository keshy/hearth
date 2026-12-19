import { test } from "node:test";
import assert from "node:assert/strict";

import { DismissalType } from "../site/cricket/sim/model/Enums.js";
import { BallOutcome } from "../site/cricket/sim/rules/BallOutcome.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";
import { Innings, InningsEndReason } from "../site/cricket/sim/rules/Innings.js";
import { Match, MatchSide, ResultType } from "../site/cricket/sim/rules/Match.js";
import { UmpireCrew } from "../site/cricket/sim/rules/UmpireCrew.js";

const order = (prefix) => Array.from({ length: 11 }, (_, i) => `${prefix}${i + 1}`);

function newInnings(rules = null, target = null) {
  const inn = new Innings("bat", "bowl", order("b"), rules ?? FormatRules.T20(), target);
  inn.startOver("x1");
  return inn;
}

const side = (id) => new MatchSide({ teamId: id, name: id.toUpperCase(), battingOrder: order(id) });

function playInnings(inn, runs, allOut = false) {
  let bowler = 0;
  while (!inn.isComplete && inn.runs < runs) {
    if (inn.currentBowlerId == null) inn.startOver(`x${bowler++ % 5}`);
    inn.apply(runs - inn.runs >= 4 ? BallOutcome.four() : BallOutcome.runs(1));
  }
  while (!inn.isComplete) {
    if (inn.currentBowlerId == null) inn.startOver(`x${bowler++ % 5}`);
    inn.apply(allOut ? BallOutcome.out(DismissalType.Bowled, inn.striker.playerId) : BallOutcome.dot());
  }
}

test("rules: odd runs rotate the strike, boundaries don't", () => {
  const inn = newInnings();
  inn.apply(BallOutcome.runs(1));
  assert.equal(inn.striker.playerId, "b2");
  inn.apply(BallOutcome.four());
  assert.equal(inn.striker.playerId, "b2");
  inn.apply(BallOutcome.runs(2));
  assert.equal(inn.striker.playerId, "b2");
  assert.equal(inn.runs, 7);
});

test("rules: the over's end swaps strike and blocks the same bowler", () => {
  const inn = newInnings();
  let last = null;
  for (let i = 0; i < 6; i++) last = inn.apply(BallOutcome.dot());
  assert.ok(last.overCompleted);
  assert.ok(last.maiden);
  assert.equal(inn.striker.playerId, "b2");
  assert.notEqual(inn.canBowlNextOver("x1"), null);
  assert.equal(inn.canBowlNextOver("x2"), null);
});

test("rules: wides and no-balls aren't legal and count against the bowler", () => {
  const inn = newInnings();
  inn.apply(BallOutcome.wide());
  inn.apply(BallOutcome.noBall(4));
  assert.equal(inn.legalBalls, 0);
  assert.equal(inn.runs, 6);
  assert.equal(inn.bowlerCard("x1").runs, 6);
  assert.equal(inn.striker.runs, 4);
  assert.equal(inn.striker.balls, 1, "no-balls count as a ball faced; wides don't");
});

test("rules: a free hit protects against bowled but not run out", () => {
  const inn = newInnings();
  inn.apply(BallOutcome.noBall());
  assert.ok(inn.freeHitNext);

  const r = inn.apply(BallOutcome.out(DismissalType.Bowled, "b1"));
  assert.equal(r.wicketFell, false);
  assert.equal(r.disallowedDismissal, DismissalType.Bowled);
  assert.equal(inn.wickets, 0);
  assert.equal(inn.freeHitNext, false);
});

test("rules: the free hit carries over a wide", () => {
  const inn = newInnings();
  inn.apply(BallOutcome.noBall());
  inn.apply(BallOutcome.wide());
  assert.ok(inn.freeHitNext);
});

test("rules: caught brings the new batter on strike", () => {
  const inn = newInnings();
  const o = BallOutcome.out(DismissalType.Caught, "b1", "f1");
  o.runsRun = 1; // batters crossed — irrelevant under the 2022 Laws
  const r = inn.apply(o);
  assert.equal(r.incomingBatterId, "b3");
  assert.equal(inn.striker.playerId, "b3");
  assert.equal(inn.nonStriker.playerId, "b2");
  assert.equal(inn.runs, 0);
});

test("rules: a run out at the striker's end puts the new batter there", () => {
  const inn = newInnings();
  // Striker b1 is run out going for a second run at the keeper's end after one completed.
  const o = BallOutcome.out(DismissalType.RunOut, "b1");
  o.runsRun = 1;
  o.dismissal.atStrikersEnd = true;
  inn.apply(o);
  assert.equal(inn.runs, 1);
  assert.equal(inn.striker.playerId, "b3");
  assert.equal(inn.nonStriker.playerId, "b2");
});

test("rules: the bowler's over limit is enforced", () => {
  const inn = new Innings("bat", "bowl", order("b"), FormatRules.T20());
  for (let over = 0; over < 8; over++) {
    inn.startOver(over % 2 === 0 ? "x1" : "x2");
    for (let b = 0; b < 6; b++) inn.apply(BallOutcome.dot());
  }
  assert.match(inn.canBowlNextOver("x1"), /maximum/);
});

test("rules: the innings ends when the target is reached", () => {
  const inn = newInnings(null, 5);
  inn.apply(BallOutcome.four());
  assert.equal(inn.isComplete, false);
  const r = inn.apply(BallOutcome.runs(1));
  assert.ok(r.inningsEnded);
  assert.equal(inn.endReason, InningsEndReason.TargetReached);
});

test("rules: all out after ten wickets", () => {
  const inn = newInnings(FormatRules.Test());
  for (let i = 0; i < 10; i++) {
    if (!inn.isOverInProgress && inn.currentBowlerId == null) inn.startOver(i % 2 === 0 ? "x2" : "x1");
    inn.apply(BallOutcome.out(DismissalType.Bowled, inn.striker.playerId));
  }
  assert.equal(inn.endReason, InningsEndReason.AllOut);
  assert.equal(inn.wickets, 10);
});

test("rules: limited-overs results by runs and wickets", () => {
  const m = new Match(FormatRules.T20(), side("h"), side("a"));
  m.toss("h", true);
  playInnings(m.current, 150);
  m.advance();
  assert.equal(m.current.target, 151);
  playInnings(m.current, 151);
  m.advance();
  assert.equal(m.result.type, ResultType.Win);
  assert.equal(m.result.winnerTeamId, "a");
  assert.equal(m.result.byWickets, 10);
});

test("rules: Test follow-on and an innings victory", () => {
  const m = new Match(FormatRules.Test(), side("h"), side("a"));
  m.toss("h", true);
  playInnings(m.current, 450, true);
  m.advance();
  playInnings(m.current, 200, true);
  assert.ok(m.canEnforceFollowOn());
  m.advance(true);
  assert.equal(m.current.battingTeamId, "a");
  playInnings(m.current, 180, true);
  m.advance();
  assert.equal(m.result.type, ResultType.Win);
  assert.ok(m.result.byInnings);
  assert.equal(m.result.byRuns, 70);
});

test("rules: umpires swap roles each over", () => {
  const crew = new UmpireCrew();
  assert.equal(crew.bowlersEndUmpire(0), crew.a);
  assert.equal(crew.squareLegUmpire(0), crew.b);
  assert.equal(crew.bowlersEndUmpire(1), crew.b);
  assert.equal(crew.squareLegUmpire(1), crew.a);
});
