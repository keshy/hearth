// The match itself, run by the host: rounds, money, shooting, grenades, the
// bomb and the hostages. Everyone else's screen follows its snapshots. No
// graphics here, so the rules can be tested on their own.

import { World, move, height, eyeHeight, PLAYER, rayBox } from "./world.js";
import { WEAPONS, GEAR, AMMO, ammoPrice, maxReserve, HITGROUP, MAX_GRENADES, usableBy } from "../data/weapons.js";

export const TICK = 1 / 64;
const HISTORY = 64;
const DEG = Math.PI / 180;

export const RULES = {
  startMoney: 800,
  maxMoney: 16000,
  freeze: 6,
  roundTime: 115,
  buyTime: 20,
  overTime: 6,
  bombTime: 40,
  plantTime: 3.2,
  defuseTime: 10,
  kitDefuseTime: 5,
  bombRadius: 22,
  bombDamage: 500,
  win: { elimination: 3250, bomb: 3500, defuse: 3500, rescue: 3500, time: 3250 },
  lossBonus: [1400, 1900, 2400, 2900, 3400],
  plantBonus: 800,
  plantReward: 300,
  defuseReward: 300,
  rescueReward: 1000,
  rescueTeam: 600,
  hostageKill: -1000,
  hostageHurt: -30,
  teamKill: -300,
};

export const GRENADE = { gravity: PLAYER.gravity * 0.4, bounce: 0.45, throw: 17, lob: 9, radius: 0.08 };
const HOSTAGE_SPEED = 4.2;

export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const forward = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (v) => Math.round(v * 100) / 100;
const other = (side) => (side === "t" ? "ct" : "t");

export const EMPTY_CMD = { seq: 0, fwd: 0, side: 0, yaw: 0, pitch: 0, jump: false, duck: false, walk: false, fire: false, alt: false, reload: false, use: false, drop: false, slot: 0, buy: null, view: 0 };

export class Game {
  constructor(map, cfg = {}) {
    this.map = map;
    this.world = new World(map);
    this.cfg = { mode: map.mode, maxRounds: 16, friendlyFire: false, rules: RULES, seed: 1, ...cfg };
    this.R = { ...RULES, ...(map.rules || {}), ...(cfg.rules || {}) };
    this.rand = mulberry(this.cfg.seed);
    this.tick = 0;
    this.time = 0;
    this.players = new Map();
    this.hostages = [];
    this.drops = [];
    this.nades = [];
    this.smokes = [];
    this.bomb = null;
    this.score = { t: 0, ct: 0 };
    this.lossStreak = { t: 0, ct: 0 };
    this.round = { n: 0, phase: "waiting", timer: 0, winner: null, reason: "", half: 1 };
    this.events = [];
    this.lastEvents = []; // the tick just gone, for the bots to hear
    this.history = [];
    this.nextId = 1;
  }

  get hasBomb() { return this.cfg.mode === "bomb" || this.cfg.mode === "both"; }
  get hasHostages() { return this.cfg.mode === "hostage" || this.cfg.mode === "both"; }

  emit(e) { this.events.push(e); }
  takeEvents() { const e = this.events; this.events = []; this.lastEvents = e; return e; }

  // ---------- people ----------

  addPlayer(id, name, side, bot = false) {
    const p = {
      id, name, bot, side, alive: false, hp: 100, armor: 0, helmet: false, defuser: false, money: this.R.startMoney,
      pos: [0, 0, 0], vel: [0, 0, 0], onGround: true, duck: 0, yaw: 0, pitch: 0, frozen: false, jumpHeld: false,
      slots: { 1: null, 2: null, 3: { id: "knife" }, 4: [], 5: null }, active: 3, prevActive: 2,
      nextFire: 0, reloadEnd: 0, drawEnd: 0, recoil: 0, lastShot: -9, zoom: 0,
      kills: 0, deaths: 0, assists: 0, mvps: 0, roundKills: 0, dealt: {}, using: null, flashEnd: 0, flashFull: 0,
      cmd: { ...EMPTY_CMD }, prev: { ...EMPTY_CMD }, queue: [], ack: 0, spawnedAt: 0,
    };
    this.players.set(id, p);
    if (this.round.phase === "freeze" && side !== "spec") this.spawn(p, true);
    return p;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (p.alive) this.dropAll(p);
    this.players.delete(id);
  }

  setSide(id, side) {
    const p = this.players.get(id);
    if (!p || p.side === side) return;
    if (p.alive) this.kill(p, null, "suicide", false);
    p.side = side;
    p.slots = { 1: null, 2: null, 3: { id: "knife" }, 4: [], 5: null };
    if (this.round.phase === "freeze" && side !== "spec") this.spawn(p, true);
  }

  team(side) { return [...this.players.values()].filter((p) => p.side === side); }
  alive(side) { return this.team(side).filter((p) => p.alive); }

  // ---------- rounds ----------

  start() {
    this.score = { t: 0, ct: 0 };
    this.lossStreak = { t: 0, ct: 0 };
    for (const p of this.players.values()) {
      p.money = this.R.startMoney;
      Object.assign(p, { kills: 0, deaths: 0, assists: 0, mvps: 0, armor: 0, helmet: false, defuser: false });
      p.slots = { 1: null, 2: null, 3: { id: "knife" }, 4: [], 5: null };
      p.alive = false;
    }
    this.round = { n: 0, phase: "over", timer: 0, winner: null, reason: "", half: 1 };
    this.newRound();
  }

  newRound() {
    const half = Math.floor(this.cfg.maxRounds / 2);
    if (this.round.n === half && this.round.half === 1) this.halftime();
    this.round = { ...this.round, n: this.round.n + 1, phase: "freeze", timer: this.R.freeze, winner: null, reason: "", started: this.time };
    this.drops = [];
    this.nades = [];
    this.smokes = [];
    this.bomb = null;
    for (const p of this.players.values()) if (p.side !== "spec") this.spawn(p, false);
    if (this.hasHostages) {
      this.hostages = this.world.hostageSpots.map((pos, i) => ({ id: i, pos: [...pos], vel: [0, 0, 0], onGround: true, duck: 0, yaw: this.rand() * 6.28, alive: true, hp: 100, follow: null, rescued: false, path: null, repath: 0, jumpHeld: false }));
    }
    if (this.hasBomb) {
      const ts = this.alive("t");
      if (ts.length) {
        const carrier = ts[Math.floor(this.rand() * ts.length)];
        carrier.slots[5] = { id: "c4" };
        this.bomb = { state: "carried", carrier: carrier.id, pos: [...carrier.pos] };
      }
    }
    this.emit({ t: "round", n: this.round.n, phase: "freeze" });
  }

