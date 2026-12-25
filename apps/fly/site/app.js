import { CITIES, REGIONS, localTime } from "./js/cities.js";
import { BIRD, newBird, step, ahead } from "./js/flight.js";
import { sunElevation, grade, phase, atLocalHour, localHour, clock } from "./js/sky.js";
import { SKY_GLSL, LENS_GLSL } from "./js/shader.js";
import { headPose, newNod, nodStep, gazeSteer, gazePitch, wrapPi } from "./js/headset.js";
import { weatherURL, effects, batchURL, briefs } from "./js/weather.js";
import { photonURL, parsePhoton, distanceKm } from "./js/search.js";
import { placesURL, parsePlaces, overName } from "./js/places.js";

const C = window.Cesium;
const $ = (id) => document.getElementById(id);
const rad = (d) => (d * Math.PI) / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const touch = matchMedia("(any-pointer: coarse)").matches;
document.body.classList.toggle("touch", touch);

// Google's photoreal 3D tiles, and OpenStreetMap buildings for cities where
// Google only has photos draped on the ground, both on Cesium ion.
const GOOGLE_3D = 2275207;
const OSM_BUILDINGS = 96188;
const WIND_SHARE = 0.4; // how much of the real wind reaches the bird

const prefs = Object.assign(
  { markers: true, pace: 2, weather: true, buildings: "auto", feet: navigator.language === "en-US" },
  JSON.parse(localStorage.getItem("fly.prefs") || "{}"),
);
if (prefs.pace === 3) prefs.pace = 2;
const savePrefs = () => localStorage.setItem("fly.prefs", JSON.stringify(prefs));

const state = {
  shared: {}, // house-wide settings (the ion token)
  viewer: null,
  photoreal: false,
  tileset: null,
  clouds: null,
  city: null,
  bird: null,
  paused: true,
  look: { yaw: 0, pitch: rad(-16) },
  roll: 0,
  ground: 0,
  baseGround: 0,
  aheadGround: NaN,
  fx: null,
  offset: 0, // the city's UTC offset in seconds
  live: true,
  grade: grade(30),
  osm: null,
  frame: 0,
  last: performance.now(),
  placed: [],
  over: { at: 0, lat: 0, lng: 0 },
  vr: null, // headset mode: { pose, anchor, nod, ... } while it's on
};
window.__fly = state;
const input = { left: 0, right: 0, up: 0, down: 0, flapHeld: false, flapTap: false, stick: { x: 0, y: 0 } };

// ---------- house data ----------

async function getData(key, fallback = null) {
  try {
    const res = await fetch(`/_api/data/${key}`, { cache: "no-store" });
    return res.ok ? await res.json() : fallback;
  } catch {
    return fallback;
  }
}

async function putData(key, value) {
  const res = await fetch(`/_api/data/${key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
  if (!res.ok) throw new Error(`couldn't save (${res.status})`);
}

function toast(text, ms = 3200) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove("show"), ms);
  if (state.vr) vrSay(text, ms);
}

function takeOffHint() {
  return state.vr ? "Nod to take off" : touch ? "Tap Flap to take off" : "Press Space to take off";
}

function status(text) {
  const s = $("status");
  s.hidden = !text;
  if (text) s.textContent = text;
  if (state.vr && text) vrSay(text, 2500);
}

// vrSay shows a message once for each eye.
function vrSay(text, ms) {
  for (const n of document.querySelectorAll("#vr-msg span")) n.textContent = text;
  $("vr-msg").classList.add("show");
  clearTimeout(vrSay.timer);
  vrSay.timer = setTimeout(() => $("vr-msg").classList.remove("show"), ms);
}

// ---------- picker ----------

function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
}

const cardWx = { at: 0, byId: new Map() };

// loadCardWeather fetches the current weather for every city in one go,
// at most every 15 minutes.
async function loadCardWeather() {
  if (Date.now() - cardWx.at < 15 * 60000) return;
  cardWx.at = Date.now();
  const res = await fetchJSON(batchURL(CITIES), 15000);
  if (!res) {
    cardWx.at = 0;
    return;
  }
  briefs(res).forEach((b, i) => cardWx.byId.set(CITIES[i].id, b));
  if (document.body.classList.contains("picking")) renderCities();
}

function degrees(t) {
  if (t == null) return "";
  return prefs.feet ? `${Math.round((t * 9) / 5 + 32)}°F` : `${Math.round(t)}°C`;
}

function cityCard(c, now, last) {
  const sun = phase(sunElevation(now, c.lat, c.lng));
  const wx = cardWx.byId.get(c.id);
  const snow = wx?.snowing ? "❄️ Snowing" : wx?.snowOnGround ? "⛄ Snow cover" : "";
  return el("button", { type: "button", className: "city" + (c.id === last ? " last" : "") + (snow ? " snow" : ""), onclick: () => fly(c) },
    el("span", { className: "flag", textContent: c.flag }),
    el("span", { className: "names" },
      el("b", { textContent: c.name }),
      el("small", { textContent: snow || c.about })),
    el("span", { className: "when" },
      el("span", { title: sun.label, textContent: `${sun.icon} ${localTime(c.tz, now)}` }),
      wx ? el("span", { className: "wx", title: wx.label, textContent: `${wx.icon} ${degrees(wx.temp)}` }) : null));
}

function renderCities() {
  const now = Date.now();
  const last = localStorage.getItem("fly.last");
  const snowy = CITIES.filter((c) => cardWx.byId.get(c.id)?.snowing || cardWx.byId.get(c.id)?.snowOnGround);
  const sections = REGIONS.map((region) => [region, CITIES.filter((c) => c.region === region)]);
  if (snowy.length) sections.unshift(["❄️ Snowy right now", snowy]);
  $("cities").replaceChildren(
    ...sections.map(([title, list]) =>
      el("section", { className: "region" },
        el("h2", { textContent: title }),
        el("div", { className: "grid" }, list.map((c) => cityCard(c, now, last))))));
  loadCardWeather();
}

// ---------- search ----------

