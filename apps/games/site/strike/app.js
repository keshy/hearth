// Strike Force: the lobby, then the match. The match runs on a fixed 1/64 s
// tick (from a worker clock, so a host in a background tab keeps everyone's
// game going) and draws as fast as the screen allows.

import { View } from "./js/render/view.js";
import { Hud } from "./js/ui/hud.js";
import { Input } from "./js/input.js";
import { Touch, assist } from "./js/touch.js";
import { LITE } from "./js/render/lite.js";
import { Sound } from "./js/audio.js";
import { HostSession, ClientSession, activeId } from "./js/net/session.js";
import { rooms, Live } from "./js/net/rooms.js";
import { MAPS, THEMES, mapById, CELL } from "./js/data/maps.js";
import { COUNTRIES, FACTIONS, unitById, factionById } from "./js/data/units.js";
import { WEAPONS } from "./js/data/weapons.js";
import { TICK, forward, hitBody } from "./js/sim/game.js";
import { eyeHeight, paintGrid } from "./js/sim/world.js";

const $ = (s) => document.querySelector(s);
const SETUP = "strike.setup";
const NAME = "strike.name";

const defaults = { map: "sandstorm", theme: "day", mode: "bomb", country: "us", unit: "seals", faction: "vipers", side: "auto", maxRounds: 16, friendlyFire: false, bots: true, size: "big", ctSize: 10, tSize: 10, skill: "normal", startMoney: 800 };
const saved = JSON.parse(localStorage.getItem(SETUP) || "null") || {};
if (saved.size && saved.teamSize) saved.ctSize ??= saved.tSize ??= saved.teamSize; // from when both sides were the same
delete saved.teamSize;
let setup = { ...defaults, ...saved };
const save = () => localStorage.setItem(SETUP, JSON.stringify(setup));

const view = new View($("#game"));
const hud = new Hud($("#hud"));
const input = new Input($("#game"));
const sound = new Sound();
const touch = new Touch(input, {
  menu: () => (hud.boardOpen ? hud.board(false) : unlockFor(openPause)),
  scores: () => hud.board(!hud.boardOpen),
  map: () => hud.map(!hud.mapOpen),
  buy: () => toggleBuy(),
  view: () => (spec.firstPerson = !spec.firstPerson),
});
if (LITE) input.setTouch(true);

// goBig fills the screen, held sideways, with the screen kept on. Browsers
// allow it only straight after a tap; iPhones not at all.
let awake = null;
async function goBig() {
  if (!input.touch) return;
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
    await screen.orientation?.lock?.("landscape");
  } catch { /* fine without */ }
  try { awake = await navigator.wakeLock?.request("screen"); } catch { /* fine without */ }
}

// ---------- lobby ----------

function chips(el, options, value, onPick) {
  el.innerHTML = "";
  for (const [v, label] of options) {
    const b = document.createElement("button");
    b.className = `chip${v === value ? " on" : ""}`;
    b.textContent = label;
    b.onclick = () => onPick(v);
    el.append(b);
  }
}

function miniMap(canvas, map) {
  const grid = paintGrid(map);
  canvas.width = map.w * 6;
  canvas.height = map.h * 6;
  const g = canvas.getContext("2d");
  grid.forEach((row, j) => [...row].forEach((ch, i) => {
    g.fillStyle = ch === "#" ? (map.look.jungle ? "#1c2a18" : "#14181c") : ch === "~" ? "#12344a" : ch === "," ? "#2f6470" : ch === "t" ? "#2f5a2c" : ch === "m" ? "#7fa0ad" : "Ww=C".includes(ch) ? "#3a4048" : "AaBb".includes(ch) ? "#8a4a40" : ch === "R" ? "#3f7a48" : ch === "T" ? "#7a5a2a" : ch === "U" ? "#2a4a7a" : "rahH".includes(ch) ? "#5a6068" : "co".includes(ch) ? "#4a4438" : "#7a8088";
    g.fillRect(i * 6, j * 6, 6, 6);
  }));
}

