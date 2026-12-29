import test from "node:test";
import assert from "node:assert/strict";
import { buildCalendar } from "../site/js/calendar.js";
import { NO_RULES, fillYear, used } from "../site/js/fill.js";
import { assistAsk, chips, outcome, readAssist, starters, tripsOf } from "../site/js/assist.js";

const cal = buildCalendar({ from: 2026, to: 2028 });
const place = (id, min, ideal, more = {}) => ({ id, days: { min, ideal, max: ideal + 1 }, months: Array(12).fill(3), want: 0, cost: 3000, abroad: true, ...more });
const near = place("near", 3, 4, { abroad: false }), city = place("city", 4, 5), far = place("far", 8, 9, { cost: 7000 }), isle = place("isle", 7, 7, { cost: 6000 });
const all = [near, city, far, isle], opt = { year: 2027, from: "2027-02-08", leave: 30 };
const year = (rules = {}, more = {}, dated = []) => fillYear(cal, all, dated, { ...opt, ...more, rules });
const at = (plan, id) => tripsOf(plan).get(id), slotOf = (plan, id) => plan.slots.find((s) => s.pick?.id === id)?.name;
const words = { name: (id) => id[0].toUpperCase() + id.slice(1), range: (a, b) => `${a} to ${b}`, money: (n) => `$${n}` };

test("limits on the year are kept to, counting what's on the calendar", () => {
  assert.equal(used(year()).trips, 4);
  assert.equal(used(year({ abroad: 1 })).abroad, 1);
  assert.equal(used(year({ trips: 2 })).trips, 2);
  assert.ok(used(year({ leave: 4 })).leave <= 4);
  assert.ok(used(year({ budget: 9000 })).cost <= 9000);
  const dated = [{ id: "peru", start: "2027-06-12", end: "2027-06-19", cost: 5000, abroad: true }];
  const one = year({ abroad: 1 }, {}, dated);
  assert.deepEqual([...tripsOf(one).keys()].sort(), ["near", "peru"]);
});

test("places go where they're asked to, or say why not", () => {
  const winter = year({ put: [{ id: "city", slot: "Winter break", days: null }] });
  assert.equal(slotOf(winter, "city"), "Winter break");
  const dates = year({ put: [{ id: "city", start: "2027-09-20", end: "2027-09-26" }] });
  assert.deepEqual([at(dates, "city").start, at(dates, "city").end, slotOf(dates, "city")], ["2027-09-20", "2027-09-26", "Your dates"]);
  // Eight days can't go around a weekend without missing school.
  const [no] = year({ put: [{ id: "far", slot: "Presidents' Day weekend", days: null }] }).unmet;
  assert.deepEqual([no.id, no.why, no.needs], ["far", "none", 8]);
  assert.ok(no.missed > 1);
  // Allowing that many is enough to make it fit.
  const yes = year({ missed: no.missed, put: [{ id: "far", slot: "Presidents' Day weekend", days: null }] });
  assert.deepEqual([yes.unmet, slotOf(yes, "far")], [[], "Presidents' Day weekend"]);
  assert.equal(year({ put: [{ id: "far", slot: "", days: null }] }, { leave: 0 }).unmet[0].why, "leave");
  assert.equal(year({ put: [{ id: "far", start: "2027-01-03", end: "2027-01-12" }] }).unmet[0].why, "dates");
});

test("places left out, breaks at home and blocked dates stay empty", () => {
  assert.equal(at(year({ leaveOut: ["isle"] }), "isle"), undefined);
  assert.equal(year({ stay: ["Winter break"] }).slots.find((s) => s.name === "Winter break").pick, null);
  for (const t of tripsOf(year({ blocked: [{ start: "2027-06-01", end: "2027-08-31" }] })).values()) assert.ok(t.end < "2027-06-01" || t.start > "2027-08-31");
});

test("a rearranged year keeps what it can of the one before", () => {
  const before = year(), again = year({}, { prev: before });
  assert.deepEqual([...tripsOf(again).values()].map((t) => [t.id, t.start]), [...tripsOf(before).values()].map((t) => [t.id, t.start]));
});

