// Redline: menus, the main loop, and everything between choosing a car and
// crossing the line.

import { Gfx, QUALITY } from "./js/gfx/gfx.js";
import { Garage } from "./js/gfx/garage.js";
import { carGeo } from "./js/gfx/carview.js";
import { Stage, VIEWS } from "./js/stage.js";
import { Sound } from "./js/audio/sound.js";
import { Music } from "./js/audio/music.js";
import { SONGS } from "./js/audio/songs.js";
import { Input } from "./js/input.js";
import { Hud, clock } from "./js/hud.js";
import { Online } from "./js/net.js";
import { Race, rivals, Recorder, Ghost, restoreDamage, DRAG_STRIP } from "./js/core/race.js";
import { ASSISTS } from "./js/core/physics.js";
import { CARS, CAR, TIERS, PAINTS, rating } from "./js/core/cars.js";
import { PLACES, PLACE } from "./js/core/places.js";
import { profile } from "../js/rooms.js";

const $ = (s, r = document) => r.querySelector(s), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ui = $("#ui"), canvas = $("#view");

// A small element builder: h("button.big", { onclick }, "Go").
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split("."), e = document.createElement(name || "div"); if (cls.length) e.className = cls.join(" ");
  for (const [k, v] of Object.entries(props || {})) { if (v === undefined || v === null || v === false) continue; if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "style") e.style.cssText = v; else if (k in e && k !== "list") e[k] = v; else e.setAttribute(k, v); }
  e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false)); return e;
}
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem("racing." + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("racing." + k, JSON.stringify(v)); } catch { /* full: carry on without saving */ } } };

const phone = matchMedia("(pointer: coarse)").matches;
const quietCamera = matchMedia("(prefers-reduced-motion: reduce)").matches;
const set = { quality: phone ? (Math.min(screen.width, screen.height) < 600 ? "low" : "medium") : "high", units: "km", assist: "easy", manual: false, sfx: 0.9, music: 0.6, sens: 0.85, autoGas: false, camera: "chase", motion: quietCamera ? 0 : 0.4, names: true, handling: false, ...store.get("settings", {}) };
if (!VIEWS.includes(set.camera)) set.camera = "chase";
if (!Object.hasOwn(ASSISTS, set.assist)) set.assist = "easy";
const CAMERA_LABEL = { chase: "Chase", far: "Wide chase", cockpit: "Cockpit", bonnet: "Bonnet", bumper: "Bumper" };
const save = () => store.set("settings", set);
const pick = { car: "gt3", paint: {}, track: "bigsur", laps: 0, rivals: 5, skill: 1, ...store.get("pick", {}) };
if (!CAR[pick.car]) pick.car = "gt3"; if (!PLACE[pick.track]) pick.track = "bigsur";
const savePick = () => store.set("pick", pick);
const paintOf = (id) => pick.paint[id] || CAR[id].paint;
const SKILL = [["Relaxed", 0.4], ["Keen", 0.72], ["Fast", 0.95], ["Relentless", 1.12]];
const km = (kmh) => (set.units === "mph" ? `${Math.round(kmh / 1.609)} mph` : `${kmh} km/h`);

let gfx, sound, music, garage, stage, input, hud, net = null, screen_ = "", tick = null;

// ---- starting up ----

async function boot() {
  try { gfx = new Gfx(canvas, set.quality); } catch { ui.append(h("p.fatal", null, "Redline needs WebGL 2, which this browser doesn't have turned on.")); return; }
  sound = new Sound(); sound.volume(set.sfx, set.music * 0.8); music = new Music(sound);
  input = new Input(document.body, set); hud = new Hud(document.body, set); stage = new Stage(gfx, sound, input); stage.view = set.camera; stage.motion = set.motion; garage = new Garage(gfx);
  // Browsers only allow sound after a touch or a key.
  const wake = () => { sound.resume(); if (screen_ !== "race" && screen_ !== "load") music.play("garage"); }; for (const e of ["pointerdown", "keydown"]) addEventListener(e, wake, { capture: true });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { if (game && !net) pause(true); if (!net) sound.ctx.suspend(); } else sound.resume(); });
  wire(); await garage.init();
  const m = location.hash.match(/^#room\/(\w{4})/i); if (m) { await home(); together(m[1]); } else home();
  let last = performance.now(); const loop = (t) => { requestAnimationFrame(loop); const dt = Math.min(0.1, (t - last) / 1000); last = t; try { tick?.(dt); } catch (e) { console.error(e); tick = null; oops(e); } }; requestAnimationFrame(loop);
}
function oops(e) { ui.replaceChildren(h("div.sheet", null, h("h2", null, "That didn't work"), h("p", null, String(e.message || e)), h("button.go", { onclick: () => location.reload() }, "Start again"))); }
function show(name, ...kids) { screen_ = name; ui.dataset.screen = name; ui.replaceChildren(...kids); }
const beep = (n = "tick", v = 0.5) => sound.play(n, v);
function toast(t) { const e = h("div.toast", null, t); document.body.append(e); setTimeout(() => e.remove(), 3200); }

// ---- the garage ----

let dragging = null;
canvas.addEventListener("pointerdown", (e) => { if (screen_ === "home" || (game && game.paused)) { dragging = [e.clientX, e.clientY]; garage.drag = true; } });
addEventListener("pointermove", (e) => { if (!dragging) return; const dx = e.clientX - dragging[0], dy = e.clientY - dragging[1]; dragging = [e.clientX, e.clientY]; const o = game?.paused ? game.orbit : garage; o.yaw -= dx * 0.008; o.pitch = clamp(o.pitch + dy * 0.005, 0.02, 0.9); });
addEventListener("pointerup", () => { dragging = null; if (garage) garage.drag = false; });
canvas.addEventListener("wheel", (e) => { const o = game?.paused ? game.orbit : garage; if (o && (screen_ === "home" || game?.paused)) o.dist = clamp(o.dist * (1 + e.deltaY * 0.001), 3.6, 11); }, { passive: true });

