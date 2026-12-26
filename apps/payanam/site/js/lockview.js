// The locked trip on a place's page: what's booked, what the prices are
// doing, what to do by when and the plan for each day.

import { daysBetween, isDate } from "./calendar.js";
import { el, niceDay, niceRange, plural } from "./dom.js";
import { MAX_TRIP, bookedStay, calendarFile, costOf, fliesHome, flightPicks, flightVerdict, flightsLink, needsRelock, partySize, pricesOf, readiness, roomsLink, stayVerdict } from "./lock.js";
import { budgetOf, money, rough } from "./money.js";
import { readAges, readCodes } from "./sheet.js";

const btn = (label, onclick, cls = "") => el("button", { type: "button", class: cls, onclick }, label);
const out = (href, label, cls = "btn ghost small") => el("a", { class: cls, href, target: "_blank", rel: "noopener noreferrer", text: label });
const TONE = { booked: ["ok", "Booked"], good: ["ok", "Good price"], now: ["warn", "Book soon"], wait: ["", "Wait"], fair: ["", "Watching"], early: ["", "Not on sale yet"], none: ["", "No price yet"] };

const hours = (m) => `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}`;
const clock = (s) => (/\d{2}:\d{2}$/.test(s || "") ? s.slice(-5) : "");
const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 2 ? "just now" : m < 90 ? `${m} minutes ago` : m < 2160 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`;
};
const verdict = (v) => el("p", { class: "small-text verdict" }, el("span", { class: `chip ${TONE[v.kind][0]}`, text: TONE[v.kind][1] }), " ", v.on ? `${v.say} ${niceDay(v.on)}.` : v.say);

// planNow is the way from dreaming to going: pick dates, then lock.
export function planNow(p, { windows, today, lock, sheet, custom, ready }) {
  if (sheet && !sheet.error) return el("section", { class: "card lock-card" }, el("h2", { text: "🔒 Locking the plan" }), el("p", { class: "working", role: "status", "data-sheet": p.id, text: sheet.stage }), el("p", { class: "muted small-text", text: "This takes a minute or two, and carries on if you close the app." }));
  const failed = sheet?.error ? el("p", { class: "notice error", text: `Couldn't lock it: ${sheet.error}` }) : null;
  const what = el("p", { text: `We'll work out where to fly from and where you'll sleep each night, ${ready ? "watch the prices for your exact dates" : "link you to the prices for your exact dates"}, and list what to do by when. You do the booking.` });
  if (p.trip) {
    if (p.trip.start <= today) return null;
    const long = daysBetween(p.trip.start, p.trip.end) >= MAX_TRIP;
    return el("section", { class: "card lock-card" }, el("h2", { text: `Ready to go, ${niceRange(p.trip.start, p.trip.end)}?` }), failed, long ? el("p", { text: `Only trips of up to ${MAX_TRIP} days can be locked.` }) : what,
      long ? null : el("div", { class: "row wrap" }, btn("🔒 Lock the plan", () => lock(), "big-btn"), btn("Different dates", custom, "quiet small")));
  }
  return el("section", { class: "card lock-card" }, el("h2", { text: "Plan now" }), failed, what,
    windows.length ? el("p", { class: "muted small-text", text: "Pick when you'd go to lock it in:" }) : null,
    el("div", { class: "row wrap" }, windows.slice(0, 3).map((w) => btn(`🔒 ${niceRange(w.start, w.end)}`, () => lock(w))), btn(windows.length ? "Other dates" : "Pick your dates", custom, "quiet small")));
}

