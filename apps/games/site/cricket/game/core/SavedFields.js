import { FieldSetting } from "../../sim/fielding/FieldSetting.js";

const LegacyKey = "cricket.fields";
const ImportedKey = "cricket.fields.shared.v1";
const Base = "/_api/data";
const Prefix = "cricket-field-";
const SharedKey = /^cricket-field-[a-f0-9]{32}$/;
const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const ordered = (a, b) => a.field.name.localeCompare(b.field.name) || (a.key ?? "").localeCompare(b.key ?? "");

function valid(field) {
  return field && typeof field.name === "string" && field.name.trim() &&
    Array.isArray(field.spots) && field.spots.length === 9 &&
    field.spots.every((spot) => Number.isFinite(spot?.angleDeg) && Number.isFinite(spot?.distance));
}

function encode(name, field) {
  return {
    name,
    keeperStandingUp: !!field.keeperStandingUp,
    spots: field.spots.map(({ angleDeg, distance }) => ({
      angleDeg: +angleDeg.toFixed(2), distance: +distance.toFixed(2),
    })),
  };
}

function legacyFields() {
  try {
    if (localStorage.getItem(ImportedKey) === "yes") return [];
    const old = JSON.parse(localStorage.getItem(LegacyKey) ?? "null");
    return Array.isArray(old?.fields) ? old.fields.filter(valid).map((f) => encode(f.name, f)) : [];
  } catch {
    return [];
  }
}

// The same old preset gets the same key across retries and browsers. A
// fresh save gets its own key so simultaneous first writes cannot collide.
async function legacyKey(field) {
  const content = JSON.stringify(encode(field.name.toLowerCase(), field));
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
  return Prefix + Array.from(new Uint8Array(hash, 0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function request(key, options = {}) {
  try {
    return await fetch(key ? `${Base}/${key}` : Base, {
      cache: "no-store", signal: AbortSignal.timeout?.(8000), ...options,
    });
  } catch {
    throw new Error("Couldn't connect to Hearth. Try again when the home server is reachable.");
  }
}

async function read(key) {
  const reply = await request(key);
  if (reply.status === 404) return null;
  if (!reply.ok) throw new Error(`Couldn't load a saved field (HTTP ${reply.status}).`);
  const data = await reply.json();
  if (data?.v !== 1 || !valid(data)) throw new Error("Hearth returned an unreadable field.");
  return { key, data: encode(data.name, data), version: reply.headers.get("Data-Version") };
}

async function write(key, field, version) {
  const reply = await request(key, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...(version && { "If-Data-Version": version }) },
    body: JSON.stringify({ v: 1, ...field }),
  });
  if (reply.status === 412) throw new Error("This field changed on another device. Open the field editor again before saving.");
  if (!reply.ok) throw new Error(`Couldn't save this field to Hearth (HTTP ${reply.status}).`);
  return { key, data: field, version: reply.headers.get("Data-Version") };
}

/** Household field presets. Spots stay batter-relative so they mirror for a left-hander. */
export class SavedFields {
  static MaxFields = 64;
  static MaxName = 24;
  static version = 0;

  static #shown;
  static #requests = Promise.resolve();

  static list() {
    // The original local data can still be used if the server is unreachable
    // before the first successful import. Never erase that original copy.
    return this.#shown ??= legacyFields().map((data) => ({ key: null, field: new FieldSetting(data) })).sort(ordered);
  }

  static cleanName(name) {
    return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, this.MaxName);
  }

  static suggestName() {
    return this.#availableName(this.list().map(({ field }) => field.name));
  }

  static #availableName(names) {
    let n = 1;
    while (names.some((name) => sameName(name, `My field ${n}`))) n++;
    return `My field ${n}`;
  }

  static #run(task) {
    const pending = this.#requests.then(task);
    this.#requests = pending.catch(() => {});
    return pending;
  }

  static #publish(records) {
    this.#shown = records.map(({ key, data }) => ({ key, field: new FieldSetting(data) })).sort(ordered);
    this.version++;
  }

  static async #load() {
    const response = await request();
    if (!response.ok) throw new Error(`Couldn't reach shared fields (HTTP ${response.status}).`);
    const { keys } = await response.json();
    if (!Array.isArray(keys)) throw new Error("Hearth did not return the saved field list.");
    const records = (await Promise.all(keys.filter((key) => SharedKey.test(key)).map(read))).filter(Boolean);

    const legacy = legacyFields();
    for (const field of legacy) {
      const key = await legacyKey(field);
      const already = records.some(({ key: id, data }) => id === key ||
        (sameName(data.name, field.name) && JSON.stringify(encode(field.name, data)) === JSON.stringify(field)));
      if (already) continue;
      // Preserve both layouts if two devices used the same name.
      let name = field.name;
      for (let n = 2; records.some(({ data }) => sameName(data.name, name)); n++) {
        const suffix = ` (${n})`;
        name = field.name.slice(0, this.MaxName - suffix.length) + suffix;
      }
      // Another browser can be importing the identical layout at the same time.
      const existing = await read(key);
      records.push(existing ?? await write(key, { ...field, name }));
    }

    if (legacy.length) {
      try { localStorage.setItem(ImportedKey, "yes"); } catch { /* a later refresh can safely retry */ }
    }
    this.#publish(records);
    return records;
  }

  static refresh() {
    return this.#run(() => this.#load());
  }

  static save(name, field) {
    // Copy the edited positions now, before any network request yields.
    const draft = encode(this.cleanName(name), field);
    return this.#run(async () => {
      const records = await this.#load();
      const finalName = draft.name || this.#availableName(records.map(({ data }) => data.name));
      const same = records.filter(({ data }) => sameName(finalName, data.name));
      if (same.length > 1) throw new Error("More than one field has that name. Use a new name or delete the extra field.");
      const current = same[0];
      if (!current && records.length >= this.MaxFields) {
        throw new Error(`The house already has ${this.MaxFields} saved fields. Delete one or reuse a name.`);
      }
      const key = current?.key ?? Prefix + crypto.randomUUID().replaceAll("-", "");
      const saved = await write(key, { ...draft, name: finalName }, current?.version);
      this.#publish([...records.filter((record) => record.key !== key), saved]);
      return finalName;
    });
  }

  static remove(key) {
    return this.#run(async () => {
      if (!SharedKey.test(key)) throw new Error("This field has not been copied to Hearth yet.");
      const records = await this.#load();
      if (!records.some((record) => record.key === key)) return;
      const reply = await request(key, { method: "DELETE" });
      if (!reply.ok && reply.status !== 404) throw new Error(`Couldn't delete this field (HTTP ${reply.status}).`);
      if (await read(key)) throw new Error("Hearth could not remove this field. Try again.");
      this.#publish(records.filter((record) => record.key !== key));
    });
  }
}