let revving = 0, rpm = 900;
function garageTick(dt) {
  const c = CAR[pick.car], red = c.red; garage.frame(dt, revving > 0);
  if (revving > 0 || rpm > 1000) { const want = revving === 1 ? red * 0.97 : 850; rpm += (want - rpm) * (1 - Math.exp(-dt * (revving === 1 ? 3.4 : 2.1))); sound.rev(c, rpm, revving === 1 ? 1 : 0, 0.5); if (revving !== 1 && rpm < 1000) { sound.rev(c, 850, 0, 0); revving = 0; } }
}
async function toGarage() { stage.wipe(); hud.hide(); input.show(false); document.body.classList.remove("driving"); garage.enter(); tick = garageTick; music.play("garage"); garage.off = innerWidth > 900 ? -0.015 : 0; garage.offY = innerWidth > 900 ? 0.09 : -0.12; await garage.show(pick.car, paintOf(pick.car)); }

async function home(back) {
  // back: what "Done" does when choosing a car for a room.
  const c = CAR[pick.car], p = profile.get();
  const bar = (label, v, text) => h("div.stat", null, h("span", null, label), h("i", { style: `--v:${clamp(v, 0.03, 1)}` }), h("b", null, text));
  const strip = h("div.strip", null, TIERS.map((t) => h("section", null, h("h3", null, t), h("div", null, CARS.filter((x) => x.tier === t).map((x) => h("button.car" + (x.id === pick.car ? ".on" : ""), { onclick: () => { pick.car = x.id; savePick(); beep("pick"); revving = 0; home(back); }, title: `${x.maker} ${x.name}` }, h("img", { src: `assets/thumb/car-${x.id}.webp`, alt: "", loading: "lazy", width: 160, height: 90 }), h("span", null, x.name)))))));
  const rev = h("button.ghost", { onpointerdown: (e) => { sound.resume(); e.currentTarget.setPointerCapture?.(e.pointerId); revving = 1; }, onpointerup: () => { revving = 2; }, onpointercancel: () => { revving = 2; }, onkeydown: (e) => { if (e.code === "Space" || e.code === "Enter") { revving = 1; e.preventDefault(); } }, onkeyup: () => { revving = 2; } }, "Hold to rev");
  const old = $(".strip")?.scrollLeft;
  show("home",
    h("header.top", null, h("a.back", { href: "../" }, "← Game Room"), h("div.logo", null, "Redline"), h("div.grow"), h("button.ghost", { onclick: () => settings() }, "Settings"), h("button.ghost", { onclick: credits }, "Credits")),
    h("div.info", null,
      h("p.maker", null, `${c.maker} · ${c.year} · ${c.from}`), h("h1", null, c.name), h("p.eng", null, `${c.engine}, ${{ rwd: "rear", fwd: "front", awd: "all" }[c.drive]}-wheel drive`),
      bar("Power", c.kw / 865, `${Math.round(c.kw * 1.341)} hp`), bar("Top speed", c.vmax / 447, km(c.vmax)), bar("Grip", (c.mu - 0.7) / 0.66 * 0.8 + c.df / 1.5 * 0.2, { true: "Slick", false: "Road" }[c.mu > 1.25]), bar("Weight", c.kg / 2000, `${c.kg - 75} kg`),
      h("div.row", null, h("span.rate", null, h("b", null, rating(c)), " rating"), rev),
      c.paint ? h("div.paints", { role: "group", "aria-label": "Paint" }, [["Factory", c.paint], ...PAINTS.filter(([, x]) => x !== c.paint)].map(([n, x]) => h("button" + (paintOf(c.id) === x ? ".on" : ""), { style: `--c:${x}`, title: n, "aria-label": n, onclick: (e) => { pick.paint[c.id] = x; savePick(); beep(); garage.v?.recolour(x); for (const b of e.currentTarget.parentNode.children) b.classList.toggle("on", b === e.currentTarget); } }))) : h("p.note", null, "This one keeps its original livery.")),
    back ? h("nav.modes", null, h("button.go", { onclick: back }, "Take this car")) : h("nav.modes", null,
      h("button.go", { onclick: () => tracks("race") }, h("b", null, "Race"), h("span", null, "Against computer drivers")), h("button", { onclick: () => tracks("trial") }, h("b", null, "Time trial"), h("span", null, "You, the clock and your ghost")),
      h("button", { onclick: () => tracks("free") }, h("b", null, "Explore"), h("span", null, "Drive anywhere")),
      h("button", { onclick: () => solo("drag") }, h("b", null, "Drag run"), h("span", null, "Timed quarter-mile")),
      h("button", { onclick: () => together() }, h("b", null, "Race together"), h("span", null, "Everyone on the home network"))),
    strip);
  if (old !== undefined) strip.scrollLeft = old; const on = $(".car.on", strip); if (on && (old === undefined || on.offsetLeft < strip.scrollLeft || on.offsetLeft > strip.scrollLeft + strip.clientWidth - 150)) strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + 80;
  if (tick !== garageTick) await toGarage(); else await garage.show(pick.car, paintOf(pick.car));
}

// ---- choosing where ----

const T_LEN = { nordschleife: 20.8, monaco: 3.3, stelvio: 7.6, bigsur: 9.9, jais: 8.8, haruna: 9.4, lofoten: 5.3, kolli: 7.2 }, CLIMB = { nordschleife: "289 m of climb and fall", monaco: "Harbour to casino and back", stelvio: "624 m up", bigsur: "Rolling cliffs", jais: "498 m up", haruna: "449 m down", lofoten: "Sea level", kolli: "363 m up" };
const LOOPS = { nordschleife: 1, monaco: 1 };
const ghostKey = (track, car) => `ghost.${track}.${car}`;

function savedGhost(track, car) {
  const data = store.get(ghostKey(track, car), null);
  if (data?.car !== car || !Number.isFinite(data.time) || data.time <= 0) return null;
  try {
    const ghost = new Ghost(data);
    return Number.isInteger(ghost.n) && ghost.n >= 2 ? ghost : null;
  } catch { return null; }
}

async function loadRecord(race, track) {
  const car = race.me.car;
  if (race.mode === "race") race.record = store.get("best", {})[`${track}:${car}`] || 0;
  if (race.mode !== "trial") return;
  race.ghost = savedGhost(track, car);
  race.record = race.ghost?.time || 0;
  if (race.ghost) await stage.ghost(race.ghost).catch((e) => console.warn("Couldn't show the ghost", e));
}

