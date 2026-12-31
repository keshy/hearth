import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Game } from "../site/hoops/sim/game.js";
import { Input } from "../site/hoops/ui/input.js";

function keyboard(saved) {
  const listeners = new Map(), touch = { addEventListener() {} };
  const original = { addEventListener: globalThis.addEventListener, matchMedia: globalThis.matchMedia };
  let input;
  try {
    globalThis.addEventListener = (type, call) => listeners.set(type, call);
    globalThis.matchMedia = () => ({ matches: false });
    input = new Input({ querySelector: () => touch, querySelectorAll: () => [] }, saved);
  } finally {
    Object.assign(globalThis, original);
  }
  input.playing = true;
  input.pad = () => null;
  const event = (type, code, key, extra) => listeners.get(type)({ code, key, preventDefault() {}, ...extra });
  const press = (code, key) => { event("keydown", code, key); event("keyup", code, key); };
  const read = () => input.read(0, 1, (x, y) => ({ x, z: y }));
  return { input, event, press, read };
}

test("Hardwood puts the three context actions under J, K and L", () => {
  const { input } = keyboard();
  assert.deepEqual(["pass", "shoot", "cross"].map((action) => input.keyLabel(action)), ["J", "K", "L"]);
  assert.equal(input.keyAction("Space"), "shoot");
  assert.equal(input.keyAction("ArrowLeft"), "left");
});

test("keyboard changes round-trip, reject collisions and preserve TV OK", () => {
  const { input } = keyboard();
  assert.match(input.rebind("pass", "KeyK"), /assigned to Shoot \/ Block/);
  assert.match(input.rebind("pass", "Enter"), /reserved/);
  assert.equal(input.keyLabel("pass"), "J");
  assert.equal(input.rebind("pass", "KeyG"), "");
  const restored = keyboard(JSON.parse(JSON.stringify(input.bindings))).input;
  assert.equal(restored.keyLabel("pass"), "G");
  assert.equal(restored.keyAction("KeyJ"), undefined);
  assert.equal(restored.keyAction("Enter"), "ok");
  restored.setKeyboard();
  assert.equal(restored.keyLabel("pass"), "J");
});

test("a quick defensive key tap reaches the game and movement aliases release independently", () => {
  const { input, event, press, read } = keyboard({ pass: "KeyG" });
  press("KeyG", "g");
  assert.equal(read().pass, true);
  input.spent();
  assert.equal(read().pass, false);
  event("keydown", "KeyA", "a");
  event("keydown", "ArrowLeft", "ArrowLeft");
  event("keyup", "KeyA", "a");
  assert.equal(read().x, -1);
  event("keyup", "ArrowLeft", "ArrowLeft");
  assert.equal(read().x, 0);
});

test("TV OK still distinguishes a tap and hold after keyboard remapping", () => {
  const { input, event, press, read } = keyboard({ pass: "KeyG" });
  press("Unidentified", "Enter");
  assert.equal(read().okTap, true);
  input.spent();
  event("keydown", "Unidentified", "Enter");
  input.okAt -= 250;
  assert.equal(read().shoot, true);
  event("keyup", "Unidentified", "Enter");
  assert.equal(read().okTap, false);
  assert.equal(read().shoot, false);
});

test("the default switch and a remapped steal work on defense", () => {
  const { teams } = JSON.parse(fs.readFileSync(new URL("../site/hoops/data/made-up.json", import.meta.url), "utf8"));
  const game = new Game({ teams: teams.slice(0, 2), humans: [0] });
  const { input, press, read } = keyboard({ pass: "KeyG" });
  const holder = game.team(1)[0];
  holder.p = { x: 8, z: 0 };
  game.team(0).forEach((p, i) => { p.p = { x: i === 1 ? 7.5 : i, z: 0 }; });
  game.setPhase("live");
  game.take(holder, "loose");
  press("KeyL", "l");
  game.person(0, read());
  assert.equal(game.control[0], 1);
  input.spent();
  press("KeyG", "g");
  game.rand = () => 0;
  game.person(0, read());
  assert.equal(game.players[1].stats.stl, 1);
  assert.equal(game.ball.state, "loose");
});
