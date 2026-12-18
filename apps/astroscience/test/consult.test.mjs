// The AI jothidar's dossier, remedy choice and prompt. Run: node apps/astroscience/test/consult.test.mjs
import { analyze, analyzeFixed, dashaTimeline } from "../site/js/chart.js";
import { CONSULT_SYSTEM, consultPrompt, dossier, starters } from "../site/js/consult.js";
import { ORDER } from "../site/js/knowledge.js";
import { PARIHARAMS, remedyFocus, saturnTransit } from "../site/js/pariharam.js";
import { CITIES, zonedToUtc } from "../site/js/places.js";
import { EXAMPLES } from "../site/js/profiles.js";
import { reading } from "../site/js/reading.js";

let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${name}${extra ? `  ${extra}` : ""}`);
  if (!ok) failures++;
};
const chennai = CITIES.find((c) => c.name === "Chennai");
const now = Date.UTC(2026, 11, 18, 12);

check("every graha has a pariharam", ORDER.every((g) => PARIHARAMS[g]?.sthalam && PARIHARAMS[g].mantras.length && PARIHARAMS[g].daanam));
check("system prompt fits the platform limit", CONSULT_SYSTEM.length < 24000, `${CONSULT_SYSTEM.length} chars`);

check("sade sati phases", saturnTransit(5, 4).name.includes("first") && saturnTransit(5, 5).name.includes("peak") && saturnTransit(5, 6).name.includes("last"));
check("ashtama sani", saturnTransit(0, 7).name.startsWith("Ashtama"));
check("no sade sati elsewhere", saturnTransit(0, 2).name === null);

// A dated chart.
const ms = zonedToUtc(1990, 6, 15, 9, 30, chennai.tz);
const c = analyze(ms, chennai);
const dasha = dashaTimeline(ms, c.planets.moon.lon);
const r = reading(c, dasha, { name: "Asha", now });
const d = dossier({ chart: c, dasha, reading: r, subject: { name: "Asha", kind: "birth", date: "1990-06-15", time: "09:30", place: chennai }, now });
check("dossier names the chart", d.chart_of === "Asha" && d.birth.place === "Chennai");
check("dossier has all nine grahas", Object.keys(d.planets).length === 9);
check("dossier has twelve houses with reasons", Object.keys(d.houses).length === 12 && d.houses[10].why.length > 0);
check("dossier has the running dasha and bhukti", !!d.dasha.current?.mahadasha.lord && d.dasha.current.bhuktis_in_this_dasha.length === 9);
check("dossier has today's transits", Object.keys(d.gocharam.planets).length === 9 && typeof d.gocharam.saturn === "string");
check("dossier picks the running dasha lord for remedies first", d.remedy_focus[0].because.some((b) => b.includes("mahadasha")));
check("dossier dates are calendar dates", /^\d{4}-\d{2}-\d{2}$/.test(d.dasha.mahadashas[1].from));
const size = JSON.stringify(d).length;
check("dossier leaves room for conversation", size < 16000, `${size} chars`);

// A traditional chart: no birth date, so no transits and ages for the dasha.
const trad = EXAMPLES.find((e) => e.kind === "traditional");
if (trad) {
  const fc = analyzeFixed(trad);
  fc.ms = Date.UTC(-3000, 0, 1);
  const fd = dashaTimeline(fc.ms, fc.planets.moon.lon);
  const fr = reading(fc, fd, { name: trad.name, now: -Infinity });
  const td = dossier({ chart: fc, dasha: fd, reading: fr, subject: { name: trad.name, kind: "traditional" }, now });
  check("traditional chart has no transits or birth", td.gocharam === undefined && td.birth === undefined);
  check("traditional dasha is in ages", td.dasha.mahadashas[0].to.startsWith("age "));
  check("traditional remedies still chosen", Array.isArray(td.remedy_focus));
}

// Remedy focus never repeats a graha and is capped.
const f = remedyFocus(c, r, { saturn: { name: "Ashtama sani" } });
check("remedy focus is unique and short", new Set(f.map((x) => x.graha)).size === f.length && f.length <= 5);
check("transit adds Saturn", f.some((x) => x.graha === "saturn"));

// The prompt keeps the newest turns and stays under the limit.
const history = Array.from({ length: 60 }, (_, i) => ({ role: i % 2 ? "jothidar" : "you", text: `turn ${i} ${"words ".repeat(120)}` }));
const p = consultPrompt(d, history, "Will my career grow?");
check("prompt stays under 32 KB", p.length <= 30000, `${p.length} chars`);
check("prompt keeps the newest turn and the question", p.includes("turn 59") && p.endsWith("Will my career grow?"));
check("prompt drops the oldest turns", !p.includes("turn 0 "));
check("first question is marked", consultPrompt(d, [], "Hi").includes("first question"));

check("starters mention the running dasha", starters(c, r).some((s) => s.includes("dasha")));

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log("\nall passed");
