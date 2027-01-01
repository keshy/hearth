import assert from "node:assert/strict";
import test from "node:test";
import { FieldPresets } from "../site/cricket/sim/fielding/FieldSetting.js";

const legacy = "cricket.fields";
const imported = "cricket.fields.shared.v1";
const layout = (name, angleDeg = 15) => ({
  name, keeperStandingUp: true,
  spots: Array.from({ length: 9 }, (_, i) => ({ angleDeg: angleDeg + i * 12, distance: 18 + i })),
});
const names = (SavedFields) => SavedFields.list().map(({ field }) => field.name);

function hearth(t) {
  const records = new Map();
  const writes = [];
  let activeStorage, version = 0, rejectNextWrite = false, failReads = false;
  t.mock.method(globalThis, "fetch", async (path, options) => {
    if (options.method === "PUT" && rejectNextWrite) {
      rejectNextWrite = false;
      return new Response(null, { status: 503 });
    }
    if (!options.method && failReads) return new Response(null, { status: 503 });
    if (path === "/_api/data") return Response.json({ keys: [...records.keys(), "hoops-league"] });
    const key = path.split("/").at(-1);
    const old = records.get(key);
    if (options.method === "PUT") {
      const ifVersion = options.headers["If-Data-Version"];
      if (ifVersion && ifVersion !== old?.version) return new Response(null, { status: 412 });
      writes.push({ key, ifVersion });
      records.set(key, { data: JSON.parse(options.body), version: String(++version) });
      return Response.json({}, { headers: { "Data-Version": String(version) } });
    }
    if (options.method === "DELETE") {
      records.delete(key);
      return Response.json({});
    }
    if (!old) return new Response(null, { status: 404 });
    return Response.json(old.data, { headers: { "Data-Version": old.version } });
  });
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => activeStorage.get(key) ?? null,
      setItem: (key, value) => activeStorage.set(key, value),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else delete globalThis.localStorage;
  });
  return {
    records, writes,
    use: (browser) => { activeStorage = browser.storage; },
    rejectWrite: () => { rejectNextWrite = true; },
    failReads: () => { failReads = true; },
    async browser(id, fields) {
      const storage = new Map();
      if (fields) storage.set(legacy, JSON.stringify({ v: 1, fields }));
      activeStorage = storage;
      const { SavedFields } = await import(`../site/cricket/game/core/SavedFields.js?${id}`);
      return { storage, SavedFields };
    },
  };
}

test("imports legacy layouts once, preserves their coordinates and shows them on a fresh device", async (t) => {
  const home = hearth(t);
  const layouts = [layout("opening"), layout("defend", 59)];
  const first = await home.browser("import", layouts);
  await first.SavedFields.refresh();
  assert.deepEqual(names(first.SavedFields), ["defend", "opening"]);
  assert.equal(first.storage.get(imported), "yes");
  assert.deepEqual(JSON.parse(first.storage.get(legacy)).fields, layouts);
  assert.deepEqual([...home.records.values()].map(({ data }) => data), layouts.map((value) => ({ v: 1, ...value })));

  const other = await home.browser("fresh");
  await other.SavedFields.refresh();
  assert.deepEqual(names(other.SavedFields), ["defend", "opening"]);
  const saved = other.SavedFields.list().find(({ field }) => field.name === "opening");
  assert.deepEqual(saved.field.spots.map(({ angleDeg, distance }) => ({ angleDeg, distance })), layouts[0].spots);
  await other.SavedFields.remove(saved.key);
  home.use(first);
  await first.SavedFields.refresh();
  assert.deepEqual(names(first.SavedFields), ["defend"]);
  assert.equal(home.writes.length, 2);
});

test("a failed migration retries and keeps distinct old layouts with the same name", async (t) => {
  const home = hearth(t);
  const existing = await home.browser("existing");
  await existing.SavedFields.save("opening", layout("opening", 8));

  const legacyBrowser = await home.browser("retry", [layout("opening", 26)]);
  home.rejectWrite();
  await assert.rejects(legacyBrowser.SavedFields.refresh(), /503/);
  assert.equal(legacyBrowser.storage.get(imported), undefined);
  assert.deepEqual(names(legacyBrowser.SavedFields), ["opening"]);
  await legacyBrowser.SavedFields.refresh();
  assert.deepEqual(names(legacyBrowser.SavedFields), ["opening", "opening (2)"]);
  assert.equal(home.records.size, 2);
});

test("keeps concurrent saves from separate devices and uses a data version to replace a field", async (t) => {
  const home = hearth(t);
  const first = await home.browser("one");
  const other = await home.browser("two");
  await Promise.all([
    first.SavedFields.save("short", layout("short")),
    other.SavedFields.save("deep", layout("deep")),
  ]);
  await other.SavedFields.refresh();
  assert.deepEqual(names(other.SavedFields), ["deep", "short"]);
  await other.SavedFields.save("DEEP", layout("DEEP", 45));
  assert.equal(home.records.size, 2);
  assert.ok(home.writes.at(-1).ifVersion);
  home.failReads();
  await assert.rejects(other.SavedFields.refresh(), /503/);
  assert.deepEqual(names(other.SavedFields), ["DEEP", "short"]);
});


test("keeps field naming, coordinates and keeper settings and enforces the shared limit", async (t) => {
  const home = hearth(t);
  const { SavedFields: fields } = await home.browser("limits", [{ name: "bad", spots: [] }]);
  await fields.refresh();
  assert.deepEqual(names(fields), []);

  const death = FieldPresets.deathOvers();
  death.keeperStandingUp = true;
  death.spots[0].playerId = "p1";
  assert.equal(await fields.save("  Death  trap ", death), "Death trap");
  assert.equal(await fields.save("", FieldPresets.paceAttacking()), "My field 1");
  assert.equal(fields.suggestName(), "My field 2");
  const saved = fields.list().find(({ field }) => field.name === "Death trap").field;
  assert.equal(saved.keeperStandingUp, true);
  assert.equal(saved.spots[0].playerId, "");
  assert.deepEqual(saved.spots.map(({ angleDeg, distance }) => [angleDeg, distance]),
    death.spots.map(({ angleDeg, distance }) => [+angleDeg.toFixed(2), +distance.toFixed(2)]));

  fields.MaxFields = 2;
  await assert.rejects(fields.save("One more", death), /already has 2/);
  assert.equal(await fields.save("death TRAP", FieldPresets.spinDefensive()), "death TRAP");
  assert.equal(home.records.size, 2);
});
