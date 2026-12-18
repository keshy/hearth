// Chats live in the app's data on the home server, so every device in the
// house sees the same ones: an index ("threads") and one value per chat.

const INDEX = "threads";
const MAX_THREADS = 300;
const MAX_MESSAGES = 400;

const base = "/_api/data";

async function get(key, fallback) {
  const res = await fetch(`${base}/${key}`, { cache: "no-store" });
  if (res.status === 404) return fallback;
  if (!res.ok) throw new Error(`couldn't load ${key} (${res.status})`);
  return res.json();
}

async function put(key, value) {
  const res = await fetch(`${base}/${key}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value) });
  if (!res.ok) throw new Error(`couldn't save (${res.status})`);
}

async function del(key) {
  const res = await fetch(`${base}/${key}`, { method: "DELETE" });
  if (!res.ok && res.status !== 404) throw new Error(`couldn't delete (${res.status})`);
}

export function newId(now = Date.now()) {
  const r = crypto.getRandomValues(new Uint8Array(4));
  return now.toString(36) + [...r].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const threadKey = (id) => `t-${id}`;

export function cleanIndex(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && typeof t.id === "string" && /^[a-z0-9]{1,40}$/.test(t.id))
    .map((t) => ({ id: t.id, title: String(t.title || "New chat").slice(0, 60), emoji: String(t.emoji || "💬").slice(0, 8), created: Number(t.created) || 0, updated: Number(t.updated) || 0, preview: String(t.preview || "").slice(0, 120) }))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, MAX_THREADS);
}

// Replace or add one entry, newest first.
export function upsertIndex(list, entry) {
  return cleanIndex([entry, ...cleanIndex(list).filter((t) => t.id !== entry.id)]);
}

export const store = {
  async list() { return cleanIndex(await get(INDEX, [])); },
  async load(id) {
    const t = await get(threadKey(id), null);
    return t && Array.isArray(t.messages) ? t : { id, messages: [] };
  },
  // Saves the chat, then its index entry (read fresh, so another device's
  // chats aren't lost).
  async save(thread, meta) {
    const messages = thread.messages.slice(-MAX_MESSAGES);
    await put(threadKey(thread.id), { id: thread.id, messages });
    const last = messages[messages.length - 1];
    const entry = { id: thread.id, title: meta.title, emoji: meta.emoji, created: meta.created, updated: Date.now(), preview: last ? last.text.slice(0, 120) : "" };
    const list = upsertIndex(await get(INDEX, []), entry);
    await put(INDEX, list);
    return list;
  },
  async remove(id) {
    await del(threadKey(id));
    const list = cleanIndex(await get(INDEX, [])).filter((t) => t.id !== id);
    await put(INDEX, list);
    return list;
  },
};