function chips(list, val, fn) { return h("div.chips", { role: "group" }, list.map(([n, v]) => h("button" + (v === val ? ".on" : ""), { type: "button", "aria-pressed": v === val, onclick: (e) => { for (const b of e.currentTarget.parentNode.children) { const o = b === e.currentTarget; b.classList.toggle("on", o); b.setAttribute("aria-pressed", o); } beep(); fn(v); } }, n))); }
function cards(cur, fn) { return h("div.cards", null, PLACES.map((p) => h("button.card" + (p.id === cur ? ".on" : ""), { onclick: (e) => { for (const b of e.currentTarget.parentNode.children) b.classList.toggle("on", b === e.currentTarget); beep("pick"); fn(p.id); } }, h("img", { src: `assets/thumb/track-${p.id}.jpg`, alt: "", loading: "lazy" }), h("div", null, h("span.where", null, `${p.flag} ${p.place}`), h("b", null, p.name), h("span", null, `${T_LEN[p.id]} km · ${CLIMB[p.id]}`))))); }
const field = (l, c) => h("div.field", null, h("label", null, l), c);

const HANDLING = [["Easy arcade", "easy"], ["Sport", "sport"], ["Pro", "pro"]];
const HANDLING_HELP = {
  easy: "Brakes for bends and helps you stay on line as you steer. You control the direction.",
  sport: "Some traction and stability help. You brake for corners.",
  pro: "No traction control, ABS, or automatic braking.",
};

function handlingChoices() {
  const detail = h("p.note", null, HANDLING_HELP[set.assist]);
  const buttons = chips(HANDLING, set.assist, (value) => {
    set.assist = value;
    detail.textContent = HANDLING_HELP[value];
    save();
    if (game) {
      game.cfg.assist = game.race.cfg.assist = value;
      game.race.me.c.A = ASSISTS[value];
      input.resetSteering();
    }
  });
  buttons.setAttribute("aria-label", "Handling");
  return field("Handling", h("div", null, buttons, detail));
}


function tracks(mode) {
  const blurb = h("p.blurb"), opts = h("div.opts");
  const best = () => mode === "trial" ? savedGhost(pick.track, pick.car)?.time : mode === "race" ? store.get("best", {})[`${pick.track}:${pick.car}`] : 0;
  const draw = () => { const p = PLACE[pick.track], b = best(); blurb.textContent = p.blurb + ` ${p.when}. ${p.surface}.` + (b ? ` Your best here in this car: ${clock(b)}.` : ""); opts.replaceChildren(...[mode === "race" && LOOPS[p.id] ? field("Laps", chips((p.id === "monaco" ? [1, 3, 5, 10] : [1, 2, 3]).map((n) => [String(n), n]), pick.laps = (p.id === "monaco" ? [1, 3, 5, 10] : [1, 2, 3]).includes(pick.laps) ? pick.laps : p.laps, (v) => { pick.laps = v; })) : null, mode === "race" ? field("Rivals", chips([1, 3, 5, 7].map((n) => [String(n), n]), pick.rivals, (v) => { pick.rivals = v; })) : null, mode === "race" ? field("They drive", chips(SKILL.map(([n], i) => [n, i]), pick.skill, (v) => { pick.skill = v; })) : null, handlingChoices(), field("Gears", chips([["Automatic", false], ["Manual", true]], set.manual, (v) => { set.manual = v; save(); }))].filter(Boolean)); };
  draw();
  show("tracks", h("header.top", null, h("button.back", { onclick: () => home() }, "← Garage"), h("h2", null, { race: "Where to?", trial: "Time trial", free: "Explore" }[mode]), h("div.grow"), h("span.with", null, `In the ${CAR[pick.car].maker} ${CAR[pick.car].name}`)), h("div.body", null, cards(pick.track, (id) => { pick.track = id; savePick(); draw(); }), h("aside", null, blurb, opts, h("button.go", { onclick: () => { savePick(); solo(mode); } }, { race: "Start race", trial: "Start the clock", free: "Drive" }[mode]))));
}

// ---- driving ----

let game = null;
function loading(place) { const s = h("p.step", null, "Loading"); show("load", h("img.bg", { src: `assets/thumb/track-${place.id}.jpg`, alt: "" }), h("div.lcard", null, h("span.where", null, `${place.flag} ${place.place} · ${place.when}`), h("h1", null, place.name), h("p", null, place.blurb), h("div.bar"), s, h("p.song", null, `♪ ${SONGS[place.id].name}`))); return (t) => { s.textContent = t; return new Promise((r) => setTimeout(r, 0)); }; }
function near(cars) { const r = cars.reduce((a, c) => a + rating(CAR[c]), 0) / cars.length; return CARS.slice().sort((a, b) => Math.abs(rating(a) - r) - Math.abs(rating(b) - r)).slice(0, 5).map((c) => c.id); }
const paintFor = (car, roll) => (CAR[car].paint ? PAINTS[Math.floor(roll * PAINTS.length)][1] : null);

async function solo(mode) {
  const p = PLACE[mode === "drag" ? DRAG_STRIP.track : pick.track], seed = Math.floor(Math.random() * 1e9), me = { id: "me", name: profile.get()?.name || "You", car: pick.car, paint: paintOf(pick.car), kind: "me" };
  const others = mode === "race" ? rivals(pick.rivals, near([pick.car]), seed).map((r, i) => ({ id: "b" + i, name: r.name, car: r.car, paint: paintFor(r.car, r.roll), kind: "bot", bot: true })) : [];
  const run = await drive(p, { mode, laps: mode === "race" ? pick.laps || p.laps || 1 : 999, skill: SKILL[pick.skill][1], assist: set.assist, manual: set.manual, seed }, [...others, me]);
  if (run && mode !== "free") setTimeout(() => game === run && run.race.countdown(3.6), 900);
}

