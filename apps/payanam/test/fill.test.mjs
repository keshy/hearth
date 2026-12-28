import test from "node:test";
import assert from "node:assert/strict";
import { addDays, buildCalendar, daysBetween } from "../site/js/calendar.js";
import { daysAway, fillYear, leaveDays, optionsFor, slotsOf, used } from "../site/js/fill.js";

const cal = buildCalendar({ from: 2026, to: 2028 });
const all = (n) => Array(12).fill(n);
const place = (id, min, ideal, more = {}) => ({ id, days: { min, ideal, max: ideal + 1 }, months: all(3), want: 0, cost: 3000, ...more });
const near = place("near", 3, 4), city = place("city", 4, 5), far = place("far", 7, 8, { cost: 7000 }), isle = place("isle", 7, 7, { cost: 6000 });
const opt = { year: 2027, from: "2027-02-08", leave: 15 };
const picks = (plan) => plan.slots.filter((s) => s.pick).map((s) => s.pick);

test("a year's slots are its holiday weekends and school breaks", () => {
  const slots = slotsOf(cal, 2027), at = (n) => slots.find((s) => s.name.startsWith(n));
  assert.deepEqual([at("Presidents").start, at("Presidents").end, at("Presidents").name], ["2027-02-13", "2027-02-15", "Presidents' Day weekend"]);
  assert.deepEqual([at("Thanksgiving").start, at("Thanksgiving").end, at("Thanksgiving").typical], ["2027-11-20", "2027-11-28", true]);
  // Summer is long enough for several trips, and winter break runs into January.
  assert.equal(slots.filter((s) => s.name.startsWith("Summer")).length, 3);
  assert.ok(at("Winter").end > "2027-12-31");
  assert.ok(!slots.some((s) => s.start === "2027-01-01")); // that's the end of 2026's winter break
  assert.equal(at("Veterans").name, "Veterans Day"); // a Thursday, so no weekend
  // Without school, only the holidays count.
  assert.ok(slotsOf(buildCalendar({ from: 2026, to: 2028, school: false }), 2027).every((s) => !/break/.test(s.name)));
});

test("filling a year keeps within the leave, one trip a place, with time at home between", () => {
  const dated = [{ id: "peru", start: "2027-06-12", end: "2027-06-19", cost: 5000 }];
  for (const leave of [6, 10, 15, 30]) {
    const plan = fillYear(cal, [near, city, far, isle], dated, { ...opt, leave }), got = picks(plan);
    assert.ok(used(plan).leave <= leave);
    assert.equal(used(plan).trips, got.length + 1);
    assert.equal(new Set(got.map((k) => k.id)).size, got.length);
    const trips = [...got, ...dated].sort((a, b) => a.start.localeCompare(b.start));
    trips.slice(1).forEach((t, i) => assert.ok(daysBetween(trips[i].end, t.start) > 14, `${trips[i].end} ${t.start}`));
    for (const k of got) assert.ok(k.missed <= 1 && k.start >= opt.from && k.around.length);
  }
  // With leave to spare, everything goes somewhere, the long ones in long breaks.
  const got = picks(fillYear(cal, [near, city, far, isle], dated, { ...opt, leave: 30 }));
  assert.equal(got.length, 4);
  for (const k of got) if (k.days >= 7) assert.equal(k.missed, 0);
});

test("a budget, the season, events and dates at home are kept to", () => {
  const cheap = fillYear(cal, [near, city, far, isle], [], { ...opt, budget: 9500 });
  assert.ok(used(cheap).cost <= 9500 && picks(cheap).length >= 2);
  const only = (...ms) => all(0).map((_, i) => (ms.includes(i + 1) ? 3 : 0));
  const [july] = picks(fillYear(cal, [place("alps", 5, 6, { months: only(7) })], [], opt));
  assert.equal(july.start.slice(0, 7), "2027-07");
  assert.deepEqual(picks(fillYear(cal, [place("alps", 5, 6, { months: only(10) })], [], opt)), []); // no break long enough in October
  const home = buildCalendar({ from: 2026, to: 2028, custom: [{ name: "Grandma visits", start: "2027-06-20", end: "2027-08-31", kind: "home" }] });
  for (const k of picks(fillYear(home, [near, city, far, isle], [], opt))) assert.ok(k.end < "2027-06-20" || k.start > "2027-08-31");
  const fair = { name: "Fair", dates: [{ start: "2027-11-24", end: "2027-11-26" }] };
  const [k] = picks(fillYear(cal, [place("fair", 4, 5, { timed: fair })], [], opt));
  assert.ok(k.start <= "2027-11-24" && k.end >= "2027-11-26");
});

test("a slot can be swapped for anything else that still fits", () => {
  const plan = fillYear(cal, [near, city, far, isle], [], { ...opt, leave: 12 });
  const i = plan.slots.findIndex((s) => s.pick?.days >= 7);
  const { options } = optionsFor(plan, i);
  assert.ok(options.some((o) => o.id === plan.slots[i].pick.id));
  for (const o of options) {
    plan.slots[i].pick = o;
    assert.ok(used(plan).leave <= 12);
    assert.equal(new Set(picks(plan).map((k) => k.id)).size, picks(plan).length);
  }
  const alone = fillYear(cal, [far], [], opt), weekend = alone.slots.findIndex((s) => s.name.startsWith("Presidents"));
  assert.deepEqual(optionsFor(alone, weekend), { options: [], why: "none" });
});

test("the leave to ask for is the working days, in runs", () => {
  // Friday before the holiday weekend.
  assert.deepEqual(leaveDays(cal, "2027-10-08", "2027-10-11"), [{ start: "2027-10-08", end: "2027-10-08" }]);
  // Two weeks over Thanksgiving: the holiday and the weekends drop out.
  assert.deepEqual(leaveDays(cal, "2027-11-20", "2027-11-30"), [{ start: "2027-11-22", end: "2027-11-24" }, { start: "2027-11-29", end: "2027-11-30" }]);
  const plan = fillYear(cal, [near, city, far, isle], [], opt);
  for (const k of picks(plan)) assert.equal(leaveDays(cal, k.start, k.end).reduce((a, r) => a + daysBetween(r.start, r.end) + 1, 0), k.leave);
  assert.equal(addDays("2027-12-31", 1), "2028-01-01");
});

test("the days away include the flights a plan leaves out", () => {
  const days = { min: 3, ideal: 4, max: 5 };
  assert.deepEqual(daysAway({ days }), days);
  assert.deepEqual(daysAway({ days, away: { extra: 3, hours: 24 } }), { min: 6, ideal: 7, max: 8 });
});
