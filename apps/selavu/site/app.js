import { books, forgetPhoto, matchStore as storeIn, monthOf, newId, photoURL, sameReceipt, shrink, storeId, uploadPhoto } from "./js/store.js";
import { CATEGORY_NAMES, byCategory, catalog, categoryEmoji, distanceKm, insights, itemKey, money, months, search, storeSummary } from "./js/stats.js";
import { clean, geocode, mismatch, placeName, readerSystem } from "./js/receipts.js";
import { callLLM, jsonIn } from "./js/llm.js";
import * as assistant from "./js/assistant.js";
import { PALETTE, bars, donut, lines, sparkline } from "./js/charts.js";

const $ = (id) => document.getElementById(id);
const fill = (n, ...kids) => { for (const k of kids.flat(Infinity)) if (k != null && k !== false) n.append(k); return n; };

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : String(kid));
  return n;
}

const state = {
  data: { stores: [], settings: {}, receipts: [], monthKeys: [] },
  items: new Map(),
  summaries: [],
  loading: true,
  error: "",
  queue: [],
  busy: false,
  chat: JSON.parse(sessionStorage.getItem("selavu.chat") || "[]"),
  asking: false,
  catRange: "month",
  mapRange: 365,
  map: null,
};

const cur = () => state.data.settings.currency || "USD";
const fmt = (n) => money(n, cur());
const today = () => new Date().toISOString().slice(0, 10);
const storeById = (id) => state.data.stores.find((s) => s.id === id);
const storeName = (id) => storeById(id)?.name || "Unknown store";
const niceDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.slice(0, 4) === today().slice(0, 4) ? undefined : "numeric" });
const monthName = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString(undefined, { month: "long", year: "numeric" });
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

function derive() {
  state.items = catalog(state.data.receipts);
  state.summaries = storeSummary(state.data.receipts, state.data.stores);
}

let toastTimer;
function toast(msg, ms = 3500) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

// ---------- routing ----------

