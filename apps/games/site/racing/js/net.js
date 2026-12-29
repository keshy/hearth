// Racing together on the home network. The room holds what everyone's chosen
// and the results; the live channel carries the cars, twenty times a second.
// Each device drives its own car. The boss (the host, or whoever's first if
// the host has gone) also drives the computer cars and calls the start.

import { api, watch, playerName } from "../../js/rooms.js";
import { pack } from "./core/race.js";

export const GAME = "racing", MAX = 8;
const POINTS = [25, 18, 15, 12, 10, 8, 6, 4];
const now = () => performance.now() / 1000;

function player() { return localStorage.getItem("games.player"); }

export class Online {
  constructor() { this.room = null; this.on = {}; this.ready = new Set(); this.off = 0; this.best = 1e9; this.offs = []; this.peers = new Set(); this.pos = new Map(); }

  static async list() { return (await api.list()).filter((r) => r.game === GAME && r.players.some((p) => p.online)); }

  get me() { return this.room?.me; }
  get state() { return this.room?.state; }
  get code() { return this.room?.id; }
  get boss() { const P = this.room?.players || [], up = (p) => p.id === this.me || p.online || this.peers.has(p.id); return (P.find((p) => p.id === this.room.host && up(p)) || P.find(up))?.id; }
  get lead() { return this.boss === this.me; }
  // Seconds on the boss's clock.
  get time() { return now() + (this.lead ? 0 : this.off); }

  async create(state) { this.room = await api.create(GAME, MAX, "Racing", { v: 1, phase: "lobby", n: 0, cars: {}, ready: {}, points: {}, ...state }); this.open(); return this.room; }
  async join(code) {
    code = code.trim().toUpperCase(); let r;
    try { r = await api.get(code); } catch (e) { throw new Error(e.status === 404 ? `There's no room ${code}.` : "Can't reach the house server."); }
    if (r.game !== GAME) throw new Error(`Room ${code} is playing something else.`);
    if (!r.me || !r.players.some((p) => p.id === r.me)) { try { r = await api.join(code); } catch (e) { throw new Error(e.status === 409 ? "That room is full." : e.message); } }
    this.room = r; this.open(); return r;
  }

  open() {
    this.stop = watch(this.room.id, (r) => this.take(r), () => { this.close(); this.on.gone?.(); });
    this.connect();
  }
  take(r) { if (this.room && r.version >= this.room.version) { this.room = r; this.on.change?.(r); } }

  // Change the shared state; if someone got in first, try again on theirs.
  mutate(fn, status) {
    this.q = (this.q || Promise.resolve()).then(async () => {
      for (let k = 0; k < 8 && this.room; k++) {
        const s = fn(structuredClone(this.room.state)); if (!s) return;
        try { this.take(await api.put(this.room.id, this.room.version, { state: s, ...(status ? { status } : {}) })); return; }
        catch (e) { if (e.status === 409 && e.body) { this.room = e.body; continue; } await new Promise((r) => setTimeout(r, 500 * (k + 1))); }
      }
    }).catch(() => {});
    return this.q;
  }

