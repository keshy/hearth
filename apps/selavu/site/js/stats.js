// Numbers from the receipts: each item's price by store over time, what was
// spent where and when, and the price changes worth knowing about. No DOM
// here, so it's testable.

export const CATEGORIES = [
  ["Produce", "🥬"], ["Dairy & eggs", "🥛"], ["Meat & seafood", "🍗"], ["Bakery", "🍞"],
  ["Pantry", "🥫"], ["Snacks & sweets", "🍪"], ["Beverages", "🧃"], ["Frozen", "🧊"],
  ["Household", "🧻"], ["Personal care", "🧴"], ["Baby & kids", "🧸"], ["Health & pharmacy", "💊"],
  ["Dining out", "🍽️"], ["Fuel & transport", "⛽"], ["Clothing", "👕"], ["Electronics", "🔌"],
  ["Home & garden", "🪴"], ["Other", "🧾"],
];
export const CATEGORY_NAMES = CATEGORIES.map(([n]) => n);
export const categoryEmoji = (c) => (CATEGORIES.find(([n]) => n === c) || CATEGORIES[CATEGORIES.length - 1])[1];

export const itemKey = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const round = (n) => Math.round(n * 100) / 100;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function money(n, currency = "USD") {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v);
  } catch {
    return `$${v.toFixed(2)}`;
  }
}

// unitPrice of a line: what one unit costs (one each, one lb, one gallon).
export function unitPrice(line) {
  if (Number(line.unitPrice) > 0) return Number(line.unitPrice);
  const q = Number(line.qty) || 1;
  return Number(line.total) > 0 ? Number(line.total) / q : 0;
}

// catalog: one entry per item, with every purchase and the latest and
// lowest price at each store. Prices are compared only within a unit.
export function catalog(receipts) {
  const items = new Map();
  for (const r of receipts) {
    for (const line of r.items || []) {
      const key = itemKey(line.item || line.name);
      if (!key) continue;
      const price = unitPrice(line);
      if (!(price > 0)) continue;
      let it = items.get(key);
      if (!it) items.set(key, (it = { key, name: line.item || line.name, category: line.category || "Other", unit: line.unit || "each", points: [], stores: {}, spent: 0, count: 0 }));
      const unit = line.unit || "each";
      it.points.push({ date: r.date, storeId: r.storeId, price: round(price), unit, qty: Number(line.qty) || 1, receiptId: r.id });
      it.spent += Number(line.total) || price;
      it.count++;
    }
  }
  for (const it of items.values()) {
    it.points.sort((a, b) => a.date.localeCompare(b.date));
    // The unit most purchases use is the one prices are compared in.
    const units = {};
    for (const p of it.points) units[p.unit] = (units[p.unit] || 0) + 1;
    it.unit = Object.entries(units).sort((a, b) => b[1] - a[1])[0][0];
    const same = it.points.filter((p) => p.unit === it.unit);
    for (const p of same) {
      const s = (it.stores[p.storeId] ||= { storeId: p.storeId, last: 0, lastDate: "", min: Infinity, count: 0 });
      s.count++;
      s.min = Math.min(s.min, p.price);
      if (p.date >= s.lastDate) { s.last = p.price; s.lastDate = p.date; }
    }
    const last = same[same.length - 1];
    it.last = last.price;
    it.lastDate = last.date;
    it.lastStore = last.storeId;
    it.min = Math.min(...same.map((p) => p.price));
    it.max = Math.max(...same.map((p) => p.price));
    it.spent = round(it.spent);
    const ranked = Object.values(it.stores).sort((a, b) => a.last - b.last);
    it.cheapest = ranked[0];
  }
  return items;
}

