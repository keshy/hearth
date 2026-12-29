// Filling a year: which of the places we've researched fits each holiday
// weekend and school break, and the days of leave that takes. Pure functions,
// on the calendar from calendar.js.

import { addDays, catches, daysBetween, season, tripCost, weekday, yearOf } from "./calendar.js";

const GAP = 14;        // days at home between trips
const MISSED = 1;      // school days a trip may cost
const GOOD = 1.5;      // the season a trip needs for us to pick it; 1 is enough to offer it
const LONG = 28;       // a break longer than this is offered month by month
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

// daysAway is how long a trip takes from leaving home to being back. A plan's
// own days don't always count the flights; plan.away says what to add.
export function daysAway(plan) {
  const extra = plan.away?.extra || 0;
  return { min: plan.days.min + extra, ideal: plan.days.ideal + extra, max: plan.days.max + extra };
}

const free = (cal, d) => weekday(d) % 6 === 0 || cal.holiday.has(d) || cal.out.has(d);

// slotsOf finds the stretches of a year when we could be away: weekends with a
// holiday on them, and school breaks. Winter break belongs to the year it
// starts in.
export function slotsOf(cal, year) {
  const slots = [];
  let d = `${year}-01-01`;
  if (free(cal, addDays(d, -1))) while (free(cal, d)) d = addDays(d, 1);
  for (; yearOf(d) === year; d = addDays(d, 1)) {
    if (!free(cal, d)) continue;
    const start = d, school = new Set(), off = new Set();
    for (; free(cal, d); d = addDays(d, 1)) {
      if (cal.out.has(d)) school.add(cal.out.get(d));
      if (cal.holiday.has(d)) off.add(cal.holiday.get(d));
    }
    const end = addDays(d, -1), days = daysBetween(start, end) + 1;
    if (!school.size && !off.size) continue;
    const name = school.size ? [...school].join(" and ") : `${[...off].join(" and ")}${days >= 3 ? " weekend" : ""}`;
    const typical = cal.events.some((e) => e.typical && e.start <= end && e.end >= start);
    if (days <= LONG) { slots.push({ name, start, end, typical, lead: 2 }); continue; }
    for (let a = start; a <= end;) {
      const [y, m] = a.split("-").map(Number), next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
      const b = next > end ? end : addDays(next, -1);
      slots.push({ name: `${name}, ${MONTHS[m - 1]}`, start: a, end: b, typical, lead: a === start ? 2 : 0 });
      a = next;
    }
  }
  return slots;
}

// Rules are what they've asked of a year, in words (see assist.js) or by
// choosing in a slot. Slots go by name, which is unique within a year.
//   abroad, trips, leave, budget   limits for the year, or null
//   missed   school days a trip may cost       gap   days at home between trips
//   put      [{id, slot, start, end, days}]    a place that has to be in it: in a slot, on exact dates, or anywhere
//   leaveOut [id]     stay [slot]     blocked [{start, end}]     move [id] (on the calendar, but may move)
export const NO_RULES = { abroad: null, trips: null, leave: null, budget: null, missed: MISSED, gap: GAP, put: [], leaveOut: [], stay: [], blocked: [], move: [] };

const overlaps = (a, b) => a.start <= b.end && a.end >= b.start;

// tripOn is a place's trip on given dates, with what it costs them.
function tripOn(cal, p, start, end) {
  const c = tripCost(cal, start, end), days = daysBetween(start, end) + 1, hit = catches(p.timed, start, end);
  return { id: p.id, start, end, days, hit, season: hit ? 3 : season(p.months, start, end), cost: p.cost, abroad: Boolean(p.abroad), ...c };
}

// choices lists the trips that could go in a slot, the best few for each
// place. places: [{id, days: {min, ideal, max}, months, timed, want, cost, abroad}]
function choices(cal, slot, places, from, rules) {
  const out = [];
  for (const p of places) {
    const put = rules.put.find((x) => x.id === p.id && !x.start), mine = [];
    if (put?.slot && put.slot !== slot.name) continue;
    const [least, most] = put?.days ? [put.days, put.days] : [p.days.min, p.days.max];
    for (let start = addDays(slot.start, -slot.lead); start <= slot.end; start = addDays(start, 1)) {
      if (start < from) continue;
      for (let days = least; days <= most; days++) {
        const end = addDays(start, days - 1), t = { start, end };
        if (end < slot.start || cal.home.some((h) => overlaps(h, t)) || rules.blocked.some((b) => overlaps(b, t))) continue;
        const c = tripOn(cal, p, start, end);
        if (c.missed > rules.missed || !c.around.length) continue;
        // Any time of year will do for a place they've asked for by name.
        if (!put && (c.hit === false || c.season < 1)) continue;
        const off = days - p.days.ideal;
        const value = (c.season / 3) * 100 + p.want * 8 - (off < 0 ? -off * 10 : off * 3) - c.missed * 12 - c.leave * 3 - p.cost / 1500 + (put ? 1000 : 0);
        mine.push({ ...c, value });
      }
    }
    out.push(...mine.sort((a, b) => b.value - a.value || a.start.localeCompare(b.start)).slice(0, 6));
  }
  return out;
}

