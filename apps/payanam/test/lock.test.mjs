import test from "node:test";
import assert from "node:assert/strict";
import * as api from "../site/js/api.js";
import { allBooked, bookBy, calendarFile, costOf, flightPicks, flightVerdict, flightsFor, flightsLink, needsRelock, pricesOf, readiness, record, roomsLink, stayFor, stayVerdict, watchOf } from "../site/js/lock.js";
import { cleanSheet, readAges, readCodes, sheetAsk, sheetStage } from "../site/js/sheet.js";
import { totals } from "../site/js/money.js";

const settings = { home: "Springfield", currency: "USD", taste: { text: "two adults, one child of 6", at: Date.UTC(2027, 0, 1) } };
const plan = {
  name: "Cusco", country: "Peru", flag: "🇵🇪", currency: "USD", best: "May to September", months: [0, 0, 1, 2, 3, 3, 3, 3, 2, 1, 1, 0], days: { min: 6, ideal: 8, max: 10 },
  outline: [{ days: "1", title: "Arrive", what: "Rest." }], todo: [{ title: "Machu Picchu", must: true }], stay: [{ title: "Casa Andina", area: "Cusco" }], eat: [],
  budget: [{ item: "Flights", low: 3000, high: 4000 }, { item: "Stay", low: 800, high: 1200 }, { item: "Food", low: 500, high: 700 }],
};
const trip = { start: "2027-06-12", end: "2027-06-19" };
const sheet = {
  from: ["sfo", "SJC", "nope!", "OAK", "LAX"], to: ["CUZ"], adults: 2, ages: [6],
  stays: [{ title: "Casa Andina", area: "Cusco", in: "2027-06-13", out: "2027-06-16" }, { title: "Inti Punku", area: "Aguas Calientes", in: "2027-06-15", out: "2027-06-25" }],
  days: [{ date: "2027-06-13", title: "Land" }, { date: "2027-06-12", title: "Fly" }, { date: "2027-06-12", title: "Twice" }, { date: "2027-07-01", title: "Too late" }],
  tasks: [{ title: "Buy Machu Picchu tickets", why: "They sell out.", by: "2027-03-01" }, { title: "Check passports", by: "2020-01-01" }, { title: "Pack", by: "2027-08-01" }, { why: "nameless" }],
};
const today = "2027-02-01", now = new Date(2027, 1, 1, 9);
const place = (more = {}) => ({ id: "abc1", ask: "Cusco", asks: [], added: 1, by: 0, status: "wish", want: [3, 2], plan, trip, notes: [], earlier: [], ...more });
const lockOf = (p = place()) => cleanSheet(sheet, { place: p, settings, today });
const locked = () => { const p = place(); p.lock = lockOf(p); return p; };
const reportFor = (lock, more = {}) => ({
  at: 1, history: [], stays: lock.stays.map((s, i) => ({ id: s.id, for: stayFor(lock, s), at: 1, room: { name: s.title, total: 300 + i * 100, night: 100 }, others: [] })),
  flights: { for: flightsFor(lock), at: 1, level: "typical", options: [
    { price: 2600, minutes: 1900, stops: 2, overnight: true, airlines: ["A"], from: "SFO", to: "CUZ" },
    { price: 2900, minutes: 900, stops: 1, overnight: false, airlines: ["B"], from: "SFO", to: "CUZ" },
    { price: 5200, minutes: 800, stops: 1, overnight: false, airlines: ["C"], from: "SFO", to: "CUZ" }] }, ...more,
});

test("a trip sheet is checked: real codes, a bed each night, dates inside the trip", () => {
  const l = lockOf();
  assert.deepEqual(l.from, ["SFO", "SJC", "OAK"]);
  assert.deepEqual(l.stays.map((s) => [s.id, s.in, s.out]), [["s1", "2027-06-13", "2027-06-16"], ["s2", "2027-06-16", "2027-06-19"]]);
  assert.deepEqual(l.days.map((d) => [d.date, d.title]), [["2027-06-12", "Fly"], ["2027-06-13", "Land"]]);
  assert.deepEqual(l.tasks.map((t) => t.due), ["2027-03-01", today, trip.start]);
  const bad = (x) => assert.throws(() => cleanSheet({ ...sheet, ...x }, { place: place(), settings, today }), /incomplete/);
  bad({ from: ["San Francisco"] }); bad({ stays: [] }); bad({ tasks: [] }); bad({ days: [] });
  bad({ stays: [{ title: "A", in: "2027-06-13", out: "2027-06-15" }, { title: "B", in: "2027-06-17", out: "2027-06-19" }] });
  bad({ stays: [{ title: "A", in: "2027-06-13", out: "2027-06-15" }] });
  assert.throws(() => cleanSheet(null, { place: place(), settings, today }), /incomplete/);
});

