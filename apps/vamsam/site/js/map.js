// The family across the world: every city someone lives in, with threads from
// parents to children who live somewhere else. The outlines and the cities
// come with the app; no map service is asked for anything.
import { $, busy, button, el, icon, toast } from "./dom.js";
import { countryName, placeText } from "./home.js";
import { cities, whereIs } from "./places.js";
import { placeField } from "./placefield.js";
import { personRow } from "./row.js";
import { initials } from "./card.js";
import { photoURL } from "./store.js";

// Equal Earth: true sizes, and a shape that's easy on the eye.
const A = [1.340264, -0.081106, 0.000893, 0.003796], RAD = Math.PI / 180;
export function project(lng, lat) {
  const t = Math.asin((Math.sqrt(3) / 2) * Math.sin(lat * RAD)), s = t * t, q = s * s * s;
  return [(2 * Math.sqrt(3) * lng * RAD * Math.cos(t)) / (3 * (9 * A[3] * q * s + 7 * A[2] * q + 3 * A[1] * s + A[0])), -t * (A[3] * q * s + A[2] * q + A[1] * s + A[0])];
}

let atlas; // [{code, path, box}], drawn once
async function outlines() {
  if (atlas) return atlas;
  const { WORLD: w } = await import("../vendor/world/world.js");
  const arcs = w.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * w.scale[0] + w.translate[0], (y += dy) * w.scale[1] + w.translate[1]]); });
  return (atlas = w.countries.map(([code, polygons]) => {
    const path = new Path2D(), box = [9, 9, -9, -9];
    for (const ring of polygons.flat()) {
      let last = null;
      for (const [lng, lat] of ring.flatMap((i) => (i < 0 ? [...arcs[~i]].reverse() : arcs[i]))) {
        // Russia and Fiji cross the date line: carry on past it, not back
        // across the whole map.
        const on = last === null ? lng : lng + 360 * Math.round((last - lng) / 360), [x, y] = project(on, lat);
        if (last === null) path.moveTo(x, y); else path.lineTo(x, y);
        last = on;
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      }
      path.closePath();
    }
    return { code, path, box };
  }));
}

let close = () => {};
export const closeMap = () => close();