function cityFromPlace(p) {
  return { id: `q-${p.lat.toFixed(2)}-${p.lng.toFixed(2)}`, name: p.name, country: p.country, flag: "📍", lat: p.lat, lng: p.lng, heading: state.bird ? (state.bird.heading * 180) / Math.PI : 0, about: p.detail };
}

// attachSearch gives a text box suggestions as you type; picking one (or
// pressing Enter) calls onPick with the place.
function attachSearch(form, box, list, note, onPick, near) {
  let items = [];
  let active = -1;
  let timer = 0;
  let ctrl = null;
  const close = () => {
    list.hidden = true;
    active = -1;
  };
  const show = () => {
    list.replaceChildren(...items.map((p, i) =>
      el("li", { role: "option", className: i === active ? "on" : "", onpointerdown: (e) => { e.preventDefault(); pick(p); } },
        el("span", { className: "ico", textContent: p.icon }),
        el("span", { className: "txt" }, el("b", { textContent: p.name }), el("small", { textContent: p.detail })))));
    list.hidden = !items.length;
  };
  const lookup = async (q) => {
    ctrl?.abort();
    ctrl = new AbortController();
    try {
      const res = await fetch(photonURL(q, near?.()), { signal: ctrl.signal });
      items = parsePhoton(await res.json());
      active = -1;
      note.textContent = items.length ? "" : `Nothing found for “${q}”.`;
      show();
      return items;
    } catch (err) {
      if (err.name !== "AbortError") note.textContent = "Search isn't reachable right now.";
      return [];
    }
  };
  const pick = (p) => {
    close();
    box.value = p.name;
    box.blur();
    onPick(p);
  };
  box.addEventListener("input", () => {
    clearTimeout(timer);
    const q = box.value.trim();
    if (q.length < 2) {
      items = [];
      close();
      return;
    }
    timer = setTimeout(() => lookup(q), 220);
  });
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!items.length) return;
      active = (active + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      show();
    } else if (e.key === "Escape") {
      close();
      box.blur();
    }
  });
  box.addEventListener("blur", () => setTimeout(close, 150));
  box.addEventListener("focus", () => items.length && show());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const q = box.value.trim();
    if (!q) return;
    if (active >= 0 && items[active]) return pick(items[active]);
    note.textContent = "Looking…";
    const found = items.length ? items : await lookup(q);
    if (found[0]) {
      note.textContent = "";
      pick(found[0]);
    }
  });
}

attachSearch($("search"), $("search-input"), $("search-list"), $("search-note"), (p) => fly(cityFromPlace(p)));
attachSearch($("fly-search"), $("fly-search-input"), $("fly-search-list"), $("fly-search-note"), (p) => {
  closeFlySearch();
  goTo(p);
}, () => state.bird);

function openFlySearch() {
  $("fly-search").hidden = false;
  $("toast").classList.remove("show");
  $("fly-search-input").value = "";
  $("fly-search-note").textContent = "";
  $("fly-search-input").focus();
}

function closeFlySearch() {
  $("fly-search").hidden = true;
  $("fly-search-input").blur();
}
$("open-search").addEventListener("click", () => ($("fly-search").hidden ? openFlySearch() : closeFlySearch()));
$("close-search").addEventListener("click", closeFlySearch);

// goTo takes the bird to a place: over it if it's near this city, or on a
// new flight if it's far away.
async function goTo(place) {
  const b = state.bird;
  if (!b || !state.city || distanceKm(b, place) > 40) return fly(cityFromPlace(place));
  state.paused = true;
  status(`Flying to ${place.name}…`);
  Object.assign(b, { lat: place.lat, lng: place.lng, perched: false, speed: BIRD.cruise, lift: 0, path: 0, bank: 0, height: Math.max(b.height, state.baseGround + 250) });
  state.aheadGround = NaN;
  placeCamera(0);
  if (state.photoreal) {
    await tilesSettled(6000);
    try {
      const [spot] = await withTimeout(state.viewer.scene.sampleHeightMostDetailed([C.Cartographic.fromDegrees(place.lng, place.lat)], exclude()), 6000);
      if (Number.isFinite(spot?.height)) {
        state.ground = spot.height;
        b.height = spot.height + 180;
      }
    } catch {}
  }
  state.over = { at: Date.now(), lat: b.lat, lng: b.lng };
  $("over").textContent = `at ${place.name}`;
  state.hovering = true;
  status(takeOffHint());
  state.last = performance.now();
  state.paused = false;
}

$("setup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = $("setup-token").value.trim();
  if (!token) return;
  try {
    state.shared = { ...state.shared, ionToken: token };
    await putData("settings", state.shared);
    toast("Saved. The 3D cities are ready.");
    if (state.viewer) location.reload();
    $("setup").hidden = true;
  } catch (err) {
    toast(err.message);
  }
});

// ---------- the 3D scene ----------

