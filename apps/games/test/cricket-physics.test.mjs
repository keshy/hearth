import { test } from "node:test";
import assert from "node:assert/strict";

import { Geometry, LengthBand } from "../site/cricket/sim/core/Geometry.js";
import { nameOf } from "../site/cricket/sim/core/Enum.js";
import { ShotIntent } from "../site/cricket/sim/batting/ShotCatalog.js";
import { BowlingIntent, DeliveryPlanner } from "../site/cricket/sim/bowling/DeliveryPlanner.js";
import { Umpiring } from "../site/cricket/sim/decisions/Umpiring.js";
import { BallCondition, BowlerType, DeliveryType, ExtraType, Footwork, Handedness, PitchType } from "../site/cricket/sim/model/Enums.js";
import { BowlingSkills, Player } from "../site/cricket/sim/model/Roster.js";
import { BallPhysics } from "../site/cricket/sim/physics/BallPhysics.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { DeliveryContext, DeliverySimulator } from "../site/cricket/sim/play/DeliverySimulator.js";
import { SimRandom } from "../site/cricket/sim/core/SimRandom.js";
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

test("umpiring: a delivery through the guard or within the batter's step is playable", () => {
  const bowler = bowlerOf(BowlerType.Fast, 145);
  for (const [hand, guardLine, outsideLeg, outsideOff] of [
    [Handedness.Right, -0.20, -0.39, 0.92],
    [Handedness.Left, -0.43, -0.62, 0.75],
  ]) {
    const deliver = (x) => bowl(bowler, new BowlingIntent({
      targetX: x * (hand === Handedness.Right ? 1 : -1), targetZ: Geometry.strikerStumpsZ - 5, variation: 0,
    }), hand);
    const throughGuard = deliver(guardLine);
    assert.ok(throughGuard.batterXAtCrease < -0.32, "the ball is outside the old leg-side guide");
    assert.notEqual(DeliverySimulator.resolve(throughGuard, ShotIntent.leave()).outcome.extra, ExtraType.Wide);

    for (const x of [outsideLeg, outsideOff, -1.25, 1.17]) {
      const delivery = deliver(x);
      assert.equal(DeliverySimulator.resolve(delivery, ShotIntent.leave()).outcome.extra, ExtraType.Wide);
      const report = DeliverySimulator.resolve(delivery, new ShotIntent({ footwork: Footwork.Front, directionDeg: x < 0 ? -50 : 45, swingTime: 0 }));
      assert.equal(report.shot.madeContact, false, "this is a reach call even though the batter missed");
      assert.equal(report.outcome.extra === ExtraType.Wide, Math.abs(x) > 1, `${nameOf(Handedness, hand)} batter, target ${x}`);
      const late = DeliverySimulator.resolve(delivery, new ShotIntent({ footwork: Footwork.Front, swingTime: delivery.timeAtCrease + 0.2 }));
      assert.equal(late.outcome.extra, ExtraType.Wide, "shifting after the ball passes does not affect the call");
    }
  }
  assert.equal(Umpiring.isWide(0.6, 0.8, true, { x: 1.8, height: 0.8, sideStep: 0.34 }), false, "moving away cannot make a ball wide");
  assert.equal(Umpiring.isWide(0, 2, true, { x: 0, height: 1, sideStep: 0 }), true, "a head-high wide still applies");
});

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

test("physics: the variation slider moves the ball a lot at 100% and a little at 20%", (t) => {
  const pitch = new PitchConditions();
  // Traced with no release error or scatter: movement in the air before the bounce, then off the pitch.
  const still = { nextGaussian: () => 0, chance: () => false, range: (lo) => lo, rangeInt: (lo) => lo, next: () => 0.5 };
  const moved = (type, kph, delivery, variation) => {
    const intent = new BowlingIntent({ delivery, targetX: 0, targetZ: Geometry.strikerStumpsZ - 5, variation });
    const plan = DeliveryPlanner.plan(intent, bowlerOf(type, kph), Handedness.Right, BallCondition.New, pitch, still);
    const s = plan.release.clone(), from = s.position, v0 = s.velocity;
    const distance = Math.abs(Geometry.strikerStumpsZ - from.z);
    const line = (p, v, z) => p.x + (v.x / v.z) * (z - p.z);
    let pre = null;
    while (s.position.z < Geometry.strikerStumpsZ && s.time < 4) {
      BallPhysics.step(s, plan.flight, pitch, distance);
      if (s.position.y <= Geometry.ballRadius && s.velocity.y < 0) {
        pre ??= { p: s.position, v: s.velocity };
        BallPhysics.bounce(s, plan.flight, pitch, still, true);
      }
    }
    return { inAir: Math.abs(pre.p.x - line(from, v0, pre.p.z)), off: Math.abs(s.position.x - line(pre.p, pre.v, s.position.z)) };
  };
  const swing = moved(BowlerType.FastMedium, 132, DeliveryType.Outswinger, 1).inAir;
  const little = moved(BowlerType.FastMedium, 132, DeliveryType.Outswinger, 0.2).inAir;
  const drift = moved(BowlerType.LegSpin, 85, DeliveryType.LegBreak, 1).inAir;
  const legBreak = moved(BowlerType.LegSpin, 85, DeliveryType.LegBreak, 1).off;
  t.diagnostic(`swing ${swing.toFixed(2)} m (20%: ${little.toFixed(2)}), drift ${drift.toFixed(2)} m, leg break ${legBreak.toFixed(2)} m`);
  inRange(swing, 0.3, 0.85, "full swing");
  inRange(little, 0.03, 0.18, "20% swing");
  inRange(drift, 0.08, 0.3, "drift");
  inRange(legBreak, 0.3, 0.8, "leg break");
});

test("physics: big movement costs accuracy above 70%, and straight balls never pay", () => {
  const pitch = new PitchConditions();
  // Average distance off the marker with perfect timing, over the same run of random numbers.
  const miss = (delivery, variation) => {
    const rng = new SimRandom(11);
    let sum = 0;
    for (let i = 0; i < 300; i++) {
      const intent = new BowlingIntent({ delivery, targetX: 0, targetZ: Geometry.strikerStumpsZ - 5, variation });
      const p = DeliveryPlanner.plan(intent, bowlerOf(BowlerType.FastMedium, 132), Handedness.Right, BallCondition.New, pitch, rng);
      sum += Math.abs(p.aimedBounce.x - p.intendedBounce.x);
    }
    return sum / 300;
  };
  const swing = (v) => miss(DeliveryType.Outswinger, v);
  assert.equal(swing(0.7), swing(0.3), "free up to 70%");
  inRange(swing(1) / swing(0.7), 1.3, 2.5, "extra scatter at 100%");
  assert.equal(miss(DeliveryType.Yorker, 1), miss(DeliveryType.Yorker, 0.3), "yorker unaffected");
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