function renderLobby() {
  const maps = $("#maps");
  maps.innerHTML = "";
  for (const { id } of MAPS) {
    const m = mapById(id, setup.size);
    const b = document.createElement("button");
    b.className = `map-card${m.id === setup.map ? " on" : ""}`;
    const c = document.createElement("canvas");
    miniMap(c, m);
    const info = document.createElement("div");
    info.className = "info";
    info.innerHTML = `<span class="mode">${{ bomb: "Bomb defusal", hostage: "Hostage rescue", both: "Bomb + hostages" }[m.mode]}</span><b></b><p></p>`;
    info.querySelector("b").textContent = m.name;
    info.querySelector("p").textContent = m.blurb;
    b.append(c, info);
    b.onclick = () => {
      setup.map = m.id;
      if (!m.themes.includes(setup.theme)) setup.theme = m.themes[0];
      setup.mode = m.mode;
      save();
      renderLobby();
    };
    maps.append(b);
  }
  const map = mapById(setup.map);
  chips($("#themes"), map.themes.map((t) => [t, THEMES[t].name]), setup.theme, (v) => { setup.theme = v; save(); renderLobby(); });
  const modes = map.mode === "both" ? [["both", "Both"], ["bomb", "Bomb"], ["hostage", "Hostages"]] : [[map.mode, map.mode === "bomb" ? "Bomb defusal" : "Hostage rescue"]];
  if (!modes.some(([v]) => v === setup.mode)) setup.mode = map.mode;
  chips($("#modes"), modes, setup.mode, (v) => { setup.mode = v; save(); renderLobby(); });

  const cs = $("#country");
  if (!cs.options.length) {
    for (const c of COUNTRIES) cs.append(new Option(`${c.flag}  ${c.name}`, c.id));
    for (const f of FACTIONS) $("#faction").append(new Option(f.name, f.id));
    cs.onchange = () => { setup.country = cs.value; setup.unit = COUNTRIES.find((c) => c.id === cs.value).units[0].id; save(); renderLobby(); };
    $("#unit").onchange = () => { setup.unit = $("#unit").value; save(); };
    $("#faction").onchange = () => { setup.faction = $("#faction").value; save(); };
  }
  cs.value = setup.country;
  const us = $("#unit");
  us.innerHTML = "";
  for (const u of (COUNTRIES.find((c) => c.id === setup.country) || COUNTRIES[0]).units) us.append(new Option(u.name, u.id));
  us.value = setup.unit;
  if (us.value !== setup.unit) setup.unit = us.value;
  $("#faction").value = setup.faction;
  chips($("#sides"), [["auto", "Auto"], ["ct", "Counter-T"], ["t", "Terrorist"]], setup.side, (v) => { setup.side = v; save(); renderLobby(); });
  chips($("#rounds"), [[10, "Short · 10"], [16, "16"], [24, "Long · 24"]], setup.maxRounds, (v) => { setup.maxRounds = v; save(); renderLobby(); });
  chips($("#ff"), [[false, "Off"], [true, "On"]], setup.friendlyFire, (v) => { setup.friendlyFire = v; save(); renderLobby(); });
  chips($("#bots"), [[true, "On"], [false, "Off"]], setup.bots, (v) => { setup.bots = v; save(); renderLobby(); });
  chips($("#teamsize"), [[1, 1], [5, 5], [10, 10], [16, 16], [3, 10], [5, 15]].map(([c, t]) => [`${c}v${t}`, `${c}v${t}`]), `${setup.ctSize}v${setup.tSize}`, (v) => { [setup.ctSize, setup.tSize] = v.split("v").map(Number); save(); renderLobby(); });
  for (const side of ["ct", "t"]) {
    const box = $(`#size-${side}`);
    const n = setup[`${side}Size`];
    const input = box.querySelector("input");
    input.value = n;
    input.onchange = () => setSize(side, Number(input.value) || n);
    const [less, more] = box.querySelectorAll("button");
    less.disabled = n <= 1;
    more.disabled = n >= MAX_SIDE;
    less.onclick = () => setSize(side, n - 1);
    more.onclick = () => setSize(side, n + 1);
  }
  chips($("#mapsize"), [["big", "Big"], ["small", "Small · for 5v5 or less"]], setup.size, (v) => { setup.size = v; save(); renderLobby(); });
  chips($("#skill"), [["easy", "Easy"], ["normal", "Normal"], ["hard", "Hard"]], setup.skill, (v) => { setup.skill = v; save(); renderLobby(); });
  chips($("#startmoney"), [[800, "Classic · $800"], [3000, "$3,000"], [6000, "$6,000"], [10000, "$10,000"], [16000, "Max · $16,000"]], setup.startMoney, (v) => { setup.startMoney = v; save(); renderLobby(); });
}