function route() {
  const [, view = "", arg = ""] = location.hash.match(/^#\/?([^/]*)\/?(.*)$/) || [];
  const tab = { "": "overview", receipt: "receipts", receipts: "receipts", items: "items", item: "items", map: "map", store: "map", ask: "ask", add: "receipts" }[view] || "overview";
  for (const a of document.querySelectorAll("#tabs a")) a.classList.toggle("on", a.dataset.tab === tab);
  if (state.map && view !== "map") { state.map.remove(); state.map = null; }
  const v = $("view");
  v.className = `view v-${view || "overview"}`;
  v.replaceChildren();
  if (state.loading) { v.append(el("p", { class: "empty", text: "Opening the books…" })); return; }
  if (state.error) { v.append(el("div", { class: "page" }, el("p", { class: "notice error", text: state.error }))); return; }
  const arg0 = decodeURIComponent(arg);
  const views = { "": overview, receipts: receiptsView, receipt: () => receiptView(arg0), items: itemsView, item: () => itemView(arg0), map: mapView, store: () => storeView(arg0), ask: askView, add: addView };
  (views[view] || overview)(v);
  if (view !== "ask") window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

// ---------- overview ----------

function addLabel(text = "＋ Add a receipt", cls = "btn") {
  return el("label", { class: `${cls} file-btn`, for: "add-input" }, text);
}

// On phones and tablets the camera opens straight away; elsewhere it's hidden.
function cameraLabel(text = "📷 Take a photo", cls = "btn") {
  return el("label", { class: `${cls} file-btn only-touch`, for: "camera-input" }, text);
}

function overview(v) {
  const rs = state.data.receipts;
  const page = el("div", { class: "page wide" });
  v.append(page);
  if (!rs.length) {
    page.append(el("section", { class: "card hero" },
      el("img", { src: "icon.svg", alt: "", width: 72, height: 72 }),
      el("h1", { text: "Snap a receipt to start" }),
      el("p", { class: "muted", text: "Selavu reads each receipt: the store, the date and every item with its price. Over time it shows where the money goes, how prices move at each store, and where things are cheapest. Groceries, gas, restaurants, the pharmacy: any bill works." }),
      el("div", { class: "row wrap center" }, cameraLabel(), addLabel("🖼️ Upload receipts", "btn ghost"), el("a", { class: "btn ghost", href: "#/add", onclick: () => manual() }, "✍️ Type one in"))));
    return;
  }
  const now = new Date();
  const month = today().slice(0, 7);
  const ms = months(rs, now, 12);
  const thisM = ms[ms.length - 1], lastM = ms[ms.length - 2];
  const day = now.getDate();
  const lastSoFar = rs.filter((r) => monthOf(r.date) === lastM.month && Number(r.date.slice(8)) <= day).reduce((a, r) => a + (Number(r.total) || 0), 0);
  const pace = lastSoFar ? (thisM.total - lastSoFar) / lastSoFar : 0;
  const last90 = rs.filter((r) => r.date >= daysAgo(90));
  const avg = last90.length ? last90.reduce((a, r) => a + (Number(r.total) || 0), 0) / last90.length : 0;
  const topStore = storeSummary(rs.filter((r) => monthOf(r.date) === month), state.data.stores)[0];
  const yearTotal = ms.reduce((a, m) => a + m.total, 0);

  const nudge = homeNudge();
  if (nudge) page.append(nudge);
  page.append(el("section", { class: "kpis" },
    kpi("This month", fmt(thisM.total), lastSoFar ? `${pace >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(pace * 100))}% vs last month so far` : `${thisM.count} receipt${thisM.count === 1 ? "" : "s"}`, pace > 0.1 ? "up" : pace < -0.1 ? "down" : ""),
    kpi("Last month", fmt(lastM.total), `${lastM.count} receipt${lastM.count === 1 ? "" : "s"}`),
    kpi("Average receipt", fmt(avg), "last 90 days"),
    kpi("Top store this month", topStore ? topStore.store.name : "—", topStore ? `${fmt(topStore.total)} over ${topStore.visits} visit${topStore.visits > 1 ? "s" : ""}` : "nothing yet"),
    kpi("Past 12 months", fmt(yearTotal), `${rs.length} receipts · ${state.data.stores.length} stores`)));

  const grid = el("div", { class: "grid2" });
  page.append(grid);
  grid.append(el("section", { class: "card" }, el("h2", { text: "Spending by month" }), bars(ms, (n) => money(n, cur()).replace(/\.\d+$/, ""))));

  const from = { month: `${month}-01`, quarter: daysAgo(91), year: daysAgo(366) }[state.catRange];
  const cats = byCategory(rs, from);
  const top = cats.slice(0, 7);
  const rest = cats.slice(7).reduce((a, c) => a + c.total, 0);
  if (rest) top.push({ category: "Everything else", total: rest });
  const total = cats.reduce((a, c) => a + c.total, 0);
  const chips = el("div", { class: "seg" }, [["month", "Month"], ["quarter", "3 months"], ["year", "Year"]].map(([k, t]) =>
    el("button", { type: "button", class: state.catRange === k ? "on" : "", onclick: () => { state.catRange = k; route(); } }, t)));
  grid.append(el("section", { class: "card" }, el("div", { class: "card-head" }, el("h2", { text: "Where it went" }), chips),
    top.length ? el("div", { class: "donut-wrap" }, donut(top.map((c) => ({ label: c.category, value: c.total })), [fmt(total).replace(/\.\d+$/, ""), "spent"]),
      el("ul", { class: "legend" }, top.map((c, i) => el("li", {}, el("i", { style: `background:${PALETTE[i % PALETTE.length]}` }), el("span", { text: `${categoryEmoji(c.category)} ${c.category}` }), el("b", { text: fmt(c.total) })))))
      : el("p", { class: "empty", text: "Nothing in this period." })));

  const tips = insights(state.items, storeName, now);
  if (tips.length) {
    page.append(el("section", { class: "card" }, el("h2", { text: "Price watch" }), el("div", { class: "tips" }, tips.map((t) => {
      const href = `#/item/${encodeURIComponent(itemKey(t.item))}`;
      if (t.kind === "cheaper") return el("a", { class: "tip cheaper", href }, el("span", { class: "tip-icon", text: "💡" }), el("div", {}, el("b", { text: t.item }), el("p", { text: `${fmt(t.to)} at ${t.store}, vs ${fmt(t.from)} at ${t.usual} (per ${t.unit}). That's ${Math.round(-t.change * 100)}% less.` })));
      return el("a", { class: `tip ${t.kind}`, href }, el("span", { class: "tip-icon", text: t.kind === "up" ? "📈" : "📉" }),
        el("div", {}, el("b", { text: t.item }), el("p", { text: `${t.kind === "up" ? "Up" : "Down"} ${Math.round(Math.abs(t.change) * 100)}% at ${t.store}: ${fmt(t.from)} → ${fmt(t.to)} per ${t.unit} since ${niceDate(t.since)}.` })));
    }))));
  }

  const g2 = el("div", { class: "grid2" });
  page.append(g2);
  g2.append(el("section", { class: "card" }, el("div", { class: "card-head" }, el("h2", { text: "Latest receipts" }), el("a", { href: "#/receipts", text: "All receipts →" })),
    el("ul", { class: "list rows" }, rs.slice(0, 6).map(receiptRow))));
  g2.append(el("section", { class: "card" }, el("div", { class: "card-head" }, el("h2", { text: "Stores" }), el("a", { href: "#/map", text: "On the map →" })),
    el("ul", { class: "list rows" }, state.summaries.slice(0, 6).map((s) => el("li", {}, el("a", { href: `#/store/${encodeURIComponent(s.store.id)}` },
      el("span", { class: "r-main" }, el("b", { text: s.store.name }), el("small", { text: `${s.visits} visit${s.visits > 1 ? "s" : ""} · avg ${fmt(s.avg)} · last ${niceDate(s.last)}` })),
      el("span", { class: "r-amt", text: fmt(s.total) })))))));
}

// homeNudge asks for the home address until it's set; trips and distances need it.
function homeNudge() {
  if (state.data.settings.home?.address) return null;
  return el("div", { class: "notice nudge" }, el("span", { text: "🏠 Add your home address so Selavu can tell how far each store is and plan trips from home." }),
    el("button", { type: "button", class: "small", onclick: openSettings }, "Set home"));
}

function kpi(label, value, sub, tone = "") {
  return el("div", { class: `kpi card ${tone}` }, el("small", { text: label }), el("b", { text: value }), el("span", { text: sub }));
}

function receiptRow(r) {
  return el("li", {}, el("a", { href: `#/receipt/${r.id}` },
    el("span", { class: "r-emoji", text: categoryEmoji(r.category) }),
    el("span", { class: "r-main" }, el("b", { text: storeName(r.storeId) }), el("small", { text: `${niceDate(r.date)} · ${r.items.length} item${r.items.length === 1 ? "" : "s"}` })),
    el("span", { class: "r-amt", text: fmt(r.total) })));
}

// ---------- receipts ----------

function receiptsView(v) {
  const page = el("div", { class: "page" });
  v.append(page);
  const q = el("input", { type: "search", placeholder: "Search stores and items", "aria-label": "Search receipts", value: sessionStorage.getItem("selavu.rq") || "" });
  const list = el("div", { class: "months" });
  page.append(el("div", { class: "row head-row" }, el("h1", { class: "grow", text: "Receipts" }), el("a", { class: "btn ghost small", href: "#/add", onclick: () => manual() }, "✍️ Type one in"), cameraLabel("📷 Snap", "btn small"), addLabel("⬆️ Upload", "btn ghost small")), q, list);
  const draw = () => {
    sessionStorage.setItem("selavu.rq", q.value);
    const words = itemKey(q.value).split(" ").filter(Boolean);
    const rs = state.data.receipts.filter((r) => !words.length || words.every((w) => itemKey(`${storeName(r.storeId)} ${r.items.map((l) => `${l.item} ${l.name}`).join(" ")} ${r.category}`).includes(w)));
    list.replaceChildren();
    if (!rs.length) { list.append(el("p", { class: "empty", text: state.data.receipts.length ? "No receipts match." : "No receipts yet." })); return; }
    const byMonth = new Map();
    for (const r of rs) { const m = monthOf(r.date); if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(r); }
    for (const [m, group] of byMonth) {
      list.append(el("section", { class: "card month" }, el("div", { class: "card-head" }, el("h2", { text: monthName(m) }), el("b", { text: fmt(group.reduce((a, r) => a + (Number(r.total) || 0), 0)) })),
        el("ul", { class: "list rows" }, group.map(receiptRow))));
    }
  };
  q.addEventListener("input", draw);
  draw();
}

function receiptView(id) {
  const v = $("view");
  const r = state.data.receipts.find((x) => x.id === id);
  const page = el("div", { class: "page" });
  v.append(page);
  if (!r) { page.append(el("p", { class: "empty", text: "That receipt isn't here (it may be over a year old)." })); return; }
  const s = storeById(r.storeId);
  const gap = mismatch(r);
  page.append(el("a", { class: "crumb", href: "#/receipts", text: "← Receipts" }),
    el("section", { class: "card receipt" },
      el("div", { class: "rc-head" },
        r.image ? el("button", { type: "button", class: "thumb", title: "See the photo", onclick: () => view(photoURL(r.image)) }, el("img", { src: photoURL(r.image), alt: "Receipt photo" })) : null,
        el("div", { class: "grow" },
          el("h1", {}, el("a", { href: `#/store/${encodeURIComponent(r.storeId)}`, text: storeName(r.storeId) })),
          el("p", { class: "muted", text: [s?.address, s?.city].filter(Boolean).join(", ") }),
          el("p", { class: "muted", text: `${niceDate(r.date)}${r.time ? ` at ${r.time}` : ""}${r.payment ? ` · ${r.payment}` : ""}` })),
        el("div", { class: "rc-total" }, el("b", { text: fmt(r.total) }), el("small", { text: `${categoryEmoji(r.category)} ${r.category}` }))),
      el("table", { class: "lines" },
        el("thead", {}, el("tr", {}, el("th", { text: "Item" }), el("th", { class: "num", text: "Qty" }), el("th", { class: "num", text: "Each" }), el("th", { class: "num", text: "Paid" }))),
        el("tbody", {}, r.items.map((l) => el("tr", {},
          el("td", {}, el("a", { href: `#/item/${encodeURIComponent(itemKey(l.item))}`, text: l.item }), el("small", { text: `${categoryEmoji(l.category)} ${l.name !== l.item ? l.name : l.category}` })),
          el("td", { class: "num", text: `${+Number(l.qty).toFixed(3)}${l.unit !== "each" ? ` ${l.unit}` : ""}` }),
          el("td", { class: "num", text: fmt(l.unitPrice) }),
          el("td", { class: "num", text: fmt(l.total) })))),
        el("tfoot", {},
          r.tax ? el("tr", {}, el("td", { colspan: 3, text: "Tax" }), el("td", { class: "num", text: fmt(r.tax) })) : null,
          el("tr", { class: "sum" }, el("td", { colspan: 3, text: "Total" }), el("td", { class: "num", text: fmt(r.total) })))),
      gap ? el("p", { class: "notice warn", text: `The lines and tax come to ${fmt(r.total - gap)}, ${fmt(Math.abs(gap))} ${gap > 0 ? "less" : "more"} than the total. Edit the receipt if a line was missed.` }) : null,
      r.note ? el("p", { class: "muted", text: `📝 ${r.note}` }) : null,
      r.addedBy ? el("p", { class: "muted", text: `Added by ${r.addedBy}, through the API.` }) : null,
      el("div", { class: "row-end" },
        el("button", { type: "button", class: "danger", onclick: () => removeReceipt(r) }, "Delete"),
        el("button", { type: "button", class: "ghost", onclick: () => editReceipt(r) }, "Edit"))));
}

function view(src) {
  $("viewer-img").src = src;
  $("viewer").showModal();
}
$("viewer").addEventListener("click", () => $("viewer").close());

// reload picks up what other devices and API keys have saved. Months and the
// store list are saved whole, so this runs right before every save.
async function reload() {
  state.data = await books.load();
}

async function removeReceipt(r) {
  if (!confirm(`Delete this receipt from ${storeName(r.storeId)} (${fmt(r.total)})?`)) return;
  try {
    await reload();
    state.data.receipts = state.data.receipts.filter((x) => x.id !== r.id);
    state.data.monthKeys = await books.saveMonth(monthOf(r.date), state.data.receipts, state.data.monthKeys);
    if (r.image) forgetPhoto(r.image);
    derive();
    toast("Receipt deleted.");
    location.hash = "#/receipts";
  } catch (e) {
    toast(`Couldn't delete: ${e.message}`);
  }
}

// ---------- adding and reviewing receipts ----------

function picked(input) {
  const files = [...(input.files || [])];
  input.value = "";
  if (!files.length) return;
  for (const file of files) state.queue.push({ id: newId(), file, state: "waiting", found: 0 });
  location.hash === "#/add" ? route() : (location.hash = "#/add");
  work();
}
$("add-input").addEventListener("change", () => picked($("add-input")));
$("camera-input").addEventListener("change", () => picked($("camera-input")));

function manual() {
  state.queue.push({ id: newId(), state: "review", manual: true, receipt: { store: { name: "", chain: "", address: "", city: "", lat: null, lng: null }, date: today(), time: "", currency: cur(), category: "Other", items: [blankLine()], subtotal: 0, tax: 0, total: 0, payment: "", note: "" } });
}
const blankLine = () => ({ name: "", item: "", category: "Other", qty: 1, unit: "each", unitPrice: 0, total: 0 });

function editReceipt(r) {
  const s = storeById(r.storeId) || {};
  state.queue.push({ id: newId(), state: "review", edit: r.id, photoKey: r.image, thumb: r.image ? photoURL(r.image) : null,
    receipt: { store: { name: s.name || "", chain: s.chain || "", address: s.address || "", city: s.city || "", lat: s.lat ?? null, lng: s.lng ?? null }, date: r.date, time: r.time || "", currency: r.currency || cur(), category: r.category, items: r.items.map((l) => ({ ...l })), subtotal: r.subtotal || 0, tax: r.tax || 0, total: r.total, payment: r.payment || "", note: r.note || "" } });
  location.hash = "#/add";
}

async function work() {
  if (state.busy) return;
  state.busy = true;
  try {
    for (let job; (job = state.queue.find((j) => j.state === "waiting"));) await read(job);
  } finally {
    state.busy = false;
  }
}

async function read(job) {
  job.state = "reading";
  redrawAdd();
  try {
    const shrunk = await shrink(job.file);
    job.thumb = URL.createObjectURL(shrunk.blob);
    job.photoKey = `rcpt-${newId()}`;
    job.upload = uploadPhoto(job.photoKey, shrunk.blob).then(() => true, (e) => { job.photoError = e.message; return false; });
    redrawAdd();
    const known = [...state.items.values()].sort((a, b) => b.count - a.count).slice(0, 250).map((it) => it.name);
    const stores = state.data.stores.slice(0, 60).map((s) => `${s.name} | ${[s.address, s.city].filter(Boolean).join(", ")}`);
    const { text } = await callLLM({
      system: readerSystem({ currency: cur(), knownItems: known, knownStores: stores, today: today() }),
      prompt: "Read this receipt.", media: [{ mime: shrunk.mime, data: shrunk.data }], search: true, maxTokens: 8192, temperature: 0.1,
      onText: (t) => { const n = (t.match(/"unit_price"/g) || []).length; if (n !== job.found) { job.found = n; redrawProgress(job); } },
    });
    job.receipt = clean(jsonIn(text), { today: today(), currency: cur() });
    const same = matchStore(job.receipt.store);
    if (same) Object.assign(job.receipt.store, { name: same.name, chain: same.chain, address: same.address, city: same.city, lat: same.lat, lng: same.lng });
    job.duplicate = findDuplicate(job.receipt, same?.id);
    job.state = "review";
  } catch (e) {
    job.state = "error";
    job.error = e.message;
  }
  redrawAdd();
}

function matchStore(s) {
  return storeIn(state.data.stores, s);
}

function findDuplicate(r, sid) {
  return sid && sameReceipt(state.data.receipts, r, sid);
}

function addView(v) {
  const page = el("div", { class: "page" });
  v.append(page);
  page.append(el("div", { class: "row head-row" }, el("h1", { class: "grow", text: "Add receipts" }), cameraLabel("📷 Another", "btn small"), addLabel("⬆️ Upload", "btn ghost small")));
  const list = el("div", { class: "stack", id: "queue" });
  page.append(list);
  if (!state.queue.length) {
    list.append(el("section", { class: "card hero" }, el("p", { class: "muted", text: "Take a photo of a receipt, or upload several photos or files. Each is read in turn and shown here to check before it's saved." }),
      el("div", { class: "row wrap center" }, cameraLabel(), addLabel("🖼️ Choose receipts", "btn ghost"), el("button", { type: "button", class: "ghost", onclick: () => { manual(); route(); } }, "✍️ Type one in"))));
    return;
  }
  for (const job of state.queue) list.append(jobCard(job));
}

function redrawAdd() {
  if (location.hash === "#/add") route();
}
function redrawProgress(job) {
  const p = document.querySelector(`[data-job="${job.id}"] .progress`);
  if (p) p.textContent = job.found ? `Reading… ${job.found} item${job.found > 1 ? "s" : ""} so far` : "Reading the receipt…";
}

function jobCard(job) {
  const card = el("section", { class: `card job ${job.state}`, "data-job": job.id });
  const thumb = job.thumb ? el("button", { type: "button", class: "thumb", onclick: () => view(job.thumb) }, el("img", { src: job.thumb, alt: "Receipt" })) : null;
  if (job.state === "waiting" || job.state === "reading") {
    fill(card, el("div", { class: "row" }, thumb || el("div", { class: "thumb ph", text: "🧾" }), el("div", { class: "grow" },
      el("b", { text: job.file?.name || "Receipt" }), el("p", { class: "progress muted", text: job.state === "waiting" ? "Waiting its turn…" : job.found ? `Reading… ${job.found} items so far` : "Reading the receipt…" }), el("div", { class: "bar-anim" }))));
    return card;
  }
  if (job.state === "error") {
    fill(card, el("div", { class: "row" }, thumb, el("div", { class: "grow" }, el("b", { text: "Couldn't read this one" }), el("p", { class: "muted", text: job.error })),
      el("button", { type: "button", class: "ghost small", onclick: () => { job.state = "waiting"; job.found = 0; redrawAdd(); work(); } }, "Try again"),
      el("button", { type: "button", class: "quiet small", onclick: () => discard(job) }, "Remove")));
    return card;
  }
  const r = job.receipt;
  const sumEl = el("p", { class: "sumline" });
  const updateSum = () => {
    const lines = r.items.reduce((a, l) => a + (Number(l.total) || 0), 0);
    const gap = mismatch(r);
    sumEl.className = `sumline${gap ? " warn" : ""}`;
    sumEl.textContent = `Lines ${fmt(lines)} + tax ${fmt(r.tax)} = ${fmt(lines + Number(r.tax || 0))}${gap ? ` · ${fmt(Math.abs(gap))} ${gap > 0 ? "short of" : "over"} the total` : " ✓ matches the total"}`;
  };
  const field = (label, obj, key, attrs = {}) => el("label", { class: attrs.wide ? "wide" : "" }, label,
    el("input", { ...attrs, wide: null, value: obj[key] ?? "", oninput: (e) => { obj[key] = attrs.type === "number" ? Number(e.target.value) : e.target.value; if (["total", "tax"].includes(key)) updateSum(); } }));
  const catSelect = (obj) => el("select", { "aria-label": "Category", onchange: (e) => { obj.category = e.target.value; } },
    CATEGORY_NAMES.map((c) => el("option", { value: c, selected: obj.category === c }, `${categoryEmoji(c)} ${c}`)));
  const tbody = el("tbody");
  const drawLines = () => {
    tbody.replaceChildren(...r.items.map((l, i) => el("tr", {},
      el("td", {}, el("input", { value: l.item, "aria-label": "Item", placeholder: "Item", oninput: (e) => { l.item = e.target.value; } }), l.name && l.name !== l.item ? el("small", { text: l.name }) : null),
      el("td", {}, catSelect(l)),
      el("td", { class: "num" }, el("input", { type: "number", step: "any", min: 0, value: l.qty, "aria-label": "Quantity", oninput: (e) => { l.qty = Number(e.target.value) || 1; } })),
      el("td", {}, el("select", { "aria-label": "Unit", onchange: (e) => { l.unit = e.target.value; } }, ["each", "lb", "kg", "oz", "g", "gal", "L", "ml", "dozen", "pack"].map((u) => el("option", { value: u, selected: l.unit === u }, u)))),
      el("td", { class: "num" }, el("input", { type: "number", step: "0.01", value: l.unitPrice, "aria-label": "Price each", oninput: (e) => { l.unitPrice = Number(e.target.value); } })),
      el("td", { class: "num" }, el("input", { type: "number", step: "0.01", value: l.total, "aria-label": "Paid", oninput: (e) => { l.total = Number(e.target.value); updateSum(); } })),
      el("td", {}, el("button", { type: "button", class: "quiet small", "aria-label": "Remove line", onclick: () => { r.items.splice(i, 1); drawLines(); updateSum(); } }, "✕")))));
  };
  drawLines();
  updateSum();
  fill(card,
    el("div", { class: "rc-head" }, thumb, el("div", { class: "grow" }, el("h2", { text: job.edit ? "Edit receipt" : job.manual ? "New receipt" : `${r.store.name} · ${fmt(r.total)}` }),
      el("p", { class: "muted", text: job.edit || job.manual ? "Change anything, then save." : `Found ${r.items.length} item${r.items.length === 1 ? "" : "s"}. Check them, fix anything that's off, then save.` }))),
    job.duplicate ? el("p", { class: "notice warn", text: `This looks like a receipt you already added (${storeName(job.duplicate.storeId)}, ${niceDate(job.duplicate.date)}, ${fmt(job.duplicate.total)}).` }) : null,
    job.photoError ? el("p", { class: "notice warn", text: `The photo wasn't kept: ${job.photoError} The receipt can still be saved.` }) : null,
    el("div", { class: "form-grid" },
      field("Store", r.store, "name", { required: true }),
      field("Address", r.store, "address", { wide: true, placeholder: "Street address" }),
      field("City", r.store, "city"),
      field("Date", r, "date", { type: "date", max: today() }),
      el("label", {}, "Category", catSelect(r)),
      field("Tax", r, "tax", { type: "number", step: "0.01" }),
      field("Total", r, "total", { type: "number", step: "0.01" })),
    el("div", { class: "table-scroll" }, el("table", { class: "edit-lines" },
      el("thead", {}, el("tr", {}, ["Item", "Category", "Qty", "Unit", "Each", "Paid", ""].map((h) => el("th", { text: h })))), tbody)),
    el("button", { type: "button", class: "quiet small", onclick: () => { r.items.push(blankLine()); drawLines(); } }, "＋ Add a line"),
    sumEl,
    r.note ? el("p", { class: "muted", text: `📝 ${r.note}` }) : null,
    el("div", { class: "row-end" },
      el("button", { type: "button", class: "quiet", onclick: () => discard(job) }, job.edit ? "Cancel" : "Discard"),
      el("button", { type: "button", class: "primary", onclick: (e) => save(job, e.target) }, job.edit ? "Save changes" : "Save receipt")));
  return card;
}

function discard(job) {
  state.queue = state.queue.filter((j) => j !== job);
  if (!job.edit && job.photoKey) job.upload?.then((ok) => ok && forgetPhoto(job.photoKey));
  if (!state.queue.length) history.back();
  else redrawAdd();
}

async function save(job, button) {
  const r = job.receipt;
  if (!String(r.store.name).trim()) { toast("Give the store a name."); return; }
  r.items = r.items.filter((l) => String(l.item).trim() && (Number(l.total) || Number(l.unitPrice)));
  for (const l of r.items) {
    l.item = l.item.trim();
    if (!l.name) l.name = l.item;
    if (!(l.unitPrice > 0) && l.total) l.unitPrice = Math.round((l.total / (l.qty || 1)) * 100) / 100;
    if (!l.total && l.unitPrice) l.total = Math.round(l.unitPrice * (l.qty || 1) * 100) / 100;
  }
  if (!(Number(r.total) > 0)) r.total = Math.round((r.items.reduce((a, l) => a + l.total, 0) + Number(r.tax || 0)) * 100) / 100;
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    const store = await resolveStore(r.store);
    await job.upload;
    await reload();
    const old = job.edit && state.data.receipts.find((x) => x.id === job.edit);
    const rec = {
      id: old?.id || newId(), date: r.date, time: r.time, storeId: store.id, storeName: store.name, category: r.category,
      items: r.items, subtotal: Math.round(r.items.reduce((a, l) => a + l.total, 0) * 100) / 100, tax: Number(r.tax) || 0, total: Number(r.total),
      currency: r.currency, payment: r.payment, note: r.note, image: job.photoKey && (old || (await job.upload)) ? job.photoKey : old?.image || "", added: old?.added || Date.now(),
      ...(old?.addedBy ? { addedBy: old.addedBy } : {}),
    };
    state.data.receipts = [rec, ...state.data.receipts.filter((x) => x.id !== rec.id)].sort((a, b) => b.date.localeCompare(a.date) || b.added - a.added);
    if (old && monthOf(old.date) !== monthOf(rec.date)) state.data.monthKeys = await books.saveMonth(monthOf(old.date), state.data.receipts, state.data.monthKeys);
    state.data.monthKeys = await books.saveMonth(monthOf(rec.date), state.data.receipts, state.data.monthKeys);
    derive();
    state.queue = state.queue.filter((j) => j !== job);
    toast(`Saved ${store.name}, ${fmt(rec.total)}.`);
    if (!state.queue.length) location.hash = `#/receipt/${rec.id}`;
    else redrawAdd();
  } catch (e) {
    button.disabled = false;
    button.textContent = "Save receipt";
    toast(`Couldn't save: ${e.message}`, 6000);
  }
}

// resolveStore finds the store in the books or adds it, placed on the map.
async function resolveStore(s) {
  const found = matchStore(s);
  const id = found?.id || storeId(s.name, s.address || s.city);
  const existing = found || storeById(id);
  const moved = existing && (itemKey(existing.address) !== itemKey(s.address) || existing.name !== s.name.trim());
  if (existing && !moved) return existing;
  let where = s.address ? await geocode([s.address, s.city].filter(Boolean).join(", ")) : null;
  if (!where && s.address) where = await geocode(`${s.name} ${s.city}`);
  if (!where && s.lat != null) where = { lat: s.lat, lng: s.lng };
  const store = { id, name: s.name.trim(), chain: s.chain || "", address: s.address.trim(), city: s.city.trim(), lat: where?.lat ?? existing?.lat ?? null, lng: where?.lng ?? existing?.lng ?? null };
  await reload();
  state.data.stores = [...state.data.stores.filter((x) => x.id !== id), store];
  await books.saveStores(state.data.stores);
  return store;
}

// ---------- items and prices ----------

function itemsView(v) {
  const page = el("div", { class: "page" });
  v.append(page);
  const q = el("input", { type: "search", placeholder: "Find an item: eggs, rice, milk…", "aria-label": "Find an item", value: sessionStorage.getItem("selavu.iq") || "" });
  const cat = el("select", { "aria-label": "Category" }, el("option", { value: "" }, "All categories"), CATEGORY_NAMES.map((c) => el("option", { value: c }, `${categoryEmoji(c)} ${c}`)));
  cat.value = sessionStorage.getItem("selavu.ic") || "";
  const list = el("ul", { class: "list rows items" });
  page.append(el("h1", { text: "Prices" }), el("p", { class: "muted", text: "Every item you've bought, its latest price, and the cheapest store for it." }), el("div", { class: "row filters" }, q, cat), el("section", { class: "card" }, list));
  const draw = () => {
    sessionStorage.setItem("selavu.iq", q.value);
    sessionStorage.setItem("selavu.ic", cat.value);
    const found = search(state.items, q.value).filter((it) => !cat.value || it.category === cat.value);
    list.replaceChildren();
    if (!found.length) { list.append(el("li", { class: "empty", text: state.items.size ? "Nothing matches." : "Prices show up here once receipts are added." })); return; }
    for (const it of found.slice(0, 300)) {
      const cheap = it.cheapest && it.cheapest.storeId !== it.lastStore && it.cheapest.last < it.last;
      const pts = it.points.filter((p) => p.unit === it.unit).map((p) => p.price);
      const trend = pts.length > 1 ? pts[pts.length - 1] - pts[0] : 0;
      list.append(el("li", {}, el("a", { href: `#/item/${encodeURIComponent(it.key)}` },
        el("span", { class: "r-emoji", text: categoryEmoji(it.category) }),
        el("span", { class: "r-main" }, el("b", { text: it.name }),
          el("small", { text: cheap ? `Cheapest at ${storeName(it.cheapest.storeId)}: ${fmt(it.cheapest.last)}` : `${storeName(it.lastStore)} · ${niceDate(it.lastDate)} · bought ${it.count}×` })),
        el("span", { class: `spark-wrap ${trend > 0.001 ? "up" : trend < -0.001 ? "down" : ""}` }, sparkline(pts)),
        el("span", { class: "r-amt" }, fmt(it.last), el("small", { text: `/${it.unit}` })))));
    }
  };
  q.addEventListener("input", draw);
  cat.addEventListener("change", draw);
  draw();
}

function itemView(key) {
  const v = $("view");
  const it = state.items.get(key);
  const page = el("div", { class: "page" });
  v.append(page);
  page.append(el("a", { class: "crumb", href: "#/items", text: "← Prices" }));
  if (!it) { page.append(el("p", { class: "empty", text: "No purchases of that item in the last year." })); return; }
  const same = it.points.filter((p) => p.unit === it.unit);
  const byStore = new Map();
  for (const p of same) { if (!byStore.has(p.storeId)) byStore.set(p.storeId, []); byStore.get(p.storeId).push(p); }
  const series = [...byStore].map(([sid, pts]) => ({ label: storeName(sid), points: pts }));
  const ranked = Object.values(it.stores).sort((a, b) => a.last - b.last);
  page.append(
    el("div", { class: "item-head" }, el("span", { class: "big-emoji", text: categoryEmoji(it.category) }), el("div", {}, el("h1", { text: it.name }), el("p", { class: "muted", text: `${it.category} · priced per ${it.unit}` }))),
    el("section", { class: "kpis" },
      kpi("Latest", fmt(it.last), `${storeName(it.lastStore)}, ${niceDate(it.lastDate)}`),
      kpi("Cheapest now", fmt(ranked[0].last), storeName(ranked[0].storeId), ranked[0].storeId !== it.lastStore ? "down" : ""),
      kpi("Lowest paid", fmt(it.min), `highest ${fmt(it.max)}`),
      kpi("Bought", `${it.count}×`, `${fmt(it.spent)} in total`)),
    el("section", { class: "card" }, el("h2", { text: "Price over time" }), lines(series, fmt),
      el("ul", { class: "legend inline" }, series.map((s, i) => el("li", {}, el("i", { style: `background:${PALETTE[i % PALETTE.length]}` }), s.label)))),
    el("section", { class: "card" }, el("h2", { text: "By store" }), el("table", { class: "lines" },
      el("thead", {}, el("tr", {}, el("th", { text: "Store" }), el("th", { class: "num", text: "Latest" }), el("th", { class: "num", text: "Lowest" }), el("th", { class: "num", text: "Times" }))),
      el("tbody", {}, ranked.map((s, i) => el("tr", { class: i === 0 && ranked.length > 1 ? "best" : "" },
        el("td", {}, el("a", { href: `#/store/${encodeURIComponent(s.storeId)}`, text: storeName(s.storeId) }), i === 0 && ranked.length > 1 ? el("span", { class: "chip ok", text: "cheapest" }) : null, el("small", { text: niceDate(s.lastDate) })),
        el("td", { class: "num", text: fmt(s.last) }), el("td", { class: "num", text: fmt(s.min) }), el("td", { class: "num", text: s.count })))))),
    el("section", { class: "card" }, el("h2", { text: "Every purchase" }), el("ul", { class: "list rows" }, [...it.points].reverse().map((p) => el("li", {}, el("a", { href: `#/receipt/${p.receiptId}` },
      el("span", { class: "r-main" }, el("b", { text: storeName(p.storeId) }), el("small", { text: `${niceDate(p.date)} · ${+p.qty.toFixed(3)} ${p.unit}` })),
      el("span", { class: "r-amt" }, fmt(p.price), el("small", { text: `/${p.unit}` }))))))),
    el("a", { class: "btn ghost", href: "#/ask", onclick: () => { state.prefill = `Where should I buy ${it.name}?`; } }, `✨ Ask where to buy ${it.name}`));
}

// ---------- map and stores ----------

function summaryFor(range) {
  const from = daysAgo(range);
  return storeSummary(state.data.receipts.filter((r) => r.date >= from), state.data.stores);
}

function mapView(v) {
  const sums = summaryFor(state.mapRange);
  const placed = sums.filter((s) => s.store.lat != null);
  const wrap = el("div", { class: "map-page" });
  const mapEl = el("div", { class: "map", id: "map" });
  const side = el("aside", { class: "map-side" });
  wrap.append(el("div", { class: "map-wrap" }, mapEl, el("div", { class: "seg map-range" }, [[30, "30 days"], [90, "90 days"], [365, "Year"]].map(([d, t]) =>
    el("button", { type: "button", class: state.mapRange === d ? "on" : "", onclick: () => { state.mapRange = d; route(); } }, t)))), side);
  v.append(wrap);
  const total = sums.reduce((a, s) => a + s.total, 0);
  side.append(el("h2", { text: `${sums.length} store${sums.length === 1 ? "" : "s"} · ${fmt(total)}` }));
  const markers = new Map();
  side.append(el("ul", { class: "list rows" }, sums.length ? sums.map((s) => el("li", {
    onmouseenter: () => markers.get(s.store.id)?.openTooltip(), onmouseleave: () => markers.get(s.store.id)?.closeTooltip(),
  }, el("a", { href: `#/store/${encodeURIComponent(s.store.id)}` },
    el("span", { class: "r-emoji", text: categoryEmoji(s.topCategory) }),
    el("span", { class: "r-main" }, el("b", { text: s.store.name }), el("small", { text: s.store.lat == null ? "📍 not on the map yet" : `${s.visits} visit${s.visits > 1 ? "s" : ""} · avg ${fmt(s.avg)}` })),
    el("span", { class: "r-amt", text: fmt(s.total) })))) : el("li", { class: "empty", text: "No purchases in this period." })));

  if (typeof L === "undefined") { mapEl.append(el("p", { class: "empty", text: "The map couldn't load." })); return; }
  const home = state.data.settings.home?.lat != null ? state.data.settings.home : null;
  const map = L.map(mapEl, { zoomControl: true, attributionControl: true });
  state.map = map;
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap contributors" }).addTo(map);
  const max = Math.max(1, ...placed.map((s) => s.total));
  for (const s of placed) {
    const radius = 9 + 22 * Math.sqrt(s.total / max);
    const m = L.circleMarker([s.store.lat, s.store.lng], { radius, color: "#0b6e52", weight: 2, fillColor: "#12a37a", fillOpacity: 0.55, className: "spend-dot" }).addTo(map);
    m.bindTooltip(card(s, home), { direction: "top", offset: [0, -radius], opacity: 1, className: "spend-card" });
    // Open below stores near the top edge, so the card isn't cut off.
    m.on("tooltipopen", () => {
      const t = m.getTooltip();
      const h = t.getElement()?.offsetHeight || 240;
      const dir = map.latLngToContainerPoint(m.getLatLng()).y - radius - h < 12 ? "bottom" : "top";
      if (t.options.direction === dir) return;
      t.options.direction = dir;
      t.options.offset = [0, dir === "top" ? -radius : radius];
      m.closeTooltip();
      m.openTooltip();
    });
    m.on("click", () => { location.hash = `#/store/${encodeURIComponent(s.store.id)}`; });
    markers.set(s.store.id, m);
  }
  if (home) L.marker([home.lat, home.lng], { icon: L.divIcon({ className: "home-pin", html: "🏠", iconSize: [28, 28] }), title: "Home" }).addTo(map);
  const pts = placed.map((s) => [s.store.lat, s.store.lng]).concat(home ? [[home.lat, home.lng]] : []);
  if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 14 });
  else if (pts.length) map.setView(pts[0], 13);
  else map.setView([37.39, -121.96], 10);
  setTimeout(() => map.invalidateSize(), 50);
}