export function lockedView(p, ctx) {
  const { today, report, ready, checking, sheet, nameOf } = ctx, lock = p.lock;
  const togo = daysBetween(today, lock.start), state = readiness(lock, today), prices = pricesOf(lock, report);
  const parts = [];

  const top = el("section", { class: "card lock-card stack" },
    el("div", { class: "card-head" }, el("h2", { text: `🔒 ${niceRange(lock.start, lock.end)}` }), el("span", { class: "muted", text: togo > 0 ? `${plural(togo, "day")} to go` : lock.end >= today ? "You're there! 🎉" : "Welcome home" })),
    el("div", {}, el("div", { class: "row" }, el("b", { class: "grow", text: `${state.done} of ${state.total} ready` }), state.late ? el("span", { class: "over small-text", text: `${state.late} overdue` }) : null),
      el("div", { class: "meter", role: "img", "aria-label": `${state.done} of ${state.total} ready` }, el("i", { style: `width:${(state.done / state.total) * 100}%` }))),
    state.next ? el("p", {}, el("b", { text: "Next: " }), `${state.next.title}, ${due(state.next.due, today)}.`) : el("p", { text: "Everything's booked and done. Have a wonderful trip!" }),
    costLine(p, report));
  if (sheet && !sheet.error) top.append(el("p", { class: "notice working", role: "status", "data-sheet": p.id, text: sheet.stage }));
  if (sheet?.error) top.append(el("div", { class: "notice error nudge" }, el("span", { text: `Couldn't write the trip sheet: ${sheet.error}` }), btn("Try again", () => ctx.lock(), "small")));
  if (needsRelock(p) && (!sheet || sheet.error)) {
    top.append(el("div", { class: "notice warn nudge" }, el("span", { text: `You've since moved the trip to ${niceRange(p.trip.start, p.trip.end)}. This sheet is for the old dates.${state.items.some((i) => i.done && (i.id === "flights" || lock.stays.some((s) => s.id === i.id))) ? " Change anything you've booked with the airline or hotel yourselves." : ""}` }), btn("Lock the new dates", () => ctx.lock(), "small")));
  }
  top.append(el("div", { class: "row wrap" }, btn("🗓️ Add to calendar", () => download(p, today, nameOf(p)), "ghost small"),
    state.done < state.total && togo > 0 ? el("a", { class: "btn ghost small", href: "#", onclick: (e) => { e.preventDefault(); document.getElementById("todo").scrollIntoView({ behavior: "smooth" }); } }, "What's left") : null));
  parts.push(top);

  const open = !lock.booked?.flights || lock.stays.some((s) => !bookedStay(lock, s.id));
  if (open && togo > 0) parts.push(pricesNote(p, ctx, prices, ready, checking));
  parts.push(flightsCard(p, ctx, prices), staysCard(p, ctx, prices), tasksCard(p, ctx, state), daysCard(lock), detailsCard(p, ctx));
  return parts.filter(Boolean);
}

const due = (d, today) => (d < today ? `was due ${niceDay(d)}` : d === today ? "today" : `by ${niceDay(d)}`);

function costLine(p, report) {
  if (p.lock.currency !== p.plan.currency) return null;
  const now = costOf(p, report), plan = budgetOf(p.plan), f = (n) => money(n, p.plan.currency);
  if (!now.real.length) return el("p", { class: "muted small-text", text: `About ${f(rough(plan.mid))} in the plan. Real prices will replace the flights and stay as they come in.` });
  return el("p", {}, el("b", { text: `About ${f(rough(now.mid))} in all` }), el("span", { class: "muted", text: `, with real prices for ${now.real.join(" and ").toLowerCase()}. The plan said ${f(rough(plan.mid))}.${now.paid ? ` ${f(now.paid)} is paid.` : ""}` }));
}

function pricesNote(p, ctx, prices, ready, checking) {
  if (!ready.ready) {
    return el("div", { class: "notice nudge" }, el("span", {}, el("b", { text: "Live prices are off. " }), "The links below open the right search for your dates and family. To have prices watched for you, add a free SerpApi key on Hearth's admin page."), ready.setup ? out(ready.setup, "Turn on") : null);
  }
  if (checking) return el("p", { class: "muted small-text working", role: "status", text: "Looking up prices for your dates. This can take a minute…" });
  const at = Math.max(prices.flights?.at || 0, ...Object.values(prices.stays).map((s) => s?.at || 0));
  return el("div", { class: "row wrap" }, el("span", { class: "muted small-text", text: at ? `Prices for all of you, checked ${ago(at)}. They're looked up again by themselves.` : "No prices yet." }), btn("Check now", () => ctx.check(), "quiet small"));
}

