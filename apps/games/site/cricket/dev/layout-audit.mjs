// Layout audit across phone, tablet and desktop sizes: node dev/layout-audit.mjs [outDir]
// Screenshots every menu and the main match HUD states, and lists text that spills out of its box,
// buttons off screen, and HUD controls that overlap. SIZES=name:WxH[:m],… (m = touch phone/tablet).
import { createRequire } from "module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_CORE ?? "playwright-core");
const out = process.argv[2] ?? "/tmp/lay";
const url = process.env.URL ?? "http://127.0.0.1:8770/cricket/";
const fs = await import("fs");
fs.mkdirSync(out, { recursive: true });
const sizes = (process.env.SIZES ?? "phoneL:844x390:m,phoneP:390x844:m,tabP:820x1180:m,tabL:1180x820:m,desk:1440x900,small:1024x640").split(",");
const only = process.env.ONLY?.split(",");
const browser = await chromium.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true,
  args: ["--headless=new", "--ignore-gpu-blocklist", "--enable-gpu"] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const audit = () => {
  const bad = [];
  const desc = (e) => `${e.tagName.toLowerCase()}.${[...e.classList].join(".")}"${(e.innerText || e.value || "").replace(/\s+/g, " ").trim().slice(0, 40)}"`;
  const scrollerOf = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p; } return null; };
  for (const e of document.querySelectorAll("body *")) {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || e.closest("[hidden]")) continue;
    if (["CANVAS", "svg", "path", "SCRIPT", "STYLE", "OPTION"].includes(e.tagName)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1 && cs.overflowX === "visible" && cs.textOverflow !== "ellipsis")
      bad.push(`spill  ${desc(e)} content ${e.scrollWidth} > box ${e.clientWidth}`);
    if (e.matches("button, select, input, .mh-pick, a")) {
      const range = document.createRange(); range.selectNodeContents(e);
      const t = range.getBoundingClientRect();
      if (t.width > 0 && (t.left < r.left - 1 || t.right > r.right + 1 || t.top < r.top - 2 || t.bottom > r.bottom + 2))
        bad.push(`btntxt ${desc(e)} text ${Math.round(t.width)}x${Math.round(t.height)} box ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (!scrollerOf(e) && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1 || r.top < -1))
        bad.push(`offscr ${desc(e)} @${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  // Interactive things that overlap each other (HUD crowding).
  const hits = [...document.querySelectorAll(".mh button, .mh .mh-slider, .mh-pick, .mh-bug, .mh-caption, .mh-timing, .mh-over, .mh-bowlhint, .mh-release")].filter((e) => e.getBoundingClientRect().width > 0 && !e.closest("[hidden]") && getComputedStyle(e).visibility !== "hidden");
  for (let i = 0; i < hits.length; i++) for (let j = i + 1; j < hits.length; j++) {
    const a = hits[i].getBoundingClientRect(), b = hits[j].getBoundingClientRect();
    if (hits[i].contains(hits[j]) || hits[j].contains(hits[i])) continue;
    const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    // A panel or the pause menu deliberately sitting over the HUD covers it; that isn't crowding.
    const modal = (e) => e.closest(".mh-panel, .mh-pause");
    const cover = ox > 2 && oy > 2 && document.elementFromPoint((Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2);
    const top = cover && modal(cover);
    if (top && (modal(hits[i]) !== modal(hits[j]) || top !== modal(hits[i]))) continue;
    if (ox > 2 && oy > 2) bad.push(`overlap ${desc(hits[i])} / ${desc(hits[j])}`);
  }
  return [...new Set(bad)];
};

for (const spec of sizes) {
  const [name, dim, mobile] = spec.split(":");
  if (only && !only.includes(name)) continue;
  const [W, H] = dim.split("x").map(Number);
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, isMobile: !!mobile, hasTouch: !!mobile, deviceScaleFactor: mobile ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (n) => { await page.screenshot({ path: `${out}/${name}-${n}.png` }); const b = await page.evaluate(audit); console.log(`[${name}] ${n}${b.length ? "\n   " + b.join("\n   ") : " ok"}`); };
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => window.cricket?.roster, null, { timeout: 30000 });
  await sleep(1500);
  for (const s of ["MainMenu", "QuickMatch", "Practice", "TournamentNew", "Portal", "Settings", "Controls", "Online"]) {
    await page.evaluate(async (s) => { const { AppScreen } = await import("./game/core/AppScreen.js"); window.cricket.current = AppScreen[s]; }, s);
    await sleep(500);
    await shot(`menu-${s}`);
  }
  // Tournament hub: start one from the new-tournament screen's primary button.
  await page.evaluate(async () => { const { AppScreen } = await import("./game/core/AppScreen.js"); window.cricket.current = AppScreen.TournamentNew; });
  await sleep(300);
  await page.locator(".btn-primary").last().click().catch(() => {});
  await sleep(1500);
  await shot("menu-TournamentHub");

  const start = (kind) => page.evaluate(async (kind) => {
    const app = window.cricket;
    if (app.match) app.match.exit();
    const { FormatRules } = await import("./sim/rules/FormatRules.js");
    const { PracticeMode } = await import("./game/match/MatchConfig.js");
    const r = app.roster; const teams = r.teams ?? [...(r.teamsById?.values?.() ?? [])];
    const home = teams[0], away = teams[1]; const rules = FormatRules.T20(); const stadium = (r.stadiums ?? [])[0];
    const cfg = app.makeConfig({ home, away, stadium, rules, pitch: stadium.defaultPitch, homeSquad: app.selectionFor(home, rules.maxOverseasInXI), awaySquad: app.selectionFor(away, rules.maxOverseasInXI), userTeamId: home.id, seed: 4242 });
    if (kind === "bat" || kind === "bowl") {
      cfg.practice = kind === "bat" ? PracticeMode.Batting : PracticeMode.Bowling;
      const opp = cfg.awaySquad.playingXI.map((id) => r.players.get(id));
      cfg.practiceOpponentId = (kind === "bat" ? opp.find((p) => p.canBowl && p.bowling.paceKph > 135) ?? opp.find((p) => p.canBowl) : opp[0]).id;
    }
    app.startMatch(cfg);
  }, kind);
  const st = () => page.evaluate(() => { const m = window.cricket?.match; return m ? { phase: m.phase, userBowl: m.userControlsBowling } : null; });
  const waitFor = async (pred, t = 15000) => { const t0 = Date.now(); for (;;) { const s = await st(); if (s && pred(s)) return s; if (Date.now() - t0 > t) return s; await sleep(50); } };

  await start("match");
  await sleep(1500);
  await shot("match-toss");
  await page.getByRole("button", { name: "Heads" }).click().catch(() => {});
  await sleep(400);
  const bat = page.getByRole("button", { name: "Bat", exact: true });
  if (await bat.isVisible().catch(() => false)) await bat.click();
  if ((await waitFor((s) => s.phase === 9, 4000))?.phase === 9) {
    for (let k = 0; k < 4; k++) {
      await sleep(k === 0 ? 900 : 2300);
      await shot(`preview-${k}`);
      await page.evaluate(() => window.cricket.match.nextPreviewSlide());
    }
  }
  await sleep(1500);
  await shot("match-start");
  await waitFor((s) => s.phase === 4, 20000);
  await shot("match-flight");
  await waitFor((s) => s.phase === 5, 20000);
  await sleep(600);
  await shot("match-outcome");
  await page.evaluate(() => { window.cricket.match.paused = true; });
  await sleep(300);
  await shot("match-pause");
  await page.evaluate(() => { window.cricket.match.paused = false; });

  await start("bowl");
  await sleep(2000);
  const p = await waitFor((s) => (s.phase === 1 || s.phase === 2) && s.userBowl);
  if (p?.phase === 1) { await shot("bowl-picker"); await page.locator(".mh-pick").last().click(); await waitFor((s) => s.phase === 2); }
  await sleep(400);
  await shot("bowl-bar");
  await page.evaluate(() => { window.cricket.match.bowlingOptionsOpen = true; });
  await sleep(300);
  await shot("bowl-options");
  await page.evaluate(() => { const m = window.cricket.match; m.bowlingOptionsOpen = false; m.openFieldEditor(); });
  await sleep(1500);
  await shot("field-editor");
  await page.evaluate(() => window.cricket.match.closeFieldEditor(false));

  await start("bat");
  await sleep(2000);
  await shot("bat-preball");
  // Swing at everything until there are runs to call, then until something earns a replay.
  await page.evaluate(() => { let n = 0; setInterval(() => {
    const m = window.cricket.match;
    if (m?.phase !== 4 || m._report || m._bt < m._incoming.timeAtCrease - 0.13) return;
    const intent = m.batting.swipeIntent(m._bt, m._strikerHand, 0, n % 2 ? -200 : -500, 1, null, null);
    m._resolve(Object.assign(intent, { lofted: n % 2 === 0, directionDeg: [35, -50, 80, -20, 60][n++ % 5] }));
  }, 4); });
  const until = (fn) => page.waitForFunction(fn, null, { timeout: 120000 }).then(() => true, () => false);
  if (await until(() => { const m = window.cricket.match; return m.canCallRuns && m.runOdds === "safe"; })) {
    await page.evaluate(() => window.cricket.match.callRun());
    await sleep(500);
    await shot("bat-running");
  } else console.log(`[${name}] never got a run to call`);
  if (await until(() => window.cricket.match.phase === 10)) { await sleep(400); await shot("replay"); }
  else console.log(`[${name}] never got a replay`);
  if (errors.length) console.log(`[${name}] errors:`, errors.join(" | "));
  await ctx.close();
}
await browser.close();
