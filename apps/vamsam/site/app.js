// Vamsam: the family tree. This file holds what's on screen and moves
// between the views; the family itself is js/model.js, kept by js/store.js.
import { $, button, el, icon, toast } from "./js/dom.js";
import { birthYears, build, clipsOf, isDead, year, years } from "./js/model.js";
import { kin } from "./js/kin.js";
import { closeMap, openMap } from "./js/map.js";
import { placeText } from "./js/home.js";
import { nameMatch, suggestions } from "./js/match.js";
import { layout } from "./js/layout.js";
import { changeProfiles, changeTrees, clipURL, dropClip, loadAll, loopStates, photoURL, saveSteps, voices } from "./js/store.js";
import { personRow } from "./js/row.js";
import { renderPerson } from "./js/person.js";
import { joinSheet, tellSheet, treeSheet } from "./js/sheets.js";
import { openTalk, closeTalk } from "./js/talkview.js";
import { welcome } from "./js/welcome.js";

const ME = "vamsam.me";
export const app = {
  records: {}, trees: [], profiles: [], g: build({}, []), loops: {}, voice: { ready: false, setup: "", voices: {} },
  me: null, // the profile using this device
  tree: null, // the tree on screen
  open: null, // the person in the panel
  scene: null,

  get mine() { return app.me && app.g.get(app.me.person)?.id; },
  kin: (id) => (app.mine ? kin(app.g, app.mine, id) : ""),
  // A loop is offered once the server has made it; until then the last one is.
  loop(p) {
    for (const set of [p.loop, p.loop?.was]) {
      const st = set?.idle && app.loops[set.idle];
      if (st?.state === "done") return clipURL(set.idle, st.version);
    }
    return "";
  },
  // The clip that plays while they speak, if one's been made.
  act(p) {
    const key = [p.loop?.act, p.loop?.actWas].find((k) => k && app.loops[k]?.state === "done");
    return key ? clipURL(key, app.loops[key].version) : "";
  },
  actState: (p) => (p.loop?.act ? app.loops[p.loop.act] : null),
  loopState: (p) => (p.loop?.idle ? app.loops[p.loop.idle] : null),
  photo: (p) => photoURL(p.photo?.oil || p.photo?.key),
  // The id their voice is kept under. Someone in two joined trees has several.
  voiceOf: (p) => p.all.find((id) => app.voice.voices[id]) || "",

  // commit shows a change at once, saves it, and puts things right if saving fails.
  async commit(steps) {
    if (!steps.length) return;
    try { await saveSteps(steps); } finally { await app.refresh(); }
  },
  async refresh() {
    const now = await loadAll(), was = JSON.stringify([app.records, app.trees, app.profiles, app.loops]);
    Object.assign(app, now);
    app.g = build(app.records, app.trees);
    app.me = app.profiles.find((p) => p.id === localStorage.getItem(ME)) || null;
    await app.checkLoops();
    if (was !== JSON.stringify([app.records, app.trees, app.profiles, app.loops])) {
      draw();
      $("sheet").dispatchEvent(new Event("vamsam:refresh"));
    }
  },
  async checkLoops() {
    const keys = [...new Set([...app.g.people.values()].flatMap((p) => clipsOf(p.loop)))], found = {};
    for (let i = 0; i < keys.length; i += 200) {
      const batch = keys.slice(i, i + 200);
      try {
        Object.assign(found, await loopStates(batch));
      } catch {
        // A connection failure doesn't mean the clip or its job disappeared.
        for (const key of batch) if (app.loops[key]) found[key] = app.loops[key];
      }
    }
    app.loops = found;
    // Once the new loops are in, the ones they replace can go.
    for (const p of app.g.people.values()) {
      const now = { ...p.loop }, made = (k) => found[k]?.state === "done";
      if (now.was && [now.idle, now.talk].filter(Boolean).every(made)) delete now.was;
      if (now.actWas && made(now.act)) delete now.actWas;
      const old = clipsOf(p.loop).filter((k) => !clipsOf(now).includes(k));
      if (old.length) {
        const owner = p.all.find((id) => app.g.raw.get(id).loop) || p.id;
        saveSteps([{ id: owner, set: { loop: now } }]).then(() => old.forEach(dropClip)).catch(() => {});
      }
    }
  },
  async useProfile(p) {
    localStorage.setItem(ME, p.id);
    app.me = p;
    app.tree = null;
    await app.refresh();
    draw();
  },
  signOut() { localStorage.removeItem(ME); app.me = null; app.go(""); draw(); },
  go(hash) { const h = hash ? `#/${hash}` : "#/"; if (location.hash === h) route(); else location.hash = h; },
  changeTrees, changeProfiles, toast,
};

// ---------- drawing ----------
let shown = "", life = [0, 0];