function flightsCard(p, ctx, prices) {
  const lock = p.lock, booked = lock.booked?.flights, f = (n) => money(n, lock.currency);
  const card = el("section", { class: "card stack" }, el("div", { class: "card-head" }, el("h2", { text: "✈️ Flights" }), el("span", { class: "muted small-text", text: `${lock.from.join(" or ")} to ${lock.to.join(" or ")}, ${niceRange(lock.start, fliesHome(lock))}` })));
  if (booked) { card.append(bookedLine(booked, lock, () => ctx.book("flights", null))); return card; }
  const { cheapest, easier } = flightPicks(prices.flights, partySize(lock));
  const v = flightVerdict(lock, ctx.report, ctx.today);
  if (ctx.ready.ready || v.kind !== "none") card.append(verdict(v));
  if (cheapest) {
    const lows = prices.history.filter((h) => h.flights);
    card.append(el("ul", { class: "plain spots" }, flightRow("Cheapest", cheapest, f), easier ? flightRow("Easier", easier, f, `${f(easier.price - cheapest.price)} more`) : null));
    if (lows.length > 1) {
      const low = lows.reduce((a, b) => (b.flights < a.flights ? b : a));
      card.append(trend(lows), el("p", { class: "muted small-text", text: `Lowest seen: ${f(low.flights)} on ${niceDay(low.day)}.` }));
    }
    if (prices.flights.error) card.append(el("p", { class: "muted small-text", text: `The last check failed (${prices.flights.error}), so these are from ${ago(prices.flights.at)}.` }));
  }
  card.append(el("div", { class: "row wrap" }, out(flightsLink(lock, prices.flights), "Book on Google Flights")), bookForm("flights", "We've booked flights", "Airline and fare, or anything to remember", lock, ctx, cheapest?.price));
  return card;
}

function flightRow(label, o, f, more = "") {
  const stops = o.stops ? `${plural(o.stops, "stop")}${o.overnight ? ", overnight wait" : ""}` : "nonstop";
  return el("li", {}, el("div", { class: "row" }, el("b", { class: "grow", text: `${label}: ${f(o.price)}` }), more ? el("span", { class: "muted small-text", text: more }) : null),
    el("p", { class: "small-text", text: [o.airlines.join(" + "), `${o.from} to ${o.to}`, clock(o.departs) && `leaves ${clock(o.departs)}`, o.minutes ? `${hours(o.minutes)} there` : "", stops].filter(Boolean).join(" · ") }),
    el("p", { class: "muted small-text", text: "Round trip for everyone. You choose the flight home when you book." }));
}

// trend is a small bar for each day's cheapest price.
function trend(days) {
  const last = days.slice(-40), max = Math.max(...last.map((d) => d.flights)), min = Math.min(...last.map((d) => d.flights));
  return el("div", { class: "trend", "aria-hidden": "true" }, last.map((d) => el("i", { class: d.flights === min ? "low" : "", title: niceDay(d.day), style: `height:${max === min ? 60 : 25 + ((d.flights - min) / (max - min)) * 75}%` })));
}