  halftime() {
    for (const p of this.players.values()) {
      if (p.side === "spec") continue;
      p.side = other(p.side);
      p.money = this.R.startMoney;
      Object.assign(p, { armor: 0, helmet: false, defuser: false });
      p.slots = { 1: null, 2: null, 3: { id: "knife" }, 4: [], 5: null };
      p.alive = false;
    }
    this.score = { t: this.score.ct, ct: this.score.t };
    this.lossStreak = { t: 0, ct: 0 };
    this.round.half = 2;
    this.emit({ t: "msg", text: "Halftime — teams switch sides", big: true });
  }

  spawn(p, late) {
    const spots = this.world.spawns[p.side];
    if (!spots?.length) return;
    const taken = [...this.players.values()].filter((o) => o !== p && o.alive && o.side === p.side).map((o) => o.pos);
    const order = spots.map((s, i) => [s, (i * 7919 + this.round.n * 104729) % spots.length]).sort((a, b) => a[1] - b[1]).map(([s]) => s);
    const pos = order.find((s) => taken.every((t) => flat(t, s) > 1.4)) || order[0];
    const survived = p.alive && !late;
    if (!survived) {
      p.hp = 100;
      p.slots = { 1: null, 2: { id: p.side === "t" ? "glock" : "usp" }, 3: { id: "knife" }, 4: [], 5: null };
      this.fill(p.slots[2]);
      if (p.deadThisRound) Object.assign(p, { armor: 0, helmet: false, defuser: false });
    } else {
      // Whoever lived starts the round with full guns, and keeps any extra.
      for (const k of [1, 2]) {
        const w = WEAPONS[p.slots[k]?.id];
        if (w) Object.assign(p.slots[k], { ammo: w.mag, reserve: Math.max(p.slots[k].reserve, w.reserve) });
      }
    }
    p.reloadEnd = 0;
    p.reloadAsk = -9;
    p.slots[5] = null;
    p.alive = true;
    p.deadThisRound = false;
    p.pos = [pos[0], 0, pos[2]];
    p.vel = [0, 0, 0];
    p.duck = 0;
    p.onGround = true;
    const target = this.world.siteCenter.A || this.world.siteCenter.B || this.world.rescueCenter;
    const look = p.side === "t" ? (target || [this.world.size[0] / 2, 0, 0]) : [this.world.size[0] / 2, 0, this.world.size[1] / 2];
    p.yaw = Math.atan2(-(look[0] - pos[0]), -(look[2] - pos[2]));
    p.pitch = 0;
    p.spawnYaw = p.yaw;
    p.active = p.slots[1] ? 1 : 2;
    p.drawEnd = this.time + 0.5;
    p.zoom = 0;
    p.using = null;
    p.recoil = 0;
    p.roundKills = 0;
    p.dealt = {};
    p.flashEnd = 0;
    p.spawnedAt = this.time;
    p.frozen = this.round.phase === "freeze";
  }

  fill(slot) {
    const w = WEAPONS[slot.id];
    if (w?.mag) Object.assign(slot, { ammo: w.mag, reserve: w.reserve });
    return slot;
  }

  endRound(winner, reason, how) {
    if (this.round.phase !== "live") return;
    this.round.phase = "over";
    this.round.timer = this.R.overTime;
    this.round.winner = winner;
    this.round.reason = reason;
    this.score[winner]++;
    const loser = other(winner);
    const R = this.R;
    for (const p of this.team(winner)) this.pay(p, R.win[how] ?? R.win.elimination);
    const bonus = R.lossBonus[Math.min(this.lossStreak[loser], R.lossBonus.length - 1)];
    for (const p of this.team(loser)) {
      // Terrorists who live out the clock without planting earn nothing.
      if (loser === "t" && how === "time" && p.alive && this.hasBomb && !this.hasHostages) continue;
      this.pay(p, bonus + (loser === "t" && this.bomb?.planted ? R.plantBonus : 0));
    }
    this.lossStreak[loser]++;
    this.lossStreak[winner] = Math.max(0, this.lossStreak[winner] - 1);
    const mvp = this.team(winner).sort((a, b) => b.roundKills - a.roundKills)[0];
    if (mvp) mvp.mvps++;
    const toWin = Math.floor(this.cfg.maxRounds / 2) + 1;
    const over = this.score[winner] >= toWin || this.round.n >= this.cfg.maxRounds;
    this.emit({ t: "roundEnd", winner, reason, how, score: { ...this.score }, mvp: mvp?.id, over });
    if (over) this.round.final = true;
  }

  pay(p, amount) {
    p.money = Math.max(0, Math.min(this.R.maxMoney, p.money + amount));
  }

  // ---------- the clock ----------

  step(dt = TICK) {
    this.tick++;
    this.time += dt;
    const r = this.round;
    if (r.phase === "freeze") {
      r.timer -= dt;
      if (r.timer <= 0) {
        r.phase = "live";
        r.timer = this.R.roundTime;
        r.liveAt = this.time;
        for (const p of this.players.values()) p.frozen = false;
        this.emit({ t: "round", n: r.n, phase: "live" });
      }
    } else if (r.phase === "live") {
      if (!this.bomb?.planted) r.timer -= dt;
      if (r.timer <= 0 && !this.bomb?.planted) {
        if (this.hasHostages) this.endRound("t", "The hostages were not rescued", "time");
        else this.endRound("ct", "Time ran out — the targets were saved", "time");
      }
    } else if (r.phase === "over") {
      r.timer -= dt;
      if (r.timer <= 0) {
        if (r.final) {
          r.phase = "gameover";
          this.emit({ t: "gameover", score: { ...this.score } });
        } else this.newRound();
      }
    }

    for (const p of this.players.values()) this.think(p, dt);
    this.stepHostages(dt);
    this.stepNades(dt);
    this.stepDrops(dt);
    this.stepBomb(dt);
    this.smokes = this.smokes.filter((s) => s.end > this.time);
    this.checkWin();
    this.remember();
  }

  remember() {
    const snap = new Map();
    for (const p of this.players.values()) if (p.alive) snap.set(p.id, { pos: [...p.pos], duck: p.duck });
    this.history[this.tick % HISTORY] = { tick: this.tick, snap };
  }

  rewound(tick) {
    const h = this.history[tick % HISTORY];
    return h && h.tick === tick ? h.snap : null;
  }

