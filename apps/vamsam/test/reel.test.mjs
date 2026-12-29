import assert from "node:assert/strict";
import test from "node:test";
import { createReel, towards } from "../site/js/reel.js";
import { clipsOf } from "../site/js/model.js";

const film = () => ({ tagName: "VIDEO", readyState: 4, paused: true, currentTime: 3, videoWidth: 720, videoHeight: 1280, play() { this.paused = false; return Promise.resolve(); }, pause() { this.paused = true; } });

test("the speaking clip melts in while they talk, and out again after", () => {
  const base = film(), act = film();
  let on = false;
  base.play();
  const r = createReel(base, act, () => on), run = (s) => { for (let i = 0; i < s * 20; i++) r.step(0.05); };
  run(1);
  assert.equal(r.mix, 0);
  assert.equal(act.paused, true);
  on = true;
  r.step(0.05);
  assert.equal(act.currentTime, 0);
  assert.ok(r.mix > 0 && r.mix < 1);
  run(1);
  assert.equal(r.mix, 1);
  assert.equal(base.paused, true);
  on = false;
  run(1);
  assert.equal(r.mix, 0);
  assert.deepEqual([base.paused, act.paused], [false, true]);
});

test("a clip that hasn't loaded, or isn't there, changes nothing", () => {
  const act = film();
  act.readyState = 0;
  const waiting = createReel(film(), act, () => true), none = createReel(film(), null, () => true);
  for (let i = 0; i < 20; i++) { waiting.step(0.05); none.step(0.05); }
  assert.deepEqual([waiting.mix, none.mix], [0, 0]);
  assert.equal(towards(0.9, 1, 1), 1);
});

test("the idle clip resumes if expressions stop playing during a reply", () => {
  const base = film(), act = film(), r = createReel(base, act, () => true);
  base.play();
  for (let i = 0; i < 20; i++) r.step(0.05);
  assert.equal(r.mix, 1);
  assert.equal(base.paused, true);
  act.error = new Error("missing clip");
  for (let i = 0; i < 20; i++) r.step(0.05);
  assert.equal(r.mix, 0);
  assert.deepEqual([base.paused, act.paused], [false, true]);
});

test("a blocked clip isn't restarted on every frame", async () => {
  const base = film(), act = film();
  let attempts = 0, talking = true;
  act.play = async () => { attempts++; throw new Error("autoplay blocked"); };
  const r = createReel(base, act, () => talking);
  for (let i = 0; i < 20; i++) r.step(0.05);
  assert.equal(attempts, 1);
  assert.equal(r.mix, 0);
  talking = false;
  r.step(0.05);
  talking = true;
  r.step(0.05);
  assert.equal(attempts, 2);
});

test("every clip a portrait keeps is known, so none is left behind", () => {
  assert.deepEqual(clipsOf({ idle: "a", act: "b", actWas: "c", talk: "d", was: { idle: "e", talk: "f" } }), ["a", "b", "c", "d", "e", "f"]);
  assert.deepEqual(clipsOf(null), []);
});
