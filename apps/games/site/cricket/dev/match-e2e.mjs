// Headless end-to-end drive of the match: node dev/match-e2e.mjs [outDir]
// Needs playwright-core (NODE_PATH or a local install) and Google Chrome; serve site/ on :8767 first.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE ?? "playwright-core");

const out = process.argv[2] ?? "/tmp/cricket-shots";
const url = process.env.URL ?? "http://localhost:8767/cricket/";
const fs = await import("fs");
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  // SwiftShader manages well under 1 fps on the ~2M-triangle stadium, which breaks real-time shot timing; use the GPU.
  args: ["--headless=new", "--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required"],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`[${m.type()}] ${m.text()}`); });
page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}\n${e.stack}`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); console.log("shot", name); };
const state = () => page.evaluate(() => {
  const m = window.cricket?.match;
  if (!m) return null;
  return {
    phase: m.phase, bt: m._bt, crease: m._incoming?.timeAtCrease ?? null, report: !!m._report, mode: m.director.mode,
    banner: m.banner, timing: m.timingFeedback, score: m.score?.score, overs: m.score?.overs, sstate: m.s.state,
    userBat: m.userBattingNow, userBowl: m.userControlsBowling, practice: [m.practiceBalls, m.practiceRuns, m.practiceOuts],
    aim: m.batting.aimDeg, runUp: m.runUpProgress,
  };
});
async function waitFor(pred, timeout = 20000, step = 30) {
  const t0 = Date.now();
  for (;;) {
    const s = await state();
    if (s && pred(s)) return s;
    if (Date.now() - t0 > timeout) return s;
    await sleep(step);
  }
}

await page.goto(url, { waitUntil: "load" });
await page.waitForFunction(() => window.cricket, null, { timeout: 30000 });
await sleep(2500);
await shot("00-menu");

async function start(kind) {
  await page.evaluate(async (kind) => {
    const app = window.cricket;
    if (app.match) app.match.exit();
    const { FormatRules } = await import("./sim/rules/FormatRules.js");
    const { PracticeMode } = await import("./game/match/MatchConfig.js");
    const r = app.roster;
    const teams = r.teams ?? [...(r.teamsById?.values?.() ?? [])];
    const home = teams[0], away = teams[1];
    const rules = FormatRules.T20();
    const stadium = (r.stadiums ?? [])[0];
    const cfg = app.makeConfig({
      home, away, stadium, rules, pitch: stadium.defaultPitch,
      homeSquad: app.selectionFor(home, rules.maxOverseasInXI), awaySquad: app.selectionFor(away, rules.maxOverseasInXI),
      userTeamId: home.id, seed: 4242,
    });
    if (kind === "bat" || kind === "bowl") {
      cfg.practice = kind === "bat" ? PracticeMode.Batting : PracticeMode.Bowling;
      const opp = cfg.awaySquad.playingXI.map((id) => r.players.get(id));
      cfg.practiceOpponentId = (kind === "bat" ? opp.find((p) => p.canBowl && p.bowling.paceKph > 135) ?? opp.find((p) => p.canBowl) : opp[0]).id;
    }
    app.startMatch(cfg);
  }, kind);
}

// ---- Batting practice: steer the aim, hit on time ------------------------------------------------
await start("bat");
await sleep(1500);
await shot("10-bat-preball");
for (let ball = 0; ball < 4; ball++) {
  await waitFor((s) => s.phase === 2 || s.phase === 3); // PreBall / RunUp
  // Steer: hold left (off side from the broadcast cam) for a cover drive on alternate balls, down+right for a lofted on-drive.
  const keys = ball % 2 === 0 ? ["ArrowLeft"] : ["ArrowDown", "ArrowRight"];
  for (const k of keys) await page.keyboard.down(k);
  await sleep(ball % 2 === 0 ? 250 : 180);
  for (const k of keys) await page.keyboard.up(k);
  if (ball === 0) await shot("11-bat-aim-arrow");
  const s = await waitFor((s) => s.phase === 4 && s.crease != null, 8000, 5);
  if (ball === 0) await shot("12-bat-flight");
  // Press so the swing lands near the crease (sim time runs at real time).
  await waitFor((s) => s.bt >= s.crease - 0.22, 5000, 4);
  await page.keyboard.press(ball % 2 === 0 ? "Space" : "KeyK");
  if (ball === 0) { await sleep(700); await shot("13-bat-after-contact"); }
  const o = await waitFor((s) => s.phase === 5, 15000);
  console.log("bat ball", ball, JSON.stringify({ timing: o?.timing, banner: o?.banner, practice: o?.practice, mode: o?.mode }));
  if (ball === 0) await shot("14-bat-outcome");
  await sleep(300);
  await page.keyboard.press("Space");
}
await page.keyboard.down("Tab"); await sleep(200); await shot("15-scorecard"); await page.keyboard.up("Tab");
await page.keyboard.press("Escape"); await sleep(300); await shot("16-pause"); await page.keyboard.press("Escape");

// ---- Bowling practice: delivery choice, marker, release meter ------------------------------------
await start("bowl");
await sleep(1500);
for (let ball = 0; ball < 3; ball++) {
  const p0 = await waitFor((s) => (s.phase === 1 || s.phase === 2) && s.userBowl, 15000);
  if (p0?.phase === 1) {
    if (ball === 0) await shot("19-bowl-picker");
    await page.locator(".mh-pick").last().click();
    await waitFor((s) => s.phase === 2, 10000);
  }
  await page.keyboard.press(`Digit${(ball % 3) + 1}`);
  await page.keyboard.down("KeyW"); await sleep(150); await page.keyboard.up("KeyW");
  if (ball === 0) {
    await shot("20-bowl-bar");
    await page.keyboard.press("KeyH"); await sleep(150); await shot("21-bowl-card"); await page.keyboard.press("KeyH");
    await page.keyboard.press("KeyM"); await sleep(150); await shot("22-bowl-options"); await page.keyboard.press("KeyM");
  }
  await page.keyboard.press("Space");
  await waitFor((s) => s.phase === 3 && s.runUp >= 0.8, 5000, 4);
  if (ball === 0) await shot("23-release-meter");
  await page.keyboard.press("Space");
  await waitFor((s) => s.phase === 4, 5000, 10);
  if (ball === 0) { await sleep(500); await shot("24-bowl-flight"); }
  const o = await waitFor((s) => s.phase === 5, 15000);
  console.log("bowl ball", ball, JSON.stringify({ banner: o?.banner, practice: o?.practice }));
  await page.keyboard.press("Space");
}
// Field editor.
await waitFor((s) => s.phase === 2, 10000);
await page.keyboard.press("KeyF"); await sleep(1200); await shot("25-field-editor");
await page.evaluate(() => window.cricket.match.toggleFieldView()); await sleep(1200); await shot("26-field-ground");
await page.keyboard.press("Escape"); await sleep(300);

// ---- Quick match: toss, AI v user, follow camera -------------------------------------------------
await start("match");
await sleep(1500);
await shot("30-toss");
await page.getByRole("button", { name: "Heads" }).click();
await sleep(400);
const choose = page.getByRole("button", { name: "Bat", exact: true });
if (await choose.isVisible().catch(() => false)) await choose.click();
// Pre-match show: first slide, tap on to the XI, then Space skips to the game.
await waitFor((s) => s.phase === 9, 5000);
await sleep(1200);
await shot("30b-preview-intro");
await page.locator(".mh-pv-next").click();
await sleep(2200);
await shot("30c-preview-xi");
await page.keyboard.press("Space");
await waitFor((s) => s.phase !== 9, 3000);
await sleep(800);
let follow = false;
for (let ball = 0; ball < 8; ball++) {
  const s0 = await waitFor((s) => s.phase === 2 || s.phase === 1, 15000);
  if (s0?.phase === 1 && s0.userBowl) { // pick a bowler
    await shot("31-bowler-picker");
    await page.locator(".mh-pick").first().click();
  }
  await waitFor((s) => s.phase === 2, 10000);
  const st = await state();
  if (st.userBowl) { await page.keyboard.press("Space"); await waitFor((s) => s.runUp >= 0.8, 5000, 4); await page.keyboard.press("Space"); }
  const s = await waitFor((s) => s.phase === 4 && s.crease != null, 8000, 5);
  if (st.userBat) { await waitFor((s) => s.bt >= s.crease - 0.2, 5000, 4); await page.keyboard.press("Space"); }
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    const x = await state();
    if (x.mode === 1 && !follow) { follow = true; await sleep(400); await shot("32-follow-cam"); }
    if (x.phase === 5) break;
    await sleep(50);
  }
  const o = await state();
  if (ball === 0) await shot("33-match-outcome");
  console.log("match ball", ball, JSON.stringify({ banner: o.banner, score: o.score, overs: o.overs, timing: o.timing }));
  await page.keyboard.press("Space");
}
await shot("34-match-later");
await page.evaluate(() => window.cricket.match.simMatch());
await sleep(1500);
await shot("35-finished");

console.log("\n---- console errors/warnings ----");
for (const e of errors) console.log(e);
await browser.close();
