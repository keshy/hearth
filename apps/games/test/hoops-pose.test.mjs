import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { after, before } from "node:test";
import * as THREE from "../site/hoops/vendor/three.module.js";
import { prepare } from "../site/hoops/render/motion.js";
import { Figure } from "../site/hoops/render/players.js";
import { Game, SHOT, STEP } from "../site/hoops/sim/game.js";

// Use the shipped joint positions and capture. The drawing surface only
// supplies the texture calls, so these checks can inspect the rig without WebGL.
const read = (name) => readFileSync(new URL(`../site/hoops/${name}`, import.meta.url));
const body = { ...JSON.parse(read("assets/body.json")), parts: [] };
const bin = read("assets/motion.bin");
const motion = prepare(JSON.parse(read("assets/motion.json")), bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), body);
const { teams } = JSON.parse(read("data/made-up.json"));
const point = (f, name) => f.bones[name].getWorldPosition(new THREE.Vector3());
const ballAt = (g) => new THREE.Vector3(g.ball.p.x, g.ball.p.y, g.ball.p.z);
const forward = (f) => new THREE.Vector3(0, 0, 1).applyQuaternion(f.bones.head.getWorldQuaternion(new THREE.Quaternion()));
const wrist = (f, side) => point(f, `hand${side}`).y - point(f, `upperArm${side}`).y;
const high = (f) => Math.max(wrist(f, "L"), wrist(f, "R"));

const oldDocument = globalThis.document;
before(() => {
  const gradient = { addColorStop() {} };
  const context = new Proxy({
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
    measureText: (text) => ({ width: text.length * 20 }),
  }, { get: (obj, key) => obj[key] ?? (() => {}) });
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
});
after(() => { if (oldDocument) globalThis.document = oldDocument; else delete globalThis.document; });

function fixture(face = 0) {
  const g = new Game({ teams: structuredClone(teams.slice(0, 2)), seed: 5 });
  const p = g.players[0], other = g.players[5];
  p.p = { x: 0, z: 0 };
  p.want = { ...p.p };
  p.face = face;
  other.p = { x: 0, z: 0.9 };
  other.face = Math.PI;
  g.phase = "live";
  const f = new Figure({ body, motion }, p, g.teams[0], false, 2);
  function tick(frames, beforeFrame = () => {}) {
    for (let i = 0; i < frames; i++) {
      beforeFrame(i);
      f.update(p, { game: g, dt: STEP, focus: ballAt(g) });
    }
  }
  return { g, p, other, f, tick };
}

test("idle hands rest by the hips and a runner keeps a low, moving arm swing", () => {
  const { g, p, f, tick } = fixture();
  g.phase = "dead";
  g.ball.p = { x: -2, y: 0.2, z: -1 };
  tick(60);
  assert.ok(high(f) < -0.40);
  assert.ok(forward(f).z > 0.99);

  g.phase = "live";
  p.v.z = 5;
  p.want.z = 5;
  const swing = [];
  tick(160, (i) => {
    if (i < 12) return;
    swing.push(point(f, "handL").z);
    assert.ok(high(f) < -0.10);
  });
  assert.ok(Math.max(...swing) - Math.min(...swing) > 0.30, "the arm still swings with the run");
  assert.ok(forward(f).z > 0.98, "a ball behind the runner doesn't turn the head");
});

test("either hand meets the top of the bounce while the dribbler looks up court", () => {
  const { g, p, f, tick } = fixture();
  g.ball.holder = p;
  p.dribble = true;
  p.v.z = 2.8;
  p.want.z = 5;
  for (const side of [1, -1]) {
    p.hand = side;
    const hand = side > 0 ? "R" : "L", otherHand = side > 0 ? "L" : "R";
    let bounces = 0;
    tick(170, (i) => {
      if (i > 70 && g.ball.p.y > p.data.height * 0.44) {
        assert.ok(point(f, `hand${hand}`).distanceTo(ballAt(g)) < 0.23);
        assert.ok(wrist(f, otherHand) < -0.10);
        bounces++;
      }
      g.moveBall();
    });
    assert.ok(bounces > 8);
    const gaze = forward(f);
    assert.ok(gaze.z > 0.96 && gaze.y > -0.15, "eyes ahead, even with the ball down at one side");
  }
});

test("a guard stays low until a contest, then still has a clear steal and rebound reach", () => {
  const { g, p, other, f, tick } = fixture();
  g.possession = 1;
  g.ball.holder = other;
  other.dribble = true;
  tick(60, () => g.moveBall());
  assert.ok(high(f) < -0.30);

  other.dribble = false;
  other.act = { type: "shot", kind: "jumper", t: 0.18, ideal: SHOT.jumper };
  tick(30, () => g.moveBall());
  assert.ok(high(f) < -0.30, "the gather doesn't trigger a raised hand yet");
  other.act.t = 0.58;
  tick(30, () => g.moveBall());
  assert.ok(wrist(f, "L") > 0.25, "the closest hand goes up for the contest");
  assert.ok(wrist(f, "R") < -0.25);

  other.act = null;
  other.dribble = true;
  tick(55, () => g.moveBall());
  assert.ok(high(f) < -0.30);

  p.act = { type: "reach", t: 0.21, long: 0.42 };
  g.ball.p = { x: -0.21, y: 0.82, z: 0.54 };
  tick(35);
  assert.ok(point(f, "handR").distanceTo(ballAt(g)) < 0.24, "the steal reaches toward the loose ball");

  g.ball.holder = null;
  g.ball.state = "loose";
  g.ball.p = { x: 0, y: 2.6, z: 0.55 };
  p.act = { type: "jump", t: 0.34, crouch: 0.1, up: 0.32, long: 0.9 };
  p.h = 0.48;
  tick(22);
  assert.ok(Math.min(wrist(f, "L"), wrist(f, "R")) > 0.24, "both hands go up for the rebound");
  assert.ok(forward(f).y > 0.25, "eyes follow the rising ball");
});

test("a shooter looks at the rim and still brings the shooting hand above the shoulder", () => {
  const { g, p, f, tick } = fixture(Math.PI / 2);
  g.ball.holder = p;
  p.act = { type: "shot", kind: "jumper", t: 0.61, ideal: SHOT.jumper, released: false };
  p.h = 0.23;
  tick(27, () => g.moveBall());
  assert.ok(wrist(f, "R") > 0.35);
  assert.ok(forward(f).x > 0.97 && forward(f).y > 0.025);
});