// card is the summary shown when hovering a store on the map.
function card(s, home) {
  const d = home ? distanceKm(home, s.store) : null;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<div class="sc">
    <div class="sc-head"><span>${categoryEmoji(s.topCategory)}</span><div><b>${esc(s.store.name)}</b><small>${esc([s.store.address, s.store.city].filter(Boolean).join(", "))}</small></div></div>
    <div class="sc-grid">
      <div><small>Spent</small><b>${esc(fmt(s.total))}</b></div>
      <div><small>Visits</small><b>${s.visits}</b></div>
      <div><small>Avg visit</small><b>${esc(fmt(s.avg))}</b></div>
      <div><small>Last visit</small><b>${esc(niceDate(s.last))}</b></div>
    </div>
    ${s.topItems.length ? `<p><small>Usually</small> ${s.topItems.map(esc).join(", ")}</p>` : ""}
    ${d != null ? `<p><small>${(d * 0.621).toFixed(1)} mi from home</small></p>` : ""}
  </div>`;
}

function storeView(id) {
  const v = $("view");
  const s = storeSummary(state.data.receipts.filter((r) => r.storeId === id), state.data.stores)[0];
  const st = storeById(id);
  const page = el("div", { class: "page" });
  v.append(page);
  page.append(el("a", { class: "crumb", href: "#/map", text: "← Map" }));
  if (!s && !st) { page.append(el("p", { class: "empty", text: "That store isn't in the books." })); return; }
  const store = st || s.store;
  const home = state.data.settings.home?.lat != null ? state.data.settings.home : null;
  const d = home ? distanceKm(home, store) : null;
  const rs = state.data.receipts.filter((r) => r.storeId === id);
  const here = [...state.items.values()].filter((it) => it.stores[id]).sort((a, b) => b.count - a.count);
  page.append(
    el("div", { class: "item-head" }, el("span", { class: "big-emoji", text: categoryEmoji(s?.topCategory || "Other") }), el("div", { class: "grow" }, el("h1", { text: store.name }),
      el("p", { class: "muted", text: [[store.address, store.city].filter(Boolean).join(", ") || "No address", d != null ? `${(d * 0.621).toFixed(1)} mi from home` : null].filter(Boolean).join(" · ") })),
      el("button", { type: "button", class: "ghost small", onclick: () => editStore(store) }, "Edit")),
    s ? el("section", { class: "kpis" }, kpi("Spent", fmt(s.total), "past year"), kpi("Visits", String(s.visits), `since ${niceDate(s.first)}`), kpi("Average visit", fmt(s.avg), ""), kpi("Last visit", niceDate(s.last), s.topCategory)) : null,
    here.length ? el("section", { class: "card" }, el("h2", { text: "What you buy here" }), el("ul", { class: "list rows" }, here.slice(0, 40).map((it) => {
      const mine = it.stores[id];
      const best = it.cheapest;
      const better = best && best.storeId !== id && best.last < mine.last * 0.97;
      return el("li", {}, el("a", { href: `#/item/${encodeURIComponent(it.key)}` },
        el("span", { class: "r-emoji", text: categoryEmoji(it.category) }),
        el("span", { class: "r-main" }, el("b", { text: it.name }), el("small", { class: better ? "warn-text" : "", text: better ? `${fmt(best.last)} at ${storeName(best.storeId)}` : `${mine.count}× · last ${niceDate(mine.lastDate)}` })),
        el("span", { class: "r-amt" }, fmt(mine.last), el("small", { text: `/${it.unit}` }))));
    }))) : null,
    el("section", { class: "card" }, el("h2", { text: "Receipts" }), el("ul", { class: "list rows" }, rs.map(receiptRow))));
}