// Up to 24 on a side and 32 in all; growing one side past that shrinks the other.
const MAX_SIDE = 24, MAX_ALL = 32;
function setSize(side, n) {
  const other = side === "ct" ? "tSize" : "ctSize";
  n = Math.max(1, Math.min(MAX_SIDE, Math.round(n)));
  setup[`${side}Size`] = n;
  setup[other] = Math.min(setup[other], MAX_ALL - n);
  save();
  renderLobby();
}

function playerName() {
  const n = $("#name").value.trim();
  if (n) localStorage.setItem(NAME, n);
  return n || "Player";
}

function lobbyMsg(text, err) {
  const el = $("#lobby-msg");
  el.textContent = text;
  el.classList.toggle("err", !!err);
}

let roomTimer = null;
async function pollRooms() {
  clearTimeout(roomTimer);
  if (!document.body.classList.contains("in-lobby")) return;
  const box = $("#rooms");
  try {
    const list = await rooms.list();
    box.innerHTML = "";
    if (!list.length) box.innerHTML = `<p class="empty">No matches right now. Host one and others in the house can join.</p>`;
    for (const r of list) {
      const row = document.createElement("div");
      row.className = "room";
      const t = document.createElement("div");
      t.className = "t";
      t.innerHTML = "<b></b><span></span>";
      t.querySelector("b").textContent = r.title || "Match";
      const online = r.players.filter((p) => p.online).length;
      t.querySelector("span").textContent = `${online} ${online === 1 ? "person" : "people"} playing · room ${r.id}`;
      const b = document.createElement("button");
      b.className = "btn primary";
      b.textContent = "Join";
      b.onclick = () => { sound.start(); goBig(); joinMatch(r); };
      row.append(t, b);
      box.append(row);
    }
  } catch (e) {
    box.innerHTML = `<p class="empty">Home-network matches aren't available here (${e.message}). You can still play with bots.</p>`;
  }
  roomTimer = setTimeout(pollRooms, 3000);
}

// ---------- the match ----------

let session = null;
let room = null;
let live = null;
let running = false;
let me = null;
let cfg = null;
let names = null;
let voice = "en-US";

function looksFor(c) {
  const unit = unitById(c.unit);
  const fac = factionById(c.faction);
  names = { ct: unit.short, t: fac.short, ctFull: `${unit.country.flag} ${unit.name}`, tFull: fac.name };
  voice = unit.voice?.startsWith("en") ? unit.voice : "en-US";
  return { ct: { uniform: unit.uniform, gear: unit.gear }, t: { uniform: fac.uniform, gear: fac.gear, scarf: fac.scarf } };
}

async function enterMatch(sessionCfg, makeSession) {
  document.body.classList.add("loading");
  $("#loading-text").textContent = `Loading ${mapById(sessionCfg.map).name}…`;
  try {
    cfg = sessionCfg;
    const looks = looksFor(cfg);
    session = makeSession();
    session.onEvents = onEvents;
    const theme = THEMES[cfg.theme] || THEMES.day;
    await view.load(session.world, theme, looks);
    view.map.onThunder = () => sound.thunder();
    hud.setup(session.world, cfg, names);
    $("#board-ct-name").textContent = names.ctFull;
    $("#board-t-name").textContent = names.tFull;
    $("#tm-ct").textContent = names.ctFull;
    $("#tm-ct-unit").textContent = unitById(cfg.unit).country.name;
    $("#tm-t").textContent = names.tFull;
    $("#room-code").innerHTML = room ? `Room <b>${room.id}</b> — others on the home network can join from the lobby` : "Practice match with bots";
    $("#restart").style.display = session.host ? "" : "none";
    document.body.classList.remove("in-lobby");
    running = true;
    sound.start();
    sound.ambience({ rain: !!theme.rain, sea: !!session.world.map.sea, jungle: !!session.world.map.look.jungle });
    startLoop();
    input.lock();
    showClickToPlay();
  } catch (e) {
    console.error(e);
    lobbyMsg(`Couldn't start: ${e.message}`, true);
    leaveMatch();
  } finally {
    document.body.classList.remove("loading");
  }
}

function practice() {
  const c = { ...setup };
  me = "me";
  room = null;
  enterMatch(c, () => new HostSession(c, { id: "me", name: playerName(), side: c.side }));
}

