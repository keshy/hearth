// Two browsers play a short online match through the rooms API while one player keeps dropping out:
//   node dev/online-rejoin-e2e.mjs [outDir]   (serve site/ with a rooms API on URL's host first)
// 1. "Leave for now" from the pause menu, then "Rejoin the match" from Play a Friend.
// 2. Leaves the room outright (as older versions did on quit), then types the code again: takes the empty seat back.
// 3. Reloads mid-ball.
// Both devices must agree on the score whenever they're both between balls, and the match must finish.
// Pair it with a flaky rooms server (FLAKY=0.12) to check moves survive lost answers and dead polls.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE ?? "playwright-core");

const out = process.argv[2] ?? "/tmp/cricket-rejoin";
const url = process.env.URL ?? "http://localhost:8767/cricket/";
const fs = await import("fs");
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
  args: ["--headless=new", "--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required"],
});
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function player(name) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await ctx.addInitScript((n) => localStorage.setItem("games.profile", JSON.stringify({ name: n, avatar: "🏏" })), name);
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`[${name}] ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`[${name} pageerror] ${e.message}\n${e.stack}`));
  return page;
}

const A = await player("Asha"), B = await player("Ben");
await A.goto(url + "#online");
await A.waitForFunction(() => window.cricket);
await A.getByText("Create a match").click();
await A.waitForSelector(".online-code-big");
const code = await A.textContent(".online-code-big");
console.log("room", code);
await A.evaluate(() => window.cricket._setOnlineOpts({ overs: 0 }));
await B.goto(url + `#online/${code}`);
await B.waitForFunction(() => window.cricket?._online?.room);
await A.waitForFunction(() => { const s = window.cricket._online.state; return Object.keys(s.sides).length === 2 && s.opts.overs === 0; }, null, { timeout: 20000 });
await sleep(500);
await A.getByText("Start match").click();
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.cricket.match, null, { timeout: 30000 })));
console.log("match started");

const snap = (page) => page.evaluate(() => {
  const m = window.cricket?.match;
  if (!m) return null;
  return {
    phase: m.phase, bowl: m.userControlsBowling, bat: m.userBattingNow, aw: m.awaitingUserDelivery, picker: m.awaitingUserBowler,
    bt: m._bt, crease: m._incoming?.timeAtCrease ?? null, rep: !!m._report, run: m.canRun ? m.runOdds : null, runUp: m.runUpProgress, won: m.tossWinnerId === m.cfg.userTeamId,
    net: m.netStatus, sum: m._checksum(), finished: m.phase === 7, paused: m.paused,
  };
});

const hold = { A: false, B: false };
async function drive(page, tag, stop) {
  let bowled = -1, swung = -1, ballNo = 0, lastPhase = -1;
  while (!stop.stop) {
    if (hold[tag]) { await sleep(100); continue; }
    const s = await snap(page).catch(() => null);
    if (!s) { await sleep(150); continue; }
    if (s.phase !== lastPhase) { if (s.phase === 2) ballNo++; lastPhase = s.phase; }
    if (s.finished) { await sleep(300); continue; }
    if (s.phase === 0 && s.won) await page.locator(".mh-toss button", { hasText: "Bat" }).click({ timeout: 500 }).catch(() => {});
    else if (s.picker) await page.locator(".mh-pick").first().click({ timeout: 500 }).catch(() => {});
    else if (s.aw && bowled !== ballNo) { bowled = ballNo; await page.keyboard.press("Space"); }
    else if (s.phase === 3 && s.bowl && s.runUp >= 0.8) await page.keyboard.press("Space");
    else if (s.phase === 4 && s.bat && !s.rep && s.crease != null && s.bt >= s.crease - 0.22 && swung !== ballNo) { swung = ballNo; await page.keyboard.press(ballNo % 3 === 0 ? "KeyK" : "Space"); }
    else if (s.run && (s.run === "safe" || ballNo % 4 === 1)) { await page.keyboard.press("KeyR"); await sleep(150); }
    else if (s.phase === 6) await page.locator(".mh-big.mh-primary", { hasText: "Continue" }).click({ timeout: 500 }).catch(() => {});
    await sleep(25);
  }
}