test("locking again keeps bookings, ticks and their own tasks", () => {
  const p = locked();
  record(p, "flights", { price: 2500, note: "", at: 1 });
  record(p, "s2", { price: 400, note: "", at: 1 });
  p.lock.tasks[1].done = true;
  p.lock.tasks.push({ id: "omine", title: "Ask about the cat", why: "", due: "2027-06-10", done: true, own: true });
  p.trip = { start: "2027-06-11", end: "2027-06-19" };
  assert.ok(needsRelock(p));
  const l = cleanSheet({ ...sheet, stays: [sheet.stays[1]].map((s) => ({ ...s, in: "2027-06-12" })) }, { place: p, settings, today });
  assert.equal(l.booked.flights.price, 2500);
  assert.equal(l.booked.stays.s1.price, 400); // the same hotel, now first
  assert.deepEqual(l.tasks.map((t) => t.done), [false, true, false, true]);
});

test("the server is asked only about what isn't booked", () => {
  const p = locked();
  assert.deepEqual(watchOf(p.lock).flights, { from: ["SFO", "SJC", "OAK"], to: ["CUZ"], out: trip.start, back: trip.end });
  assert.deepEqual(watchOf(p.lock).stays[0], { id: "s1", name: "Casa Andina", area: "Cusco", in: "2027-06-13", out: "2027-06-16" });
  for (const what of ["flights", "s1"]) record(p, what, { price: 10, note: "", at: 1 });
  assert.equal(p.status, "wish");
  assert.deepEqual([watchOf(p.lock).flights, watchOf(p.lock).stays.length], [null, 1]);
  record(p, "s2", { price: 10, note: "", at: 1 });
  assert.ok(allBooked(p.lock) && p.status === "booked");
  record(p, "s1", null);
  assert.ok(!allBooked(p.lock) && p.status === "wish");
});

test("an overnight flight home is priced for the night it leaves", () => {
  const l = cleanSheet({ ...sheet, stays: [{ ...sheet.stays[0], out: "2027-06-18" }] }, { place: place(), settings, today });
  assert.equal(watchOf(l).flights.back, "2027-06-18");
  assert.match(flightsFor(l), /\|2027-06-18\|/);
  assert.match(flightsLink(l), /through%202027-06-18/);
});

test("prices for other dates, airports or people are never shown", () => {
  const { lock } = locked(), report = reportFor(lock);
  // The same strings as TestQuestions in internal/fares.
  assert.equal(flightsFor({ ...lock, from: ["SFO", "SJC"], ages: [13, 6, 1] }), "SFO,SJC|CUZ|2027-06-12|2027-06-19|2|[13 6 1]|USD");
  assert.equal(stayFor({ ...lock, ages: [] }, lock.stays[0]), "Casa Andina|Cusco|2027-06-13|2027-06-16|2|[]|USD");
  assert.ok(pricesOf(lock, report).flights && pricesOf(lock, report).stays.s1);
  assert.equal(pricesOf({ ...lock, ages: [7] }, report).flights, null);
  assert.equal(pricesOf({ ...lock, ages: [7] }, report).stays.s1, null);
  assert.equal(pricesOf(lock, null).flights, null);
});

test("the easier flight is offered only when it's worth its price", () => {
  const { flights } = reportFor(locked().lock);
  assert.deepEqual([flightPicks(flights, 3).cheapest.price, flightPicks(flights, 3).easier.price], [2600, 2900]);
  assert.equal(flightPicks({ options: [flights.options[1], flights.options[2]] }, 3).easier, null);
  assert.deepEqual(flightPicks(null, 3), { cheapest: null, easier: null });
});

test("book or wait", () => {
  const { lock } = locked();
  const kind = (more, on = today, l = lock) => flightVerdict(l, reportFor(l, more), on).kind;
  const level = (x) => ({ flights: { ...reportFor(lock).flights, level: x } });
  assert.equal(kind({}), "fair");
  assert.equal(kind(level("low")), "good");
  assert.equal(kind(level("high")), "wait");
  assert.equal(kind(level("high"), "2027-05-15"), "now");
  assert.equal(kind({}, "2026-05-01"), "early");
  assert.equal(flightVerdict(lock, null, "2026-05-01").on, "2026-07-17");
  assert.equal(kind({ flights: null }), "none");
  assert.match(flightVerdict(lock, { flights: { ...reportFor(lock).flights, options: [], error: "nothing found" } }, today).say, /nothing found/);
  const history = [2700, 2800, 2900, 2650, 2600].map((flights, i) => ({ day: `2027-01-2${i}`, flights }));
  assert.equal(kind({ history }), "good");
  assert.equal(kind({ history: history.slice(0, 4) }), "fair"); // too few days to say
  assert.equal(stayVerdict(lock, lock.stays[0], reportFor(lock), today).kind, "fair");
  assert.equal(stayVerdict(lock, lock.stays[0], { stays: [{ ...reportFor(lock).stays[0], room: null }] }, today).kind, "none");
});

