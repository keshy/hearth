import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { newSeason, today, finishDay, standings, isOut } from "../site/hoops/season.js";

const { teams } = JSON.parse(fs.readFileSync(new URL("../site/hoops/data/made-up.json", import.meta.url), "utf8"));

test("everyone plays once a day and meets everyone else once in 29 games", () => {
  const s = newSeason(teams, teams[1].id, 29, 4), pairs = new Set();
  for (const day of s.days) {
    assert.equal(day.length, 15);
    assert.equal(new Set(day.flatMap((g) => [g.home, g.away])).size, 30);
    for (const g of day) pairs.add([g.home, g.away].sort().join());
  }
  assert.equal(pairs.size, 435);
});

test("a season runs through the playoffs to one champion", () => {
  for (const games of [14, 29, 58]) {
    let s = newSeason(teams, teams[13].id, games, games);
    for (let i = 0; i < games; i++) { assert.ok(today(s)); finishDay(s, teams, [101, 99]); }
    assert.equal(standings(s, teams).reduce((a, x) => a + x.w, 0), games * 15);
    assert.equal(s.playoffs[0].length, 8);
    s = JSON.parse(JSON.stringify(s));                 // it is saved between games
    for (let i = 0; i < 4; i++) finishDay(s, teams);
    assert.deepEqual(s.playoffs.map((r) => r.length), [8, 4, 2, 1]);
    assert.ok(teams.some((t) => t.id === s.champion));
  }
});

test("my own result is kept, and losing a playoff game ends my run", () => {
  const s = newSeason(teams, teams[20].id, 14, 9);
  while (!s.playoffs) { const g = today(s); finishDay(s, teams, g.home === teams[20].id ? [120, 80] : [80, 120]); }
  const me = standings(s, teams).find((x) => x.id === teams[20].id);
  assert.equal(me.w, 14);
  assert.equal(isOut(s), false);
  const g = today(s); finishDay(s, teams, g.home === teams[20].id ? [80, 120] : [120, 80]);
  assert.equal(isOut(s), true);
  assert.equal(today(s), null);
});
