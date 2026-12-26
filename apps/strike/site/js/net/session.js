// A match as one player experiences it. The host's browser runs the real
// game (and the bots) and sends everyone snapshots; a client sends its
// commands, predicts its own movement so it feels instant, and shows
// everyone else a tenth of a second in the past, smoothly in between
// snapshots. Single player is a host nobody else joins.

import { Game, TICK } from "../sim/game.js";
import { Bots, BOT_NAMES } from "../sim/bots.js";
import { move } from "../sim/world.js";
import { mapById } from "../data/maps.js";
import { WEAPONS } from "../data/weapons.js";

const SNAP_EVERY = 2; // 32 snapshots a second
const INTERP = 0.1;

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a, b, t) => a + (b - a) * t;

export function activeId(p) {
  const s = p?.sl?.[p.ac];
  if (!s) return null;
  return Array.isArray(s) ? s[0] || null : s.id;
}

// mix blends two snapshot entries for one person.
function mix(a, b, t) {
  if (!a || a.a !== b.a) return b;
  return {
    ...b,
    pos: [lerp(a.pos[0], b.pos[0], t), lerp(a.pos[1], b.pos[1], t), lerp(a.pos[2], b.pos[2], t)],
    y: a.y + wrapAngle(b.y - a.y) * t,
    pt: lerp(a.pt, b.pt, t),
    d: lerp(a.d, b.d, t),
  };
}

function mixSnaps(a, b, t) {
  if (!a) return b;
  const pa = new Map(a.P.map((p) => [p.id, p]));
  const ha = new Map(a.H.map((h) => [h.id, h]));
  return {
    ...b,
    P: b.P.map((p) => mix(pa.get(p.id), p, t)),
    H: b.H.map((h) => {
      const o = ha.get(h.id);
      return o ? { ...h, pos: h.pos.map((v, i) => lerp(o.pos[i], v, t)), y: o.y + wrapAngle(h.y - o.y) * t } : h;
    }),
  };
}

// slim drops what nobody else needs to know about the bots, which halves the
// traffic of a big match.
const HIDDEN = new Set(["ar", "hm", "df", "sy", "z", "dr", "rc", "us", "ack", "fl", "j"]);
function slim(s) {
  return { ...s, P: s.P.map((p) => {
    if (!p.b) return p;
    const o = {};
    for (const k in p) if (!HIDDEN.has(k)) o[k] = p[k];
    o.sl = { [p.ac]: p.sl[p.ac] };
    return o;
  }) };
}

export class HostSession {
  // cfg: { map, theme, mode, maxRounds, ctSize, tSize, bots, skill, friendlyFire,
  // country, unit, faction }; me: { id, name, side }
  constructor(cfg, me, live = null) {
    this.cfg = cfg;
    this.me = me.id;
    this.live = live;
    this.host = true;
    this.game = new Game(mapById(cfg.map, cfg.size), { mode: cfg.mode, maxRounds: cfg.maxRounds, friendlyFire: cfg.friendlyFire, rules: cfg.startMoney ? { startMoney: cfg.startMoney } : {}, seed: (Math.random() * 1e9) | 0 });
    this.world = this.game.world;
    this.bots = new Bots(this.game, cfg.skill);
    this.botN = 0;
    this.names = new Set();
    this.game.addPlayer(me.id, me.name, this.pickSide(me.side));
    this.balance();
    this.game.start();
    this.prev = null;
    this.snap = this.game.snapshot();
    this.pending = [];
    this.n = 0;
    this.ready = new Set(); // clients that have loaded the map and want snapshots
    this.onEvents = () => {};
  }

  pickSide(side) {
    if (side === "t" || side === "ct" || side === "spec") return side;
    const g = this.game;
    const humans = (s) => g.team(s).filter((p) => !p.bot).length;
    // In an uneven match a side can be full of people while the other has room.
    const room = (s) => humans(s) < this.sizeOf(s);
    if (room("t") !== room("ct")) return room("t") ? "t" : "ct";
    return humans("t") <= humans("ct") ? (Math.random() < 0.5 || humans("t") < humans("ct") ? "t" : "ct") : "ct";
  }

  // sizeOf is how many play on a side. The sizes belong to the teams, so they
  // change ends with them at halftime.
  sizeOf(side) {
    const start = this.game.round.half === 2 ? (side === "t" ? "ct" : "t") : side;
    return this.cfg[`${start}Size`] ?? this.cfg.teamSize ?? 5;
  }

