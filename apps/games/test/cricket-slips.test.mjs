// Edges reach the slips: how often a chance goes there, and who takes it.
import { test } from "node:test";
import assert from "node:assert/strict";

import { BowlingAI } from "../site/cricket/sim/ai/BowlingAI.js";
import { ContactQuality } from "../site/cricket/sim/model/Enums.js";
import { DefaultContent } from "../site/cricket/sim/data/DefaultContent.js";
import { FieldPresets, FieldSetting, FieldPositions } from "../site/cricket/sim/fielding/FieldSetting.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { MatchSession, MatchSetup, SessionState } from "../site/cricket/sim/play/MatchSession.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";

const W = DefaultContent.build();

/** Outside edges off pace, and what became of them, with one field kept all match. */
function edges(field, seeds) {
  const pick = BowlingAI.pickField;
  BowlingAI.pickField = () => field.clone();
  try { return playOut(seeds); } finally { BowlingAI.pickField = pick; }
}

function playOut(seeds) {
  const n = { edges: 0, slip: 0, keeper: 0, dropped: 0 };
  for (let seed = 1; seed <= seeds; seed++) {
    const home = W.team("eng"), away = W.team("ind");
    const s = new MatchSession(new MatchSetup({
      rules: FormatRules.T20(), home, away, players: W.players, pitch: new PitchConditions(), userTeamId: null, seed,
      homeSquad: DefaultContent.pickXI(home, W.players, 4), awaySquad: DefaultContent.pickXI(away, W.players, 4),
    }));
    s.autoToss();
    for (let i = 0; i < 4000 && s.state !== SessionState.Finished; i++) {
      const r = s.simulateBall();
      if (!r?.shot || r.incoming.isSpinner || r.shot.contact !== ContactQuality.OutsideEdge) continue;
      n.edges++;
      if (r.caughtAtSlip) n.slip++;
      if (r.caughtBehind) n.keeper++;
      if (r.fielding?.dropped) n.dropped++;
    }
  }
  return n;
}

test("slips: a slip cordon takes edges off pace, and more slips take more", (t) => {
  const cordon = edges(FieldPresets.paceAttacking(), 15), none = edges(FieldPresets.deathOvers(), 15);
  t.diagnostic(`three slips ${JSON.stringify(cordon)}, no slips ${JSON.stringify(none)}`);
  assert.ok(cordon.edges > 40, "enough edges to judge");
  const rate = cordon.slip / cordon.edges;
  assert.ok(rate > 0.1 && rate < 0.45, `${rate} of edges caught at slip`);
  assert.equal(none.slip, 0, "nobody there, nobody catches it");
  assert.ok(cordon.keeper > 0 && none.keeper > 0, "the keeper still gets his share");
});

test("slips: the attacking field for spin has its slip close in", () => {
  const f = FieldPresets.spinAttacking();
  assert.ok(f.keeperStandingUp && f.spots.some((s) => s.angleDeg > 150 && s.distance < 7));
  assert.equal(FieldPositions.get("slipspin").distance, 4.5);
  assert.ok(f instanceof FieldSetting);
});