async function editStore(store) {
  const name = prompt("Store name", store.name);
  if (name == null) return;
  const address = prompt("Street address", store.address || "");
  if (address == null) return;
  const city = prompt("City", store.city || "");
  if (city == null) return;
  const where = await geocode([address, city].filter(Boolean).join(", ")) || await geocode(`${name} ${city}`);
  const next = { ...store, name: name.trim() || store.name, address: address.trim(), city: city.trim(), lat: where?.lat ?? store.lat, lng: where?.lng ?? store.lng };
  try {
    await reload();
    state.data.stores = state.data.stores.map((x) => (x.id === store.id ? next : x));
    await books.saveStores(state.data.stores);
    derive();
    toast(where ? "Store updated and placed on the map." : "Store updated. Couldn't find that address on the map.");
    route();
  } catch (e) {
    toast(`Couldn't save: ${e.message}`);
  }
}

// ---------- the assistant ----------

function askView(v) {
  const wrap = el("div", { class: "ask" });
  const log = el("div", { class: "ask-log", id: "ask-log" });
  const input = el("textarea", { rows: 1, placeholder: "Ask about prices, stores or spending…", "aria-label": "Your question", maxlength: 1500 });
  const send = el("button", { type: "submit", class: "send", "aria-label": "Ask", disabled: state.asking }, "➤");
  const form = el("form", { class: "ask-form", onsubmit: (e) => { e.preventDefault(); ask(input.value); input.value = ""; grow(); } }, input, send);
  const grow = () => { input.style.height = "auto"; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; };
  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  wrap.append(log, form);
  v.append(wrap);
  drawChat();
  if (state.prefill) { input.value = state.prefill; state.prefill = ""; grow(); }
  input.focus({ preventScroll: true });
}