const near = (a, b, gap) => a.start <= addDays(b.end, gap) && a.end >= addDays(b.start, -gap);

// fillYear picks the set of trips that makes the most of a year, within its
// limits and rules, going to each place once. Trips with dates stay put.
//   dated: [{id, start, end, cost, abroad}]
//   prev   the year as it was, which is kept to where nothing's gained by changing it
// Returns {year, rules, limits, fixed, slots, unmet}: each slot with its
// choices and pick (or null), and what they asked for that couldn't be done.
export function fillYear(cal, places, dated, { year, from, leave, budget = 0, rules: asked = {}, prev = null }) {
  const rules = { ...NO_RULES, ...asked }, unmet = [];
  const limits = { leave: rules.leave ?? leave, budget: rules.budget ?? budget, trips: rules.trips ?? Infinity, abroad: rules.abroad ?? Infinity, gap: rules.gap };
  const fixed = dated.map((t) => ({ ...tripOn(cal, { months: [], ...t }, t.start, t.end) }));
  const going = places.filter((p) => !rules.leaveOut.includes(p.id) && !dated.some((t) => t.id === p.id));
  // Trips on exact dates go in first, whatever they cost.
  const pins = [];
  for (const x of rules.put.filter((y) => y.start)) {
    const p = going.find((y) => y.id === x.id);
    if (!p) continue;
    const t = tripOn(cal, p, x.start, x.end), clash = [...fixed, ...pins].find((y) => overlaps(y, t));
    if (x.start < from || yearOf(x.start) !== year) unmet.push({ id: x.id, why: "dates" });
    else if (clash) unmet.push({ id: x.id, why: "clash", with: clash.id });
    else pins.push({ ...t, value: 1000 });
  }
  const loose = going.filter((p) => !rules.put.some((x) => x.id === p.id && x.start));
  const was = new Map((prev?.slots || []).filter((s) => s.pick).map((s) => [s.pick.id, s.pick]));
  const slots = slotsOf(cal, year).filter((s) => s.end >= from).map((s) => {
    const list = choices(cal, s, loose, from, rules);
    const theirs = rules.put.some((x) => x.slot === s.name && list.some((c) => c.id === x.id));
    return { ...s, planned: fixed.filter((t) => overlaps(t, s)).map((t) => t.id), stay: rules.stay.includes(s.name), choices: list, theirs, pick: null };
  });
  const plan = { year, rules, limits, fixed, slots, unmet };
  const set = [...fixed, ...pins], put = new Set(rules.put.map((x) => x.id));
  const begin = tally([...fixed.filter((t) => yearOf(t.start) === year), ...pins]);
  let states = [{ value: 0, ...begin, picks: [] }];
  const width = Number.isFinite(limits.trips) || Number.isFinite(limits.abroad) ? 10 : 25;
  slots.forEach((slot, i) => {
    const open = slot.stay ? [] : slot.choices.filter((c) => (c.season >= GOOD || put.has(c.id)) && !set.some((t) => near(c, t, limits.gap)) && (!slot.theirs || rules.put.some((x) => x.id === c.id && x.slot === slot.name)));
    const next = [...states];
    for (const s of states) for (const c of open) {
      const last = s.picks.at(-1)?.c;
      if (!within(s, c, limits) || (last && near(c, last, limits.gap)) || s.picks.some((x) => x.c.id === c.id)) continue;
      // Keep what they had, unless something else is clearly better.
      const old = was.get(c.id), same = old ? (old.start === c.start && old.end === c.end ? 60 : overlaps(old, c) ? 45 : 10) : 0;
      next.push({ value: s.value + c.value + same, leave: s.leave + c.leave, cost: s.cost + c.cost, trips: s.trips + 1, abroad: s.abroad + (c.abroad ? 1 : 0), picks: [...s.picks, { i, c }] });
    }
    // Keep the best few for each amount of leave, money and trips used, so
    // saving some for later in the year stays an option.
    const kept = new Map();
    states = next.sort((a, b) => b.value - a.value).filter((s) => {
      const k = [s.leave, limits.budget ? Math.floor((s.cost / limits.budget) * 6) : 0, Number.isFinite(limits.trips) ? s.trips : 0, Number.isFinite(limits.abroad) ? s.abroad : 0].join("/"), n = kept.get(k) || 0;
      kept.set(k, n + 1);
      return n < width;
    });
  });
  for (const { i, c } of states.reduce((a, b) => (b.value > a.value ? b : a)).picks) slots[i].pick = c;
  for (const c of pins) slots.push({ name: "Your dates", start: c.start, end: c.end, typical: false, planned: [], choices: [c], pick: c, own: true });
  slots.sort((a, b) => a.start.localeCompare(b.start));
  for (const x of rules.put) {
    if (x.start || !going.some((p) => p.id === x.id) || slots.some((s) => s.pick?.id === x.id)) continue;
    const why = whyNot(plan, x), p = going.find((y) => y.id === x.id);
    unmet.push({ id: x.id, slot: x.slot || "", why, ...(why === "none" ? { needs: x.days || p.days.min, missed: leastMissed(cal, slots, p, from, rules) } : {}) });
  }
  return plan;
}

