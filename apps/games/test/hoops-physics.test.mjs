import test from "node:test";
import assert from "node:assert/strict";
import { COURT, isThree, rimAt } from "../site/hoops/sim/court.js";
import { launch, makeBall, predict, shotAngle, stepBall } from "../site/hoops/sim/ball.js";

const shoot = (x, z, off = { x: 0, z: 0 }, side = 1) => {
  const b = makeBall(), rim = rimAt(side);
  b.p = { x, y: 2.3, z };
  const d = Math.hypot(rim.x - x, rim.z - z);
  b.v = launch(b.p, { x: rim.x + off.x, y: rim.y, z: rim.z + off.z }, shotAngle(d));
  return b;
};

test("a well-aimed shot goes in from anywhere, at either basket", () => {
  for (const [x, z] of [[11, 0], [8.5, 0], [5.2, 0], [12.7, 7], [9, -5], [4, 3]])
    for (const side of [1, -1]) assert.ok(predict(shoot(x * side, z, undefined, side)).scored, `${x},${z} side ${side}`);
});

test("a shot well off line misses", () => {
  assert.equal(predict(shoot(8.5, 0, { x: 0, z: 0.6 })).scored, false);
  assert.equal(predict(shoot(8.5, 0, { x: -0.7, z: 0 })).scored, false);
});

test("a slightly long shot touches the rim or the board", () => {
  const b = shoot(6, 0, { x: 0.24, z: 0 }), seen = new Set();
  for (let i = 0; i < 240; i++) stepBall(b, 1 / 120, (e) => seen.add(e.type));
  assert.ok(seen.has("rim") || seen.has("board"));
});

test("the ball never sinks through the floor and settles down", () => {
  const b = makeBall();
  b.p.y = 2;
  for (let i = 0; i < 1800; i++) {
    stepBall(b, 1 / 120);
    assert.ok(b.p.y >= COURT.ballRadius - 1e-6);
  }
  assert.ok(b.p.y < COURT.ballRadius + 0.05);
});

test("three-point line: arc on top, straight in the corners", () => {
  assert.equal(isThree({ x: COURT.rimX - 7.3, z: 0 }, 1), true);
  assert.equal(isThree({ x: COURT.rimX - 7.1, z: 0 }, 1), false);
  assert.equal(isThree({ x: 13, z: 6.8 }, 1), true);
  assert.equal(isThree({ x: 13, z: 6.6 }, 1), false);
  assert.equal(isThree({ x: -13, z: 6.8 }, -1), true);
});
