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

// choices lists the trips that could go in a slot, the best few for each
// place. places: [{id, days: {min, ideal, max}, months, timed, want, cost}]
function choices(cal, slot, places, from) {
  const out = [];
  for (const p of places) {
    const mine = [];
    for (let start = addDays(slot.start, -slot.lead); start <= slot.end; start = addDays(start, 1)) {
      if (start < from) continue;
      for (let days = p.days.min; days <= p.days.max; days++) {
        const end = addDays(start, days - 1);
        if (end < slot.start || cal.home.some((h) => h.start <= end && h.end >= start)) continue;
        const c = tripCost(cal, start, end);
        if (c.missed > MISSED || !c.around.length) continue;
        const hit = catches(p.timed, start, end), s = hit ? 3 : season(p.months, start, end);
        if (hit === false || s < 1) continue;
        const off = days - p.days.ideal;
        const value = (s / 3) * 100 + p.want * 8 - (off < 0 ? -off * 10 : off * 3) - c.missed * 12 - c.leave * 3 - p.cost / 1500;
        mine.push({ id: p.id, start, end, days, season: s, cost: p.cost, value, ...c });
      }
    }
    out.push(...mine.sort((a, b) => b.value - a.value || a.start.localeCompare(b.start)).slice(0, 6));
  }
  return out;
}

const near = (a, b) => a.start <= addDays(b.end, GAP) && a.end >= addDays(b.start, -GAP);

// fillYear picks the set of trips that makes the most of a year, within its
// leave and budget, going to each place once. Trips with dates stay put.
//   dated: [{id, start, end, cost}]
// Returns {year, limits, slots}, each slot with its choices and pick (or null).
export function fillYear(cal, places, dated, { year, from, leave, budget = 0 }) {
  const slots = slotsOf(cal, year).filter((s) => s.end >= from)
    .map((s) => ({ ...s, planned: dated.filter((t) => t.start <= s.end && t.end >= s.start).map((t) => t.id), choices: choices(cal, s, places, from), pick: null }));
  const fixed = dated.map((t) => ({ ...t, leave: tripCost(cal, t.start, t.end).leave }));
  const plan = { year, limits: { leave, budget }, fixed, slots };
  const spent = used(plan);
  let states = [{ value: 0, leave: spent.leave, cost: spent.cost, picks: [] }];
  slots.forEach((slot, i) => {
    const open = slot.choices.filter((c) => c.season >= GOOD && !fixed.some((t) => near(c, t)));
    const next = [...states];
    for (const s of states) for (const c of open) {
      const last = s.picks.at(-1)?.c;
      if (s.leave + c.leave > leave || (budget && s.cost + c.cost > budget) || (last && near(c, last)) || s.picks.some((x) => x.c.id === c.id)) continue;
      next.push({ value: s.value + c.value, leave: s.leave + c.leave, cost: s.cost + c.cost, picks: [...s.picks, { i, c }] });
    }
    // Keep the best few for each amount of leave and money spent, so saving
    // some for later in the year stays an option.
    const kept = new Map();
    states = next.sort((a, b) => b.value - a.value).filter((s) => {
      const k = `${s.leave}/${budget ? Math.floor((s.cost / budget) * 6) : 0}`, n = kept.get(k) || 0;
      kept.set(k, n + 1);
      return n < 25;
    });
  });
  for (const { i, c } of states.reduce((a, b) => (b.value > a.value ? b : a)).picks) slots[i].pick = c;
  return plan;
}

// used adds up the year's leave and money, without one slot if asked.
export function used(plan, but = -1) {
  const all = [...plan.fixed.filter((t) => yearOf(t.start) === plan.year), ...plan.slots.filter((s, i) => s.pick && i !== but).map((s) => s.pick)];
  return { trips: all.length, leave: all.reduce((a, t) => a + t.leave, 0), cost: all.reduce((a, t) => a + t.cost, 0) };
}

// optionsFor is what else could go in a slot with the rest of the year as it
// is, best first, one for each place. why says what stops the others.
export function optionsFor(plan, i) {
  const { leave, cost } = used(plan, i), { limits } = plan, others = plan.slots.filter((s, j) => s.pick && j !== i).map((s) => s.pick);
  const blocked = { close: 0, leave: 0, money: 0, used: 0 }, best = new Map();
  for (const c of plan.slots[i].choices) {
    if (others.some((o) => o.id === c.id)) blocked.used++;
    else if ([...plan.fixed, ...others].some((t) => near(c, t))) blocked.close++;
    else if (leave + c.leave > limits.leave) blocked.leave++;
    else if (limits.budget && cost + c.cost > limits.budget) blocked.money++;
    else if (!best.has(c.id) || c.value > best.get(c.id).value) best.set(c.id, c);
  }
  const options = [...best.values()].sort((a, b) => b.value - a.value);
  // A choice short of leave or money has passed the other tests, so that's
  // what would open the slot.
  const why = options.length ? "" : ["leave", "money", "close", "used"].find((k) => blocked[k]) || "none";
  return { options, why };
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