// storeSummary: what was spent at each store.
export function storeSummary(receipts, stores) {
  const byId = new Map(stores.map((s) => [s.id, s]));
  const out = new Map();
  for (const r of receipts) {
    const s = out.get(r.storeId) || { store: byId.get(r.storeId) || { id: r.storeId, name: r.storeName || "Unknown store" }, total: 0, visits: 0, first: r.date, last: r.date, items: {}, categories: {} };
    s.total += Number(r.total) || 0;
    s.visits++;
    if (r.date < s.first) s.first = r.date;
    if (r.date > s.last) s.last = r.date;
    for (const line of r.items || []) {
      const name = line.item || line.name;
      s.items[name] = (s.items[name] || 0) + (Number(line.total) || 0);
      const c = line.category || "Other";
      s.categories[c] = (s.categories[c] || 0) + (Number(line.total) || 0);
    }
    out.set(r.storeId, s);
  }
  for (const s of out.values()) {
    s.total = round(s.total);
    s.avg = round(s.total / s.visits);
    s.topItems = Object.entries(s.items).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n]) => n);
    s.topCategory = Object.entries(s.categories).sort((a, b) => b[1] - a[1])[0]?.[0] || "Other";
  }
  return [...out.values()].sort((a, b) => b.total - a.total);
}

// months: spending in each of the last n months, oldest first.
export function months(receipts, now = new Date(), n = 12) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push({ month: d.toISOString().slice(0, 7), total: 0, count: 0 });
  }
  const at = new Map(out.map((m) => [m.month, m]));
  for (const r of receipts) {
    const m = at.get(String(r.date).slice(0, 7));
    if (m) { m.total += Number(r.total) || 0; m.count++; }
  }
  for (const m of out) m.total = round(m.total);
  return out;
}

// byCategory: spending per category for receipts dated from `from` on.
// Tax, and the difference between a receipt's total and its lines, are
// spread across its lines so categories add up to what was paid.
export function byCategory(receipts, from = "") {
  const totals = {};
  for (const r of receipts) {
    if (r.date < from) continue;
    const lines = (r.items || []).filter((l) => Number(l.total));
    const sum = lines.reduce((a, l) => a + Number(l.total), 0);
    const scale = sum > 0 && Number(r.total) > 0 ? Number(r.total) / sum : 1;
    if (!lines.length && Number(r.total) > 0) totals[r.category || "Other"] = (totals[r.category || "Other"] || 0) + Number(r.total);
    for (const l of lines) {
      const c = l.category || r.category || "Other";
      totals[c] = (totals[c] || 0) + Number(l.total) * scale;
    }
  }
  return Object.entries(totals).map(([category, total]) => ({ category, total: round(total) })).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
}

// insights: price moves worth a card. Rises at the store you use, and
// items you buy that another store sells clearly cheaper.
export function insights(items, storeName = (id) => id, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const out = [];
  for (const it of items.values()) {
    const same = it.points.filter((p) => p.unit === it.unit);
    const last = same[same.length - 1];
    if (!last || daysBetween(last.date, today) > 120) continue;
    const before = same.filter((p) => p.storeId === last.storeId && p.date < last.date && daysBetween(p.date, last.date) <= 365);
    if (before.length) {
      const was = before[0].price;
      const change = (last.price - was) / was;
      if (Math.abs(change) >= 0.1 && Math.abs(last.price - was) >= 0.25) {
        out.push({ kind: change > 0 ? "up" : "down", item: it.name, store: storeName(last.storeId), from: was, to: last.price, unit: it.unit, since: before[0].date, change, weight: Math.abs(change) * Math.log2(2 + it.count) });
      }
    }
    const cheaper = Object.values(it.stores).filter((s) => s.storeId !== last.storeId && daysBetween(s.lastDate, today) <= 180).sort((a, b) => a.last - b.last)[0];
    if (cheaper && cheaper.last <= last.price * 0.85 && last.price - cheaper.last >= 0.3) {
      out.push({ kind: "cheaper", item: it.name, store: storeName(cheaper.storeId), usual: storeName(last.storeId), from: last.price, to: cheaper.last, unit: it.unit, change: (cheaper.last - last.price) / last.price, weight: (1 - cheaper.last / last.price) * Math.log2(2 + it.count) * 1.2 });
    }
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, 8);
}

// search: items whose name has every word of the query.
export function search(items, query) {
  const words = itemKey(query).split(" ").filter(Boolean);
  const list = [...items.values()];
  if (!words.length) return list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return list.filter((it) => words.every((w) => it.key.includes(w))).sort((a, b) => b.count - a.count);
}

// distanceKm between two {lat, lng} points.
export function distanceKm(a, b) {
  if (!a || !b || a.lat == null || b.lat == null) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
