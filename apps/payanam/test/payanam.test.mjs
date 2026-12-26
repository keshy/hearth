import test from "node:test";
import assert from "node:assert/strict";
import { addDays, bestWindows, buildCalendar, catches, daysBetween, fitTrips, isDate, season, tripCost, typicalBreaks, usHolidays, weekday } from "../site/js/calendar.js";
import { budgetOf, monthlySaving, totals } from "../site/js/money.js";
import { cleanDays, cleanPlan, cleanTaste, isStale, mapsAsk, mapsLink, picksAsk, planAsk, readMaps, readPicks, stageOf } from "../site/js/planner.js";
import { jsonIn } from "../site/js/llm.js";

const day = (y, name) => usHolidays(y).find((h) => h.name === name).start;
const all = (n) => Array(12).fill(n);
const only = (...ms) => all(0).map((_, i) => (ms.includes(i + 1) ? 3 : 0));

test("US public holidays land on their published days", () => {
  assert.equal(day(2027, "Martin Luther King Jr. Day"), "2027-01-18");
  assert.equal(day(2027, "Presidents' Day"), "2027-02-15");
  assert.equal(day(2027, "Memorial Day"), "2027-05-31");
  assert.equal(day(2027, "Juneteenth"), "2027-06-18"); // a Saturday, so Friday
  assert.equal(day(2027, "Independence Day"), "2027-07-05"); // a Sunday, so Monday
  assert.equal(day(2027, "Labor Day"), "2027-09-06");
  assert.equal(day(2027, "Indigenous Peoples' Day"), "2027-10-11");
  assert.equal(day(2027, "Thanksgiving"), "2027-11-25");
  assert.equal(day(2027, "Christmas"), "2027-12-24");
  assert.equal(day(2028, "New Year's Day"), "2027-12-31"); // observed the year before
  assert.equal(day(2028, "Thanksgiving"), "2028-11-23");
});

test("a year's calendar includes holidays observed across the new year", () => {
  const cal = buildCalendar({ from: 2027, to: 2027, school: false });
  assert.equal(cal.holiday.get("2027-12-31"), "New Year's Day");
  assert.ok(cal.events.some((e) => e.start === "2027-12-31"));
  assert.ok(cal.events.every((e) => e.kind === "holiday"));
});

test("typical breaks are whole weeks, and the family's own dates replace them", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) for (const b of typicalBreaks(y)) {
    assert.equal(weekday(b.start), 1, `${b.name} ${y}`);
    assert.equal(weekday(b.end), 5, `${b.name} ${y}`);
  }
  const mine = { name: "Spring break", start: "2027-03-29", end: "2027-04-02", kind: "school" };
  const springs = buildCalendar({ from: 2027, to: 2028, custom: [mine] }).events.filter((e) => e.name === "Spring break");
  assert.deepEqual(springs.map((e) => [e.start, Boolean(e.typical)]), [["2027-03-29", false], ["2028-04-03", true]]);
});

test("leave and missed school are counted from the calendar", () => {
  const cal = buildCalendar({ from: 2027, to: 2027 });
  // Saturday before Thanksgiving to the Sunday after: 3 days' leave, no school missed.
  const t = tripCost(cal, "2027-11-20", "2027-11-28");
  assert.equal(t.leave, 3);
  assert.equal(t.missed, 0);
  assert.ok(t.around.includes("Thanksgiving"));
  // A plain week in October: Monday is a holiday, four days of each.
  assert.deepEqual([tripCost(cal, "2027-10-09", "2027-10-17").leave, tripCost(cal, "2027-10-09", "2027-10-17").missed], [4, 4]);
  // Holidays they don't get count as leave.
  const skip = buildCalendar({ from: 2027, to: 2027, skip: ["Indigenous Peoples' Day"] });
  assert.equal(tripCost(skip, "2027-10-09", "2027-10-17").leave, 5);
});

test("the best dates are in season and use the holidays", () => {
  const cal = buildCalendar({ from: 2027, to: 2028 });
  const [first] = bestWindows(cal, { days: 9, months: only(11) }, "2027-02-01", "2028-12-31");
  assert.equal(first.missed, 0);
  assert.ok(first.around.includes("Thanksgiving"));
  const windows = bestWindows(cal, { days: 7, months: all(3) }, "2027-02-01", "2028-12-31");
  assert.equal(windows.length, 4);
  for (const a of windows) for (const b of windows) if (a !== b) assert.ok(Math.abs(daysBetween(a.start, b.start)) >= 21);
  assert.deepEqual(bestWindows(cal, { days: 7, months: all(0) }, "2027-02-01", "2028-12-31"), []);
  assert.equal(season(only(6), "2027-06-28", "2027-07-01"), 9 / 4);
});