function drawChat() {
  const log = $("ask-log");
  if (!log) return;
  log.replaceChildren();
  if (!state.chat.length) {
    log.append(el("div", { class: "ask-hello" }, el("span", { class: "big-emoji", text: "✨" }), el("h1", { text: "Ask Selavu" }),
      el("p", { class: "muted", text: state.data.receipts.length ? `I know ${state.items.size} items at ${state.data.stores.length} stores from your last year of receipts. Ask where things are cheapest, or give me a shopping list and I'll plan the trip.` : "Add some receipts first and I'll know your prices. I can still look things up on the web." }),
      state.data.settings.home?.address ? el("p", { class: "home-line" }, `🏠 Planning from ${state.data.settings.home.address} · `, el("button", { type: "button", class: "quiet small", onclick: openSettings }, "change")) : homeNudge(),
      el("div", { class: "chips-row" }, assistant.STARTERS.map((q) => el("button", { type: "button", class: "ghost small", onclick: () => ask(q) }, q)))));
  }
  for (const m of state.chat) {
    log.append(el("div", { class: `msg ${m.role}${m.error ? " error" : ""}` }, el("div", { class: `bubble${m.live ? " live" : ""}`, id: m.live ? "live-bubble" : null, html: m.role === "me" ? null : assistant.render(m.text || "…"), text: m.role === "me" ? m.text : null }),
      m.sources?.length ? el("p", { class: "sources" }, "🔎 ", m.sources.map((s, i) => [i ? " · " : "", el("a", { href: s.url, target: "_blank", rel: "noopener noreferrer", text: s.title })])) : null));
  }
  if (state.chat.length) log.append(el("div", { class: "row-end" }, el("button", { type: "button", class: "quiet small", onclick: () => { state.chat = []; saveChat(); drawChat(); } }, "Clear chat")));
  const sendBtn = document.querySelector(".ask-form .send");
  if (sendBtn) sendBtn.disabled = state.asking;
  window.scrollTo(0, document.body.scrollHeight);
}

