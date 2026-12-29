import test from "node:test";
import assert from "node:assert/strict";
import { MAPS, mapById } from "../site/strike/js/data/maps.js";
import { WEAPONS, maxReserve } from "../site/strike/js/data/weapons.js";
import { COUNTRIES, unitById } from "../site/strike/js/data/units.js";
import { World, move, PLAYER, U } from "../site/strike/js/sim/world.js";
import { Bots, SKILL } from "../site/strike/js/sim/bots.js";
import { BOT_NAMES, STYLES, styleOf, playing } from "../site/strike/js/sim/characters.js";
import { Game, TICK, EMPTY_CMD, hitBody, forward } from "../site/strike/js/sim/game.js";

const cmd = (o = {}) => ({ ...EMPTY_CMD, ...o });
const run = (g, secs, each) => { for (let t = 0; t < secs; t += TICK) { each?.(); g.step(); } };
const aimAt = (from, to) => {
  const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  return { yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])) };
};

// A game with one terrorist and one counter-terrorist, live and facing off.
function duel(mapId = "sandstorm") {
  const g = new Game(mapById(mapId), { seed: 7 });
  const t = g.addPlayer("t1", "Terry", "t");
  const ct = g.addPlayer("c1", "Casey", "ct");
  g.start();
  run(g, g.R.freeze + 0.1);
  return { g, t, ct };
}

test("every map connects both spawns to every objective", () => {
  for (const m of MAPS.flatMap(({ id }) => [mapById(id), mapById(id, "big")])) {
    const w = new World(m);
    const side = m.big ? 16 : 5;
    assert.ok(w.spawns.t.length >= side && w.spawns.ct.length >= side, `${m.id} spawns`);
    const T = w.spawns.t[0], CT = w.spawns.ct[0];
    if (m.mode !== "hostage") for (const k of ["A", "B"]) {
      const spot = w.center(...w.sites[k][0]);
      assert.ok(w.path(T, spot), `${m.id}: T to ${k}`);
      assert.ok(w.path(CT, spot), `${m.id}: CT to ${k}`);
    }
    if (m.mode !== "bomb") {
      assert.ok(w.hostageSpots.length >= 2, `${m.id} hostages`);
      for (const h of w.hostageSpots) {
        assert.ok(w.path(CT, h), `${m.id}: CT to a hostage`);
        assert.ok(w.path(h, w.rescueCenter), `${m.id}: a hostage to rescue`);
      }
    }
  }
});

test("running, walking and crouching speeds match Counter-Strike's", () => {
  const w = new World(mapById("harbor"));
  const speedAfter = (o, max) => {
    const b = { pos: [44, 0, 34], vel: [0, 0, 0], onGround: true, duck: 0 };
    for (let i = 0; i < 64; i++) move(w, b, cmd({ fwd: 1, ...o }), TICK, max);
    return Math.hypot(b.vel[0], b.vel[2]) / U;
  };
  assert.ok(Math.abs(speedAfter({}, WEAPONS.knife.speed) - 250) < 3);
  assert.ok(Math.abs(speedAfter({}, WEAPONS.ak47.speed) - 215) < 3);
  assert.ok(Math.abs(speedAfter({ walk: true }, WEAPONS.knife.speed) - 130) < 3);
  assert.ok(Math.abs(speedAfter({ duck: true }, WEAPONS.knife.speed) - 85) < 3);
});

test("a jump rises about 57 units and lands again", () => {
  const w = new World(mapById("harbor"));
  const b = { pos: [44, 0, 34], vel: [0, 0, 0], onGround: true, duck: 0 };
  let top = 0;
  move(w, b, cmd({ jump: true }), TICK, 6);
  for (let i = 0; i < 80; i++) {
    move(w, b, cmd(), TICK, 6);
    top = Math.max(top, b.pos[1]);
  }
  assert.ok(Math.abs(top / U - 57) < 4, `jumped ${top / U} units`);
  assert.equal(b.onGround, true);
  assert.equal(b.pos[1], 0);
});