  checkWin() {
    if (this.round.phase !== "live") return;
    const t = this.team("t"), ct = this.team("ct");
    if (!t.length || !ct.length) return; // one side empty: free roam
    const tAlive = t.some((p) => p.alive), ctAlive = ct.some((p) => p.alive);
    if (!ctAlive) return this.endRound("t", "Terrorists win", "elimination");
    if (!tAlive && !this.bomb?.planted) return this.endRound("ct", "Counter-terrorists win", "elimination");
    if (this.hasHostages && this.hostages.length) {
      const left = this.hostages.filter((h) => h.alive && !h.rescued);
      const saved = this.hostages.filter((h) => h.rescued).length;
      if (!left.length && saved > 0) this.endRound("ct", "All hostages rescued", "rescue");
    }
  }

  // ---------- one player's tick ----------

  queueCmd(id, cmd) {
    const p = this.players.get(id);
    if (!p || cmd.seq <= p.ack) return;
    if (p.queue.length > 8) p.queue.shift();
    p.queue.push(cmd);
  }

  think(p, dt) {
    if (p.bot) {
      // Bots set p.cmd directly before each step.
    } else if (p.queue.length) {
      // Normally one command a tick; a burst after a hiccup is caught up.
      const cmds = p.queue.splice(0, p.queue.length > 3 ? 2 : 1);
      for (let i = 0; i < cmds.length - 1; i++) this.runCmd(p, cmds[i], dt);
      this.runCmd(p, cmds[cmds.length - 1], dt);
      return;
    }
    this.runCmd(p, p.cmd, dt);
  }

  runCmd(p, cmd, dt) {
    const prev = p.prev;
    p.cmd = cmd;
    p.ack = Math.max(p.ack, cmd.seq || 0);
    if (!p.alive) {
      p.prev = cmd;
      return;
    }
    p.yaw = cmd.yaw;
    p.pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
    const w = this.activeWeapon(p);

    // Buying and switching weapons. Each press carries a counter ("flash:3"),
    // so buying or pressing the same thing twice still counts twice.
    if (cmd.buy && cmd.buy !== prev.buy) this.buy(p, String(cmd.buy).split(":")[0]);
    if (cmd.slot && cmd.slot !== prev.slot) {
      const k = String(cmd.slot).split(":")[0];
      this.select(p, k === "last" ? "last" : Number(k));
    }
    if (cmd.drop && !prev.drop) this.dropActive(p);

    // Planting and defusing hold you in place.
    this.useThings(p, cmd, prev, dt);
    p.frozen = this.round.phase === "freeze" || !!p.using;
    let speed = (w?.speed ?? WEAPONS.knife.speed);
    if (p.zoom && w?.scope) speed *= 0.5;
    move(this.world, p, cmd, dt, speed);

    this.weaponTick(p, cmd, prev, dt);
    this.pickups(p);
    p.prev = cmd;
  }

  activeWeapon(p) {
    const s = p.slots[p.active];
    if (p.active === 4) return WEAPONS[s?.[0]];
    return s ? WEAPONS[s.id] : null;
  }

  select(p, slot) {
    if (slot === "last") slot = p.prevActive;
    if (slot === 4 && p.active === 4 && p.slots[4].length > 1) {
      p.slots[4].push(p.slots[4].shift()); // cycle grenades
      p.drawEnd = this.time + 0.4;
      return;
    }
    const s = p.slots[slot];
    if (!s || (Array.isArray(s) && !s.length) || slot === p.active) return;
    p.prevActive = p.active;
    p.active = slot;
    p.drawEnd = this.time + (slot === 3 ? 0.3 : slot === 1 ? 0.8 : 0.5);
    p.reloadEnd = 0;
    p.reloadAsk = -9;
    p.priming = null;
    p.zoom = 0;
    p.using = null;
  }

  ensureActive(p) {
    const s = p.slots[p.active];
    if (s && (!Array.isArray(s) || s.length)) return;
    for (const k of [1, 2, 3]) if (p.slots[k]) { p.active = k; p.drawEnd = this.time + 0.5; return; }
  }

  weaponTick(p, cmd, prev, dt) {
    const s = p.slots[p.active];
    const w = this.activeWeapon(p);
    if (!w) return;
    const now = this.time;
    // Recoil settles back when you stop shooting.
    if (now - p.lastShot > (w.rate ?? 0.1) * 1.6) p.recoil = Math.max(0, p.recoil - dt * 12);
    // Reload pressed a moment too early (the gun still coming up) still counts.
    if (cmd.reload && !prev.reload) p.reloadAsk = now;
    if (now < p.drawEnd || this.round.phase === "freeze" || p.using) return;

    if (w.kind === "grenade") {
      if ((cmd.fire && !prev.fire) || (cmd.alt && !prev.alt)) p.priming = cmd.fire ? "throw" : "lob";
      if (p.priming && !cmd.fire && !cmd.alt) {
        this.throwNade(p, p.slots[4].shift(), p.priming === "lob");
        p.priming = null;
        p.drawEnd = now + 0.5;
        if (!p.slots[4].length) { p.active = p.slots[1] ? 1 : p.slots[2] ? 2 : 3; p.drawEnd = now + 0.5; }
      }
      return;
    }
    if (w.kind === "c4") return;
    if (w.kind === "knife") {
      if (now < p.nextFire) return;
      if (cmd.fire) this.stab(p, false);
      else if (cmd.alt) this.stab(p, true);
      return;
    }

    // Guns: scope, reload, fire.
    if (w.scope && cmd.alt && !prev.alt) {
      p.zoom = (p.zoom + 1) % (w.scope.length + 1);
      this.emit({ t: "zoom", p: p.id, zoom: p.zoom });
    }
    if (p.reloadEnd) {
      if (w.shellReload && cmd.fire && s.ammo > 0) p.reloadEnd = 0;
      else if (now >= p.reloadEnd) {
        if (w.shellReload) {
          s.ammo++;
          s.reserve--;
          p.reloadEnd = s.ammo < w.mag && s.reserve > 0 ? now + w.reload : 0;
        } else {
          const n = Math.min(w.mag - s.ammo, s.reserve);
          s.ammo += n;
          s.reserve -= n;
          p.reloadEnd = 0;
        }
      } else return;
    }
    if (now - (p.reloadAsk ?? -9) < 1 && s.ammo < w.mag && s.reserve > 0) return this.startReload(p, w);
    const wantShot = cmd.fire && (w.auto || !prev.fire);
    if (!wantShot || now < p.nextFire) return;
    if (s.ammo <= 0) {
      if (s.reserve > 0) this.startReload(p, w);
      else if (!prev.fire) this.emit({ t: "dry", p: p.id });
      return;
    }
    s.ammo--;
    p.nextFire = now + w.rate;
    this.shoot(p, w, cmd);
    if (w.kind === "sniper" && p.zoom) {
      p.rezoom = p.zoom;
      p.zoom = 0;
    }
    if (s.ammo === 0 && s.reserve > 0) this.startReload(p, w, w.rate);
  }

