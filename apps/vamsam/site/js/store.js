// The family, kept on the home server and nowhere else:
//   trees        {list: [{id, name, by, at}]}
//   profiles     {list: [{id, name, person, trees: [tree id]}]}
//   people-NN    {id: person}, everyone spread over 32 values (see model.js)
// Photos are the app's pictures; loops and recordings its clips. Every save
// says which version it read and is redone if someone else saved meanwhile,
// so two people can add to the same tree at once.
import { step } from "./model.js";

const base = "/_api/data";
const SHARD = /^people-\d\d$/;
export const shardOf = (id) => `people-${String(parseInt(id.at(-1), 36) % 32).padStart(2, "0")}`;

async function read(key, fallback) {
  const res = await fetch(`${base}/${key}`, { cache: "no-store" });
  if (res.status === 404) return { value: fallback, version: "" };
  if (!res.ok) throw new Error(`couldn't load the family (${res.status})`);
  return { value: await res.json(), version: res.headers.get("Data-Version") || "" };
}

async function edit(key, fallback, fn) {
  for (let i = 0; i < 8; i++) {
    const { value, version } = await read(key, fallback), next = fn(structuredClone(value));
    const res = await fetch(`${base}/${key}`, { method: "PUT", headers: { "Content-Type": "application/json", ...(version && { "If-Data-Version": version }) }, body: JSON.stringify(next) });
    if (res.ok) return next;
    if (res.status !== 412) throw new Error((await res.json().catch(() => ({}))).error || `couldn't save (${res.status})`);
  }
  throw new Error("someone else is changing this too; try again");
}

export async function loadAll() {
  const res = await fetch(base, { cache: "no-store" });
  if (!res.ok) throw new Error(`couldn't open the family (${res.status})`);
  const keys = (await res.json()).keys || [], list = (k) => (keys.includes(k) ? read(k, { list: [] }) : { value: {} });
  const [trees, profiles, ...parts] = await Promise.all([list("trees"), list("profiles"), ...keys.filter((k) => SHARD.test(k)).map((k) => read(k, {}))]);
  return { trees: trees.value.list || [], profiles: profiles.value.list || [], records: Object.assign({}, ...parts.map((p) => p.value)) };
}

// saveSteps stores a change (see model.js). New people go in before the
// links to them, so a save cut short leaves nothing pointing at nobody.
export async function saveSteps(steps) {
  const sorted = [...steps.filter((s) => s.make), ...steps.filter((s) => !s.make)], groups = new Map();
  for (const s of sorted) { const k = shardOf(s.id); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); }
  for (const [key, list] of groups) {
    await edit(key, {}, (people) => {
      for (const s of list) { const p = step(people[s.id], s); if (p) people[s.id] = p; else delete people[s.id]; }
      return people;
    });
  }
}

const editList = (key) => async (fn) => (await edit(key, { list: [] }, (v) => ({ list: fn(v.list || []) }))).list;
export const changeTrees = editList("trees");
export const changeProfiles = editList("profiles");

// ---------- pictures and clips ----------

export const photoURL = (key) => (key ? `/_api/image/files/${key}.jpg?v=1` : "");
export const clipURL = (key, v = 1) => (key ? `/_api/video/files/${key}?v=${v}` : "");

async function ok(res, what) {
  if (res.ok) return res;
  const e = new Error((await res.json().catch(() => ({}))).error || `${what} (${res.status})`);
  e.status = res.status;
  throw e;
}
const JSON_HEAD = { "Content-Type": "application/json" };

export const putPhoto = async (key, blob) => ok(await fetch(`/_api/image/files/${key}.jpg`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: blob }), "couldn't keep the photo");
export const putClip = async (key, blob) => ok(await fetch(`/_api/video/files/${key}`, { method: "PUT", headers: { "Content-Type": blob.type || "application/octet-stream" }, body: blob }), "couldn't keep the recording");
// openLink has the home server fetch what a link leads to, as the page itself
// may not. want is "picture" or "recording". Returns the file, or an album's
// {title, items: [{url, video}]} to choose from.
export async function openLink(url, want) {
  const res = await ok(await fetch("/_api/link", { method: "POST", headers: JSON_HEAD, body: JSON.stringify({ url, want }) }), "couldn't open that link");
  return res.headers.get("Content-Type")?.startsWith("application/json") ? res.json() : res.blob();
}
export const linkThumb = (url) => `/_api/link/thumb?url=${encodeURIComponent(url)}`;
export const dropPhoto = (key) => key && fetch(`/_api/image/files/${key}.jpg`, { method: "DELETE" }).catch(() => {});
export const dropClip = (key) => key && fetch(`/_api/video/files/${key}`, { method: "DELETE" }).catch(() => {});

async function wait(url, key, field, minutes) {
  for (const end = Date.now() + minutes * 60000; Date.now() < end; await new Promise((r) => setTimeout(r, 3000))) {
    const res = await fetch(`${url}?keys=${key}`, { cache: "no-store" }).catch(() => null);
    const st = res?.ok && (await res.json())[field]?.[key];
    if (st?.state === "done") return st;
    if (st?.state === "error") throw new Error(st.error || "it didn't work");
    if (st?.state === "missing") throw new Error("the home server restarted while it was being made; try again");
  }
  throw new Error("it's taking too long; look again later");
}

export async function paintPicture(key, prompt, refs) {
  await ok(await fetch("/_api/image/jobs", { method: "POST", headers: JSON_HEAD, body: JSON.stringify({ jobs: [{ key, prompt, refs, aspect: "3:4", high: true }] }) }), "couldn't start painting");
  return wait("/_api/image/jobs", key, "images", 8);
}

export async function startLoop(key, still, prompt) {
  await ok(await fetch("/_api/video/jobs", { method: "POST", headers: JSON_HEAD, body: JSON.stringify({ key, still, prompt, aspect: "9:16", seconds: 8 }) }), "couldn't start");
}
export const loopDone = (key) => wait("/_api/video/jobs", key, "videos", 25);
export async function loopStates(keys) {
  if (!keys.length) return {};
  const res = await fetch(`/_api/video/jobs?keys=${keys.join(",")}`, { cache: "no-store" });
  return res.ok ? (await res.json()).videos || {} : {};
}

// ---------- voices ----------

export async function voices() {
  const res = await fetch("/_api/voice", { cache: "no-store" }).catch(() => null);
  return res?.ok ? res.json() : { ready: false, setup: "", voices: {} };
}
export const makeVoice = async (id, clips, consent) => ok(await fetch(`/_api/voice/${id}`, { method: "PUT", headers: JSON_HEAD, body: JSON.stringify({ clips, consent }) }), "couldn't make the voice");
export const dropVoice = async (id) => ok(await fetch(`/_api/voice/${id}`, { method: "DELETE" }), "couldn't delete the voice");