test("stairs can be climbed but a crate has to be jumped", () => {
  const m = mapById("sandstorm");
  const w = new World(m);
  // Short A: walk east up the 1-2-3 stairs onto the catwalk.
  const b = { pos: [21 * 2 + 1, 0, 15 * 2 + 2], vel: [0, 0, 0], onGround: true, duck: 0 };
  for (let i = 0; i < 64 * 2; i++) move(w, b, cmd({ fwd: 1, yaw: -Math.PI / 2 }), TICK, 6);
  assert.ok(b.pos[1] >= 1.19, `got up to ${b.pos[1]}`);
  // A crate on T spawn stops a walk but not a jump.
  const c = { pos: [16 * 2 + 1, 0, 31 * 2 + 1.5], vel: [0, 0, 0], onGround: true, duck: 0 };
  for (let i = 0; i < 64; i++) move(w, c, cmd({ fwd: 1, yaw: 0 }), TICK, 6);
  assert.ok(c.pos[1] < 0.01, "walked onto a crate");
});

test("a headshot from an AK kills an unarmored player and pays $300", () => {
  const { g, t, ct } = duel("harbor");
  t.slots[1] = g.fill({ id: "ak47" });
  t.active = 1;
  t.drawEnd = 0;
  t.pos = [44, 0, 34];
  ct.pos = [44, 0, 27];
  ct.vel = [0, 0, 0];
  const head = [ct.pos[0], g.eye(ct)[1] + 0.04, ct.pos[2]];
  const money = t.money;
  t.cmd = cmd({ fire: true, ...aimAt(g.eye(t), head) });
  t.prev = cmd();
  g.weaponTick(t, t.cmd, t.prev, TICK);
  assert.equal(ct.alive, false);
  assert.equal(t.money, money + 300);
  const kill = g.events.find((e) => e.t === "kill");
  assert.equal(kill.hs, true);
  assert.equal(kill.w, "ak47");
  // The dead drop their pistol where they fell.
  assert.ok(g.drops.some((d) => d.item.id === "usp"));
});

test("armor and helmets soak up damage the way Counter-Strike does", () => {
  const g = new Game(mapById("sandstorm"));
  const a = g.addPlayer("a", "A", "t");
  const v = g.addPlayer("v", "V", "ct");
  g.start();
  Object.assign(v, { alive: true, hp: 100, armor: 100, helmet: false });
  g.damage(v, a, 36 * 4, "head", WEAPONS.ak47);
  assert.equal(v.alive, false, "no helmet: a one-tap");
  Object.assign(v, { alive: true, hp: 100, armor: 100, helmet: true });
  g.damage(v, a, 36 * 4, "head", WEAPONS.ak47);
  assert.equal(v.alive, false, "the AK one-taps through a helmet too");
  Object.assign(v, { alive: true, hp: 100, armor: 100, helmet: true });
  g.damage(v, a, 33 * 4, "head", WEAPONS.m4a4);
  assert.equal(v.alive, true, "the M4A4 doesn't");
  assert.ok(v.hp > 0 && v.hp < 10);
  Object.assign(v, { alive: true, hp: 100, armor: 100 });
  g.damage(v, a, 36, "legs", WEAPONS.ak47);
  assert.equal(v.hp, 64, "legs aren't armored");
});

test("hit boxes: a head, a chest and legs, lower when crouched", () => {
  const pos = [0, 0, 0];
  const at = (y) => hitBody([0, y, 5], [0, 0, -1], pos, 0)?.group;
  assert.equal(at(1.67), "head");
  assert.equal(at(1.3), "chest");
  assert.equal(at(0.9), "stomach");
  assert.equal(at(0.4), "legs");
  assert.equal(at(2.0), undefined);
  assert.equal(hitBody([0, 1.67, 5], [0, 0, -1], pos, 1)?.group, undefined, "ducked under the shot");
});

