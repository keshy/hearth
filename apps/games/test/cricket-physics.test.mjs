import { test } from "node:test";
import assert from "node:assert/strict";

import { Geometry, LengthBand } from "../site/cricket/sim/core/Geometry.js";
import { nameOf } from "../site/cricket/sim/core/Enum.js";
import { BowlingIntent } from "../site/cricket/sim/bowling/DeliveryPlanner.js";
import { BallCondition, BowlerType, DeliveryType, Handedness, PitchType } from "../site/cricket/sim/model/Enums.js";
import { BowlingSkills, Player } from "../site/cricket/sim/model/Roster.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { DeliveryContext, DeliverySimulator } from "../site/cricket/sim/play/DeliverySimulator.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";

const inRange = (v, lo, hi, msg) => assert.ok(v >= lo && v <= hi, `${msg ?? "value"} ${v} not in [${lo}, ${hi}]`);

const bowlerOf = (type, pace, arm = Handedness.Right) => new Player({
  id: "bowler",
  bowlingArm: arm,
  bowling: new BowlingSkills({ type, paceKph: pace, accuracy: 90, swing: 85, seam: 80, turn: 85, drift: 70, variation: 85 }),
});

const batterOf = (hand = Handedness.Right) => new Player({ id: "bat", battingHand: hand });

function bowl(bowler, intent, batter = Handedness.Right, pitch = null, ball = BallCondition.New) {
  const ctx = new DeliveryContext({
    bowler,
    striker: batterOf(batter),
    nonStriker: batterOf(batter),
    keeper: new Player({ id: "wk" }),
    pitch: pitch ?? new PitchConditions(),
    ball,
    rules: FormatRules.T20(),
    seed: 7,
  });
  return DeliverySimulator.bowl(ctx, intent);
}

for (const [type, length, line] of [
  [DeliveryType.Stock, 6, 0.15],
  [DeliveryType.Outswinger, 5, 0.1],
  [DeliveryType.Bouncer, 11, 0],
  [DeliveryType.Yorker, 1.0, 0],
]) {
  test(`physics: ${nameOf(DeliveryType, type)} lands on the marker with a perfect release`, (t) => {
    const intent = new BowlingIntent({ delivery: type, targetX: line, targetZ: Geometry.strikerStumpsZ - length, releaseError: 0, effort: 0.75 });
    const d = bowl(bowlerOf(BowlerType.Fast, 145), intent);
    t.diagnostic(`bounce ${d.bouncePoint} target ${d.plan.aimedBounce} speed ${d.speedKph.toFixed(0)}kph`);
    assert.ok(d.bounced);
    inRange(Math.abs(d.bouncePoint.z - d.plan.aimedBounce.z), 0, 0.05, "z error");
    inRange(Math.abs(d.bouncePoint.x - d.plan.aimedBounce.x), 0, 0.05, "x error");
  });
}

test("physics: release speed matches the bowler's pace", (t) => {
  const intent = new BowlingIntent({ delivery: DeliveryType.Stock, targetZ: 4, effort: 0.75 });
  const d = bowl(bowlerOf(BowlerType.Fast, 145), intent);
  const releaseKph = d.plan.release.velocity.length * 3.6;
  inRange(releaseKph, 140, 150, "release kph");
  // A real fast bowler's ball loses roughly 10–20% of its speed by the time it reaches the batter.
  const atBat = d.atZ(Geometry.strikerPoppingZ).state;
  const ratio = (atBat.velocity.length * 3.6) / releaseKph;
  t.diagnostic(`release ${releaseKph.toFixed(1)} kph, at batter ${(atBat.velocity.length * 3.6).toFixed(1)} kph`);
  inRange(ratio, 0.7, 0.92, "speed ratio");
});

test("physics: the outswinger moves away from the batter whichever hand he bats", (t) => {
  const atStumps = (type, hand) => {
    const intent = new BowlingIntent({ delivery: type, targetX: 0, targetZ: Geometry.strikerStumpsZ - 4, variation: 1 });
    return bowl(bowlerOf(BowlerType.FastMedium, 132), intent, hand, null, BallCondition.New).batterXAtStumps;
  };
  for (const hand of [Handedness.Right, Handedness.Left]) {
    const away = atStumps(DeliveryType.Outswinger, hand);
    const into = atStumps(DeliveryType.Inswinger, hand);
    t.diagnostic(`${nameOf(Handedness, hand)}: outswinger ${away.toFixed(2)}, inswinger ${into.toFixed(2)} (batter frame, + = off side)`);
    assert.ok(away > into + 0.05);
  }
});

test("physics: the off break turns into a right-hander and the leg break away", (t) => {
  const pitch = new PitchConditions({ type: PitchType.Dusty, wear: 0.6 });
  const turn = (type, delivery) => {
    const intent = new BowlingIntent({ delivery, targetX: 0.1, targetZ: Geometry.strikerStumpsZ - 4, variation: 1 });
    const d = bowl(bowlerOf(type, 88), intent, Handedness.Right, pitch);
    return d.batterXAtStumps - d.batterX(d.bouncePoint.x);
  };
  const offBreak = turn(BowlerType.OffSpin, DeliveryType.OffBreak);
  const legBreak = turn(BowlerType.LegSpin, DeliveryType.LegBreak);
  const googly = turn(BowlerType.LegSpin, DeliveryType.Googly);
  t.diagnostic(`off break ${offBreak.toFixed(2)} m, leg break ${legBreak.toFixed(2)} m, googly ${googly.toFixed(2)} m`);
  assert.ok(offBreak < -0.05);
  assert.ok(legBreak > 0.05);
  assert.ok(googly < -0.05);
});

test("physics: a bouncer arrives above chest height", (t) => {
  const intent = new BowlingIntent({ delivery: DeliveryType.Bouncer, targetZ: Geometry.strikerStumpsZ - 11, variation: 1 });
  const d = bowl(bowlerOf(BowlerType.Fast, 148), intent, Handedness.Right, new PitchConditions({ type: PitchType.Green }));
  t.diagnostic(`bouncer height at crease ${d.heightAtCrease.toFixed(2)}`);
  inRange(d.heightAtCrease, 1.2, 2.6, "height at crease");
});

test("physics: a yorker arrives at the feet", () => {
  const intent = new BowlingIntent({ delivery: DeliveryType.Yorker, targetX: 0, targetZ: Geometry.strikerPoppingZ });
  const d = bowl(bowlerOf(BowlerType.Fast, 145), intent);
  inRange(d.heightAtStumps, 0, 0.4, "height at stumps");
  assert.equal(d.length, LengthBand.Yorker);
});

test("physics: a mistimed release misses the marker", () => {
  const perfect = new BowlingIntent({ targetZ: 4, releaseError: 0 });
  const late = new BowlingIntent({ targetZ: 4, releaseError: 0.12 });
  const a = bowl(bowlerOf(BowlerType.Fast, 145), perfect);
  const b = bowl(bowlerOf(BowlerType.Fast, 145), late);
  assert.ok(Math.abs(b.bouncePoint.z - 4) > Math.abs(a.bouncePoint.z - 4) + 0.3);
});