async function hostMatch() {
  const c = { ...setup };
  const name = playerName();
  try {
    lobbyMsg("Opening a room…");
    room = await rooms.create(name, `${name}'s match — ${mapById(c.map).name}`, c);
  } catch (e) {
    lobbyMsg(`Couldn't open a room: ${e.message}`, true);
    return;
  }
  me = room.me;
  let pendingMsgs = [];
  live = new Live(room.id, (m) => (session ? session.receive(m) : pendingMsgs.push(m)), () => running && notice("Lost the connection to the house server"));
  try { await live.ready; } catch { lobbyMsg("Couldn't connect to the live channel", true); return; }
  await enterMatch(c, () => new HostSession(c, { id: me, name, side: c.side }, live));
  pendingMsgs.forEach((m) => session.receive(m));
  lobbyMsg("");
}

async function joinMatch(r) {
  const name = playerName();
  try {
    lobbyMsg(`Joining ${r.title}…`);
    room = await rooms.join(r.id, name);
  } catch (e) {
    lobbyMsg(`Couldn't join: ${e.message}`, true);
    return;
  }
  me = room.me;
  const side = setup.side;
  let started = false;
  let hiTimer = null;
  const early = [];
  live = new Live(room.id, (m) => {
    if (session) return session.receive(m);
    if (m.t === "m" && m.d?.t === "cfg" && !started) {
      started = true;
      clearInterval(hiTimer);
      enterMatch(m.d.cfg, () => Object.assign(new ClientSession(m.d.cfg, me, live), { hostId: room.host })).then(() => {
        early.forEach((x) => session?.receive(x));
        live?.send({ t: "ready" }, "host");
      });
    } else if (m.t === "m") early.push(m);
  }, () => {
    if (running) { notice("Disconnected from the match"); setTimeout(leaveMatch, 1500); }
  });
  try { await live.ready; } catch { lobbyMsg("Couldn't connect to the match", true); return; }
  const hi = () => live.send({ t: "hi", name, side }, "host");
  hi();
  hiTimer = setInterval(() => (started ? clearInterval(hiTimer) : hi()), 1500);
  setTimeout(() => { if (!started) { clearInterval(hiTimer); lobbyMsg("The host isn't answering — is their game still open?", true); live.close(); live = null; } }, 12000);
}

function leaveMatch() {
  running = false;
  if (session?.host && room) rooms.close(room.id);
  else if (room) rooms.leave(room.id, me);
  session?.close();
  live?.close();
  live = null;
  session = null;
  room = null;
  view.unload();
  sound.ambience(null);
  hud.closeBuy();
  hud.board(false);
  hud.map(false);
  for (const id of ["#pausemenu", "#teammenu", "#chatbox", "#clicktoplay"]) $(id).style.display = "none";
  input.unlock();
  awake?.release?.();
  awake = null;
  if (document.fullscreenElement) document.exitFullscreen?.();
  document.body.classList.add("in-lobby");
  pollRooms();
}

window.addEventListener("pagehide", () => {
  if (room && session?.host) fetch(`/_api/rooms/${room.id}`, { method: "DELETE", keepalive: true, headers: { "X-Player": localStorage.getItem("strike.player") } });
});

function notice(text) { hud.notice(text, "warn"); }

// ---------- the loop ----------

let acc = 0;
let lastPump = 0;
let lastFrame = 0;
let worker = null;

function startLoop() {
  acc = 0;
  lastPump = lastFrame = performance.now();
  if (!worker) {
    const src = "let t=null;onmessage=e=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),8)}";
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    worker.onmessage = () => pump();
  }
  worker.postMessage(1);
  requestAnimationFrame(frame);
}

function pump() {
  if (!running || !session) return;
  const now = performance.now();
  acc += Math.min(0.25, (now - lastPump) / 1000);
  lastPump = now;
  let n = 0;
  while (acc >= TICK && n < 16) {
    tick();
    acc -= TICK;
    n++;
  }
  if (n === 16) acc = 0;
}

let spawnRound = -1;
let gameoverAt = 0;

function tick() {
  session.step(input.cmd());
  const s = session.latest || session.snap;
  if (session.host && s?.round.ph === "gameover") {
    gameoverAt ||= performance.now();
    if (performance.now() - gameoverAt > 15000) { session.restart(); gameoverAt = 0; }
  } else gameoverAt = 0;
}

const spec = { idx: 0, firstPerson: false, p: null, free: null };
let deathAt = 0, deathEye = null, killer = null, wasAlive = false;
const steps = new Map();
let beepAt = 0;
let spotted = new Set(), spotAt = 0;