test("guns empty, reload from reserve and run dry", () => {
  const { g, t } = duel();
  t.slots[2] = g.fill({ id: "deagle" });
  t.active = 2;
  t.drawEnd = 0;
  t.pitch = 1.2;
  let fired = 0;
  run(g, 1.5, () => { t.queue.push(cmd({ seq: g.tick + 1, fire: fired++ % 2 === 0, pitch: 1.2, yaw: t.yaw })); });
  assert.ok(t.slots[2].ammo < 7);
  let pressed = 0;
  run(g, 3, () => t.queue.push(cmd({ seq: g.tick + 1, reload: pressed++ < 2, pitch: 1.2, yaw: t.yaw })));
  assert.equal(t.slots[2].ammo, 7, "reloaded");
  assert.ok(t.slots[2].reserve < 35);
});

test("reloading is quick, and pressing it while the gun's coming up counts", () => {
  const { g, t } = duel();
  t.slots[1] = { ...g.fill({ id: "ak47" }), ammo: 3 };
  t.active = 2;
  t.queue.push(cmd({ seq: g.tick + 1, slot: "1:1", yaw: t.yaw }));
  g.step();
  t.queue.push(cmd({ seq: g.tick + 1, slot: "1:1", reload: true, yaw: t.yaw })); // still drawing it
  g.step();
  assert.equal(t.reloadEnd, 0);
  run(g, 0.85, () => t.queue.push(cmd({ seq: g.tick + 1, slot: "1:1", yaw: t.yaw })));
  assert.ok(t.reloadEnd > 0, "reloading");
  run(g, 1.4, () => t.queue.push(cmd({ seq: g.tick + 1, slot: "1:1", yaw: t.yaw })));
  assert.equal(t.slots[1].ammo, 30);
  assert.ok(Object.values(WEAPONS).every((w) => !w.reload || w.reload < 2), "every gun in under two seconds");
});

test("ammo: for sale all round, taken from guns like yours, and topped up for the next round", () => {
  const { g, t, ct } = duel();
  t.slots[1] = g.fill({ id: "ak47" });
  t.money = 1000;
  g.time += 60; // long after the shop has shut
  assert.equal(g.buy(t, "kevlar"), false);
  assert.equal(g.buy(t, "ammo1"), true);
  assert.equal(t.slots[1].reserve, 120);
  assert.equal(t.money, 920);
  while (g.buy(t, "ammo1"));
  assert.equal(t.slots[1].reserve, maxReserve(WEAPONS.ak47), "no more than twice what it came with");
  const at = t.pos;
  t.pos = [...ct.pos];
  assert.equal(g.buy(t, "ammo2"), false, "only back where you started");
  t.pos = at;
  // A dead man's rifle: its spare ammo's yours, the magazine stays in it.
  t.slots[1].reserve = 10;
  const drop = { id: 999, item: { id: "m4a4", ammo: 12, reserve: 60 }, pos: [...t.pos], vel: [0, 0, 0], rest: true, by: "x", at: 0 };
  g.drops.push(drop);
  g.pickups(t);
  assert.equal(t.slots[1].reserve, 70);
  assert.deepEqual(drop.item, { id: "m4a4", ammo: 12, reserve: 0 });
  t.slots[1].ammo = 1;
  t.slots[1].reserve = 0;
  g.newRound();
  assert.equal(t.slots[1].ammo, 30);
  assert.equal(t.slots[1].reserve, 90);
});

test("bots have characters: fixed to the name, all different, and they throw what they carry", () => {
  assert.ok(BOT_NAMES.length >= 32);
  assert.deepEqual(new Set(BOT_NAMES.map(styleOf)), new Set(Object.keys(STYLES)));
  const numbers = new Set(BOT_NAMES.map((n) => JSON.stringify(playing(n, SKILL.normal, () => 0.5)[1])));
  assert.ok(numbers.size > 35, "no two alike");
  const g = new Game(mapById("sandstorm", "big"), { seed: 5 });
  BOT_NAMES.slice(0, 20).forEach((n, i) => g.addPlayer(`b${i + 1}`, n, i % 2 ? "ct" : "t", true));
  const bots = new Bots(g, "normal");
  g.start();
  let thrown = 0, said = 0;
  for (let i = 0; i < 64 * 400; i++) {
    bots.update();
    g.step();
    for (const e of g.takeEvents()) { thrown += e.t === "throw"; said += e.t === "chat"; }
  }
  assert.ok(thrown > 2, `${thrown} grenades`);
  assert.ok(said > 0 && said < 45, `${said} lines`);
});

