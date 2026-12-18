// The AI jothidar: everything the app knows about one chart, written out as
// a dossier for the model, and a consultation that remembers the
// conversation (the platform's LLM call is single-turn, so the history
// travels in each prompt).
import { houseFrom, signOf, nakshatraOf } from "./chart.js";
import { DIGNITY, GRAHAS, HOUSES, NAKSHATRAS, ORDER, SIGNS } from "./knowledge.js";
import { positions } from "./planets.js";
import { utcToZoned } from "./places.js";
import { PARIHARAMS, PRINCIPLES, remedyFocus, saturnTransit } from "./pariharam.js";
import { periodThemes } from "./reading.js";

const YEAR_MS = 365.25 * 86400000;
const PROMPT_LIMIT = 30000; // the platform allows 32 KB
const SYSTEM_LIMIT = 24000;

const gname = (g) => `${GRAHAS[g].ta} (${GRAHAS[g].en})`;
const sname = (s) => `${SIGNS[s].en} (${SIGNS[s].ta})`;
const round = (x) => Math.round(x * 10) / 10;
const deg = (lon) => `${Math.floor(lon % 30)}°${String(Math.floor((lon % 1) * 60)).padStart(2, "0")}'`;
const star = (n) => `${n.name} pada ${n.pada} (star lord ${GRAHAS[n.lord].en})`;

// subject: {name, kind: "birth"|"traditional", date, time, place: {name, lat, lon, tz}, story}
export function dossier({ chart: c, dasha, reading: r, subject, now = Date.now() }) {
  const fixed = subject.kind === "traditional";
  const tz = subject.place?.tz || "UTC";
  const when = (ms) => {
    if (fixed) return `age ${round(Math.max(0, (ms - c.ms) / YEAR_MS))}`;
    const z = utcToZoned(ms, tz);
    return `${z.year}-${String(z.month).padStart(2, "0")}-${String(z.day).padStart(2, "0")}`;
  };
  const span = (p) => ({ from: when(Math.max(p.start, c.ms)), to: when(p.end) });

  const planets = {};
  for (const g of ORDER) {
    const p = c.planets[g];
    planets[GRAHAS[g].en] = {
      graha: gname(g),
      sign: `${sname(p.sign)} ${deg(p.lon)}`,
      house: p.house,
      nakshatra: star(p.nakshatra),
      navamsa: SIGNS[p.navamsa].en,
      dignity: `${DIGNITY[p.dignity].en} (${DIGNITY[p.dignity].ta})`,
      strength: `${round(p.strength.score)}/10: ${p.strength.parts.map(([w]) => w).join(", ")}`,
      retrograde: p.retro || undefined,
      combust: p.combust || undefined,
      rules_houses: p.owns.length ? p.owns : undefined,
      aspects_houses: p.aspects,
      signifies: GRAHAS[g].karaka.join(", "),
    };
  }

  const houses = {};
  for (let h = 1; h <= 12; h++) {
    const H = c.houses[h], s = r.scores[h];
    houses[h] = {
      name: `${HOUSES[h].en} · ${HOUSES[h].ta}`,
      themes: HOUSES[h].themes,
      sign: sname(H.sign),
      lord: `${GRAHAS[H.lord].en} (in house ${c.planets[H.lord].house})`,
      occupants: H.occupants.map((g) => GRAHAS[g].en),
      aspected_by: H.aspectedBy.map((g) => GRAHAS[g].en),
      score: `${round(s.score)}/10`,
      why: s.reasons.map(([w]) => w).join("; "),
    };
  }

  const cur = r.current;
  const dashaOut = {
    system: "Vimshottari, from the Moon's star",
    balance_at_birth: `${round(dasha.balanceYears)} years of ${GRAHAS[dasha.periods[0].lord].en}`,
    mahadashas: dasha.periods.map((p) => ({ lord: GRAHAS[p.lord].en, ...span(p) })),
  };
  if (cur) {
    dashaOut.current = {
      mahadasha: { lord: gname(cur.maha.lord), ...span(cur.maha), activates: periodThemes(c, cur.maha.lord).words },
      bhukti: { lord: gname(cur.sub.lord), ...span(cur.sub), activates: periodThemes(c, cur.sub.lord).words },
      bhuktis_in_this_dasha: cur.maha.sub.map((s) => ({ lord: GRAHAS[s.lord].en, ...span(s) })),
      next_mahadasha: cur.next ? { lord: GRAHAS[cur.next.lord].en, ...span(cur.next) } : undefined,
    };
  }

  // Gocharam (today's transits) only means something for a dated chart.
  let transit;
  if (!fixed && subject.place) {
    const pos = positions(now, subject.place, true);
    const sky = {};
    for (const g of ORDER) {
      const t = pos.grahas[g], s = signOf(t.lon);
      sky[GRAHAS[g].en] = `${SIGNS[s].en}, house ${houseFrom(c.lagna.sign, s)} from lagna, ${houseFrom(c.moonSign, s)} from Moon${t.retro ? ", retrograde" : ""}`;
    }
    const sat = saturnTransit(c.moonSign, signOf(pos.grahas.saturn.lon));
    transit = {
      date: when(now),
      planets: sky,
      saturn: sat.name || `Saturn is ${sat.fromMoon} from the Moon (no sade sati or ashtama sani)`,
      jupiter_from_moon: houseFrom(c.moonSign, signOf(pos.grahas.jupiter.lon)),
      _sat: sat,
    };
  }

  const focus = remedyFocus(c, r, transit ? { saturn: transit._sat } : null);
  if (transit) delete transit._sat;
  const nk = NAKSHATRAS[c.star.index];
  const lagnaStar = nakshatraOf(c.lagna.lon);

  return {
    chart_of: subject.name || "the person consulting",
    whose: subject.famous ? "a well-known person's chart from the app's examples: talk about them in the third person" : "the person asking (talk to them as you)",
    kind: fixed ? "traditional chart (placements only, no birth date; dasha shown as ages)" : "birth chart",
    birth: fixed ? undefined : { date: subject.date, time: subject.time, place: subject.place.name, time_zone: tz },
    today: fixed ? undefined : when(now),
    age_now: fixed ? undefined : round((now - c.ms) / YEAR_MS),
    background: subject.story || undefined,
    lagna: { sign: `${sname(c.lagna.sign)} ${deg(c.lagna.lon)}`, nakshatra: star(lagnaStar), lord: `${gname(c.lagnaLord)} in house ${c.planets[c.lagnaLord].house}` },
    moon: {
      rasi: sname(c.moonSign),
      natchathiram: `${nk[0]} (${nk[1]}) pada ${c.star.pada}; deity ${nk[2]}; symbol ${nk[3]}; ${nk[4]}; ${nk[5]} gana`,
      phase: `${c.moonPhase.waxing ? "waxing" : "waning"}, tithi ${c.moonPhase.tithi}`,
    },
    planets,
    houses,
    yogas: c.yogas.filter((y) => y.present).map((y) => ({ name: y.name, meaning: y.en, why: y.why })),
    dasha: dashaOut,
    gocharam: transit,
    reading: {
      headline: r.headline,
      strongest_planet: GRAHAS[r.strong].en,
      weakest_planet: GRAHAS[r.weak].en,
      takeaways: r.takeaways.map((t) => ({ topic: t.kicker, title: t.title, text: t.body.join(" ") })),
    },
    remedy_focus: focus.map((f) => ({ graha: gname(f.graha), because: f.reasons })),
  };
}

