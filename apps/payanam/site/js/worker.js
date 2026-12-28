// What Payanam does whether or not anyone has it open. Hearth runs next and
// finish on the server (internal/web/background.go): next says what to ask
// Gemini, from what's stored, and finish saves what comes back. The page asks
// for work by leaving a mark on a place, and uses the helpers here to show
// how it's going:
//   no plan yet, or p.writing     its plan is to be written
//   p.lockAsked                   its trip sheet is to be written
//   plan.looked is 0 or missing   its eats and stays are to be found on Maps
//   no plan.away for our home     how long it takes to get there is to be found
// p.look keeps a half finished Maps lookup, and p.failed what went wrong.
// No DOM, fetch or crypto here.

import { daysBetween, localToday } from "./calendar.js";
import { jsonIn } from "./json.js";
import { MAX_TRIP, watchOf } from "./lock.js";
import { PLAN_VERSION, awayAsk, cleanPlan, cleanTaste, mapsAsk, picksAsk, planAsk, posterPrompt, readAway, readMaps, readPicks, tasteAsk } from "./planner.js";
import { cleanSheet, sheetAsk } from "./sheet.js";

// Minutes to wait after each failure; after that someone has to ask again.
const WAITS = [1, 3, 15, 60, 240];
const LOOKS = 3;
const AWAY = 25; // places in one question about travel times

export const gaveUp = (f) => Boolean(f && f.tries > WAITS.length);
const resting = (f, now) => Boolean(f) && (gaveUp(f) || now - f.at < WAITS[f.tries - 1] * 60000);

export const wantsPlan = (p) => p.status !== "been" && (!p.plan || Boolean(p.writing));
export const wantsLook = (p) => p.status !== "been" && Boolean(p.plan) && !p.writing && !p.plan.looked;
export const wantsAway = (p, s) => p.status !== "been" && Boolean(p.plan) && !p.writing && p.plan.away?.home !== (s?.home || "");
export const wantsSheet = (p, today) => p.status !== "been" && Boolean(p.lockAsked && p.plan && !p.writing && p.trip) && p.trip.start > today && daysBetween(p.trip.start, p.trip.end) < MAX_TRIP;
export const wantsTaste = (s) => Boolean(s?.taste?.text && !s.taste.read);

// Asking for something, or asking again after it failed.
export function ask(p, what, now) {
  if (what === "plan") p.writing = now;
  if (what === "sheet") p.lockAsked = now;
  if (what === "look" && p.plan) { p.plan.looked = 0; delete p.look; }
  settle(p, what);
}
function settle(p, what) {
  if (!p.failed) return;
  delete p.failed[what];
  if (!Object.keys(p.failed).length) delete p.failed;
}
const again = (f, why, now) => ({ why: String(why).slice(0, 300), tries: (f?.tries || 0) + 1, at: now });
const fail = (p, what, why, now) => { p.failed = { ...p.failed, [what]: again(p.failed?.[what], why, now) }; };

const places = (data) => Object.keys(data).filter((k) => k.startsWith("p-")).map((k) => data[k]).filter((p) => p?.id);

export function next(data, { now }) {
  const settings = withDefaults(data.settings), today = localToday(new Date(now));
  const asks = [], paint = [];
  if (wantsTaste(settings) && !resting(settings.taste.failed, now)) asks.push({ id: "taste", note: { at: settings.taste.at }, ask: tasteAsk(settings.taste.text) });
  // Travel times are asked for together, once no more plans are on their way.
  const planning = places(data).some((p) => wantsPlan(p) && !gaveUp(p.failed?.plan));
  const far = planning ? [] : places(data).filter((p) => wantsAway(p, settings) && !resting(p.failed?.away, now)).slice(0, AWAY);
  if (far.length) asks.push({ id: "away", note: { home: settings.home, of: far.map((p) => ({ p: p.id, at: p.plan.at })) }, ask: awayAsk({ places: far, settings }) });
  // A rewrite or a lock someone has just asked for goes ahead of a long list
  // of new wishes; then whatever has waited longest.
  const asked = (p) => p.writing || p.lockAsked || 0;
  const waiting = places(data).sort((a, b) => Boolean(asked(b)) - Boolean(asked(a)) || (asked(a) || a.added) - (asked(b) || b.added));
  for (const p of waiting) {
    const ok = (what) => !resting(p.failed?.[what], now);
    if (wantsPlan(p)) {
      if (ok("plan")) asks.push({ id: `plan:${p.id}`, note: { p: p.id, at: p.writing || 0 }, ask: planAsk({ place: p, settings, today }) });
      continue;
    }
    if (wantsSheet(p, today) && ok("sheet")) asks.push({ id: `sheet:${p.id}`, note: { p: p.id, start: p.trip.start, end: p.trip.end }, ask: sheetAsk({ place: p, settings, today }) });
    if (wantsLook(p) && ok("look")) {
      // Plans from before eats and stays were single, findable places.
      if (p.plan.v !== PLAN_VERSION) asks.push({ id: `picks:${p.id}`, note: { p: p.id, at: p.plan.at }, ask: picksAsk({ plan: p.plan, settings }) });
      else {
        const missed = missing(p);
        if (missed.length) asks.push({ id: `look:${p.id}`, note: { p: p.id, at: p.plan.at, missed }, ask: mapsAsk(missed.map((i) => items(p.plan)[i]), p.plan) });
      }
    }
    if (p.plan) paint.push({ key: `poster-${p.id}`, prompt: posterPrompt(p.plan), aspect: "3:4" });
  }
  return { asks, paint };
}