const seen = new Set();
let mismatches = 0;
const stop = { stop: false };
const watcher = (async () => {
  while (!stop.stop) {
    const [a, b] = await Promise.all([snap(A).catch(() => null), snap(B).catch(() => null)]);
    if (a && b && a.sum === b.sum && !seen.has(a.sum)) { seen.add(a.sum); console.log("agree", a.sum); }
    const between = (s) => s.phase === 2 || s.phase === 1;
    if (a && b && between(a) && between(b) && a.sum !== b.sum) {
      await sleep(2500);
      const [a2, b2] = await Promise.all([snap(A), snap(B)]);
      if (a2 && b2 && a2.sum !== b2.sum && between(a2) && between(b2)) { mismatches++; console.log("MISMATCH", a2.sum, b2.sum); }
    }
    if (a?.finished && b?.finished) { stop.stop = true; break; }
    await sleep(400);
  }
})();

const runA = drive(A, "A", stop), runB = drive(B, "B", stop);
const inMatch = (p) => p.waitForFunction(() => window.cricket?.match && window.cricket.match.phase !== 0, null, { timeout: 40000 }).then(() => true, (e) => { console.log("  not back:", e.message.split("\n")[0]); return false; });
const results = [];

// 1. Leave for now, then rejoin from Play a Friend.
await sleep(14000);
hold.B = true;
await B.keyboard.press("Escape");
await sleep(400);
await B.screenshot({ path: `${out}/1-pause.png` });
await B.getByText(/Leave for now/).click();
await B.waitForFunction(() => !window.cricket.match);
console.log("1. B left for now; A sees:", (await snap(A))?.net);
await sleep(3000);
await B.evaluate(() => window.cricket.openOnline());
await B.getByText("Rejoin the match").waitFor({ timeout: 15000 });
await B.screenshot({ path: `${out}/1-resume-card.png` });
await B.getByText("Rejoin the match").click();
results.push(["leave for now, rejoin", await inMatch(B)]);
await B.screenshot({ path: `${out}/1-rejoined.png` });
hold.B = false;

// 2. Leave the room outright (the old quit), forget the resume record, and type the code.
await sleep(12000);
hold.B = true;
await B.evaluate(async () => {
  const net = window.cricket.match.cfg.online;
  window.cricket.match.exit();
  await net.leave();
  localStorage.removeItem("cricket.online");
});
await sleep(3000);
console.log("2. B left the room; A sees:", (await snap(A))?.net);
await B.reload();
await B.waitForFunction(() => window.cricket);
await B.evaluate(() => window.cricket.openOnline());
await B.getByPlaceholder("ABCD").fill(code);
await B.getByRole("button", { name: "Join", exact: true }).click();
results.push(["left the room, rejoined by code", await inMatch(B)]);
await B.screenshot({ path: `${out}/2-reclaimed.png` });
hold.B = false;

// 3. Reload mid-ball.
await sleep(10000);
await A.reload();
results.push(["reload", await inMatch(A)]);

await Promise.race([Promise.all([runA, runB, watcher]), sleep(900000)]);
stop.stop = true;
const [fa, fb] = await Promise.all([snap(A), snap(B)]);
console.log("final", fa?.sum, fb?.sum, "finished", fa?.finished, fb?.finished);
await A.screenshot({ path: `${out}/9-final-A.png` });
await B.screenshot({ path: `${out}/9-final-B.png` });
const log = await A.evaluate(() => window.cricket.match?.cfg.online?.log ?? []);
const ids = log.map((e) => e.id).filter(Boolean);
console.log("log entries", log.length, "duplicates", ids.length - new Set(ids).size);
for (const [name, ok] of results) console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
console.log("running", await A.evaluate(() => {
  const m = window.cricket.match, shots = m.cfg.online.log.filter((e) => e.k === "shot" || e.type === "shot" || "runs" in e || "runs" in (e.d ?? {}));
  return JSON.stringify({ shots: shots.length, withCalls: shots.filter((e) => (e.runs ?? e.d?.runs)?.length).length, runs: m.s.match.inningsList.map((i) => i.runs), example: shots.find((e) => (e.runs ?? e.d?.runs)?.length) });
}).catch((e) => e.message));
console.log(mismatches ? `${mismatches} MISMATCHES` : "devices agreed throughout");
console.log(fa?.finished && fb?.finished && fa.sum === fb.sum ? "match finished on both, same result" : "MATCH DID NOT FINISH TOGETHER");
console.log("---- errors ----\n" + (errors.filter((e) => !/404|502|Failed to load|ERR_/.test(e)).join("\n") || "none"));
await browser.close();