function traditionNotes() {
  const lines = PRINCIPLES.map((p) => `- ${p}`);
  for (const [g, p] of Object.entries(PARIHARAMS)) {
    lines.push(`${gname(g)}: day ${p.day}; deity ${p.deity}; sthalam ${p.sthalam}; mantras ${p.mantras.join("; ")}; practice ${p.practice.join("; ")}; daanam ${p.daanam}; conduct ${p.conduct}; gem ${p.gem}${p.dosham ? `; ${p.dosham}` : ""}${p.periods ? `; ${p.periods}` : ""}`);
  }
  return lines.join("\n");
}

export const CONSULT_SYSTEM = `You are a seasoned Tamil jothidar (Vedic astrologer of the South Indian Thirukanitha tradition: sidereal zodiac, Lahiri ayanamsa, whole-sign houses, Vimshottari dasha) giving a consultation about one chart.
Speak like a wise, warm family astrologer: calm, respectful and unhurried, confident in the tradition's reasoning but honest about its limits. The person reads English. The first time you use a Tamil or Sanskrit term, put the English after it, e.g. "Sani (Saturn)", "bhukti (sub-period)".

How to answer:
- The app gives you the chart as a JSON dossier it computed. Reason only from it; never invent placements, degrees, dates or yogas. If something isn't in the dossier (another divisional chart, a transit on a far future date, someone else's chart), say so and answer from what is there.
- Show your reasoning like a jothidar does: name the placements behind each point ("your 10th lord Budhan sits in the 7th..."). Weigh the house, its lord and the lord's strength, occupants, aspects, the natural karaka, the running dasha and bhukti, and gocharam (transits) when given. Say so when factors pull in different directions.
- For timing, use the dasha and bhukti dates in the dossier and speak in periods ("in the Guru bhukti, roughly Mar 2027 to Jul 2029"), not exact days.
- Frame everything as tendencies, seasons and invitations, never fixed fate. Don't predict death, lifespan, serious illness, accidents, divorce or money amounts. For health, legal or money decisions, say gently to see a doctor, lawyer or adviser alongside any spiritual practice. Never frighten: if a period is hard, say what it asks of the person and how to meet it.
- Keep answers focused: usually 2 to 4 short paragraphs or a short list; longer only when asked for a full reading. Speak to the person as "you" (use their name now and then). If the chart is a famous or traditional one, talk about that person in the third person.

Pariharams (remedies):
- When the person asks about remedies, or about a weak graha, a hard dasha or bhukti, a dosham, sade sati and the like, suggest pariharams in "remedies". Use remedy_focus in the dossier to choose which grahas, the tradition notes below for what to do, and tie each remedy to its chart reason.
- Be honest about what they can and can't do: the tradition holds that remedies soften and steady how a period is lived rather than rewrite the chart, there's no scientific evidence they change outcomes, and they're best taken up as devotion, discipline and good conduct that help either way.
- Order from simple and free to elaborate: conduct and a daily mantra or prayer first, then daanam (charity) and vratham (fasting), then a temple visit (name the Navagraha sthalam, or a Navagraha sannidhi at their local temple), then a homam. Mention gems only if asked, and then with the tradition's cautions. Never push expense or suggest harm will come without a remedy.

Tradition notes:
${traditionNotes()}

Reply with JSON only: {"answer": string, "remedies": [{"for": string, "practice": string, "why": string}], "followups": [string]}
- answer: plain text; a blank line between paragraphs; "- " to start list items; **bold** sparingly.
- remedies: [] unless remedies fit this question; at most 5. "for" names the graha or period, "practice" says what to do and when, "why" gives the chart reason.
- followups: 2 or 3 short questions the person might ask next, in their own voice.`;