  // balance tops each side up with bots to the team size (bots step aside
  // for people who join).
  balance() {
    const g = this.game;
    for (const side of ["t", "ct"]) {
      const team = g.team(side);
      const humans = team.filter((p) => !p.bot).length;
      const want = this.cfg.bots ? Math.max(0, this.sizeOf(side) - humans) : 0;
      const bots = team.filter((p) => p.bot).sort((a, b) => a.alive - b.alive);
      for (let i = bots.length; i < want; i++) {
        // A different cast every match.
        const free = BOT_NAMES.filter((n) => !this.names.has(n));
        const name = free[Math.floor(Math.random() * free.length)] || `Bot ${this.botN}`;
        this.names.add(name);
        g.addPlayer(`b${++this.botN}`, name, side, true);
      }
      for (let i = want; i < bots.length; i++) {
        this.names.delete(bots[i - want].name);
        g.removePlayer(bots[i - want].id);
      }
    }
  }

  // Messages from clients over the live channel.
  receive(m) {
    const g = this.game;
    if (m.t === "leave") {
      this.ready.delete(m.id);
      g.removePlayer(m.id);
      this.balance();
      this.pending.push({ t: "msg", text: `${this.nameOf(m.id)} left` });
      return;
    }
    if (m.t !== "m" || !m.d) return;
    const from = m.f, d = m.d;
    if (d.t === "hi") {
      if (!g.players.has(from)) {
        g.addPlayer(from, String(d.name || "Player").slice(0, 24), this.pickSide(d.side));
        this.balance();
        this.pending.push({ t: "msg", text: `${d.name} joined` });
      }
      this.live?.send({ t: "cfg", cfg: this.cfg, you: from }, from);
    } else if (d.t === "ready") {
      this.ready.add(from);
    } else if (d.t === "c" && d.c) {
      g.queueCmd(from, d.c);
    } else if (d.t === "team") {
      this.setTeam(from, d.side);
    } else if (d.t === "chat") {
      const e = { t: "chat", p: from, text: String(d.text || "").slice(0, 140), team: !!d.team };
      this.pending.push(e);
      this.onEvents([e]);
    }
  }

  nameOf(id) { return this.game.players.get(id)?.name || "Someone"; }

  setTeam(id, side) {
    this.game.setSide(id, this.pickSide(side));
    this.balance();
  }

  chat(text, team) {
    const e = { t: "chat", p: this.me, text: text.slice(0, 140), team };
    this.pending.push(e);
    this.onEvents([e]);
  }

  restart() {
    // A new match starts with everyone back on the side they began on.
    if (this.game.round.half === 2) for (const p of this.game.players.values()) if (p.side !== "spec") p.side = p.side === "t" ? "ct" : "t";
    this.game.start();
  }

  step(cmd) {
    const g = this.game;
    g.queueCmd(this.me, { ...cmd, view: 0 });
    this.bots.update();
    g.step(TICK);
    const ev = g.takeEvents();
    if (ev.length) {
      this.pending.push(...ev);
      this.onEvents(ev);
    }
    this.prev = this.snap;
    this.snap = g.snapshot();
    // Snapshots go only to those who've finished loading: a browser busy
    // building the map can't read them, and the server would cut it off.
    if (this.live && ++this.n % SNAP_EVERY === 0) {
      if (this.ready.size) {
        const json = JSON.stringify({ t: "s", s: slim(this.snap), e: this.pending });
        for (const id of this.ready) this.live.sendJSON(json, id);
      }
      this.pending = [];
    } else if (!this.live) this.pending = [];
  }

  view(alpha) {
    const s = mixSnaps(this.prev, this.snap, alpha);
    return { snap: s, self: s.P.find((p) => p.id === this.me), latest: this.snap };
  }

  close() {
    this.live?.send({ t: "bye" });
  }
}

export class ClientSession {
  constructor(cfg, me, live) {
    this.cfg = cfg;
    this.me = me;
    this.live = live;
    this.host = false;
    this.game = null;
    this.world = new Game(mapById(cfg.map, cfg.size), { mode: cfg.mode }).world;
    this.snaps = [];
    this.pending = [];
    this.body = null;
    this.prevBody = null;
    this.offset = null;
    this.smooth = [0, 0, 0];
    this.onEvents = () => {};
  }

