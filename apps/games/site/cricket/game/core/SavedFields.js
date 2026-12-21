import { FieldSetting } from "../../sim/fielding/FieldSetting.js";

const Key = "cricket.fields";

/**
 * Field placements the player has saved, kept on this device. Spots are batter-relative (angle and
 * distance), so a field set for a right-hander mirrors itself for a left-hander.
 */
export class SavedFields {
  static MaxFields = 16;
  static MaxName = 24;
  /** Bumped on every change so the editor knows to redraw its list. */
  static version = 0;

  /** @returns {FieldSetting[]} */
  static list() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(Key) ?? "null"); } catch { return []; }
    if (!Array.isArray(o?.fields)) return [];
    return o.fields.filter(SavedFields._valid).map((f) => new FieldSetting({
      name: f.name,
      keeperStandingUp: !!f.keeperStandingUp,
      spots: f.spots.map((s) => ({ angleDeg: s.angleDeg, distance: s.distance })),
    }));
  }

  static cleanName(name) {
    return String(name ?? "").replace(/\s+/g, " ").trim().slice(0, SavedFields.MaxName);
  }

  /** A free "My field N" name. */
  static suggestName() {
    const taken = new Set(SavedFields.list().map((f) => f.name.toLowerCase()));
    let n = 1;
    while (taken.has(`my field ${n}`)) n++;
    return `My field ${n}`;
  }

  /** Saves the field's spots under a name, replacing one of the same name. Returns false when full or blocked. */
  static save(name, field) {
    name = SavedFields.cleanName(name) || SavedFields.suggestName();
    const rest = SavedFields.list().filter((f) => f.name.toLowerCase() !== name.toLowerCase());
    if (rest.length >= SavedFields.MaxFields) return false;
    const entry = new FieldSetting({ name, keeperStandingUp: field.keeperStandingUp, spots: field.spots.map((s) => ({ angleDeg: s.angleDeg, distance: s.distance })) });
    return SavedFields._write([...rest, entry]) && name;
  }

  static remove(name) {
    SavedFields._write(SavedFields.list().filter((f) => f.name !== name));
  }

  static _write(fields) {
    const out = fields.map((f) => ({
      name: f.name,
      keeperStandingUp: f.keeperStandingUp,
      spots: f.spots.map((s) => ({ angleDeg: +s.angleDeg.toFixed(2), distance: +s.distance.toFixed(2) })),
    }));
    try { localStorage.setItem(Key, JSON.stringify({ v: 1, fields: out })); } catch { return false; }
    SavedFields.version++;
    return true;
  }

  static _valid(f) {
    return f && typeof f.name === "string" && f.name && Array.isArray(f.spots) && f.spots.length === 9 &&
      f.spots.every((s) => Number.isFinite(s?.angleDeg) && Number.isFinite(s?.distance));
  }
}
