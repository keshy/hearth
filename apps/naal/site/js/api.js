// A day as Naal describes it, for AI agents through the Hearth API gateway:
// everything the page shows. The home server runs this with the page's own
// modules (no page, no storage), in its own time zone, so the answers are
// always for home.
import {
  LUNAR_MONTHS, NAKSHATRAS, TAMIL_MONTHS, addDays, dayKey, moonrise, pakshaOf, panchang, tithiName,
} from "./panchang.js";
import { observances } from "./observances.js";
import { OBSERVANCES } from "./content/observances.js";
import { OPENING, WEEKDAYS } from "./content/weekdays.js";
import { currentPlace, timeZone } from "./places.js";
import { musicURL } from "./player.js";

const UPCOMING_DAYS = 45;
const UPCOMING_MAX = 12;
const MONTHLY = new Set(["ekadasi", "pournami", "amavasai", "pradosham", "sankatahara"]);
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
const song = (s, extra) => ({ id: s.id, title: s.title, by: s.by, ...extra, youtubeMusic: musicURL(s.id) });
const mantra = (m) => ({ name: m.name, devanagari: m.deva, transliteration: m.iast, meaning: m.meaning, forJapa: !!m.japa });

// When an observance is kept, as the page words it.
function timing(e, p) {
  switch (e.id) {
    case "pradosham": return { what: "Pradosha kaalam, around sunset", at: iso(p.sunset) };
    case "sankatahara": return e.moonrise ? { what: "Fast until moonrise", at: iso(e.moonrise) } : null;
    case "deepavali": return { what: "Oil bath before sunrise", at: iso(e.before) };
    case "karadaiyan_nombu": return { what: "Tie the nonbu saradu", at: iso(e.at) };
    case "navaratri": return { what: `Night ${e.day} of 9` };
    case "margazhi": return { what: `Margazhi ${e.day}` };
    case "karthigai_deepam": return { what: "Lamps at sunset", at: iso(p.sunset) };
    default:
      if (e.start && e.end) {
        const kind = OBSERVANCES[e.id].name.match(/Ekadasi|Pournami|Amavasai|Sashti|Sivaratri/) ? "Thithi" : "In effect";
        return { what: kind, start: iso(e.start), end: iso(e.end) };
      }
      return null;
  }
}

function observance(e, p) {
  const info = OBSERVANCES[e.id];
  const o = {
    id: e.id, name: info.name, nameTa: info.ta, importance: IMPORTANCE[info.weight] || "minor",
    deity: info.deity || null, about: info.about, todo: info.do || [], food: info.food || null,
    timing: timing(e, p), songs: (info.songs || []).map((s) => song(s)),
  };
  if (e.day) o.day = e.day;
  if (e.id === "margazhi" && e.day <= 30) {
    o.thiruppavai = {
      pasuram: e.day,
      search: `https://music.youtube.com/search?q=${encodeURIComponent(`Thiruppavai pasuram ${e.day}`)}`,
    };
  }
  return o;
}

// The day's playlist, built as the page builds it: up to three songs for the
// day's notable observances, then the weekday's own.
function playlist(w, list) {
  const seen = new Set();
  const rows = [];
  for (const e of list.filter((x) => OBSERVANCES[x.id].weight >= 2)) {
    for (const s of OBSERVANCES[e.id].songs || []) {
      if (seen.has(s.id) || rows.length >= 3) continue;
      seen.add(s.id);
      rows.push(song(s, { for: OBSERVANCES[e.id].name }));
    }
  }
  for (const s of w.songs) {
    if (seen.has(s.id)) continue;
    seen.add(s.id);
    rows.push(song(s, { for: s.featured ? `${w.graha}'s Navagraha kriti` : `${w.en}, ${w.deity}` }));
  }
  return rows;
}

function kitchen(w, list) {
  return {
    festive: list.filter((e) => OBSERVANCES[e.id].food && OBSERVANCES[e.id].weight >= 2)
      .map((e) => ({ for: OBSERVANCES[e.id].name, food: OBSERVANCES[e.id].food })),
    naivedyam: w.food.naivedyam,
    forTheFamily: w.food.meal,
    note: w.food.note,
  };
}

const byWeight = (a, b) => OBSERVANCES[b.id].weight - OBSERVANCES[a.id].weight;

export function today({ date } = {}) {
  const key = date || dayKey(new Date());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw Object.assign(new Error("date must look like 2026-11-29"), { status: 400 });
  const home = currentPlace();
  const place = { name: home.name, lat: home.lat, lon: home.lon };
  const p = panchang(key, place);
  const w = WEEKDAYS[p.weekday];
  const obs = observances(key, addDays(key, UPCOMING_DAYS), place);
  const on = (k) => (obs.get(k) || []).filter((e) => OBSERVANCES[e.id]).sort(byWeight);
  const list = on(key);

  const upcoming = [];
  for (let i = 1; i <= UPCOMING_DAYS && upcoming.length < UPCOMING_MAX; i++) {
    const k = addDays(key, i);
    const days = on(k).filter((e) => (OBSERVANCES[e.id].weight >= 2 && !(e.id === "navaratri" && e.day > 1)) || MONTHLY.has(e.id));
    if (days.length) {
      upcoming.push({
        date: k,
        weekday: WEEKDAYS[(p.weekday + i) % 7].en,
        observances: days.map((e) => ({
          id: e.id, name: e.id === "navaratri" ? "Navaratri begins" : OBSERVANCES[e.id].name, importance: IMPORTANCE[OBSERVANCES[e.id].weight],
        })),
      });
    }
  }

  const [monthEn, monthTa] = TAMIL_MONTHS[p.solar.month];
  const japa = w.mantras.find((m) => m.japa) || w.mantras[0];
  return {
    date: key,
    timeZone: timeZone(),
    place,
    weekday: {
      name: w.en, nameTa: w.ta, roman: w.roman, vaaram: w.vaaram, graha: w.graha, grahaTa: w.grahaTa, deity: w.deity,
      tagline: w.tagline, significance: w.significance, history: w.history, fact: w.fact,
      colour: w.colorName, gem: w.gem, grain: w.grain, flower: w.flower,
      waysToCelebrate: w.celebrate || [],
    },
    tamilDate: { day: p.solar.day, month: monthEn, monthTa, year: p.solar.year },
    lunarMonth: `${p.lunar.adhika ? "Adhika " : ""}${LUNAR_MONTHS[p.lunar.month]}`,
    sunrise: iso(p.sunrise),
    sunset: iso(p.sunset),
    nextSunrise: iso(p.nextSunrise),
    moonrise: iso(moonrise(key, place)),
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
    observances: list.map((e) => observance(e, p)),
    story: { title: w.story.title, text: w.story.text, moral: w.story.moral },
    kitchen: kitchen(w, list),
    pooja: {
      steps: w.pooja,
      mantras: [OPENING, ...w.mantras].map(mantra),
      japa: { mantra: japa.iast.split("\n")[0], count: 108 },
    },
    songs: playlist(w, list),
    upcoming,
  };
}
