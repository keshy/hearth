// The player calls the runs: what each call does, who is run out, and that an online opponent's
// device settles the same calls the same way.
import { test } from "node:test";
import assert from "node:assert/strict";

import { ShotCatalog, ShotCommand, ShotIntent } from "../site/cricket/sim/batting/ShotCatalog.js";
import { DefaultContent } from "../site/cricket/sim/data/DefaultContent.js";
import { FieldingResult, FieldingSim } from "../site/cricket/sim/fielding/FieldingSim.js";
import { LengthBand, LineBand } from "../site/cricket/sim/core/Geometry.js";
import { DismissalType, ShotType } from "../site/cricket/sim/model/Enums.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { MatchSession, MatchSetup, SessionState } from "../site/cricket/sim/play/MatchSession.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";

const ball = (throwIn, toStriker = true) => new FieldingResult({ throwArrivalTime: throwIn, throwEstimate: throwIn, cleanEstimate: throwIn, collectTime: throwIn - 1, throwToStrikersEnd: toStriker, firstRun: 3, nextRun: 2.5 });
const run = (t) => ({ t, back: false }), back = (t) => ({ t, back: true });
const settle = (f, ...calls) => { FieldingSim.run(f, calls); return [f.runsCompleted, f.runOut]; };

test("running: runs count when the batters are home before the throw", () => {
  assert.deepEqual(settle(ball(4)), [0, false], "no call, no run");
  assert.deepEqual(settle(ball(4), run(0.5)), [1, false]);
  assert.deepEqual(settle(ball(7), run(0.5), run(1)), [2, false], "a call mid-run lines up the next");
  assert.deepEqual(settle(ball(7), run(0.5), run(1), run(1.1), run(1.2)), [2, false], "mashing doesn't line up a third");
  assert.deepEqual(settle(ball(4), run(4.2)), [0, false], "too late: the throw is in");
});

test("running: short of the crease is out, at the end the throw went to", () => {
  const first = ball(3, false);
  assert.deepEqual(settle(first, run(0.5)), [0, true]);
  assert.ok(first.runOutStriker && !first.runOutAtStrikersEnd, "the striker was making for the bowler's end");
  const second = ball(5, true);
  assert.deepEqual(settle(second, run(0.5), run(2)), [1, true], "the first run still counts");
  assert.ok(second.runOutStriker, "coming back for the second, the striker is short at their own end");
  const other = ball(3, true);
  settle(other, run(0.5));
  assert.ok(!other.runOutStriker, "a throw to the striker's end on the first catches the non-striker");
});

test("running: sent back, the batters lose the time and may still be out", () => {
  assert.deepEqual(settle(ball(3), run(0.5), back(1)), [0, false], "back in time");
  const late = ball(3, true);
  assert.deepEqual(settle(late, run(0.5), back(2.5)), [0, true], "turned too late");
  assert.ok(late.runOutStriker, "the striker was running back to their own end");
  assert.deepEqual(settle(ball(5), run(0.5), run(1), back(1.2)), [1, false], "a lined-up run is cancelled, the one under way isn't");
  assert.deepEqual(settle(ball(6), run(0.5), back(1), run(1.5)), [1, false], "off again after turning back");
});

const W = DefaultContent.build();
const session = (seed, userTeamId) => {
  const home = W.team("eng"), away = W.team("ind");
  return new MatchSession(new MatchSetup({
    rules: FormatRules.T20(), home, away, players: W.players, pitch: new PitchConditions(), userTeamId, seed, aiSledging: false,
    homeSquad: DefaultContent.pickXI(home, W.players, 4), awaySquad: DefaultContent.pickXI(away, W.players, 4),
  }));
};

test("running: both devices in an online match score the same calls the same", () => {
  let balls = 0, outs = 0, runs = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const mine = session(seed, "eng"), theirs = session(seed, "ind");
    for (const s of [mine, theirs]) s.toss("eng", true);
    while (mine.innings.battingTeamId === "eng" && mine.state !== SessionState.InningsBreak && mine.state !== SessionState.Finished) {
      for (const s of [mine, theirs]) if (s.state === SessionState.AwaitingBowler) s.startOver();
      const pending = mine.bowl();
      theirs.bowl();
      const intent = () => new ShotIntent({ command: ShotCommand.Play, directionDeg: (balls * 47) % 360 - 180, power: 0.5 + (balls % 4) * 0.1, swingTime: pending.timeAtCrease - 0.12 });
      mine.playShot(intent(), { manualRuns: true });
      let calls = null;
      if (mine.state === SessionState.AwaitingRuns) {
        const f = mine.lastReport.fielding;
        calls = [];
        for (let t = 0.3; t < f.throwArrivalTime; t += 0.2) {
          if (FieldingSim.runMargin(f, t) < (balls % 6 === 0 ? -0.6 : 0.3)) continue;
          calls.push(run(t));
          FieldingSim.run(f, calls);
        }
        mine.finishRuns(calls);
      }
      theirs.playShot(intent(), { runs: JSON.parse(JSON.stringify(calls)) });
      balls++;
      const o = mine.lastReport.outcome;
      runs += o.completedRuns;
      if (o.dismissal?.type === DismissalType.RunOut) outs++;
      const sum = (s) => { const i = s.match.inningsList[0]; return `${i.runs}/${i.wickets}/${i.legalBalls}/${i.strikerIndex}/${i.nonStrikerIndex}`; };
      assert.equal(sum(mine), sum(theirs), `ball ${balls}`);
      assert.equal(mine.state, theirs.state);
    }
  }
  assert.ok(balls > 100 && runs > 15 && outs > 0, `${balls} balls, ${runs} runs, ${outs} run outs`);
});