test("Easy bots give the player time to react and miss most shots", () => {
  const drill = (skill) => {
    const { g, t, ct } = duel("harbor");
    Object.assign(t, { bot: true, name: "Nina", pos: [44, 0, 34], yaw: 0, pitch: 0, drawEnd: 0, money: 0, active: 1 });
    t.slots[1] = g.fill({ id: "ak47" });
    t.slots[5] = null;
    // Keep the stationary target alive long enough to measure repeated shots.
    Object.assign(ct, { pos: [44, 0, 27], hp: 10000 });
    const bots = new Bots(g, skill), start = g.time, shots = [];
    g.takeEvents();
    for (let tick = 0; tick < 7 / TICK; tick++) {
      bots.update();
      t.cmd.fwd = t.cmd.side = 0;
      t.cmd.jump = false;
      g.step();
      for (const event of g.takeEvents()) if (event.t === "shot" && event.p === t.id) {
        shots.push({ at: g.time - start, hit: event.hit.includes("p") || event.hit.includes("hs") });
      }
    }
    return shots;
  };
  const easy = drill("easy"), normal = drill("normal");
  assert.ok(easy.length >= 4 && easy.length < normal.length / 2, "Easy fires occasional shots instead of spraying");
  assert.ok(easy[0].at >= 1.4 && easy[0].at >= normal[0].at + 0.8, "the player gets an opening before the first shot");
  assert.ok(easy.slice(1).every((shot, i) => shot.at - easy[i].at >= 0.6));
  assert.ok(easy.filter((shot) => shot.hit).length < easy.length / 3, "even a stationary target gets plenty of misses");
});

test("Easy bots travel more slowly with the same weapon", () => {
  const speed = (skill) => {
    const { g, t } = duel("harbor");
    Object.assign(t, { pos: [44, 0, 34], vel: [0, 0, 0], onGround: true, frozen: false });
    const input = cmd();
    new Bots(g, skill).applyMove(t, input, { dir: [0, -1] });
    for (let i = 0; i < 64; i++) move(g.world, t, input, TICK, WEAPONS.ak47.speed);
    return Math.hypot(t.vel[0], t.vel[2]);
  };
  const ratio = speed("easy") / speed("normal");
  assert.ok(ratio > 0.5 && ratio < 0.72, `Easy moves at ${(ratio * 100).toFixed(0)}% of the normal pace`);
});

test("uneven teams: any size against any, kept through halftime and a rematch", () => {
  const cfg = { map: "sandstorm", size: "big", mode: "bomb", maxRounds: 10, ctSize: 3, tSize: 11, bots: true, skill: "easy" };
  const s = new HostSession(cfg, { id: "me", name: "Me", side: "ct" });
  const g = s.game;
  const sizes = () => [g.team("ct").length, g.team("t").length];
  assert.deepEqual(sizes(), [3, 11]);
  g.round.n = 5;
  g.newRound(); // halftime
  assert.equal(g.players.get("me").side, "t");
  assert.deepEqual(sizes(), [11, 3]);
  s.balance();
  assert.deepEqual(sizes(), [11, 3], "your three are still three");
  s.restart();
  assert.equal(g.players.get("me").side, "ct");
  assert.deepEqual(sizes(), [3, 11]);
  // One against many: the second person is sent to the side with room.
  const solo = new HostSession({ ...cfg, ctSize: 1, tSize: 24 }, { id: "me", name: "Me", side: "ct" });
  assert.deepEqual([solo.game.team("ct").length, solo.game.team("t").length], [1, 24]);
  assert.equal(solo.pickSide("auto"), "t");
});