// openMap opens on everyone, or on where one person is.
export async function openMap(app, only = "") {
  close();
  const root = $("map"), calm = matchMedia("(prefers-reduced-motion: reduce)"), land = el("canvas", { "aria-hidden": "true" }), air = el("canvas", { class: "air", "aria-hidden": "true" }), pins = el("div", { class: "pins" }), here = el("aside", { class: "here-now glass", hidden: true });
  const title = el("small", {}), missing = button("", () => fillSheet(app), "glass missing"), empty = el("div", { class: "map-empty", hidden: true });
  const view = { x: 0, y: 0, k: 200 };
  let size = { w: 1, h: 1, r: 1 }, spots = [], lines = [], gone = false, raf = 0, fly = null, stale = true, world = null, book = null, picked = "";

  const off = new AbortController(), on = (t, k, f, o = {}) => t.addEventListener(k, f, { signal: off.signal, ...o });
  close = () => {
    if (gone) return;
    gone = true;
    off.abort();
    cancelAnimationFrame(raf);
    sized.disconnect();
    root.hidden = true;
    root.replaceChildren();
    document.body.classList.remove("mapping");
    app.scene?.pause(false);
    app.map = null;
    close = () => {};
  };
  root.replaceChildren(land, air, pins,
    el("header", { class: "map-top" }, el("div", { class: "glass map-title" }, el("h2", { text: "Where we are" }), title), el("div", { class: "glass map-tools" }, button(icon("plus"), () => zoom(1.7), "round", { "aria-label": "Closer" }), button(icon("minus"), () => zoom(1 / 1.7), "round", { "aria-label": "Further away" }), button(icon("home"), () => everyone(), "round", { "aria-label": "See everyone" }), button(icon("close"), () => app.go(""), "round", { "aria-label": "Close the map" }))),
    here, empty, missing);
  root.hidden = false;
  document.body.classList.add("mapping");
  app.scene?.pause(true);

  // ---------- who is where ----------
  function gather() {
    const g = app.g, people = g.list(app.tree).filter((p) => p.name), by = new Map(), at = new Map();
    for (const p of people) {
      const h = whereIs(book, p);
      if (!h) continue;
      const id = `${h.city}|${h.country}`;
      if (!by.has(id)) by.set(id, { id, city: h.city, country: h.country, xy: project(h.lng, h.lat), people: [] });
      by.get(id).people.push({ p, from: h.from });
      at.set(p.id, by.get(id));
    }
    spots = [...by.values()].sort((a, b) => b.people.length - a.people.length);
    const ties = new Map();
    for (const p of people) for (const c of p.children) {
      const a = at.get(p.id), b = at.get(c);
      if (a && b && a !== b) { const id = `${a.id}>${b.id}`; ties.set(id, { a, b, n: (ties.get(id)?.n || 0) + 1 }); }
    }
    lines = [...ties.values()].map((l, i) => {
      const [ax, ay] = l.a.xy, [bx, by_] = l.b.xy, d = Math.hypot(bx - ax, by_ - ay);
      return { ...l, a: [ax, ay], b: [bx, by_], c: [(ax + bx) / 2, (ay + by_) / 2 - d * 0.28], seed: (i * 0.618) % 1 };
    });
    const lands = new Set(spots.map((s) => s.country)), left = people.filter((p) => !p.home?.city || !at.has(p.id)).length, n = (x, one, many) => `${x} ${x === 1 ? one : many}`;
    title.textContent = spots.length ? `${n(at.size, "person", "people")} in ${n(spots.length, "city", "cities")}, ${n(lands.size, "country", "countries")}` : "";
    missing.textContent = left ? `Add a city for ${n(left, "person", "people")}` : "";
    missing.hidden = !left || !spots.length;
    empty.hidden = spots.length > 0;
    empty.replaceChildren(el("p", { text: "Say which city everyone lives in, and the family lights up across the world." }), button("Add their cities", () => fillSheet(app), "primary"));
    if (picked) show(spots.find((s) => s.id === picked));
    stale = true;
  }

  // ---------- moving about ----------
  const least = () => Math.min(size.w / 5.5, size.h / 2.7);
  function settle() {
    view.k = Math.min(9000, Math.max(least(), view.k));
    const x = Math.max(0, 2.72 - size.w / 2 / view.k), y = Math.max(0, 1.32 - size.h / 2 / view.k);
    view.x = Math.min(x, Math.max(-x, view.x));
    view.y = Math.min(y, Math.max(-y, view.y));
    stale = true;
  }
  function zoom(f, px = size.w / 2, py = size.h / 2) {
    fly = null;
    const x = view.x + (px - size.w / 2) / view.k, y = view.y + (py - size.h / 2) / view.k;
    view.k *= f;
    view.k = Math.min(9000, Math.max(least(), view.k));
    view.x = x - (px - size.w / 2) / view.k;
    view.y = y - (py - size.h / 2) / view.k;
    settle();
  }
  function around(list, tight = 0.3) {
    const xs = list.map((s) => s.xy[0]), ys = list.map((s) => s.xy[1]), lo = [Math.min(...xs), Math.min(...ys)], hi = [Math.max(...xs), Math.max(...ys)];
    const w = Math.max(tight, hi[0] - lo[0]), h = Math.max(tight * 0.6, hi[1] - lo[1]);
    return { x: (lo[0] + hi[0]) / 2, y: (lo[1] + hi[1]) / 2, k: Math.min((size.w * 0.74) / w, (size.h * 0.56) / h) };
  }
  function go(to, ms = 1500) {
    if (calm.matches) { Object.assign(view, to); settle(); return; }
    fly = { from: { ...view }, to, start: performance.now(), ms };
  }
  const everyone = () => { show(null); go(spots.length ? around(spots) : { x: 0, y: 0, k: least() }); };

  const touches = new Map();
  let moved = 0, gap = 0;
  on(air, "pointerdown", (e) => { air.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; gap = 0; fly = null; });
  on(air, "pointermove", (e) => {
    const was = touches.get(e.pointerId);
    if (!was) return;
    touches.set(e.pointerId, [e.clientX, e.clientY]);
    moved += Math.abs(e.clientX - was[0]) + Math.abs(e.clientY - was[1]);
    if (touches.size === 1) { view.x -= (e.clientX - was[0]) / view.k; view.y -= (e.clientY - was[1]) / view.k; settle(); return; }
    const [a, b] = [...touches.values()], now = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (gap) zoom(now / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    gap = now;
  });
  for (const k of ["pointerup", "pointercancel"]) on(air, k, (e) => { touches.delete(e.pointerId); gap = 0; if (k === "pointerup" && moved < 6 && !touches.size) show(null); });
  on(root, "wheel", (e) => { if (here.contains(e.target)) return; e.preventDefault(); zoom(Math.exp(-Math.min(80, Math.max(-80, e.deltaY)) * 0.006), e.clientX, e.clientY); }, { passive: false });
  on(document, "hearth:theme", () => { stale = true; });
  on(document, "keydown", (e) => { if (e.key === "Escape" && !$("sheet").open) { if (here.hidden) app.go(""); else show(null); } });

  // ---------- drawing ----------
  const dots = (colour) => { const n = Math.round(5 * size.r), c = Object.assign(document.createElement("canvas"), { width: n, height: n }), g = c.getContext("2d"); g.fillStyle = colour; g.beginPath(); g.arc(n / 2, n / 2, 1.05 * size.r, 0, 7); g.fill(); return c; };
  function drawLand() {
    const g = land.getContext("2d"), dark = document.documentElement.dataset.theme === "dark", k = view.k * size.r, ox = (size.w / 2) * size.r - view.x * k, oy = (size.h / 2) * size.r - view.y * k, home = new Set(spots.map((s) => s.country));
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, land.width, land.height);
    const seen = world.filter((c) => c.box[2] * k + ox > 0 && c.box[0] * k + ox < land.width && c.box[3] * k + oy > 0 && c.box[1] * k + oy < land.height);
    // Dots first, cut to the shape of the land; then the light fill and coasts.
    g.setTransform(k, 0, 0, k, ox, oy);
    g.fillStyle = "#000";
    for (const c of seen) g.fill(c.path);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = "source-in";
    const p = g.createPattern(dots(dark ? "rgba(168, 178, 232, .42)" : "rgba(112, 88, 50, .38)"), "repeat");
    p.setTransform(new DOMMatrix([1, 0, 0, 1, ox % Math.round(5 * size.r), oy % Math.round(5 * size.r)]));
    g.fillStyle = p;
    g.fillRect(0, 0, land.width, land.height);
    g.globalCompositeOperation = "source-over";
    g.setTransform(k, 0, 0, k, ox, oy);
    g.lineJoin = "round";
    for (const c of seen) {
      const ours = home.has(c.code);
      g.fillStyle = ours ? (dark ? "rgba(255, 200, 110, .13)" : "rgba(200, 140, 40, .2)") : dark ? "rgba(120, 130, 210, .09)" : "rgba(255, 252, 244, .5)";
      g.fill(c.path);
      g.lineWidth = (ours ? 1.1 : 0.7) / view.k;
      g.strokeStyle = ours ? (dark ? "rgba(255, 207, 122, .6)" : "rgba(150, 98, 20, .6)") : dark ? "rgba(160, 172, 235, .22)" : "rgba(120, 90, 50, .25)";
      g.stroke(c.path);
    }
  }
  const px = ([x, y]) => [(x - view.x) * view.k + size.w / 2, (y - view.y) * view.k + size.h / 2];
  function drawAir(t) {
    const g = air.getContext("2d"), dark = document.documentElement.dataset.theme === "dark";
    g.setTransform(size.r, 0, 0, size.r, 0, 0);
    g.clearRect(0, 0, size.w, size.h);
    g.lineCap = "round";
    for (const l of lines) {
      const a = px(l.a), b = px(l.b), c = px(l.c);
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 26) continue;
      const at = (u) => [0, 1].map((i) => (1 - u) ** 2 * a[i] + 2 * u * (1 - u) * c[i] + u * u * b[i]);
      g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...c, ...b);
      g.strokeStyle = dark ? "rgba(255, 207, 122, .1)" : "rgba(160, 105, 20, .12)"; g.lineWidth = 6 + Math.min(4, l.n); g.stroke();
      g.strokeStyle = dark ? "rgba(255, 214, 140, .6)" : "rgba(160, 105, 20, .6)"; g.lineWidth = 1.1 + Math.min(1.6, l.n * 0.3); g.stroke();
      if (calm.matches) continue;
      // A spark from parent to child, with a tail.
      const u = (t / 5200 + l.seed) % 1.25;
      for (let i = 0; i < 12; i++) {
        const v = u - i * 0.011;
        if (v < 0 || v > 1) continue;
        const [x, y] = at(v);
        g.fillStyle = dark ? `rgba(255, 240, 205, ${0.85 * (1 - i / 12)})` : `rgba(180, 95, 0, ${0.8 * (1 - i / 12)})`;
        g.beginPath(); g.arc(x, y, 2.5 * (1 - i / 16), 0, 7); g.fill();
      }
    }
  }

  // People close together on the screen share one pin until you come closer.
  const made = new Map();
  function placePins() {
    const groups = [], [wide, tall] = size.w < 700 ? [80, 56] : [104, 66];
    for (const s of spots) {
      const at = px(s.xy), near = groups.find((g) => Math.abs(g.at[0] - at[0]) < wide && Math.abs(g.at[1] - at[1]) < tall);
      if (near) near.spots.push(s); else groups.push({ at, spots: [s] });
    }
    for (const g of groups) { const all = g.spots.map((s) => px(s.xy)); g.at = [0, 1].map((i) => all.reduce((n, a) => n + a[i], 0) / all.length); }
    const keep = new Set();
    for (const { at, spots: all } of groups) {
      const id = all.map((s) => s.id).join(";") + (picked && all.some((s) => s.id === picked) ? "*" : "");
      keep.add(id);
      if (!made.has(id)) {
        const people = all.flatMap((s) => s.people.map((x) => x.p)), lands = [...new Set(all.map((s) => s.country))];
        const name = all.length === 1 ? all[0].city : lands.length === 1 ? (all.length < 3 ? all.map((s) => s.city).join(", ") : countryName(lands[0])) : `${all.length} places`;
        const faces = people.sort((a, b) => !!b.photo - !!a.photo).slice(0, 3).map((p) => { const src = photoURL(p.photo?.thumb); return src ? el("img", { src, alt: "", draggable: "false" }) : el("span", { class: "face", text: initials(p.name) }); });
        const b = button([el("span", { class: "faces-in" }, faces), el("span", { class: "pin-name" }, name, people.length > 1 && el("b", { text: people.length }))], () => { if (all.length === 1) show(all[0]); else go(around(all, 0.04), 900); }, `pin${id.endsWith("*") ? " on" : ""}`, { "aria-label": `${name}, ${people.length} ${people.length === 1 ? "person" : "people"}` });
        made.set(id, b);
        pins.append(b);
      }
      made.get(id).style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -26px)`;
    }
    for (const [id, b] of made) if (!keep.has(id)) { b.remove(); made.delete(id); }
  }

  function show(s) {
    picked = s?.id || "";
    stale = true;
    here.hidden = !s;
    if (!s) return;
    here.replaceChildren(el("div", { class: "panel-top" }, el("h3", { text: placeText(s) }), el("span", { class: "grow" }), button(icon("close"), () => show(null), "round", { "aria-label": "Close" })),
      el("div", { class: "people-list" }, s.people.map(({ p, from }) => personRow(app, p, () => app.go(`p/${p.id}`), from ? "from here" : ""))));
  }

  function frame(t) {
    if (gone) return;
    raf = requestAnimationFrame(frame);
    if (!world) return;
    if (fly) {
      const u = Math.min(1, (t - fly.start) / fly.ms), e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, { from, to } = fly;
      view.k = from.k * (to.k / from.k) ** e;
      // Keep the destination's path straight on the screen while the scale changes.
      const s = Math.abs(to.k - from.k) < 1 ? e : (1 / from.k - 1 / view.k) / (1 / from.k - 1 / to.k);
      view.x = from.x + (to.x - from.x) * s;
      view.y = from.y + (to.y - from.y) * s;
      settle();
      if (u === 1) fly = null;
    }
    if (stale) { stale = false; drawLand(); placePins(); }
    if (!document.hidden) drawAir(t);
  }
  const sized = new ResizeObserver(() => {
    size = { w: root.clientWidth || 1, h: root.clientHeight || 1, r: Math.min(2, devicePixelRatio || 1) };
    for (const c of [land, air]) { c.width = Math.round(size.w * size.r); c.height = Math.round(size.h * size.r); }
    settle();
  });
  sized.observe(root);
  raf = requestAnimationFrame(frame);

  try {
    const [w, b] = await Promise.all([outlines(), cities()]);
    if (gone) return;
    book = b;
    gather();
    size = { w: root.clientWidth, h: root.clientHeight, r: Math.min(2, devicePixelRatio || 1) };
    Object.assign(view, { x: spots.length ? around(spots).x * 0.5 : 0, y: 0, k: least() });
    settle();
    world = w;
    if (spots.length) go(around(spots), 2200);
    app.map = { changed: gather };
    const s = only && spots.find((x) => x.people.some(({ p }) => p.id === only));
    if (s) { show(s); go(around([s], 0.22), 2400); }
  } catch (e) { toast(`The map didn't open: ${e.message}`, 8000); app.go(""); }
}