async function drive(place, cfg, grid) {
  const token = (drive.n = (drive.n || 0) + 1);
  const say = loading(place); music.halt(); sound.rev(CAR[pick.car], 800, 0, 0); revving = 0; rpm = 850; tick = null; garage.hide(); await say("Loading");
  try {
    if (token !== drive.n) return;
    const T = await stage.load(place.id, say, undefined, cfg.mode === "drag" ? DRAG_STRIP : null);
    const geo = await stage.geo(grid.map((g) => g.car));
    if (token !== drive.n) return;
    const race = new Race(T, cfg, grid, geo);
    await stage.enter(race, say);
    if (token !== drive.n) return;
    await loadRecord(race, place.id);
    if (token !== drive.n) return;
    game = { race, place, cfg, paused: false, orbit: { yaw: 0.8, pitch: 0.2, dist: 6.5 }, tv: 0, rec: new Recorder(), t0: performance.now() };
    show("race"); document.body.classList.add("driving"); hud.start(T, race); input.show(true); tick = driveTick; music.play(place.id); music.intensity(0.2); hint();
    history.replaceState(null, "", net ? `#room/${net.code}` : location.pathname);
    return game;
  } catch (e) { if (token !== drive.n) return; console.error(e); game = null; if (net) net.end(); toast(`Couldn't load ${place.name}: ${e.message}`); net ? lobby() : home(); }
}
function hint() { const k = input.kind, t = k === "touch" ? "Slide the left pad to steer" : k === "pad" ? "Triggers to drive · D-pad left shifts direction · Y view" : "Arrows or WASD to drive · G shifts direction · C view · Esc pause"; hud.D.hint.textContent = t; hud.D.hint.className = "h-hint on"; setTimeout(() => { hud.D.hint.className = "h-hint"; }, 7000); }

function wire() {
  const live = (f) => () => { if (game && !game.paused) f(); };
  input.on.cam = live(() => { if (game.tv) return; set.camera = stage.cycle(); save(); hud.say(CAMERA_LABEL[set.camera], 900, "small"); });
  input.on.direction = live(() => {
    const race = game.race, car = race.me.c;
    if (race.phase !== "go" || race.me.done) return;
    if (car.selectReverse(car.gear > 0)) hud.say(car.gear < 0 ? "Reverse" : "Drive", 1100, "small");
    else hud.say("Brake to a stop before shifting direction", 1500, "small");
  });
  hud.D.shift.addEventListener("click", () => input.fire("direction"));
  input.on.reset = live(() => { const R = game.race; if (R.phase !== "go" || R.me.done) return; R.reset(R.me); stage.cut = true; });
  input.on.up = live(() => game.race.me.c.changeGear(1)); input.on.down = live(() => game.race.me.c.changeGear(-1));
  input.on.lights = live(() => stage.setLights(!stage.lights)); input.on.horn = live(() => { const me = game.race.me; sound.horn(me.c.S); net?.send({ t: "horn", id: me.id }); });
  input.on.music = () => { set.music = set.music > 0 ? 0 : 0.6; save(); sound.volume(set.sfx, set.music * 0.8); };
  input.on.pause = () => { const dialog = $(".over"); if (dialog) dialog.close?.(); else pause(); };
  input.on.board = () => {};
  // Escape closes a dialog first, or toggles the driving menu once.
  addEventListener("keydown", (e) => {
    if (e.code !== "Escape" || e.repeat || e.defaultPrevented) return;
    if (!game && !$(".over")) return;
    input.fire("pause");
    e.preventDefault();
  });
}

function driveTick(dt) {
  const G = game, R = G.race, me = R.me, c = me.c;
  const pad = input.gamepad();
  input.pollPause(pad);
  if (G.paused && !net) { stage.frame(dt, { paused: true, orbit: G.orbit }); return; }
  if (!me.done && !G.paused) input.read(dt, c, pad);
  else if (!me.done) {
    c.in.steer = c.in.gas = c.in.hand = 0;
    c.in.brake = net ? 0.3 : 0;
    c.in.arcade = false;
  }
  if (net) netTick(dt); R.update(dt, net ? R.t : undefined);
  for (const e of R.events) event(e); R.events.length = 0; if (!game) return;
  if (R.phase === "go" && !me.done) {
    if (R.mode === "trial") G.rec.add(R.t - me.lapT, c);
    if (c.upside > 1.6 || c.wetT > 1.4 || c.broken) { hud.say(c.wetT > 1 ? "Back on dry land" : "Back on your wheels", 1500, "small"); R.reset(me); stage.cut = true; }
    if (R.wrong > 1.4 && !G.wrong) { G.wrong = 1; hud.say("Wrong way", 1600, "warn"); } else if (!R.wrong) G.wrong = 0;
    const out = R.T.outside(c.p[0], c.p[2]); if (out > 0) { if (!G.out) hud.say("That's as far as it goes. Turn back.", 2600, "warn"); G.out = 1; if (out > 130) { R.reset(me); stage.cut = true; } } else G.out = 0;
  }
  stage.frame(dt, { tv: !!me.done || (R.phase === "wait" && !net && false) || G.tv, paused: false }); hud.update(dt, gfx.cam, input.steerRequest, stage.inCockpit);
  if ((G.mt = (G.mt || 0) + dt) > 0.5) { G.mt = 0; music.intensity(stakes(R)); }
}

// How much is happening, for the music.
function stakes(R) {
  const me = R.me, sp = clamp(me.c.speed / 62, 0, 1); if (R.phase !== "go") return 0.2; if (me.done) return 0.5; if (R.mode === "free") return 0.1 + sp * 0.6;
  let v = 0.25 + sp * 0.3; for (const e of R.all) if (e !== me && !e.off && Math.abs(R.gap(me, e)) < 1.4) { v += 0.25; break; } const left = 1 - me.prog / R.total; if (R.mode === "race" && left < (R.cfg.laps > 1 ? 1 / R.cfg.laps : 0.22)) { v += 0.3; if (!game.surged) { game.surged = 1; music.surge(); if (R.cfg.laps > 1) hud.say("Final lap", 2000); } } if (R.mode === "race" && me.pos === 1 && R.all.length > 1) v += 0.1; return clamp(v, 0, 1);
}

