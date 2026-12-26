// What API keys with read + action can do here. The server runs this file
// itself (see internal/web/gwops.go), so no DOM, fetch or crypto: an action
// gets the request and the stored books, and returns what to save.

import { clean } from "./receipts.js";
import { PART_BYTES, cutoff, matchStore, monthOf, sameReceipt, storeId } from "./store.js";

const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const cents = (n) => Math.round(n * 100) / 100;
const pad = (n) => String(n).padStart(2, "0");
const localDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const amount = (x) => x === undefined || x === null || (typeof x === "number" && Number.isFinite(x));

// A real day on the calendar, not just the right shape.
function isDay(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function newId(now) {
  let r = "";
  for (let i = 0; i < 8; i++) r += Math.floor(Math.random() * 16).toString(16);
  return now.toString(36) + r;
}

// addReceipt puts one receipt in the books, adding its store if it's new.
export function addReceipt(body, data, who = {}, now = new Date()) {
  const today = localDay(now);
  if (typeof body.store?.name !== "string" || !body.store.name.trim()) refuse("store.name is required");
  if (!isDay(body.date)) refuse("date is required, as YYYY-MM-DD");
  if (body.date > today) refuse(`date ${body.date} is in the future (today is ${today})`);
  if (body.date < cutoff(now)) refuse("Selavu keeps one year of receipts, and that date is older");
  if (body.items !== undefined && !Array.isArray(body.items)) refuse("items must be a list");
  const items = body.items || [];
  if (items.length > 300) refuse("up to 300 items a receipt");
  for (const k of ["subtotal", "tax", "total"]) if (!amount(body[k])) refuse(`${k} must be a number`);
  items.forEach((l, i) => {
    if (!l || typeof l !== "object" || !(l.item || l.name)) refuse(`items[${i}] needs an item name`);
    for (const k of ["qty", "unit_price", "total"]) if (!amount(l[k])) refuse(`items[${i}].${k} must be a number`);
    if (!l.total && !l.unit_price) refuse(`items[${i}] needs a total or a unit_price`);
  });

  const settings = data.settings || {};
  const r = clean({
    ...body,
    items: items.map((l) => ({ ...l, total: l.total || cents(l.unit_price * (l.qty > 0 ? l.qty : 1)) })),
  }, { today, currency: settings.currency || "USD" });
  if (!(r.total > 0)) refuse("a total, or items that add up to one, is required");

  const save = {};
  let stores = Array.isArray(data.stores) ? data.stores : [];
  const id = storeId(r.store.name, r.store.address || r.store.city);
  let store = matchStore(stores, r.store) || stores.find((s) => s.id === id);
  if (!store) {
    store = { id, name: r.store.name, chain: r.store.chain, address: r.store.address, city: r.store.city, lat: r.store.lat, lng: r.store.lng };
    stores = [...stores, store];
    save.stores = stores;
  }

  const month = monthOf(r.date);
  const list = (key) => (Array.isArray(data[key]?.receipts) ? data[key].receipts : []);
  const partKey = (n) => (n > 1 ? `r-${month}-${n}` : `r-${month}`);
  const have = Object.keys(data).filter((k) => k === partKey(1) || k.startsWith(`${partKey(1)}-`)).flatMap(list);
  const same = sameReceipt(have, r, store.id);
  if (same && body.again !== true) return { save: {}, answer: { already: true, receipt: same } };

  const rec = {
    id: newId(now.getTime()), date: r.date, time: r.time, storeId: store.id, storeName: store.name, category: r.category,
    items: r.items, subtotal: r.subtotal, tax: r.tax, total: r.total,
    currency: r.currency, payment: r.payment, note: r.note, image: "", added: now.getTime(), addedBy: String(who.key || "API").slice(0, 60),
  };
  // Into the first part of the month with room, leaving the others alone.
  let n = 1;
  while (list(partKey(n)).length && JSON.stringify([...list(partKey(n)), rec]).length > PART_BYTES) n++;
  save[partKey(n)] = { receipts: [...list(partKey(n)), rec] };
  return { save, answer: { already: false, receipt: rec } };
}
