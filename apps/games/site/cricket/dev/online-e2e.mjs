// Two browsers play an online match against each other through the rooms API:
//   node dev/online-e2e.mjs [outDir]   (serve site/ with a rooms API on URL's host first)
// Checks both devices agree on the score after every ball, including after one reloads mid-match.
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE ?? "playwright-core");

const out = process.argv[2] ?? "/tmp/cricket-online";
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
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push(`[${name} ${m.type()}] ${m.text()}`); });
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
await A.waitForFunction(() => { const s = window.cricket._online.state; return Object.keys(s.sides).length === 2 && s.opts.overs === 0; }, null, { timeout: 15000 });
await sleep(500);
await A.screenshot({ path: `${out}/0-lobby-host.png` });
await B.screenshot({ path: `${out}/0-lobby-guest.png` });
await A.getByText("Start match").click();
await Promise.all([A, B].map((p) => p.waitForFunction(() => window.cricket.match, null, { timeout: 30000 })));
console.log("match started");

const snap = (page) => page.evaluate(() => {
  const m = window.cricket.match;
  if (!m) return null;
  return {
    phase: m.phase, bowl: m.userControlsBowling, bat: m.userBattingNow, aw: m.awaitingUserDelivery, picker: m.awaitingUserBowler,
    bt: m._bt, crease: m._incoming?.timeAtCrease ?? null, rep: !!m._report, run: m.canRun ? m.runOdds : null, runUp: m.runUpProgress, won: m.tossWinnerId === m.cfg.userTeamId,
    net: m.netStatus, sum: m._checksum(), finished: m.phase === 7,
  };
});

const shots = { A: 0, B: 0 };
async function drive(page, tag, stopAt) {
  let bowled = -1, swung = -1, ballNo = 0, lastPhase = -1;
  for (let guard = 0; guard < 20000; guard++) {
    if (stopAt.stop) return;
    const s = await snap(page).catch(() => null);
    if (!s) { await sleep(100); continue; }
    if (s.phase !== lastPhase) {
      if (s.phase === 2) ballNo++;
      lastPhase = s.phase;
      if (s.net && shots[tag] < 4 && (s.phase === 2 || s.phase === 8)) { await page.screenshot({ path: `${out}/${tag}-wait-${shots[tag]++}.png` }); }
    }
    if (s.finished) return;
    if (s.phase === 0 && s.won) { await page.locator(".mh-toss button", { hasText: "Bat" }).click().catch(() => {}); }
    else if (s.picker) { await page.locator(".mh-pick").first().click().catch(() => {}); }
    else if (s.aw && bowled !== ballNo) { bowled = ballNo; await page.keyboard.press("Space"); }
    else if (s.phase === 3 && s.bowl && s.runUp >= 0.8) { await page.keyboard.press("Space"); }
    else if (s.phase === 4 && s.bat && !s.rep && s.crease != null && s.bt >= s.crease - 0.22 && swung !== ballNo) { swung = ballNo; await page.keyboard.press(ballNo % 3 === 0 ? "KeyK" : "Space"); }
    else if (s.run && (s.run === "safe" || ballNo % 4 === 1)) { await page.keyboard.press("KeyR"); await sleep(150); }
    else if (s.phase === 6) { await page.locator(".mh-big.mh-primary", { hasText: "Continue" }).click().catch(() => {}); }
    await sleep(25);
  }
}

// Compare the two devices whenever they're both between balls.
const seen = new Set();
let mismatches = 0;
const stop = { stop: false };
const watcher = (async () => {
  while (!stop.stop) {
    const [a, b] = await Promise.all([snap(A).catch(() => null), snap(B).catch(() => null)]);
    if (a && b && a.sum === b.sum && !seen.has(a.sum)) { seen.add(a.sum); console.log("agree", a.sum); }
    if (a && b && (a.phase === 2 || a.phase === 1) && (b.phase === 2 || b.phase === 1 || b.phase === 8) && a.sum !== b.sum) {
      await sleep(1500);
      const [a2, b2] = await Promise.all([snap(A), snap(B)]);
      if (a2 && b2 && a2.sum !== b2.sum && (a2.phase === 2 || a2.phase === 1) && (b2.phase === 2 || b2.phase === 1)) { mismatches++; console.log("MISMATCH", a2.sum, b2.sum); }
    }
    if (a?.finished && b?.finished) { stop.stop = true; break; }
    await sleep(400);
  }
})();

const reloader = (async () => {
  // Mid first innings, the batter's page reloads (a phone waking up) and must catch up.
  await sleep(25000);
  const batter = (await snap(A))?.bat ? A : B;
  const tag = batter === A ? "A" : "B";
  const before = await snap(batter);
  console.log("reloading", tag, "at", before?.sum);
  await batter.reload();
  await batter.waitForFunction(() => window.cricket?.match, null, { timeout: 30000 }).catch((e) => console.log("rejoin failed", e.message));
  const after = await snap(batter);
  console.log("rejoined", tag, "at", after?.sum, "phase", after?.phase);
  await batter.screenshot({ path: `${out}/rejoined.png` });
  return { batter, tag };
})();

const runA = drive(A, "A", stop);
let runB = drive(B, "B", stop);
const { batter, tag } = await reloader;
// The old driver for the reloaded page keeps working against the new document.
await Promise.race([Promise.all([runA, runB, watcher]), sleep(420000)]);
stop.stop = true;
const [fa, fb] = await Promise.all([snap(A), snap(B)]);
console.log("final", fa?.sum, fb?.sum, "phases", fa?.phase, fb?.phase);
await A.screenshot({ path: `${out}/9-final-A.png` });
await B.screenshot({ path: `${out}/9-final-B.png` });
console.log("log entries", await A.evaluate(() => window.cricket._online?.log.length ?? window.cricket.match?.cfg.online?.log.length), "state bytes", await A.evaluate(() => JSON.stringify(window.cricket.match?.cfg.online?.state ?? {}).length));
console.log("running", await A.evaluate(() => {
  const m = window.cricket.match, shots = m.cfg.online.log.filter((e) => e.k === "shot" || e.type === "shot" || "runs" in e || "runs" in (e.d ?? {}));
  return JSON.stringify({ shots: shots.length, withCalls: shots.filter((e) => (e.runs ?? e.d?.runs)?.length).length, runs: m.s.match.inningsList.map((i) => i.runs), example: shots.find((e) => (e.runs ?? e.d?.runs)?.length) });
}).catch((e) => e.message));
console.log(mismatches ? `${mismatches} MISMATCHES` : "devices agreed throughout");
console.log("---- errors ----\n" + (errors.filter((e) => !e.includes("404")).join("\n") || "none"));
await browser.close();
