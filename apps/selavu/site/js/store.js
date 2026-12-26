// Receipts, stores and settings live in the app's data on the home server,
// so every device in the house sees the same books.
//   stores          [{id, name, chain, address, city, lat, lng}]
//   settings        {home: {address, lat, lng}, currency}
//   r-YYYY-MM[-n]   {receipts: [...]} one month of receipts, split into
//                   parts when a month outgrows a value (256 KB).
// Receipts older than a year are dropped, with their photos.

import { itemKey } from "./stats.js";

const base = "/_api/data";
export const PART_BYTES = 200 << 10;
export const KEEP_DAYS = 366;

async function get(key, fallback) {
  const res = await fetch(`${base}/${key}`, { cache: "no-store" });
  if (res.status === 404) return fallback;
  if (!res.ok) throw new Error(`couldn't load ${key} (${res.status})`);
  return res.json();
}

async function put(key, value) {
  const res = await fetch(`${base}/${key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new Error(b.error || `couldn't save (${res.status})`);
  }
}

async function del(key) {
  const res = await fetch(`${base}/${key}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`couldn't delete (${res.status})`);
}

async function keys() {
  const res = await fetch(base, { cache: "no-store" });
  if (!res.ok) throw new Error(`couldn't list the books (${res.status})`);
  return (await res.json()).keys || [];
}

export function newId(now = Date.now()) {
  const r = crypto.getRandomValues(new Uint8Array(4));
  return now.toString(36) + [...r].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const monthOf = (date) => String(date).slice(0, 7);
const MONTH_KEY = /^r-(\d{4}-\d{2})(?:-(\d+))?$/;

// cutoff is the oldest date (YYYY-MM-DD) kept.
export function cutoff(now = new Date()) {
  const d = new Date(now.getTime() - KEEP_DAYS * 86400000);
  return d.toISOString().slice(0, 10);
}

// parts splits a month's receipts into values that each fit.
export function parts(receipts, limit = PART_BYTES) {
  const out = [[]];
  let size = 2;
  for (const r of receipts) {
    const n = JSON.stringify(r).length + 1;
    if (size + n > limit && out[out.length - 1].length) { out.push([]); size = 2; }
    out[out.length - 1].push(r);
    size += n;
  }
  return out;
}

export function slug(s) {
  return String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 40) || "store";
}

// storeId is the same for the same store at the same address.
export function storeId(name, address) {
  const a = String(address || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  let h = 0;
  for (const c of a) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `${slug(name)}-${h.toString(36).slice(0, 5) || "0"}`;
}

// matchStore finds the store a receipt names among the ones in the books.
export function matchStore(stores, s) {
  const n = itemKey(s.name), a = itemKey(s.address).slice(0, 14);
  return stores.find((x) => itemKey(x.name) === n && (!a || !x.address || itemKey(x.address).slice(0, 14) === a))
    || stores.find((x) => itemKey(x.name) === n && x.city && itemKey(x.city) === itemKey(s.city) && !s.address);
}

// sameReceipt finds one already in the books: same store, day and total.
export function sameReceipt(receipts, r, sid) {
  return receipts.find((x) => x.storeId === sid && x.date === r.date && Math.abs(Number(x.total) - Number(r.total)) < 0.01);
}

export const books = {
  async load() {
    const [stores, settings, all] = await Promise.all([get("stores", []), get("settings", {}), keys()]);
    const months = all.filter((k) => MONTH_KEY.test(k));
    const lists = await Promise.all(months.map((k) => get(k, { receipts: [] })));
    const receipts = lists.flatMap((v) => (Array.isArray(v?.receipts) ? v.receipts : []));
    receipts.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.added || 0) - (a.added || 0));
    return { stores: Array.isArray(stores) ? stores : [], settings: settings || {}, receipts, monthKeys: months };
  },

  // saveMonth rewrites one month from the full receipt list.
  async saveMonth(month, receipts, monthKeys) {
    const mine = receipts.filter((r) => monthOf(r.date) === month);
    const chunks = mine.length ? parts(mine) : [];
    const names = chunks.map((_, i) => (i ? `r-${month}-${i + 1}` : `r-${month}`));
    for (let i = 0; i < chunks.length; i++) await put(names[i], { receipts: chunks[i] });
    const stale = monthKeys.filter((k) => k.match(MONTH_KEY)?.[1] === month && !names.includes(k));
    for (const k of stale) await del(k);
    return [...monthKeys.filter((k) => k.match(MONTH_KEY)?.[1] !== month), ...names];
  },

  saveStores(stores) { return put("stores", stores); },
  saveSettings(settings) { return put("settings", settings); },

  // prune drops receipts and months older than a year; returns what's left.
  async prune(data, now = new Date()) {
    const keep = cutoff(now);
    const old = data.receipts.filter((r) => (r.date || "") < keep);
    if (!old.length) return data;
    const receipts = data.receipts.filter((r) => (r.date || "") >= keep);
    let monthKeys = data.monthKeys;
    for (const m of new Set(old.map((r) => monthOf(r.date)))) monthKeys = await this.saveMonth(m, receipts, monthKeys);
    for (const r of old) if (r.image) await forgetPhoto(r.image);
    return { ...data, receipts, monthKeys };
  },
};

export const photoURL = (key) => `/_api/image/files/${key}.jpg`;

export async function uploadPhoto(key, blob) {
  const res = await fetch(photoURL(key), { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new Error(res.status === 429 ? "That's all the receipt photos for today; try again tomorrow." : b.error || `couldn't keep the photo (${res.status})`);
  }
}

export async function forgetPhoto(key) {
  await fetch(photoURL(key), { method: "DELETE" }).catch(() => {});
}

// shrink turns a photo into a JPEG of at most `side` pixels, keeping receipt
// text readable: {blob, data (base64), mime}.
export async function shrink(file, side = 2000) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("couldn't read that picture"))), "image/jpeg", 0.85));
  const data = await new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.readAsDataURL(blob);
  });
  return { blob, data, mime: "image/jpeg" };
}
