// A day as Naal describes it, for AI agents through the Hearth API gateway.
// The home server runs this with the page's own modules (no page, no storage),
// in its own time zone, so the answers are always for home.
import {
  LUNAR_MONTHS, NAKSHATRAS, TAMIL_MONTHS, addDays, dayKey, pakshaOf, panchang, tithiName,
} from "./panchang.js";
import { observances } from "./observances.js";
import { OBSERVANCES } from "./content/observances.js";
import { WEEKDAYS } from "./content/weekdays.js";
import { currentPlace, timeZone } from "./places.js";

const UPCOMING_DAYS = 14;
const IMPORTANCE = ["", "monthly", "notable", "major"];
const pad = (n) => String(n).padStart(2, "0");

// Local time with its UTC offset, to the minute: 2026-11-29T06:58-08:00.
function iso(ms) {
  if (ms == null) return null;
  const d = new Date(Math.round(ms / 60000) * 60000);
  const off = -d.getTimezoneOffset();
  const sign = off < 0 ? "-" : "+";
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}
const span = (s) => (s ? { start: iso(s.start), end: iso(s.end) } : null);

function observance(e) {
  const info = OBSERVANCES[e.id];
  const o = {
    id: e.id, name: info.name, nameTa: info.ta, importance: IMPORTANCE[info.weight] || "minor",
    deity: info.deity, about: info.about, todo: info.do, food: info.food,
  };
  if (e.day) o.day = e.day;
  return o;
}

const byWeight = (a, b) => OBSERVANCES[b.id].weight - OBSERVANCES[a.id].weight;

export function today({ date } = {}) {
  const key = date || dayKey(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error("date must look like 2026-11-29");
  const home = currentPlace();
  const place = { name: home.name, lat: home.lat, lon: home.lon };
  const p = panchang(key, place);
  const w = WEEKDAYS[p.weekday];
  const obs = observances(key, addDays(key, UPCOMING_DAYS), place);
  const on = (k) => (obs.get(k) || []).filter((e) => OBSERVANCES[e.id]).sort(byWeight);

  const upcoming = [];
  for (let i = 1; i <= UPCOMING_DAYS; i++) {
    const k = addDays(key, i);
    for (const e of on(k)) {
      if (OBSERVANCES[e.id].weight >= 2 && !(e.id === "navaratri" && e.day > 1)) {
        upcoming.push({ date: k, id: e.id, name: OBSERVANCES[e.id].name, importance: IMPORTANCE[OBSERVANCES[e.id].weight] });
      }
    }
  }

  const [monthEn, monthTa] = TAMIL_MONTHS[p.solar.month];
  return {
    date: key,
    timeZone: timeZone(),
    place,
    weekday: {
      name: w.en, nameTa: w.ta, vaaram: w.vaaram, graha: w.graha, deity: w.deity,
      tagline: w.tagline, significance: w.significance,
    },
    tamilDate: { day: p.solar.day, month: monthEn, monthTa, year: p.solar.year },
    lunarMonth: `${p.lunar.adhika ? "Adhika " : ""}${LUNAR_MONTHS[p.lunar.month]}`,
    sunrise: iso(p.sunrise),
    sunset: iso(p.sunset),
    nextSunrise: iso(p.nextSunrise),
    tithis: p.tithis.map((t) => ({ number: t.n, name: `${pakshaOf(t.n)} ${tithiName(t.n)}`, start: iso(t.start), end: iso(t.end) })),
    nakshatras: p.nakshatras.map((n) => ({
      number: n.n, name: NAKSHATRAS[n.n - 1][0], nameTa: NAKSHATRAS[n.n - 1][1], start: iso(n.start), end: iso(n.end),
    })),
    times: {
      brahmaMuhurtham: span(p.times.brahma),
      rahuKalam: span(p.times.rahu),
      yamagandam: span(p.times.yama),
      kuligai: span(p.times.kuligai),
      abhijit: span(p.times.abhijit),
    },
    moon: { illumination: Math.round(p.moon.illumination * 100) / 100, waxing: p.moon.waxing },
    observances: on(key).map(observance),
    upcoming,
  };
}
