import { test } from "node:test";
import assert from "node:assert/strict";

import { MatchPreview } from "../site/cricket/sim/commentary/MatchPreview.js";
import { DefaultContent } from "../site/cricket/sim/data/DefaultContent.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { MatchSession, MatchSetup } from "../site/cricket/sim/play/MatchSession.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";

const World = DefaultContent.build();

function session(rules, homeBats) {
  const h = World.team("eng"), a = World.team("ind");
  const s = new MatchSession(new MatchSetup({
    rules, home: h, away: a,
    homeSquad: DefaultContent.pickXI(h, World.players, rules.maxOverseasInXI),
    awaySquad: DefaultContent.pickXI(a, World.players, rules.maxOverseasInXI),
    players: World.players, pitch: new PitchConditions(), userTeamId: h.id, seed: 7,
  }));
  s.toss(h.id, homeBats);
  return s;
}

const build = (s, seed = 7) => MatchPreview.build({ session: s, stadium: World.stadiums[0], formatName: "T20", night: true, seed });

test("preview: intro, both XIs and the balance, all with commentary", () => {
  const s = session(FormatRules.T20(), false);
  const pv = build(s);
  assert.deepEqual(pv.slides.map((x) => x.kind), ["intro", "team", "team", "balance"]);
  assert.equal(pv.first.team.id, "ind", "home chose to bowl, so the away side bats first");
  assert.equal(pv.tossWinner.id, "eng");
  assert.equal(pv.choseBat, false);
  for (const slide of pv.slides) {
    assert.ok(slide.lines.length >= 2, `${slide.kind} has commentary`);
    for (const l of slide.lines) assert.ok(l.text.length > 10 && !/undefined|NaN|null/.test(l.text), l.text);
  }
  for (const t of [pv.first, pv.second]) {
    assert.equal(t.xi.length, 11);
    assert.deepEqual(t.xi.map((p) => p.order), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    assert.ok(t.xi.filter((p) => p.keeper).length === 1 && t.xi.filter((p) => p.captain).length === 1);
    for (const v of [t.batting, t.attack, t.fielding, t.overall]) assert.ok(v >= 0 && v <= 100, `${v}`);
    assert.ok(t.depthTo >= 1 && t.depthTo <= 11);
  }
  assert.equal(pv.comparison.length, 5);
  assert.ok(pv.favourite == null || (pv.favourite.pct > 50 && pv.favourite.pct < 100));
  assert.match(String(pv.par), /\d/);
});

test("preview: deterministic and leaves the match's random stream alone", () => {
  const a = session(FormatRules.T20(), true), b = session(FormatRules.T20(), true);
  const texts = (pv) => pv.slides.flatMap((x) => x.lines.map((l) => l.text));
  assert.deepEqual(texts(build(a)), texts(build(a)));
  assert.equal(a._rng._state, b._rng._state);
  build(a);
  assert.equal(a._rng._state, b._rng._state);
});

test("preview: Test and ODI formats build too", () => {
  for (const rules of [FormatRules.ODI(), FormatRules.Test()]) {
    const pv = build(session(rules, true));
    assert.equal(pv.slides.length, 4);
    assert.equal(pv.first.team.id, "eng");
  }
});
