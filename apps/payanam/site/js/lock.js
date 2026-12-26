// A locked trip: what's booked, what's left to do and by when, and what the
// prices the server watches say. Pure functions, used by the page and by the
// API (js/api.js), which the server runs itself: no DOM, and no Unicode
// property escapes in regexes.
//
// p.lock = {at, by, currency, start, end, from, to, adults, ages,
//           stays: [{id, title, area, in, out, why}],
//           tasks: [{id, title, why, due, done}],
//           days: [{date, title, what}],
//           booked: {flights: {price, note, at}, stays: {<id>: {price, note, at}}}}
// Prices come as a report from Hearth's fares service (fares-<id>).

import { addDays, daysBetween } from "./calendar.js";
import { budgetOf } from "./money.js";

// Airlines sell about this many days ahead; Hearth doesn't look before.
export const ON_SALE = 330;
// The longest trip that can be locked, in days.
export const MAX_TRIP = 60;
const BOOK_BY = 60, LATE = 45;

export const emptyBooked = () => ({ flights: null, stays: {} });
export const bookedStay = (lock, id) => lock.booked?.stays?.[id] || null;
export const allBooked = (lock) => Boolean(lock.booked?.flights) && lock.stays.every((s) => bookedStay(lock, s.id));

// The day they fly home: when they leave the last place they sleep, which is
// the day before they're back if the flight is overnight.
export const fliesHome = (lock) => lock.stays[lock.stays.length - 1]?.out || lock.end;

// watchOf is what the server should look prices up for: whatever isn't booked.
export function watchOf(lock) {
  return {
    flights: lock.booked?.flights ? null : { from: lock.from, to: lock.to, out: lock.start, back: fliesHome(lock) },
    stays: lock.stays.filter((s) => !bookedStay(lock, s.id)).map((s) => ({ id: s.id, name: s.title, area: s.area, in: s.in, out: s.out })),
    adults: lock.adults, ages: lock.ages, currency: lock.currency,
  };
}

// The question a price answers, written as the server writes it (flightsFor
// and stayFor in internal/fares), so prices for earlier dates, airports or
// travellers are never shown as today's.
const party = (l) => `${l.adults}|[${l.ages.join(" ")}]|${l.currency}`;
export const flightsFor = (l) => [l.from.join(","), l.to.join(","), l.start, fliesHome(l), party(l)].join("|");
export const stayFor = (l, s) => [s.title, s.area, s.in, s.out, party(l)].join("|");

export function pricesOf(lock, report) {
  const f = report?.flights;
  const stays = {};
  for (const s of lock.stays) stays[s.id] = (report?.stays || []).find((x) => x.id === s.id && x.for === stayFor(lock, s)) || null;
  return { flights: f && f.for === flightsFor(lock) ? f : null, stays, history: report?.history || [] };
}

// The cheapest flight, and one that's enough easier to be worth its price.
export function flightPicks(flights, people) {
  const all = flights?.options || [];
  if (!all.length) return { cheapest: null, easier: null };
  const cheapest = all.reduce((a, b) => (b.price < a.price ? b : a));
  const hard = (o) => o.price + people * (o.minutes / 4 + (o.overnight ? 75 : 0) + o.stops * 15);
  const easier = all.reduce((a, b) => (hard(b) < hard(a) ? b : a));
  return { cheapest, easier: easier !== cheapest && easier.price <= cheapest.price * 1.4 ? easier : null };
}

export const partySize = (l) => l.adults + l.ages.length;
const lowest = (flights) => flightPicks(flights, 1).cheapest?.price || 0;