test("what's left is one list, soonest first", () => {
  const { lock } = locked(), r = readiness(lock, "2027-02-02");
  assert.deepEqual([r.done, r.total, r.late, r.next.title], [0, 6, 1, "Check passports"]);
  assert.equal(r.items[0].due, "2027-04-13");
  assert.equal(bookBy("2027-06-12", "2027-06-01"), "2027-06-08");
  assert.equal(bookBy("2027-06-12", "2027-06-10"), "2027-06-10");
});

test("real prices replace the plan's guesses, and only whole ones", () => {
  const p = locked(), report = reportFor(p.lock);
  assert.deepEqual([costOf(p, null).mid, costOf(p, null).real], [5100, []]);
  assert.deepEqual([costOf(p, report).low, costOf(p, report).high, costOf(p, report).real], [2600 + 700 + 500, 2600 + 700 + 700, ["Flights", "Stay"]]);
  report.stays[1].room = null;
  assert.deepEqual([costOf(p, report).low, costOf(p, report).real], [2600 + 800 + 500, ["Flights"]]);
  record(p, "flights", { price: 2750, note: "", at: 1 });
  assert.deepEqual([costOf(p, report).low, costOf(p, report).paid], [2750 + 800 + 500, 2750]);
  assert.equal(costOf({ ...p, lock: { ...p.lock, currency: "INR" } }, report).mid, 5100);
  assert.equal(totals([p], "USD", (x) => costOf(x, report)).dated, 2750 + 1000 + 600);
});

test("booking links carry the dates and everyone going", () => {
  const { lock } = locked();
  const f = new URL(flightsLink(lock)), r = new URL(roomsLink(lock, lock.stays[0]));
  assert.equal(f.searchParams.get("q"), "Flights from SFO to CUZ on 2027-06-12 through 2027-06-19 for 2 adults 1 child");
  assert.equal(flightsLink(lock, { url: "https://www.google.com/travel/flights?x=1" }), "https://www.google.com/travel/flights?x=1");
  assert.deepEqual([r.searchParams.get("ss"), r.searchParams.get("checkin"), r.searchParams.get("group_children"), r.searchParams.getAll("age")], ["Casa Andina, Cusco", "2027-06-13", "1", ["6"]]);
});

test("the calendar file is well formed", () => {
  const p = locked();
  p.lock.tasks[0].why = "Tickets; permits, and\nmore ".repeat(5);
  p.lock.tasks[1].done = true;
  const file = calendarFile(p, today, new Date(Date.UTC(2027, 1, 1)));
  const lines = file.split("\r\n");
  assert.ok(lines.every((l) => new TextEncoder().encode(l).length <= 75));
  assert.equal(lines.filter((l) => l === "BEGIN:VEVENT").length, 6); // the trip, flights, two stays, two tasks
  assert.equal(lines.filter((l) => l === "END:VEVENT").length, 6);
  const whole = file.replace(/\r\n /g, "");
  assert.match(whole, /DTSTART;VALUE=DATE:20270612\r\nDTEND;VALUE=DATE:20270620/);
  assert.match(whole, /DESCRIPTION:Tickets\\; permits\\, and\\nmore /);
});

test("the sheet's prompt has the dates, and typed details are read", () => {
  const q = sheetAsk({ place: place({ asks: ["no early mornings"] }), settings, today });
  assert.match(q.system, /leave home on 2027-06-12 and are back home on 2027-06-19/);
  assert.match(q.system, /wrote this on 2027-01-01/);
  assert.match(q.prompt, /no early mornings/);
  assert.equal(sheetStage('{"from": [], "stays": ['), "Choosing where you'll sleep each night…");
  assert.deepEqual(readCodes("sfo, SJC / oakland", 4), ["SFO", "SJC"]);
  assert.deepEqual(readAges("6 and 4, 30"), [6, 4]);
});

// ---------- the API ----------

const books = () => ({ settings, days: { list: [{ id: "h", name: "Grandma visits", start: "2027-07-01", end: "2027-07-20", kind: "home" }] }, "p-abc1": place(), "p-new2": place({ id: "new2", ask: "Kyoto", plan: null, trip: null, want: [1, 0] }) });
const status = (fn, code) => assert.throws(fn, (e) => e.status === code);

