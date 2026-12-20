// Reading a receipt photo into a structured receipt with Gemini, and placing
// the store on the map.

import { CATEGORY_NAMES } from "./stats.js";

const UNITS = ["each", "lb", "kg", "oz", "g", "gal", "L", "ml", "dozen", "pack"];

export function readerSystem({ currency = "USD", knownItems = [], knownStores = [], today = new Date().toISOString().slice(0, 10) } = {}) {
  return `You read photos of shopping receipts and bills for a family's expense tracker. The family lives in the San Francisco Bay Area. Today is ${today}.

Read every purchased line. Ignore lines that aren't purchases (loyalty numbers, card details, "you saved", balances), but apply discounts and coupons to the line they belong to so each line's total is what was actually paid for it.

For each line:
- name: the text as printed (abbreviations and all).
- item: a clear, plain, generic product name a person would search for, in Title Case, with the size if printed (like "Whole Milk, 1 gal", "Bananas", "Large Brown Eggs, 12 ct", "Basmati Rice, 10 lb", "Regular Gasoline"). Drop brand names unless the product is the brand (like "Coca-Cola, 12 pk"). Use the same item name for the same product every time.${knownItems.length ? ` These items are already tracked; when a line is one of them, use that exact name:\n${knownItems.join("; ")}` : ""}
- category: one of ${CATEGORY_NAMES.join(", ")}.
- qty: how many units were bought (weight for things sold by weight).
- unit: one of ${UNITS.join(", ")}.
- unit_price: price of one unit.
- total: what was paid for the line.

The store: its name as people call it (like "Costco", "Trader Joe's", "Shell"), its chain if any, and its street address and city. If the receipt has no address, search for the store, using the city or phone number printed on it, and give the most likely address. Give the store's latitude and longitude if you know or found them.${knownStores.length ? ` Stores already tracked (reuse the exact name and address when it's one of these):\n${knownStores.join("\n")}` : ""}

Restaurants, gas stations, pharmacies and other bills count too: use the closest category (Dining out, Fuel & transport...). Use ${currency} unless the receipt shows another currency.

If the photo isn't a receipt or can't be read, return {"error": "a short reason"}.

Reply with only this JSON, no code fences:
{"store": {"name": string, "chain": string, "address": string, "city": string, "lat": number|null, "lng": number|null}, "date": "YYYY-MM-DD", "time": "HH:MM", "currency": string, "category": string, "items": [{"name": string, "item": string, "category": string, "qty": number, "unit": string, "unit_price": number, "total": number}], "subtotal": number, "tax": number, "total": number, "payment": string, "note": string}
- category: the receipt's main category.
- note: anything worth knowing (a part you couldn't read, a refund), or "".`;
}

const num = (x) => {
  const n = typeof x === "string" ? Number(x.replace(/[^0-9.-]/g, "")) : Number(x);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const str = (x, n = 120) => (typeof x === "string" ? x.trim().slice(0, n) : "");
const coord = (x, lim) => (Number.isFinite(Number(x)) && x !== null && x !== "" && Math.abs(Number(x)) <= lim ? Number(x) : null);

// clean checks a receipt from the model and fills in what it can.
export function clean(raw, { today = new Date().toISOString().slice(0, 10), currency = "USD" } = {}) {
  if (!raw || typeof raw !== "object") throw new Error("I couldn't read that receipt.");
  if (raw.error) throw new Error(`I couldn't read that receipt: ${str(raw.error, 200)}`);
  const s = raw.store && typeof raw.store === "object" ? raw.store : {};
  const items = (Array.isArray(raw.items) ? raw.items : []).map((l) => {
    const qty = num(l.qty) > 0 ? num(l.qty) : 1;
    const total = num(l.total);
    let unitPrice = num(l.unit_price);
    if (!(unitPrice > 0) && total) unitPrice = Math.round((total / qty) * 100) / 100;
    return {
      name: str(l.name, 80) || str(l.item, 80),
      item: str(l.item, 80) || str(l.name, 80),
      category: CATEGORY_NAMES.includes(l.category) ? l.category : "Other",
      qty, unit: UNITS.includes(l.unit) ? l.unit : "each", unitPrice, total,
    };
  }).filter((l) => l.item && (l.total || l.unitPrice));
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw.date) && raw.date <= today ? raw.date : today;
  const lineSum = items.reduce((a, l) => a + l.total, 0);
  const total = num(raw.total) || Math.round((lineSum + num(raw.tax)) * 100) / 100;
  return {
    store: { name: str(s.name, 60) || "Unknown store", chain: str(s.chain, 60), address: str(s.address, 160), city: str(s.city, 60), lat: coord(s.lat, 90), lng: coord(s.lng, 180) },
    date, time: /^\d{1,2}:\d{2}$/.test(raw.time) ? raw.time : "",
    currency: /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : currency,
    category: CATEGORY_NAMES.includes(raw.category) ? raw.category : (items[0]?.category || "Other"),
    items, subtotal: num(raw.subtotal) || Math.round(lineSum * 100) / 100, tax: num(raw.tax), total,
    payment: str(raw.payment, 40), note: str(raw.note, 300),
  };
}

// mismatch says when the lines don't add up to the total, so the review
// screen can point at it.
export function mismatch(r) {
  const lines = r.items.reduce((a, l) => a + (Number(l.total) || 0), 0);
  const gap = Math.round((Number(r.total) - lines - (Number(r.tax) || 0)) * 100) / 100;
  return Math.abs(gap) > Math.max(0.05, Number(r.total) * 0.01) ? gap : 0;
}

// geocode finds a place on OpenStreetMap: {lat, lng} or null.
export async function geocode(query) {
  if (!String(query || "").trim()) return null;
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(query)}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const [hit] = await res.json();
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon) } : null;
  } catch {
    return null;
  }
}

// placeName turns a point back into a street address, or "".
export async function placeName(lat, lng) {
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lng}`, { headers: { Accept: "application/json" } });
    if (!res.ok) return "";
    const a = (await res.json()).address || {};
    const street = [a.house_number, a.road].filter(Boolean).join(" ");
    return [street, a.city || a.town || a.village || a.suburb, a.state, a.postcode].filter(Boolean).join(", ");
  } catch {
    return "";
  }
}