  startReload(p, w, after = 0) {
    p.reloadEnd = this.time + after + w.reload;
    p.reloadAsk = -9;
    p.zoom = 0;
    this.emit({ t: "reload", p: p.id, w: p.slots[p.active]?.id });
  }

  // ---------- shooting ----------

  spread(p, w) {
    const sp = w.spread;
    const speed = Math.hypot(p.vel[0], p.vel[2]);
    const moving = Math.min(1, speed / Math.max(w.speed, 0.1));
    let base = p.duck > 0.5 ? sp.crouch : sp.stand;
    if (p.zoom && sp.scoped !== undefined) base = sp.scoped;
    let s = base + (sp.move - base) * Math.max(0, (moving - 0.34) / 0.66) ** 1.3;
    if (!p.onGround) s = Math.max(s, sp.air);
    // Each shot in a spray is a little wilder.
    s += Math.min(p.recoil, 10) * (w.kind === "rifle" || w.kind === "smg" ? 0.12 : 0.25);
    return s;
  }

  // recoilOffset is where the spray pattern has pushed your aim after n shots:
  // straight up at first, then swaying side to side.
  static recoilOffset(w, n) {
    const k = w.kick;
    let pitch = 0, yaw = 0;
    for (let i = 0; i < Math.floor(n); i++) {
      pitch += k.v * (i < 8 ? 1 : 0.25);
      yaw += k.h * (i < 4 ? 0.15 : Math.sin(i * 0.55) * 1.4);
    }
    return { pitch: pitch * DEG, yaw: yaw * DEG };
  }

  eye(p) {
    return [p.pos[0], p.pos[1] + eyeHeight(p.duck), p.pos[2]];
  }

  shoot(p, w, cmd) {
    const eye = this.eye(p);
    const rec = Game.recoilOffset(w, p.recoil);
    const spreadDeg = this.spread(p, w);
    p.recoil = Math.min(p.recoil + 1, 30);
    p.lastShot = this.time;
    const rewind = cmd.view ? this.rewound(cmd.view) : null;
    const ends = [];
    for (let k = 0; k < w.pellets; k++) {
      const r = spreadDeg * DEG * Math.sqrt(this.rand());
      const a = this.rand() * Math.PI * 2;
      const yaw = p.yaw - rec.yaw + Math.cos(a) * r;
      const pitch = p.pitch + rec.pitch + Math.sin(a) * r;
      ends.push(this.trace(p, w, eye, forward(yaw, pitch), rewind));
    }
    this.emit({ t: "shot", p: p.id, w: p.slots[p.active].id, from: eye.map(r2), to: ends.map((e) => e.end.map(r2)), hit: ends.map((e) => e.what) });
  }

  // trace follows one bullet: through a crate or a barrel at half damage, and
  // into the first body in its way.
  trace(p, w, o, d, rewind) {
    let dmg = w.dmg;
    let start = o;
    let travelled = 0;
    let wallbang = false;
    for (let pass = 0; pass < 2; pass++) {
      const wall = this.world.ray(start, d, 120);
      const wallT = wall ? wall.t : 120;
      const body = this.hitBodies(p, start, d, wallT, rewind);
      if (body) {
        const at = travelled + body.t;
        const end = start.map((v, i) => v + d[i] * body.t);
        const falloff = Math.pow(w.range, at / 12.7);
        if (body.hostage) this.hurtHostage(body.hostage, dmg * falloff, p);
        else this.damage(body.player, p, dmg * falloff * HITGROUP[body.group], body.group, w, { wallbang, dir: d });
        return { end, what: body.hostage ? "h" : body.group === "head" ? "hs" : "p" };
      }
      const end = start.map((v, i) => v + d[i] * wallT);
      if (!wall?.box?.pen || pass === 1) return { end, what: wall ? "w" : "", normal: wall?.normal };
      // Through the crate and out the other side.
      const exit = rayBox(end.map((v, i) => v + d[i] * 3), d.map((v) => -v), wall.box.min, wall.box.max);
      const through = exit ? 3 - exit.t : 1.5;
      start = end.map((v, i) => v + d[i] * (through + 0.01));
      travelled += wallT + through;
      dmg *= 0.5;
      wallbang = true;
    }
    return { end: start, what: "" };
  }

  hitBodies(shooter, o, d, maxT, rewind) {
    let best = null;
    for (const q of this.players.values()) {
      if (q === shooter || !q.alive) continue;
      const at = rewind?.get(q.id) || q;
      const h = hitBody(o, d, at.pos, at.duck);
      if (h && h.t < maxT && (!best || h.t < best.t)) best = { ...h, player: q };
    }
    for (const hst of this.hostages) {
      if (!hst.alive || hst.rescued) continue;
      const h = hitBody(o, d, hst.pos, 0);
      if (h && h.t < maxT && (!best || h.t < best.t)) best = { ...h, hostage: hst, player: null };
    }
    return best;
  }

  damage(victim, attacker, raw, group, w, extra = {}) {
    if (!victim.alive || this.round.phase === "gameover") return;
    const friendly = attacker && attacker !== victim && attacker.side === victim.side;
    if (friendly && !this.cfg.friendlyFire) return;
    let dmg = raw * (friendly ? 0.33 : 1);
    let armorHit = 0;
    const covered = victim.armor > 0 && group !== "legs" && (group !== "head" || victim.helmet);
    if (covered && w?.pen) {
      const reduced = dmg * (w.pen * 0.5);
      armorHit = (dmg - reduced) * 0.5;
      if (armorHit > victim.armor) {
        armorHit = victim.armor;
        dmg = dmg - armorHit * 2;
      } else dmg = reduced;
      victim.armor = Math.max(0, Math.round(victim.armor - armorHit));
      if (!victim.armor) victim.helmet = false;
    }
    dmg = Math.max(1, Math.round(dmg));
    const dealt = Math.min(dmg, victim.hp);
    victim.hp -= dmg;
    if (attacker && attacker !== victim) attacker.dealt[victim.id] = (attacker.dealt[victim.id] || 0) + dealt;
    victim.lastHitBy = attacker?.id;
    victim.lastHurt = this.time;
    this.emit({ t: "hit", v: victim.id, a: attacker?.id, dmg: dealt, group, armor: armorHit > 0, dir: extra.dir?.map(r2) });
    if (victim.hp <= 0) this.kill(victim, attacker, extra.weapon || (w ? Object.keys(WEAPONS).find((k) => WEAPONS[k] === w) : "world"), group === "head", extra.wallbang);
  }

