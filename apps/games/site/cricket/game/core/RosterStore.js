// The editable roster lives as JSON in localStorage. A roster pack served at rosters/roster.json
// (the web stand-in for StreamingAssets/Rosters/roster.json) overrides the generated licence-safe
// defaults, and players can import/export the same file from the portal.

import { DefaultContent, Roster } from "../../sim/data/DefaultContent.js";
import { Player, Team } from "../../sim/model/Roster.js";
import { Stadium } from "../../sim/model/Stadium.js";

const UserKey = "cricket.roster";
const PackUrl = "rosters/roster.json";

let packText = null;

/** Unity's JsonUtility writes PascalCase fields; the web port uses camelCase. */
function camelizeKeys(v) {
  if (Array.isArray(v)) return v.map(camelizeKeys);
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k ? k[0].toLowerCase() + k.slice(1) : k] = camelizeKeys(x);
  return out;
}

export const RosterStore = {
  UserKey,
  PackUrl,
  /** Set when a saved roster existed but could not be read. */
  loadError: null,

  /** Parses roster JSON (web export or a Unity roster.json); throws with a readable message if unusable. */
  parse(text) {
    let o;
    try { o = JSON.parse(text); } catch { throw new Error("The file is not valid JSON."); }
    o = camelizeKeys(o);
    const players = Array.isArray(o?.players) ? o.players : o?.players && typeof o.players === "object" ? Object.values(o.players) : [];
    const teams = Array.isArray(o?.teams) ? o.teams : [];
    if (players.length === 0 || teams.length === 0) throw new Error("The file has no players or teams.");
    const roster = new Roster();
    roster.players = new Map();
    for (const p of players) {
      if (!p || typeof p.id !== "string" || !p.id) throw new Error("A player has no id.");
      roster.players.set(p.id, Player.fromJSON(p));
    }
    roster.teams = teams.map((t) => Team.fromJSON(t));
    for (const t of roster.teams) {
      const known = t.squadPlayerIds.filter((id) => roster.players.has(id));
      if (known.length < 11) throw new Error(`${t.name || t.id} has fewer than 11 players.`);
    }
    const stadiums = Array.isArray(o.stadiums) ? o.stadiums : [];
    roster.stadiums = stadiums.length > 0 ? stadiums.map((s) => Stadium.fromJSON(s)) : DefaultContent.stadiums();
    return roster;
  },

  serialize(roster) {
    return JSON.stringify({ version: 1, ...roster.toJSON() }, null, 1);
  },

  /** User override, then a fetched roster pack, then the generated defaults. */
  load() {
    RosterStore.loadError = null;
    let text = null;
    try { text = localStorage.getItem(UserKey); } catch { /* storage blocked */ }
    if (text) {
      try { return RosterStore.parse(text); } catch (e) { RosterStore.loadError = e.message; }
    }
    if (packText) {
      try { return RosterStore.parse(packText); } catch (e) { console.warn(`Could not read roster pack: ${e.message}`); }
    }
    return DefaultContent.build();
  },

  get hasUserRoster() {
    try { return !!localStorage.getItem(UserKey); } catch { return false; }
  },

  /** Fetches the optional roster pack once; resolves true if one was found. */
  async fetchPack() {
    try {
      const res = await fetch(PackUrl, { cache: "no-cache" });
      if (!res.ok) return false;
      packText = await res.text();
      return true;
    } catch {
      return false;
    }
  },

  save(roster) {
    try {
      localStorage.setItem(UserKey, RosterStore.serialize(roster));
      return true;
    } catch {
      return false;
    }
  },

  resetToDefaults() {
    try { localStorage.removeItem(UserKey); } catch { /* ignore */ }
    return RosterStore.load();
  },
};