function draw() {
  const g = app.g, away = !app.me || !app.mine;
  document.body.classList.toggle("away", away);
  welcome(away ? app : null);
  if (away) { stage([]); $("panel").hidden = true; $("time").hidden = true; return; }
  if (!app.tree || !g.trees.some((t) => t.id === g.treeOf(app.tree))) app.tree = g.get(app.me.person).tree;
  app.tree = g.treeOf(app.tree);
  const tree = g.trees.find((t) => t.id === app.tree), people = g.list(app.tree);
  $("tree-title").textContent = tree?.name || "Our family";
  const alike = suggestions(g, app.tree);
  $("tree-menu").classList.toggle("news", alike.length > 0);
  stage(people);
  if (app.open && !g.get(app.open)) app.open = null;
  panel();
  app.map?.changed();
}

// arrange keeps everyone where they stood on this device, as the family grows.
// Only ids and places are kept, in the browser.
function arrange(ids) {
  const k = `vamsam.places.${app.tree}`;
  let before = null;
  try { before = JSON.parse(localStorage.getItem(k)); } catch { /* start afresh */ }
  const lay = layout(app.g, ids, { before });
  if (ids.length && lay.key !== before?.key) try { localStorage.setItem(k, JSON.stringify({ key: lay.key, x: lay.x })); } catch { /* full or private: it's only a convenience */ }
  return lay;
}

function stage(people) {
  if (!app.scene) return;
  const g = app.g, ids = people.map((p) => p.id), born = birthYears(g, people), lay = arrange(ids);
  const key = JSON.stringify([app.tree, ids]);
  // Names unknown to anyone's birth year stay on screen at every year.
  app.scene.show(people.map((p) => ({ id: p.id, name: p.name, years: years(p), thumb: photoURL(p.photo?.oil || p.photo?.thumb), film: app.loop(p), gone: isDead(p) })), lay, born, app.mine);
  if (shown !== key) { shown = key; if (!app.open) app.scene.home(); }
  const known = people.map((p) => year(p.born)).filter(Boolean);
  $("time").hidden = known.length < 3 || !app.me;
  document.body.classList.toggle("has-time", known.length >= 3);
  life = [Math.min(...born.values(), new Date().getFullYear()) - 2, new Date().getFullYear()];
  const r = $("time-range"), atEnd = !r.max || Number(r.value) >= Number(r.max);
  [r.min, r.max] = life;
  if (atEnd) r.value = life[1];
  setYear(Number(r.value));
}

// lineage is everyone above and below someone, with their partners.
function lineage(id) {
  const g = app.g, out = new Set([id]), walk = (x, k) => { for (const y of g.get(x)[k]) if (!out.has(y)) { out.add(y); walk(y, k); } };
  walk(id, "parents");
  walk(id, "children");
  g.get(id).partners.forEach((x) => out.add(x));
  return out;
}

function panel() {
  const box = $("panel"), p = app.open && app.g.get(app.open);
  document.body.classList.toggle("reading", !!p);
  if (!p) { box.hidden = true; box.replaceChildren(); app.scene?.focus(null); inset(); return; }
  if (p.tree !== app.tree) { app.tree = p.tree; draw(); return; }
  const same = box.dataset.id === p.id, at = same ? box.scrollTop : 0, typing = same && box.contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.value;
  // Someone else's change mustn't wipe what's being typed.
  if (!typing) { box.replaceChildren(...renderPerson(app, p)); box.dataset.id = p.id; box.scrollTop = at; }
  box.hidden = false;
  inset();
  app.scene?.focus(p.id, lineage(p.id));
}
const narrow = matchMedia("(max-width: 760px)");
function inset() {
  const open = !$("panel").hidden;
  app.scene?.setInset(narrow.matches ? { right: 0, bottom: open ? innerHeight * 0.56 : 60, top: 60 } : { right: open ? $("panel").offsetWidth + 24 : 0, bottom: 70, top: 64 });
}
narrow.addEventListener("change", inset);

// ---------- years ----------
function setYear(y) {
  const now = y >= life[1];
  app.scene?.setYear(now ? 9999 : y);
  $("time-year").textContent = now ? "Today" : y;
  $("time-range").style.setProperty("--at", `${((y - life[0]) / Math.max(1, life[1] - life[0])) * 100}%`);
}
let playing = 0;
function play(on) {
  cancelAnimationFrame(playing);
  playing = 0;
  $("time-play").replaceChildren(icon(on ? "pause" : "play"));
  if (!on) return;
  app.go("");
  app.scene?.home();
  const r = $("time-range"), from = Number(r.value) >= life[1] ? life[0] : Number(r.value), start = performance.now(), span = Math.max(6000, Math.min(20000, (life[1] - from) * 130));
  const tick = (t) => {
    const u = Math.min(1, (t - start) / span), y = from + (life[1] - from) * u;
    r.value = Math.round(y);
    setYear(u === 1 ? life[1] : Math.round(y));
    if (u < 1) playing = requestAnimationFrame(tick); else play(false);
  };
  playing = requestAnimationFrame(tick);
}
$("time-play").addEventListener("click", () => play(!playing));
$("time-range").addEventListener("input", () => { play(false); setYear(Number($("time-range").value)); });