function staysCard(p, ctx, prices) {
  const lock = p.lock, f = (n) => money(n, lock.currency);
  return el("section", { class: "card" }, el("h2", { text: "🛏️ Where you'll sleep" }), el("ul", { class: "plain spots" }, lock.stays.map((s) => {
    const booked = bookedStay(lock, s.id), got = prices.stays[s.id], nights = daysBetween(s.in, s.out), room = got?.room;
    const li = el("li", { class: "stack stay" }, el("div", {}, el("b", { text: s.title }), el("p", { class: "muted small-text", text: `${s.area ? `${s.area} · ` : ""}${niceRange(s.in, s.out)}, ${plural(nights, "night")}` }), s.why ? el("p", { class: "small-text", text: s.why }) : null));
    if (booked) { li.append(bookedLine(booked, lock, () => ctx.book(s.id, null))); return li; }
    const v = stayVerdict(lock, s, ctx.report, ctx.today);
    if (ctx.ready.ready || v.kind !== "none") li.append(verdict(v));
    if (room) li.append(el("p", {}, el("b", { text: f(room.total) }), el("span", { class: "muted small-text", text: ` for ${plural(nights, "night")}, ${f(room.night)} a night` })));
    const others = (got?.others || []).filter((o) => !room || o.total < room.total);
    if (others.length) {
      li.append(el("details", {}, el("summary", { text: room ? `Well rated and cheaper nearby (${others.length})` : `Well rated nearby (${others.length})` }), el("ul", { class: "plain" }, others.map((o) => el("li", { class: "row wrap" }, el("div", { class: "grow" }, el("b", { text: o.name }), el("p", { class: "small-text", text: `${f(o.total)} in all · ★ ${o.rating.toFixed(1)} · ${o.reviews.toLocaleString()} reviews` })),
        out(roomsLink(lock, s, o.name), "Look"), btn("Use this one", () => ctx.swap(s.id, o.name), "quiet small"))))));
    }
    li.append(el("div", { class: "row wrap" }, out(roomsLink(lock, s), "Find on Booking.com"), room?.url ? out(room.url, "Hotel's own site") : null),
      bookForm(s.id, "We've booked this", "Room, or free cancellation until…", lock, ctx, room?.total));
    return li;
  })));
}

const bookedLine = (b, lock, undo) => el("div", { class: "notice ok nudge" }, el("span", {}, el("b", { text: b.price ? `Booked for ${money(b.price, lock.currency)}` : "Booked" }), b.note ? `. ${b.note}` : ""), btn("Not booked after all", undo, "quiet small"));

function bookForm(what, label, hint, lock, ctx, price) {
  const paid = el("input", { type: "number", inputmode: "numeric", min: 1, step: "any", required: true, placeholder: price ? String(price) : "0", "aria-label": `Paid for everyone, in ${lock.currency}` });
  const note = el("input", { maxlength: 300, placeholder: hint, "aria-label": "A note" });
  return el("details", {}, el("summary", { text: label }), el("form", { class: "stack", onsubmit: (e) => {
    e.preventDefault();
    const n = Math.round(Number(paid.value));
    if (!(n > 0)) return;
    document.activeElement?.blur();
    ctx.book(what, { price: n, note: note.value.trim(), at: Date.now() });
  } }, el("div", { class: "form2" }, el("label", {}, `Paid for everyone (${lock.currency})`, paid), el("label", {}, "Note", note)),
  el("p", { class: "muted small-text", text: "Leave out booking codes and passport numbers: anyone on our Wi-Fi can open this page." }), el("div", { class: "row-end" }, el("button", { type: "submit" }, "Mark booked"))));
}

function tasksCard(p, ctx, state) {
  const { today } = ctx, tasks = [...p.lock.tasks].sort((a, b) => Boolean(a.done) - Boolean(b.done) || a.due.localeCompare(b.due));
  const title = el("input", { maxlength: 120, required: true, placeholder: "Ask grandma to water the plants", "aria-label": "Something else to do" });
  const by = el("input", { type: "date", required: true, "aria-label": "By when", min: today, value: p.lock.start > today ? p.lock.start : today });
  return el("section", { class: "card stack", id: "todo" }, el("h2", { text: "Before we go" }),
    el("ul", { class: "plain tasks" }, tasks.map((t) => el("li", {}, el("label", { class: `task${t.done ? " done" : ""}` }, el("input", { type: "checkbox", checked: Boolean(t.done), onchange: (e) => { const on = e.target.checked; e.target.blur(); ctx.tick(t.id, on); } }),
      el("span", {}, el("b", { text: t.title }), t.done ? null : el("span", { class: `small-text ${t.due < today ? "over" : "muted"}`, text: ` ${due(t.due, today)}` }), t.why && !t.done ? el("span", { class: "muted small-text why", text: t.why }) : null)),
    t.own ? btn("Remove", () => ctx.dropTask(t.id), "quiet small") : null))),
    el("form", { class: "row wrap dates", onsubmit: (e) => {
      e.preventDefault();
      if (!title.value.trim() || !isDate(by.value)) return;
      document.activeElement?.blur();
      ctx.addTask(title.value.trim(), by.value);
    } }, title, by, el("button", { type: "submit", class: "ghost" }, "Add")));
}