test("a wish about an event gets dates that catch it", () => {
  const cal = buildCalendar({ from: 2027, to: 2029 });
  const timed = { name: "Day of the Dead", dates: [{ start: "2027-10-31", end: "2027-11-02" }, { start: "2028-10-31", end: "2028-11-02" }] };
  const p = { id: "oaxaca", days: 7, months: only(11), timed, want: 1, cost: 1 };
  const range = { from: "2027-02-01", to: "2029-12-31" };
  const windows = bestWindows(cal, p, range.from, range.to);
  assert.deepEqual(windows.map((w) => w.start.slice(0, 4)).sort(), ["2027", "2028"]);
  for (const w of [...windows, ...fitTrips(cal, [p], range).picks]) assert.ok(timed.dates.some((t) => w.start <= t.start && w.end >= t.end), w.start);
  assert.equal(catches(timed, "2027-11-20", "2027-11-27"), false);
  assert.equal(catches(timed, "2029-11-20", "2029-11-27"), null);
  assert.equal(catches(null, "2027-11-20", "2027-11-27"), null);
  // Half the trip is enough for a long season, and known dates that have all
  // passed don't stop it being planned.
  const bloom = { name: "Blossom", dates: [{ start: "2027-03-25", end: "2027-04-08" }] };
  assert.equal(catches(bloom, "2027-04-04", "2027-04-13"), true);
  assert.equal(catches(bloom, "2027-04-05", "2027-04-14"), false);
  assert.ok(bestWindows(cal, { ...p, timed: bloom }, "2027-06-01", range.to).length);
});

test("no trip is suggested when they need to be home", () => {
  const visit = { name: "Grandma visits", start: "2027-07-01", end: "2027-08-20", kind: "home" };
  const cal = buildCalendar({ from: 2027, to: 2027, custom: [visit] });
  const p = { id: "banff", days: 7, months: only(6, 7, 8), want: 1, cost: 1 };
  const { picks } = fitTrips(cal, [p], { from: "2027-05-01", to: "2027-12-31" });
  assert.equal(picks.length, 1);
  for (const w of [...picks, ...bestWindows(cal, p, "2027-05-01", "2027-12-31")]) assert.ok(w.end < visit.start || w.start > visit.end, w.start);
  // It isn't time off either.
  assert.equal(tripCost(cal, "2027-08-02", "2027-08-06").leave, 5);
});

test("fitting trips keeps to the limits and leaves existing dates alone", () => {
  const cal = buildCalendar({ from: 2027, to: 2029 });
  const months = [1, 1, 2, 3, 3, 2, 2, 2, 3, 3, 2, 2];
  const places = [
    { id: "kyoto", days: 12, months, want: 6, cost: 12000 },
    { id: "banff", days: 7, months: only(6, 7, 8), want: 4, cost: 5000 },
    { id: "lisbon", days: 9, months, want: 3, cost: 8000 },
    { id: "maui", days: 6, months: all(2), want: 2, cost: 6000 },
    { id: "booked", days: 5, months, want: 1, cost: 3000, trip: { start: "2027-06-19", end: "2027-06-23" } },
  ];
  const opt = { from: "2027-02-15", to: "2029-12-31", tripsPerYear: 2, leavePerYear: 12, yearBudget: 18000, gapDays: 45 };
  const { picks, left } = fitTrips(cal, places, opt);
  assert.equal(picks.length + left.length, 4);
  assert.ok(!picks.some((p) => p.id === "booked"));
  const trips = [...picks.map((p) => ({ ...p, cost: places.find((x) => x.id === p.id).cost })), { start: "2027-06-19", end: "2027-06-23", leave: 3, cost: 3000 }];
  for (const y of ["2027", "2028", "2029"]) {
    const mine = trips.filter((t) => t.start.startsWith(y));
    assert.ok(mine.length <= 2, y);
    assert.ok(mine.reduce((a, t) => a + t.leave, 0) <= 12, y);
    assert.ok(mine.reduce((a, t) => a + t.cost, 0) <= 18000, y);
  }
  trips.sort((a, b) => a.start.localeCompare(b.start));
  for (let i = 1; i < trips.length; i++) assert.ok(daysBetween(trips[i - 1].end, trips[i].start) > 45);
  for (const p of picks) assert.equal(daysBetween(p.start, p.end) + 1, places.find((x) => x.id === p.id).days);
});

