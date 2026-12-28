// What API keys can read and do here. The server runs this file itself (see
// internal/web/gwops.go), so no DOM, fetch or crypto: a function gets the
// request and the stored values, and an action returns what to save. Plans
// and trip sheets take a minute or so to write, so an action that needs one
// marks the place and Hearth writes it afterwards (js/worker.js).

import { addDays, bestWindows, buildCalendar, daysBetween, isDate, localToday, tripCost, yearOf } from "./calendar.js";
import { daysAway } from "./fill.js";
import { MAX_TRIP, allBooked, bookedStay, costOf, fliesHome, flightPicks, flightVerdict, flightsLink, needsRelock, partySize, pricesOf, readiness, record, roomsLink, stayVerdict, watchOf } from "./lock.js";
import { ask, gaveUp, wantsPlan, wantsSheet } from "./worker.js";

const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const text = (v, max, name) => {
  if (typeof v !== "string" || !v.trim()) refuse(`${name} is required`);
  if (v.trim().length > max) refuse(`${name} can be at most ${max} characters`);
  return v.trim();
};
const YEARS_AHEAD = 3;

function find(data, id) {
  const p = typeof id === "string" && /^[a-z0-9]+$/.test(id) ? data[`p-${id}`] : null;
  return p?.id === id ? p : refuse(`no place with id ${id}; overview lists them`, 404);
}
const everyone = (data) => Object.keys(data).filter((k) => k.startsWith("p-")).map((k) => data[k]).filter((p) => p?.id);
const report = (data, id) => data[`fares-${id}`] || null;
const dates = (t) => (t ? { start: t.start, end: t.end } : null);
const worded = (v) => ({ kind: v.kind, say: v.on ? `${v.say} ${v.on}.` : v.say });

function newId(now) {
  let r = "";
  for (let i = 0; i < 6; i++) r += Math.floor(Math.random() * 16).toString(16);
  return now.getTime().toString(36) + r;
}

function working(p, today) {
  const [what, f] = wantsPlan(p) ? ["plan", p.failed?.plan] : wantsSheet(p, today) ? ["trip sheet", p.failed?.sheet] : [];
  if (!what) return "";
  if (gaveUp(f)) return `The ${what} couldn't be written (${f.why}). Ask for it again to have another go.`;
  return `The ${what} is being written at home${f ? `, after a failed try (${f.why})` : ""}. Look again in a minute or two.`;
}

function lockedView(p, data, today) {
  const lock = p.lock, rep = report(data, p.id), prices = pricesOf(lock, rep), ready = readiness(lock, today);
  const { cheapest, easier } = flightPicks(prices.flights, partySize(lock));
  return {
    dates: { start: lock.start, end: lock.end }, daysToGo: daysBetween(today, lock.start), outOfDate: needsRelock(p),
    travellers: { adults: lock.adults, childAges: lock.ages },
    ready: { done: ready.done, total: ready.total, overdue: ready.late, next: ready.next && { id: ready.next.id, title: ready.next.title, due: ready.next.due } },
    flights: {
      from: lock.from, to: lock.to, out: lock.start, back: fliesHome(lock), booked: lock.booked?.flights || null, advice: worded(flightVerdict(lock, rep, today)),
      cheapest, easier, checked: prices.flights?.at ? new Date(prices.flights.at).toISOString() : null, link: flightsLink(lock, prices.flights),
    },
    stays: lock.stays.map((s) => ({
      id: s.id, name: s.title, area: s.area, in: s.in, out: s.out, booked: bookedStay(lock, s.id), advice: worded(stayVerdict(lock, s, rep, today)),
      price: prices.stays[s.id]?.room || null, others: prices.stays[s.id]?.others || [], link: roomsLink(lock, s),
    })),
    tasks: lock.tasks.map((t) => ({ id: t.id, title: t.title, why: t.why, due: t.due, done: Boolean(t.done) })),
    days: lock.days,
  };
}

