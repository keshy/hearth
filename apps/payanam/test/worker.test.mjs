import test from "node:test";
import assert from "node:assert/strict";
import { ask, finish, gaveUp, next, wantsLook, wantsPlan, wantsSheet } from "../site/js/worker.js";

const T = Date.UTC(2027, 0, 5, 20), MIN = 60000;
const settings = { home: "Springfield", currency: "USD", taste: { text: "", read: null, at: 0 } };
const plan = {
  name: "Kyoto", country: "Japan", flag: "🇯🇵", months: Array(12).fill(2), days: { min: 5, ideal: 8, max: 12 }, outline: [{ days: "1", title: "Arrive", what: "Rest." }],
  todo: [{ title: "Fushimi Inari", what: "Go early.", kind: "culture" }], eat: [{ title: "Green Point", area: "Gion" }], stay: [{ title: "Old Inn", area: "Gion" }, { title: "New Inn", area: "Gion" }],
  budget: [{ item: "Flights", low: 3000, high: 4200 }],
};
const wish = (more = {}) => ({ id: "k1", ask: "Kyoto", asks: [], added: 1, by: 0, status: "wish", want: [1, 0], plan: null, earlier: [], trip: null, notes: [], ...more });
const books = (...ps) => ({ settings, ...Object.fromEntries(ps.map((p) => [`p-${p.id}`, p])) });
const at = (now) => ({ now, running: [] });
const only = (data, now = T) => { const { asks } = next(data, at(now)); assert.equal(asks.length, 1, asks.map((a) => a.id).join()); return asks[0]; };
// Stored values go through JSON on the way in and out.
const done = (data, job, reply, now = T) => { const { save } = JSON.parse(JSON.stringify(finish(job, reply, structuredClone(data), at(now)))); Object.assign(data, save); return save; };
const AWAY = { home: "Springfield", hours: 14, extra: 1 };
const json = (v) => ({ text: JSON.stringify(v) });
const page = (n) => ({ name: n, url: `https://maps.google.com/maps?cid=${n.length}` });

test("a wish becomes a plan, then a poster and Maps ratings, with nobody there", () => {
  const data = books(wish());
  const first = next(data, at(T));
  assert.deepEqual([first.asks.map((a) => a.id), first.paint], [["plan:k1"], []]);
  assert.ok(first.asks[0].ask.search && first.asks[0].ask.prompt.includes("Kyoto"));
  done(data, first.asks[0], json(plan));
  const p = () => data["p-k1"];
  assert.equal(p().plan.name, "Kyoto");
  assert.ok(!wantsPlan(p()) && wantsLook(p()));
  assert.deepEqual(next(data, at(T)).asks.map((a) => a.id), ["away", "look:k1"]);
  p().plan.away = AWAY;

  const look = only(data);
  assert.deepEqual([look.id, look.note.missed], ["look:k1", [0, 1, 2]]);
  assert.equal(next(data, at(T)).paint[0].key, "poster-k1");
  done(data, look, { text: "1 | Green Point | 4.5 stars | 100 reviews | Good\n2 | Old Inn | 4.1 stars | 50 reviews | Quiet", places: [page("Green Point"), page("Old Inn")] });
  // One's missing, so only that one is asked for again, twice at most.
  const again = only(data);
  assert.deepEqual(again.note.missed, [2]);
  assert.equal(p().plan.looked, undefined);
  done(data, again, { text: "", places: [] });
  assert.equal(p().plan.looked, T);
  assert.deepEqual([p().plan.eat[0].map.rating, p().plan.stay[0].map.rating, p().plan.stay[1].map], [4.5, 4.1, null]);
  assert.ok(!p().look && !next(data, at(T)).asks.length);
});

test("a failure is tried again later, then left for them to ask", () => {
  const data = books(wish());
  let now = T, tries = 0;
  for (; tries < 20; tries++) {
    const { asks } = next(data, at(now));
    if (!asks.length) break;
    done(data, asks[0], tries % 2 ? { error: "the model call failed" } : { text: "sorry" }, now);
    assert.equal(next(data, at(now + 30000)).asks.length, 0, "tried again at once");
    now += 241 * MIN;
  }
  assert.equal(tries, 6);
  assert.ok(gaveUp(data["p-k1"].failed.plan) && !data["p-k1"].plan);
  ask(data["p-k1"], "plan", now);
  assert.ok(!data["p-k1"].failed);
  done(data, only(data, now), json(plan), now);
  assert.ok(data["p-k1"].plan && !data["p-k1"].writing);
});

test("what they change while a plan is written isn't lost", () => {
  const data = books(wish());
  done(data, only(data), json(plan));
  ask(data["p-k1"], "plan", T + 1);
  const job = only(data);
  Object.assign(data["p-k1"], { want: [3, 3], notes: [{ id: "n" }], asks: ["five days"], writing: T + 2 });
  done(data, job, json({ ...plan, name: "Kyoto again" }));
  const p = data["p-k1"];
  assert.deepEqual([p.want, p.notes.length, p.plan.name, p.earlier.length], [[3, 3], 1, "Kyoto again", 1]);
  assert.ok(wantsPlan(p), "the later request still stands");
  assert.match(only(data).ask.prompt, /five days/);
  // Removed meanwhile: it stays removed.
  delete data["p-k1"];
  assert.deepEqual(done(data, job, json(plan)), {});
});