// fillSheet lists everyone without a city, to be filled in one after another.
async function fillSheet(app) {
  const book = await cities();
  const d = $("sheet"), people = app.g.list(app.tree).filter((p) => p.name && !(p.home?.city && whereIs(book, p)));
  const rows = people.sort((a, b) => a.name.localeCompare(b.name)).map((p) => {
    const field = placeField({ home: p.home, label: `Where ${p.name} lives or lived` });
    return { p, field, node: el("div", { class: "fill-row" }, el("span", { class: "who" }, el("b", { text: p.name }), el("small", { text: [app.kin(p.id), p.place && `from ${p.place}`].filter(Boolean).join(" · ") })), field.node) };
  });
  const save = button("Put them on the map", () => busy(save, "Saving…", async () => {
    const steps = [], lost = [];
    for (const r of rows) {
      if (!r.field.input.value.trim() || r.field.input.value === placeText(r.p.home)) continue;
      try { steps.push({ id: r.p.id, set: { home: await r.field.value() } }); } catch (e) { lost.push(e.message); }
    }
    await app.commit(steps);
    if (lost.length) { toast(`${lost[0]}.`, 9000); for (const s of steps) rows.find((r) => r.p.id === s.id).node.remove(); return; }
    d.close();
  }), "primary");
  d.replaceChildren(el("header", {}, el("h2", { text: "Which city?" }), button(icon("close"), () => d.close(), "round", { "aria-label": "Close" })), el("p", { class: "quiet", text: "Where they live, or where they lived last. City and country is all that's kept. Leave out anyone you like." }), el("div", { class: "fill" }, rows.map((r) => r.node)), el("div", { class: "row end sticky" }, save));
  d.showModal();
  rows[0]?.field.input.focus();
}
