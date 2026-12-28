// What we ask Gemini, and checking what comes back. Nothing from the model is
// used until clean* has checked its shape.

import { isDate } from "./calendar.js";

const str = (v, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// aboutUs is how preferences appear in every prompt: their words first.
export function aboutUs(s) {
  const r = s.taste?.read;
  const out = [`Home (trips start and end here): ${s.home || "not given; say which city you assumed for flights"}`];
  if (s.taste?.text) out.push(`In their own words: """${s.taste.text.slice(0, 6000)}"""`);
  else out.push("They haven't described their preferences yet; plan for two adults who like a comfortable mid-range trip.");
  if (r) for (const [k, label] of Object.entries(TASTE_LABELS)) if (r[k]?.length) out.push(`${label}: ${[].concat(r[k]).join("; ")}`);
  return out.join("\n");
}

// ---------- preferences ----------

export const TASTE_LABELS = {
  travellers: "Who's going", food: "Food", stay: "Where we stay", pace: "Pace",
  loves: "We love", avoid: "We avoid", budget: "Spending style",
};

export function tasteAsk(text) {
  return {
    system: `You read a couple's description of how their family likes to travel and sort it into headings.
Reply with JSON only: {"travellers": [], "food": [], "stay": [], "pace": [], "loves": [], "avoid": [], "budget": []}.
Each is a list of short phrases (at most 8 words each, at most 6 per list) in plain words. Use only what they said or clearly implied; leave a list empty rather than guess.`,
    prompt: text, fast: true, maxTokens: 2048, temperature: 0.1,
  };
}

export function cleanTaste(v) {
  if (!v) return null;
  const out = {};
  for (const k of Object.keys(TASTE_LABELS)) out[k] = [].concat(v[k] ?? []).map((x) => str(x, 90)).filter(Boolean).slice(0, 6);
  return Object.values(out).some((l) => l.length) ? out : null;
}

// ---------- a place's plan ----------

// Shown while a plan is being written, as each part of the reply starts.
export const STAGES = [
  ["\"todo\"", "Finding things you'd love there…"],
  ["\"eat\"", "Looking for food you'd like…"],
  ["\"stay\"", "Choosing where to stay…"],
  ["\"months\"", "Working out the best season…"],
  ["\"outline\"", "Sketching the days…"],
  ["\"budget\"", "Adding up the budget…"],
];
export function stageOf(text) {
  let at = "Reading up on it…";
  for (const [key, label] of STAGES) if (text.includes(key)) at = label;
  return at;
}

// Where to eat and stay: each a single place that can be found on a map.
const PICKS_SHAPE = `"eat": [{"title": "", "area": "", "what": "what to order there and why it suits their food preferences"}],
 "stay": [{"title": "", "area": "", "what": "why it suits them", "night": {"low": 0, "high": 0}, "nights": 0}]`;
const PICKS_RULES = `- Every "eat" is one real restaurant, café, stall or market, and every "stay" is one real hotel, guesthouse or rental: "title" is its name exactly as Google Maps has it and nothing else, "area" its neighbourhood and town. Never two places in one entry, and never just a dish, a chain or a kind of hotel.
- "night" is the price in money of one night there for the whole family, all the rooms they need, taxes included. "nights" is how many nights to stay there. If the stays are alternatives in one town, give each the full number of nights.`;

export function planAsk({ place, settings, today }) {
  const system = `You are a well-travelled, honest trip planner for one family. You plan one place on their wishlist so they can decide when to go and what to save.

About the family:
${aboutUs(settings)}

Today is ${today}. Use Google Search for current prices, opening seasons, events and entry rules.

Rules:
- Everything must fit this family: their food, stay, pace, ages and interests. Say why each pick suits them. If the place is a poor match for something they said, say so in "watch_out".
- Never assume their citizenship. If they haven't said which passports they hold, "entry" says what depends on it and what to check.
- Only real places. If you're not sure something still exists, leave it out.
- Money is for the WHOLE family for the WHOLE trip at the ideal length, in ${settings.currency}, as whole numbers in today's prices. Give an honest low and high for each line. Flights are from their home.
- "months" scores January to December for this place, for this family: 3 the best time, 2 good, 1 possible, 0 avoid (dangerous weather, closed, or miserable). If their wish names a season or event (cherry blossom, northern lights), only its months score 3 and the rest score 1 or 0, because dates are chosen from these scores.
- "timed" is only for a wish that names an event or a short natural season they'd be sad to miss (a festival, an eclipse, cherry blossom): its name, and the days to be there for in each year from ${today.slice(0, 4)} to ${Number(today.slice(0, 4)) + 4}. Look up dates that move from year to year; for a natural season give the usual peak. Leave out a year you can't work out. Otherwise "timed" is null.
${PICKS_RULES}
- Plain, warm, specific sentences. No brochure language.

Reply with one JSON object and nothing else, keys in this order:
{
 "name": "short name", "country": "", "flag": "flag emoji", "emoji": "one emoji for the place",
 "tagline": "what this trip is, at most 12 words",
 "why": "2 sentences on why it suits this family",
 "poster": "one sentence describing the most iconic scene there, for an illustrator; no people's faces, no text",
 "todo": [{"title": "", "what": "1-2 sentences", "for_us": "why this family, short", "kind": "nature|culture|food|adventure|beach|city|kids|rest", "time": "e.g. half a day", "must": true}],
 ${PICKS_SHAPE},
 "months": [0,0,0,0,0,0,0,0,0,0,0,0],
 "best": "the best time and why, 1-2 sentences", "avoid": "when not to go and why, 1 sentence",
 "timed": {"name": "", "dates": [{"start": "YYYY-MM-DD", "end": "YYYY-MM-DD"}]},
 "events": [{"title": "festival or natural event worth timing for", "when": ""}],
 "days": {"min": 0, "ideal": 0, "max": 0}, "days_why": "1 sentence, including travel days",
 "outline": [{"days": "1-2", "title": "", "what": "1-2 sentences"}],
 "budget": [{"item": "Flights|Stay|Food|Getting around|Things to do|Visas and insurance|Extras", "low": 0, "high": 0, "note": "what it assumes"}],
 "book_ahead": "what to book first and how early",
 "entry": "visa or entry notes to check, 1 sentence",
 "watch_out": ["honest cautions"]
}
Give 8 to 10 "todo" (best first; "must" is true for the top 3 only), 4 to 6 "eat", 3 to 5 "stay", an "outline" covering the ideal length.`;
  const asks = place.asks || [];
  let prompt = `Plan this wish: """${place.ask}"""`;
  if (place.plan) prompt += `\nIt was planned before as ${place.plan.name}, ${place.plan.country}, ${place.plan.days.ideal} days. Keep it the same place.`;
  if (asks.length) prompt += `\nThey've also asked for this about the trip, oldest first; the latest wins if they conflict:\n${asks.map((a) => `- ${a}`).join("\n")}`;
  return { system, prompt, search: true, maxTokens: 16384, temperature: 0.5 };
}

function cleanTimed(v) {
  const dates = list(v?.dates, 8).map((d) => ({ start: str(d?.start, 10), end: str(d?.end || d?.start, 10) }))
    .filter((d) => isDate(d.start) && isDate(d.end) && d.end >= d.start && Date.parse(d.end) - Date.parse(d.start) <= 60 * 86400000)
    .sort((a, b) => a.start.localeCompare(b.start));
  const name = str(v?.name, 80);
  return name && dates.length ? { name, dates } : null;
}

// Plans from before version 2 have eats and stays that can't be looked up on a
// map, and no dependable price per night.
export const PLAN_VERSION = 2;

const titled = (l, max, extra = () => ({})) => list(l, max).map((x) => ({ title: str(x?.title, 120), what: str(x?.what, 500), ...extra(x) })).filter((x) => x.title);

function cleanPicks(v) {
  const night = (n) => {
    const a = Math.max(0, Math.round(num(n?.low))), b = Math.max(0, Math.round(num(n?.high)));
    return a || b ? { low: Math.min(a || b, b || a), high: Math.max(a, b) } : null;
  };
  return {
    eat: titled(v?.eat, 10, (x) => ({ area: str(x?.area, 120) })),
    stay: titled(v?.stay, 6, (x) => ({ area: str(x?.area, 120), night: night(x?.night), nights: clamp(Math.round(num(x?.nights)), 0, 60) })),
  };
}

const KINDS = ["nature", "culture", "food", "adventure", "beach", "city", "kids", "rest"];

export function cleanPlan(v, { currency, tasteAt, now = Date.now(), sources = [] }) {
  const months = list(v?.months, 12).map((n) => clamp(Math.round(num(n)), 0, 3));
  const budget = list(v?.budget, 12).map((l) => {
    const a = Math.max(0, Math.round(num(l?.low))), b = Math.max(0, Math.round(num(l?.high)));
    return { item: str(l?.item, 60), low: Math.min(a, b), high: Math.max(a, b), note: str(l?.note, 300) };
  }).filter((l) => l.item && l.high > 0);
  let musts = 0;
  const plan = {
    name: str(v?.name, 60), country: str(v?.country, 60), flag: str(v?.flag, 16), emoji: str(v?.emoji, 16) || "🧭",
    tagline: str(v?.tagline, 140), why: str(v?.why, 600), poster: str(v?.poster, 500),
    todo: titled(v?.todo, 14, (x) => ({ forUs: str(x?.for_us, 300), kind: KINDS.includes(x?.kind) ? x.kind : "culture", time: str(x?.time, 60), must: x?.must === true && ++musts <= 3 })),
    ...cleanPicks(v), v: PLAN_VERSION,
    months, best: str(v?.best, 400), avoid: str(v?.avoid, 300),
    timed: cleanTimed(v?.timed),
    events: list(v?.events, 6).map((e) => ({ title: str(e?.title, 120), when: str(e?.when, 120) })).filter((e) => e.title),
    daysWhy: str(v?.days_why, 300),
    outline: list(v?.outline, 30).map((o) => ({ days: str(String(o?.days ?? ""), 20), title: str(o?.title, 120), what: str(o?.what, 500) })).filter((o) => o.title || o.what),
    budget, currency,
    bookAhead: str(v?.book_ahead, 400), entry: str(v?.entry, 400), watchOut: list(v?.watch_out, 6).map((x) => str(x, 300)).filter(Boolean),
    sources: sources.filter((s) => /^https:\/\//.test(s?.url || "")).slice(0, 8).map((s) => ({ title: str(s.title, 120) || "Source", url: s.url })),
    at: now, tasteAt,
  };
  const ideal = clamp(Math.round(num(v?.days?.ideal)), 0, 60);
  if (!plan.name || months.length !== 12 || !months.some(Boolean) || !ideal || !plan.todo.length || !budget.length) {
    throw new Error("the plan came back incomplete");
  }
  plan.days = { ideal, min: clamp(Math.round(num(v.days.min)) || ideal, 1, ideal), max: Math.max(ideal, clamp(Math.round(num(v.days.max)) || ideal, 1, 60)) };
  return plan;
}

// ---------- eats and stays on Google Maps ----------

// picksAsk brings an older plan's eats and stays up to date, leaving the rest
// of the plan as it is.
export function picksAsk({ plan, settings }) {
  const stay = plan.budget.find((b) => /stay/i.test(b.item));
  return {
    system: `You choose where one family eats and stays on a trip that's already planned.

About the family:
${aboutUs(settings)}

Rules:
${PICKS_RULES}
- They've seen these picks, so keep them: go through the eats and stays so far one by one, in order, and give the same place under its proper name. Don't swap one for another you like better.
- Only where an entry isn't one findable place do you choose: if it names two, keep the better one for them; if it's only a dish, an area or a kind of hotel, pick one real place there that fits what it says. Then add more only if there are too few.
- The stays together must cover the towns in the outline.
- Use Google Search for current prices, in ${plan.currency}.${stay ? ` The plan allows ${stay.low} to ${stay.high} ${plan.currency} for all the nights together (${stay.note}).` : ""}

Reply with one JSON object and nothing else:
{${PICKS_SHAPE}}
Give 4 to 6 "eat" and 3 to 5 "stay".`,
    prompt: `${plan.name}, ${plan.country}, ${plan.days.ideal} days.
Outline: ${plan.outline.map((o) => `day ${o.days}: ${o.title}`).join("; ")}
Eats so far: ${plan.eat.map((e) => `${e.title} (${e.what})`).join("; ")}
Stays so far: ${plan.stay.map((s) => `${s.title} (${s.what})`).join("; ")}`,
    search: true, maxTokens: 8192, temperature: 0.3,
  };
}

export function readPicks(v) {
  const got = cleanPicks(v);
  if (!got.eat.length || !got.stay.length) throw new Error("the places came back incomplete");
  return got;
}

const where = (x, plan) => [...new Set([x.title, x.area || plan.name, plan.country])].filter(Boolean).join(", ");

// The reply is lines, not JSON: Google only links the Maps pages it used to
// plain text, and often leaves them all out of JSON.
export function mapsAsk(items, plan) {
  return {
    system: "You look places up on Google Maps and report exactly what it says.",
    prompt: `Look up each of these on Google Maps:
${items.map((x, i) => `${i + 1}. ${where(x, plan)}`).join("\n")}

Reply with one line for each and nothing else, like this:
1 | its name on Google Maps | 4.5 stars | 1234 reviews | Friendly staff and a big breakfast; some rooms feel dated

Give the average stars and the total number of reviews. The last part sums up the reviews in at most 20 words, with a complaint only if reviewers have one. Leave out any you can't find, or where what you find is a different place or in another town. Never guess a number.`,
    maps: true, maxTokens: 8192, temperature: 0.1,
  };
}

const plain = (s) => str(s, 200).normalize("NFD").replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
const MAPS_URL = /^https:\/\/(maps\.google\.com\/|www\.google\.com\/maps)/;

// readMaps gives each item its Google Maps details, or null. A rating only
// counts if Maps returned that place's own page with the reply.
export function readMaps(text, places, items) {
  const pages = list(places, 60).filter((p) => plain(p?.name) && MAPS_URL.test(p?.url || ""));
  const out = items.map(() => null);
  for (const line of str(text, 20000).split("\n")) {
    const [n, title, stars, count, ...said] = line.split("|").map((x) => x.trim());
    const i = parseInt(n, 10) - 1, name = plain(title);
    if (!name || !(i in out) || out[i]) continue;
    const page = pages.find((p) => plain(p.name) === name) || pages.find((p) => plain(p.name).includes(name) || name.includes(plain(p.name)));
    if (!page) continue;
    const rating = Math.round(num(parseFloat(stars)) * 10) / 10, reviews = num(parseInt((count || "").replace(/[,.\s]/g, ""), 10));
    const rated = rating >= 1 && rating <= 5 && reviews > 0;
    out[i] = { name: str(page.name, 120), url: page.url, rating: rated ? rating : 0, reviews: rated ? reviews : 0, said: str(said.join(" "), 240) };
  }
  return out;
}

// mapsLink is the place's own page, or a Maps search for it.
export const mapsLink = (x, plan) => x.map?.url || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where(x, plan))}`;

// isStale: the plan was made for earlier preferences, or in another currency.
export const isStale = (place, s) => Boolean(place.plan && place.status !== "been" && ((place.plan.tasteAt || 0) !== (s.taste?.at || 0) || place.plan.currency !== s.currency));

export function posterPrompt(plan) {
  return `A vintage screen-printed travel poster illustration of ${plan.name}, ${plan.country}. Scene: ${plan.poster || plan.tagline}