async function ensureViewer() {
  if (state.viewer) return;
  const token = state.shared.ionToken;
  state.photoreal = !!token;
  const opts = {
    animation: false, timeline: false, baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
    navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, scene3DOnly: true,
    msaaSamples: touch ? 1 : 4,
  };
  if (state.photoreal) {
    C.Ion.defaultAccessToken = token;
    opts.globe = false;
  } else {
    opts.baseLayer = new C.ImageryLayer(new C.OpenStreetMapImageryProvider({ url: "https://tile.openstreetmap.org/" }));
  }
  const viewer = new C.Viewer("globe", opts);
  const scene = viewer.scene;
  state.viewer = viewer;
  scene.screenSpaceCameraController.enableInputs = false;
  scene.camera.frustum.fov = rad(touch ? 78 : 70);
  scene.skyAtmosphere.show = true;
  scene.fog.enabled = true;
  scene.postProcessStages.fxaa.enabled = true;
  viewer.clock.shouldAnimate = true;
  viewer.clock.multiplier = 1;

  if (state.photoreal) {
    state.tileset = await C.Cesium3DTileset.fromIonAssetId(GOOGLE_3D, {
      maximumScreenSpaceError: touch ? 20 : 12,
      cacheBytes: (touch ? 384 : 1024) * 1024 * 1024,
      showCreditsOnScreen: true,
    });
    scene.primitives.add(state.tileset);
    state.tileset.loadProgress.addEventListener((pending, processing) => {
      if (!$("loading").hidden) $("loading-note").textContent = pending + processing > 0 ? `Loading the city · ${pending + processing} pieces to go` : "Almost there";
    });
  }

  state.clouds = scene.primitives.add(new C.CloudCollection({ noiseDetail: 16 }));
  const tint = new C.Cartesian3(1, 1, 1);
  scene.postProcessStages.add(new C.PostProcessStage({
    fragmentShader: SKY_GLSL,
    uniforms: {
      tint: () => C.Cartesian3.fromElements(state.grade.tint[0], state.grade.tint[1], state.grade.tint[2], tint),
      bright: () => state.grade.bright,
      desat: () => state.grade.desat,
    },
  }));
  state.lens = scene.postProcessStages.add(new C.PostProcessStage({
    fragmentShader: LENS_GLSL,
    uniforms: { k1: 0.22, k2: 0.24, aspect: () => scene.canvas.width / 2 / Math.max(1, scene.canvas.height) },
  }));
  state.lens.enabled = false;
  scene.preRender.addEventListener(frame);
  attachLook(viewer.canvas);
}

const exclude = () => [state.clouds].filter(Boolean);

function wantsBuildings(city) {
  if (!state.photoreal || prefs.buildings === "off") return false;
  return prefs.buildings === "on" || !!city?.extrude;
}

// showBuildings adds OpenStreetMap's 3D buildings where Google's city is
// only photos on the ground.
async function showBuildings(city) {
  const want = wantsBuildings(city);
  if (want && !state.osm) {
    try {
      state.osm = await C.Cesium3DTileset.fromIonAssetId(OSM_BUILDINGS, { maximumScreenSpaceError: touch ? 16 : 8, showCreditsOnScreen: true });
      state.osm.style = new C.Cesium3DTileStyle({
        color: {
          conditions: [
            ["${feature['building']} === 'commercial' || ${feature['building']} === 'office' || ${feature['building']} === 'retail'", "color('#d9dee6')"],
            ["${feature['building']} === 'apartments' || ${feature['building']} === 'residential' || ${feature['building']} === 'house'", "color('#efe4d2')"],
            ["${feature['building']} === 'industrial' || ${feature['building']} === 'warehouse'", "color('#cfcac2')"],
            ["${feature['building']} === 'temple' || ${feature['building']} === 'church' || ${feature['building']} === 'mosque'", "color('#f3e2c0')"],
            ["true", "color('#e9e2d6')"],
          ],
        },
      });
      state.viewer.scene.primitives.add(state.osm);
    } catch (err) {
      toast(`Couldn't load the 3D buildings: ${err.message || err}`);
    }
  }
  if (state.osm) state.osm.show = want;
  if (want && state.osm) await new Promise((resolve) => {
    const off = state.osm.allTilesLoaded.addEventListener(() => { off(); resolve(); });
    setTimeout(() => { off(); resolve(); }, 6000);
  });
}

function tilesSettled(ms) {
  if (!state.tileset) return Promise.resolve();
  return new Promise((resolve) => {
    const off = state.tileset.allTilesLoaded.addEventListener(() => {
      off();
      resolve();
    });
    setTimeout(() => {
      off();
      resolve();
    }, ms);
  });
}

// ---------- flying a city ----------

async function fly(city) {
  state.city = city;
  state.paused = true;
  localStorage.setItem("fly.last", city.id);
  $("loading-flag").textContent = city.flag;
  $("loading-title").textContent = `Flying to ${city.name}`;
  $("loading-note").textContent = "Checking the weather";
  $("loading").hidden = false;
  document.body.classList.remove("picking");
  $("city-name").textContent = city.name;
  $("over").textContent = "";
  status("");
  try {
    await ensureViewer();
  } catch (err) {
    $("loading").hidden = true;
    document.body.classList.add("picking");
    toast(/401|unauthor|token/i.test(String(err)) ? "Cesium didn't accept the token. Check it in ⚙️ Settings." : `Couldn't start the 3D view: ${err.message || err}`, 7000);
    return;
  }
  state.viewer.useDefaultRenderLoop = true;

  state.fx = null;
  const weather = await fetchJSON(weatherURL(city.lat, city.lng), 5000);
  if (weather) state.fx = effects(weather);
  state.offset = state.fx?.offset ?? tzOffset(city.tz) ?? Math.round(city.lng / 15) * 3600;
  setLive();

  const base = state.photoreal ? (state.fx?.elevation ?? 0) : 0;
  state.bird = newBird({ lat: city.lat, lng: city.lng, height: base + 320, heading: rad(city.heading) });
  state.hovering = true;
  state.look = { yaw: 0, pitch: rad(-16) };
  state.ground = state.baseGround = base;
  state.aheadGround = NaN;
  placeCamera(0);

  if (state.photoreal) {
    $("loading-note").textContent = "Loading the city";
    await tilesSettled(touch ? 9000 : 7000);
    try {
      const [spot] = await withTimeout(state.viewer.scene.sampleHeightMostDetailed([C.Cartographic.fromDegrees(city.lng, city.lat)], exclude()), 6000);
      if (Number.isFinite(spot?.height)) {
        state.ground = state.baseGround = spot.height;
        state.bird.height = spot.height + 240;
      }
    } catch {}
  }

  await showBuildings(city);

  clearPlaces();
  loadPlaces(city);
  dressSky();
  applyMarkers();
  $("loading").hidden = true;
  state.last = performance.now();
  state.paused = false;
  status(takeOffHint());
  toast(touch ? "Flap to fly and climb, stop to glide down. Steer with the left pad, drag anywhere to look around." : "Space flaps; stop flapping to glide down. A/D turn, W/S climb or dive, drag to look around.", 6000);
}

