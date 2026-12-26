// Adding up budgets. The model estimates each line; every total is worked out
// here, so the numbers on the page always agree with each other.

import { daysBetween } from "./calendar.js";

export function money(n, currency = "USD") {
  return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 0 }).format(Math.round(n));
}

// rough rounds to what an estimate can honestly claim.
export function rough(n) {
  const step = n >= 10000 ? 500 : n >= 1000 ? 100 : 10;
  return Math.round(n / step) * step;
}

export function budgetOf(plan) {
  const lines = plan?.budget || [];
  const low = lines.reduce((a, l) => a + l.low, 0);
  const high = lines.reduce((a, l) => a + l.high, 0);
  return { low, high, mid: (low + high) / 2 };
}

// totals adds up the wishes still ahead, by year for those with dates.
// Plans priced in another currency are counted, not added. costOf can price a
// place better than its plan does, once some of it is booked or watched.
export function totals(places, currency, costOf = (p) => budgetOf(p.plan)) {
  const out = { low: 0, high: 0, mid: 0, dated: 0, undated: 0, years: new Map(), priced: 0, unpriced: 0 };
  for (const p of places) {
    if (p.status === "been") continue;
    if (!p.plan || p.plan.currency !== currency) { out.unpriced++; continue; }
    const b = costOf(p);
    out.priced++;
    out.low += b.low; out.high += b.high; out.mid += b.mid;
    if (p.trip) {
      const y = Number(p.trip.start.slice(0, 4));
      out.years.set(y, (out.years.get(y) || 0) + b.mid);
      out.dated += b.mid;
    } else out.undated += b.mid;
  }
  return out;
}

// monthlySaving is the steady amount to put aside so that every dated trip is
// paid for by the day it starts, given what's saved already.
//   trips: [{start, cost}]
export function monthlySaving(trips, saved, today) {
  let sum = 0, need = 0, tightest = null;
  for (const t of [...trips].sort((a, b) => a.start.localeCompare(b.start))) {
    if (t.start <= today) continue;
    sum += t.cost;
    const months = Math.max(1, daysBetween(today, t.start) / 30.44);
    const each = (sum - saved) / months;
    if (each > need) { need = each; tightest = t; }
  }
  return { monthly: need, tightest, total: sum };
}