// ---------- finding ----------
function findSheet() {
  const d = $("sheet"), list = el("div", { class: "people-list" }), input = el("input", { type: "search", placeholder: "A name, a place, “grandmother”…", "aria-label": "Find someone", oninput: fill, onkeydown: (e) => { if (e.key === "Enter") list.querySelector("button")?.click(); } });
  function fill() {
    const q = input.value.trim().toLowerCase(), mine = app.g.list().filter((p) => p.name);
    const score = (p) => (!q ? 1 : p.name.toLowerCase().includes(q) ? 3 : Math.max(nameMatch({ name: q }, p) * 2.5, app.kin(p.id).includes(q) ? 2 : 0, `${p.place || ""} ${placeText(p.home)} ${p.work || ""} ${p.aka || ""}`.toLowerCase().includes(q) ? 1.5 : 0));
    const found = mine.map((p) => [score(p) + (p.tree === app.tree ? 0.1 : 0), p]).filter(([s]) => s > 0.5).sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).slice(0, 80);
    list.replaceChildren(...(found.length ? found.map(([, p]) => personRow(app, p, () => { d.close(); app.go(`p/${p.id}`); }, p.tree === app.tree ? "" : app.g.trees.find((t) => t.id === p.tree)?.name)) : [el("p", { class: "quiet", text: "Nobody by that name yet." })]));
  }
  d.replaceChildren(el("header", {}, el("h2", { text: "Find someone" }), button(icon("close"), () => d.close(), "round", { "aria-label": "Close" })), input, list);
  fill();
  d.showModal();
  input.focus();
}

// ---------- moving around ----------
function route() {
  const [, kind, id] = location.hash.match(/^#\/(p|talk|map)(?:\/([a-z0-9]{1,40}))?$/) || [];
  const p = id && kind !== "map" && app.g.get(id);
  closeTalk();
  closeMap();
  app.open = p && app.me ? p.id : null;
  if (p && app.me && app.tree !== p.tree) { app.tree = p.tree; draw(); } else if (app.me) panel();
  if (kind === "talk" && p && app.me) openTalk(app, p);
  if (kind === "map" && app.me) openMap(app, id && app.g.get(id)?.id);
}
addEventListener("hashchange", route);

// The arrows walk the tree: up to a parent, down to a child, sideways.
addEventListener("keydown", (e) => {
  if (!app.open || $("sheet").open || !$("talk").hidden || !$("map").hidden || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  const p = app.g.get(app.open), next = { ArrowUp: p.parents, ArrowDown: p.children, ArrowRight: [...p.partners, ...app.g.siblings(p.id)], ArrowLeft: [...app.g.siblings(p.id)].reverse() }[e.key];
  if (next?.length) { e.preventDefault(); app.go(`p/${next[0]}`); }
  if (e.key === "Escape") app.go("");
});

$("tell").append(icon("plus"), el("span", { text: "Add family" }));
$("find").append(icon("search"));
$("home").append(icon("home"));
$("world").append(icon("globe"));
$("time-play").append(icon("play"));
$("tree-menu").append(icon("chevron"));
$("tell").addEventListener("click", () => tellSheet(app));
$("find").addEventListener("click", findSheet);
$("world").addEventListener("click", () => app.go("map"));
$("home").addEventListener("click", () => { app.go(""); app.scene?.home(); });
$("tree-menu").addEventListener("click", () => treeSheet(app, suggestions(app.g, app.tree), (s) => joinSheet(app, s)));
$("sheet").addEventListener("click", (e) => { if (e.target === $("sheet") && !$("sheet").dataset.keep) $("sheet").close(); });
document.addEventListener("hearth:theme", (e) => app.scene?.setDark(e.detail.theme === "dark"));

// ---------- starting ----------
(async () => {
  const opened = app.refresh().catch((e) => toast(`Couldn't open the family: ${e.message}`, 10000));
  voices().then((v) => { app.voice = v; if (app.open) panel(); });
  try {
    await Promise.all([document.fonts.load("600 20px Fraunces"), document.fonts.load("500 14px Inter")]).catch(() => {});
    const { createScene } = await import("./js/scene.js");
    app.scene = await createScene($("sky"), { onPick: (id) => app.go(id ? `p/${id}` : ""), onHover: () => {} });
    app.scene.setDark(document.documentElement.dataset.theme === "dark");
  } catch (e) {
    console.error(e);
    document.body.classList.add("flat");
    toast("This device can't draw the tree in 3D. Everyone is still here under Find.", 9000);
  }
  await opened;
  document.body.classList.remove("opening");
  draw();
  route();
  const look = () => { if (!document.hidden) app.refresh().catch(() => {}); };
  setInterval(look, 25000);
  document.addEventListener("visibilitychange", look);
})();
