// Plays computer-only games and prints the averages next to real NBA ones: node balance.mjs [games] [minutes] [league.json]
import fs from "node:fs";
import { Game, STEP } from "../../site/hoops/sim/game.js";

const games = +(process.argv[2] ?? 40), minutes = +(process.argv[3] ?? 12);
const { teams } = JSON.parse(fs.readFileSync(process.argv[4] ?? new URL("../../site/hoops/data/made-up.json", import.meta.url), "utf8"));
const sum = {}, kinds = {}, faults = {};
let stuck = 0, strong = 0, decided = 0, over = 0;
const began = performance.now();
for (let n = 0; n < games; n++) {
  const a = teams[(n * 7) % 30], b = teams[(n * 11 + 3) % 30];
  if (a === b) continue;
  const g = new Game({ teams: [a, b], seed: n + 1, minutes });
  let steps = 0, since = 0, last = g.clock;
  while (g.phase !== "final" && steps++ < 60 * 60 * minutes * 16) {
    g.step();
    if (g.clock !== last) { last = g.clock; since = 0; } else if (++since > 60 * 40) { stuck++; console.log("stuck", n, g.phase, g.ball.state, g.period, g.clock.toFixed(1), g.holder?.data.name); break; }
    for (const e of g.drain()) {
      if (e.type === "release" && e.shot.kind !== "free") { const k = e.shot.kind === "jumper" ? (e.shot.points === 3 ? "three" : "mid") : e.shot.kind; kinds[k] ??= [0, 0, 0]; kinds[k][0]++; kinds[k][1] += e.shot.goes; kinds[k][2] += e.shot.contest; }
      if (e.type === "violation") faults[e.kind] = (faults[e.kind] ?? 0) + 1;
      if (e.type === "ankles" || e.type === "fouledOut" || e.type === "tipped") faults[e.type] = (faults[e.type] ?? 0) + 1;
    }
  }
  if (g.period > 4) over++;
  if (Math.abs(a.rating - b.rating) >= 2) { decided++; strong += (a.rating > b.rating) === (g.score[0] > g.score[1]); }
  for (const s of g.squads) for (const m of s) for (const [k, v] of Object.entries(m.stats)) sum[k] = (sum[k] ?? 0) + v;
}
const per = (k) => (sum[k] / games / 2) * (12 / minutes), pct = (m, a) => ((100 * sum[m]) / sum[a]).toFixed(1);
const REAL = { pts: 114, fga: 89, tpa: 37, fta: 22, reb: 44, oreb: 11, ast: 26, stl: 8, blk: 5, to: 14, pf: 19 };
console.log(`${games} games, ${minutes}-minute quarters, ${((performance.now() - began) / games).toFixed(0)} ms each, stuck ${stuck}, overtime ${over}, better team won ${strong}/${decided}`);
console.log("per team per 48 min:", Object.entries(REAL).map(([k, v]) => `${k} ${per(k).toFixed(1)} (${v})`).join(", "));
console.log(`FG ${pct("fgm", "fga")}% (47)  3P ${pct("tpm", "tpa")}% (36)  FT ${pct("ftm", "fta")}% (78)`);
for (const [k, [n, m, c]] of Object.entries(kinds)) console.log(k.padEnd(6), (n / games / 2 * 12 / minutes).toFixed(1).padStart(5), "a game,", ((100 * m) / n).toFixed(0) + "% in, contest", (c / n).toFixed(2));
console.log("faults per game:", Object.entries(faults).map(([k, v]) => `${k} ${(v / games).toFixed(1)}`).join(", "));
