// Two-player cricket over the Game Room rooms API. Both devices run the same deterministic match
// from the same setup and seed; the room holds the lobby choices and an ordered log of the decisions
// only a human can make (toss call, bowler and field for each over, every delivery, every shot).
// Each device applies the other player's entries in order, so both play out identical balls.

import { api, watch, profile, playerName } from "../../../js/rooms.js";

export const OnlineGame = "cricket";

/** Room state: { v, stage: "lobby" | "play", opts, sides: { [pid]: Side }, match, log: Entry[] }. */
export function freshRoomState(opts) {
  return { v: 1, stage: "lobby", opts, sides: {}, match: null, log: [] };
}

/** Runs a room request again after network trouble or a server hiccup (not after a real "no"). */
async function retrying(fn, tries = 5) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const transient = e.status == null || e.status >= 500;
      if (!transient || i >= tries - 1) throw e;
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
}

export class OnlineMatch {
  constructor() {
    this.room = null;
    this.error = "";
    this.gone = false;
    /** (room) => void, called after every change (lobby screens re-render on it). */
    this.onChange = null;
    /** (entries) => void, the opponent's new log entries in order (the match controller consumes them). */
    this.onEntries = null;
    this._seen = 0;
    this._stop = null;
    this._busy = Promise.resolve();
    /** My next log entry number; entries carry "pid.n" ids so a resend can't land twice. */
    this._seq = 0;
    /** Log entries sent but not yet confirmed in the room. */
    this.unsent = 0;
  }

  static get hasProfile() { return !!profile.get(); }
  static setName(name) { profile.set({ name: name.trim().slice(0, 16), avatar: profile.get()?.avatar ?? "🏏" }); }
  static get myName() { return playerName(); }
  static async openRooms() {
    const list = await api.list();
    return list.filter((r) => r.game === OnlineGame);
  }

  get me() { return this.room?.me ?? null; }
  get isHost() { return this.room != null && this.room.me === this.room.host; }
  get state() { return this.room?.state ?? null; }
  get code() { return this.room?.id ?? ""; }
  get opponent() { return this.room?.players.find((p) => p.id !== this.room.me) ?? null; }
  get opponentName() { return this.opponent?.name ?? "your opponent"; }
  get log() { return this.state?.log ?? []; }

  async create(opts) {
    this.room = await api.create(OnlineGame, 2, "Cricket", freshRoomState(opts));
    this._watch();
    return this.room;
  }

  async join(code) {
    code = code.toUpperCase();
    let room = await retrying(() => api.get(code));
    if (!room.players.some((p) => p.id === room.me)) {
      const vacant = OnlineMatch.vacantSeat(room);
      if (room.state?.stage === "play" && !vacant) {
        throw Object.assign(new Error(`Room ${code} is a match between ${room.players.map((p) => p.name).join(" and ")}.`), { status: 409 });
      }
      room = await retrying(() => api.join(code));
      this.room = room;
      // Back into a match I left (or from another browser): take over the empty seat.
      if (vacant) await this._takeSeat(vacant);
    }
    this.room = room.version > (this.room?.version ?? -1) ? room : this.room;
    this._watch();
    return this.room;
  }

  /** The match side whose player is no longer in the room, if a match is on. */
  static vacantSeat(room) {
    const teams = room.state?.stage === "play" ? room.state.match?.teams : null;
    if (!teams) return null;
    return Object.keys(teams).find((pid) => !room.players.some((p) => p.id === pid)) ?? null;
  }

  /** Renames a vacant side's player id to mine everywhere in the match state. */
  async _takeSeat(old) {
    const me = this.me;
    await this.mutate((s) => {
      const teams = s.match?.teams;
      if (!teams || !(old in teams) || me in teams) return null;
      teams[me] = teams[old];
      delete teams[old];
      if (s.sides[old]) { s.sides[me] = { ...s.sides[old], name: playerName() }; delete s.sides[old]; }
      for (const e of s.log) {
        if (e.by !== old) continue;
        e.by = me;
        if (e.id) e.id = me + e.id.slice(old.length);
      }
      return s;
    });
  }