const items = (plan) => [...plan.eat, ...plan.stay];
const found = (p) => (p.look?.at === p.plan.at ? p.look.found : items(p.plan).map(() => null));
const missing = (p) => found(p).map((f, i) => (f ? -1 : i)).filter((i) => i >= 0);
const withDefaults = (s) => ({ home: "", currency: "USD", ...s, taste: { text: "", read: null, at: 0, ...s?.taste } });

export function finish(job, reply, data, { now }) {
  const [what] = job.id.split(":"), note = job.note || {}, today = localToday(new Date(now)), settings = withDefaults(data.settings);
  if (what === "taste") {
    const t = settings.taste;
    if (t.at !== note.at || !wantsTaste(settings)) return { save: {} };
    const read = reply.error ? null : cleanTaste(jsonIn(reply.text));
    if (read) { t.read = read; delete t.failed; } else t.failed = again(t.failed, reply.error || "nothing came back", now);
    return { save: { settings: { ...data.settings, taste: t } } };
  }

  if (what === "away") {
    // Only the places still as they were when we asked; numbers are theirs then.
    const save = {}, v = reply.error ? null : jsonIn(reply.text);
    note.of.forEach(({ p: id, at }, i) => {
      const p = data[`p-${id}`];
      if (!p || p.plan?.at !== at || !wantsAway(p, settings) || settings.home !== note.home) return;
      const [away] = readAway({ trips: [{ ...(v?.trips || []).find?.((t) => Number(t?.n) === i + 1), n: 1 }] }, [p], note.home);
      if (away) { p.plan.away = away; settle(p, "away"); } else fail(p, "away", reply.error || "the travel time came back incomplete", now);
      save[`p-${id}`] = p;
    });
    return { save };
  }

  // The place as it is now, which may have changed since we asked.
  const p = data[`p-${note.p}`];
  if (!p) return { save: {} };
  const step = what === "picks" ? "look" : what, save = { [`p-${p.id}`]: p };
  try {
    if (reply.error) throw new Error(reply.error);
    if (what === "plan") {
      if (!wantsPlan(p)) return { save: {} };
      const plan = cleanPlan(jsonIn(reply.text), { currency: settings.currency, tasteAt: settings.taste.at, sources: reply.sources || [], now });
      if (p.plan) p.earlier = [p.plan, ...(p.earlier || [])].slice(0, 3);
      p.plan = plan;
      // Unless they've asked for something else since.
      if ((p.writing || 0) === note.at) { delete p.writing; delete p.writer; }
      delete p.look;
    } else if (what === "sheet") {
      if (!wantsSheet(p, today)) return { save: {} };
      if (p.trip.start !== note.start || p.trip.end !== note.end) return { save: {} }; // new dates, so it's asked again
      p.lock = cleanSheet(jsonIn(reply.text), { place: p, settings, today, by: p.lock?.by || 0, now });
      for (const k of ["lockAsked", "locking", "locker"]) delete p[k];
      save[`watch-${p.id}`] = watchOf(p.lock);
    } else {
      if (!wantsLook(p) || p.plan.at !== note.at) return { save: {} };
      if (what === "picks") Object.assign(p.plan, readPicks(jsonIn(reply.text)), { v: PLAN_VERSION });
      else look(p, note.missed, reply, now);
    }
    settle(p, step);
  } catch (e) {
    fail(p, step, e.message, now);
  }
  return { save };
}

// look keeps what a Maps reply found. One can come without its Maps pages, so
// what's missing is asked for again, until a later go turns up nothing new.
function look(p, missed, reply, now) {
  const all = items(p.plan), have = found(p), go = (p.look?.at === p.plan.at ? p.look.go : 0) + 1;
  const got = readMaps(reply.text, reply.places, missed.map((i) => all[i]));
  got.forEach((m, j) => { if (m) have[missed[j]] = m; });
  if (have.some((f) => !f) && go < LOOKS && !(go > 1 && have.some(Boolean) && !got.some(Boolean))) {
    p.look = { at: p.plan.at, go, found: have };
    return;
  }
  delete p.look;
  if (!have.some(Boolean)) throw new Error("nothing found on Google Maps");
  const map = (list, from) => list.map((x, i) => ({ ...x, map: have[from + i] || x.map || null }));
  Object.assign(p.plan, { eat: map(p.plan.eat, 0), stay: map(p.plan.stay, p.plan.eat.length), looked: now });
}