function frame(now) {
  if (!running) { worker?.postMessage(0); return; }
  requestAnimationFrame(frame);
  pump();
  const dt = Math.max(0, Math.min(0.1, (now - lastFrame) / 1000));
  lastFrame = now;
  const v = session.view(acc / TICK);
  if (!v) return;
  view.pace(now - (frame.last || now));
  frame.last = now;
  const self = v.self;
  const s = v.latest;
  // No mouse to capture on a touch screen: play goes on when the menus shut.
  if (input.touch && !input.locked && !menuOpen()) input.lock();
  // A new round (or the start): face the way you spawned.
  if (self && s.round.n !== spawnRound && self.a) {
    spawnRound = s.round.n;
    if (self.sy !== undefined) { input.yaw = self.sy; input.pitch = 0; }
  }
  if (self && wasAlive && !self.a) {
    deathAt = now;
    deathEye = [self.pos[0], self.pos[1] + eyeHeight(self.d) * 0.4 + 0.3, self.pos[2]];
  }
  wasAlive = !!self?.a;
  document.body.classList.toggle("alive", !!self?.a);
  chooseSpectate(v, now);
  if (self?.a && input.locked) helpAim(v, self, dt);
  const look = { yaw: input.yaw, pitch: input.pitch };
  const [dx, dy] = input.takeLook();
  view.vm.look2(dx, dy);
  const w = WEAPONS[activeId(self)];
  input.zoomFactor = self?.z && w?.scope ? w.scope[self.z - 1] / 90 : 1;
  const out = view.frame(dt, v, me, look, spec) || {};
  const cam = view.camera;
  sound.listen(cam.position.toArray(), self?.a ? input.yaw : cam.rotation.y);
  footsteps(v, dt);
  bombBeeps(s, now);
  if (now - spotAt > 120) { spotAt = now; spotted = spot(v); }
  const aim = aimAt(v);
  const hint = useHint(v);
  if (input.touch) touch.update({ self, canUse: / Use /.test(hint) || self?.us?.k === "defuse", canShop: hud.canShop(v) });
  hud.update(v, {
    me, side: self?.s, yaw: self?.a ? input.yaw : cam.rotation.y, fov: cam.fov, scoped: out.scoped, spec,
    hint, aimName: aim?.n, aimEnemy: aim && aim.s !== self?.s, spotted,
  });
}

// helpAim is the aim assist for thumbs. It can't see through walls or smoke.
function helpAim(v, self, dt) {
  if (!input.touch) return;
  const w = WEAPONS[activeId(self)];
  if (!w?.mag) { input.drag = 1; return; }
  const eye = [self.pos[0], self.pos[1] + eyeHeight(self.d), self.pos[2]];
  const smoke = (to) => (v.latest.S || []).some((s) => {
    const d = to.map((x, i) => x - eye[i]);
    const t = Math.max(0, Math.min(1, d.reduce((n, x, i) => n + x * (s.pos[i] - eye[i]), 0) / d.reduce((n, x) => n + x * x, 0)));
    return Math.hypot(...d.map((x, i) => eye[i] + x * t - s.pos[i])) < WEAPONS.smoke.radius;
  });
  input.drag = assist(input, dt, {
    eye, zoom: input.zoomFactor,
    foes: v.snap.P.filter((p) => p.a && p.s !== self.s && p.s !== "spec").map((p) => ({ pos: p.pos, chest: eyeHeight(p.d) - 0.35 })),
    clear: (to) => session.world.clear(eye, to) && !smoke(to),
  });
}

function chooseSpectate(v, now) {
  const self = v.self;
  spec.p = null;
  spec.free = null;
  if (self?.a) return;
  if (deathEye && now - deathAt < 2200) {
    const k = killer && v.snap.P.find((p) => p.id === killer);
    const to = k ? k.pos : null;
    const yaw = to ? Math.atan2(-(to[0] - deathEye[0]), -(to[2] - deathEye[2])) : input.yaw;
    spec.free = { pos: deathEye, yaw, pitch: -0.1 };
    return;
  }
  const mySide = self?.s;
  let pool = v.snap.P.filter((p) => p.a && p.s !== "spec" && (mySide === "spec" || !mySide || p.s === mySide));
  if (!pool.length) pool = v.snap.P.filter((p) => p.a && p.s !== "spec");
  if (!pool.length) {
    const [W, D] = session.world.size;
    spec.free = { pos: [W / 2, Math.max(34, D * 0.45), D + 6], yaw: 0, pitch: -0.75 };
    return;
  }
  pool.sort((a, b) => (a.id < b.id ? -1 : 1));
  spec.p = pool[((spec.idx % pool.length) + pool.length) % pool.length];
  spec.id = spec.p.id;
}

