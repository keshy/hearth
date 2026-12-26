// Receipts, prices, storage and the assistant's context. Run: node --test apps/selavu/test/selavu.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

import { byCategory, catalog, insights, months, search, storeSummary, unitPrice } from "../site/js/stats.js";
import { clean, mismatch, readerSystem } from "../site/js/receipts.js";
import { cutoff, parts, storeId } from "../site/js/store.js";
import { addReceipt } from "../site/js/api.js";
import { context, prompt, render, system } from "../site/js/assistant.js";
import { jsonIn } from "../site/js/llm.js";

const line = (item, total, qty = 1, unit = "each", category = "Dairy & eggs") => ({ name: item.toUpperCase(), item, category, qty, unit, unitPrice: Math.round((total / qty) * 100) / 100, total });
const receipts = [
  { id: "a", date: "2026-09-02", storeId: "safeway", category: "Dairy & eggs", total: 11.5, items: [line("Large Eggs, 12 ct", 4.0), line("Whole Milk, 1 gal", 5.5), line("Bananas", 1.5, 3, "lb", "Produce")] },
  { id: "b", date: "2026-12-01", storeId: "safeway", category: "Dairy & eggs", total: 12.6, items: [line("Large Eggs, 12 ct", 5.2), line("Whole Milk, 1 gal", 5.9), line("Bananas", 1.5, 2.5, "lb", "Produce")] },
  { id: "c", date: "2026-11-20", storeId: "costco", category: "Dairy & eggs", total: 30, items: [line("Large Eggs, 12 ct", 3.6), line("Basmati Rice, 10 lb", 26.4, 1, "each", "Pantry")] },
];
const stores = [{ id: "safeway", name: "Safeway", address: "1 Main St", city: "San Jose", lat: 37.33, lng: -121.88 }, { id: "costco", name: "Costco", address: "2 Big Rd", city: "Sunnyvale", lat: 37.37, lng: -122.0 }];

test("receipts from the model are checked and filled in", () => {
  const r = clean({
    store: { name: " Trader Joe's ", address: "123 El Camino", city: "Mountain View", lat: "37.4", lng: 999 },
    date: "2099-01-01", currency: "usd", category: "Nope",
    items: [
      { name: "ORG BANANA", item: "Organic Bananas", category: "Produce", qty: "2.5", unit: "lb", total: "$1.73" },
      { name: "EGGS", item: "Large Eggs, 12 ct", category: "Dairy & eggs", qty: 0, unit_price: 3.99, total: 3.99 },
      { name: "BAG FEE", item: "", total: 0 },
    ],
    tax: 0.2,
  }, { today: "2026-12-20" });
  assert.equal(r.store.name, "Trader Joe's");
  assert.equal(r.store.lat, 37.4);
  assert.equal(r.store.lng, null);
  assert.equal(r.date, "2026-12-20", "future dates become today");
  assert.equal(r.currency, "USD");
  assert.equal(r.items.length, 2);
  assert.equal(r.items[0].unitPrice, 0.69);
  assert.equal(r.items[1].qty, 1);
  assert.equal(r.category, "Produce");
  assert.equal(r.total, 5.92, "a missing total is lines plus tax");
  assert.equal(mismatch(r), 0);
  assert.equal(mismatch({ ...r, total: 9 }), 3.08);
  assert.throws(() => clean({ error: "blurry" }), /blurry/);
});

test("the reader is told the known items and stores", () => {
  const s = readerSystem({ knownItems: ["Whole Milk, 1 gal"], knownStores: ["Costco | 2 Big Rd"], today: "2026-12-20" });
  assert.match(s, /Whole Milk, 1 gal/);
  assert.match(s, /Costco \| 2 Big Rd/);
  assert.match(s, /Today is 2026-12-20/);
  assert.ok(s.length < 24000);
});

test("prices are tracked per item and store", () => {
  const items = catalog(receipts);
  const eggs = items.get("large eggs 12 ct");
  assert.equal(eggs.count, 3);
  assert.equal(eggs.last, 5.2);
  assert.equal(eggs.lastStore, "safeway");
  assert.equal(eggs.cheapest.storeId, "costco");
  assert.equal(eggs.stores.safeway.min, 4);
  assert.equal(items.get("bananas").unit, "lb");
  assert.equal(items.get("bananas").last, 0.6);
  assert.equal(unitPrice({ total: 6, qty: 4 }), 1.5);
  assert.deepEqual(search(items, "egg").map((i) => i.name), ["Large Eggs, 12 ct"]);
});