function view(p, data, today) {
  const c = p.plan ? costOf(p, report(data, p.id)) : null;
  const out = {
    id: p.id, name: p.plan?.name || p.ask, country: p.plan?.country || "", wish: p.ask, status: p.status, wanted: (p.want?.[0] || 0) + (p.want?.[1] || 0),
    dates: dates(p.trip), idealDays: p.plan?.days?.ideal || null, bestTime: p.plan?.best || "",
    cost: c && { currency: p.plan.currency, low: c.low, high: c.high, middle: Math.round(c.mid), paid: c.paid, realPricesFor: c.real },
    locked: p.lock ? lockedView(p, data, today) : null,
  };
  const note = working(p, today);
  if (note) out.waiting = note;
  return out;
}

// overview is the whole journal at a glance, the next trip first.
export function overview(_params, data, now = new Date()) {
  const today = localToday(now), s = data.settings || {};
  const places = everyone(data).map((p) => view(p, data, today));
  const order = (p) => (p.status === "been" ? "3" : p.dates ? `1${p.dates.start}` : `2${9 - Math.min(9, p.wanted)}`);
  places.sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0));
  const ahead = places.filter((p) => p.status !== "been" && p.cost && p.cost.currency === (s.currency || "USD"));
  const sum = (l) => l.reduce((a, p) => a + p.cost.middle, 0);
  return { today, currency: s.currency || "USD", totals: { everything: sum(ahead), withDates: sum(ahead.filter((p) => p.dates)), paid: ahead.reduce((a, p) => a + p.cost.paid, 0) }, places };
}

function calendarOf(data, today) {
  const s = data.settings || {};
  return buildCalendar({ from: yearOf(today), to: yearOf(today) + YEARS_AHEAD, custom: Array.isArray(data.days?.list) ? data.days.list : [], us: s.us !== false, skip: s.skip || [], school: s.school !== false });
}

// goodDates suggests when to go to one place.
export function goodDates({ id }, data, now = new Date()) {
  const p = find(data, id), today = localToday(now);
  if (!p.plan) refuse("its plan isn't written yet");
  const wins = bestWindows(calendarOf(data, today), { days: daysAway(p.plan).ideal, months: p.plan.months, timed: p.plan.timed }, addDays(today, 42), `${yearOf(today) + YEARS_AHEAD}-12-31`);
  return { id, name: p.plan.name, idealDays: p.plan.days.ideal, daysAwayFromHome: daysAway(p.plan).ideal, best: p.plan.best, dates: wins.map((w) => ({ start: w.start, end: w.end, season: ["avoid", "possible", "good", "best"][Math.round(w.season)], leaveDays: w.leave, schoolDaysMissed: w.missed, uses: w.around })) };
}

// ---------- actions ----------

const keep = (p, data, now, more = {}) => ({ save: { [`p-${p.id}`]: p, ...more }, answer: view(p, { ...data, ...more }, localToday(now)) });

export function addPlace(body, data, who = {}, now = new Date()) {
  const wish = text(body.wish, 300, "wish");
  const same = everyone(data).find((p) => p.ask.toLowerCase() === wish.toLowerCase());
  if (same) return { save: {}, answer: { already: true, ...view(same, data, localToday(now)) } };
  const p = { id: newId(now), ask: wish, asks: [], added: now.getTime(), by: 0, via: String(who.key || "API").slice(0, 60), status: "wish", want: [0, 0], plan: null, earlier: [], trip: null, notes: [] };
  const out = keep(p, data, now);
  return { ...out, answer: { already: false, ...out.answer } };
}

