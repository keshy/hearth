// Does the ball go where the arrows say? node dev/aim-e2e.mjs   (serve site/ first; URL, PW_CORE as for match-e2e)
// Batting practice against pace and spin; each ball steers with a key pattern and swings on time, then
// reports the intended angle, the shot played, the contact and which side of the screen the ball ended up.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE ?? "playwright-core");

const url = process.env.URL ?? "http://localhost:8767/cricket/";
const balls = +(process.env.BALLS ?? 24);
const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--headless=new", "--ignore-gpu-blocklist", "--enable-gpu"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.log("pageerror", e.message));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const st = () => page.evaluate(() => {
  const m = window.cricket?.match;
  return m ? { phase: m.phase, bt: m._bt, crease: m._incoming?.timeAtCrease ?? null } : null;
});
async function waitFor(pred, timeout = 20000, step = 4) {
  const t0 = Date.now();
  for (;;) { const s = await st(); if (s && pred(s)) return s; if (Date.now() - t0 > timeout) return s; await sleep(step); }
}

await page.goto(url, { waitUntil: "load" });
await page.waitForFunction(() => window.cricket, null, { timeout: 30000 });
await sleep(2000);

async function start(spin) {
  await page.evaluate(async (spin) => {
    const app = window.cricket;
    if (app.match) app.match.exit();
    const { FormatRules } = await import("./sim/rules/FormatRules.js");
    const { PracticeMode } = await import("./game/match/MatchConfig.js");
    const r = app.roster;
    const teams = r.teams ?? [...(r.teamsById?.values?.() ?? [])];
    const home = teams[0], away = teams[1];
    const rules = FormatRules.T20();
    const stadium = (r.stadiums ?? [])[0];
    const cfg = app.makeConfig({ home, away, stadium, rules, pitch: stadium.defaultPitch,
      homeSquad: app.selectionFor(home, rules.maxOverseasInXI), awaySquad: app.selectionFor(away, rules.maxOverseasInXI), userTeamId: home.id, seed: 77 });
    cfg.practice = PracticeMode.Batting;
    const opp = cfg.awaySquad.playingXI.map((id) => r.players.get(id));
    cfg.practiceOpponentId = (spin ? opp.find((p) => p.canBowl && p.bowling.paceKph < 100) : opp.find((p) => p.canBowl && p.bowling.paceKph > 135)).id;
    app.startMatch(cfg);
  }, spin);
  await sleep(1500);
}

// [label, keys, when]: "early" = held from before the run-up and released; "with" = pressed in the same
// instant as the swing key; "before" = pressed 120 ms before the swing and held through it; "after" = a
// quick tap 40 ms after the swing key, as when both are pressed "together" by hand.
const patterns = [
  ["left early", ["ArrowLeft"], "early"], ["right early", ["ArrowRight"], "early"],
  ["left with", ["ArrowLeft"], "with"], ["right with", ["ArrowRight"], "with"],
  ["left before", ["ArrowLeft"], "before"], ["right before", ["ArrowRight"], "before"],
  ["down+left with", ["ArrowDown", "ArrowLeft"], "with"], ["down+right before", ["ArrowDown", "ArrowRight"], "before"],
  ["left after", ["ArrowLeft"], "after"], ["right after", ["ArrowRight"], "after"],
];

const rows = [];
for (const spin of [false, true]) {
  await start(spin);
  for (let i = 0; i < balls / 2; i++) {
    const [label, keys, when] = patterns[i % patterns.length];
    const swingKey = i % 3 === 2 ? "KeyK" : "Space";
    await waitFor((s) => s.phase === 2 || s.phase === 3);
    if (when === "early") { for (const k of keys) await page.keyboard.down(k); await sleep(150); for (const k of keys) await page.keyboard.up(k); }
    await waitFor((s) => s.phase === 4 && s.crease != null, 8000);
    await waitFor((s) => s.bt >= s.crease - 0.2 - (when === "before" ? 0.12 : 0), 5000, 2);
    if (when === "before") { for (const k of keys) await page.keyboard.down(k); await sleep(120); }
    if (when === "with") for (const k of keys) await page.keyboard.down(k);
    await page.keyboard.press(swingKey);
    if (when === "after") { await sleep(40); for (const k of keys) await page.keyboard.down(k); await sleep(50); }
    for (const k of keys) await page.keyboard.up(k);
    await sleep(700);
    const r = await page.evaluate(() => {
      const m = window.cricket.match;
      const rep = m._report;
      if (!rep) return null;
      const sr = rep.shot;
      const striker = m._rigOf(m._ballStriker.id);
      const b = m._ball.position;
      return {
        intentDeg: rep.intent?.directionDeg, lofted: rep.intent?.lofted, shot: sr?.shot?.name, timing: sr?.timing, contact: sr?.contact,
        outDeg: sr?.directionDeg, ballDX: b.x - striker.root.position.x, hand: m._strikerHand, aim: m.batting.aimDeg,
      };
    });
    await waitFor((s) => s.phase === 5, 15000, 30);
    const names = await page.evaluate(async () => {
      const { nameOf } = await import("./sim/core/Enum.js");
      const { TimingGrade, ContactQuality } = await import("./sim/model/Enums.js");
      return { TimingGrade: Object.fromEntries(Object.entries(TimingGrade)), ContactQuality: Object.fromEntries(Object.entries(ContactQuality)) };
    });
    const nm = (e, v) => Object.keys(e).find((k) => e[k] === v) ?? v;
    if (r) {
      // Broadcast camera looks down +Z from behind the bowler, so screen left is Unity -X.
      const screen = Math.abs(r.ballDX) < 2 ? "centre" : r.ballDX < 0 ? "LEFT" : "RIGHT";
      const want = label.includes("left") ? "LEFT" : "RIGHT";
      const okSide = screen === want;
      rows.push({ spin, label, swingKey, ...r, timing: nm(names.TimingGrade, r.timing), contact: nm(names.ContactQuality, r.contact), screen, okSide });
      console.log(`${spin ? "spin" : "pace"} ${label.padEnd(16)} ${swingKey.padEnd(5)} intent ${String(Math.round(r.intentDeg)).padStart(4)} aim ${String(r.aim == null ? "-" : Math.round(r.aim)).padStart(4)} ` +
        `${(r.shot ?? "").padEnd(18)} ${String(nm(names.TimingGrade, r.timing)).padEnd(9)} ${String(nm(names.ContactQuality, r.contact)).padEnd(11)} out ${String(Math.round(r.outDeg)).padStart(4)}  ball ${screen.padEnd(6)} ${okSide ? "ok" : "<<< WRONG"}`);
    }
    await sleep(200);
    await page.keyboard.press("Space");
  }
}
const contacted = rows.filter((r) => r.contact === "Middle");
console.log(`\nmiddled: ${contacted.filter((r) => r.okSide).length}/${contacted.length} went the way the arrows said; all: ${rows.filter((r) => r.okSide).length}/${rows.length}`);
await browser.close();