test("a place that can't fit says why", () => {
  const cal = buildCalendar({ from: 2027, to: 2027 });
  const opt = { from: "2027-01-10", to: "2027-12-31", tripsPerYear: 2, leavePerYear: 15 };
  const one = (p, o = {}) => fitTrips(cal, [{ id: "x", days: 7, months: all(3), want: 1, cost: 9000, ...p }], { ...opt, ...o }).left[0]?.why;
  assert.equal(one({ months: all(0) }), "season");
  assert.equal(one({}, { yearBudget: 5000 }), "money");
  assert.equal(one({ days: 40 }), "leave");
  assert.equal(one({}, { tripsPerYear: 0 }), "trips");
});

test("budgets add up from their lines", () => {
  const plan = { currency: "USD", budget: [{ low: 1000, high: 2000 }, { low: 500, high: 700 }] };
  assert.deepEqual(budgetOf(plan), { low: 1500, high: 2700, mid: 2100 });
  const t = totals([
    { status: "wish", plan, trip: { start: "2028-04-01", end: "2028-04-08" } },
    { status: "wish", plan },
    { status: "been", plan },
    { status: "wish", plan: { ...plan, currency: "INR" } },
    { status: "wish" },
  ], "USD");
  assert.deepEqual([t.mid, t.dated, t.undated, t.priced, t.unpriced, t.years.get(2028)], [4200, 2100, 2100, 2, 2, 2100]);
});

test("monthly saving covers every trip in time, not just the total", () => {
  const near = { start: "2027-07-01", cost: 6000 }, far = { start: "2029-01-01", cost: 2400 };
  const s = monthlySaving([far, near], 0, "2027-01-01");
  assert.equal(s.tightest, near);
  assert.ok(Math.abs(s.monthly - 6000 / (181 / 30.44)) < 0.01);
  assert.equal(monthlySaving([near, far], 10000, "2027-01-01").monthly, 0);
  assert.equal(monthlySaving([{ start: "2026-12-01", cost: 5000 }], 0, "2027-01-01").total, 0);
});

const reply = {
  name: "Kyoto", country: "Japan", flag: "🇯🇵", months: [1, 1, 2, 3, 3, 1, 0, 0, 1, 3, 3, 1], days: { min: 5, ideal: 8, max: 12 },
  todo: [{ title: "Fushimi Inari", what: "Go early.", kind: "culture", must: true }, { what: "no title" }],
  budget: [{ item: "Flights", low: 4200, high: 3000 }, { item: "Nothing", low: 0, high: 0 }, { item: "Stay", low: "1500", high: "2500" }],
};
const ctx = { currency: "USD", tasteAt: 5, now: 1 };

test("a plan is checked before it's kept", () => {
  const p = cleanPlan(reply, { ...ctx, sources: [{ title: "ok", url: "https://a.example" }, { title: "bad", url: "javascript:alert(1)" }] });
  assert.equal(p.todo.length, 1);
  assert.deepEqual(p.budget.map((l) => [l.item, l.low, l.high]), [["Flights", 3000, 4200], ["Stay", 1500, 2500]]);
  assert.deepEqual(p.sources.map((s) => s.url), ["https://a.example"]);
  assert.deepEqual(p.days, { min: 5, ideal: 8, max: 12 });
  assert.deepEqual(cleanPlan({ ...reply, days: { min: 9, ideal: 8, max: 3 } }, ctx).days, { min: 8, ideal: 8, max: 8 });
  for (const bad of [null, {}, { ...reply, months: [3, 3] }, { ...reply, budget: [] }, { ...reply, days: null }, { ...reply, todo: [] }]) {
    assert.throws(() => cleanPlan(bad, ctx), /incomplete/);
  }
});

test("a stay has a price range and a number of nights", () => {
  const stay = (x) => cleanPlan({ ...reply, stay: [{ title: "Hotel", ...x }] }, ctx).stay[0];
  assert.deepEqual(stay({ night: { low: 150, high: 110 }, nights: 3 }).night, { low: 110, high: 150 });
  assert.deepEqual(stay({ night: { high: 120 } }).night, { low: 120, high: 120 });
  // Older replies had one number, which was sometimes the nights.
  assert.equal(stay({ night: 2 }).night, null);
  assert.throws(() => readPicks({ eat: [], stay: [] }), /incomplete/);
});