function toPicker() {
  leaveHeadset();
  state.paused = true;
  if (state.viewer) state.viewer.useDefaultRenderLoop = false;
  document.body.classList.add("picking");
  stopWeatherFx();
  renderCities();
}
$("to-cities").addEventListener("click", toPicker);

async function fetchJSON(url, ms) {
  try {
    const res = await withTimeout(fetch(url, { headers: { Accept: "application/json" } }), ms);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("timed out")), ms))]);
}

function tzOffset(tz) {
  if (!tz) return null;
  try {
    const now = new Date();
    const there = new Date(now.toLocaleString("en-US", { timeZone: tz }));
    const here = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
    return Math.round((there - here) / 60000) * 60;
  } catch {
    return null;
  }
}

// ---------- every frame ----------

function frame() {
  const now = performance.now();
  const dt = (now - state.last) / 1000;
  state.last = now;
  const b = state.bird;
  if (!b || state.paused) return;
  state.frame++;
  if (state.frame % 3 === 0) sampleGround();

  const head = state.vr?.pose;
  const steer = head ? gazeSteer(state.vr.anchor + head.yaw, b.heading) : input.right - input.left || input.stick.x;
  const pitch = head ? gazePitch(head.pitch) : input.up - input.down || -input.stick.y;
  if (state.hovering) {
    if (!(input.flapHeld || input.flapTap)) {
      placeCamera(dt);
      if (state.frame % 2 === 0) drawLabels();
      if (state.frame % 15 === 0) miniMap();
      return;
    }
    state.hovering = false;
    status("");
  }
  const wind = prefs.weather && state.fx ? { e: state.fx.wind.e * WIND_SHARE, n: state.fx.wind.n * WIND_SHARE } : null;
  const wasPerched = b.perched;
  const env = { ground: state.ground, aheadGround: state.aheadGround, wind, pace: prefs.pace };
  const ev = { flapped: false, bonk: false, landed: false, ceiling: false };
  // Slow frames take several small steps so the bird keeps real time.
  for (let left = Math.min(dt, 0.25); left > 1e-4; left -= 1 / 30) {
    const e = step(b, { flap: input.flapHeld || input.flapTap, steer, pitch }, Math.min(left, 1 / 30), env);
    for (const k in ev) ev[k] ||= e[k];
    if (e.flapped) input.flapTap = false;
  }
  if (ev.flapped) beat();
  if (ev.bonk && !frame.bonked) {
    frame.bonked = true;
    toast("Bonk! 🐦 Flap to climb over it.");
    setTimeout(() => (frame.bonked = false), 2500);
  }
  if (b.perched) status(state.vr ? "Perched · nod to take off" : "Perched · flap to take off");
  else if (wasPerched || ev.ceiling) status(ev.ceiling ? "That's as high as birds go · glide down" : "");
  else if (!$("status").hidden && !ev.ceiling) status("");

  placeCamera(dt);
  if (state.frame % 2 === 0) drawLabels();
  if (state.frame % 6 === 0) gauges();
  if (state.frame % 30 === 0) {
    skyLight();
    refinePlaces();
  }
  if (state.frame % 15 === 0) miniMap();
  if (state.frame % 60 === 0) whereAmI();
}

function sampleGround() {
  const scene = state.viewer.scene;
  const b = state.bird;
  if (!scene.sampleHeightSupported) return;
  const spot = C.Cartographic.fromDegrees(b.lng, b.lat);
  const here = plausible(scene.sampleHeight(spot, exclude()));
  if (here !== undefined) state.ground = here;
  else if (!sampleGround.busy) {
    // The quick sample only sees tiles already drawn; far below a cliff or
    // summit they may not be, so ask for the detailed tiles instead.
    sampleGround.busy = true;
    withTimeout(scene.sampleHeightMostDetailed([spot], exclude()), 4000)
      .then(([s]) => {
        const h = plausible(s?.height);
        if (h !== undefined && state.bird === b) state.ground = h;
      })
      .catch(() => {})
      .finally(() => (sampleGround.busy = false));
  }
  if (b.perched) {
    state.aheadGround = NaN;
    return;
  }
  const a = ahead(b, 0.5, prefs.pace);
  const there = plausible(scene.sampleHeight(C.Cartographic.fromDegrees(a.lng, a.lat), exclude()));
  state.aheadGround = there === undefined ? NaN : there;
}

// plausible drops height samples no place on Earth could have (a hit on the
// sky, or a miss far below), so a flight that starts on a summit can still
// glide all the way down to the valley.
function plausible(h) {
  return Number.isFinite(h) && h > -450 && h < 9000 ? h : undefined;
}

function placeCamera(dt) {
  const b = state.bird;
  state.roll += (b.bank * 0.22 - state.roll) * Math.min(1, dt * 3);
  const head = state.vr?.pose;
  // In the headset the camera is the wearer's head, exactly; anything else
  // moving the view makes people queasy.
  const orientation = head
    ? { heading: state.vr.anchor + head.yaw, pitch: clamp(head.pitch, -1.5, 1.5), roll: head.roll }
    : { heading: b.heading + state.look.yaw, pitch: clamp(state.look.pitch + b.path * 0.4, -1.5, 1.45), roll: state.roll };
  state.viewer.scene.camera.setView({ destination: C.Cartesian3.fromDegrees(b.lng, b.lat, b.height), orientation });
  document.body.style.setProperty("--bank", `${(b.bank * 180) / Math.PI}deg`);
  const heading = (((orientation.heading * 180) / Math.PI) % 360 + 360) % 360;
  $("compass-tape").style.transform = `translateX(${-(heading + 360) * 4}px)`;
}

function gauges() {
  const b = state.bird;
  const above = Math.max(0, b.height - state.ground);
  $("g-alt").textContent = b.perched ? "Perched" : prefs.feet ? `${Math.round(above * 3.281).toLocaleString()} ft` : `${Math.round(above).toLocaleString()} m`;
  const v = b.speed * prefs.pace;
  $("g-spd").textContent = prefs.feet ? `${Math.round(v * 2.237)} mph` : `${Math.round(v * 3.6)} km/h`;
}