const tally = (l) => ({ trips: l.length, abroad: l.filter((t) => t.abroad).length, leave: l.reduce((a, t) => a + t.leave, 0), cost: l.reduce((a, t) => a + t.cost, 0) });

// short names the first limit a trip would break, on top of what's used.
function short(u, c, limits) {
  if (u.leave + c.leave > limits.leave) return "leave";
  if (limits.budget && u.cost + c.cost > limits.budget) return "money";
  if (u.trips + 1 > limits.trips) return "trips";
  if (c.abroad && u.abroad + 1 > limits.abroad) return "abroad";
  return "";
}
const within = (u, c, limits) => !short(u, c, limits);

// used adds up the year, without one slot if asked.
export function used(plan, but = -1) {
  return tally([...plan.fixed.filter((t) => yearOf(t.start) === plan.year), ...plan.slots.filter((s, i) => s.pick && i !== but).map((s) => s.pick)]);
}

// What stops a trip, most fixable first: it has passed the tests after its own.
const ORDER = ["leave", "money", "trips", "abroad", "close", "used"];

// optionsFor is what else could go in a slot with the rest of the year as it
// is, best first, one for each place. why says what stops the others.
export function optionsFor(plan, i) {
  const u = used(plan, i), others = plan.slots.filter((s, j) => s.pick && j !== i).map((s) => s.pick);
  const blocked = new Set(), best = new Map();
  for (const c of plan.slots[i].choices) {
    if (others.some((o) => o.id === c.id)) blocked.add("used");
    else if ([...plan.fixed, ...others].some((t) => near(c, t, plan.limits.gap))) blocked.add("close");
    else if (short(u, c, plan.limits)) blocked.add(short(u, c, plan.limits));
    else if (!best.has(c.id) || c.value > best.get(c.id).value) best.set(c.id, c);
  }
  const options = [...best.values()].sort((a, b) => b.value - a.value);
  if (plan.slots[i].own) return { options: [plan.slots[i].choices[0]], why: "" };
  return { options, why: options.length ? "" : ORDER.find((k) => blocked.has(k)) || "none" };
}

// whyNot is why a place they asked for isn't in the year.
function whyNot(plan, { id, slot }) {
  const blocked = new Set();
  plan.slots.forEach((s, i) => {
    if (slot && s.name !== slot) return;
    const u = used(plan, i), others = plan.slots.filter((x, j) => x.pick && j !== i).map((x) => x.pick);
    for (const c of s.choices) if (c.id === id) blocked.add([...plan.fixed, ...others].some((t) => near(c, t, plan.limits.gap)) ? "close" : short(u, c, plan.limits) || "close");
  });
  return ORDER.find((k) => blocked.has(k)) || "none";
}

// leastMissed is the fewest school days a trip would cost where they want it,
// or null if it can't go there whatever it costs.
function leastMissed(cal, slots, p, from, rules) {
  const put = rules.put.find((x) => x.id === p.id);
  const all = slots.filter((s) => !s.own && !s.stay && (!put?.slot || s.name === put.slot)).flatMap((s) => {
    const least = [];
    for (let start = addDays(s.start, -s.lead); start <= s.end; start = addDays(start, 1)) {
      const end = addDays(start, (put?.days || p.days.min) - 1), t = { start, end };
      if (start >= from && end >= s.start && !cal.home.some((h) => overlaps(h, t)) && !rules.blocked.some((b) => overlaps(b, t))) least.push(tripOn(cal, p, start, end).missed);
    }
    return least;
  });
  return all.length ? Math.min(...all) : null;
}

// leaveDays are the working days a trip takes, in runs: [{start, end}].
export function leaveDays(cal, start, end) {
  const runs = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (weekday(d) % 6 === 0 || cal.holiday.has(d)) continue;
    const last = runs.at(-1);
    if (last && addDays(last.end, 1) === d) last.end = d; else runs.push({ start: d, end: d });
  }
  return runs;
}