  kill(victim, killer, weapon, headshot = false, wallbang = false) {
    victim.hp = 0;
    victim.alive = false;
    victim.deadThisRound = true;
    victim.deaths++;
    victim.using = null;
    this.dropAll(victim);
    let assister = null;
    if (killer && killer !== victim) {
      if (killer.side === victim.side) {
        killer.kills--;
        this.pay(killer, this.R.teamKill);
      } else {
        killer.kills++;
        killer.roundKills++;
        this.pay(killer, WEAPONS[weapon]?.kill ?? 300);
      }
      // Whoever else did 40 or more damage gets an assist.
      for (const q of this.players.values()) if (q !== killer && q.side !== victim.side && (q.dealt[victim.id] || 0) >= 40) { q.assists++; assister = q.id; break; }
    }
    this.emit({ t: "kill", v: victim.id, k: killer?.id ?? null, w: weapon, hs: headshot, wb: wallbang, as: assister, pos: victim.pos.map(r2), yaw: r2(victim.yaw) });
  }

  stab(p, heavy) {
    const w = WEAPONS.knife;
    p.nextFire = this.time + (heavy ? w.heavyRate : w.rate);
    const eye = this.eye(p);
    const d = forward(p.yaw, p.pitch);
    const wall = this.world.ray(eye, d, w.reach);
    const body = this.hitBodies(p, eye, d, wall ? wall.t : w.reach, null);
    this.emit({ t: "stab", p: p.id, heavy, hit: !!body });
    if (body?.hostage) return this.hurtHostage(body.hostage, heavy ? 65 : 40, p);
    if (!body) return;
    const v = body.player;
    const fv = forward(v.yaw, 0);
    const behind = d[0] * fv[0] + d[2] * fv[2] > 0.5;
    const dmg = behind ? (heavy ? 180 : 90) : heavy ? w.heavy : w.dmg;
    this.damage(v, p, dmg, "chest", null, { weapon: "knife" });
  }

  // ---------- grenades ----------

  throwNade(p, id, lob) {
    if (!id) return;
    const eye = this.eye(p);
    const d = forward(p.yaw, p.pitch + 0.1);
    const sp = lob ? GRENADE.lob : GRENADE.throw;
    const n = { id: this.nextId++, kind: id, owner: p.id, pos: eye.map((v, i) => v + d[i] * 0.4), vel: d.map((v, i) => v * sp + p.vel[i] * 0.8), born: this.time, still: 0 };
    this.nades.push(n);
    this.emit({ t: "throw", p: p.id, kind: id });
  }

  stepNades(dt) {
    for (const n of this.nades) {
      n.vel[1] -= GRENADE.gravity * dt;
      const sp = Math.hypot(...n.vel);
      if (sp > 1e-4) {
        const d = n.vel.map((v) => v / sp);
        const hit = this.world.ray(n.pos, d, sp * dt + GRENADE.radius);
        if (hit) {
          n.pos = n.pos.map((v, i) => v + d[i] * Math.max(0, hit.t - GRENADE.radius));
          const nn = hit.normal;
          const dot = n.vel[0] * nn[0] + n.vel[1] * nn[1] + n.vel[2] * nn[2];
          n.vel = n.vel.map((v, i) => (v - 2 * dot * nn[i]) * GRENADE.bounce);
          if (nn[1] > 0.7 && Math.abs(n.vel[1]) < 1) n.vel[1] = 0;
          if (sp > 2) this.emit({ t: "bounce", pos: n.pos.map(r2) });
        } else n.pos = n.pos.map((v, i) => v + n.vel[i] * dt);
      }
      if (n.pos[1] < -8) { n.done = true; continue; } // into the sea
      n.still = Math.hypot(...n.vel) < 0.3 ? n.still + dt : 0;
      const fuse = WEAPONS[n.kind].fuse;
      if ((n.kind === "smoke" ? n.still > 0.6 || this.time - n.born > 6 : this.time - n.born >= fuse)) this.detonate(n);
    }
    this.nades = this.nades.filter((n) => !n.done);
  }

