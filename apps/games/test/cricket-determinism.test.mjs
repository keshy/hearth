import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// Online matches run the same sim on two devices, often different browsers. Safari and Chrome are
// free to round Math.sin, Math.exp, Math.pow etc. differently in the last bit, so the sim must
// not use them. Play whole matches with those functions nudged by an ulp, as another engine might,
// and require the very same balls.

const sim = fileURLToPath(new URL("../site/cricket/sim/", import.meta.url));

const script = `
if (process.env.NUDGE === "1") {
  for (const k of ["sin", "cos", "tan", "atan", "atan2", "asin", "acos", "exp", "expm1", "log", "log1p", "log2", "log10", "pow", "hypot", "cbrt", "sinh", "cosh", "tanh"]) {
    const f = Math[k];
    Math[k] = (...a) => { const v = f(...a); return Number.isFinite(v) && v !== 0 ? v * (1 + 2 ** -52) : v; };
  }
}
const base = ${JSON.stringify(sim)};
const { DefaultContent } = await import(base + "data/DefaultContent.js");
const { PitchConditions } = await import(base + "physics/PitchConditions.js");
const { MatchSession, MatchSetup, SessionState } = await import(base + "play/MatchSession.js");
const { FormatRules } = await import(base + "rules/FormatRules.js");
const W = DefaultContent.build();
const out = [];
for (const [rules, a, b, seed] of [[FormatRules.T20(), "eng", "ind", 5], [FormatRules.T20(), "aus", "pak", 9], [FormatRules.Test(), "rsa", "nz", 3]]) {
  const h = W.team(a), w = W.team(b);
  const s = new MatchSession(new MatchSetup({
    rules, home: h, away: w,
    homeSquad: DefaultContent.pickXI(h, W.players, rules.maxOverseasInXI), awaySquad: DefaultContent.pickXI(w, W.players, rules.maxOverseasInXI),
    players: W.players, pitch: new PitchConditions(), userTeamId: null, seed,
  }));
  s.autoToss();
  let n = 0;
  while (s.state !== SessionState.Finished && n++ < 4000) {
    const r = s.simulateBall();
    if (r) out.push([r.outcome.completedRuns, r.outcome.isWicket ? 1 : 0, r.shot?.exitVelocity?.x ?? 0, r.fielding?.runsCompleted ?? -1].join(":"));
  }
  out.push(s.match.inningsList.map((i) => i.runs + "/" + i.wickets + "/" + i.legalBalls).join(","));
}
process.stdout.write(JSON.stringify(out));
`;

const play = (nudge) => JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script], {
  env: { ...process.env, NUDGE: nudge ? "1" : "0" }, maxBuffer: 64 << 20,
}).toString());

test("determinism: matches don't depend on the engine's Math rounding", () => {
  const a = play(false), b = play(true);
  assert.ok(a.length > 400, "played whole matches");
  const first = a.findIndex((x, i) => x !== b[i]);
  assert.equal(first, -1, `ball ${first} differs: ${a[first]} vs ${b[first]}`);
  assert.equal(a.length, b.length);
});