function beat() {
  if (navigator.vibrate && touch) navigator.vibrate(8);
}

// ---------- controls ----------

const KEYS = { KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down" };

addEventListener("keydown", (e) => {
  if (document.body.classList.contains("picking") || e.target.closest?.("input, dialog")) return;
  if (e.code === "Space") {
    e.preventDefault();
    if (!input.flapHeld) input.flapTap = true;
    input.flapHeld = true;
  } else if (KEYS[e.code]) {
    e.preventDefault();
    input[KEYS[e.code]] = 1;
  } else if (e.code === "KeyM") toggleMarkers();
  else if (e.code === "KeyR") state.look = { yaw: 0, pitch: rad(-16) };
  else if (e.code === "KeyT") openTime();
  else if (e.code === "Slash" || e.code === "KeyF") {
    e.preventDefault();
    openFlySearch();
  }
  else if (e.code === "Escape") state.vr ? leaveHeadset() : toPicker();
});
addEventListener("keyup", (e) => {
  if (e.code === "Space") input.flapHeld = false;
  else if (KEYS[e.code]) input[KEYS[e.code]] = 0;
});
addEventListener("blur", () => Object.assign(input, { left: 0, right: 0, up: 0, down: 0, flapHeld: false }));

function attachLook(canvas) {
  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const k = touch ? 0.0035 : 0.004;
    state.look.yaw += (e.clientX - drag.x) * k;
    state.look.pitch = clamp(state.look.pitch - (e.clientY - drag.y) * k, -1.5, 1.45);
    drag.x = e.clientX;
    drag.y = e.clientY;
  });
  const end = (e) => {
    if (drag && e.pointerId === drag.id) drag = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    state.look.pitch = clamp(state.look.pitch - e.deltaY * 0.002, -1.5, 1.45);
  }, { passive: false });
  canvas.addEventListener("dblclick", () => (state.look = { yaw: 0, pitch: rad(-16) }));
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());
}

(function stick() {
  const pad = $("stick");
  const knob = $("knob");
  let id = null;
  const move = (e) => {
    const r = pad.getBoundingClientRect();
    const radius = r.width / 2;
    let x = (e.clientX - r.left - radius) / radius;
    let y = (e.clientY - r.top - radius) / radius;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    // A dead zone and a soft curve, so small thumb movements make small turns.
    const soft = (v) => (Math.abs(v) < 0.15 ? 0 : Math.sign(v) * ((Math.abs(v) - 0.15) / 0.85) ** 2);
    input.stick = { x: soft(x), y: soft(y) };
    knob.style.transform = `translate(${x * radius * 0.6}px, ${y * radius * 0.6}px)`;
  };
  pad.addEventListener("pointerdown", (e) => {
    id = e.pointerId;
    move(e);
    try {
      pad.setPointerCapture(id);
    } catch {}
  });
  pad.addEventListener("pointermove", (e) => e.pointerId === id && move(e));
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    input.stick = { x: 0, y: 0 };
    knob.style.transform = "";
  };
  pad.addEventListener("pointerup", end);
  pad.addEventListener("pointercancel", end);
})();

(function flapButton() {
  const btn = $("flap");
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    input.flapTap = true;
    input.flapHeld = true;
    btn.classList.add("down");
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {}
  });
  const up = () => {
    input.flapHeld = false;
    btn.classList.remove("down");
  };
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  btn.addEventListener("contextmenu", (e) => e.preventDefault());
})();

// ---------- headset mode ----------
// The phone goes in a VR viewer: the view splits into one picture per eye,
// the head looks around and steers, and a nod flaps.

const HOLD_TO_LEAVE = 1200;

async function enterHeadset() {
  if (state.vr || !state.viewer || !state.bird) return;
  const DOE = window.DeviceOrientationEvent;
  if (typeof DOE?.requestPermission === "function") {
    const ok = await DOE.requestPermission().catch(() => "denied");
    if (ok !== "granted") return toast("Headset mode needs motion access to follow your head. Allow it and try again.", 6000);
  }
  try {
    await document.documentElement.requestFullscreen?.({ navigationUI: "hide" });
    await screen.orientation?.lock?.("landscape");
  } catch {}
  const scene = state.viewer.scene;
  state.vr = { pose: null, anchor: state.bird.heading, nod: newNod(), fov: scene.camera.frustum.fov, sse: state.tileset?.maximumScreenSpaceError, fullscreen: !!document.fullscreenElement };
  try {
    state.vr.wake = await navigator.wakeLock?.request("screen");
  } catch {}
  scene.useWebVR = true;
  // Cesium's own head tracking would fight ours.
  scene._deviceOrientationCameraController?.destroy();
  scene._deviceOrientationCameraController = undefined;
  // Negative puts the left eye's picture on the left; a far focal length keeps
  // the eyes parallel, as headset lenses expect.
  scene.eyeSeparation = -0.5;
  scene.focalLength = 1e6;
  scene.camera.frustum.fov = rad(90);
  if (state.tileset) state.tileset.maximumScreenSpaceError = 24;
  state.lens.enabled = true;
  closeFlySearch();
  document.body.classList.add("vr");
  Object.assign(input, { left: 0, right: 0, up: 0, down: 0, flapHeld: false, stick: { x: 0, y: 0 } });
  addEventListener("deviceorientation", onHead);
  vrSay("Look where you want to go\nNod to flap\nHold a finger on the screen to leave", 7000);
  setTimeout(() => {
    if (state.vr && !state.vr.pose) vrSay("This phone isn't sharing its motion sensors\nTap the screen to flap, hold to leave", 7000);
  }, 2500);
}