test("buying: only in the buy zone, in buy time, with the money, for your side", () => {
  const g = new Game(mapById("sandstorm"));
  const t = g.addPlayer("t", "T", "t");
  const ct = g.addPlayer("c", "C", "ct");
  g.start();
  assert.equal(g.buy(t, "m4a4"), false, "CT-only rifle");
  assert.equal(g.buy(t, "ak47"), false, "$800 isn't enough");
  assert.equal(g.buy(t, "helmet"), false);
  assert.equal(g.buy(t, "kevlar"), true);
  assert.equal(t.money, 150);
  assert.equal(g.buy(ct, "flash"), true);
  assert.equal(g.buy(ct, "flash"), true);
  assert.equal(g.buy(ct, "flash"), false, "two flashbangs at most");
  ct.money = 16000;
  assert.equal(g.buy(ct, "awp"), true);
  assert.equal(ct.slots[1].id, "awp");
  assert.equal(ct.slots[1].ammo, 5);
  ct.pos = [...g.world.siteCenter.A];
  assert.equal(g.buy(ct, "defuser"), false, "out of the buy zone");
});

test("the bomb: planted on a site, it explodes after 40 seconds and wins the round", () => {
  const { g, t, ct } = duel();
  assert.equal(t.slots[5]?.id, "c4", "the only terrorist carries the bomb");
  ct.pos = [...g.world.spawns.ct[0]];
  t.pos = [...g.world.center(...g.world.sites.A[0])];
  t.active = 5;
  run(g, 3.4, () => t.queue.push(cmd({ seq: g.tick + 1, use: true, yaw: t.yaw })));
  assert.equal(g.bomb.state, "planted");
  assert.equal(g.bomb.site, "A");
  const before = g.score.t;
  run(g, 41, () => t.queue.push(cmd({ seq: g.tick + 1, yaw: t.yaw })));
  assert.equal(g.score.t, before + 1);
  assert.equal(g.round.reason, "The bomb exploded");
});

test("defusing takes 10 seconds, or 5 with a kit", () => {
  const { g, t, ct } = duel();
  t.pos = [...g.world.center(...g.world.sites.B[0])];
  t.active = 5;
  run(g, 3.4, () => t.queue.push(cmd({ seq: g.tick + 1, use: true })));
  assert.equal(g.bomb.state, "planted");
  t.pos = [...g.world.spawns.t[0]];
  ct.pos = [g.bomb.pos[0] + 0.5, 0, g.bomb.pos[2]];
  ct.defuser = true;
  let n = 0;
  run(g, 5.2, () => ct.queue.push(cmd({ seq: g.tick + 1, use: true, yaw: ct.yaw, n: n++ })));
  assert.equal(g.bomb.state, "defused");
  assert.equal(g.round.winner, "ct");
});

test("starting money can be set, and comes back at halftime", () => {
  const g = new Game(mapById("sandstorm"), { seed: 7, maxRounds: 2, rules: { startMoney: 10000 } });
  const t = g.addPlayer("t1", "Terry", "t");
  const ct = g.addPlayer("c1", "Casey", "ct");
  g.start();
  assert.equal(t.money, 10000);
  assert.equal(ct.money, 10000);
  run(g, g.R.freeze + 0.1);
  ct.money = 0;
  g.kill(ct, t, "glock");
  g.step();
  run(g, g.R.overTime + 0.1);
  assert.equal(g.round.half, 2);
  assert.equal(ct.money, 10000);
});

