import { test } from "node:test";
import assert from "node:assert/strict";

import { BatterForm, BowlerSpell, Weakness } from "../site/cricket/sim/batting/BatterForm.js";
import { LengthBand, LineBand } from "../site/cricket/sim/core/Geometry.js";
import { DefaultContent } from "../site/cricket/sim/data/DefaultContent.js";
import { DeliveryType, ExtraType, MatchFormat } from "../site/cricket/sim/model/Enums.js";
import { BallOutcome } from "../site/cricket/sim/rules/BallOutcome.js";

const World = DefaultContent.build();
const players = [...World.players.values()];
const batter = players.find((p) => p.batting.technique >= 70);
const ball = (init) => ({ length: LengthBand.Good, line: LineBand.Off, isSpinner: false, movement: 0.1, plan: { delivery: DeliveryType.Stock }, ...init });
const dot = () => ({ outcome: new BallOutcome(), shot: null, beaten: false, nearMissStumps: false });

test("form: a player's flaws depend only on the match seed", () => {
  const a = new BatterForm(batter, 42, MatchFormat.T20);
  const b = new BatterForm(batter, 42, MatchFormat.T20);
  const c = new BatterForm(batter, 43, MatchFormat.T20);
  assert.deepEqual(a.weaknesses, b.weaknesses);
  assert.ok(a.weaknesses.length >= 1 && a.weaknesses.length <= 2);
  const differs = players.slice(0, 40).some((p) =>
    JSON.stringify(new BatterForm(p, 42, MatchFormat.T20).weaknesses) !== JSON.stringify(new BatterForm(p, 43, MatchFormat.T20).weaknesses));
  assert.ok(differs || JSON.stringify(a.weaknesses) !== JSON.stringify(c.weaknesses));
});

test("form: a new batter is more fragile than a set one", () => {
  const f = new BatterForm(batter, 7, MatchFormat.ODI);
  f.weaknesses = [];
  const fresh = f.modifiers(ball());
  for (let i = 0; i < 30; i++) f.afterBall(dot(), fresh);
  f.dots = 0;
  const set = f.modifiers(ball());
  assert.ok(f.settled > 0.85);
  assert.ok(fresh.falseMult > set.falseMult * 1.3, `${fresh.falseMult} vs ${set.falseMult}`);
  assert.ok(fresh.windowMult < set.windowMult);
});

test("form: a ball at a weakness exposes it, and being beaten reveals it", () => {
  const f = new BatterForm(batter, 7, MatchFormat.T20);
  f.weaknesses = [{ kind: Weakness.ShortBall, severity: 0.8, scouted: false }];
  f.revealed.clear();
  const full = f.modifiers(ball({ length: LengthBand.Full, line: LineBand.Stumps }));
  const short = f.modifiers(ball({ length: LengthBand.Bouncer }));
  assert.equal(full.exposure, 0);
  assert.ok(short.exposure > 0.5 && short.weakness === Weakness.ShortBall);
  assert.ok(short.falseMult > full.falseMult);
  f.afterBall({ ...dot(), beaten: true }, short);
  assert.ok(f.revealed.has(Weakness.ShortBall));
  assert.equal(f.known.length, 1);
});

test("form: dots build pressure, wides don't count", () => {
  const f = new BatterForm(batter, 7, MatchFormat.T20);
  const m = f.modifiers(ball());
  for (let i = 0; i < 6; i++) f.afterBall(dot(), m);
  assert.equal(f.dots, 6);
  const wide = dot();
  wide.outcome.extra = ExtraType.Wide;
  f.afterBall(wide, m);
  assert.equal(f.balls, 6);
  assert.ok(f.modifiers(ball()).aggression > m.aggression);
});

test("form: bowlers tire in long spells and recover with rest", () => {
  const quick = players.find((p) => p.bowling.paceKph > 135);
  const s = new BowlerSpell();
  for (let over = 0; over < 20; over += 2) s.startOver(over);
  assert.equal(s.spell, 10);
  const tired = s.fatigue(quick);
  assert.ok(tired > 0.3, `fatigue ${tired}`);
  s.startOver(40);
  assert.ok(s.fatigue(quick) < tired);
});