  /** Back into a room I'm already in (after a reload); fails if I'm not one of its players. */
  async rejoin(code) {
    const room = await retrying(() => api.get(code.toUpperCase()));
    if (!room.players.some((p) => p.id === room.me)) throw new Error("not a player in that room");
    this.room = room;
    this._watch();
    return room;
  }

  async leave() {
    this._stop?.();
    this._stop = null;
    const r = this.room;
    this.room = null;
    if (r && r.me) await api.leave(r.id, r.me).catch(() => {});
  }

  /** Stop listening without leaving (the page is going away). */
  detach() {
    this._stop?.();
    this._stop = null;
  }

  /**
   * Changes the shared state: fn gets a copy of the latest state and returns the new one (or null
   * to do nothing). If the other player wrote first, fn runs again on their version.
   */
  mutate(fn, status) {
    const run = async () => {
      for (let attempt = 0; attempt < 6 && this.room; attempt++) {
        const next = fn(structuredClone(this.room.state));
        if (!next) return;
        try {
          const room = await api.put(this.room.id, this.room.version, { state: next, ...(status ? { status } : {}) });
          this._apply(room);
          return;
        } catch (e) {
          if (e.status === 409 && e.body) { this._apply(e.body); continue; }
          this.error = e.message;
          this.onChange?.(this.room);
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
      }
    };
    this._busy = this._busy.then(run, run);
    return this._busy;
  }

  /**
   * Appends one of my decisions to the match log. Keeps trying until it's in: the opponent can't
   * carry on without it. Each entry has an id, so if a write landed but its answer was lost, the
   * retry sees it already there instead of adding it twice.
   */
  send(kind, data) {
    const me = this.me;
    const id = `${me}.${this._seq++}`;
    this.unsent++;
    const run = async () => {
      for (let attempt = 0; this.room && !this.gone; attempt++) {
        const state = this.room.state;
        if (state.log.some((e) => e.id === id)) break;
        const next = structuredClone(state);
        next.log.push({ by: me, k: kind, d: data, id });
        try {
          this._apply(await api.put(this.room.id, this.room.version, { state: next }));
          break;
        } catch (e) {
          if (e.status === 409 && e.body) { this._apply(e.body); continue; }
          if (e.status === 404) { this.gone = true; break; }
          this.error = "Connection trouble; still trying…";
          this.onChange?.(this.room);
          await new Promise((r) => setTimeout(r, Math.min(5000, 700 * (attempt + 1))));
          // The room may have moved on while we were away.
          try { this._apply(await api.get(this.room.id)); } catch { /* next attempt */ }
        }
      }
      this.unsent--;
      if (this.error && this.unsent === 0) { this.error = ""; this.onChange?.(this.room); }
    };
    this._busy = this._busy.then(run, run);
    return this._busy;
  }

  /** Entries already in the log when the match screen opens (used to catch up after a reload). */
  takeBacklog() {
    const log = this.log;
    this._seen = log.length;
    const me = this.me;
    for (const e of log) {
      const n = e.by === me && typeof e.id === "string" ? +e.id.slice(e.id.lastIndexOf(".") + 1) : -1;
      if (n >= this._seq) this._seq = n + 1;
    }
    return log;
  }

  /** Ask the room again right away (after the page comes back, say). */
  refresh() { this._stop?.poke?.(); }

  _watch() {
    this._stop?.();
    this._stop = watch(this.room.id, (room) => this._apply(room), () => {
      this.gone = true;
      this.onChange?.(this.room);
    });
  }

  _apply(room) {
    if (!room || (this.room && room.version < this.room.version)) return;
    this.room = room;
    this.error = "";
    const log = room.state?.log;
    if (room.state?.stage === "play" && log && this.onEntries && log.length > this._seen) {
      const fresh = log.slice(this._seen).filter((e) => e.by !== room.me);
      this._seen = log.length;
      if (fresh.length) this.onEntries(fresh);
    }
    this.onChange?.(room);
  }
}