function daysCard(lock) {
  const day = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return el("section", { class: "card" }, el("h2", { text: "Day by day" }), el("ol", { class: "outline dated" }, lock.days.map((d) => el("li", {}, el("span", { class: "chip", text: day(d.date) }), el("div", {}, el("b", { text: d.title }), el("p", { text: d.what }))))));
}

function detailsCard(p, ctx) {
  const lock = p.lock;
  const from = el("input", { value: lock.from.join(", "), maxlength: 40, autocapitalize: "characters" }), to = el("input", { value: lock.to.join(", "), maxlength: 40, autocapitalize: "characters" });
  const adults = el("input", { type: "number", min: 1, max: 9, value: lock.adults }), ages = el("input", { value: lock.ages.join(", "), maxlength: 40, placeholder: "None" });
  return el("details", { class: "card" }, el("summary", { text: "Airports, who's going, and unlocking" }), el("div", { class: "stack" }, el("form", { class: "stack", onsubmit: (e) => {
    e.preventDefault();
    const next = { from: readCodes(from.value, 4), to: readCodes(to.value, 3), adults: Math.round(Number(adults.value)), ages: readAges(ages.value) };
    if (!next.from.length || !next.to.length || !(next.adults >= 1 && next.adults <= 9)) return ctx.toast("Airports are three letters, like SFO, and at least one adult is going.");
    document.activeElement?.blur();
    ctx.details(next);
  } }, el("div", { class: "form2" }, el("label", {}, "Fly from (we compare them)", from), el("label", {}, "Fly to", to), el("label", {}, "Adults", adults), el("label", {}, "Children's ages when you travel", ages)), el("div", { class: "row-end" }, el("button", { type: "submit", class: "ghost" }, "Save"))),
  el("div", { class: "row wrap" }, btn("Write the sheet again", () => ctx.lock(), "ghost small"), ctx.sure("Unlock", "Unlock, and lose the checklist, prices and bookings noted here?", "Yes, unlock", ctx.unlock)),
  el("p", { class: "muted small-text", text: "Put together by AI. Check deadlines, opening days and entry rules yourselves before relying on them." })));
}

function download(p, today, name) {
  const a = el("a", { href: URL.createObjectURL(new Blob([calendarFile(p, today)], { type: "text/calendar" })), download: `${name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "trip"}.ics` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

// tripStrip is a locked trip at the top of the wishlist.
export function tripStrip(p, { today, report, nameOf }) {
  const lock = p.lock, togo = daysBetween(today, lock.start), state = readiness(lock, today), v = flightVerdict(lock, report, today);
  const price = flightPicks(pricesOf(lock, report).flights, partySize(lock)).cheapest;
  return el("a", { class: "card trip-strip", href: `#/place/${p.id}` }, el("span", { class: "count" }, el("b", { text: togo > 0 ? String(togo) : "🎉" }), el("small", { text: togo > 0 ? (togo === 1 ? "day" : "days") : "now" })),
    el("span", { class: "grow" }, el("b", { text: `${p.plan?.flag || ""} ${nameOf(p)}`.trim() }), el("span", { class: "small-text", text: state.next ? `Next: ${state.next.title}, ${due(state.next.due, today)}` : "Everything's ready" }),
      price ? el("span", { class: "muted small-text", text: `Flights from ${money(price.price, lock.currency)}${v.kind === "good" ? ", a good price" : v.kind === "now" ? ", book soon" : ""}` }) : null,
      el("span", { class: "meter", "aria-hidden": "true" }, el("i", { style: `width:${(state.done / state.total) * 100}%` }))),
    el("span", { class: "muted small-text", text: `${state.done}/${state.total}` }));
}