function footsteps(v, dt) {
  for (const p of v.snap.P) {
    if (!p.a) { steps.delete(p.id); continue; }
    let st = steps.get(p.id);
    if (!st) { st = { pos: p.pos, d: 0, g: p.g }; steps.set(p.id, st); }
    const moved = Math.hypot(p.pos[0] - st.pos[0], p.pos[2] - st.pos[2]);
    const speed = moved / Math.max(dt, 1e-3);
    const mine = p.id === me;
    if (p.g && !st.g) sound.land(mine ? null : p.pos);
    if (p.g && speed > 3.6 && moved < 2) {
      st.d += moved;
      if (st.d > 1.9) { st.d = 0; sound.step(mine ? null : p.pos, mine ? 0.12 : 0.35); }
    }
    st.pos = p.pos;
    st.g = p.g;
  }
}

function bombBeeps(s, now) {
  const b = s.B;
  if (b?.st !== "planted" || b.left == null) return;
  const every = b.left > 20 ? 1000 : b.left > 10 ? 500 : b.left > 5 ? 260 : 130;
  if (now - beepAt > every) { beepAt = now; sound.beep(b.pos, b.left < 10); }
}

// spot finds enemies someone on your team can see, for the radar.
function spot(v) {
  const out = new Set();
  const self = v.self;
  if (!self) return out;
  const world = session.world;
  const mates = v.snap.P.filter((p) => p.a && p.s === self.s);
  for (const e of v.snap.P) {
    if (!e.a || e.s === self.s || e.s === "spec") continue;
    const c = [e.pos[0], e.pos[1] + 1.2, e.pos[2]];
    for (const m of mates) {
      const eye = [m.pos[0], m.pos[1] + eyeHeight(m.d), m.pos[2]];
      const f = forward(m.id === me ? input.yaw : m.y, 0);
      const to = [c[0] - eye[0], c[2] - eye[2]];
      const len = Math.hypot(...to);
      if (len > 85 || (to[0] * f[0] + to[1] * f[2]) / len < 0.45) continue;
      if (world.clear(eye, c)) { out.add(e.id); break; }
    }
  }
  return out;
}

// aimAt is whoever is under your crosshair.
function aimAt(v) {
  const self = v.self;
  if (!self?.a) return null;
  const eye = [self.pos[0], self.pos[1] + eyeHeight(self.d), self.pos[2]];
  const d = forward(input.yaw, input.pitch);
  const wall = session.world.ray(eye, d, 80);
  let best = null;
  for (const p of v.snap.P) {
    if (!p.a || p.id === me || p.s === "spec") continue;
    const h = hitBody(eye, d, p.pos, p.d);
    if (h && h.t < (wall ? wall.t : 80) && (!best || h.t < best.t)) best = { t: h.t, p };
  }
  return best?.p || null;
}

function useHint(v) {
  const self = v.self;
  if (!self?.a) return "";
  const s = v.latest;
  const eye = [self.pos[0], self.pos[1] + eyeHeight(self.d), self.pos[2]];
  const f = forward(input.yaw, input.pitch);
  const press = input.touch ? "Tap Use" : "Press E";
  if (self.ac === 5 && s.round.ph === "live") return session.world.siteAt(self.pos) ? (input.touch ? "Hold Fire to plant the bomb" : "Hold fire to plant the bomb") : "Take the bomb to a bomb site";
  if (self.s === "ct" && s.B?.st === "planted" && Math.hypot(s.B.pos[0] - self.pos[0], s.B.pos[2] - self.pos[2]) < 1.6 && !self.us) return `Hold ${input.touch ? "Use" : "E"} to defuse${self.df ? "" : " (no kit: 10 seconds)"}`;
  for (const d of s.D || []) {
    const to = d.pos.map((x, i) => x - eye[i]);
    const len = Math.hypot(...to);
    if (len < 2.2 && (to[0] * f[0] + to[1] * f[1] + to[2] * f[2]) / len > 0.9) {
      const nm = WEAPONS[d.i]?.name || (d.i === "defuser" ? "defuse kit" : d.i);
      return `${press} to pick up the ${nm}`;
    }
  }
  if (self.s === "ct") for (const h of s.H || []) {
    if (!h.a || h.r) continue;
    if (Math.hypot(h.pos[0] - eye[0], h.pos[1] + 1.2 - eye[1], h.pos[2] - eye[2]) < 2.2) return `${press} to ${h.f === me ? "tell the hostage to wait" : "lead the hostage out"}`;
  }
  return "";
}