test("insights find rises and cheaper stores", () => {
  const tips = insights(catalog(receipts), (id) => id, new Date("2026-12-20T12:00:00Z"));
  const up = tips.find((t) => t.kind === "up" && t.item === "Large Eggs, 12 ct");
  assert.ok(up && up.from === 4 && up.to === 5.2, JSON.stringify(tips));
  const cheaper = tips.find((t) => t.kind === "cheaper");
  assert.equal(cheaper.store, "costco");
  assert.ok(!tips.some((t) => t.item === "Whole Milk, 1 gal" && t.kind === "up"), "a 7% rise isn't news");
});

test("spending adds up by store, month and category", () => {
  const sums = storeSummary(receipts, stores);
  assert.equal(sums[0].store.name, "Costco");
  const sw = sums.find((s) => s.store.id === "safeway");
  assert.equal(sw.visits, 2);
  assert.equal(sw.avg, 12.05);
  const ms = months(receipts, new Date("2026-12-20T12:00:00Z"), 12);
  assert.equal(ms.length, 12);
  assert.equal(ms.at(-1).total, 12.6);
  assert.equal(ms.at(-2).total, 30);
  const cats = byCategory(receipts, "2026-11-01");
  assert.equal(Math.round(cats.reduce((a, c) => a + c.total, 0) * 100) / 100, 42.6, "categories add up to what was paid");
});

test("months are split to fit, old receipts are cut, stores keep one id", () => {
  const big = Array.from({ length: 300 }, (_, i) => ({ id: String(i), note: "x".repeat(1000) }));
  const chunks = parts(big, 100000);
  assert.ok(chunks.length >= 3);
  assert.equal(chunks.flat().length, 300);
  assert.ok(chunks.every((c) => JSON.stringify(c).length < 100000));
  assert.equal(cutoff(new Date("2026-12-20T12:00:00Z")), "2025-12-19");
  assert.equal(storeId("Trader Joe's", "123 El Camino Real"), storeId("trader joes", "123 El Camino Real!"));
  assert.notEqual(storeId("Safeway", "1 Main St"), storeId("Safeway", "9 Other Ave"));
});

test("the assistant sees prices, stores and distances", () => {
  const items = catalog(receipts);
  const data = { items, stores, summaries: storeSummary(receipts, stores), receipts, settings: { home: { address: "Home", lat: 37.35, lng: -121.95 }, currency: "USD" } };
  const c = context(data, "where is rice cheapest", new Date("2026-12-20T12:00:00Z"));
  assert.match(c, /Basmati Rice, 10 lb \[per each, bought 1x\]: Costco \$26\.40/);
  assert.match(c, /Large Eggs, 12 ct.*Costco \$3\.60.*Safeway \$5\.20/);
  assert.match(c, /Safeway \| 1 Main St, San Jose \| \d+\.\d mi/);
  assert.ok(c.indexOf("Basmati") < c.indexOf("Large Eggs"), "items the question names come first");
  assert.ok(system(data, "x").length < 26000);
  assert.match(prompt([{ role: "me", text: "hi" }, { role: "selavu", text: "hello" }], "eggs?"), /Me: hi\nSelavu: hello\n\nMe: eggs\?$/);
});