function leaveHeadset() {
  const vr = state.vr;
  if (!vr) return;
  state.vr = null;
  removeEventListener("deviceorientation", onHead);
  const scene = state.viewer.scene;
  scene.useWebVR = false;
  scene.camera.frustum.fov = vr.fov;
  if (state.tileset && vr.sse) state.tileset.maximumScreenSpaceError = vr.sse;
  state.lens.enabled = false;
  document.body.classList.remove("vr");
  $("vr-msg").classList.remove("show");
  if (state.bird) state.look = { yaw: wrapPi(vr.anchor + (vr.pose?.yaw ?? 0) - state.bird.heading), pitch: rad(-16) };
  vr.wake?.release().catch(() => {});
  try {
    screen.orientation?.unlock?.();
  } catch {}
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  if (state.hovering) status(takeOffHint());
}

function onHead(e) {
  const vr = state.vr;
  if (!vr || e.alpha == null || !state.bird) return;
  const angle = screen.orientation?.angle ?? window.orientation ?? 90;
  const pose = headPose(e.alpha, e.beta, e.gamma, angle);
  // The first reading lines the head up with the way the bird is facing.
  if (!vr.pose) vr.anchor = state.bird.heading - pose.yaw;
  vr.pose = pose;
  if (nodStep(vr.nod, pose.pitch, e.timeStamp / 1000)) input.flapTap = true;
}

$("headset").addEventListener("click", enterHeadset);

(function headsetTouch() {
  const pad = $("vr-touch");
  let hold = null;
  pad.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    hold = setTimeout(() => {
      hold = null;
      leaveHeadset();
    }, HOLD_TO_LEAVE);
  });
  const up = () => {
    if (!hold) return;
    clearTimeout(hold);
    hold = null;
    input.flapTap = true;
  };
  pad.addEventListener("pointerup", up);
  pad.addEventListener("pointercancel", () => hold && (clearTimeout(hold), (hold = null)));
  pad.addEventListener("contextmenu", (e) => e.preventDefault());
})();

// Leaving fullscreen (the back gesture) leaves the headset too.
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && state.vr?.fullscreen) leaveHeadset();
  if (document.fullscreenElement && state.vr) state.vr.fullscreen = true;
});

// ---------- time of day ----------

function clockMs() {
  return state.viewer ? C.JulianDate.toDate(state.viewer.clock.currentTime).getTime() : Date.now();
}

function setClock(ms) {
  if (state.viewer) state.viewer.clock.currentTime = C.JulianDate.fromDate(new Date(ms));
  skyLight();
}

function setLive() {
  state.live = true;
  setClock(Date.now());
}

function setHour(hour) {
  state.live = false;
  setClock(atLocalHour(Date.now(), state.offset, hour));
}

// sunHour finds today's sunrise or sunset in the city as a local hour.
function sunHour(rising) {
  const lat = state.bird?.lat ?? state.city.lat;
  const lng = state.bird?.lng ?? state.city.lng;
  let prev = sunElevation(atLocalHour(Date.now(), state.offset, 0), lat, lng);
  for (let h = 0.1; h <= 24; h += 0.1) {
    const e = sunElevation(atLocalHour(Date.now(), state.offset, h), lat, lng);
    if (rising ? prev < 0 && e >= 0 : prev >= 0 && e < 0) return h;
    prev = e;
  }
  return rising ? 6.5 : 18;
}

function skyLight() {
  const b = state.bird || state.city;
  if (!b) return;
  const ms = clockMs();
  const elev = sunElevation(ms, b.lat, b.lng);
  state.grade = grade(elev, prefs.weather && state.fx ? state.fx.gloom : 0);
  const p = phase(elev);
  $("time-chip").textContent = `${p.icon} ${clock(localHour(ms, state.offset))}${state.live ? "" : " ⏱"}`;
  $("time-chip").title = state.live ? `${p.label}, live in ${state.city?.name}` : `${p.label}, chosen time`;
  const day = clamp((elev + 6) / 16, 0, 1);
  if (state.clouds) for (let i = 0; i < state.clouds.length; i++) state.clouds.get(i).brightness = 0.55 + day * 0.45;
  $("haze").style.setProperty("--day", day.toFixed(2));
  if ($("time-dlg").open) syncTimeDialog();
}

function openTime() {
  $("time-city").textContent = state.city ? `in ${state.city.name}` : "";
  syncTimeDialog();
  $("time-dlg").showModal();
}

function syncTimeDialog() {
  const h = localHour(clockMs(), state.offset);
  $("time-slider").value = h.toFixed(2);
  $("time-now").textContent = `${phase(sunElevation(clockMs(), (state.bird || state.city).lat, (state.bird || state.city).lng)).icon} ${clock(h)}${state.live ? " · live" : ""}`;
}

$("time-chip").addEventListener("click", openTime);
$("time-slider").addEventListener("input", (e) => setHour(Number(e.target.value)));
document.querySelectorAll("[data-hour]").forEach((b) =>
  b.addEventListener("click", () => {
    const v = b.dataset.hour;
    if (v === "live") setLive();
    else if (v === "sunrise") setHour(sunHour(true) + 0.3);
    else if (v === "sunset") setHour(sunHour(false) - 0.4);
    else setHour(Number(v));
  }));

// ---------- weather ----------

function dressSky() {
  const fx = prefs.weather ? state.fx : null;
  const scene = state.viewer.scene;
  const chip = $("wx-chip");
  chip.hidden = !state.fx;
  if (state.fx) {
    const t = state.fx.temp;
    const temp = t == null ? "" : prefs.feet ? `${Math.round((t * 9) / 5 + 32)}°F` : `${Math.round(t)}°C`;
    chip.textContent = `${state.fx.icon} ${temp}`;
    chip.title = `${state.fx.label}, wind ${Math.round(state.fx.windSpeed * (prefs.feet ? 2.237 : 3.6))} ${prefs.feet ? "mph" : "km/h"} (live)`;
  }
  scene.fog.density = 0.00012 + (fx?.haze || 0) * 0.0009;
  $("haze").style.opacity = String((fx?.haze || 0) * 0.55);

  state.clouds.removeAll();
  const n = Math.round((fx?.clouds || 0) * 40);
  const { lat, lng } = state.city;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const d = 600 + Math.random() * 7000;
    const p = offsetDeg(lat, lng, d * Math.sin(a), d * Math.cos(a));
    const w = 500 + Math.random() * 900;
    state.clouds.add({
      position: C.Cartesian3.fromDegrees(p.lng, p.lat, state.baseGround + 550 + Math.random() * 650),
      scale: new C.Cartesian2(w, w * (0.22 + Math.random() * 0.12)),
      slice: 0.3 + Math.random() * 0.2,
      brightness: 1,
    });
  }
  skyLight();
  startWeatherFx(fx);
}

