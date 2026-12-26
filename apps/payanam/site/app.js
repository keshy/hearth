import { DEFAULTS, addPhoto, checkPrices, forgetPicture, journal, newId, paint, pictureStates, pictureURL, pricesReady } from "./js/store.js";
import { US_HOLIDAY_NAMES, addDays, bestWindows, buildCalendar, catches, daysBetween, fitTrips, isDate, localToday, season, tripCost, yearOf } from "./js/calendar.js";
import { budgetOf, money, monthlySaving, rough, totals } from "./js/money.js";
import { TASTE_LABELS, cleanDays, cleanIdeas, cleanPlan, cleanTaste, daysAsk, ideasAsk, PLAN_VERSION, isStale, mapsAsk, mapsLink, picksAsk, planAsk, posterPrompt, readMaps, readPicks, stageOf, tasteAsk } from "./js/planner.js";
import { callLLM, jsonIn } from "./js/llm.js";
import { MAX_TRIP, costOf as costWith, record, watchOf } from "./js/lock.js";
import { cleanSheet, sheetAsk, sheetStage } from "./js/sheet.js";
import { lockedView, planNow, tripStrip } from "./js/lockview.js";

const $ = (id) => document.getElementById(id);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const SEASONS = ["Avoid", "Possible", "Good", "Best"];
const KIND_EMOJI = { nature: "🌿", culture: "🏛️", food: "🍜", adventure: "🧗", beach: "🏖️", city: "🌆", kids: "🎠", rest: "🧘" };
const YEARS_AHEAD = 3;

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "value") n.value = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : String(kid));
  return n;
}
// fill appends what's there, skipping the parts that don't apply.
const fill = (n, ...kids) => { n.append(...kids.flat(Infinity).filter((k) => k != null && k !== false)); return n; };
const btn = (label, onclick, cls = "") => el("button", { type: "button", class: cls, onclick }, label);

const state = {
  settings: { ...DEFAULTS }, days: [], places: [], loading: true, error: "",
  posters: {},          // place id -> {state, version}
  jobs: new Map(),      // place id -> {stage, error, waiting}: plans being written on this device
  prices: {},           // place id -> the flight and hotel prices found for it
  sheets: new Map(),    // place id -> {stage, error}: trip sheets being written on this device
  checking: new Set(),  // place ids whose prices are being looked up from this page
  fares: { ready: false, setup: "" },
  ideas: null, draft: null, foundDays: null, busy: "",
  me: Number(localStorage.getItem("payanam.me") || 0),
};

const today = () => localToday();
const cur = () => state.settings.currency;
const fmt = (n) => money(n, cur());
const about = (n) => fmt(rough(n));
const place = (id) => state.places.find((p) => p.id === id);
const costOf = (p) => costWith(p, state.prices[p.id]);
const nameOf = (p) => p.plan?.name || p.ask;
const person = (i) => state.settings.people[i] || (i ? "Partner" : "Me");
const want = (p) => (p.want?.[0] || 0) + (p.want?.[1] || 0);
const ahead = () => state.places.filter((p) => p.status !== "been");
const dated = () => ahead().filter((p) => p.trip).sort((a, b) => a.trip.start.localeCompare(b.trip.start));