  connect() {
    if (!this.room) return; const ws = (this.ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/_api/rooms/${this.room.id}/live?player=${player()}`));
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } this.hear(m); };
    ws.onopen = () => { this.up = true; this.tries = 0; this.best = 1e9; this.offs = []; if (this.imReady && this.racing) this.send({ t: "ready", n: this.racing.n }); };
    ws.onclose = () => { this.up = false; this.peers.clear(); this.ready.clear(); if (this.room && this.ws === ws) this.again = setTimeout(() => this.connect(), Math.min(4000, 400 * 2 ** (this.tries = (this.tries || 0) + 1))); };
    clearInterval(this.pinger); this.pinger = setInterval(() => this.ping(), 700);
  }
  send(d, to) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(to ? { to, d } : { d })); }
  ping() { if (this.lead || !this.up) return; if (this.offs.length > 14 && Math.random() < 0.7) return; this.send({ t: "ping", c: now() }, this.boss); }

  hear(m) {
    if (m.t === "hello") { this.peers = new Set((m.peers || []).map((p) => p.id || p)); return this.on.change?.(this.room); }
    if (m.t === "join") { this.peers.add(m.id); return this.on.change?.(this.room); }
    if (m.t === "leave") { this.peers.delete(m.id); this.ready.delete(m.id); this.on.left?.(m.id); return this.on.change?.(this.room); }
    if (m.t !== "m" || !m.d) return; const d = m.d, f = m.f; this.peers.add(f);
    if (d.t === "ping") this.send({ t: "pong", c: d.c, h: now() }, f);
    else if (d.t === "pong" && f === this.boss) { // the quickest round trips tell the time best
      const rtt = now() - d.c; this.offs.push([rtt, d.h + rtt / 2 - now()]); if (this.offs.length > 24) this.offs.shift(); const b = this.offs.slice().sort((x, y) => x[0] - y[0]).slice(0, 5); this.off = b.reduce((a, x) => a + x[1], 0) / b.length; this.rtt = b[0][0];
    } else if (d.t === "ready") {
      if (!this.racing || d.n !== this.racing.n) return; const fresh = !this.ready.has(f); this.ready.add(f); if (fresh && this.imReady) this.send({ t: "ready", n: d.n }, f);
      if (this.lead && this.startAt !== undefined) this.send({ t: "go", n: d.n, at: this.startAt, you: this.pos.get(f) }, f); this.on.ready?.();
    } else if (d.t === "go") { if (this.racing && d.n === this.racing.n && f === this.boss) { this.startAt = d.at; this.resumeFrom = d.you; this.on.go?.(); } }
    else if (d.t === "c") {
      if (!this.racing || d.n !== this.racing.n) return;
      for (const [id, s, prog, lap, time, best] of d.c) {
        this.pos.set(id, { s, prog, lap });
        this.on.car?.(id, s, d.at, prog, lap, f);
        if (time > 0) this.on.fin?.(id, time, best);
      }
    } else if (d.t === "fin" && this.racing && (d.n === undefined || d.n === this.racing.n)) this.on.fin?.(d.id, d.time, d.best);
    else if (d.t === "horn") this.on.horn?.(d.id); else if (d.t === "say") this.on.say?.(f, String(d.text || "").slice(0, 60));
  }

  // The boss starts a race with the grid everyone will see.
  startRace(grid) { return this.mutate((s) => { if (s.phase !== "lobby") return null; s.phase = "race"; s.n++; s.grid = grid; s.seed = Math.floor(Math.random() * 1e9); s.ready = {}; s.last = null; return s; }, "racing"); }

  begin() { this.end(); this.racing = { n: this.state.n }; this.pos.clear(); }
  loaded() { this.imReady = true; this.send({ t: "ready", n: this.racing.n }); }
  humans() { return (this.state.grid || []).filter((g) => !g.bot).map((g) => g.id); }
  waiting() { return this.humans().filter((id) => id !== this.me && !this.ready.has(id) && (this.peers.has(id) || this.room.players.find((p) => p.id === id)?.online)); }
  go(delay = 5) { this.startAt = now() + delay; this.send({ t: "go", n: this.racing.n, at: this.startAt }); this.on.go?.(); }

  // My car (and the computers', if I'm the boss) to everyone who's ready.
  share(race) {
    const t = now(); if (!this.ready.size || t - (this.sent || 0) < 0.048) return; this.sent = t;
    const c = race.all.filter((e) => !e.c.remote && !e.off).map((e) => [e.id, pack(e.c), Math.round(e.prog * 10) / 10, e.lap, e.done, e.best]); const s = JSON.stringify({ t: "c", n: this.racing.n, at: Math.round(race.t * 1e4) / 1e4, c });
    for (const id of this.ready) if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 60000) this.ws.send(`{"to":${JSON.stringify(id)},"d":${s}}`);
  }
  finished(e) { this.send({ t: "fin", n: this.racing.n, id: e.id, time: e.done, best: e.best }); }

  // The boss writes down how it ended and adds up the points.
  results(rows) { const n = this.racing?.n; return this.mutate((s) => { if (s.phase !== "race" || s.n !== n) return null; s.phase = "lobby"; s.ready = {}; s.last = { track: s.track, rows }; rows.forEach((r, i) => { r.pts = r.time ? POINTS[i] || 0 : 0; const k = r.bot ? "~" + r.name : r.id; const p = (s.points[k] ||= { name: r.name, pts: 0, wins: 0 }); p.name = r.name; p.pts += r.pts; if (!i && r.time) p.wins++; }); return s; }, "lobby"); }

  returnToLobby() {
    const n = this.racing?.n;
    if (n === undefined) return;
    return this.mutate((s) => {
      if (!this.lead || s.phase !== "race" || s.n !== n) return null;
      s.phase = "lobby";
      s.ready = {};
      return s;
    }, "lobby");
  }

  end() { this.racing = null; this.ready.clear(); this.imReady = false; this.startAt = this.resumeFrom = this.wantGo = undefined; }
  close() { clearInterval(this.pinger); clearTimeout(this.again); this.stop?.(); this.stop = null; const w = this.ws; this.ws = null; w?.close(); }
  async leave() { const r = this.room; this.close(); this.room = null; if (r) { const alone = !r.players.some((p) => p.id !== r.me && p.online); await (alone && r.host === r.me ? api.close(r.id) : api.leave(r.id, r.me)).catch(() => {}); } }
}
export { playerName };