function offsetDeg(lat, lng, east, north) {
  return { lat: lat + (north / 6371008.8) * (180 / Math.PI), lng: lng + (east / (6371008.8 * Math.cos(rad(lat)))) * (180 / Math.PI) };
}

const wfx = { kind: null, parts: [], raf: 0 };

function startWeatherFx(fx) {
  stopWeatherFx();
  const kind = fx?.snow ? "snow" : fx?.rain ? "rain" : null;
  if (!kind) return;
  const canvas = $("weather-fx");
  const ctx = canvas.getContext("2d");
  const amount = kind === "snow" ? fx.snow : fx.rain;
  const resize = () => {
    canvas.width = innerWidth * devicePixelRatio;
    canvas.height = innerHeight * devicePixelRatio;
  };
  resize();
  wfx.kind = kind;
  wfx.resize = resize;
  addEventListener("resize", resize);
  const count = Math.round((kind === "snow" ? 120 : 160) + amount * (kind === "snow" ? 260 : 520));
  wfx.parts = Array.from({ length: count }, () => ({ x: Math.random(), y: Math.random(), z: 0.4 + Math.random() * 0.6 }));
  canvas.hidden = false;
  const draw = () => {
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    const slant = clamp((state.bird?.bank || 0) * -0.6 + 0.15, -0.6, 0.6);
    if (kind === "rain") {
      ctx.strokeStyle = "rgba(200,215,235,0.35)";
      ctx.lineWidth = devicePixelRatio;
      ctx.beginPath();
      for (const p of wfx.parts) {
        p.y += 0.035 * p.z;
        p.x += 0.035 * p.z * slant;
        if (p.y > 1) Object.assign(p, { y: -0.05, x: Math.random() });
        const x = (((p.x % 1) + 1) % 1) * W;
        const y = p.y * H;
        const len = 26 * p.z * devicePixelRatio;
        ctx.moveTo(x, y);
        ctx.lineTo(x + len * slant, y + len);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(255,255,255,0.8)";
      for (const p of wfx.parts) {
        p.y += 0.004 * p.z;
        p.x += 0.002 * Math.sin(p.y * 12 + p.z * 9) + 0.004 * slant;
        if (p.y > 1) Object.assign(p, { y: -0.02, x: Math.random() });
        ctx.beginPath();
        ctx.arc((((p.x % 1) + 1) % 1) * W, p.y * H, 2.2 * p.z * devicePixelRatio, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    wfx.raf = requestAnimationFrame(draw);
  };
  draw();
}

function stopWeatherFx() {
  cancelAnimationFrame(wfx.raf);
  if (wfx.resize) removeEventListener("resize", wfx.resize);
  const canvas = $("weather-fx");
  canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
  canvas.hidden = true;
  wfx.kind = null;
}

// ---------- markers ----------

function placesKey(city) {
  return `places-${city.id}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
}

async function loadPlaces(city) {
  const key = placesKey(city);
  let places = await getData(key);
  if (!places?.landmarks) {
    const res = await fetchJSON(placesURL(city.lat, city.lng, 8), 30000);
    if (!res) return;
    places = { at: new Date().toISOString(), ...parsePlaces(res) };
    putData(key, places).catch(() => {});
  }
  if (state.city !== city) return;
  addPlaces(places);
}

function clearPlaces() {
  $("labels").replaceChildren();
  state.placed = [];
}

function addPlaces({ landmarks = [], areas = [] }) {
  const base = state.baseGround;
  const layer = $("labels");
  const make = (p, area) => {
    const node = el("div", { className: area ? "tag area" : "tag" });
    if (area) node.textContent = p.name;
    else node.append(el("span", { className: "pin", textContent: p.icon }), el("span", { textContent: p.name }));
    node.title = p.about || "";
    layer.append(node);
    const lift = area ? 140 : 22;
    return { ...p, area, node, lift, far: area ? 15000 : clamp(2500 + p.fame * 70, 2500, 14000), near: area ? 500 : 0, pos: C.Cartesian3.fromDegrees(p.lng, p.lat, base + (area ? 160 : 60)), settled: false, w: 0 };
  };
  for (const p of landmarks) state.placed.push(make(p, false));
  for (const a of areas) state.placed.push(make(a, true));
  applyMarkers();
}

const toWindow = C && (C.SceneTransforms.worldToWindowCoordinates || C.SceneTransforms.wgs84ToWindowCoordinates);
const scratch = { win: null, to: null };

// drawLabels places the map labels over the 3D view, most famous first,
// skipping any that would overlap one already shown.
function drawLabels() {
  if (!prefs.markers || !state.placed.length) return;
  const scene = state.viewer.scene;
  const cam = scene.camera;
  const taken = [];
  scratch.to ??= new C.Cartesian3();
  for (const p of state.placed) {
    let show = false;
    const d = C.Cartesian3.distance(cam.positionWC, p.pos);
    if (d >= p.near && d <= p.far) {
      C.Cartesian3.subtract(p.pos, cam.positionWC, scratch.to);
      if (C.Cartesian3.dot(scratch.to, cam.directionWC) > 0) {
        scratch.win = toWindow(scene, p.pos, scratch.win);
        if (scratch.win) {
          if (!p.w) {
            p.node.style.display = "flex";
            p.w = p.node.offsetWidth || 120;
            p.h = p.node.offsetHeight || 26;
          }
          const scale = clamp(1.05 - d / 18000, 0.62, 1.05);
          const w = p.w * scale;
          const h = p.h * scale;
          const x = scratch.win.x - w / 2;
          const y = scratch.win.y - h - (p.area ? -h / 2 : 6);
          if (x > -w && y > -h && x < innerWidth && y < innerHeight && !taken.some((r) => x < r.x + r.w + 6 && x + w + 6 > r.x && y < r.y + r.h + 4 && y + h + 4 > r.y)) {
            taken.push({ x, y, w, h });
            p.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(3)})`;
            p.node.style.opacity = d > p.far * 0.8 ? String(((p.far - d) / (p.far * 0.2)).toFixed(2)) : "1";
            show = true;
          }
        }
      }
    }
    p.node.style.display = show ? "flex" : "none";
  }
}

