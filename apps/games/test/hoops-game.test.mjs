import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Game, STEP } from "../site/hoops/sim/game.js";
import { COURT, rimAt } from "../site/hoops/sim/court.js";

const { teams } = JSON.parse(fs.readFileSync(new URL("../site/hoops/data/made-up.json", import.meta.url), "utf8"));
const make = (o = {}) => new Game({ teams: [teams[1], teams[13]], seed: 5, minutes: 2, ...o });
const play = (g, until, limit = 200000, inputs) => { const seen = []; for (let i = 0; i < limit && !until(g, seen); i++) { g.step(inputs?.(g) ?? [{}, {}]); seen.push(...g.drain()); } return seen; };
const live = (g) => { play(g, () => g.phase === "live" && g.holder); return g; };

test("there are 30 teams, each able to field a side", () => {
  assert.equal(teams.length, 30);
  assert.equal(new Set(teams.map((t) => t.id)).size, 30);
  assert.equal(teams.filter((t) => t.conference === "E").length, 15);
  for (const t of teams) {
    assert.ok(t.players.length >= 13, t.short);
    for (const p of t.players) {
      assert.ok(p.height > 1.7 && p.height < 2.35, p.name);
      for (const k of ["three", "mid", "finish", "handle", "defence", "rebound"]) assert.ok(p[k] >= 25 && p[k] <= 99, `${p.name} ${k}`);
    }
  }
});

test("a game reaches the end with a winner, and the books balance", () => {
  const g = make(), seen = play(g, () => g.phase === "final");
  assert.equal(g.phase, "final");
  assert.notEqual(g.score[0], g.score[1]);
  for (const t of [0, 1]) {
    const s = (k) => g.squads[t].reduce((a, m) => a + m.stats[k], 0);
    assert.equal(s("pts"), g.score[t]);
    assert.equal((s("fgm") - s("tpm")) * 2 + s("tpm") * 3 + s("ftm"), g.score[t]);
    assert.equal(g.line[t].reduce((a, b) => a + b), g.score[t]);
    assert.ok(s("fgm") <= s("fga") && s("tpm") <= s("tpa") && s("ftm") <= s("fta") && s("ast") <= s("fgm"));
  }
  assert.equal(seen.filter((e) => e.type === "horn" && e.final).length, 1);
});

test("the same seed plays the same game", () => {
  const a = make({ seed: 77 }), b = make({ seed: 77 });
  play(a, () => a.phase === "final"); play(b, () => b.phase === "final");
  assert.deepEqual(a.score, b.score);
  assert.equal(a.time, b.time);
});

test("a shot does what the odds decided", () => {
  let right = 0, all = 0;
  for (let seed = 1; seed < 7; seed++) {
    const g = make({ seed });
    let shot = null;
    play(g, (_, seen) => {
      for (const e of seen.splice(0)) {
        if (e.type === "release") shot = e.shot;
        if (shot && ["score", "miss"].includes(e.type)) { all++; right += shot.goes === (e.type === "score"); shot = null; }
        if (e.type === "block") shot = null;
      }
      return g.phase === "final";
    });
  }
  assert.ok(all > 100);
  assert.ok(right / all > 0.95, `${right} of ${all}`);
});

test("holding the ball too long is a shot clock violation", () => {
  const g = live(make({ humans: [0, 1] }));
  const seen = play(g, (_, s) => s.some((e) => e.type === "violation"), 60 * 40, () => [{ x: g.side(0) * +(g.side(0) * g.players[g.control[0]].p.x < 5) }, { x: g.side(1) * +(g.side(1) * g.players[g.control[1]].p.x < 5) }]);
  assert.equal(seen.find((e) => e.type === "violation").kind, "shot clock");
});

test("staying in your own half is an eight second violation", () => {
  const g = live(make({ humans: [0, 1] }));
  const h = g.holder; h.p.x = -g.side(h.team) * 5; g.crossed = false; g.backcourt = 0;
  const seen = play(g, (_, s) => s.some((e) => e.type === "violation"), 60 * 12);
  assert.equal(seen.find((e) => e.type === "violation").kind, "eight seconds");
});

test("stepping over the sideline gives the ball away", () => {
  const g = live(make({ humans: [0, 1] })), h = g.holder;
  const seen = play(g, (_, s) => s.some((e) => e.type === "violation"), 60 * 8, () => [{ z: 1 }, { z: 1 }]);
  const v = seen.find((e) => e.type === "violation");
  assert.equal(v.kind, "out of bounds");
  play(g, () => g.phase === "inbound");
  assert.equal(g.possession, 1 - h.team);
});