function putDates(p, body, data, today) {
  if (!isDate(body.start) || !isDate(body.end)) refuse("start and end are required, as YYYY-MM-DD");
  if (body.start <= today) refuse(`start must be after today, ${today}`);
  if (body.end <= body.start || daysBetween(body.start, body.end) >= 120) refuse("end must be after start, by less than 120 days");
  if (p.status === "been") refuse("they've already been there");
  p.trip = { start: body.start, end: body.end };
  const cal = calendarOf(data, today), cost = tripCost(cal, body.start, body.end);
  const over = (a) => a.start <= body.end && a.end >= body.start;
  const clash = everyone(data).filter((x) => x.id !== p.id && x.status !== "been" && x.trip && over(x.trip)).map((x) => `It overlaps ${x.plan?.name || x.ask}.`);
  const home = cal.home.filter(over).map((h) => `They need to be home then: ${h.name}.`);
  return { leaveDays: cost.leave, schoolDaysMissed: cost.missed, warnings: [...clash, ...home] };
}

export function setDates(body, data, _who, now = new Date()) {
  const p = find(data, body.id), fits = putDates(p, body, data, localToday(now));
  // A locked trip gets a new sheet for its new dates.
  if (needsRelock(p)) ask(p, "sheet", now.getTime());
  const out = keep(p, data, now);
  return { ...out, answer: { ...out.answer, fits } };
}

export function changePlan(body, data, _who, now = new Date()) {
  const p = find(data, body.id);
  if (p.status === "been") refuse("they've already been there");
  p.asks = [...(p.asks || []), text(body.change, 600, "change")].slice(-10);
  ask(p, "plan", now.getTime());
  return keep(p, data, now);
}

export function addNote(body, data, _who, now = new Date()) {
  const p = find(data, body.id);
  p.notes = [{ id: newId(now), by: body.person === 2 ? 1 : 0, at: now.getTime(), text: text(body.text, 4000, "text"), photo: "" }, ...(p.notes || [])].slice(0, 200);
  return { save: { [`p-${p.id}`]: p }, answer: { id: p.id, notes: p.notes.length } };
}

export function lockPlan(body, data, _who, now = new Date()) {
  const p = find(data, body.id);
  let fits;
  if (body.start !== undefined || body.end !== undefined) fits = putDates(p, body, data, localToday(now));
  if (!p.trip) refuse("it has no dates yet: give start and end, perhaps from goodDates");
  if (p.trip.start <= localToday(now)) refuse("that trip has already started");
  if (daysBetween(p.trip.start, p.trip.end) >= MAX_TRIP) refuse(`only trips of up to ${MAX_TRIP} days can be locked`);
  if (p.lock && !needsRelock(p) && body.again !== true) return { save: {}, answer: { already: true, ...view(p, data, localToday(now)) } };
  ask(p, "sheet", now.getTime());
  const out = keep(p, data, now);
  return { ...out, answer: { already: false, ...out.answer, ...(fits && { fits }) } };
}

const locked = (data, id) => {
  const p = find(data, id);
  return p.lock ? p : refuse("that trip isn't locked yet; use lockPlan");
};

export function tickTask(body, data, _who, now = new Date()) {
  const p = locked(data, body.id), t = p.lock.tasks.find((x) => x.id === body.task);
  if (!t) refuse(`no task ${body.task}; its tasks are ${p.lock.tasks.map((x) => x.id).join(", ")}. Flights and stays are ticked with recordBooking.`, 404);
  t.done = body.done !== false;
  return keep(p, data, now);
}

export function recordBooking(body, data, _who, now = new Date()) {
  const p = locked(data, body.id), what = body.what;
  if (what !== "flights" && !p.lock.stays.some((s) => s.id === what)) refuse(`what must be flights or one of ${p.lock.stays.map((s) => s.id).join(", ")}`);
  if (body.undo !== true && !(typeof body.price === "number" && body.price > 0 && body.price < 1e8)) refuse(`price is required: what was paid for everyone, in ${p.lock.currency}`);
  record(p, what, body.undo === true ? null : { price: Math.round(body.price), note: typeof body.note === "string" ? body.note.trim().slice(0, 300) : "", at: now.getTime() });
  const out = keep(p, data, now, { [`watch-${p.id}`]: watchOf(p.lock) });
  return { ...out, answer: { allBooked: allBooked(p.lock), ...out.answer } };
}
