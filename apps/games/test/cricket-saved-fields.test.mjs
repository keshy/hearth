import { test } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { SavedFields } = await import("../site/cricket/game/core/SavedFields.js");
const { FieldPresets } = await import("../site/cricket/sim/fielding/FieldSetting.js");

test("saved fields: save, list, replace by name, delete", () => {
  store.clear();
  assert.deepEqual(SavedFields.list(), []);
  assert.equal(SavedFields.suggestName(), "My field 1");

  const death = FieldPresets.deathOvers();
  death.keeperStandingUp = true;
  death.spots[0].playerId = "p1";
  assert.equal(SavedFields.save("  Death  trap ", death), "Death trap");
  assert.equal(SavedFields.save("", FieldPresets.paceAttacking()), "My field 1");

  const [a, b] = SavedFields.list();
  assert.equal(a.name, "Death trap");
  assert.equal(a.keeperStandingUp, true);
  assert.equal(a.spots.length, 9);
  assert.equal(a.spots[0].playerId, "", "players aren't part of a saved field");
  a.spots.forEach((s, i) => {
    assert.ok(Math.abs(s.angleDeg - death.spots[i].angleDeg) < 0.01);
    assert.ok(Math.abs(s.distance - death.spots[i].distance) < 0.01);
  });
  assert.equal(b.name, "My field 1");

  const v = SavedFields.version;
  SavedFields.save("death TRAP", FieldPresets.spinDefensive());
  assert.ok(SavedFields.version > v);
  assert.deepEqual(SavedFields.list().map((f) => f.name), ["My field 1", "death TRAP"]);

  SavedFields.remove("My field 1");
  assert.deepEqual(SavedFields.list().map((f) => f.name), ["death TRAP"]);
});

test("saved fields: a full list refuses new names; bad data is ignored", () => {
  store.clear();
  for (let i = 0; i < SavedFields.MaxFields; i++) assert.ok(SavedFields.save(`F${i}`, FieldPresets.powerplayT20()));
  assert.equal(SavedFields.save("One more", FieldPresets.powerplayT20()), false);
  assert.ok(SavedFields.save("F3", FieldPresets.deathOvers()), "replacing still works when full");

  store.set("cricket.fields", JSON.stringify({ v: 1, fields: [{ name: "short", spots: [] }, { name: 3 }, null] }));
  assert.deepEqual(SavedFields.list(), []);
  store.set("cricket.fields", "{not json");
  assert.deepEqual(SavedFields.list(), []);
});
