// Turning a plan into a trip sheet once its dates are locked: airports, a
// place to sleep every night, a dated plan for each day and a checklist with
// deadlines. Like js/planner.js, nothing from the model is used unchecked.

import { addDays, daysBetween, isDate } from "./calendar.js";
import { MAX_TRIP, emptyBooked } from "./lock.js";
import { aboutUs } from "./planner.js";

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const whole = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? n : 0; };

export const SHEET_STAGES = [["\"stays\"", "Choosing where you'll sleep each night…"], ["\"days\"", "Laying out each day…"], ["\"tasks\"", "Working out what to do by when…"]];
export function sheetStage(text) {
  let at = "Finding the best airports…";
  for (const [key, label] of SHEET_STAGES) if (text.includes(key)) at = label;
  return at;
}

export function sheetAsk({ place, settings, today }) {
  const { plan, trip, asks = [] } = place;
  const wrote = settings.taste?.at ? new Date(settings.taste.at).toISOString().slice(0, 10) : today;
  return {
    system: `You are a careful travel agent. One family has settled on a trip and its dates, and you turn their plan into a trip sheet they can book from and follow.

About the family (they wrote this on ${wrote}, so ages given then may have gone up by the time they travel):
${aboutUs(settings)}

Today is ${today}. Use Google Search for airports, opening days, tickets that sell out, entry rules and health advice.

Rules:
- They leave home on ${trip.start} and are back home on ${trip.end}. Everything fits inside those dates.
- "from": the airports near their home worth comparing, best first, at most 3. "to": the airport nearest the place, or at most 2 if it doesn't matter to the trip which one they land at. Three-letter codes only. We price one return ticket all the way from home to there, so never give a city where they'd change planes, and don't plan a night or a separate flight on the way unless no single ticket gets there.
- "adults" and "ages": who's going. "ages" has one number for each child under 18, their age on ${trip.start}. If they haven't said, 2 adults and no children.
- "stays" covers every night exactly once, in order. If the flight there arrives the next day, the first "in" is that day. The last "out" is the day they start home: the day before ${trip.end} if the flights home run overnight, otherwise ${trip.end}. Pick from the plan's stays wherever they fit the route, and use as few as the route needs. "title" is the place's name exactly as Google Maps has it, and "area" its town.
- "days" has one entry for each date from ${trip.start} to ${trip.end}: the first and last are mostly travel, days at altitude or after a long flight start gently, and nothing is planned for a day it's closed.
- "tasks" is what must be done before leaving, other than booking the flights and the stays in "stays", which are tracked already: tickets and trains that sell out, passports and visas, health, insurance, telling the school, packing anything unusual. 5 to 9 of them. Each "by" is a real deadline: when tickets go on sale or usually sell out, or how long the thing takes, and never after ${trip.start}. "why" says what happens if it's late, or where to do it.
- Never assume their citizenship. Where a rule depends on it, the task is to check, and says where.
- Plain, specific sentences.

Reply with one JSON object and nothing else, keys in this order:
{"from": [""], "to": [""], "adults": 0, "ages": [0],
 "stays": [{"title": "", "area": "", "in": "YYYY-MM-DD", "out": "YYYY-MM-DD", "why": "short"}],
 "days": [{"date": "YYYY-MM-DD", "title": "", "what": "1-2 sentences"}],
 "tasks": [{"title": "at most 9 words, starting with a verb", "why": "1 sentence", "by": "YYYY-MM-DD"}]}`,
    prompt: `The trip: ${plan.name}, ${plan.country}, ${trip.start} to ${trip.end} (${daysBetween(trip.start, trip.end) + 1} days). Their wish was """${place.ask}""".${asks.length ? `\nThey asked: ${asks.join("; ")}` : ""}
The plan so far, for ${plan.days.ideal} days: ${plan.outline.map((o) => `day ${o.days}: ${o.title}. ${o.what}`).join(" ")}
Things to do: ${plan.todo.map((t) => `${t.title}${t.must ? " (a must)" : ""}`).join("; ")}
Stays they've seen: ${plan.stay.map((s) => `${s.title}, ${s.area}`).join("; ") || "none"}
Book ahead: ${plan.bookAhead || "nothing noted"}
Entry: ${plan.entry || "nothing noted"}`,
    search: true, maxTokens: 16384, temperature: 0.3,
  };
}