function saveChat() {
  sessionStorage.setItem("selavu.chat", JSON.stringify(state.chat.filter((m) => !m.live).slice(-40)));
}

async function ask(text) {
  const q = String(text || "").trim();
  if (!q || state.asking) return;
  const history = state.chat.filter((m) => !m.error);
  state.chat.push({ role: "me", text: q });
  const reply = { role: "selavu", text: "", live: true };
  state.chat.push(reply);
  state.asking = true;
  drawChat();
  let frame = 0;
  try {
    const data = { items: state.items, stores: state.data.stores, summaries: state.summaries, receipts: state.data.receipts, settings: state.data.settings };
    const out = await callLLM({
      system: assistant.system(data, q, new Date()), prompt: assistant.prompt(history, q), search: true, maxTokens: 4096, temperature: 0.4,
      onText: (t) => { reply.text = t; if (!frame) frame = requestAnimationFrame(() => { frame = 0; const b = $("live-bubble"); if (b) { b.innerHTML = assistant.render(reply.text); window.scrollTo(0, document.body.scrollHeight); } }); },
    });
    reply.text = out.text.trim();
    reply.sources = (out.sources || []).filter((s) => /^https:\/\//.test(s.url)).slice(0, 4);
  } catch (e) {
    reply.text = `Sorry, I couldn't answer that just now. (${e.message})`;
    reply.error = true;
  }
  cancelAnimationFrame(frame);
  delete reply.live;
  state.asking = false;
  saveChat();
  drawChat();
}

// ---------- settings ----------

function openSettings() {
  $("s-home").value = state.data.settings.home?.address || "";
  $("s-currency").value = cur();
  $("s-home-note").textContent = state.data.settings.home?.lat != null ? "📍 Found on the map." : "";
  $("settings").showModal();
}
$("open-settings").addEventListener("click", openSettings);
$("s-locate").addEventListener("click", () => {
  const note = $("s-home-note");
  if (!navigator.geolocation) { note.textContent = "This browser can't share its location; type the address instead."; return; }
  note.textContent = "Finding where you are…";
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const { latitude: lat, longitude: lng } = pos.coords;
    const addr = await placeName(lat, lng);
    if (!addr) { note.textContent = "Found you, but not a street address; type it instead."; return; }
    $("s-home").value = addr;
    state.locatedHome = { address: addr, lat, lng };
    note.textContent = "📍 That's where this device is now. Fix the address if it's a little off, then Save.";
  }, () => { note.textContent = "Location wasn't shared; type the address instead."; }, { enableHighAccuracy: true, timeout: 15000 });
});
$("settings").addEventListener("close", async () => {
  if ($("settings").returnValue !== "save") return;
  const next = { ...state.data.settings, currency: $("s-currency").value };
  const addr = $("s-home").value.trim();
  if (addr !== (state.data.settings.home?.address || "")) {
    const located = state.locatedHome?.address === addr ? state.locatedHome : null;
    const where = located || (addr ? await geocode(addr) : null);
    next.home = addr ? { address: addr, lat: where?.lat ?? null, lng: where?.lng ?? null } : undefined;
    if (addr && !where) toast("Couldn't find that address on the map; distances won't show.", 5000);
  }
  try {
    await books.saveSettings(next);
    state.data.settings = next;
    route();
  } catch (e) {
    toast(`Couldn't save settings: ${e.message}`);
  }
});

// ---------- start ----------

async function start() {
  route();
  try {
    const data = await books.load();
    state.data = await books.prune(data).catch(() => data);
    derive();
  } catch (e) {
    state.error = `Couldn't open the books: ${e.message}`;
  }
  state.loading = false;
  route();
}
start();
