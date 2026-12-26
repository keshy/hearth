// The journal lives in the app's data on the home server, so both of us see
// the same one.
//   settings   {home, currency, people: [a, b], taste: {text, read, at},
//               leave, trips, yearBudget, saved, us, skip, school}
//   days       {list: [{id, name, start, end, kind}]} our own holidays, breaks and dates at home
//   p-<id>     one place: {id, ask, asks, added, by, status, want, plan,
//               earlier, trip, notes, poster}
// Each place has its own key, and changes are made to a freshly loaded copy,
// so two people editing different things don't undo each other.

const base = "/_api/data";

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

export function newId(now = Date.now()) {
  const r = crypto.getRandomValues(new Uint8Array(3));
  return now.toString(36) + [...r].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const DEFAULTS = {
  home: "", currency: "USD", people: ["", ""], taste: { text: "", read: null, at: 0 },
  leave: 15, trips: 2, yearBudget: 0, saved: 0, us: true, skip: [], school: true,
};

const PLACE = /^p-[a-z0-9]+$/;

export const journal = {
  async load() {
    const res = await fetch(base, { cache: "no-store" });
    if (!res.ok) throw new Error(`couldn't open the journal (${res.status})`);
    const keys = ((await res.json()).keys || []).filter((k) => PLACE.test(k));
    const [settings, days, ...places] = await Promise.all([get("settings", {}), get("days", { list: [] }), ...keys.map((k) => get(k, null))]);
    return {
      settings: { ...DEFAULTS, ...settings },
      days: Array.isArray(days?.list) ? days.list : [],
      places: places.filter((p) => p?.id).sort((a, b) => b.added - a.added),
    };
  },

  async changeSettings(fn) {
    const s = { ...DEFAULTS, ...(await get("settings", {})) };
    fn(s);
    await put("settings", s);
    return s;
  },

  async changeDays(fn) {
    const list = fn((await get("days", { list: [] })).list || []);
    await put("days", { list });
    return list;
  },

  async addPlace(p) {
    await put(`p-${p.id}`, p);
    return p;
  },

  // changePlace returns null if the other person removed the place meanwhile.
  async changePlace(id, fn) {
    const p = await get(`p-${id}`, null);
    if (!p) return null;
    fn(p);
    await put(`p-${id}`, p);
    return p;
  },

  async removePlace(p) {
    const res = await fetch(`${base}/p-${p.id}`, { method: "DELETE" });
    if (!res.ok && res.status !== 404) throw new Error(`couldn't remove it (${res.status})`);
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