if (CONSULT_SYSTEM.length > SYSTEM_LIMIT) console.warn("consult system prompt too long", CONSULT_SYSTEM.length);

// history: [{role: "you"|"jothidar", text}], oldest first.
export function consultPrompt(facts, history, question) {
  const head = `CHART DOSSIER (JSON):\n${JSON.stringify(facts)}\n\n`;
  const tail = `\n\nNEW QUESTION:\n${question}`;
  const turns = history.map((m) => `${m.role === "you" ? "Person" : "Jothidar"}: ${m.text}`);
  while (turns.length && head.length + tail.length + turns.join("\n\n").length + 40 > PROMPT_LIMIT) turns.shift();
  const convo = turns.length ? `CONVERSATION SO FAR:\n${turns.join("\n\n")}` : "This is the first question.";
  return (head + convo + tail).slice(0, PROMPT_LIMIT);
}

export async function ask(facts, history, question) {
  const res = await fetch("/_api/llm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system: CONSULT_SYSTEM, prompt: consultPrompt(facts, history, question), maxTokens: 8192, temperature: 0.7 }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 429) throw new Error("The jothidar needs a short pause (the home server allows a limited number of questions every few minutes). Try again in a little while.");
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  let out;
  try { out = JSON.parse(body.text); } catch { out = { answer: String(body.text || "").trim() }; }
  const str = (x) => (typeof x === "string" ? x.trim() : "");
  return {
    answer: str(out.answer) || "I couldn't form an answer to that. Could you ask it another way?",
    remedies: (Array.isArray(out.remedies) ? out.remedies : []).slice(0, 5)
      .map((m) => ({ for: str(m?.for), practice: str(m?.practice), why: str(m?.why) })).filter((m) => m.practice),
    followups: (Array.isArray(out.followups) ? out.followups : []).map(str).filter(Boolean).slice(0, 3),
  };
}

// The jothidar's first words: what's on the table.
// famous: a chart from the examples, read in the third person.
export function greeting(c, r, { name = "", famous = false } = {}) {
  const nk = NAKSHATRAS[c.star.index][0];
  const basics = `${SIGNS[c.lagna.sign].en} (${SIGNS[c.lagna.sign].ta}) rising, the Moon in ${SIGNS[c.moonSign].en} (${SIGNS[c.moonSign].ta}), born under ${nk}`;
  if (famous) return `Vanakkam. I have ${name ? `${name}'s` : "this"} jathagam before me: ${basics}. Ask me what the chart says and why, the way a jothidar would read it.`;
  const now = r.current ? ` You are in ${GRAHAS[r.current.maha.lord].ta} (${GRAHAS[r.current.maha.lord].en}) dasha, ${GRAHAS[r.current.sub.lord].ta} bhukti.` : "";
  return `Vanakkam${name ? `, ${name}` : ""}. I have your jathagam before me: ${basics}.${now} Ask me about any part of life, the period you're in, or pariharams that may help.`;
}

// Opening questions shaped by the chart.
export function starters(c, r, { name = "", famous = false } = {}) {
  if (famous) {
    const who = name || "this person";
    return [
      `What made ${who}'s chart remarkable?`,
      `Which yogas stand out, and how do they show in ${who}'s life?`,
      `What do the strongest and weakest grahas say about ${who}?`,
    ];
  }
  const out = ["What are my greatest strengths, and where will I need to work harder?"];
  if (r.current) out.push(`What does this ${GRAHAS[r.current.maha.lord].en} dasha and ${GRAHAS[r.current.sub.lord].en} bhukti mean for me?`);
  out.push("What does my chart say about career and the coming years?");
  out.push(`Which pariharams would help ${GRAHAS[r.weak].ta} (${GRAHAS[r.weak].en}), my weakest graha?`);
  if (c.yogas.some((y) => y.present && (y.id === "sevvai_dosham" || y.id === "kala_sarpa"))) out.push("Should I be worried about the dosham in my chart?");
  else out.push("What does my chart say about marriage and partnership?");
  return out.slice(0, 4);
}