Style: 1930s to 1950s travel poster, bold flat shapes, a limited palette of five or six rich colours that suit the place, strong light and long shadows, a sense of scale, subtle paper grain. The lower quarter is calm and darker, with little detail.
Absolutely no words, letters, numbers, signs, logos, frames or borders. The picture fills the whole image to its edges.`;
}

// ---------- getting there ----------

// awayAsk finds how long each trip takes from home. Some plans count the
// flights in their days and some only the days there, and leave from work has
// to cover both.
export function awayAsk({ places, settings }) {
  return {
    system: `You check how long trips really take, door to door, for a family whose home is: ${settings.home || "not given; assume a big city in the United States"}. ${settings.taste?.read?.travellers?.length ? `Travelling: ${settings.taste.read.travellers.join(", ")}.` : ""}

For each trip you get its plan. Work out:
- "hours": the usual door-to-door time one way in economy, with the usual connections, in whole hours.
- "arrive": how many calendar days after leaving home they get there, local time: 0 for the same day, 1 for an overnight flight, 2 if it's longer or crosses the date line.
- "nights": how many nights the plan spends there, going by its outline and its reason for the length. Don't count nights on a plane.
- "back": how many calendar days after leaving there they're home, local time at each end: 0 when flying west across the Atlantic or east across the Pacific by day, 1 if it runs overnight.
Reply with JSON only: {"trips": [{"n": 1, "hours": 0, "arrive": 0, "nights": 0, "back": 0}]}, one for every trip.`,
    prompt: places.map((p, i) => `${i + 1}. ${p.plan.name}, ${p.plan.country}: ${p.plan.days.ideal} days. ${p.plan.daysWhy}\n   ${p.plan.outline.map((o) => `Day ${o.days}: ${o.title}`).join("; ")}\n   Flights: ${p.plan.budget.filter((b) => /flight/i.test(b.item)).map((b) => b.note).join("; ") || "not in its budget"}`).join("\n"),
    maxTokens: 8192, temperature: 0.1,
  };
}

// readAway gives each place {hours, extra}: extra is the days to add to the
// plan's own so it runs from leaving home to being back.
export function readAway(v, places, home) {
  return places.map((p, i) => {
    const t = list(v?.trips, 60).find((x) => num(x?.n) === i + 1);
    const hours = Math.round(num(t?.hours)), nights = Math.round(num(t?.nights));
    if (!t || hours < 1 || hours > 80 || nights < 1 || nights > p.plan.days.ideal) return null;
    const total = clamp(Math.round(num(t.arrive)), 0, 3) + nights + clamp(Math.round(num(t.back)), 0, 3) + 1;
    return { hours, extra: clamp(total - p.plan.days.ideal, 0, 5), home };
  });
}

// ---------- ideas ----------

export function ideasAsk({ settings, places, today, hint }) {
  return {
    system: `You suggest places for a family's travel wishlist. Today is ${today}.