test("the API's overview says what's next", () => {
  const data = books(), p = locked();
  data["p-abc1"] = p;
  data["fares-abc1"] = reportFor(p.lock);
  const o = api.overview({}, data, now);
  assert.deepEqual(o.places.map((x) => x.id), ["abc1", "new2"]);
  const [cusco, kyoto] = o.places;
  assert.equal(cusco.locked.flights.cheapest.price, 2600);
  assert.match(cusco.locked.flights.advice.say, /Book by 2027-04-13\.$/);
  assert.equal(cusco.locked.ready.next.title, "Check passports");
  assert.equal(cusco.locked.stays[1].price.total, 400);
  assert.match(kyoto.waiting, /being written at home/);
  assert.equal(o.totals.withDates, 3900);
  assert.deepEqual(api.overview({}, {}, now).places, []);
  const good = api.goodDates({ id: "abc1" }, data, now).dates;
  assert.ok(good.length && good.every((d) => d.end < "2027-07-01" || d.start > "2027-07-20"));
  status(() => api.goodDates({ id: "zzz" }, data, now), 404);
  status(() => api.goodDates({ id: "new2" }, data, now), 400);
});

test("the API adds, dates and locks a place, leaving the writing to the app", () => {
  const data = books();
  const added = api.addPlace({ wish: " Banff in summer " }, data, { key: "Claude" }, now);
  const [key] = Object.keys(added.save);
  assert.match(key, /^p-[a-z0-9]+$/);
  assert.equal(added.save[key].ask, "Banff in summer");
  assert.ok(!added.save[key].plan && !added.answer.already);
  assert.deepEqual([api.addPlace({ wish: "kyoto" }, data, {}, now).answer.already, api.addPlace({ wish: "kyoto" }, data, {}, now).save], [true, {}]);
  status(() => api.addPlace({}, data, {}, now), 400);

  const set = api.setDates({ id: "new2", start: "2027-06-30", end: "2027-07-05" }, data, {}, now);
  assert.deepEqual(set.save["p-new2"].trip, { start: "2027-06-30", end: "2027-07-05" });
  assert.match(set.answer.fits.warnings.join(), /Grandma/);
  for (const bad of [{}, { start: "2027-06-31", end: "2027-07-05" }, { start: "2027-01-01", end: "2027-01-05" }, { start: "2027-07-05", end: "2027-07-01" }]) status(() => api.setDates({ id: "abc1", ...bad }, data, {}, now), 400);
  status(() => api.setDates({ id: "../x", ...trip }, data, {}, now), 404);

  assert.ok(api.lockPlan({ id: "abc1" }, books(), {}, now).save["p-abc1"].lockAsked);
  const bare = books();
  bare["p-abc1"].trip = null;
  status(() => api.lockPlan({ id: "abc1" }, bare, {}, now), 400);
  assert.deepEqual(api.lockPlan({ id: "abc1", ...trip }, bare, {}, now).save["p-abc1"].trip, trip);
  const change = api.changePlan({ id: "abc1", change: "five days" }, books(), {}, now).save["p-abc1"];
  assert.deepEqual([change.asks, change.writing], [["five days"], now.getTime()]);
  assert.equal(api.addNote({ id: "abc1", text: "Pack hats", person: 2 }, books(), {}, now).save["p-abc1"].notes[0].by, 1);
});

test("the API ticks tasks and records bookings on a locked trip", () => {
  const data = { ...books(), "p-abc1": locked() };
  assert.ok(api.lockPlan({ id: "abc1" }, data, {}, now).answer.already);
  status(() => api.tickTask({ id: "new2", task: "t1" }, data, {}, now), 400);
  status(() => api.tickTask({ id: "abc1", task: "t9" }, data, {}, now), 404);
  assert.equal(api.tickTask({ id: "abc1", task: "t1" }, data, {}, now).answer.locked.ready.done, 1);
  status(() => api.recordBooking({ id: "abc1", what: "flights" }, data, {}, now), 400);
  status(() => api.recordBooking({ id: "abc1", what: "s7", price: 5 }, data, {}, now), 400);
  const b = api.recordBooking({ id: "abc1", what: "flights", price: 2700.4, note: "LATAM" }, data, {}, now);
  assert.equal(b.save["watch-abc1"].flights, null);
  assert.equal(b.save["p-abc1"].lock.booked.flights.price, 2700);
  assert.equal(api.recordBooking({ id: "abc1", what: "flights", undo: true }, data, {}, now).save["watch-abc1"].flights.out, trip.start);
  const moved = api.setDates({ id: "abc1", start: "2027-06-13", end: "2027-06-20" }, data, {}, now);
  assert.ok(moved.save["p-abc1"].lockAsked && moved.answer.locked.outOfDate);
});