test("ratings only count with the place's own Google Maps page", () => {
  const items = [{ title: "Green Point" }, { title: "San Agustin" }, { title: "Quechua" }, { title: "Made Up Inn" }, { title: "New Cafe" }];
  const url = (n) => `https://maps.google.com/maps?cid=${n}`;
  const pages = [{ name: "Green Point Restaurant", url: url(1) }, { name: "Hotel San Agustín", url: url(2) }, { name: "Quechua Hotel", url: "https://evil.example/maps" }, { name: "New Cafe", url: url(5) }];
  const got = readMaps(`Here they are:
1 | Green Point Restaurant | 4.74 stars | 4,438 reviews | Lovely garden
2 | Hotel San Agustin | 4.1 stars | 555 reviews |
3 | Quechua Hotel | 4.3 stars | 149 reviews | Good breakfast
4 | Made Up Inn | 5 stars | 900 reviews | Superb
5 | New Cafe | 9 stars | no reviews | -
9 | Green Point Restaurant | 1 star | 1 review | Not one we asked about`, pages, items);
  assert.deepEqual(got[0], { name: "Green Point Restaurant", url: url(1), rating: 4.7, reviews: 4438, said: "Lovely garden" });
  assert.equal(got[1].url, url(2));
  assert.equal(got[2], null);
  assert.equal(got[3], null);
  assert.deepEqual([got[4].url, got[4].rating, got[4].reviews], [url(5), 0, 0]);
  assert.deepEqual(readMaps(null, null, items), [null, null, null, null, null]);
});

test("every eat and stay links to Google Maps", () => {
  const plan = { ...cleanPlan(reply, ctx), name: "Kyoto", country: "Japan" };
  assert.equal(mapsLink({ title: "Café & Co", area: "Gion, Kyoto" }, plan), "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20%26%20Co%2C%20Gion%2C%20Kyoto%2C%20Japan");
  assert.equal(mapsLink({ title: "x", map: { url: "https://maps.google.com/maps?cid=1" } }, plan), "https://maps.google.com/maps?cid=1");
  const q = mapsAsk([{ title: "A" }, { title: "B", area: "Gion" }], plan);
  assert.ok(q.maps && !q.search);
  assert.match(q.prompt, /1\. A, Kyoto, Japan\n2\. B, Gion, Japan/);
  assert.match(picksAsk({ plan, settings: { taste: {} } }).system, /for all the nights together/);
});

test("plans go stale when preferences or currency change", () => {
  const plan = cleanPlan(reply, ctx);
  assert.equal(isStale({ plan }, { taste: { at: 5 }, currency: "USD" }), false);
  assert.equal(isStale({ plan }, { taste: { at: 6 }, currency: "USD" }), true);
  assert.equal(isStale({ plan }, { taste: { at: 5 }, currency: "INR" }), true);
  assert.equal(isStale({ plan, status: "been" }, { taste: { at: 6 }, currency: "USD" }), false);
});

test("preferences and requests reach the prompt, within the platform's limits", () => {
  const settings = { home: "Springfield", currency: "USD", taste: { text: `vegetarian ${"x".repeat(20000)}`, read: { food: ["vegetarian"] }, at: 1 } };
  const q = planAsk({ place: { ask: "Kyoto", asks: ["only five days"] }, settings, today: "2027-01-01" });
  assert.match(q.system, /Food: vegetarian/);
  assert.match(q.system, /Springfield/);
  assert.match(q.prompt, /only five days/);
  assert.ok(new TextEncoder().encode(q.system).length < 24 << 10);
});

test("progress follows the reply as it's written", () => {
  assert.equal(stageOf('{"name": "Kyoto"'), "Reading up on it…");
  assert.equal(stageOf('{"todo": [], "eat": [], "months": ['), "Working out the best season…");
});

test("preferences and dates from the model are checked", () => {
  assert.deepEqual(cleanTaste({ food: "vegetarian", loves: ["temples", 3, ""] }).food, ["vegetarian"]);
  assert.equal(cleanTaste({}), null);
  const { days } = cleanDays({ days: [
    { name: "Ski week", start: "2027-02-15", end: "2027-02-19", kind: "school" },
    { name: "Ski week", start: "2027-02-15", end: "2027-02-19", kind: "school" },
    { name: "Backwards", start: "2027-03-05", end: "2027-03-01" },
    { name: "Not a date", start: "2027-02-30", end: "2027-02-30" },
    { name: "Past", start: "2020-01-01", end: "2020-01-02" },
    { name: "Diwali", start: "2027-10-29" },
  ] }, "2027-01-01");
  assert.deepEqual(days.map((d) => [d.name, d.kind, d.end]), [["Ski week", "school", "2027-02-19"], ["Diwali", "holiday", "2027-10-29"]]);
  assert.ok(isDate("2028-02-29") && !isDate("2027-02-29"));
  assert.equal(addDays("2027-12-31", 1), "2028-01-01");
});

test("JSON is found in fenced or chatty replies", () => {
  assert.deepEqual(jsonIn('```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(jsonIn('Here you go: {"a": 1} Enjoy!'), { a: 1 });
  assert.equal(jsonIn("no"), null);
});