test("running: computer batters are run out now and then", (t) => {
  let outs = 0, matches = 0;
  for (let seed = 1; seed <= 25; seed++, matches++) {
    const s = session(seed, null);
    s.autoToss();
    for (let i = 0; i < 4000 && s.state !== SessionState.Finished; i++) if (s.simulateBall()?.outcome.dismissal?.type === DismissalType.RunOut) outs++;
  }
  t.diagnostic(`${outs} run outs in ${matches} T20s`);
  assert.ok(outs >= 3 && outs <= 35, `${outs} run outs in ${matches} T20s`);
});

test("batting: a straight drive gets past the bowler, on the ground and in the air", (t) => {
  const n = { hit: 0, dots: 0, fours: 0 };
  for (let seed = 1; seed <= 8; seed++) {
    const s = session(seed, "eng");
    s.toss("eng", true);
    for (let i = 0; i < 60 && s.innings.battingTeamId === "eng"; i++) {
      if (s.state === SessionState.AwaitingBowler) s.startOver();
      if (s.state !== SessionState.AwaitingDelivery) break;
      const lofted = i % 4 === 3;
      s.playShot(new ShotIntent({ command: ShotCommand.Play, directionDeg: 0, lofted, power: 0.92, swingTime: s.bowl().timeAtCrease - 0.22 }));
      const { shot, outcome } = s.lastReport;
      if (!shot?.madeContact) continue;
      assert.equal(shot.shot.name, "Straight drive");
      if (lofted) continue;
      n.hit++;
      if (outcome.boundary === 4) n.fours++;
      else if (!outcome.runsRun) n.dots++;
    }
  }
  t.diagnostic(JSON.stringify(n));
  assert.ok(n.hit > 150 && n.dots < n.hit * 0.25 && n.fours > n.hit * 0.25, JSON.stringify(n));
});

test("batting: a hook is only for a short ball from a quick bowler", () => {
  const pick = (length, spinner, directionDeg = -135) => ShotCatalog.select(new ShotIntent({ command: ShotCommand.Play, directionDeg, lofted: true }), length, LineBand.Leg, spinner).type;
  assert.equal(pick(LengthBand.Bouncer, false), ShotType.Hook);
  for (const length of [LengthBand.Full, LengthBand.Good]) assert.notEqual(pick(length, false), ShotType.Hook);
  for (const length of [LengthBand.Full, LengthBand.Good, LengthBand.Short]) assert.notEqual(pick(length, true), ShotType.Hook);
});

test("batting: no lofted direction is a certain six, and none in front of the wicket is hopeless", (t) => {
  const rows = [];
  for (const spin of [false, true]) for (const aim of [0, 45, -45, -90]) {
    let balls = 0, sixes = 0, runs = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = session(seed, "eng");
      s.toss("eng", true);
      for (let i = 0; i < 120 && s.innings.battingTeamId === "eng"; i++) {
        if (s.state === SessionState.AwaitingBowler) s.startOver();
        if (s.state !== SessionState.AwaitingDelivery) break;
        const p = s.bowl(), slow = p.isSpinner;
        if (slow !== spin) { s.playShot(ShotIntent.defend(p.timeAtCrease - 0.16)); continue; }
        // A decent player's timing: up to about 40 ms either side.
        s.playShot(new ShotIntent({ command: ShotCommand.Play, directionDeg: aim, lofted: true, power: 1, swingTime: p.timeAtCrease - 0.215 + ((i * 7) % 9 - 4) * 0.01 }));
        const o = s.lastReport.outcome;
        balls++; runs += o.boundary || o.completedRuns;
        if (o.boundary === 6) sixes++;
      }
    }
    rows.push(`${spin ? "spin" : "pace"} ${aim}: ${balls} balls, ${(100 * sixes / balls).toFixed(0)}% six, ${(runs / balls).toFixed(2)} a ball`);
    assert.ok(balls > 60 && sixes / balls < 0.7 && runs / balls > 1.2, rows.at(-1));
  }
  t.diagnostic(rows.join(" | "));
});
