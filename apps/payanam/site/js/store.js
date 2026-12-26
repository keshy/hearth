// The journal lives in the app's data on the home server, so both of us see
// the same one.
//   settings   {home, currency, people: [a, b], taste: {text, read, at},
//               leave, trips, yearBudget, saved, us, skip, school}
//   days       {list: [{id, name, start, end, kind}]} our own holidays, breaks and dates at home
//   p-<id>     one place: {id, ask, asks, added, by, status, want, plan,
//               earlier, trip, notes, lock} (lock: see js/lock.js), and what
//               it's waiting for (see js/worker.js)
//   watch-<id> what the server should look up prices for, once it's locked
//   fares-<id> the prices it found, written by the server
// Each place has its own key, and changes are made to a freshly loaded copy,
// so two people editing different things don't undo each other.

const base = "/_api/data";

async function read(key, fallback) {
  const res = await fetch(`${base}/${key}`, { cache: "no-store" });
  if (res.status === 404) return { value: fallback, version: "" };
  if (!res.ok) throw new Error(`couldn't load ${key} (${res.status})`);
  return { value: await res.json(), version: res.headers.get("Data-Version") || "" };
}
const get = async (key, fallback) => (await read(key, fallback)).value;

// put returns false if the value has changed since the version given.
async function put(key, value, version = "") {
  const res = await fetch(`${base}/${key}`, { method: "PUT", headers: { "Content-Type": "application/json", ...(version && { "If-Data-Version": version }) }, body: JSON.stringify(value) });
  if (res.status === 412) return false;
  if (!res.ok) {
    const b = await res.json().catch(() => ({}));
    throw new Error(b.error || `couldn't save (${res.status})`);
  }
  return true;
}

// edit changes a stored value, starting over if the other phone or the
// server saved it in between. fn may return a value to store instead, and
// edit resolves null if there was nothing to change.
async function edit(key, fallback, fn) {
  for (let i = 0; i < 6; i++) {
    const { value, version } = await read(key, fallback);
    if (value === null) return null;
    const next = fn(value) || value;
    if (await put(key, next, version)) return next;
  }
  throw new Error("it kept changing; try again");
}

export function newId(now = Date.now()) {
  const r = crypto.getRandomValues(new Uint8Array(3));
  return now.toString(36) + [...r].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const DEFAULTS = {
  home: "", currency: "USD", people: ["", ""], taste: { text: "", read: null, at: 0 },
  leave: 15, trips: 2, yearBudget: 0, saved: 0, us: true, skip: [], school: true,
};

const PLACE = /^p-[a-z0-9]+$/, FARES = /^fares-[a-z0-9]+$/;

export const journal = {
  async load() {
    const res = await fetch(base, { cache: "no-store" });
    if (!res.ok) throw new Error(`couldn't open the journal (${res.status})`);
    const all = (await res.json()).keys || [], keys = all.filter((k) => PLACE.test(k));
    const priced = all.filter((k) => FARES.test(k));
    const [settings, days, reports, ...places] = await Promise.all([get("settings", {}), get("days", { list: [] }), Promise.all(priced.map((k) => get(k, null))), ...keys.map((k) => get(k, null))]);
    return {
      settings: { ...DEFAULTS, ...settings },
      days: Array.isArray(days?.list) ? days.list : [],
      places: places.filter((p) => p?.id).sort((a, b) => b.added - a.added),
      prices: Object.fromEntries(priced.map((k, i) => [k.slice(6), reports[i]]).filter(([, r]) => r)),
    };
  },

  async changeSettings(fn) {
    return edit("settings", {}, (v) => { const s = { ...DEFAULTS, ...v }; fn(s); return s; });
  },

  async changeDays(fn) {
    return (await edit("days", { list: [] }, (v) => ({ list: fn(v.list || []) }))).list;
  },

  async addPlace(p) {
    await put(`p-${p.id}`, p);
    return p;
  },

  // changePlace returns null if the other person removed the place meanwhile.
  async changePlace(id, fn) {
    return edit(`p-${id}`, null, (p) => { fn(p); return p; });
  },

  async watch(id, watch) { await put(`watch-${id}`, watch); },
  async unwatch(id) {
    for (const k of [`watch-${id}`, `fares-${id}`]) await fetch(`${base}/${k}`, { method: "DELETE" });
  },

  async removePlace(p) {
    const res = await fetch(`${base}/p-${p.id}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) throw new Error(`couldn't remove it (${res.status})`);
    if (p.lock) await this.unwatch(p.id).catch(() => {});
    const pictures = [`poster-${p.id}`, ...(p.notes || []).map((n) => n.photo).filter(Boolean)];
    await Promise.all(pictures.map(forgetPicture));
  },
};

// ---------- pictures ----------

export const pictureURL = (key, v) => `/_api/image/files/${key}.jpg${v ? `?v=${v}` : ""}`;

export async function paint(key, prompt) {
  const res = await fetch("/_api/image/jobs", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jobs: [{ key, prompt, aspect: "3:4" }] }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
}

// pictureStates resolves {key: {state, version, error}}.
export async function pictureStates(keys) {
  if (!keys.length) return {};
  const res = await fetch(`/_api/image/jobs?keys=${keys.join(",")}`, { cache: "no-store" });
  return res.ok ? (await res.json()).images || {} : {};
}

export async function forgetPicture(key) {
  await fetch(pictureURL(key), { method: "DELETE" }).catch(() => {});
}

// addPhoto shrinks a photo on the device and keeps it on the server.
export async function addPhoto(key, file, side = 1800) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("couldn't read that photo"))), "image/jpeg", 0.85));
  const res = await fetch(pictureURL(key), { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `couldn't keep the photo (${res.status})`);
}

// What the server is writing at the moment: {job id: {text, since}}.
export async function underway() {
  const res = await fetch("/_api/background", { cache: "no-store" });
  return res.ok ? (await res.json()).running || {} : {};
}

// ---------- live prices ----------

// Whether this house can look prices up: {ready, setup}.
export async function pricesReady() {
  try {
    const res = await fetch("/_api/fares", { cache: "no-store" });
    if (res.ok) return await res.json();
  } catch { /* off, as far as we know */ }
  return { ready: false, setup: "" };
}

export async function checkPrices(id) {
  const res = await fetch("/_api/fares/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(b.error || `HTTP ${res.status}`);
  return b;
}