// ---------- events ----------

let saidGo = 0;
function onEvents(evs) {
  const snap = session.latest || session.snap;
  const find = (id) => snap?.P.find((p) => p.id === id);
  const selfSide = find(me)?.s;
  const ctx = { me, name: (id) => find(id)?.n, find, side: selfSide };
  for (const e of evs) {
    view.event(e, me, snap);
    hud.event(e, ctx);
    const pos = (id) => (id === me ? null : find(id)?.pos);
    switch (e.t) {
      case "shot": sound.shot(e.w, e.p === me ? null : e.from); break;
      case "reload": sound.reload(pos(e.p), WEAPONS[e.w]?.shellReload ? 0.8 : WEAPONS[e.w]?.reload); break;
      case "dry": if (e.p === me) sound.dry(); break;
      case "hit":
        if (e.v === me) sound.hurt();
        else if (e.a === me) sound.hit(null, e.group === "head", e.armor, true);
        break;
      case "stab": sound.knife(pos(e.p), e.hit); break;
      case "boom": sound.boom(e.pos, e.kind); break;
      case "flash": if (e.p === me) sound.ring(e.secs); break;
      case "bounce": sound.bounce(e.pos); break;
      case "pickup": case "ammo": if (e.p === me) sound.pickup(); break;
      case "buy": if (e.p === me) sound.buy(); break;
      case "kill": if (e.v === me) killer = e.k; break;
      case "planted": sound.say("The bomb has been planted.", "en-US"); break;
      case "defused": sound.say("The bomb has been defused.", voice); break;
      case "rescued": sound.say("Hostage rescued.", voice); break;
      case "roundEnd": setTimeout(() => sound.say(e.winner === "ct" ? `${names.ct} win.` : `${names.t} win.`, e.winner === "ct" ? voice : "en-US"), e.t === "roundEnd" && (e.how === "defuse" || e.how === "bomb") ? 1400 : 200); break;
      case "round":
        if (e.phase === "live" && saidGo !== e.n) { saidGo = e.n; sound.say(selfSide === "ct" ? "Go, go, go!" : "Let's move out!", selfSide === "ct" ? voice : "en-US"); }
        if (e.phase === "freeze") { killer = null; deathEye = null; spec.idx = 0; }
        break;
      case "hostLeft": notice("The host ended the match"); setTimeout(leaveMatch, 2000); break;
      default: break;
    }
  }
}

// ---------- keys and menus ----------

const menuOpen = () => hud.buyOpen || $("#teammenu").style.display !== "none" || $("#pausemenu").style.display !== "none" || $("#chatbox").style.display !== "none";

function showClickToPlay() {
  $("#clicktoplay").style.display = running && !input.locked && !menuOpen() ? "" : "none";
}

$("#clicktoplay").addEventListener("click", () => { sound.start(); input.lock(); });
$("#game").addEventListener("click", () => { if (running && !input.locked && !menuOpen()) input.lock(); });

let ignoreUnlock = false;
input.on("lock", (locked) => {
  if (!running) return;
  if (locked) {
    for (const id of ["#pausemenu", "#clicktoplay"]) $(id).style.display = "none";
    return;
  }
  if (ignoreUnlock) { ignoreUnlock = false; return; }
  if (!menuOpen()) openPause();
});

function unlockFor(fn) {
  hud.map(false);
  if (input.locked) { ignoreUnlock = true; input.unlock(); }
  fn();
}

function openPause() {
  hud.map(false);
  const sens = input.touch ? input.touchSens : input.sens;
  $("#sens").value = sens;
  $("#sens-v").textContent = sens.toFixed(2);
  $("#assist").checked = input.aimAssist;
  $("#vol").value = sound.volume;
  $("#pausemenu").style.display = "";
  $("#clicktoplay").style.display = "none";
}