function event(e) {
  const R = game.race, me = R.me;
  if (e.type === "beep") { hud.count(String(e.n)); sound.play("beep", 0.8); }
  else if (e.type === "go") { hud.count("GO"); sound.play("go", 0.8); music.surge(); if (R.mode === "trial") game.rec = new Recorder(); }
  else if (e.type === "cut") hud.say("Shortcut: put back where you left the road", 2400, "warn");
  else if (e.type === "reset" && e.e === me) {
    if (input.fullAssist) input.resetSteering();
    sound.play("whoosh", 0.4);
  }
  else if (e.type === "lap" && e.e === me) {
    const track = game.place.id;
    if (R.mode === "trial") {
      const old = Math.min(savedGhost(track, me.car)?.time || Infinity, R.record || Infinity);
      const record = e.t > 0 && e.t < old;
      if (record) {
        game.rec.add(e.t, me.c);
        const data = game.rec.code(e.t, me.car, me.paint);
        store.set(ghostKey(track, me.car), data);
        R.record = e.t;
        if (R.T.loop) {
          R.ghost = new Ghost(data);
          if (!stage.ghostV) stage.ghost(R.ghost).catch((err) => console.warn("Couldn't show the ghost", err));
        }
      }
      game.rec = new Recorder();
      const improvement = Number.isFinite(old) ? `  ${(e.t - old).toFixed(3)}` : "  First time set";
      hud.say(clock(e.t) + (record ? improvement : ""), 3600, record ? "gold" : "");
    } else {
      const all = store.get("best", {}), key = `${track}:${me.car}`, old = all[key];
      const record = !old || e.t < old;
      if (record) { all[key] = e.t; store.set("best", all); R.record = e.t; }
      if (!e.finished) hud.say(clock(e.t) + (record ? "  Your best" : ""), 2400, record ? "gold" : "");
    }
    sound.play("lap", 0.6);
  } else if (e.type === "finish") {
    if (net && !e.e.c.remote) net.finished(e.e);
    if (e.e === me) { R.rank(); music.surge(); hud.say(R.strip ? `${clock(e.t)} · ${km(Math.round(me.trapSpeed * 3.6))}` : R.mode === "trial" ? "Finished" : me.pos === 1 && R.all.length > 1 ? "You won" : `Finished ${["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"][me.pos] || me.pos}`, 3600, me.pos === 1 ? "gold" : ""); stage.cut = true; const g = game; setTimeout(() => { if (game === g) results(); }, R.strip ? 2000 : 3800); }
  }
}

const again = () => { const g = game; if (!g) return; closePause(); $(".results")?.remove(); const S = stage, R = g.race; const grid = R.all.map(({ id, name, car, paint, kind, bot }) => ({ id, name, car, paint, kind, bot })); (async () => { const geo = await S.geo(grid.map((x) => x.car)), race = new Race(S.T, g.cfg, grid, geo); tick = null; await S.enter(race); await loadRecord(race, g.place.id); if (game !== g) return; game = { ...g, race, paused: false, surged: 0, rec: new Recorder() }; hud.start(S.T, race); input.show(true); sound.volume(set.sfx, set.music * 0.8); tick = driveTick; if (g.cfg.mode !== "free") setTimeout(() => game?.race === race && race.countdown(3.2), 400); })().catch(oops); };

function quit(to) { game = null; closePause(); $(".results")?.remove(); drive.n = (drive.n || 0) + 1; music.halt(); (to || home)(); }

function closePause() { $(".pause")?.remove(); if (game) game.paused = false; }
function pause(v = !game?.paused) {
  const G = game; if (!G || (v && $(".results"))) return; if (!v) { closePause(); input.show(true); sound.volume(set.sfx, set.music * 0.8); return; }
  if (G.paused) return; G.paused = true; input.show(false); input.active = true; if (!net) sound.volume(0, set.music * 0.25); const R = G.race;
  const end = net?.lead ? h("button", { onclick: () => net?.returnToLobby() }, R.mode === "free" ? "Return everyone to the lobby" : "End race for everyone") : null;
  ui.append(h("div.pause", null, h("h2", null, net ? "Menu" : "Paused"), h("p", null, net ? "The others are still going." : `${G.place.name}. Drag to look around the car.`), h("button.go", { onclick: () => pause(false) }, "Keep driving"), !net && !R.strip && R.mode !== "free" ? h("button", { onclick: again }, "Start over") : null, h("button", { onclick: () => { R.reset(R.me); stage.cut = true; pause(false); } }, R.strip ? "Restart run" : "Back to the road"), h("button", { onclick: () => settings() }, "Settings"), end, h("button", { onclick: () => (net ? leaveRoom() : quit()) }, net ? "Leave the room" : "Back to the garage")));
}

function results() {
  const G = game, R = G.race, me = R.me; $(".results")?.remove(); input.show(false);
  const table = h("ol.table"), draw = () => { R.rank(); const lead = R.order[0]; table.replaceChildren(...R.order.filter((e) => !e.off || e.done).map((e) => h("li" + (e === me ? ".me" : ""), null, h("b", null, String(e.pos)), h("span", null, e.name), h("i", null, `${CAR[e.car].maker} ${CAR[e.car].name}`), h("em", null, e.done ? (e === lead ? clock(e.done) : `+${(e.done - lead.done).toFixed(3)}`) : "still driving")))); };
  const old = R.record;
  if (R.strip) {
    const result = h("div.results", null, h("h1", null, clock(me.done)), h("p", null, `Quarter-mile · Finish speed ${km(Math.round(me.trapSpeed * 3.6))}`), h("div.row", null, h("button.go", { onclick: again }, "Run again"), h("button", { onclick: () => quit() }, "Garage")));
    ui.append(result); $(".go", result)?.focus();
    return;
  }
  const s = h("div.results", null, h("h1", null, R.mode === "trial" ? clock(me.done) : me.pos === 1 && R.all.length > 1 ? "Victory" : `P${me.pos}`), h("p", null, `${G.place.name} · best ${clock(old || me.best)} · top speed ${km(Math.round(me.top * 3.6))}`), R.mode === "race" ? table : null, net ? h("p.wait", null, "Waiting for the others to finish…") : h("div.row", null, h("button.go", { onclick: again }, R.mode === "trial" ? "Go again" : "Race again"), h("button", { onclick: () => quit(() => { toGarage(); tracks(R.mode); }) }, "Somewhere else"), h("button", { onclick: () => quit() }, "Garage")));
  if (R.mode === "race") { draw(); const t = setInterval(() => (s.isConnected ? draw() : clearInterval(t)), 500); } ui.append(s); $(".go", s)?.focus();
}

// ---- together ----