  receive(m) {
    if (m.t === "leave" && m.id === this.hostId) return this.onEvents([{ t: "hostLeft" }]);
    if (m.t !== "m" || !m.d) return;
    const d = m.d;
    if (d.t === "s") this.snapshot(d.s, d.e || []);
    else if (d.t === "bye") this.onEvents([{ t: "hostLeft" }]);
  }

  snapshot(s, events) {
    const now = performance.now() / 1000;
    const off = s.time - now;
    // Track the host's clock, leaning toward the most recent (least delayed) packets.
    this.offset = this.offset === null ? off : off > this.offset ? lerp(this.offset, off, 0.3) : lerp(this.offset, off, 0.05);
    this.snaps.push(s);
    if (this.snaps.length > 40) this.snaps.shift();
    if (events.length) this.onEvents(events);
    this.reconcile(s);
  }

  get latest() { return this.snaps[this.snaps.length - 1]; }

  selfIn(s) { return s?.P.find((p) => p.id === this.me); }

  reconcile(s) {
    const p = this.selfIn(s);
    if (!p) return;
    const before = this.body ? [...this.body.pos] : null;
    this.pending = this.pending.filter((c) => c.seq > p.ack);
    const body = { pos: [...p.pos], vel: [...p.v], onGround: !!p.g, duck: p.d, jumpHeld: !!p.j, frozen: s.round.ph === "freeze" || !!p.us };
    if (p.a) for (const c of this.pending) move(this.world, body, c, TICK, this.speedOf(p, s));
    else this.pending = [];
    if (before && p.a) {
      const err = before.map((v, i) => v - body.pos[i]);
      if (Math.hypot(...err) < 1.5) this.smooth = this.smooth.map((v, i) => v + err[i]);
      else this.smooth = [0, 0, 0];
    }
    this.body = body;
  }

  speedOf(p, s) {
    const w = WEAPONS[activeId(p)] || WEAPONS.knife;
    return (w.speed ?? WEAPONS.knife.speed) * (p.z && w.scope ? 0.5 : 1);
  }

  renderTime() {
    return performance.now() / 1000 + (this.offset ?? 0) - INTERP;
  }

  step(cmd) {
    const s = this.latest;
    if (!s) return;
    const view = Math.round(this.renderTime() / TICK);
    const c = { ...cmd, view };
    this.live.send({ t: "c", c }, "host");
    const p = this.selfIn(s);
    this.prevBody = this.body ? { pos: [...this.body.pos], duck: this.body.duck } : null;
    if (p?.a && this.body) {
      this.body.frozen = s.round.ph === "freeze" || !!p.us;
      move(this.world, this.body, c, TICK, this.speedOf(p, s));
      this.pending.push(c);
      if (this.pending.length > 128) this.pending.shift();
    }
    this.smooth = this.smooth.map((v) => v * 0.85);
  }

  view(alpha) {
    const s = this.latest;
    if (!s) return null;
    const t = this.renderTime();
    let a = null, b = null;
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      if (this.snaps[i].time <= t) { a = this.snaps[i]; b = this.snaps[i + 1] || null; break; }
    }
    let mixed;
    if (!a) mixed = this.snaps[0];
    else if (!b) mixed = a;
    else mixed = mixSnaps(a, b, Math.min(1, (t - a.time) / Math.max(1e-3, b.time - a.time)));
    // Everything about you is the newest; where you are is your own prediction.
    const meNow = this.selfIn(s);
    const P = mixed.P.filter((p) => p.id !== this.me);
    let self = meNow;
    if (meNow?.a && this.body) {
      const pb = this.prevBody || this.body;
      const pos = this.body.pos.map((v, i) => lerp(pb.pos[i], v, alpha) + this.smooth[i]);
      self = { ...meNow, pos, d: lerp(pb.duck, this.body.duck, alpha), v: this.body.vel, g: this.body.onGround ? 1 : 0 };
    }
    if (self) P.push(self);
    return { snap: { ...s, P, H: mixed.H }, self, latest: s };
  }

  setTeam(side) { this.live.send({ t: "team", side }, "host"); }
  chat(text, team) { this.live.send({ t: "chat", text, team }, "host"); }
  close() {}
}