  detonate(n) {
    n.done = true;
    const w = WEAPONS[n.kind];
    const owner = this.players.get(n.owner);
    const pos = n.pos.map(r2);
    if (n.kind === "he") {
      this.emit({ t: "boom", pos, kind: "he" });
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const c = [q.pos[0], q.pos[1] + 1, q.pos[2]];
        const d = dist(c, n.pos);
        if (d > w.radius || !this.world.clear(n.pos, c)) continue;
        const raw = w.dmg * (1 - d / w.radius) ** 1.5;
        if (raw >= 1) this.damage(q, owner, raw, "chest", { pen: 1.0 }, { weapon: "he", dir: null });
      }
      for (const h of this.hostages) if (h.alive && dist(h.pos, n.pos) < w.radius) this.hurtHostage(h, w.dmg * (1 - dist(h.pos, n.pos) / w.radius) ** 1.5, owner);
    } else if (n.kind === "flash") {
      this.emit({ t: "boom", pos, kind: "flash" });
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const e = this.eye(q);
        const d = dist(e, n.pos);
        if (d > w.radius || !this.world.clear(e, n.pos)) continue;
        const to = n.pos.map((v, i) => (v - e[i]) / Math.max(d, 1e-3));
        const f = forward(q.yaw, q.pitch);
        const facing = to[0] * f[0] + to[1] * f[1] + to[2] * f[2];
        const strength = (1 - d / w.radius) * (facing > 0.5 ? 1 : facing > 0 ? 0.6 : 0.25);
        const secs = 0.3 + 4.6 * strength;
        q.flashEnd = this.time + secs;
        q.flashFull = this.time + secs * 0.45;
        this.emit({ t: "flash", p: q.id, secs: r2(secs), full: r2(secs * 0.45) });
      }
    } else if (n.kind === "smoke") {
      this.smokes.push({ id: n.id, pos: [n.pos[0], Math.max(n.pos[1], 0.2), n.pos[2]], end: this.time + w.last, born: this.time, radius: w.radius });
      this.emit({ t: "smoke", pos, id: n.id, last: w.last });
    }
  }

  // smoked says whether a smoke cloud blocks the line from a to b.
  smoked(a, b) {
    for (const s of this.smokes) {
      const grow = Math.min(1, (this.time - s.born) / 1.2);
      if (segSphere(a, b, s.pos, s.radius * grow)) return true;
    }
    return false;
  }

  // ---------- picking up and dropping ----------

  dropItem(p, slotKey, item, throwIt) {
    const d = forward(p.yaw, 0);
    const sp = throwIt ? 4.5 : 1.2;
    const pos = [p.pos[0], p.pos[1] + 1.2, p.pos[2]];
    const drop = { id: this.nextId++, item: { ...item }, pos, vel: [d[0] * sp + p.vel[0] * 0.5, 2.2, d[2] * sp + p.vel[2] * 0.5], by: p.id, at: this.time, rest: false };
    this.drops.push(drop);
    if (item.id === "c4" && this.bomb) Object.assign(this.bomb, { state: "dropped", carrier: null, drop: drop.id });
    this.emit({ t: "drop", p: p.id, item: item.id });
    return drop;
  }

  dropActive(p) {
    const k = p.active;
    if (k === 3) return;
    if (k === 4) {
      const id = p.slots[4].shift();
      if (id) this.dropItem(p, 4, { id }, true);
    } else if (p.slots[k]) {
      this.dropItem(p, k, p.slots[k], true);
      p.slots[k] = null;
    }
    p.zoom = 0;
    p.reloadEnd = 0;
    this.ensureActive(p);
  }

  dropAll(p) {
    // The dead drop their best gun, the bomb and their defuse kit.
    const best = p.slots[1] ? 1 : p.slots[2] ? 2 : 0;
    if (best) this.dropItem(p, best, p.slots[best], false);
    if (p.slots[5]) this.dropItem(p, 5, p.slots[5], false);
    if (p.defuser) this.dropItem(p, 0, { id: "defuser" }, false);
    if (p.active === 4 && p.slots[4][0]) this.dropItem(p, 4, { id: p.slots[4][0] }, false);
    p.slots = { 1: null, 2: null, 3: { id: "knife" }, 4: [], 5: null };
    p.defuser = false;
  }

  stepDrops(dt) {
    for (const d of this.drops) {
      if (d.rest) continue;
      d.vel[1] -= PLAYER.gravity * dt;
      const body = { pos: d.pos, vel: d.vel };
      const hx = this.world.slide(body.pos, 0.15, 0.1, 0, d.vel[0] * dt);
      const hz = this.world.slide(body.pos, 0.15, 0.1, 2, d.vel[2] * dt);
      if (hx) d.vel[0] *= -0.3;
      if (hz) d.vel[2] *= -0.3;
      if (this.world.slide(body.pos, 0.15, 0.1, 1, d.vel[1] * dt) && d.vel[1] < 0) {
        d.vel = [d.vel[0] * 0.5, 0, d.vel[2] * 0.5];
        if (Math.hypot(d.vel[0], d.vel[2]) < 0.2) d.rest = true;
      }
    }
  }

  slotFor(id) {
    if (id === "defuser") return 0;
    const w = WEAPONS[id];
    return w?.slot ?? 0;
  }

  canTake(p, item) {
    const id = item.id;
    if (id === "c4") return p.side === "t" && !p.slots[5];
    if (id === "defuser") return p.side === "ct" && !p.defuser;
    const slot = this.slotFor(id);
    if (slot === 4) return p.slots[4].filter((g) => g === id).length < WEAPONS[id].max && p.slots[4].length < MAX_GRENADES;
    return slot && !p.slots[slot];
  }

  take(p, d) {
    const id = d.item.id;
    if (id === "c4") {
      p.slots[5] = { id: "c4" };
      if (this.bomb) Object.assign(this.bomb, { state: "carried", carrier: p.id, drop: null });
    } else if (id === "defuser") p.defuser = true;
    else if (this.slotFor(id) === 4) p.slots[4].push(id);
    else p.slots[this.slotFor(id)] = { ...d.item };
    d.taken = true;
    this.emit({ t: "pickup", p: p.id, item: id });
  }

  pickups(p) {
    for (const d of this.drops) {
      if (d.taken) continue;
      if (d.by === p.id && this.time - d.at < 1.2) continue;
      if (flat(p.pos, d.pos) < 0.9 && Math.abs(p.pos[1] + 0.3 - d.pos[1]) < 1.2 && this.canTake(p, d.item)) this.take(p, d);
      else if (d.item.reserve > 0 && flat(p.pos, d.pos) < 0.9) this.scavenge(p, d.item);
    }
    this.drops = this.drops.filter((d) => !d.taken);
  }

  // Walking over a gun of the same kind as yours takes its spare ammo.
  scavenge(p, item) {
    const w = WEAPONS[item.id];
    const mine = p.slots[w?.slot];
    const own = WEAPONS[mine?.id];
    if (!own || own.kind !== w.kind) return;
    const n = Math.min(item.reserve, maxReserve(own) - mine.reserve);
    if (n <= 0) return;
    mine.reserve += n;
    item.reserve -= n;
    this.emit({ t: "ammo", p: p.id, n });
  }

  // Looking at a gun on the ground and pressing use swaps it for yours.
  swapFor(p) {
    const eye = this.eye(p);
    const f = forward(p.yaw, p.pitch);
    let best = null;
    for (const d of this.drops) {
      const to = d.pos.map((v, i) => v - eye[i]);
      const len = Math.hypot(...to);
      if (len > 2.2) continue;
      const dot = (to[0] * f[0] + to[1] * f[1] + to[2] * f[2]) / len;
      if (dot > 0.9 && (!best || dot > best.dot)) best = { d, dot };
    }
    if (!best) return false;
    const d = best.d;
    const slot = this.slotFor(d.item.id);
    if (slot === 1 || slot === 2) {
      if (p.slots[slot]) {
        this.dropItem(p, slot, p.slots[slot], false);
        p.slots[slot] = null;
      }
      this.take(p, d);
      p.active = slot;
      p.drawEnd = this.time + 0.6;
      this.drops = this.drops.filter((x) => !x.taken);
      return true;
    }
    if (this.canTake(p, d.item)) {
      this.take(p, d);
      this.drops = this.drops.filter((x) => !x.taken);
      return true;
    }
    return false;
  }

  // ---------- buying ----------

  canBuy(p) {
    if (!p.alive || !this.world.inBuyZone(p.side, p.pos)) return false;
    if (this.round.phase === "freeze") return true;
    return this.round.phase === "live" && this.time - this.round.liveAt < this.R.buyTime;
  }

  // Ammo is for sale all round long, if you go back to where you started.
  canBuyAmmo(p) {
    return p.alive && (this.round.phase === "freeze" || this.round.phase === "live") && this.world.inBuyZone(p.side, p.pos);
  }

  buyAmmo(p, id) {
    const s = p.slots[AMMO[id].slot];
    const w = WEAPONS[s?.id];
    if (!w || !this.canBuyAmmo(p) || p.money < ammoPrice(w) || s.reserve >= maxReserve(w)) return false;
    p.money -= ammoPrice(w);
    s.reserve = Math.min(maxReserve(w), s.reserve + w.mag);
    this.emit({ t: "buy", p: p.id, item: id });
    return true;
  }

  buy(p, id) {
    if (AMMO[id]) return this.buyAmmo(p, id);
    if (!this.canBuy(p) || !usableBy(id, p.side)) return false;
    const gear = GEAR[id];
    const w = WEAPONS[id];
    let price = (gear || w)?.price;
    if (price === undefined) return false;
    if (id === "kevlar" && p.armor >= 100) return false;
    if (id === "helmet") {
      if (p.helmet && p.armor >= 100) return false;
      if (p.armor >= 100) price = 350;
      else if (p.helmet) price = 650;
    }
    if (id === "defuser" && p.defuser) return false;
    if (w?.kind === "grenade" && !this.canTake(p, { id })) return false;
    if (p.money < price) return false;
    p.money -= price;
    if (id === "kevlar") p.armor = 100;
    else if (id === "helmet") Object.assign(p, { armor: 100, helmet: true });
    else if (id === "defuser") p.defuser = true;
    else if (w.kind === "grenade") p.slots[4].push(id);
    else {
      const slot = w.slot;
      if (p.slots[slot]) this.dropItem(p, slot, p.slots[slot], false);
      p.slots[slot] = this.fill({ id });
      p.prevActive = p.active;
      p.active = slot;
      p.drawEnd = this.time + 0.6;
      p.reloadEnd = 0;
      p.zoom = 0;
    }
    this.emit({ t: "buy", p: p.id, item: id });
    return true;
  }

  // ---------- the bomb and the hostages ----------

  useThings(p, cmd, prev, dt) {
    const use = cmd.use;
    const live = this.round.phase === "live";
    // Planting: the bomb out, on a site, holding fire or use.
    if (live && p.active === 5 && p.slots[5] && (cmd.fire || use) && p.onGround) {
      const site = this.world.siteAt(p.pos);
      if (site && (!p.using || p.using.kind === "plant")) {
        if (!p.using) {
          p.using = { kind: "plant", start: this.time, site };
          this.emit({ t: "planting", p: p.id, site });
        }
        if (this.time - p.using.start >= this.R.plantTime) this.plant(p, site);
        return;
      }
      if (!site && !prev.fire && cmd.fire) this.emit({ t: "msg", text: "The bomb has to be planted at a bomb site", to: p.id });
    }
    // Defusing: close to the planted bomb, holding use.
    if (live && use && p.side === "ct" && this.bomb?.state === "planted" && p.onGround && dist(p.pos, this.bomb.pos) < 1.6) {
      if (!p.using) {
        p.using = { kind: "defuse", start: this.time, kit: p.defuser };
        this.bomb.defuser = p.id;
        this.emit({ t: "defusing", p: p.id, kit: p.defuser });
      }
      if (this.time - p.using.start >= (p.using.kit ? this.R.kitDefuseTime : this.R.defuseTime)) this.defuse(p);
      return;
    }
    if (p.using) {
      if (p.using.kind === "defuse" && this.bomb) this.bomb.defuser = null;
      p.using = null;
    }
    if (use && !prev.use) {
      if (this.swapFor(p)) return;
      if (p.side === "ct") this.toggleHostage(p);
    }
  }

  plant(p, site) {
    p.using = null;
    p.slots[5] = null;
    this.ensureActive(p);
    p.active = p.slots[1] ? 1 : 2;
    this.bomb = { state: "planted", planted: true, carrier: null, pos: [...p.pos], site, plantedAt: this.time, explodeAt: this.time + this.R.bombTime, by: p.id, defuser: null };
    this.pay(p, this.R.plantReward);
    this.emit({ t: "planted", p: p.id, site, pos: p.pos.map(r2) });
  }

  defuse(p) {
    p.using = null;
    this.bomb.state = "defused";
    this.bomb.defuser = null;
    this.pay(p, this.R.defuseReward);
    p.roundKills += 1;
    this.emit({ t: "defused", p: p.id });
    this.endRound("ct", "The bomb has been defused", "defuse");
  }

  stepBomb() {
    const b = this.bomb;
    if (!b) return;
    if (b.state === "carried") {
      const c = this.players.get(b.carrier);
      if (c?.alive) b.pos = [...c.pos];
    } else if (b.state === "dropped") {
      const d = this.drops.find((x) => x.id === b.drop);
      if (d) b.pos = [...d.pos];
    } else if (b.state === "planted" && this.time >= b.explodeAt) {
      b.state = "exploded";
      this.emit({ t: "boom", pos: b.pos.map(r2), kind: "c4" });
      for (const q of this.players.values()) {
        if (!q.alive) continue;
        const d = dist(q.pos, b.pos);
        if (d < this.R.bombRadius) this.damage(q, this.players.get(b.by), this.R.bombDamage * (1 - d / this.R.bombRadius) ** 1.6, "chest", { pen: 1.0 }, { weapon: "c4" });
      }
      for (const h of this.hostages) if (h.alive && dist(h.pos, b.pos) < this.R.bombRadius) { h.alive = false; this.emit({ t: "hostageDied", id: h.id }); }
      if (this.round.phase === "live") this.endRound("t", "The bomb exploded", "bomb");
    }
  }

  toggleHostage(p) {
    const eye = this.eye(p);
    for (const h of this.hostages) {
      if (!h.alive || h.rescued) continue;
      const c = [h.pos[0], h.pos[1] + 1.2, h.pos[2]];
      if (dist(eye, c) > 2.2) continue;
      h.follow = h.follow === p.id ? null : p.id;
      h.path = null;
      this.emit({ t: "hostage", id: h.id, follow: h.follow, p: p.id });
      if (h.follow && !h.everLed) {
        h.everLed = true;
        this.pay(p, 300);
      }
      return true;
    }
    return false;
  }

  hurtHostage(h, dmg, attacker) {
    if (!h.alive) return;
    h.hp -= dmg;
    if (attacker) this.pay(attacker, this.R.hostageHurt);
    if (h.hp <= 0) {
      h.alive = false;
      h.follow = null;
      if (attacker) this.pay(attacker, this.R.hostageKill);
      this.emit({ t: "hostageDied", id: h.id, by: attacker?.id });
    }
  }

  stepHostages(dt) {
    for (const h of this.hostages) {
      if (!h.alive || h.rescued) continue;
      const leader = h.follow && this.players.get(h.follow);
      if (leader && !leader.alive) h.follow = null;
      let cmd = { fwd: 0, side: 0, yaw: h.yaw, jump: false, duck: false, walk: false };
      if (h.follow && leader?.alive) {
        const d = flat(h.pos, leader.pos);
        // Hostages trail a couple of steps behind, and close right up once
        // their leader is standing in a rescue zone.
        if (d > (this.world.inRescue(leader.pos) ? 0.9 : 2.2)) {
          h.repath -= dt;
          if (!h.path || h.repath <= 0) {
            h.path = this.world.path(h.pos, leader.pos) || [leader.pos];
            h.repath = 0.6;
          }
          while (h.path.length > 1 && flat(h.pos, h.path[0]) < 0.7) h.path.shift();
          const target = h.path.length > 1 || d < 5 ? h.path[0] : leader.pos;
          const goal = d < 4 && this.world.clear([h.pos[0], 1, h.pos[2]], [leader.pos[0], 1, leader.pos[2]]) ? leader.pos : target;
          h.yaw = Math.atan2(-(goal[0] - h.pos[0]), -(goal[2] - h.pos[2]));
          cmd = { ...cmd, yaw: h.yaw, fwd: 1, jump: false };
        }
      }
      move(this.world, h, cmd, dt, HOSTAGE_SPEED);
      if (this.world.inRescue(h.pos)) {
        h.rescued = true;
        h.follow = null;
        const rescuer = leader || null;
        if (rescuer) this.pay(rescuer, this.R.rescueReward);
        for (const q of this.team("ct")) if (q !== rescuer) this.pay(q, this.R.rescueTeam);
        this.emit({ t: "rescued", id: h.id, by: rescuer?.id });
      }
    }
  }

  // ---------- what everyone else sees ----------

  snapshot() {
    const P = [];
    for (const p of this.players.values()) {
      P.push({
        id: p.id, n: p.name, b: p.bot ? 1 : 0, s: p.side, a: p.alive ? 1 : 0, hp: Math.max(0, p.hp), ar: p.armor, hm: p.helmet ? 1 : 0, df: p.defuser ? 1 : 0,
        $: p.money, pos: p.pos.map(r2), v: p.vel.map(r2), g: p.onGround ? 1 : 0, d: r2(p.duck), y: Math.round(p.yaw * 1000) / 1000, sy: Math.round((p.spawnYaw ?? p.yaw) * 1000) / 1000, pt: Math.round(p.pitch * 1000) / 1000,
        sl: p.slots, ac: p.active, z: p.zoom, rl: p.reloadEnd ? r2(p.reloadEnd - this.time) : 0, dr: p.drawEnd > this.time ? r2(p.drawEnd - this.time) : 0,
        rc: r2(p.recoil), us: p.using ? { k: p.using.kind, t: r2(this.time - p.using.start), kit: p.using.kit ? 1 : 0 } : null,
        k: p.kills, de: p.deaths, as: p.assists, mv: p.mvps, ack: p.ack, fl: p.flashEnd > this.time ? r2(p.flashEnd - this.time) : 0, j: p.jumpHeld ? 1 : 0,
      });
    }
    return {
      tick: this.tick, time: r2(this.time),
      round: { n: this.round.n, ph: this.round.phase, tm: r2(this.round.timer), w: this.round.winner, why: this.round.reason, half: this.round.half, buy: this.round.phase === "freeze" || (this.round.phase === "live" && this.time - this.round.liveAt < this.R.buyTime) },
      score: this.score, P,
      H: this.hostages.map((h) => ({ id: h.id, pos: h.pos.map(r2), y: r2(h.yaw), a: h.alive ? 1 : 0, f: h.follow, r: h.rescued ? 1 : 0, mv: Math.hypot(h.vel[0], h.vel[2]) > 0.3 ? 1 : 0 })),
      D: this.drops.map((d) => ({ id: d.id, i: d.item.id, pos: d.pos.map(r2), r: d.rest ? 1 : 0 })),
      N: this.nades.map((n) => ({ id: n.id, k: n.kind, pos: n.pos.map(r2) })),
      S: this.smokes.map((s) => ({ id: s.id, pos: s.pos.map(r2), left: r2(s.end - this.time), age: r2(this.time - s.born) })),
      B: this.bomb ? { st: this.bomb.state, c: this.bomb.carrier, pos: this.bomb.pos.map(r2), left: this.bomb.explodeAt ? r2(this.bomb.explodeAt - this.time) : null, site: this.bomb.site, df: this.bomb.defuser } : null,
    };
  }
}