$("#sens").oninput = (e) => { input.setSens(Number(e.target.value)); $("#sens-v").textContent = Number(e.target.value).toFixed(2); };
$("#assist").onchange = (e) => input.setAssist(e.target.checked);
$("#p-team").onclick = () => { $("#pausemenu").style.display = "none"; $("#teammenu").style.display = ""; };
$("#p-chat").onclick = () => { $("#pausemenu").style.display = "none"; openChat(false); };
$("#fullmap").onclick = () => hud.map(false);
$("#buyclose").onclick = () => { hud.closeBuy(); input.lock(); };
$("#vol").oninput = (e) => sound.setVolume(Number(e.target.value));
$("#resume").onclick = () => { $("#pausemenu").style.display = "none"; input.lock(); };
$("#leave").onclick = () => leaveMatch();
$("#feedback").onclick = () => window.hearth?.feedback?.("Strike Force: ");
$("#restart").onclick = () => { session?.restart?.(); $("#pausemenu").style.display = "none"; input.lock(); };
for (const b of document.querySelectorAll("#teammenu [data-side]")) {
  b.onclick = () => {
    const side = b.dataset.side;
    session.setTeam(session.host ? me : side, side);
    $("#teammenu").style.display = "none";
    input.lock();
  };
}

function toggleBuy() {
  const v = session?.view(1);
  const self = v?.self;
  if (hud.buyOpen) { hud.closeBuy(); input.lock(); return; }
  if (!hud.canShop(v)) {
    if (self?.a) hud.notice("You can only buy in your spawn area");
    return;
  }
  unlockFor(() => hud.openBuy(self, (id) => input.buyItem(id)));
}

// Counter-Strike's old ammo keys: , for the main gun and . for the pistol.
function buyAmmo(self, id) {
  if (!self?.a) return;
  if (hud.canShop(session.view(1))) input.buyItem(id);
  else hud.notice("Go back to your spawn area to buy ammo");
}

function openChat(team) {
  unlockFor(() => {
    $("#chatbox").style.display = "";
    $("#chat-scope").textContent = team ? "Team:" : "Say:";
    const inp = $("#chat-input");
    inp.value = "";
    inp.dataset.team = team ? "1" : "";
    setTimeout(() => inp.focus(), 0);
  });
}

$("#chat-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    const t = e.target.value.trim();
    if (t) session.chat(t, !!e.target.dataset.team);
    $("#chatbox").style.display = "none";
    input.lock();
  } else if (e.key === "Escape") {
    $("#chatbox").style.display = "none";
    input.lock();
  }
  e.stopPropagation();
});

input.on("key", (k) => {
  if (!running) return;
  if (k === "Tab") return hud.board(true);
  if (k === "KeyB") return toggleBuy();
  if (k === "Escape" && hud.buyOpen) { hud.closeBuy(); input.lock(); return; }
  if (!input.locked) return;
  const self = session.view(1)?.self;
  if (k === "Comma" || k === "Period") buyAmmo(self, k === "Comma" ? "ammo1" : "ammo2");
  else if (k.startsWith("Digit")) {
    const n = Number(k.slice(5));
    if (n >= 1 && n <= 5) input.pickSlot(n);
  } else if (k === "KeyQ") input.pickSlot("last");
  else if (k === "KeyM") hud.map(!hud.mapOpen);
  else if (k === "KeyT") unlockFor(() => ($("#teammenu").style.display = ""));
  else if (k === "KeyY") openChat(false);
  else if (k === "KeyU") openChat(true);
  else if (k === "Space" && !self?.a) spec.firstPerson = !spec.firstPerson;
});
input.on("keyup", (k) => { if (k === "Tab") hud.board(false); });
input.on("mouse", (b) => {
  const self = session?.view(1)?.self;
  if (running && !self?.a && b === 0) spec.idx++;
  if (running && !self?.a && b === 2) spec.idx--;
});
input.on("wheel", (dir) => {
  const self = session?.view(1)?.self;
  if (!self?.a) return;
  const have = [1, 2, 3, 4, 5].filter((k) => { const s = self.sl?.[k]; return s && (!Array.isArray(s) || s.length); });
  const i = have.indexOf(self.ac);
  input.pickSlot(have[(i + dir + have.length) % have.length]);
});

// ---------- start ----------

$("#name").value = localStorage.getItem(NAME) || "";
$("#practice").onclick = () => { sound.start(); goBig(); practice(); };
$("#host").onclick = () => { sound.start(); goBig(); hostMatch(); };
renderLobby();
pollRooms();

input.on("touch", () => { if (running) showClickToPlay(); });

window.__strike = { touch, get session() { return session; }, get room() { return room; }, view, input, hud, sound, practice, hostMatch, joinMatch, rooms, setup: () => setup };
