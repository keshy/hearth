// A saved profile's chart, dasha periods and reading, for AI agents through
// the Hearth API gateway. The home server runs this with the page's own
// modules and hands it the saved profiles; it reads nothing itself.
import { analyze, analyzeFixed, dashaTimeline, dms } from "./chart.js";
import { currentPeriod, reading } from "./reading.js";
import { CITIES, zonedToUtc } from "./places.js";
import { EXAMPLES, cleanList } from "./profiles.js";
import { GRAHAS, HOUSES, SIGNS, ORDER } from "./knowledge.js";

const fail = (status, message) => Object.assign(new Error(message), { status });
const day = (ms) => (Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null);
const sign = (i) => ({ number: i + 1, name: SIGNS[i].en, nameTa: SIGNS[i].ta });
const graha = (g) => `${GRAHAS[g].en} (${GRAHAS[g].ta})`;
const star = (n) => ({ name: n.name, sanskrit: n.sanskrit, pada: n.pada, lord: n.lord });
const period = (p) => p && { lord: p.lord, start: day(p.start), end: day(p.end) };

function findProfile(id, saved) {
  const mine = cleanList(saved?.profiles || []).find((p) => p.id === id);
  if (mine) return { ...mine, kind: "birth", saved: true };
  const ex = EXAMPLES.find((e) => e.id === id);
  if (ex) return { ...ex, example: true };
  throw fail(404, `no saved profile ${id}`);
}

function placeOf(p) {
  if (typeof p.place === "object") return p.place;
  const city = CITIES.find((c) => c.name === p.place);
  if (!city) throw fail(400, `profile ${p.id}'s birthplace ${p.place} isn't one the app knows`);
  return city;
}

export function chart({ profile, on } = {}, saved = null) {
  const p = findProfile(profile, saved);
  const now = on ? Date.parse(`${on}T12:00:00Z`) : Date.now();
  if (!Number.isFinite(now)) throw fail(400, "on must look like 2026-11-29");

  let c, dasha, place = null, birthMs = null;
  if (p.kind === "traditional") {
    c = analyzeFixed({ lagna: p.lagna, planets: p.planets });
  } else {
    place = placeOf(p);
    const [y, mo, d] = p.d.split("-").map(Number);
    const [h, mi] = p.t.split(":").map(Number);
    birthMs = zonedToUtc(y, mo, d, h, mi, place.tz);
    c = analyze(birthMs, place);
    dasha = dashaTimeline(birthMs, c.planets.moon.lon);
  }
  const r = reading(c, dasha || { periods: [] }, { name: p.name, now: dasha ? now : -Infinity });
  const cur = dasha ? currentPeriod(dasha, now) : null;

  return {
    profile: {
      id: p.id, name: p.name, example: !!p.example,
      ...(p.kind === "traditional"
        ? { traditional: true, source: p.source }
        : { birthDate: p.d, birthTime: p.t, birthUTC: new Date(birthMs).toISOString(), place: { name: place.name, lat: place.lat, lon: place.lon, timeZone: place.tz } }),
    },
    lagna: { ...sign(c.lagna.sign), degree: dms(c.lagna.lon), star: star(c.lagna.nakshatra), lord: c.lagnaLord },
    moonSign: sign(c.moonSign),
    birthStar: star(c.star || c.planets.moon.nakshatra),
    planets: ORDER.map((g) => {
      const x = c.planets[g];
      return {
        id: g, name: graha(g), sign: sign(x.sign), degree: dms(x.lon), house: x.house, star: star(x.nakshatra),
        retrograde: !!x.retro, combust: !!x.combust, dignity: x.dignity, strength: x.strength?.score ?? null,
        owns: x.owns, aspectsHouses: x.aspects,
      };
    }),
    houses: c.houses.filter(Boolean).map((h) => ({
      house: h.house, area: HOUSES[h.house].en, sign: SIGNS[h.sign].en, lord: h.lord, occupants: h.occupants, aspectedBy: h.aspectedBy,
    })),
    yogas: c.yogas.filter((y) => y.present).map((y) => ({ name: y.name, meaning: y.en, why: y.why })),
    dasha: dasha
      ? {
          on: day(now),
          current: cur && { maha: period(cur.maha), sub: period(cur.sub), next: period(cur.next) },
          balanceAtBirthYears: Math.round(dasha.balanceYears * 100) / 100,
          periods: dasha.periods.map(period),
        }
      : null,
    reading: {
      headline: r.headline,
      takeaways: r.takeaways.map((t) => ({ topic: t.kicker, title: t.title, text: t.body.join(" "), evidence: t.why })),
      lifeAreas: r.scores.filter(Boolean).map((s) => ({
        house: s.house, area: HOUSES[s.house].en, score: Math.round(s.score * 10) / 10, verdict: s.verdict,
        reasons: s.reasons.map(([why]) => why),
      })).sort((a, b) => b.score - a.score),
      strongest: r.strong, weakest: r.weak,
    },
  };
}