async function together(code) {
  if (code) { return enterRoom((n) => n.join(code)); }
  const name = h("input", { maxLength: 16, value: profile.get()?.name || "", placeholder: "Your name", autocomplete: "nickname", "aria-label": "Your name" }), box = h("input.code", { maxLength: 4, placeholder: "Code", autocapitalize: "characters", autocomplete: "off", "aria-label": "Room code" }), list = h("div.rooms", null, h("p.note", null, "Looking for races on the network…")), err = h("p.err");
  const ok = () => { const n = name.value.trim(); if (!n) { err.textContent = "Tell everyone who you are first."; name.focus(); return false; } const p = profile.get(); if (p?.name !== n) profile.set({ avatar: p?.avatar || "🏎️", ...p, name: n }); return true; };
  show("join", h("header.top", null, h("button.back", { onclick: () => home() }, "← Garage"), h("h2", null, "Race together")), h("div.body.two", null, h("section", null, h("label", null, "Your name"), name, h("p.note", null, "Up to eight people, each on their own device, on the same home network. Computer drivers can fill the grid."), h("button.go", { onclick: () => ok() && enterRoom((n) => n.create({ track: pick.track, laps: PLACE[pick.track].laps || 1, bots: 3, skill: pick.skill, mode: "race", contact: true, cars: {} })) }, "Start a new room"), err), h("section", null, h("label", null, "Join a race"), list, h("div.row", null, box, h("button", { onclick: () => ok() && box.value.trim().length === 4 && enterRoom((n) => n.join(box.value)) }, "Join with code")))));
  const look = async () => { if (screen_ !== "join") return; try { const L = await Online.list(); list.replaceChildren(...(L.length ? L.map((r) => h("button.room", { onclick: () => ok() && enterRoom((n) => n.join(r.id)) }, h("b", null, r.id), h("span", null, r.players.filter((p) => p.online).map((p) => p.name).join(", ")), h("em", null, r.status === "racing" ? "Racing now" : `${r.players.length} of ${r.max}`))) : [h("p.note", null, "Nobody's racing yet. Start a room and it appears here on every device in the house.")])); } catch { list.replaceChildren(h("p.note", null, "Can't reach the house server. Racing together works when the game is opened from Hearth.")); } setTimeout(look, 2500); }; look();
}

async function enterRoom(go) {
  if (!profile.get()) { profile.set({ avatar: "🏎️", name: `Driver ${Math.floor(Math.random() * 90 + 10)}` }); }
  const n = new Online(); try { await go(n); } catch (e) { if (screen_ === "home") together(); setTimeout(() => { const x = $(".err"); if (x) x.textContent = e.message; else toast(e.message); }, 50); return; }
  net = n; n.on.change = roomChanged; n.on.gone = () => { net = null; toast("That room has closed."); quit(); };
  n.on.go = () => n.wantGo?.();
  n.on.car = (id, s, at, prog, lap) => { const e = game?.race.all.find((x) => x.id === id); if (!e || !e.c.remote) return; e.heard = performance.now(); e.off = false; e.c.hear(s, at); if (!e.done) { e.net = prog; } };
  n.on.fin = (id, t, best) => { const R = game?.race, e = R?.all.find((x) => x.id === id); if (e && !e.done) { e.done = t; e.best = best; R.rank(); if (e !== R.me) hud.say(`${e.name} finishes`, 1600, "small"); } };
  n.on.horn = (id) => { const e = game?.race.all.find((x) => x.id === id); if (!e) return; const p = gfx.cam.position, d = Math.hypot(e.c.p[0] - p.x, e.c.p[2] - p.z); if (d < 160) sound.horn(e.c.S, 0.25 / (1 + d / 22)); };
  n.on.left = (id) => { const e = game?.race.all.find((x) => x.id === id); if (e && !e.done) hud.say(`${e.name} dropped out`, 1800, "small"); };
  n.mutate((s) => { s.cars[n.me] = { car: pick.car, paint: paintOf(pick.car) }; return s; }); history.replaceState(null, "", `#room/${n.code}`);
  if (n.state.phase === "race" && n.state.grid?.some((g) => g.id === n.me)) startOnline(); else { if (tick !== garageTick) await toGarage(); lobby(); }
}
function leaveRoom() { const n = net; net = null; n?.leave(); history.replaceState(null, "", location.pathname); quit(); }

function roomChanged() {
  const s = net?.state; if (!s) return;
  if (s.phase === "race" && (!net.racing || net.racing.n !== s.n)) { if (s.grid.some((g) => g.id === net.me)) startOnline(); else if (screen_ === "lobby") lobby(); }
  else if (s.phase === "lobby" && net.racing) {
    const room = net;
    room.end();
    quit(async () => { await toGarage(); if (net === room && room.state.phase === "lobby") lobby(); });
  }
  else if (screen_ === "lobby") lobby();
}

async function startOnline() {
  const room = net;
  room.begin();
  const s = room.state, p = PLACE[s.track], lead = room.lead;
  const grid = s.grid.map((g) => ({ ...g, kind: g.id === room.me ? "me" : g.bot && lead ? "bot" : "net" }));
  const run = await drive(p, { mode: s.mode, laps: s.laps, skill: SKILL[s.skill][1], assist: set.assist, manual: set.manual, contact: s.contact, seed: s.seed, close: false }, grid);
  if (!run || game !== run || net !== room || room.racing?.n !== s.n) return;
  const race = run.race;
  race.phase = "wait";
  hud.say("Waiting for everyone to load", 60000, "small");
  run.loadedAt = performance.now();
  room.wantGo = () => {
    if (game !== run || run.started || room.startAt === undefined) return;
    hud.say("", 1);
    run.start = room.startAt;
    run.started = true;
    race.phase = "count";
    race.t = room.time - run.start;
    const me = race.me, position = room.resumeFrom;
    if (position?.s && race.t > 2) {
      const car = me.c, track = race.T;
      car.place(track.locate(position.s[0], position.s[2]).s, 0, 0);
      restoreDamage(car, position.s);
      track.locate(car.p[0], car.p[2], -1, car.loc);
      me.prog = position.prog;
      me.lap = position.lap;
      me.last = car.loc.s;
      me.ghost = 3;
    }
    for (const e of race.all) if (!e.c.remote) e.c.frozen = race.mode !== "free";
  };
  room.loaded();
  room.wantGo();
}