// flightVerdict says whether to book now. kind is booked, early, none, good,
// now, wait or fair; on is a date that goes with it.
export function flightVerdict(lock, report, today) {
  if (lock.booked?.flights) return { kind: "booked", say: "Booked." };
  const togo = daysBetween(today, lock.start);
  if (togo > ON_SALE) return { kind: "early", say: "Airlines haven't started selling these dates. Prices will be watched from", on: addDays(lock.start, -ON_SALE) };
  const { flights, history } = pricesOf(lock, report), price = lowest(flights);
  if (!price) return { kind: "none", say: flights?.error ? `No prices: ${flights.error}.` : "Prices haven't been looked up yet." };
  if (flights.level === "low") return { kind: "good", say: "Google rates this low for the route, so it's a good time to book." };
  if (togo <= LATE) return { kind: "now", say: "Little time left, and fares usually climb from here. Book soon." };
  const before = history.filter((h) => h.flights && h.day < today).map((h) => h.flights);
  if (before.length >= 5 && price <= Math.min(...before)) return { kind: "good", say: "The lowest since we started watching, so it's a good time to book." };
  if (flights.level === "high" && togo > BOOK_BY) return { kind: "wait", say: "Google rates this high for the route. Worth waiting, but book by", on: bookBy(lock.start, today) };
  return { kind: "fair", say: `${flights.level === "typical" ? "About usual for the route. " : ""}We'll keep watching. Book by`, on: bookBy(lock.start, today) };
}

export function stayVerdict(lock, stay, report, today) {
  if (bookedStay(lock, stay.id)) return { kind: "booked", say: "Booked." };
  const togo = daysBetween(today, stay.in);
  if (togo > ON_SALE) return { kind: "early", say: "Too far ahead for room prices. They'll be watched from", on: addDays(stay.in, -ON_SALE) };
  const got = pricesOf(lock, report).stays[stay.id];
  if (!got?.at) return { kind: "none", say: got?.error ? `No prices: ${got.error}.` : "Prices haven't been looked up yet." };
  if (!got.room) return { kind: "none", say: "Google Hotels has no price for it on these dates. Ask them, or pick another." };
  if (togo <= LATE) return { kind: "now", say: "Little time left. Book soon." };
  return { kind: "fair", say: "A room you can cancel holds this price while we keep watching. Book by", on: bookBy(lock.start, today) };
}

// bookBy leaves two months, or a week from now when it's closer than that.
export function bookBy(start, today) {
  const ideal = addDays(start, -BOOK_BY), soon = addDays(today, 7);
  if (ideal >= soon) return ideal;
  return soon < start ? soon : today;
}

// readiness is everything between here and leaving, as one list.
export function readiness(lock, today) {
  const by = bookBy(lock.start, today);
  const items = [
    { id: "flights", title: "Book the flights", due: by, done: Boolean(lock.booked?.flights) },
    ...lock.stays.map((s) => ({ id: s.id, title: `Book ${s.title}`, due: by, done: Boolean(bookedStay(lock, s.id)) })),
    ...lock.tasks.map((t) => ({ id: t.id, title: t.title, due: t.due, done: Boolean(t.done) })),
  ];
  const left = items.filter((i) => !i.done).sort((a, b) => a.due.localeCompare(b.due));
  return { items, done: items.length - left.length, total: items.length, next: left[0] || null, late: left.filter((i) => i.due < today).length };
}

// needsRelock: the dates were changed after the trip was locked.
export const needsRelock = (p) => Boolean(p.lock && p.trip && (p.lock.start !== p.trip.start || p.lock.end !== p.trip.end));

// costOf is the plan's budget with its flights and stay replaced by what was
// paid or what they cost now, and how much of it is already paid.
export function costOf(p, report) {
  const lines = (p.plan?.budget || []).map((l) => ({ ...l }));
  const out = { ...budgetOf(p.plan), paid: 0, real: [] };
  const lock = p.lock;
  if (!lock || lock.currency !== p.plan?.currency) return out;
  const { flights, stays } = pricesOf(lock, report);
  const swap = (re, item, amount) => {
    if (!amount) return;
    const rest = lines.filter((l) => !re.test(l.item));
    lines.length = 0;
    lines.push({ item, low: amount, high: amount }, ...rest);
    out.real.push(item);
  };
  swap(/flight|airfare/i, "Flights", lock.booked?.flights?.price || (lock.booked?.flights ? 0 : lowest(flights)));
  const each = lock.stays.map((s) => bookedStay(lock, s.id)?.price || (bookedStay(lock, s.id) ? 0 : stays[s.id]?.room?.total || 0));
  // One price missing would make the whole stay look cheap.
  if (each.length && each.every(Boolean)) swap(/stay|hotel|lodging|accommodation/i, "Stay", each.reduce((a, b) => a + b, 0));
  out.paid = (lock.booked?.flights?.price || 0) + lock.stays.reduce((a, s) => a + (bookedStay(lock, s.id)?.price || 0), 0);
  return { ...out, ...budgetOf({ budget: lines }) };
}