// hitBody tests a ray against a standing (or crouching) person: a head, a
// chest, a stomach and legs. Returns { t, group } for the nearest part.
export function hitBody(o, d, pos, duck) {
  const H = height(duck);
  const eye = eyeHeight(duck);
  const parts = [
    ["head", "sphere", [pos[0], pos[1] + eye + 0.04, pos[2]], 0.15],
    ["chest", "cyl", pos[1] + H * 0.55, pos[1] + eye - 0.1, 0.25],
    ["stomach", "cyl", pos[1] + H * 0.42, pos[1] + H * 0.55, 0.22],
    ["legs", "cyl", pos[1], pos[1] + H * 0.42, 0.2],
  ];
  let best = null;
  for (const part of parts) {
    const t = part[1] === "sphere" ? raySphere(o, d, part[2], part[3]) : rayCylinder(o, d, pos, part[2], part[3], part[4]);
    if (t !== null && (!best || t < best.t)) best = { t, group: part[0] };
  }
  return best;
}

function raySphere(o, d, c, r) {
  const oc = [o[0] - c[0], o[1] - c[1], o[2] - c[2]];
  const b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2];
  const cc = oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2 - r * r;
  const disc = b * b - cc;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : null;
}

function rayCylinder(o, d, pos, y0, y1, r) {
  const ox = o[0] - pos[0], oz = o[2] - pos[2];
  const a = d[0] * d[0] + d[2] * d[2];
  let ts = [];
  if (a > 1e-9) {
    const b = ox * d[0] + oz * d[2];
    const c = ox * ox + oz * oz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const s = Math.sqrt(disc);
      ts.push((-b - s) / a, (-b + s) / a);
    }
  }
  if (Math.abs(d[1]) > 1e-9) for (const y of [y0, y1]) {
    const t = (y - o[1]) / d[1];
    const x = ox + d[0] * t, z = oz + d[2] * t;
    if (x * x + z * z <= r * r) ts.push(t);
  }
  ts = ts.filter((t) => t >= 0).sort((p, q) => p - q);
  for (const t of ts) {
    const y = o[1] + d[1] * t;
    const x = ox + d[0] * t, z = oz + d[2] * t;
    if (y >= y0 - 1e-6 && y <= y1 + 1e-6 && x * x + z * z <= r * r + 1e-6) return t;
  }
  return null;
}

export function segSphere(a, b, c, r) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = Math.max(0, Math.min(1, len2 ? (ac[0] * ab[0] + ac[1] * ab[1] + ac[2] * ab[2]) / len2 : 0));
  const p = [a[0] + ab[0] * t - c[0], a[1] + ab[1] * t - c[1], a[2] + ab[2] * t - c[2]];
  return p[0] ** 2 + p[1] ** 2 + p[2] ** 2 < r * r;
}