function netTick() {
  const G = game, R = G.race, t = performance.now();
  if (net.lead && net.startAt === undefined && (!net.waiting().length || t - G.loadedAt > 45000) && t - G.loadedAt > 1200) net.go(R.mode === "free" ? 0.5 : 4.4);
  if (!G.started) return;
  // Everyone's clock is the race clock; line ours up until the lights go out.
  if (R.t < 0.2) { G.base = net.time - G.start; if (Math.abs(G.base - R.t) > 0.004) R.t += (G.base - R.t) * (Math.abs(G.base - R.t) > 0.3 ? 1 : 0.1); G.local = t / 1000 - G.base; } else { G.local ??= t / 1000 - R.t; const d = t / 1000 - G.local - R.t; R.t += Math.abs(d) > 0.25 ? d : d * 0.05; }
  // The boss has gone: whoever's next takes the computer cars.
  if (net.lead && !G.boss) { if (net.startAt === undefined) net.startAt = G.local; if (net.startAt !== G.local && G.wasNot) net.startAt = G.local; for (const e of R.all) if (e.bot && e.c.remote) R.adopt(e); G.boss = true; } else if (!net.lead) { G.wasNot = true; G.boss = false; }
  for (const e of R.all) { if (!e.c.remote) continue; if (e.net !== undefined && Math.abs(e.prog - e.net) > 40) { e.prog = e.net; } if (!e.off && e.heard && t - e.heard > 9000) e.off = true; if (!e.heard && t - G.loadedAt > 60000) e.off = true; }
  net.share({ all: R.all, t: R.t });
  // Time to write it down?
  if (net.lead && R.mode === "race" && !G.posted) { const racing = R.all.filter((e) => !e.off && !e.done), people = racing.filter((e) => !e.bot), first = R.all.reduce((a, e) => (e.done ? Math.min(a, e.done) : a), 1e9); if ((!people.length && R.t - first > 4) || R.t - first > Math.max(60, first * 0.35)) { if ((G.wrap = (G.wrap || 0) + 1) > 240) { G.posted = true; R.rank(); net.results(R.order.map((e) => ({ id: e.id, name: e.name, car: e.car, bot: !!e.bot, time: e.done || 0, best: e.best || 0 }))); } } }
}

function lobby() {
  const s = net.state, P = net.room.players, lead = net.lead, me = net.me, p = PLACE[s.track], last = s.last, edit = (f) => net.mutate((x) => { f(x); return x; });
  const racing = s.phase === "race", available = P.filter((x) => x.id === me || x.online || net.peers.has(x.id)), waiting = available.filter((x) => x.id !== net.boss && !s.ready[x.id]), pts = Object.values(s.points || {}).sort((a, b) => b.pts - a.pts);
  const seat = (x) => { const c = s.cars[x.id] || {}, on = x.id === me || x.online || net.peers.has(x.id); return h("li" + (on ? "" : ".away"), null, c.car ? h("img", { src: `assets/thumb/car-${c.car}.webp`, alt: "", width: 96, height: 54 }) : h("div.blank"), h("div", null, h("b", null, x.name, x.id === me ? " (you)" : ""), h("span", null, c.car ? `${CAR[c.car].maker} ${CAR[c.car].name}` : "Choosing a car")), h("em" + (s.ready[x.id] || x.id === net.boss ? ".ok" : ""), null, !on ? "Away" : x.id === net.boss ? "Host" : s.ready[x.id] ? "Ready" : "Not ready"), lead && x.id !== me ? h("button.ghost", { onclick: () => import("../js/rooms.js").then(({ api }) => api.leave(net.code, x.id)).catch(() => {}), "aria-label": `Remove ${x.name}` }, "✕") : null); };
  const start = () => {
    const humans = available.filter((x) => x.id === me || s.ready[x.id]);
    const cars = humans.map((x) => s.cars[x.id]?.car).filter(Boolean);
    const pool = near(cars.length ? cars : [pick.car]);
    const count = Math.min(s.bots, 8 - humans.length);
    const names = humans.map((x) => x.name);
    const bots = s.mode === "race" ? rivals(count, pool, Math.floor(Math.random() * 1e9), names).map((r, i) => ({ id: "b" + i, name: r.name, car: r.car, paint: paintFor(r.car, r.roll), bot: true })) : [];
    const order = humans.map((x) => ({ id: x.id, name: x.name, car: s.cars[x.id]?.car || "golf", paint: s.cars[x.id]?.paint || null }));
    // Last time's winner starts at the back.
    if (last) order.sort((a, b) => last.rows.findIndex((r) => r.id === b.id) - last.rows.findIndex((r) => r.id === a.id));
    net.startRace([...bots, ...order]);
  };
  const url = `${location.origin}${location.pathname}#room/${net.code}`;
  const keep = $(".cards")?.scrollTop;
  show("lobby", h("header.top", null, h("button.back", { onclick: leaveRoom }, "← Leave"), h("h2", null, "Room ", h("b.codebig", null, net.code)), h("div.grow"), h("button.ghost", { onclick: async () => { try { await navigator.clipboard.writeText(url); toast("Link copied"); } catch { prompt("Send this link", url); } } }, "Copy link")),
    h("div.body.lob", null,
      h("section.people", null, h("ul.seats", null, P.map(seat)), h("button", { onclick: () => home(() => { net.mutate((x) => { x.cars[net.me] = { car: pick.car, paint: paintOf(pick.car) }; return x; }); lobby(); }) }, "Change car"),
        last ? h("div.last", null, h("h3", null, `Last race: ${PLACE[last.track].name}`), h("ol.table.small", null, last.rows.map((r, i) => h("li" + (r.id === me ? ".me" : ""), null, h("b", null, String(i + 1)), h("span", null, r.name), h("em", null, r.time ? clock(r.time) : "Did not finish"), h("i", null, r.pts ? `+${r.pts}` : ""))))) : null,
        pts.length && last ? h("div.last", null, h("h3", null, "Tonight's points"), h("ol.table.small", null, pts.slice(0, 8).map((r, i) => h("li", null, h("b", null, String(i + 1)), h("span", null, r.name), h("em", null, String(r.pts)))))) : null),
      h("section.where2", null, lead ? cards(s.track, (id) => edit((x) => { x.track = id; x.laps = PLACE[id].laps || 1; })) : h("div.card.on.solo", null, h("img", { src: `assets/thumb/track-${p.id}.jpg`, alt: "" }), h("div", null, h("span.where", null, `${p.flag} ${p.place}`), h("b", null, p.name), h("span", null, `${T_LEN[p.id]} km · ${CLIMB[p.id]}`)))),
      h("aside", null, lead ? h("div.opts", null, field("What", chips([["Race", "race"], ["Cruise together", "free"]], s.mode, (v) => edit((x) => { x.mode = v; }))), s.mode === "race" && LOOPS[s.track] ? field("Laps", chips((s.track === "monaco" ? [1, 3, 5, 10] : [1, 2, 3]).map((n) => [String(n), n]), s.laps, (v) => edit((x) => { x.laps = v; }))) : null, s.mode === "race" ? field("Computer drivers", chips([0, 1, 3, 5, 7].map((n) => [String(n), n]), s.bots, (v) => edit((x) => { x.bots = v; }))) : null, s.mode === "race" && s.bots ? field("They drive", chips(SKILL.map(([n], i) => [n, i]), s.skill, (v) => edit((x) => { x.skill = v; }))) : null, field("Contact", chips([["On", true], ["Off", false]], s.contact, (v) => edit((x) => { x.contact = v; })))) : h("p.blurb", null, `${s.mode === "race" ? `Race, ${LOOPS[s.track] ? `${s.laps} lap${s.laps > 1 ? "s" : ""}` : "one run"}, ${s.bots} computer driver${s.bots === 1 ? "" : "s"}` : "Cruise together"}. ${p.blurb}`),
        racing ? h("p.wait", null, "A race is on. You're in the next one.") : lead ? h("button.go", { onclick: start }, waiting.length ? `Start without ${waiting.length === 1 ? waiting[0].name : `${waiting.length} people`}` : "Start") : h("button.go" + (s.ready[me] ? ".set" : ""), { onclick: () => { beep("pick"); edit((x) => { x.ready[me] = !x.ready[me]; }); } }, s.ready[me] ? "Ready. Tap to undo" : "I'm ready"))));
  if (keep) $(".cards").scrollTop = keep;
}

