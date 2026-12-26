// Holidays, school breaks, and fitting trips into them. Pure functions; every
// date is a "YYYY-MM-DD" string and all arithmetic is in UTC, so nothing
// shifts with the device's time zone.

const DAY = 86400000;
const ms = (d) => Date.parse(`${d}T00:00:00Z`);
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "") && !Number.isNaN(ms(d)) && iso(ms(d)) === d;
export const addDays = (d, n) => iso(ms(d) + n * DAY);
export const daysBetween = (a, b) => Math.round((ms(b) - ms(a)) / DAY);
export const weekday = (d) => new Date(ms(d)).getUTCDay(); // 0 is Sunday
export const yearOf = (d) => Number(d.slice(0, 4));
const isWeekend = (d) => weekday(d) % 6 === 0;

// today in the device's own time zone, as a date string.
export function localToday(now = new Date()) {
  return ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

// nth weekday of a month: nth(2027, 1, 1, 3) is the third Monday of January.
function nth(y, m, wd, n) {
  const first = ymd(y, m, 1);
  return addDays(first, ((wd - weekday(first) + 7) % 7) + (n - 1) * 7);
}
function lastMonday(y, m) {
  let d = addDays(m === 12 ? ymd(y + 1, 1, 1) : ymd(y, m + 1, 1), -1);
  while (weekday(d) !== 1) d = addDays(d, -1);
  return d;
}
const mondayFrom = (d) => addDays(d, (8 - weekday(d)) % 7);
// Fixed-date holidays on a weekend are taken on the nearest weekday.
const observed = (d) => (weekday(d) === 6 ? addDays(d, -1) : weekday(d) === 0 ? addDays(d, 1) : d);

// usHolidays lists the days off for a year's US public holidays, plus the
// day after Thanksgiving, which most employers give.
export function usHolidays(y) {
  const thanks = nth(y, 11, 4, 4);
  return [
    ["New Year's Day", observed(ymd(y, 1, 1))],
    ["Martin Luther King Jr. Day", nth(y, 1, 1, 3)],
    ["Presidents' Day", nth(y, 2, 1, 3)],
    ["Memorial Day", lastMonday(y, 5)],
    ["Juneteenth", observed(ymd(y, 6, 19))],
    ["Independence Day", observed(ymd(y, 7, 4))],
    ["Labor Day", nth(y, 9, 1, 1)],
    ["Indigenous Peoples' Day", nth(y, 10, 1, 2)],
    ["Veterans Day", observed(ymd(y, 11, 11))],
    ["Thanksgiving", thanks],
    ["Day after Thanksgiving", addDays(thanks, 1)],
    ["Christmas", observed(ymd(y, 12, 25))],
  ].map(([name, date]) => ({ name, start: date, end: date, kind: "holiday" }));
}
export const US_HOLIDAY_NAMES = usHolidays(2027).map((h) => h.name);

// typicalBreaks are when US schools are usually out. They're a stand-in until
// the real school calendar is added, and marked as such.
export function typicalBreaks(y) {
  const winter = mondayFrom(ymd(y, 12, 18));
  const spring = mondayFrom(ymd(y, 4, 1));
  const summer = mondayFrom(ymd(y, 6, 8));
  const thanksMonday = addDays(nth(y, 11, 4, 4), -3);
  return [
    ["Spring break", spring, addDays(spring, 4)],
    ["Summer break", summer, addDays(mondayFrom(ymd(y, 8, 14)), -3)],
    ["Thanksgiving break", thanksMonday, addDays(thanksMonday, 4)],
    ["Winter break", winter, addDays(winter, 11)],
  ].map(([name, start, end]) => ({ name, start, end, kind: "school", typical: true }));
}

// buildCalendar gathers everything between two years (inclusive).
//   custom   the family's own dates: [{name, start, end, kind}], kind being
//            holiday (off work), school (out of school) or home (no travel)
//   us       include US public holidays; skip lists the ones they don't get
//   school   plan around school (with typical breaks until real ones are added)
export function buildCalendar({ from, to, custom = [], us = true, skip = [], school = true }) {
  const events = [];
  // A year either side: New Year's Day can be observed on December 31, and
  // winter break runs into January.
  for (let y = from - 1; y <= to + 1; y++) {
    if (us) events.push(...usHolidays(y).filter((h) => !skip.includes(h.name)));
    if (school) {
      events.push(...typicalBreaks(y).filter((b) => !custom.some((c) =>
        c.kind === "school" && c.start <= addDays(b.end, 7) && c.end >= addDays(b.start, -7))));
    }
  }
  events.push(...custom.filter((c) => c.kind !== "school" || school));
  const inside = events.filter((e) => e.end >= ymd(from, 1, 1) && e.start <= ymd(to, 12, 31))
    .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
  const holiday = new Map(), out = new Map();
  for (const e of events) {
    if (e.kind === "home") continue;
    const into = e.kind === "holiday" ? holiday : out;
    for (let d = e.start, i = 0; d <= e.end && i < 200; d = addDays(d, 1), i++) if (!into.has(d)) into.set(d, e.name);
  }
  return { events: inside, holiday, out, school, home: events.filter((e) => e.kind === "home") };
}

// tripCost says what dates ask of the family: days of leave from work, school
// days missed, and the holidays and breaks the trip makes use of.
export function tripCost(cal, start, end) {
  let leave = 0, missed = 0;
  const names = new Set();
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const h = cal.holiday.get(d), s = cal.out.get(d);
    if (h) names.add(h);
    if (isWeekend(d) || h) continue;
    leave++;
    if (s) names.add(s);
    else if (cal.school) missed++;
  }
  return { leave, missed, around: [...names] };
}