// record notes a booking, or takes it back, and keeps the trip's status right.
export function record(p, what, booking) {
  const lock = p.lock;
  lock.booked = { ...emptyBooked(), ...lock.booked };
  if (what === "flights") lock.booked.flights = booking;
  else if (booking) lock.booked.stays = { ...lock.booked.stays, [what]: booking };
  else { lock.booked.stays = { ...lock.booked.stays }; delete lock.booked.stays[what]; }
  if (p.status !== "been") p.status = allBooked(lock) ? "booked" : "wish";
}

// ---------- links to book with ----------

export function flightsLink(lock, flights) {
  if (flights?.url) return flights.url;
  const kids = lock.ages.length ? ` ${lock.ages.length} ${lock.ages.length === 1 ? "child" : "children"}` : "";
  return `https://www.google.com/travel/flights?hl=en&curr=${lock.currency}&q=${encodeURIComponent(`Flights from ${lock.from[0]} to ${lock.to[0]} on ${lock.start} through ${fliesHome(lock)} for ${lock.adults} adults${kids}`)}`;
}

export function roomsLink(lock, s, name = s.title) {
  const q = [["ss", `${name}, ${s.area}`], ["checkin", s.in], ["checkout", s.out], ["group_adults", lock.adults], ["group_children", lock.ages.length], ...lock.ages.map((a) => ["age", a]), ["no_rooms", 1], ["selected_currency", lock.currency]];
  return `https://www.booking.com/searchresults.html?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

// ---------- a calendar file ----------

const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/([,;])/g, "\\$1");
// Lines are at most 75 bytes; 24 characters are never more than that.
const fold = (line) => (line.length <= 60 && /^[\x20-\x7e]*$/.test(line) ? line : Array.from(line).reduce((out, c) => {
  const last = out[out.length - 1];
  if (last.length >= 24) out.push(` ${c}`); else out[out.length - 1] = last + c;
  return out;
}, [""]).join("\r\n"));

export function calendarFile(p, today, stamp = new Date()) {
  const lock = p.lock, name = p.plan?.name || p.ask;
  const compact = (d) => d.replace(/-/g, "");
  const at = `${stamp.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
  const event = (id, title, start, end, what) => ["BEGIN:VEVENT", `UID:${p.id}-${id}@payanam.hearth`, `DTSTAMP:${at}`, `DTSTART;VALUE=DATE:${compact(start)}`, `DTEND;VALUE=DATE:${compact(addDays(end, 1))}`,
    `SUMMARY:${icsText(title)}`, ...(what ? [`DESCRIPTION:${icsText(what)}`] : []), "TRANSP:TRANSPARENT",
    ...(start > today ? ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(title)}`, "TRIGGER:-PT15H", "END:VALARM"] : []), "END:VEVENT"];
  const why = new Map(lock.tasks.map((t) => [t.id, t.why]));
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hearth//Payanam//EN", "CALSCALE:GREGORIAN",
    ...event("trip", name, lock.start, lock.end, lock.days.map((d) => `${d.date}: ${d.title}`).join("\n")),
    ...readiness(lock, today).items.filter((i) => !i.done).flatMap((i) => event(i.id, `${name}: ${i.title}`, i.due < today ? today : i.due, i.due < today ? today : i.due, why.get(i.id))),
    "END:VCALENDAR"];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