test("answers render as safe, light markdown", () => {
  const html = render("Go to **Costco** first:\n- eggs <b>\n- rice\n\n1. milk\nDone *soon*");
  assert.equal(html, "<p>Go to <b>Costco</b> first:</p><ul><li>eggs &lt;b&gt;</li><li>rice</li></ul><ol><li>milk</li></ol><p>Done <i>soon</i></p>");
  assert.deepEqual(jsonIn('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(jsonIn("no json"), null);
});

test("the assistant always knows where home is, or that it isn't set", () => {
  const items = catalog(receipts);
  const base = { items, stores, summaries: storeSummary(receipts, stores), receipts };
  assert.match(context({ ...base, settings: {} }, ""), /Home address: not set\. If a question needs it, ask them to add it/);
  assert.match(context({ ...base, settings: { home: { address: "42 Home Lane, Mountain View", lat: null, lng: null } } }, ""), /Home: 42 Home Lane, Mountain View \(not found on the map/);
  const s = system({ ...base, settings: { home: { address: "42 Home Lane", lat: 37.38, lng: -122.08 } } }, "plan a trip");
  assert.match(s, /Home: 42 Home Lane \(37\.3800, -122\.0800\)/);
  assert.match(s, /every trip starts and ends at home/);
});

// ---------- the API's addReceipt ----------

const NOW = new Date(2026, 11, 25, 9, 30);
const milk = { store: { name: "SAFEWAY", address: "1 Main St" }, date: "2026-12-24", items: [{ item: "Whole Milk, 1 gal", category: "Dairy & eggs", unit_price: 5.5, qty: 2 }], tax: 0.5 };
const refused = (body, data = {}) => { try { addReceipt(body, data, {}, NOW); } catch (e) { return e.status; } return 0; };

test("an API key can add a receipt to a store in the books", () => {
  const before = { receipts: [{ id: "old", date: "2026-12-01", storeId: "costco", total: 3, items: [] }] };
  const { save, answer } = addReceipt(milk, { stores, settings: { currency: "USD" }, "r-2026-12": before }, { key: "muse" }, NOW);
  assert.deepEqual(Object.keys(save), ["r-2026-12"]);
  assert.equal(save["r-2026-12"].receipts.length, 2);
  assert.equal(save["r-2026-12"].receipts[0].id, "old");
  const r = answer.receipt;
  assert.equal(answer.already, false);
  assert.equal(r.storeId, "safeway");
  assert.equal(r.items[0].total, 11);
  assert.equal(r.total, 11.5);
  assert.equal(r.addedBy, "muse");
  assert.match(r.id, /^[a-z0-9]{14,}$/);
});

test("the same receipt isn't added twice unless asked", () => {
  const first = addReceipt(milk, { stores }, {}, NOW);
  const data = { stores, ...first.save };
  const second = addReceipt(milk, data, {}, NOW);
  assert.deepEqual(second.save, {});
  assert.equal(second.answer.already, true);
  assert.equal(second.answer.receipt.id, first.answer.receipt.id);
  assert.equal(addReceipt({ ...milk, again: true }, data, {}, NOW).save["r-2026-12"].receipts.length, 2);
});

test("a new store joins the others, in the first books too", () => {
  const { save, answer } = addReceipt({ store: { name: "Trader Joe's", city: "San Jose" }, date: "2026-12-25", total: 20 }, { stores }, {}, NOW);
  assert.equal(save.stores.length, 3);
  assert.equal(save.stores[2].id, answer.receipt.storeId);
  assert.equal(addReceipt({ store: { name: "X" }, date: "2026-12-25", total: 1 }, {}, {}, NOW).save.stores.length, 1);
});

test("a full month continues in the next part", () => {
  const big = { receipts: [{ id: "big", date: "2026-12-02", storeId: "costco", total: 1, items: [], note: "x".repeat(210000) }] };
  assert.deepEqual(Object.keys(addReceipt(milk, { stores, "r-2026-12": big }, {}, NOW).save), ["r-2026-12-2"]);
  assert.deepEqual(Object.keys(addReceipt(milk, { stores, "r-2026-12": big, "r-2026-12-2": big }, {}, NOW).save), ["r-2026-12-3"]);
});

test("bad receipts are refused, not guessed at", () => {
  for (const bad of [
    {}, { ...milk, store: { name: " " } }, { ...milk, date: "yesterday" }, { ...milk, date: "2026-02-31" }, { ...milk, date: "2026-12-26" },
    { ...milk, date: "2025-01-01" }, { ...milk, items: [], tax: 0 }, { ...milk, total: "12" }, { ...milk, total: -4 },
    { ...milk, items: [{ item: "Milk" }] }, { ...milk, items: "milk" },
  ]) assert.equal(refused(bad, { stores }), 400, JSON.stringify(bad));
});