const sheet = {
  from: ["SFO"], to: ["KIX"], adults: 2, ages: [], stays: [{ title: "Old Inn", area: "Gion", in: "2027-04-02", out: "2027-04-08" }],
  days: [{ date: "2027-04-01", title: "Fly" }, { date: "2027-04-02", title: "Land" }], tasks: [{ title: "Check passports", by: "2027-02-01" }],
};
const planned = () => { const data = books(wish()); done(data, only(data), json(plan)); Object.assign(data["p-k1"].plan, { looked: T, away: AWAY }); return data; };

test("a locked trip gets its sheet and its prices watched", () => {
  const data = planned(), p = () => data["p-k1"];
  p().trip = { start: "2027-04-01", end: "2027-04-08" };
  ask(p(), "sheet", T);
  const job = only(data);
  assert.equal(job.id, "sheet:k1");
  const save = done(data, job, json(sheet));
  assert.deepEqual(Object.keys(save).sort(), ["p-k1", "watch-k1"]);
  assert.equal(data["watch-k1"].flights.out, "2027-04-01");
  assert.ok(p().lock && !p().lockAsked);

  // Moved while its new sheet was being written: asked again, for the new dates.
  ask(p(), "sheet", T);
  const old = only(data);
  p().trip = { start: "2027-04-02", end: "2027-04-09" };
  assert.deepEqual(done(data, old, json(sheet)), {});
  assert.equal(only(data).note.start, "2027-04-02");
  // Unlocked meanwhile: it stays unlocked.
  delete p().lockAsked;
  assert.deepEqual(done(data, old, json(sheet)), {});
});

test("a trip that has started, or a plan being rewritten, doesn't get a sheet", () => {
  const data = planned(), p = data["p-k1"];
  Object.assign(p, { lockAsked: T, trip: { start: "2027-01-05", end: "2027-01-08" } });
  assert.ok(!wantsSheet(p, "2027-01-05"));
  assert.equal(next(data, at(T)).asks.length, 0);
  Object.assign(p, { trip: { start: "2027-04-01", end: "2027-04-08" }, writing: T });
  assert.equal(only(data).id, "plan:k1");
  assert.deepEqual(next(books({ ...p, status: "been" }), at(T)).asks, []);
});

test("what they wrote about themselves is read, for the words as they are now", () => {
  const data = { settings: { ...settings, leave: 9, taste: { text: "vegetarian", read: null, at: 5 } } };
  const job = only(data);
  assert.equal(job.id, "taste");
  assert.deepEqual(finish(job, json({ food: ["vegetarian"] }), { settings: { ...data.settings, taste: { text: "vegan", read: null, at: 6 } } }, at(T)), { save: {} });
  done(data, job, { error: "no" });
  assert.equal(next(data, at(T + MIN / 2)).asks.length, 0);
  done(data, only(data, T + 2 * MIN), json({ food: ["vegetarian"] }));
  assert.deepEqual([data.settings.taste.read.food, data.settings.leave, data.settings.taste.failed], [["vegetarian"], 9, undefined]);
  assert.equal(next(data, at(T)).asks.length, 0);
  assert.deepEqual(next({}, at(T)), { asks: [], paint: [] });
});

test("how long it takes to get there is found for every place together, for the home they have", () => {
  const data = books(wish(), wish({ id: "k2", ask: "Osaka" })), trip = (n, more) => ({ n, hours: 14, arrive: 1, nights: 7, back: 0, ...more });
  for (const a of next(data, at(T)).asks) done(data, a, json({ ...plan, away: undefined }));
  const away = (now = T) => next(data, at(now)).asks.find((a) => a.id === "away");
  const job = away();
  assert.deepEqual(job.note.of.map((x) => x.p), ["k1", "k2"]);
  assert.match(job.ask.system, /Springfield/);
  // An 8 day plan with 7 nights there, and an overnight flight before them.
  // The second's numbers make no sense, so only it is asked for again, later.
  done(data, job, json({ trips: [trip(2, { nights: 40 }), trip(1)] }));
  assert.deepEqual(data["p-k1"].plan.away, { hours: 14, extra: 1, home: "Springfield" });
  assert.ok(!data["p-k2"].plan.away && data["p-k2"].failed.away && !away());
  assert.deepEqual(away(T + 2 * MIN).note.of.map((x) => x.p), ["k2"]);
  done(data, away(T + 2 * MIN), json({ trips: [trip(1, { arrive: 2, back: 1 })] }));
  assert.equal(data["p-k2"].plan.away.extra, 3);
  assert.ok(!data["p-k2"].failed && !away());
  // Moving house means asking again, and an answer for the old home is dropped.
  data.settings = { ...settings, home: "Shelbyville" };
  assert.equal(away().note.of.length, 2);
  assert.deepEqual(done(data, job, json({ trips: [trip(1), trip(2)] })), {});
  // It waits while other plans are on their way, to ask once for them all.
  ask(data["p-k1"], "plan", T);
  assert.ok(!away());
});