const niceDate = (d, year = true) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: year ? "numeric" : undefined });
const niceRange = (a, b) => (a === b ? niceDate(a) : `${niceDate(a, yearOf(a) !== yearOf(b))} – ${niceDate(b)}`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The years on show start with the first a new trip could be in, so December
// doesn't open on a year that's over, unless there's still a trip in it.
const firstYear = () => Math.min(yearOf(addDays(today(), 42)), ...dated().filter((p) => p.trip.end >= today()).map((p) => yearOf(p.trip.start)));
const lastYear = () => yearOf(addDays(today(), 42)) + YEARS_AHEAD;

function calendar() {
  const s = state.settings;
  return buildCalendar({ from: yearOf(today()), to: lastYear(), custom: state.days, us: s.us, skip: s.skip, school: s.school });
}
// Trips are suggested from six weeks out: time to book.
const horizon = () => ({ from: addDays(today(), 42), to: `${lastYear()}-12-31` });

// This browser tab, the same after a reload.
const thisTab = sessionStorage.getItem("payanam.tab") || newId();
sessionStorage.setItem("payanam.tab", thisTab);

let toastTimer;
function toast(msg, ms = 3800) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- changing things ----------

function put(p) {
  const i = state.places.findIndex((x) => x.id === p.id);
  if (i < 0) state.places.unshift(p); else state.places[i] = p;
}

async function change(id, fn) {
  try {
    const p = await journal.changePlace(id, fn);
    if (p) put(p);
    else { state.places = state.places.filter((x) => x.id !== id); toast("That place was removed on another device."); }
    draw();
    return p;
  } catch (e) {
    toast(`Couldn't save: ${e.message}`, 6000);
    return null;
  }
}

async function changeSettings(fn) {
  try {
    state.settings = await journal.changeSettings(fn);
    draw();
    return true;
  } catch (e) {
    toast(`Couldn't save: ${e.message}`, 6000);
    return false;
  }
}

// ---------- writing plans ----------

async function addWish(text) {
  const asks = text.split(/[;\n]/).map((s) => s.trim().slice(0, 300)).filter(Boolean).slice(0, 12);
  for (const ask of asks) {
    const p = { id: newId(), ask, asks: [], added: Date.now(), by: state.me, status: "wish", want: state.me ? [0, 2] : [2, 0], plan: null, earlier: [], trip: null, notes: [] };
    try {
      await journal.addPlace(p);
    } catch (e) {
      toast(`Couldn't add ${ask}: ${e.message}`, 6000);
      return false;
    }
    put(p);
    planPlace(p.id);
  }
  draw();
  return true;
}

// Plans are written two at a time; the rest wait their turn.
let writing = 0;
const queue = [];
const drops = new Map(); // place id -> times its connection was lost
function planPlace(id) {
  if (state.jobs.has(id) && !state.jobs.get(id).error) return;
  state.jobs.set(id, { stage: "Waiting its turn…", waiting: true });
  queue.push(id);
  pump();
}
function pump() {
  while (writing < 2 && queue.length) {
    writing++;
    const id = queue.shift();
    write(id).finally(() => { writing--; pump(); });
  }
}

async function write(id) {
  const job = { stage: "Reading up on it…" };
  state.jobs.set(id, job);
  // Tell the other device this one is on it, so a plan isn't written twice.
  await change(id, (p) => { p.writing = Date.now(); p.writer = thisTab; });
  if (!place(id)) { state.jobs.delete(id); return; }
  try {
    const settings = state.settings;
    const ask = planAsk({ place: place(id), settings, today: today() });
    let plan = null;
    for (let tries = 0; !plan; tries++) {
      try {
        const { text, sources } = await callLLM({ ...ask, onText: (t) => {
          const stage = stageOf(t);
          if (stage !== job.stage) { job.stage = stage; for (const n of document.querySelectorAll(`[data-stage="${id}"]`)) n.textContent = stage; }
        } });
        plan = cleanPlan(jsonIn(text), { currency: settings.currency, tasteAt: settings.taste?.at || 0, sources });
      } catch (e) {
        if (tries || !/incomplete|cut off/.test(e.message)) throw e;
      }
    }
    state.jobs.delete(id);
    const p = await change(id, (x) => {
      if (x.plan) x.earlier = [x.plan, ...(x.earlier || [])].slice(0, 3);
      x.plan = plan;
      delete x.writing;
    });
    if (p) lookUp(id);
    if (p && !state.posters[id]?.version) paintPoster(p);
    drops.delete(id);
  } catch (e) {
    // A locked phone or a Wi-Fi blip cuts the reply off; that's worth another
    // go once the page is in front again. Anything else is shown.
    const n = (drops.get(id) || 0) + 1;
    if ((e.name === "TypeError" || /cut off|network|load failed/i.test(e.message)) && n <= 3) {
      drops.set(id, n);
      state.jobs.set(id, { stage: "The connection dropped. Trying again…", dropped: true });
      draw();
      setTimeout(retryDropped, 3000 * n);
      return;
    }
    drops.delete(id);
    state.jobs.set(id, { error: e.message });
    await change(id, (x) => { delete x.writing; });
  }
}

function retryDropped() {
  if (document.hidden || !navigator.onLine) return; // sync tries again later
  for (const [id, job] of state.jobs) if (job.dropped) { state.jobs.delete(id); planPlace(id); }
}

// lookUp finds a plan's eats and stays on Google Maps, for links, stars and
// reviews. Plans from before that was possible get single, findable places
// first. The plan is already on show, so if this fails it just goes without.
const looking = new Map(); // place id -> "now" or "failed"
async function lookUp(id) {
  const plan = place(id)?.plan;
  if (!plan || looking.get(id) === "now") return;
  looking.set(id, "now");
  draw();
  const find = async (items) => {
    const { text, places } = await callLLM(mapsAsk(items, plan));
    return readMaps(text, places, items);
  };
  try {
    let { eat, stay } = plan;
    if (plan.v !== PLAN_VERSION) {
      const { text } = await callLLM(picksAsk({ plan, settings: state.settings }));
      ({ eat, stay } = readPicks(jsonIn(text)));
    }
    // A reply can come without its Maps pages, so ask again for any missing,
    // until a second or later go turns up nothing new.
    const items = [...eat, ...stay], found = items.map(() => null);
    for (let go = 0; go < 3; go++) {
      const missed = items.map((_, i) => i).filter((i) => !found[i]);
      if (!missed.length) break;
      const got = await find(missed.map((i) => items[i]));
      got.forEach((m, j) => { found[missed[j]] = m; });
      if (go && found.some(Boolean) && !got.some(Boolean)) break;
    }
    if (!found.some(Boolean)) throw new Error("nothing found on Google Maps");
    const withMap = (list, from) => list.map((x, i) => ({ ...x, map: found[from + i] || x.map || null }));
    looking.delete(id);
    await change(id, (x) => {
      if (x.plan?.at !== plan.at) return; // rewritten meanwhile
      Object.assign(x.plan, { v: PLAN_VERSION, eat: withMap(eat, 0), stay: withMap(stay, eat.length), looked: Date.now() });
    });
  } catch {
    looking.set(id, "failed");
    draw();
  }
}

// ---------- locking a trip ----------

// lockPlace turns a plan with dates into a trip sheet, then has its prices
// looked up. dates sets them first, for a place that has none.
async function lockPlace(id, dates) {
  if (state.sheets.has(id) && !state.sheets.get(id).error) return;
  const job = { stage: sheetStage("") };
  state.sheets.set(id, job);
  const p = await change(id, (x) => {
    if (dates) x.trip = { start: dates.start, end: dates.end };
    Object.assign(x, { lockAsked: x.lockAsked || Date.now(), locking: Date.now(), locker: thisTab });
  });
  const fail = async (why) => {
    state.sheets.set(id, { error: why });
    await change(id, (x) => { delete x.lockAsked; delete x.locking; });
  };
  if (!p) return void state.sheets.delete(id);
  if (!p.plan || !p.trip || p.trip.start <= today()) return fail("it needs a plan and dates ahead of us");
  if (daysBetween(p.trip.start, p.trip.end) >= MAX_TRIP) return fail(`only trips of up to ${MAX_TRIP} days can be locked`);
  let lock = null;
  for (let tries = 0; !lock; tries++) {
    try {
      const { text } = await callLLM({ ...sheetAsk({ place: p, settings: state.settings, today: today() }), onText: (t) => {
        const stage = sheetStage(t);
        if (stage !== job.stage) { job.stage = stage; for (const n of document.querySelectorAll(`[data-sheet="${id}"]`)) n.textContent = stage; }
      } });
      lock = cleanSheet(jsonIn(text), { place: p, settings: state.settings, today: today(), by: state.me });
    } catch (e) {
      const passing = e.name === "TypeError" || /incomplete|cut off|network|load failed/i.test(e.message);
      if (!passing || tries >= 2) return fail(e.message);
      // A locked phone or a Wi-Fi blip: go on when the page is back.
      while (document.hidden || !navigator.onLine) await new Promise((ok) => setTimeout(ok, 2000));
    }
  }
  let kept = false;
  const saved = await change(id, (x) => {
    delete x.lockAsked;
    delete x.locking;
    // The dates may have been changed on another device meanwhile.
    kept = x.trip?.start === lock.start && x.trip?.end === lock.end;
    if (!kept) return;
    // What was booked or ticked while this was being written counts too.
    if (x.lock) lock = cleanSheet({ ...lock, tasks: lock.tasks.filter((t) => !t.own).map((t) => ({ ...t, by: t.due })) }, { place: x, settings: state.settings, today: today(), by: state.me });
    x.lock = lock;
  });
  state.sheets.delete(id);
  if (saved && kept) { toast(`${nameOf(saved)} is locked in. 🔒`); await watchPrices(id); }
  draw();
}

// watchPrices tells the server what to look up for a trip, and has it look now.
async function watchPrices(id) {
  const p = place(id);
  if (!p?.lock) return;
  try { await journal.watch(id, watchOf(p.lock)); } catch (e) { toast(`Couldn't watch its prices: ${e.message}`, 6000); return; }
  if (state.fares.ready) await lookAtPrices(id, true);
}

async function lookAtPrices(id, quiet = false) {
  if (state.checking.has(id)) return;
  state.checking.add(id);
  draw();
  try {
    const before = state.prices[id]?.at || 0, got = await checkPrices(id);
    state.prices[id] = got;
    if (!quiet && got.at === before) toast("These prices are less than an hour old.");
  } catch (e) { toast(`Couldn't look up prices: ${e.message}`, 6000); }
  state.checking.delete(id);
  draw();
}

function lockContext(p) {
  // Changes to a trip that's locked; it may have been unlocked meanwhile.
  const edit = (fn, prices = false) => change(p.id, (x) => { if (x.lock) fn(x.lock, x); }).then((x) => { if (x?.lock && prices) return watchPrices(p.id); });
  return {
    today: today(), report: state.prices[p.id], ready: state.fares, checking: state.checking.has(p.id), sheet: state.sheets.get(p.id), nameOf, toast, sure,
    lock: () => lockPlace(p.id),
    check: () => lookAtPrices(p.id),
    book: (what, booking) => edit((_, x) => record(x, what, booking), true),
    swap: (stay, name) => edit((l) => { const s = l.stays.find((y) => y.id === stay); if (s) Object.assign(s, { title: name.slice(0, 120), why: "" }); }, true),
    tick: (task, on) => edit((l) => { const t = l.tasks.find((y) => y.id === task); if (t) t.done = on; }),
    addTask: (title, due) => edit((l) => { l.tasks = [...l.tasks, { id: `o${newId()}`, title, why: "", due, done: false, own: true }].slice(0, 60); }),
    dropTask: (task) => edit((l) => { l.tasks = l.tasks.filter((t) => t.id !== task); }),
    details: (next) => edit((l) => Object.assign(l, next), true),
    unlock: async () => {
      const ok = await change(p.id, (x) => { delete x.lock; delete x.lockAsked; if (x.status === "booked") x.status = "wish"; });
      if (!ok) return;
      delete state.prices[p.id];
      state.sheets.delete(p.id);
      await journal.unwatch(p.id).catch(() => {});
      draw();
      toast("Unlocked. Its dates are still on the calendar.");
    },
  };
}

async function paintPoster(p) {
  try {
    await paint(`poster-${p.id}`, posterPrompt(p.plan));
    state.posters[p.id] = { ...state.posters[p.id], state: "queued" };
    watchPosters();
  } catch (e) {
    toast(`No poster for ${nameOf(p)} yet: ${e.message}`, 5000);
  }
  draw();
}

let posterTimer;
async function watchPosters() {
  clearTimeout(posterTimer);
  const before = JSON.stringify(state.posters);
  const got = await pictureStates(state.places.filter((p) => p.plan).map((p) => `poster-${p.id}`)).catch(() => null);
  if (got) for (const p of state.places) if (got[`poster-${p.id}`]) state.posters[p.id] = got[`poster-${p.id}`];
  if (JSON.stringify(state.posters) !== before) draw();
  if (Object.values(state.posters).some((s) => s.state === "queued" || s.state === "painting")) posterTimer = setTimeout(watchPosters, 4000);
}

// resume picks up plans that were never finished (a closed tab, say).
function resume() {
  for (const p of state.places) {
    if (p.status === "been" || state.jobs.has(p.id)) continue;
    // Another device gets four minutes; a plan this page was on before it was
    // reloaded starts again at once.
    if (!p.plan || p.writing) { if (p.writer === thisTab || Date.now() - (p.writing || 0) > 4 * 60000) planPlace(p.id); }
    else if (!p.plan.looked && !looking.has(p.id)) lookUp(p.id);
    // Trips locked through the API, or by a page that was closed half way.
    if (p.lockAsked && p.plan && !p.writing && !state.sheets.has(p.id) && !state.jobs.has(p.id) && (p.locker === thisTab || Date.now() - (p.locking || 0) > 4 * 60000)) lockPlace(p.id);
  }
}

// ---------- routing ----------

// draw repaints the page, but not under someone who is typing.
let pending = false;
function draw(force = false) {
  const a = document.activeElement;
  if (!force && a && $("view").contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { pending = true; return; }
  pending = false;
  const y = window.scrollY;
  render();
  window.scrollTo(0, y);
}
document.addEventListener("focusout", () => setTimeout(() => { if (pending) draw(); }, 150));

function render() {
  const [, view = "", arg = ""] = location.hash.match(/^#\/?([^/]*)\/?(.*)$/) || [];
  const tab = { years: "years", us: "us" }[view] || "wishes";
  for (const a of document.querySelectorAll("#tabs a")) {
    a.classList.toggle("on", a.dataset.tab === tab);
    if (a.dataset.tab === tab) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  }
  const v = $("view");
  v.replaceChildren();
  if (state.loading) return v.append(el("p", { class: "empty", text: "Opening the journal…" }));
  if (state.error) return v.append(el("div", { class: "page" }, el("p", { class: "notice error", text: state.error }), btn("Try again", start)));
  ({ years: yearsView, us: usView, place: () => placeView(v, arg) }[view] || wishesView)(v);
}
window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

const kpi = (label, value, sub) => el("div", { class: "kpi" }, el("small", { text: label }), el("b", { text: value }), el("span", { text: sub }));

function savings() {
  const trips = dated().filter((p) => p.plan?.currency === cur()).map((p) => ({ start: p.trip.start, cost: costOf(p).mid - costOf(p).paid, id: p.id }));
  return monthlySaving(trips, state.settings.saved, today());
}

function summary() {
  const t = totals(state.places, cur(), costOf), s = savings();
  const next = dated().find((p) => p.trip.end >= today());
  const away = next ? daysBetween(today(), next.trip.start) : 0;
  return el("section", { class: "kpis", "aria-label": "Overview" },
    kpi("The whole list", t.priced ? about(t.mid) : "—", t.priced ? `${about(t.low)} to ${about(t.high)}${t.unpriced ? ` · ${t.unpriced} not counted yet` : ""}` : "adds up as plans arrive"),
    kpi("With dates", t.dated ? about(t.dated) : "—", t.dated ? `${plural(dated().length, "trip")} on the calendar` : "nothing on the calendar yet"),
    kpi("Put aside", s.total ? `${fmt(Math.ceil(s.monthly / 10) * 10)}/mo` : "—", s.total ? (s.tightest ? `to be ready for ${nameOf(place(s.tightest.id))}` : "you've saved enough already") : "once trips have dates"),
    kpi("Next trip", next ? nameOf(next) : "—", next ? (away > 0 ? `in ${plural(away, "day")}` : "you're there! 🎉") : "pick one to look forward to"));
}

// ---------- wishlist ----------

function wishesView(v) {
  const page = el("div", { class: "page wide" });
  v.append(page);
  const input = el("input", { id: "wish", placeholder: "Kyoto in cherry blossom season", "aria-label": "Where do you dream of going?", maxlength: 600, autocomplete: "off" });
  const form = el("form", { class: "add", onsubmit: async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    input.blur();
    if (!(await addWish(text))) input.value = text;
  } }, input, el("button", { type: "submit" }, "Add to our list"));
  page.append(el("section", { class: "hero" }, el("h1", { text: "Where do you dream of going?" }),
    el("p", { class: "muted", text: "Say it however you like. We'll work out what to do there, when to go and what it costs, for the way you travel." }),
    form, el("div", { class: "row wrap center" }, btn(state.busy === "ideas" ? "Thinking…" : "✨ Suggest some places", suggest, "ghost small"))));
  if (state.ideas) page.append(ideasCard());
  if (!state.settings.taste.text || !state.settings.home) {
    page.append(el("div", { class: "notice nudge" }, el("span", { text: "💛 Tell us how you like to travel and where home is, so every plan fits your family." }), el("a", { class: "btn small", href: "#/us", text: "Tell us" })));
  }
  const stale = staleNotice();
  if (stale) page.append(stale);
  if (!state.places.length) return;
  const locked = dated().filter((p) => p.lock && p.trip.end >= today());
  if (locked.length) page.append(el("section", { class: "strips", "aria-label": "Trips we've locked in" }, locked.map((p) => tripStrip(p, { today: today(), report: state.prices[p.id], nameOf }))));
  page.append(summary());
  const byWant = [...ahead()].sort((a, b) => want(b) - want(a) || b.added - a.added);
  if (byWant.length) page.append(el("section", { class: "wall", "aria-label": "Wishlist" }, byWant.map(posterCard)));
  const been = state.places.filter((p) => p.status === "been");
  if (been.length) page.append(el("h2", { class: "section", text: "Been there" }), el("section", { class: "wall" }, been.map(posterCard)));
}

function staleNotice() {
  const stale = state.places.filter((p) => isStale(p, state.settings) && !state.jobs.has(p.id));
  if (!stale.length) return null;
  return el("div", { class: "notice nudge" }, el("span", { text: `${plural(stale.length, "plan was", "plans were")} written before you changed your preferences.` }),
    btn(stale.length === 1 ? "Rewrite it" : `Rewrite all ${stale.length}`, () => { for (const p of stale) planPlace(p.id); draw(); }, "small"));
}

const hue = (s) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;

function poster(p) {
  const s = state.posters[p.id];
  const box = el("div", { class: "poster", style: `--h:${hue(p.ask)}` });
  if (s?.version) box.append(el("img", { src: pictureURL(`poster-${p.id}`, s.version), alt: "", loading: "lazy" }));
  else box.append(el("span", { class: "ph", "aria-hidden": "true", text: p.plan?.emoji || "🧭" }));
  return box;
}

function posterCard(p) {
  const job = state.jobs.get(p.id), plan = p.plan;
  const facts = [];
  if (p.trip) facts.push(`${p.lock ? "🔒" : "🗓️"} ${niceRange(p.trip.start, p.trip.end)}`);
  else if (plan) facts.push(`${bestMonths(plan.months)} · ${plural(plan.days.ideal, "day")}`);
  if (plan?.currency === cur()) facts.push(about(costOf(p).mid));
  return el("a", { class: "wish", href: `#/place/${p.id}` }, poster(p),
    el("div", { class: "wish-text" },
      el("b", { text: `${plan?.flag ? `${plan.flag} ` : ""}${nameOf(p)}` }),
      job && !job.error ? el("small", { class: "working", "data-stage": p.id, text: job.stage })
        : job?.error ? el("small", { text: "Couldn't plan this yet. Open to try again." })
          : plan ? facts.map((f) => el("small", { text: f })) : el("small", { text: "Being planned on another device…" })),
    want(p) ? el("span", { class: "hearts", "aria-label": `Wanted ${want(p)} out of 6`, text: "♥".repeat(want(p)) }) : null);
}

// bestMonths names the best stretches of the year: "Mar–May, Oct".
function bestMonths(months) {
  const top = Math.max(...months);
  const on = months.map((m) => m === top);
  if (on.every(Boolean)) return "Any time";
  const runs = [];
  for (let i = 0; i < 12; i++) {
    if (!on[i] || on[(i + 11) % 12]) continue;
    let n = 1;
    while (on[(i + n) % 12]) n++;
    runs.push(n === 1 ? MONTHS[i] : `${MONTHS[i]}–${MONTHS[(i + n - 1) % 12]}`);
  }
  return runs.join(", ");
}

async function suggest() {
  if (state.busy) return;
  state.busy = "ideas";
  draw();
  try {
    const { text } = await callLLM(ideasAsk({ settings: state.settings, places: state.places, today: today() }));
    state.ideas = cleanIdeas(jsonIn(text));
    if (!state.ideas.length) { state.ideas = null; toast("No ideas came back. Try again."); }
  } catch (e) {
    toast(`Couldn't think of any: ${e.message}`, 5000);
  }
  state.busy = "";
  draw();
}

function ideasCard() {
  return el("section", { class: "card" }, el("div", { class: "card-head" }, el("h2", { text: "How about…" }), btn("Close", () => { state.ideas = null; draw(); }, "quiet small")),
    el("ul", { class: "list" }, state.ideas.map((i) => el("li", {}, el("span", { class: "big", text: i.emoji }),
      el("div", { class: "grow" }, el("b", { text: i.ask }), el("div", { class: "muted small-text", text: `${i.why}${i.days ? ` About ${plural(i.days, "day")}.` : ""}` })),
      btn("Add", () => { state.ideas = state.ideas.filter((x) => x !== i); if (!state.ideas.length) state.ideas = null; addWish(i.ask); }, "ghost small")))));
}

// ---------- one place ----------

function placeView(v, id) {
  const p = place(id);
  const page = el("div", { class: "page" });
  v.append(page);
  page.append(el("a", { class: "crumb", href: "#/", text: "← Wishlist" }));
  if (!p) return page.append(el("p", { class: "empty", text: "That place isn't on the list any more." }));
  const plan = p.plan, job = state.jobs.get(id);
  page.append(el("section", { class: "place-head" }, poster(p), el("div", { class: "stack" },
    el("div", {}, el("h1", { text: nameOf(p) }), plan ? el("p", { class: "muted", text: `${plan.flag} ${plan.country}` }) : null),
    plan ? el("p", { class: "tagline", text: plan.tagline }) : null,
    plan ? el("p", { text: plan.why }) : null,
    el("p", { class: "muted small-text", text: `“${p.ask}”, added by ${person(p.by)}` }),
    el("div", { class: "keen" }, [0, 1].map((i) => keen(p, i))))));

  if (job && !job.error) page.append(el("div", { class: "notice" }, el("span", { class: "working", "data-stage": id, text: job.stage }), plan ? " The plan below stays until the new one is ready." : ""));
  if (job?.error) page.append(el("div", { class: "notice error nudge" }, el("span", { text: `Couldn't write the plan: ${job.error}` }), btn("Try again", () => { planPlace(id); draw(); }, "small")));
  if (!plan) {
    if (!job) page.append(el("p", { class: "notice", text: "This is being planned on another device. If it doesn't appear in a few minutes, it'll be started again here." }));
    page.append(journalCard(p), manageCard(p));
    return;
  }
  if (isStale(p, state.settings) && !job) page.append(el("div", { class: "notice nudge" }, el("span", { text: "This plan was written before you changed your preferences." }), btn("Rewrite it", () => { planPlace(id); draw(); }, "small")));

  if (p.lock && p.trip && p.status !== "been") page.append(...lockedView(p, lockContext(p)));
  else if (p.status === "wish") {
    const h = horizon();
    fill(page, planNow(p, { windows: p.trip ? [] : bestWindows(calendar(), { days: plan.days.ideal, months: plan.months, timed: plan.timed }, h.from, h.to), today: today(), sheet: state.sheets.get(id), ready: state.fares.ready, lock: (w) => lockPlace(id, w), custom: () => $("when")?.scrollIntoView({ behavior: "smooth" }) }));
  }

  // The three themes.
  fill(page, themeHead("1", "Things to do"),
    el("section", { class: "card" }, el("ul", { class: "list picks" }, plan.todo.map((t) => el("li", {}, el("span", { class: "big", text: KIND_EMOJI[t.kind] }),
      el("div", { class: "grow" }, el("b", { text: t.title }), t.must ? el("span", { class: "chip accent", text: "Don't miss" }) : null, el("p", { text: t.what }),
        el("p", { class: "muted small-text", text: [t.forUs, t.time].filter(Boolean).join(" · ") })))))),
    el("div", { class: "grid2" }, spotsCard("🍽️ Eat", plan.eat, plan), spotsCard("🛏️ Stay", plan.stay, plan)), mapsNote(p),
    themeHead("2", "When, and how long"), whenCard(p),
    plan.outline.length ? el("section", { class: "card" }, el("h2", { text: `${plural(plan.days.ideal, "day")}, roughly` }), el("ol", { class: "outline" }, plan.outline.map((o) => el("li", {}, el("span", { class: "chip", text: `Day ${o.days}` }), el("div", {}, el("b", { text: o.title }), el("p", { text: o.what })))))) : null,
    themeHead("3", "Rough budget"), budgetCard(p));
  const notes = [plan.bookAhead && ["Book ahead", plan.bookAhead], plan.entry && ["Entry", plan.entry], ...plan.watchOut.map((w) => ["Watch out", w])].filter(Boolean);
  if (notes.length) page.append(el("section", { class: "card" }, el("h2", { text: "Good to know" }), el("dl", { class: "facts" }, notes.map(([k, t]) => [el("dt", { text: k }), el("dd", { text: t })])),
    el("p", { class: "muted small-text", text: "Check entry rules and prices yourselves before booking; this was put together by AI." })));
  page.append(tweakCard(p), journalCard(p), manageCard(p));
  if (plan.sources.length) page.append(el("p", { class: "muted small-text" }, `Written ${niceDate(localToday(new Date(plan.at)))}, using `, plan.sources.map((s, i) => [i ? ", " : "", el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", text: s.title })]), "."));
}

const themeHead = (n, title) => el("h2", { class: "theme" }, el("span", { text: n }), title);

// spotsCard lists places to eat or stay, each linked to Google Maps with its
// stars, and what a stay costs.
function spotsCard(title, items, plan) {
  if (!items.length) return null;
  return el("section", { class: "card" }, el("h2", { text: title }), el("ul", { class: "plain spots" }, items.map((x) => el("li", {},
    el("a", { class: "spot", href: mapsLink(x, plan), target: "_blank", rel: "noopener noreferrer", "aria-label": `${x.title} on Google Maps` }, el("b", { text: x.title }), el("span", { class: "pin", text: "📍 Map" })),
    x.area ? el("p", { class: "muted small-text", text: x.area }) : null,
    x.map?.rating ? el("p", { class: "small-text stars" }, el("span", { class: "star", "aria-hidden": "true", text: "★" }), el("b", { text: ` ${x.map.rating.toFixed(1)}`, "aria-label": `${x.map.rating.toFixed(1)} stars` }), el("span", { class: "muted", text: ` · ${x.map.reviews.toLocaleString()} ${x.map.reviews === 1 ? "review" : "reviews"}` })) : null,
    plan.looked && !x.map ? el("p", { class: "muted small-text", text: "Not found on Google Maps by this name, so check it's there." }) : null,
    x.night?.high ? el("p", { class: "small-text" }, el("b", { text: nightly(x.night, plan.currency) }), x.nights ? el("span", { class: "muted", text: ` · about ${money(rough(((x.night.low + x.night.high) / 2) * x.nights), plan.currency)} for ${plural(x.nights, "night")}` }) : null) : null,
    el("p", { class: "small-text", text: x.what }),
    x.map?.said ? el("p", { class: "muted small-text", text: `Reviews: ${x.map.said}` }) : null))));
}
const nightly = (n, c) => `${n.low === n.high ? money(n.low, c) : `${money(n.low, c)} – ${money(n.high, c)}`} a night`;

function mapsNote(p) {
  const at = looking.get(p.id), again = (label) => btn(label, () => lookUp(p.id), "quiet small");
  if (at === "now") return el("p", { class: "muted small-text", role: "status", text: "Finding these on Google Maps…" });
  if (at === "failed") return el("div", { class: "row wrap" }, el("span", { class: "muted small-text", text: "Couldn't get ratings from Google Maps." }), again("Try again"));
  if (!p.plan.looked) return null;
  return el("div", { class: "row wrap" }, el("span", { class: "muted small-text", text: `Stars and reviews from Google Maps, ${niceDate(localToday(new Date(p.plan.looked)))}. Room prices are estimates for all of you.` }), again("Check again"));
}

function keen(p, i) {
  const n = p.want?.[i] || 0;
  return el("div", { class: "keen-row", role: "group", "aria-label": `How much ${person(i)} wants to go` }, el("span", { text: person(i) }), [1, 2, 3].map((k) =>
    el("button", { type: "button", class: `heart${k <= n ? " on" : ""}`, "aria-label": `${k} of 3`, "aria-pressed": String(k === n), onclick: () => change(p.id, (x) => { x.want = [x.want?.[0] || 0, x.want?.[1] || 0]; x.want[i] = k === n ? 0 : k; }) }, k <= n ? "♥" : "♡")));
}

function costLine(c) {
  const parts = [c.leave ? `${plural(c.leave, "day")} of leave` : "no leave needed"];
  if (state.settings.school) parts.push(c.missed ? `${plural(c.missed, "school day")} missed` : "no school missed");
  return parts.join(", ");
}

function whenCard(p) {
  const plan = p.plan, cal = calendar(), h = horizon();
  const card = el("section", { class: "card stack", id: "when" },
    el("div", { class: "months", role: "img", "aria-label": plan.months.map((m, i) => `${MONTHS[i]}: ${SEASONS[m]}`).join(", ") }, plan.months.map((m, i) => el("div", { class: `m m${m}`, title: SEASONS[m] }, el("i"), el("span", { text: MONTHS[i] })))),
    el("p", {}, el("b", { text: "Go: " }), plan.best), plan.avoid ? el("p", {}, el("b", { text: "Not then: " }), plan.avoid) : null,
    el("p", {}, el("b", { text: `${plural(plan.days.ideal, "day")} is right` }), plan.days.min !== plan.days.max ? ` (${plan.days.min} at least, ${plan.days.max} if you can). ` : ". ", plan.daysWhy),
    plan.events.length ? el("p", {}, el("b", { text: "Worth timing for: " }), plan.events.map((e) => (e.when ? `${e.title} (${e.when})` : e.title)).join("; ")) : null);
  if (p.status === "been") return card;
  if (p.trip) {
    const c = tripCost(cal, p.trip.start, p.trip.end), hit = catches(plan.timed, p.trip.start, p.trip.end), s = hit ? 3 : season(plan.months, p.trip.start, p.trip.end);
    card.append(el("div", { class: `notice ${s >= 1.5 && hit !== false ? "ok" : "warn"} nudge` }, el("span", {}, el("b", { text: `${p.status === "booked" ? "Booked" : "Planned"}: ${niceRange(p.trip.start, p.trip.end)}` }), el("br"), `${SEASONS[Math.round(s)]} time of year${hit === false ? `, but misses ${plan.timed.name}` : hit ? `, in time for ${plan.timed.name}` : ""}, ${costLine(c)}${c.around.length ? `. Uses ${c.around.join(", ")}` : ""}.`),
      p.lock ? null : btn("Clear dates", () => change(p.id, (x) => { x.trip = null; x.status = "wish"; delete x.lockAsked; }), "ghost small")));
  }
  const wins = bestWindows(cal, { days: plan.days.ideal, months: plan.months, timed: plan.timed }, h.from, h.to);
  fill(card, el("h3", { text: p.trip ? "Other times that fit" : "Times that fit your calendar" }),
    wins.length ? el("ul", { class: "list" }, wins.map((w) => el("li", {}, el("div", { class: "grow" }, el("b", { text: niceRange(w.start, w.end) }), el("div", { class: "muted small-text", text: `${SEASONS[Math.round(w.season)]} season, ${costLine(w)}${w.around.length ? ` · ${w.around.join(", ")}` : ""}` })),
      btn("Pick", () => setTrip(p.id, w.start, w.end), "ghost small")))) : el("p", { class: "muted", text: "Nothing in season in the next few years." }));
  const a = el("input", { type: "date", "aria-label": "First day", min: today(), value: p.trip?.start || "" }), b = el("input", { type: "date", "aria-label": "Last day", min: today(), value: p.trip?.end || "" });
  a.addEventListener("change", () => { if (isDate(a.value) && (!b.value || b.value < a.value)) b.value = addDays(a.value, plan.days.ideal - 1); });
  card.append(el("form", { class: "row wrap dates", onsubmit: (e) => {
    e.preventDefault();
    if (!isDate(a.value) || !isDate(b.value) || b.value < a.value || daysBetween(a.value, b.value) > 120) { toast("Pick a first day and a last day after it."); return; }
    document.activeElement?.blur();
    setTrip(p.id, a.value, b.value);
  } }, el("span", { class: "muted", text: "Or your own dates" }), a, b, el("button", { type: "submit", class: "ghost" }, "Use these")));
  return card;
}

function setTrip(id, start, end) {
  const clash = dated().find((x) => x.id !== id && x.trip.start <= end && x.trip.end >= start);
  const home = calendar().home.find((h) => h.start <= end && h.end >= start);
  change(id, (x) => { x.trip = { start, end }; if (x.status === "been") x.status = "wish"; }).then((ok) => ok && toast(clash ? `On the calendar, but it overlaps ${nameOf(clash)}.` : home ? `On the calendar, but you need to be home then: ${home.name}.` : "On the calendar."));
}

function budgetCard(p) {
  const plan = p.plan, b = budgetOf(plan), f = (n) => money(n, plan.currency), max = Math.max(...plan.budget.map((l) => l.high));
  return el("section", { class: "card" }, el("p", { class: "total" }, el("b", { text: f(rough(b.mid)) }), el("span", { class: "muted", text: `${f(rough(b.low))} to ${f(rough(b.high))} for everyone, ${plural(plan.days.ideal, "day")}` })),
    el("ul", { class: "plain budget" }, plan.budget.map((l) => el("li", {}, el("div", { class: "row" }, el("b", { class: "grow", text: l.item }), el("span", { text: `${f(l.low)} – ${f(l.high)}` })),
      el("div", { class: "track", "aria-hidden": "true" }, el("i", { style: `left:${(l.low / max) * 100}%;width:${Math.max(1.5, ((l.high - l.low) / max) * 100)}%` })), el("p", { class: "muted small-text", text: l.note })))),
    el("p", { class: "muted small-text", text: "Estimates in today's prices." }));
}

function tweakCard(p) {
  const box = el("textarea", { rows: 2, maxlength: 600, "aria-label": "What to change", placeholder: "Make it five days, skip the museums, add a cooking class" });
  return el("section", { class: "card" }, el("h2", { text: "Change this plan" }),
    p.asks?.length ? el("div", { class: "row wrap asks" }, p.asks.map((a, i) => el("span", { class: "chip" }, a, el("button", { type: "button", class: "x", "aria-label": `Drop “${a}”`, onclick: () => change(p.id, (x) => { x.asks.splice(i, 1); }) }, "×")))) : null,
    el("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      const t = box.value.trim();
      if (!t) return;
      box.blur();
      if (await change(p.id, (x) => { x.asks = [...(x.asks || []), t].slice(-10); })) { planPlace(p.id); draw(); }
    } }, box, el("div", { class: "row-end" }, el("button", { type: "submit" }, "Rewrite the plan"))),
    p.earlier?.length ? el("div", { class: "row wrap" }, el("span", { class: "muted small-text", text: "Earlier versions:" }), p.earlier.map((old, i) => btn(`${niceDate(localToday(new Date(old.at)))}, ${plural(old.days.ideal, "day")}`, () => change(p.id, (x) => { const [back] = x.earlier.splice(i, 1); x.earlier.unshift(x.plan); x.plan = back; }).then((ok) => ok && toast("Brought back.")), "quiet small"))) : null);
}

function journalCard(p) {
  const box = el("textarea", { rows: 2, maxlength: 4000, "aria-label": "A note", placeholder: p.status === "been" ? "What do you want to remember?" : "A friend's tip, a link, a reason to go…" });
  const file = el("input", { type: "file", accept: "image/*", class: "sr-only", id: "note-photo" });
  const label = el("label", { class: "btn ghost", for: "note-photo" }, "📷 Photo");
  file.addEventListener("change", () => { label.textContent = file.files[0] ? "📷 1 photo" : "📷 Photo"; });
  const save = el("button", { type: "submit" }, "Add to journal");
  return el("section", { class: "card" }, el("h2", { text: "Our journal" }),
    el("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      const text = box.value.trim(), photo = file.files[0];
      if (!text && !photo) return;
      save.disabled = true;
      let key = "";
      try {
        if (photo) { key = `note-${newId()}`; await addPhoto(key, photo); }
      } catch (err) {
        save.disabled = false;
        toast(`The photo couldn't be added: ${err.message}`, 6000);
        return;
      }
      document.activeElement?.blur();
      const ok = await change(p.id, (x) => { x.notes = [{ id: newId(), by: state.me, at: Date.now(), text, photo: key }, ...(x.notes || [])].slice(0, 200); });
      if (!ok) { save.disabled = false; if (key) forgetPicture(key); }
    } }, box, el("div", { class: "row-end" }, meToggle(), file, label, save)),
    el("ul", { class: "plain notes" }, (p.notes || []).map((n) => el("li", {}, n.photo ? el("img", { src: pictureURL(n.photo), alt: n.text || "Journal photo", loading: "lazy" }) : null, n.text ? el("p", { class: "note-text", text: n.text }) : null,
      el("div", { class: "row" }, el("small", { class: "muted grow", text: `${person(n.by)}, ${niceDate(localToday(new Date(n.at)))}` }), sure("Remove", "Remove this note?", "Yes, remove", async () => { if (await change(p.id, (x) => { x.notes = x.notes.filter((y) => y.id !== n.id); }) && n.photo) forgetPicture(n.photo); }))))));
}

// meToggle says who is writing on this device.
function meToggle() {
  return el("select", { class: "me", "aria-label": "Who's writing", onchange: (e) => { state.me = Number(e.target.value); localStorage.setItem("payanam.me", state.me); } }, [0, 1].map((i) => el("option", { value: i, selected: state.me === i }, person(i))));
}

function manageCard(p) {
  const set = (status) => () => change(p.id, (x) => { x.status = status; });
  return el("div", { class: "row wrap" },
    p.status === "wish" && p.trip && !p.lock ? btn("🎟️ It's booked", set("booked"), "ghost small") : null,
    p.status === "booked" && !p.lock ? btn("Not booked after all", set("wish"), "ghost small") : null,
    p.status !== "been" ? btn("✅ We've been", set("been"), "ghost small") : btn("Back to the wishlist", () => change(p.id, (x) => { x.status = "wish"; x.trip = null; }), "ghost small"),
    p.plan ? btn(/queued|painting/.test(state.posters[p.id]?.state) ? "Painting…" : "🎨 New poster", () => paintPoster(p), "ghost small") : null,
    el("span", { class: "grow" }),
    sure("Remove place", `Remove ${nameOf(p)} and its journal for good?`, "Yes, remove", async () => {
      try {
        await journal.removePlace(p);
        state.places = state.places.filter((x) => x.id !== p.id);
        location.hash = "#/";
        toast(`${nameOf(p)} removed.`);
      } catch (e) { toast(e.message); }
    }));
}

// sure is a button that asks once, in place, before doing something final.
function sure(label, question, yes, action) {
  const box = el("span", { class: "sure" });
  const reset = () => box.replaceChildren(btn(label, () => { box.replaceChildren(el("span", { class: "small-text", text: question }), btn(yes, action, "danger small"), btn("Keep", reset, "quiet small")); box.lastChild.focus(); }, "quiet small"));
  reset();
  return box;
}

// ---------- the years ahead ----------

const WHY = {
  season: "no good season in these years", trips: "the years are full; allow more trips a year",
  leave: "not enough leave left; allow more days", money: "it doesn't fit the yearly budget", close: "too close to other trips",
};

function yearsView(v) {
  const page = el("div", { class: "page wide" }), s = state.settings, cal = calendar(), t = totals(state.places, cur(), costOf);
  v.append(page);
  page.append(el("div", { class: "head" }, el("h1", { text: "The years ahead" }), el("p", { class: "muted", text: "Your trips against public holidays and school breaks, and what each year costs." })), summary());

  const waiting = ahead().filter((p) => !p.trip && p.plan);
  const num = (label, key, attrs = {}) => el("label", {}, label, el("input", { type: "number", inputmode: "numeric", min: 0, value: s[key] || "", ...attrs, onchange: (e) => {
    const n = Math.max(0, Math.round(Number(e.target.value) || 0));
    state.draft = null;
    changeSettings((x) => { x[key] = n; });
  } }));
  page.append(el("section", { class: "card stack" }, el("h2", { text: "Fit our list into the calendar" }),
    el("div", { class: "form4" }, num("Trips a year", "trips", { max: 12, placeholder: "0" }), num("Leave days a year", "leave", { max: 200, placeholder: "0" }), num(`Budget a year (${cur()})`, "yearBudget", { placeholder: "No limit" }), num(`Saved so far (${cur()})`, "saved", { placeholder: "0" })),
    el("div", { class: "row wrap" }, waiting.length ? btn(`Suggest dates for ${plural(waiting.length, "place")}`, () => { suggestDates(cal, waiting); draw(true); }) : null,
      el("span", { class: "muted small-text grow", text: waiting.length ? "Most-wanted places go first. Nothing changes until you accept." : dated().length ? "Every planned place has dates." : "Add places to the wishlist first." })),
    state.draft ? draftList() : null));

  for (let y = firstYear(); y <= lastYear(); y++) page.append(yearCard(y, cal, t));
  if (t.undated) page.append(el("p", { class: "muted", text: `Still without dates: ${about(t.undated)} of trips.` }));
  page.append(daysCard(cal));
}

function suggestDates(cal, waiting) {
  const s = state.settings;
  const shape = (p) => ({ id: p.id, days: p.plan.days.ideal, months: p.plan.months, timed: p.plan.timed, want: want(p), cost: p.plan.currency === cur() ? budgetOf(p.plan).mid : 0 });
  const fixed = dated().map((p) => (p.plan ? { ...shape(p), trip: p.trip } : { id: p.id, days: 1, months: [], want: 0, cost: 0, trip: p.trip }));
  state.draft = fitTrips(cal, [...fixed, ...waiting.map(shape)], { ...horizon(), tripsPerYear: s.trips, leavePerYear: s.leave, yearBudget: s.yearBudget });
}

function draftList() {
  const d = state.draft;
  return el("div", { class: "stack draft" }, el("ul", { class: "list" }, d.picks.map((k) => place(k.id) && el("li", {}, el("div", { class: "grow" }, el("b", { text: `${place(k.id).plan.flag} ${nameOf(place(k.id))}` }), el("div", { text: niceRange(k.start, k.end) }), el("div", { class: "muted small-text", text: `${SEASONS[Math.round(k.season)]} season, ${costLine(k)}${k.around.length ? ` · ${k.around.join(", ")}` : ""}` })),
    btn("Leave out", () => { d.picks = d.picks.filter((x) => x !== k); if (!d.picks.length && !d.left.length) state.draft = null; draw(); }, "quiet small"))),
  d.left.map((k) => place(k.id) && el("li", {}, el("div", { class: "grow muted" }, el("b", { text: nameOf(place(k.id)) }), el("div", { class: "small-text", text: `Didn't fit: ${WHY[k.why]}` }))))),
  el("div", { class: "row-end" }, btn("Discard", () => { state.draft = null; draw(); }, "quiet"), d.picks.length ? btn(`Put ${plural(d.picks.length, "trip")} on the calendar`, async () => {
    const picks = d.picks;
    state.draft = null;
    for (const k of picks) await change(k.id, (x) => { x.trip = { start: k.start, end: k.end }; });
    toast("On the calendar.");
  }) : null));
}

function yearCard(y, cal, t) {
  const first = `${y}-01-01`, last = `${y}-12-31`, len = daysBetween(first, last) + 1;
  const span = (a, b) => {
    const from = Math.max(0, daysBetween(first, a)), to = Math.min(len, daysBetween(first, b) + 1);
    return `left:${(from / len) * 100}%;width:${((to - from) / len) * 100}%`;
  };
  const here = cal.events.filter((e) => e.end >= first && e.start <= last);
  const trips = dated().filter((p) => p.trip.end >= first && p.trip.start <= last);
  const starts = trips.filter((p) => yearOf(p.trip.start) === y);
  const leave = starts.reduce((a, p) => a + tripCost(cal, p.trip.start, p.trip.end).leave, 0);
  const cost = t.years.get(y) || 0, over = state.settings.yearBudget && cost > state.settings.yearBudget;
  const now = yearOf(today()) === y ? el("i", { class: "now", style: span(today(), today()), title: "Today" }) : null;
  return el("section", { class: "card year" },
    el("div", { class: "card-head" }, el("h2", { text: String(y) }), el("span", { class: `muted${over ? " over" : ""}`, text: starts.length ? `${cost ? about(cost) : "no estimate"}${over ? " (over budget)" : ""} · ${plural(leave, "day")} of leave` : "nothing planned" })),
    el("div", { class: "strip" }, el("div", { class: "cols", "aria-hidden": "true" }, MONTHS.map((m) => el("span", { text: m[0] }))),
      el("div", { class: "lane" }, here.filter((e) => e.kind === "school").map((e) => el("i", { class: `school${e.typical ? " typical" : ""}`, style: span(e.start, e.end), title: `${e.name}, ${niceRange(e.start, e.end)}${e.typical ? " (typical dates)" : ""}` })),
        here.filter((e) => e.kind === "home").map((e) => el("i", { class: "home", style: span(e.start, e.end), title: `${e.name}, ${niceRange(e.start, e.end)} (home)` })),
        here.filter((e) => e.kind === "holiday").map((e) => el("i", { class: "holiday", style: span(e.start, e.end), title: `${e.name}, ${niceDate(e.start)}` })), now,
        trips.map((p) => el("a", { class: `trip${p.status === "booked" ? " booked" : ""}`, href: `#/place/${p.id}`, style: span(p.trip.start, p.trip.end), title: `${nameOf(p)}, ${niceRange(p.trip.start, p.trip.end)}`, "aria-label": nameOf(p) }, p.plan?.emoji || "🧭")))),
    starts.length ? el("ul", { class: "list" }, starts.map((p) => el("li", {}, el("a", { class: "grow trip-row", href: `#/place/${p.id}` }, el("b", { text: `${p.plan?.flag || ""} ${nameOf(p)}` }), el("span", { class: "muted small-text", text: `${niceRange(p.trip.start, p.trip.end)}${p.status === "booked" ? " · booked" : ""}` })), el("span", { text: p.plan?.currency === cur() ? about(costOf(p).mid) : "—" })))) : null);
}

function daysCard(cal) {
  const s = state.settings;
  const box = el("textarea", { rows: 2, maxlength: 2000, "aria-label": "Holidays, school breaks or dates at home to add", placeholder: "Our school district's breaks for the next two years, or: grandma visits July 3 to 20" });
  const go = el("button", { type: "submit", class: "ghost", disabled: state.busy === "days" }, state.busy === "days" ? "Looking them up…" : "Look up and check");
  const found = state.foundDays;
  const soon = cal.events.filter((e) => e.end >= today()).slice(0, 14);
  return el("section", { class: "card stack" }, el("h2", { text: "Holidays and breaks" }),
    el("div", { class: "legend" }, el("span", {}, el("i", { class: "holiday" }), "Public holiday"), s.school ? el("span", {}, el("i", { class: "school" }), "School break") : null, s.school ? el("span", {}, el("i", { class: "school typical" }), "Typical break, until you add yours") : null, cal.home.length ? el("span", {}, el("i", { class: "home" }), "We're home") : null),
    el("ul", { class: "plain cols2" }, soon.map((e) => el("li", { class: "small-text" }, el("b", { text: e.name }), ` ${niceRange(e.start, e.end)}`, e.typical ? el("span", { class: "muted", text: " (typical)" }) : null))),
    el("form", { class: "stack", onsubmit: async (e) => {
      e.preventDefault();
      const text = box.value.trim();
      if (!text || state.busy) return;
      state.busy = "days";
      go.disabled = true;
      go.textContent = "Looking them up…";
      try {
        const { text: reply } = await callLLM(daysAsk({ text, today: today(), settings: s }));
        state.foundDays = cleanDays(jsonIn(reply), today());
        // A school closure on a public holiday is already on the calendar.
        state.foundDays.days = state.foundDays.days.filter((d) => !(d.kind === "school" && d.start === d.end && cal.holiday.has(d.start)));
        box.value = "";
      } catch (err) { toast(`Couldn't look that up: ${err.message}`, 5000); }
      state.busy = "";
      document.activeElement?.blur();
      draw(true);
    } }, el("label", {}, "Add your own, in your words", box), el("div", { class: "row-end" }, go)),
    found ? el("div", { class: "notice stack" }, found.days.length ? el("b", { text: "Check these against the official calendar, then add them." }) : el("b", { text: "No dates found." }), found.note ? el("p", { text: found.note }) : null,
      el("ul", { class: "plain" }, found.days.map((d) => el("li", { class: "row" }, el("span", { class: "grow", text: `${d.name}: ${niceRange(d.start, d.end)} (${{ school: "school break", holiday: "off work", home: "we're home, no trips" }[d.kind]})` }), btn("Drop", () => { found.days = found.days.filter((x) => x !== d); draw(); }, "quiet small")))),
      el("div", { class: "row-end" }, btn("Discard", () => { state.foundDays = null; draw(); }, "quiet"), found.days.length ? btn(`Add ${found.days.length}`, async () => {
        try {
          state.days = await journal.changeDays((list) => [...list.filter((x) => !found.days.some((d) => d.name === x.name && d.start === x.start)), ...found.days.map((d) => ({ ...d, id: newId() }))]);
          state.foundDays = null;
          state.draft = null;
          draw();
        } catch (err) { toast(`Couldn't save: ${err.message}`); }
      }) : null)) : null,
    state.days.length ? el("details", {}, el("summary", { text: `Dates you've added (${state.days.length})` }), el("ul", { class: "plain" }, [...state.days].sort((a, b) => a.start.localeCompare(b.start)).map((d) => el("li", { class: "row" }, el("span", { class: "grow", text: `${d.name}: ${niceRange(d.start, d.end)}` }), btn("Remove", async () => {
      try { state.days = await journal.changeDays((list) => list.filter((x) => x.id !== d.id)); state.draft = null; draw(); } catch (err) { toast(err.message); }
    }, "quiet small"))))) : null,
    el("details", {}, el("summary", { text: "Which holidays count" }), el("div", { class: "stack checks" },
      check("US public holidays", s.us, (on) => { state.draft = null; changeSettings((x) => { x.us = on; }); }),
      s.us ? US_HOLIDAY_NAMES.map((n) => check(n, !s.skip.includes(n), (on) => { state.draft = null; changeSettings((x) => { x.skip = on ? x.skip.filter((k) => k !== n) : [...x.skip, n]; }); }, "sub")) : null,
      check("Plan around school", s.school, (on) => { state.draft = null; changeSettings((x) => { x.school = on; }); }))));
}
const check = (label, on, set, cls = "") => el("label", { class: `check ${cls}` }, el("input", { type: "checkbox", checked: on, onchange: (e) => { const v = e.target.checked; e.target.blur(); set(v); } }), label);

// ---------- us ----------

function usView(v) {
  const s = state.settings, page = el("div", { class: "page" });
  v.append(page);
  const text = el("textarea", { rows: 7, maxlength: 6000, id: "taste", placeholder: "Two adults and a seven-year-old. We're vegetarian and love street food and spicy things. We like small, characterful places to stay over big resorts, somewhere quiet with a kitchen. Easy mornings, one big thing a day. Temples, mountains and trains, yes; nightlife and long museum days, no. We'll spend on food and experiences, not on fancy hotels.", value: s.taste.text });
  const home = el("input", { placeholder: "Your city and nearest airport", maxlength: 120, value: s.home });
  const names = [0, 1].map((i) => el("input", { maxlength: 30, placeholder: i ? "Your partner" : "You", value: s.people[i] }));
  const currency = el("select", {}, [["USD", "US dollar ($)"], ["INR", "Indian rupee (₹)"], ["EUR", "Euro (€)"], ["GBP", "Pound (£)"], ["CAD", "Canadian dollar"], ["AUD", "Australian dollar"], ["SGD", "Singapore dollar"]].map(([k, t]) => el("option", { value: k, selected: s.currency === k }, t)));
  const save = el("button", { type: "submit", disabled: state.busy === "taste" }, state.busy === "taste" ? "Reading…" : "Save");
  fill(page, el("div", { class: "head" }, el("h1", { text: "How we travel" }), el("p", { class: "muted", text: "Food, where you like to stay, your pace, who's coming, which passports you hold, what you'd never do. Write it as you'd tell a friend; every plan is made from this." })),
    staleNotice(),
    el("form", { class: "card stack", onsubmit: async (e) => {
      e.preventDefault();
      const words = text.value.trim(), changed = words !== s.taste.text || home.value.trim() !== s.home;
      const next = { home: home.value.trim(), people: names.map((n) => n.value.trim()), currency: currency.value };
      state.busy = "taste";
      save.disabled = true;
      save.textContent = "Reading…";
      let read = s.taste.read;
      if (words !== s.taste.text) {
        read = null;
        if (words) read = await callLLM(tasteAsk(words)).then((r) => cleanTaste(jsonIn(r.text)), () => null);
      }
      state.busy = "";
      document.activeElement?.blur();
      const ok = await changeSettings((x) => { Object.assign(x, next); if (changed) x.taste = { text: words, read, at: Date.now() }; });
      if (ok) toast("Saved."); else { save.disabled = false; save.textContent = "Save"; }
    } }, el("label", { for: "taste" }, "In your own words"), text,
    el("div", { class: "form2" }, el("label", {}, "Home", home), el("label", {}, "Money in", currency), el("label", {}, "Name", names[0]), el("label", {}, "Name", names[1])), el("div", { class: "row-end" }, save)));
  const read = s.taste.read;
  if (read) page.append(el("section", { class: "card" }, el("h2", { text: "What we understood" }), el("dl", { class: "facts" }, Object.entries(TASTE_LABELS).filter(([k]) => read[k]?.length).map(([k, label]) => [el("dt", { text: label }), el("dd", { class: "row wrap" }, read[k].map((x) => el("span", { class: "chip accent", text: x })))])),
    el("p", { class: "muted small-text", text: "Something off? Change your words above and save again." })));
}

// ---------- start ----------

async function refresh() {
  const data = await journal.load();
  Object.assign(state, data);
}

async function start() {
  state.loading = true;
  state.error = "";
  render();
  try {
    await refresh();
  } catch (e) {
    state.error = `Couldn't open the journal: ${e.message}`;
  }
  state.loading = false;
  render();
  if (state.error) return;
  state.fares = await pricesReady();
  await watchPosters();
  resume();
  draw();
}

// Pick up what the other person changed, when coming back and every minute.
async function sync() {
  if (document.hidden || state.loading || state.error) return;
  retryDropped();
  const all = () => JSON.stringify([state.settings, state.days, state.places, state.prices, state.fares]), before = all();
  try { await refresh(); state.fares = await pricesReady(); } catch { return; }
  if (all() !== before) { draw(); watchPosters(); }
  resume();
}
document.addEventListener("visibilitychange", sync);
setInterval(sync, 60000);
start();