test("a person's release timing decides the shot's quality", () => {
  const at = (hold) => {
    const g = live(make({ humans: [0, 1] })), p = g.holder;
    p.p = { x: g.side(p.team) * 6, z: 0 }; p.v = { x: 0, z: 0 }; g.crossed = true;
    for (const d of g.team(1 - p.team)) d.p = { x: -g.side(p.team) * 10, z: d.slot };
    let shot = null;
    for (let i = 0; i < 90 && !shot; i++) { const i1 = { shoot: i * STEP < hold }; g.step([i1, i1]); shot = g.drain().find((e) => e.type === "release")?.shot; }
    return shot;
  };
  assert.equal(at(0.62).timing, 1);
  assert.ok(at(0.47).timing < 0.7);
  assert.ok(at(0.8).timing < 0.7);
  assert.ok(!at(0.05), "a quick tap is a pump fake");
});

test("a defender's reach has a better chance while the ball is bouncing", () => {
  const reach = (phase, gap, roll) => {
    const g = live(make({ humans: [0, 1] })), handler = g.holder, defender = g.team(1 - handler.team)[0];
    handler.data = { ...handler.data, handle: 75 };
    handler.dribble = true;
    handler.phase = phase;
    handler.act = null;
    defender.data = { ...defender.data, steal: 75 };
    defender.p = { x: handler.p.x + gap, z: handler.p.z };
    defender.act = null;
    defender.stun = 0;
    g.control[defender.team] = defender.id;
    g.rand = () => roll;
    g.drain();
    const result = g.steal(defender);
    return { result, events: g.drain().map((e) => e.type) };
  };
  assert.equal(reach(0.06, 1, 0.09).result, "steal-missed");
  assert.ok(reach(0.5, 1, 0.09).events.includes("steal"));
  assert.equal(reach(0.5, 2, 0.09).result, "steal-far");
  assert.ok(reach(0.5, 1, 0.97).events.includes("foul"));
});

test("a foul on a missed three earns three free throws, and a made basket earns one", () => {
  for (const [made, points, shots] of [[false, 3, 3], [false, 2, 2], [true, 2, 1]]) {
    const g = live(make()), p = g.holder, d = g.team(1 - p.team)[0];
    g.foul(d, p, true, points, made);
    play(g, () => g.phase === "free");
    assert.equal(g.free.shooter.data.name, p.data.name);
    assert.equal(g.free.shots, shots);
    play(g, () => g.phase !== "free" && g.phase !== "between");
    assert.equal(p.stats.fta, shots);
  }
});

test("teams swap ends at half time", () => {
  const g = make(), first = g.side(0);
  play(g, () => g.period === 3);
  assert.equal(g.side(0), -first);
  assert.equal(g.rim(0).x, rimAt(-first).x);
});

test("players stay on the court and never stand inside each other", () => {
  const g = make({ seed: 9 });
  play(g, () => {
    if (g.phase === "live") for (const p of g.players) {
      assert.ok(Number.isFinite(p.p.x + p.p.z + p.h), p.data.name);
      assert.ok(Math.abs(p.p.x) < COURT.halfLength + 1.6 && Math.abs(p.p.z) < COURT.halfWidth + 1.6);
      assert.ok(p.h < 1.4);
    }
    return g.phase === "final";
  });
});

test("scoring, shooting and turnovers look like professional basketball", () => {
  const sum = {}, games = 10;
  for (let n = 0; n < games; n++) {
    const g = new Game({ teams: [teams[n], teams[29 - n]], seed: n + 40, minutes: 6 });
    play(g, () => { g.drain(); return g.phase === "final"; }, 400000);
    for (const s of g.squads) for (const m of s) for (const [k, v] of Object.entries(m.stats)) sum[k] = (sum[k] ?? 0) + v / games;
  }
  const between = (v, a, b, what) => assert.ok(v >= a && v <= b, `${what} was ${v.toFixed(2)}, expected ${a} to ${b}`);
  between(sum.pts, 85, 145, "points per 48 minutes");
  between(sum.fgm / sum.fga, 0.40, 0.53, "field goal percentage");
  between(sum.tpm / sum.tpa, 0.30, 0.42, "three point percentage");
  between(sum.ftm / sum.fta, 0.68, 0.88, "free throw percentage");
  between(sum.to, 8, 20, "turnovers");
  between(sum.reb, 36, 58, "rebounds");
});

test("in practice the ball always comes back and the clock stands still", () => {
  const g = new Game({ teams: [teams[9], teams[1]], seed: 3, minutes: 2, humans: [0], practice: true });
  let shots = 0;
  for (let i = 0; i < 60 * 40; i++) { g.step([{ shoot: i % 240 < 37 }, {}]); shots += g.drain().filter((e) => e.type === "release").length; }
  assert.ok(shots >= 8, `${shots} shots`);
  assert.equal(g.clock, 120);
  assert.equal(g.phase, "live");
});