const codes = (v, max) => [...new Set(list(v, 8).map((c) => str(c, 40).toUpperCase()).filter((c) => /^[A-Z]{3}$/.test(c)))].slice(0, max);
export const readCodes = (text, max) => codes(String(text || "").split(/[^A-Za-z]+/).filter((c) => c.length === 3), max);
export const readAges = (text) => (String(text || "").match(/\d+/g) || []).map(Number).filter((n) => n <= 17).slice(0, 8);

// cleanSheet checks a trip sheet and carries over what was already booked or
// done if the trip was locked before.
export function cleanSheet(v, { place, settings, today, by = 0, now = Date.now() }) {
  const { start, end } = place.trip, old = place.lock;
  const from = codes(v?.from, 3), to = codes(v?.to, 2);
  const stays = [];
  const wanted = list(v?.stays, 12).map((s) => ({ title: str(s?.title, 120), area: str(s?.area, 120), in: str(s?.in, 10), out: str(s?.out, 10), why: str(s?.why, 300) }))
    .filter((s) => s.title && isDate(s.in) && isDate(s.out)).sort((a, b) => a.in.localeCompare(b.in));
  for (const s of wanted) {
    // No night twice, and none outside the trip.
    const last = stays[stays.length - 1]?.out || start;
    if (s.in < last) s.in = last;
    if (s.out > end) s.out = end;
    if (s.out > s.in && stays.length < 6) stays.push({ id: `s${stays.length + 1}`, ...s });
  }
  const days = [], seen = new Set();
  for (const d of list(v?.days, MAX_TRIP)) {
    const date = str(d?.date, 10), title = str(d?.title, 120);
    if (!isDate(date) || date < start || date > end || seen.has(date) || !title) continue;
    seen.add(date);
    days.push({ date, title, what: str(d?.what, 500) });
  }
  days.sort((a, b) => a.date.localeCompare(b.date));
  const tasks = list(v?.tasks, 14).map((t, i) => {
    const due = isDate(str(t?.by, 10)) ? str(t.by, 10) : addDays(start, -30);
    return { id: `t${i + 1}`, title: str(t?.title, 120), why: str(t?.why, 400), due: due < today ? today : due > start ? start : due, done: false };
  }).filter((t) => t.title);
  // The nights between arriving and leaving all need a bed.
  const gap = stays.some((s, i) => i && s.in > stays[i - 1].out);
  if (!from.length || !to.length || !stays.length || gap || daysBetween(start, stays[0].in) > 2 || daysBetween(stays[stays.length - 1].out, end) > 2 || days.length < 2 || !tasks.length) throw new Error("the trip sheet came back incomplete");

  const lock = {
    at: now, by, currency: settings.currency, start, end, from, to,
    adults: Math.min(9, Math.max(1, whole(v?.adults) || 2)), ages: list(v?.ages, 8).map(whole).filter((n) => n >= 0 && n <= 17),
    stays, tasks, days, booked: emptyBooked(),
  };
  if (old) {
    lock.booked.flights = old.booked?.flights || null;
    for (const s of stays) {
      const was = old.stays.find((o) => o.title.toLowerCase() === s.title.toLowerCase());
      if (was && old.booked?.stays?.[was.id]) lock.booked.stays[s.id] = old.booked.stays[was.id];
    }
    const ticked = new Set(old.tasks.filter((t) => t.done).map((t) => t.title.toLowerCase()));
    for (const t of tasks) t.done = ticked.has(t.title.toLowerCase());
    lock.tasks.push(...old.tasks.filter((t) => t.own).map((t) => ({ ...t, due: t.due > start ? start : t.due })));
  }
  return lock;
}