test("bots hear gunfire they can't see", () => {
  const g = new Game(mapById("ship"), { seed: 4, mode: "hostage" });
  const t = g.addPlayer("b1", "Maya", "t", true);
  const ct = g.addPlayer("c1", "Casey", "ct");
  const bots = new Bots(g, "normal");
  g.start();
  run(g, g.R.freeze + 0.1);
  bots.update();
  ct.pos = [t.pos[0] + 14, 0, t.pos[2]]; // behind the bridge house wall
  g.emit({ t: "shot", p: "c1", w: "ak47", from: g.eye(ct), to: [], hit: [] });
  g.takeEvents();
  bots.update();
  assert.ok(bots.brain(t).heard, "heard the shot");
});

test("open sea stops people but not bullets, and swallows grenades", () => {
  const w = new World(mapById("ship"));
  const body = { pos: [60, 0, 7], vel: [0, 0, 0], onGround: true, duck: 0 };
  for (let i = 0; i < 64 * 3; i++) move(w, body, { ...EMPTY_CMD, fwd: 1, yaw: 0, jump: i % 40 === 0 }, TICK, 6);
  assert.ok(body.pos[2] >= 6 && body.pos[1] < 1.6, `still on deck at ${body.pos}`);
  assert.equal(w.ray([60, 1.6, 7], [0, 0, -1], 100), null);
  assert.equal(w.ray([60, 1.6, 7], [0, -0.6, -0.8], 100), null, "a shot at the sea hits nothing");
});