const places = all.map((p) => ({ id: p.id, want: [1, 2], status: "wish", trip: null, plan: { name: words.name(p.id), country: "Somewhere", tagline: "Nice.", months: p.months, days: p.days } }));

test("what comes back is checked against the places and breaks there are", () => {
  const fill = year(), n = fill.slots.findIndex((s) => s.name === "Winter break") + 1;
  const { system, prompt } = assistAsk({ message: "Near at Christmas", places, fill, settings: { currency: "USD", people: ["A", "B"], home: "" }, today: "2027-01-01" });
  assert.match(system, /JSON only/);
  assert.match(prompt, /1\. Near, Somewhere/);
  assert.match(prompt, new RegExp(`${n}\\. Winter break`));
  const got = readAssist({ say: "Near, then.", rules: { abroad: "2", budget: 0, put: [{ place: 1, slot: n }, { place: 99, slot: 1 }, { place: 2, start: "2027-09-20", end: "2027-09-26" }, { place: 3, slot: 999, start: "soon", end: "later" }], leave_out: [1, 4, 77], stay_home: [n, 1], blocked: [{ start: "2027-10-01", end: "2027-10-31" }, { start: "x" }] }, add: ["Lisbon", 7] }, { places, fill });
  assert.deepEqual(got.add, ["Lisbon"]);
  assert.deepEqual(got.rules, { ...NO_RULES, abroad: 2, put: [{ id: "near", slot: "Winter break", days: null }, { id: "city", start: "2027-09-20", end: "2027-09-26" }, { id: "far", slot: "", days: null }],
    leaveOut: ["isle"], stay: [fill.slots[0].name], blocked: [{ start: "2027-10-01", end: "2027-10-31" }] });
  const october = fill.slots.findIndex((s) => s.start.startsWith("2027-10")) + 1;
  assert.deepEqual(readAssist({ say: "x", rules: { stay_home: [october, n], blocked: [{ start: "2027-10-01", end: "2027-10-31" }] } }, { places, fill }).rules.stay, ["Winter break"]);
  assert.equal(readAssist({ say: "It needs ten days." }, { places, fill }).rules, fill.rules); // a question changes nothing
  for (const bad of [null, {}, "x", []]) assert.equal(readAssist(bad, { places, fill }), null);
});

test("each rule shows as a tag that takes just itself back", () => {
  const rules = { ...NO_RULES, abroad: 2, missed: 0, put: [{ id: "far", slot: "Winter break", days: null }], leaveOut: ["isle"], stay: ["Spring break"] };
  const tags = chips(rules, { ...words, unmet: [{ id: "far", why: "leave" }] });
  assert.deepEqual(tags.map((t) => t.text), ["At most 2 abroad", "No school missed", "Far for Winter break (doesn't fit)", "Not Isle", "Home for Spring break"]);
  const r = structuredClone(rules);
  for (const t of tags) t.undo(r);
  assert.deepEqual(r, NO_RULES);
  assert.deepEqual(chips(NO_RULES, words), []);
});

test("the reply is what really happened", () => {
  const before = year(), say = "Doing that.";
  const less = outcome(before, year({ leaveOut: ["isle"] }, { prev: before }), { ...words, say });
  assert.match(less, /^Doing that\. .*Out: Isle\./);
  // The model's sentence goes when it turned out not to be possible, and the news is only given once.
  const put = [{ id: "far", slot: "Presidents' Day weekend", days: null }], stuck = year({ put }, { prev: before }), no = outcome(before, stuck, { ...words, say });
  assert.ok(!no.includes(say));
  assert.match(no, /Couldn't fit Far into Presidents' Day weekend: it needs at least 8 days away, which would mean missing \d+ school days\./);
  assert.ok(!outcome(stuck, year({ put, stay: ["Winter break"] }, { prev: stuck }), { ...words, say }).includes("Couldn't"));
  assert.match(outcome(before, year({ put: [{ id: "city", start: "2027-09-20", end: "2027-09-26" }] }, { prev: before }), words), /City on those dates takes 5 days of leave and 5 school days\./);
  assert.equal(outcome(before, before, words), "The year stays as it was.");
  assert.ok(starters(before, { trips: 3 }).includes("Keep it to 3 trips"));
});