// refinePlaces sits nearby labels on the real rooftops once that part of
// the city has loaded.
function refinePlaces() {
  const scene = state.viewer.scene;
  if (!prefs.markers || !scene.sampleHeightSupported || !state.bird) return;
  let budget = 4;
  for (const p of state.placed) {
    if (p.settled || budget <= 0) continue;
    const dLat = (p.lat - state.bird.lat) * 111000;
    const dLng = (p.lng - state.bird.lng) * 111000 * Math.cos(rad(p.lat));
    if (Math.hypot(dLat, dLng) > 3000) continue;
    budget--;
    const h = plausible(scene.sampleHeight(C.Cartographic.fromDegrees(p.lng, p.lat), exclude()));
    if (h === undefined) continue;
    p.pos = C.Cartesian3.fromDegrees(p.lng, p.lat, h + p.lift);
    p.settled = true;
  }
}

let mini = null;
function miniMap() {
  if (!prefs.markers || !state.bird || !window.L) return;
  if (!mini) {
    const map = L.map("minimap", { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, touchZoom: false });
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(map);
    const me = L.marker([0, 0], { icon: L.divIcon({ className: "me", html: '<div class="me-arrow">➤</div>', iconSize: [28, 28] }), interactive: false }).addTo(map);
    mini = { map, me, zoom: 15 };
    map.setView([state.bird.lat, state.bird.lng], 15);
  }
  const b = state.bird;
  const above = b.height - state.ground;
  const zoom = above > 900 ? 13 : above > 350 ? 14 : 15;
  mini.map.setView([b.lat, b.lng], zoom, { animate: false });
  mini.me.setLatLng([b.lat, b.lng]);
  const arrow = mini.me.getElement()?.firstChild;
  if (arrow) arrow.style.transform = `rotate(${(b.heading * 180) / Math.PI - 90}deg)`;
}

async function whereAmI() {
  const b = state.bird;
  if (!prefs.markers || !b) return;
  const now = Date.now();
  const moved = Math.hypot((b.lat - state.over.lat) * 111000, (b.lng - state.over.lng) * 111000 * Math.cos(rad(b.lat)));
  if (now - state.over.at < 12000 || (moved < 400 && state.over.at)) return;
  state.over = { at: now, lat: b.lat, lng: b.lng };
  const res = await fetchJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${b.lat.toFixed(5)}&lon=${b.lng.toFixed(5)}`, 6000);
  const name = overName(res);
  if (name) $("over").textContent = `over ${name}`;
}

function applyMarkers() {
  document.body.classList.toggle("no-markers", !prefs.markers);
  $("toggle-markers").setAttribute("aria-pressed", String(prefs.markers));
  if (prefs.markers && mini) setTimeout(() => mini.map.invalidateSize(), 50);
}

function toggleMarkers() {
  prefs.markers = !prefs.markers;
  savePrefs();
  applyMarkers();
  toast(prefs.markers ? "📍 Markers on" : "Markers off", 1500);
}
$("toggle-markers").addEventListener("click", toggleMarkers);

// ---------- settings ----------

$("open-settings").addEventListener("click", () => {
  document.querySelectorAll('input[name="pace"]').forEach((r) => (r.checked = Number(r.value) === prefs.pace));
  $("s-weather").checked = prefs.weather;
  $("s-feet").checked = prefs.feet;
  document.querySelectorAll('input[name="buildings"]').forEach((r) => (r.checked = r.value === prefs.buildings));
  $("s-token").value = state.shared.ionToken || "";
  $("settings").showModal();
});

$("settings").addEventListener("close", async () => {
  if ($("settings").returnValue !== "save") return;
  const pace = document.querySelector('input[name="pace"]:checked');
  if (pace) prefs.pace = Number(pace.value);
  const weatherChanged = prefs.weather !== $("s-weather").checked;
  const buildings = document.querySelector('input[name="buildings"]:checked')?.value || prefs.buildings;
  const buildingsChanged = buildings !== prefs.buildings;
  Object.assign(prefs, { weather: $("s-weather").checked, feet: $("s-feet").checked, buildings });
  savePrefs();
  if (state.viewer && state.city && weatherChanged) dressSky();
  if (state.viewer && state.city && buildingsChanged) showBuildings(state.city);
  const token = $("s-token").value.trim();
  if (token !== (state.shared.ionToken || "")) {
    try {
      state.shared = { ...state.shared, ionToken: token };
      await putData("settings", state.shared);
      toast("Token saved. Reloading…");
      setTimeout(() => location.reload(), 800);
    } catch (err) {
      toast(err.message);
    }
  }
});

// ---------- start ----------

function buildCompass() {
  const names = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
  const marks = [];
  for (let d = 0; d <= 1080; d += 15) {
    const n = names[d % 360];
    marks.push(el("span", { className: n ? `cardinal${n === "N" ? " north" : ""}` : "", textContent: n || "·" }));
  }
  $("compass-tape").replaceChildren(...marks);
}

(async function start() {
  buildCompass();
  applyMarkers();
  renderCities();
  setInterval(() => document.body.classList.contains("picking") && renderCities(), 30000);
  state.shared = (await getData("settings", {})) || {};
  $("setup").hidden = !!state.shared.ionToken;
  if (!C) toast("The 3D engine didn't load. Check the internet connection.", 8000);
})();