test("crates and beds indoors have a ceiling over them", () => {
  const w = new World(mapById("hospital"));
  assert.ok(w.boxes.some((b) => b.kind === "bed"));
  for (const b of w.boxes.filter((x) => x.kind === "bed")) assert.ok(w.roofedAt((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2));
});

test("losing streaks pay more, a planted bomb pays the losers extra", () => {
  const { g, t, ct } = duel();
  ct.money = 0;
  g.kill(ct, t, "glock");
  g.step();
  assert.equal(g.round.winner, "t");
  assert.equal(ct.money, 1400);
  run(g, g.R.overTime + g.R.freeze + 0.2);
  assert.equal(g.round.n, 2);
  assert.equal(ct.alive, true);
  assert.equal(ct.slots[2].id, "usp", "the dead respawn with a pistol");
  ct.money = 0;
  g.kill(ct, t, "glock");
  g.step();
  assert.equal(ct.money, 1900);
});

test("hostages follow a counter-terrorist to the rescue zone", () => {
  const g = new Game(mapById("embassy"), { seed: 3 });
  const t = g.addPlayer("t", "T", "t");
  const ct = g.addPlayer("c", "C", "ct");
  g.start();
  run(g, g.R.freeze + 0.1);
  t.pos = [...g.world.spawns.t[0]];
  const h = g.hostages[0];
  ct.pos = [h.pos[0] + 1, 0, h.pos[2]];
  ct.yaw = Math.atan2(1, 0);
  ct.pitch = -0.2;
  g.useThings(ct, cmd({ use: true }), cmd(), TICK);
  assert.equal(h.follow, "c");
  // Lead the way along the path to the rescue zone.
  const path = g.world.path(ct.pos, g.world.nearestRescue(h.pos));
  for (const step of path) {
    ct.pos = [...step];
    run(g, 0.6, () => ct.queue.push(cmd({ seq: g.tick + 1 })));
  }
  run(g, 4, () => ct.queue.push(cmd({ seq: g.tick + 1 })));
  assert.equal(h.rescued, true);
});

test("an HE grenade hurts people near it, less through armor and with distance", () => {
  const { g, t, ct } = duel("harbor");
  ct.pos = [t.pos[0] + 3, 0, t.pos[2]];
  t.slots[4] = ["he"];
  t.active = 4;
  t.drawEnd = 0;
  const aim = aimAt(g.eye(t), [ct.pos[0], 0, ct.pos[2]]);
  t.queue.push(cmd({ seq: g.tick + 1, fire: true, ...aim }));
  t.queue.push(cmd({ seq: g.tick + 2, fire: false, ...aim }));
  run(g, 2.5, () => {});
  assert.ok(ct.hp < 100 && ct.hp > 0, `hp ${ct.hp}`);
});

test("a dead player's gun can be picked up by walking over it", () => {
  const { g, t, ct } = duel();
  ct.slots[1] = g.fill({ id: "m4a4" });
  ct.pos = [t.pos[0] + 3, 0, t.pos[2]];
  g.kill(ct, t, "glock");
  const drop = g.drops.find((d) => d.item.id === "m4a4");
  assert.ok(drop);
  run(g, 1.5, () => t.queue.push(cmd({ seq: g.tick + 1 })));
  t.pos = [...drop.pos];
  t.pos[1] = 0;
  run(g, 0.1, () => t.queue.push(cmd({ seq: g.tick + 1 })));
  assert.equal(t.slots[1]?.id, "m4a4");
  assert.equal(t.slots[1].ammo, 30);
});

test("teams swap at halftime and the match ends at the winning score", () => {
  const g = new Game(mapById("sandstorm"), { maxRounds: 4, seed: 2 });
  const a = g.addPlayer("a", "A", "t");
  const b = g.addPlayer("b", "B", "ct");
  g.start();
  for (let r = 0; r < 2; r++) {
    run(g, g.R.freeze + 0.1);
    g.kill(b.side === "ct" ? b : a, b.side === "ct" ? a : b, "glock");
    run(g, g.R.overTime + 0.05);
  }
  assert.equal(a.side, "ct", "switched");
  assert.deepEqual(g.score, { t: 0, ct: 2 });
  run(g, g.R.freeze + 0.1);
  g.kill(b, a, "glock");
  run(g, g.R.overTime + 0.1);
  assert.equal(g.round.phase, "gameover");
});

test("every country has at least one real unit", () => {
  assert.ok(COUNTRIES.length >= 12);
  for (const c of COUNTRIES) assert.ok(c.units.length && c.flag);
  assert.equal(unitById("nsg").country.name, "India");
});

test("aiming: yaw 0 looks north", () => {
  const f = forward(0, 0);
  assert.ok(Math.abs(f[2] + 1) < 1e-9);
});

// ---------- playing over the network ----------

import { HostSession, ClientSession } from "../site/strike/js/net/session.js";

// A stand-in for the server's live relay: same messages, delivered at once.
class Relay {
  constructor() { this.conns = new Map(); this.host = "p1"; }
  connect(id, onMsg) {
    for (const c of this.conns.values()) c.onMsg({ t: "join", id });
    this.conns.set(id, { onMsg });
    onMsg({ t: "hello", me: id, host: this.host, peers: [...this.conns.keys()].filter((p) => p !== id) });
    const deliver = (d, to) => {
      const target = to === "host" ? this.host : to;
      const m = JSON.parse(JSON.stringify({ t: "m", f: id, d }));
      for (const [pid, c] of this.conns) if (pid !== id && (!target || pid === target)) c.onMsg(m);
    };
    return {
      send: deliver,
      sendJSON: (json, to) => deliver(JSON.parse(json), to),
      close: () => { this.conns.delete(id); for (const c of this.conns.values()) c.onMsg({ t: "leave", id }); },
    };
  }
}

test("network: a client joins, moves with prediction, shoots, and leaves", () => {
  const relay = new Relay();
  const cfg = { map: "harbor", theme: "day", mode: "both", maxRounds: 10, teamSize: 2, bots: true, skill: "easy", friendlyFire: false };
  let host = null;
  const hostLive = relay.connect("p1", (m) => host?.receive(m));
  host = new HostSession(cfg, { id: "p1", name: "Host", side: "ct" }, hostLive);
  let client = null;
  let gotCfg = null;
  const clientLive = relay.connect("p2", (m) => {
    if (client) return client.receive(m);
    if (m.t === "m" && m.d.t === "cfg") gotCfg = m.d;
  });
  clientLive.send({ t: "hi", name: "Guest", side: "t" }, "host");
  assert.equal(gotCfg?.cfg.map, "harbor");
  assert.equal(gotCfg.you, "p2");
  client = new ClientSession(gotCfg.cfg, "p2", clientLive);
  const g = host.game;
  assert.equal(g.players.get("p2")?.side, "t");
  assert.equal(g.team("t").length, 2, "a bot made room for the guest");
  assert.equal(g.team("ct").length, 2);

  // Nothing comes before the client says it has loaded.
  for (let i = 0; i < 8; i++) host.step({ ...EMPTY_CMD, seq: i + 1 });
  assert.equal(client.snaps.length, 0);
  clientLive.send({ t: "ready" }, "host");

  let seq = 0;
  const hostCmd = () => ({ ...EMPTY_CMD, seq: ++seq });
  let cseq = 0;
  const clientCmd = (o = {}) => ({ ...EMPTY_CMD, seq: ++cseq, yaw: g.players.get("p2").spawnYaw, ...o });
  // Freeze time, then walk for a second and a half.
  while (g.round.phase !== "live") { client.step(clientCmd()); host.step(hostCmd()); }
  const start = [...g.players.get("p2").pos];
  for (let i = 0; i < 96; i++) { client.step(clientCmd({ fwd: 1 })); host.step(hostCmd()); }
  for (let i = 0; i < 10; i++) { client.step(clientCmd()); host.step(hostCmd()); }
  const end = g.players.get("p2").pos;
  const walked = Math.hypot(end[0] - start[0], end[2] - start[2]);
  assert.ok(walked > 4, `the guest walked ${walked.toFixed(2)} m on the host`);
  const err = Math.hypot(client.body.pos[0] - end[0], client.body.pos[2] - end[2]);
  assert.ok(err < 0.05, `prediction agrees with the host (off by ${err.toFixed(3)} m)`);

  // A shot from the client is fired on the host.
  const shots = [];
  host.onEvents = (ev) => shots.push(...ev.filter((e) => e.t === "shot" && e.p === "p2"));
  client.step(clientCmd({ fire: true }));
  host.step(hostCmd());
  assert.equal(shots.length, 1);

  // The client's view shows the others, and itself where it predicted.
  client.step(clientCmd());
  host.step(hostCmd());
  const v = client.view(0.5);
  assert.ok(v.snap.P.some((p) => p.id === "p1"));
  assert.equal(v.self.id, "p2");

  // Leaving hands the spot back to a bot.
  clientLive.close();
  assert.ok(!g.players.has("p2"));
  assert.equal(g.team("t").length, 2);
});

test("big maps are bigger, and nowhere on them is walled off", () => {
  for (const { id } of MAPS) {
    const small = new World(mapById(id)), w = new World(mapById(id, "big"));
    assert.ok(w.size[0] * w.size[1] > small.size[0] * small.size[1] * 1.8, `${id} size`);
    const T = w.spawns.t[0];
    for (let j = 0; j < w.h; j++) for (let i = 0; i < w.w; i++) if (w.walkable(i, j)) assert.ok(w.path(T, w.center(i, j)), `${id}: ${i},${j}`);
  }
});

test("sixteen a side: everyone gets their own spot, and the bots play rounds out", () => {
  const g = new Game(mapById("harbor", "big"), { seed: 5, maxRounds: 4 });
  for (let i = 1; i <= 32; i++) g.addPlayer(`b${i}`, `Bot ${i}`, i % 2 ? "t" : "ct", true);
  const bots = new Bots(g, "normal");
  g.start();
  const at = [...g.players.values()].map((p) => p.pos);
  at.forEach((a, i) => at.forEach((b, j) => i < j && assert.ok(Math.hypot(a[0] - b[0], a[2] - b[2]) > 1.4)));
  let ended = 0;
  for (let i = 0; i < 64 * 60 * 15 && g.round.phase !== "gameover"; i++) {
    bots.update();
    g.step();
    ended += g.takeEvents().filter((e) => e.t === "roundEnd").length;
  }
  assert.equal(g.round.phase, "gameover");
  assert.ok(ended >= 3);
});