// season is how good a time of year the dates are, 0 to 3, from the place's
// twelve monthly scores.
export function season(months, start, end) {
  let sum = 0, n = 0;
  for (let d = start; d <= end; d = addDays(d, 1), n++) sum += months[Number(d.slice(5, 7)) - 1] ?? 1;
  return n ? sum / n : 0;
}

// catches is whether a trip is there for the event the wish is about: all of a
// short one, or at least half the trip during a longer one such as a bloom.
// It's null when there's no event, or its dates that year aren't known.
export function catches(timed, start, end) {
  const known = (timed?.dates || []).filter((t) => Math.abs(daysBetween(t.start, start)) < 183);
  if (!known.length) return null;
  const days = daysBetween(start, end) + 1;
  return known.some((t) => {
    const a = t.start > start ? t.start : start, b = t.end < end ? t.end : end;
    return daysBetween(a, b) + 1 >= Math.min(daysBetween(t.start, t.end) + 1, Math.ceil(days / 2));
  });
}

const MISSED = 9, LEAVE = 2.2;

function scoreDates(cal, place, start) {
  const end = addDays(start, place.days - 1);
  const cost = tripCost(cal, start, end);
  const s = catches(place.timed, start, end) ? 3 : season(place.months, start, end);
  let score = (s / 3) * 100 - cost.missed * MISSED - cost.leave * LEAVE;
  if (s < 1) score -= 40; // the time of year to avoid
  const wd = weekday(start);
  if (wd === 5 || wd === 6) score += 3; // leaving at a weekend is easier
  return { start, end, season: s, score, ...cost };
}

// candidates scores every start date in the range, best first, leaving out
// trips that run into dates they need to be home. A wish about an event only
// gets dates that catch it, if we know when it is.
export function candidates(cal, place, from, to) {
  const out = [];
  const timed = place.timed?.dates?.some((t) => t.start >= from && t.end <= to);
  for (let d = from; addDays(d, place.days - 1) <= to; d = addDays(d, 1)) {
    const end = addDays(d, place.days - 1);
    if (timed && !catches(place.timed, d, end)) continue;
    if (!cal.home.some((h) => h.start <= end && h.end >= d)) out.push(scoreDates(cal, place, d));
  }
  return out.sort((a, b) => b.score - a.score || a.start.localeCompare(b.start));
}

// bestWindows picks a few clearly different times to go.
export function bestWindows(cal, place, from, to, count = 4) {
  const picked = [];
  for (const c of candidates(cal, place, from, to)) {
    if (c.season < 1 || picked.length >= count) break;
    if (picked.every((p) => Math.abs(daysBetween(p.start, c.start)) >= 21)) picked.push(c);
  }
  return picked;
}

// fitTrips places wishes into the coming years. places: [{id, days, months,
// want, cost, trip?}]; those with a trip keep it. Limits are per calendar
// year. Returns {picks: [{id, start, end, ...}], left: [{id, why}]}.
export function fitTrips(cal, places, { from, to, tripsPerYear = 2, leavePerYear = 15, yearBudget = 0, gapDays = 45 }) {
  const taken = places.filter((p) => p.trip).map((p) => ({
    ...p.trip, cost: p.cost, leave: tripCost(cal, p.trip.start, p.trip.end).leave,
  }));
  const used = (y, key) => taken.filter((t) => yearOf(t.start) === y).reduce((a, t) => a + (key ? t[key] || 0 : 1), 0);
  const wishes = places.filter((p) => !p.trip).sort((a, b) => b.want - a.want || b.days - a.days || String(a.id).localeCompare(String(b.id)));
  const picks = [], left = [];
  const firstYear = yearOf(from);
  for (const p of wishes) {
    const blocked = { trips: 0, leave: 0, money: 0, close: 0 };
    let best = null, seasonOK = false;
    for (const c of candidates(cal, p, from, to)) {
      if (c.season < 1) continue;
      seasonOK = true;
      const y = yearOf(c.start);
      if (used(y) >= tripsPerYear) { blocked.trips++; continue; }
      if (used(y, "leave") + c.leave > leavePerYear) { blocked.leave++; continue; }
      if (yearBudget && used(y, "cost") + p.cost > yearBudget) { blocked.money++; continue; }
      if (taken.some((t) => c.start <= addDays(t.end, gapDays) && c.end >= addDays(t.start, -gapDays))) { blocked.close++; continue; }
      // Sooner is better, so the most wanted places go first.
      const value = c.score - (y - firstYear) * 6;
      if (!best || value > best.value) best = { ...c, value };
    }
    if (best) {
      const { value, score, ...pick } = best;
      picks.push({ id: p.id, ...pick });
      taken.push({ start: pick.start, end: pick.end, leave: pick.leave, cost: p.cost });
      continue;
    }
    const why = !seasonOK ? "season" : Object.entries(blocked).sort((a, b) => b[1] - a[1])[0][0];
    left.push({ id: p.id, why });
  }
  picks.sort((a, b) => a.start.localeCompare(b.start));
  return { picks, left };
}