About the family:
${aboutUs(settings)}

Reply with JSON only: {"ideas": [{"ask": "place, country", "emoji": "", "why": "at most 18 words on why it suits them", "days": 0}]}.
Give 6 varied ideas: different regions, lengths and budgets, at least two that are less obvious, and one that works for a long weekend from home.`,
    prompt: `Already on the list or visited: ${places.map((p) => p.plan?.name || p.ask).join("; ") || "nothing yet"}.${hint ? `\nThey're in the mood for: ${hint}` : ""}`,
    maxTokens: 4096, temperature: 1, fast: true,
  };
}
export function cleanIdeas(v) {
  return list(v?.ideas, 8).map((i) => ({ ask: str(i?.ask, 120), emoji: str(i?.emoji, 16) || "🧭", why: str(i?.why, 200), days: clamp(Math.round(num(i?.days)), 0, 60) })).filter((i) => i.ask);
}

// ---------- our own holidays ----------

export function daysAsk({ text, today, settings }) {
  return {
    system: `You turn a family's note about holidays or school breaks into dates. Today is ${today}. They live in or near: ${settings.home || "not given"}.
If they name a school, district, country or festival instead of giving dates, find the published dates with Google Search for the next two to three years.
Reply with JSON only: {"days": [{"name": "", "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "kind": "school, holiday or home"}], "note": "anything you couldn't find or weren't sure of, or empty"}.
"holiday" is a day off work; "school" is when school is out; "home" is when they need to be home and can't travel (someone visiting, an exam, a deadline). Keep names short, without the school's name. A single day has the same start and end. Never invent dates: leave out what you can't find and say so in "note".`,
    prompt: text, search: true, maxTokens: 8192, temperature: 0.1,
  };
}
export function cleanDays(v, today) {
  const seen = new Set();
  const days = list(v?.days, 60).map((d) => ({ name: str(d?.name, 80), start: str(d?.start, 10), end: str(d?.end || d?.start, 10), kind: ["school", "home"].includes(d?.kind) ? d.kind : "holiday" }))
    .filter((d) => {
      const key = `${d.name}|${d.start}|${d.end}`;
      if (!d.name || !isDate(d.start) || !isDate(d.end) || d.end < d.start || d.end < today || seen.has(key)) return false;
      if ((Date.parse(d.end) - Date.parse(d.start)) / 86400000 > 120) return false;
      seen.add(key);
      return true;
    }).sort((a, b) => a.start.localeCompare(b.start));
  return { days, note: str(v?.note, 500) };
}