// ---- settings and credits ----

function over(cls, title, ...kids) { const s = h("div.over." + cls, { role: "dialog", "aria-modal": "true", "aria-label": title, onclick: (e) => { if (e.target === s) s.close(); } }); s.close = () => s.remove(); s.append(h("div.panel", null, h("header", null, h("h2", null, title), h("button.ghost", { onclick: s.close }, "Done")), ...kids)); document.body.append(s); $("button", s).focus(); return s; }
function settings() {
  const slide = (l, k, max, fn, min = 0) => field(l, h("input", { type: "range", min, max, step: 0.05, value: set[k], "aria-label": l, oninput: (e) => { set[k] = +e.target.value; save(); fn?.(); } }));
  const vol = () => sound.volume(set.sfx, set.music * 0.8), q0 = set.quality;
  const s = over("settings", "Settings",
    handlingChoices(),
    field("Camera view", chips(VIEWS.map((view) => [CAMERA_LABEL[view], view]), set.camera, (v) => { set.camera = stage.view = v; stage.cut = true; save(); })),
    slide("Steering sensitivity", "sens", 1.6, null, 0.35),
    field("Camera shake and blur", chips([["On", 1], ["Less", 0.4], ["Off", 0]], set.motion, (v) => { set.motion = v; stage.motion = v; save(); })),
    field("Picture", chips(Object.keys(QUALITY).map((q) => [q[0].toUpperCase() + q.slice(1), q]), set.quality, (v) => { set.quality = v; save(); gfx.setQuality(v); if (game) toast("The rest changes at the next race."); })),
    field("Speed", chips([["km/h", "km"], ["mph", "mph"]], set.units, (v) => { set.units = v; save(); })),
    field("Handling readout", chips([["On", true], ["Off", false]], set.handling, (v) => { set.handling = v; save(); })),
    field("Gears", chips([["Automatic", false], ["Manual", true]], set.manual, (v) => {
      set.manual = v; save();
      if (game) { game.cfg.manual = v; game.race.me.c.auto = !v; }
    })),
    slide("Engines and effects", "sfx", 1.2, vol), slide("Music", "music", 1.2, vol),
    field("Names over cars", chips([["On", true], ["Off", false]], set.names, (v) => { set.names = v; save(); })),
    phone ? field("Accelerate by itself", chips([["On", true], ["Off", false]], set.autoGas, (v) => { set.autoGas = v; save(); })) : null,
    h("div.keys", null, h("h3", null, "Driving controls"),
      h("p", null, "In Easy arcade, start turning before the bend and ease the steering back as the road straightens. Press R to get back on the road."),
      h("p", null, "To drift, turn in and tap the handbrake. Release it, countersteer to catch the slide, and accelerate toward the exit."),
      h("p", null, "Brake to a stop, then use Shift to reverse on the dashboard, G, or D-pad left. Hold the accelerator to back up and release it to stop."),
      h("p", null, "Arrows or WASD to drive. Space for handbrake. E and Q change forward gears, C changes camera, B looks back, R puts you back on the road at a rolling pace, and Esc opens the menu."),
      h("p", null, "On a gamepad, use the triggers and left stick to drive, B for handbrake, Y for camera, and Start for the menu.")));
  const c = s.close; s.close = () => { c(); if (q0 !== set.quality && !game && screen_ === "home") { garage.enter(); } };
}
async function credits() {
  const list = await fetch("credits.json").then((r) => r.json()).catch(() => null), link = (t, u) => h("a", { href: u, target: "_blank", rel: "noopener" }, t);
  over("credits", "Credits", h("p", null, "The roads, hills, coastlines and buildings are real, built from open maps, elevation and satellite data. The sound and music are made by the game."), h("h3", null, "Places"), h("ul", null, (list?.data || []).map((d) => h("li", null, link(d.name, d.url), ` ${d.for}. ${d.licence}.`))), h("h3", null, "Cars"), h("ul", null, CARS.map((c) => { const k = list?.cars?.[c.id]; return h("li", null, `${c.maker} ${c.name}: `, k ? link(`“${k.title}” by ${k.by}`, k.url) : `model by ${c.by}`, k ? `, ${k.licence}. Changed: cleaned up, resized and split into parts.` : ". CC BY."); })), h("p.note", null, "Car names and badges belong to their makers, who have nothing to do with this game."));
}

boot();
window.redline = { get game() { return game; }, get net() { return net; }, get stage() { return stage; }, get gfx() { return gfx; }, get garage() { return garage; }, get music() { return music; }, get sound() { return sound; }, get input() { return input; }, VIEWS };
