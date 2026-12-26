// Computer players. They buy what Counter-Strike players buy with the money
// they have, go for the objective, hunt whoever they hear, and fight with a
// reaction time, aim speed and accuracy set by their skill.

import { WEAPONS } from "../data/weapons.js";
import { EMPTY_CMD, forward } from "./game.js";
import { eyeHeight } from "./world.js";

export const SKILL = {
  easy: { name: "Easy", reaction: 0.8, turn: 3.5, error: 6.5, head: 0.1, burst: 3, stopToShoot: 0.15, view: 0.6 },
  normal: { name: "Normal", reaction: 0.45, turn: 7, error: 3.4, head: 0.25, burst: 4, stopToShoot: 0.5, view: 0.5 },
  hard: { name: "Hard", reaction: 0.22, turn: 14, error: 1.4, head: 0.5, burst: 6, stopToShoot: 0.9, view: 0.35 },
};

export const BOT_NAMES = [
  "Arjun", "Maya", "Leo", "Zara", "Kabir", "Nina", "Omar", "Ivy", "Ravi", "Sofia", "Jonas", "Anika", "Marco", "Tara", "Felix", "Lena", "Dev", "Ines", "Hugo", "Asha",
  "Rohan", "Freya", "Mateo", "Priya", "Oscar", "Noor", "Viktor", "Leila", "Sami", "Greta", "Nikhil", "Clara", "Tomas", "Meera", "Anton", "Yuki", "Bruno", "Isha", "Emil", "Rosa",
];

const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const SIGHT = 85; // meters
// mark is a number that's a bot's own, to spread them out over a site or
// round a hostage and to split up the jobs.
const mark = (id) => [...id].reduce((h, c) => (c >= "0" && c <= "9" ? h * 10 + Number(c) : h), 0);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawTo = (from, to) => Math.atan2(-(to[0] - from[0]), -(to[2] - from[2]));

export class Bots {
  constructor(game, skill = "normal") {
    this.g = game;
    this.skill = SKILL[skill] || SKILL.normal;
    this.brains = new Map();
    this.round = 0;
    this.plan = {};
  }

  brain(p) {
    let b = this.brains.get(p.id);
    if (!b) {
      b = { path: null, goal: null, repath: 0, target: null, seenAt: 0, reactAt: 0, lastSeen: null, heard: null, buys: [], bought: 0, stuck: 0, lastPos: [...p.pos], strafe: 1, strafeT: 0, burst: 0, pause: 0, yaw: p.yaw, pitch: 0, n: 0, wander: null, role: null, nade: 0 };
      this.brains.set(p.id, b);
    }
    return b;
  }

  newRound() {
    const g = this.g;
    this.round = g.round.n;
    const sites = Object.keys(g.world.sites);
    this.plan = { tSite: sites[Math.floor(g.rand() * sites.length)] || null };
    let i = 0;
    for (const p of g.players.values()) {
      if (!p.bot) continue;
      const b = this.brain(p);
      Object.assign(b, { path: null, goal: null, target: null, lastSeen: null, heard: null, buys: this.shopping(p), bought: 0, wander: null, nade: 0, via: undefined });
      b.role = sites.length ? sites[i++ % sites.length] : null;
      // A big team sends a few round to the other site.
      const split = p.side === "t" && sites.length > 1 && g.team("t").length > 6 && mark(p.id) % 4 === 3;
      b.push = split ? sites.find((s) => s !== this.plan.tSite) : this.plan.tSite;
    }
  }

  // shopping is what a bot buys this round, best first.
  shopping(p) {
    let money = p.money;
    const list = [];
    const want = (id, price) => {
      if (money >= price) {
        list.push(id);
        money -= price;
        return true;
      }
      return false;
    };
    const has1 = !!p.slots[1];
    const r = this.g.rand();
    if (!has1) {
      if (p.side === "t") {
        if (money >= 5750 && r < 0.15) want("awp", 4750);
        else if (!want("ak47", 2700) && money >= 2800) want("galil", 1800);
        else if (money >= 1050 && money < 2700 && this.g.round.n > 1) want("mac10", 1050);
      } else {
        if (money >= 6000 && r < 0.15) want("awp", 4750);
        else if (!want("m4a4", 3100) && money >= 3000) want("famas", 2050);
        else if (money >= 1250 && money < 3100 && this.g.round.n > 1) want("mp9", 1250);
      }
    }
    if (p.armor < 100 || !p.helmet) {
      if (list.length || has1) want("helmet", p.armor >= 100 ? 350 : 1000) || want("kevlar", 650);
      else want("kevlar", 650);
    }
    if (p.side === "ct" && !p.defuser && (list.length || has1)) want("defuser", 400);
    if (!list.length && !has1 && money >= 700 && r < 0.5) want("deagle", 700);
    if (list.length || has1) {
      want("flash", 200);
      want(r < 0.5 ? "he" : "smoke", 300);
    }
    return list;
  }

  update() {
    const g = this.g;
    if (g.round.n !== this.round) this.newRound();
    for (const p of g.players.values()) if (p.bot) p.cmd = this.think(p);
  }

  think(p) {
    const g = this.g;
    const b = this.brain(p);
    b.n++;
    const cmd = { ...EMPTY_CMD, seq: b.n, yaw: b.yaw, pitch: b.pitch, buy: p.cmd.buy, slot: p.cmd.slot };
    if (!p.alive || g.round.phase === "waiting" || g.round.phase === "gameover") return cmd;

    // Shopping, one item a tick, while there's time.
    if (b.bought < b.buys.length && g.canBuy(p)) {
      cmd.buy = `${b.buys[b.bought]}:${b.n}`;
      b.bought++;
      return cmd;
    }

    // Looking around is the costly part, so each bot does it 16 times a
    // second, in turns; its ears are always open.
    if ((b.n + mark(p.id)) % 4 === 0 || (b.target && !g.players.get(b.target)?.alive)) this.perceive(p, b);
    this.listen(p, b);
    const fighting = b.target && g.players.get(b.target)?.alive;

    // The right weapon in hand.
    const want = this.weaponFor(p, b, fighting);
    if (want && want !== p.active) cmd.slot = `${want}:${b.n}`;

    // During the freeze, one bot a tick, pick a way there.
    if (b.via === undefined && g.round.phase === "freeze" && (b.n + mark(p.id)) % 64 === 0) b.via = this.wayRound(p, b);

    // Where to go.
    if (b.n % 8 === 0 || !b.goal) b.goal = this.objective(p, b);
    const moveDir = this.steer(p, b, cmd, fighting);

    if (fighting) this.fight(p, b, cmd, moveDir);
    else {
      this.lookAhead(p, b, cmd);
      // Reload in a quiet moment.
      const s = p.slots[p.active];
      const w = WEAPONS[s?.id];
      if (w?.mag && s.ammo < w.mag * 0.5 && s.reserve > 0 && b.n % 32 === 0) cmd.reload = true;
      this.objectiveActions(p, b, cmd);
    }
    this.applyMove(p, cmd, moveDir);
    return cmd;
  }

  weaponFor(p, b, fighting) {
    if (p.using) return null;
    const g = this.g;
    if (b.planting) return 5;
    const usable = (k) => {
      const s = p.slots[k];
      return s && (s.ammo > 0 || s.reserve > 0 || k === 3);
    };
    if (b.throwing) return 4;
    if (usable(1)) return 1;
    if (usable(2)) return 2;
    return 3;
  }

  // ---------- seeing and hearing ----------

  perceive(p, b) {
    const g = this.g;
    const eye = g.eye(p);
    const flashed = p.flashEnd > g.time && p.flashFull > g.time;
    const f = forward(b.yaw, 0);
    let best = null;
    for (const q of g.players.values()) {
      if (!q.alive || q.side === p.side || q.side === "spec") continue;
      const chest = [q.pos[0], q.pos[1] + eyeHeight(q.duck) - 0.3, q.pos[2]];
      const head = [q.pos[0], q.pos[1] + eyeHeight(q.duck), q.pos[2]];
      const d = flat(p.pos, q.pos);
      if (d > SIGHT) continue;
      const to = [(chest[0] - eye[0]) / d, 0, (chest[2] - eye[2]) / d];
      const inView = to[0] * f[0] + to[2] * f[2] > (b.target === q.id ? -0.2 : this.skill.view);
      if (flashed || !inView) continue;
      if (best && d >= best.d) continue;
      const visible = (g.world.clear(eye, head) || g.world.clear(eye, chest)) && !g.smoked(eye, chest);
      if (visible) best = { q, d };
    }
    if (best) {
      if (b.target !== best.q.id) {
        b.target = best.q.id;
        b.reactAt = g.time + this.skill.reaction * (0.7 + g.rand() * 0.6);
        b.burst = 0;
      }
      b.lastSeen = { pos: [...best.q.pos], at: g.time };
    } else if (b.target) {
      b.target = null;
    }
  }

  // listen: gunshots give enemies away.
  listen(p, b) {
    const g = this.g;
    for (const e of g.lastEvents) {
      if (e.t !== "shot" || !e.from) continue;
      const q = g.players.get(e.p);
      if (!q || q.side === p.side) continue;
      if (flat(p.pos, e.from) < (WEAPONS[e.w]?.silenced ? 12 : 35)) b.heard = { pos: [...q.pos], at: g.time };
    }
  }

  // ---------- fighting ----------

  fight(p, b, cmd, moveDir) {
    const g = this.g;
    const q = g.players.get(b.target);
    const s = this.skill;
    const aimHead = (mark(b.target) + g.round.n) % 10 < s.head * 10;
    const pt = [q.pos[0] + q.vel[0] * 0.05, q.pos[1] + eyeHeight(q.duck) - (aimHead ? -0.03 : 0.55), q.pos[2] + q.vel[2] * 0.05];
    const eye = g.eye(p);
    const wantYaw = yawTo(eye, pt);
    const wantPitch = Math.atan2(pt[1] - eye[1], flat(eye, pt));
    // Wobble the aim by skill, a little less the longer we hold on them.
    const settle = Math.min(1, (g.time - b.reactAt + 0.3) / 0.8);
    const err = (s.error * (1.2 - settle * 0.6) * Math.PI) / 180;
    const ey = Math.sin(g.time * 3.1 + mark(p.id)) * err;
    const ep = Math.cos(g.time * 2.3 + mark(p.id)) * err * 0.6;
    const turn = s.turn * (1 / 64);
    b.yaw += Math.max(-turn, Math.min(turn, wrap(wantYaw + ey - b.yaw)));
    b.pitch += Math.max(-turn, Math.min(turn, wantPitch + ep - b.pitch));
    // Recoil drags the aim up; good bots pull down against it.
    const w = WEAPONS[p.slots[p.active]?.id];
    const comp = w?.kick ? (p.recoil * w.kick.v * Math.PI) / 180 * (0.55 + s.stopToShoot * 0.45) : 0;
    cmd.yaw = b.yaw;
    cmd.pitch = b.pitch - comp;
    if (g.time < b.reactAt) return;
    const off = Math.abs(wrap(wantYaw - b.yaw)) + Math.abs(wantPitch - b.pitch);
    const dist = flat(p.pos, q.pos);
    // Stop to shoot (good players counter-strafe).
    if (g.rand() < s.stopToShoot) moveDir.stop = true;
    if (w?.kind === "knife") {
      moveDir.chase = q.pos;
      if (dist < 1.6) cmd.fire = true;
      return;
    }
    if (w?.kind === "sniper") {
      if (!p.zoom && b.n % 6 === 0) cmd.alt = true;
      if (p.zoom && off < 0.03) cmd.fire = true;
      return;
    }
    const burstMax = dist > 25 ? 2 : dist > 12 ? s.burst : 30;
    if (b.pause > 0) {
      b.pause -= 1 / 64;
      return;
    }
    if (off < 0.08 + Math.min(0.15, 1.5 / Math.max(dist, 1))) {
      cmd.fire = w?.auto ? true : b.n % 3 === 0;
      b.burst++;
      if (b.burst > burstMax * 6) {
        b.burst = 0;
        b.pause = 0.25 + g.rand() * 0.2;
      }
    }
    if (dist < 8 && b.n % 120 < 40 && s.stopToShoot > 0.5) cmd.duck = true;
  }

  lookAhead(p, b, cmd) {
    const g = this.g;
    let yaw = b.yaw;
    if (b.path?.length > 1) yaw = yawTo(p.pos, b.path[Math.min(2, b.path.length - 1)]);
    else if (b.heard && g.time - b.heard.at < 6) yaw = yawTo(p.pos, b.heard.pos);
    else if (b.lastSeen && g.time - b.lastSeen.at < 4) yaw = yawTo(p.pos, b.lastSeen.pos);
    else {
      // Standing guard: keep checking the ways in, the longer views first.
      if (!(b.watchUntil > g.time)) {
        b.watchUntil = g.time + 0.9 + g.rand() * 1.4;
        const eye = g.eye(p);
        let far = -1;
        for (let i = 0; i < 4; i++) {
          const a = g.rand() * Math.PI * 2;
          const len = g.world.ray(eye, forward(a, 0), 40)?.t ?? 40;
          if (len > far) { far = len; b.watch = a; }
        }
      }
      yaw = b.watch;
    }
    const turn = this.skill.turn * 0.5 / 64;
    b.yaw += Math.max(-turn, Math.min(turn, wrap(yaw - b.yaw)));
    b.pitch += (0 - b.pitch) * 0.1;
    cmd.yaw = b.yaw;
    cmd.pitch = b.pitch;
  }

  // ---------- objectives ----------

  objective(p, b) {
    const g = this.g;
    const W = g.world;
    const bomb = g.bomb;
    if (g.round.phase === "freeze") return null;
    if (p.side === "t") {
      if (bomb?.state === "dropped") {
        const nearest = g.alive("t").sort((a, c) => flat(a.pos, bomb.pos) - flat(c.pos, bomb.pos))[0];
        if (nearest === p) return bomb.pos;
      }
      if (bomb?.state === "planted") return this.near(p, bomb.pos, 6);
      if (p.slots[5] && this.plan.tSite) return W.center(...this.siteCell(this.plan.tSite, p));
      // Guards come running when they hear a fight.
      if (b.heard && g.time - b.heard.at < 5) return b.heard.pos;
      if (g.hasHostages && W.hostageSpots.length && (!g.hasBomb || mark(p.id) % 2)) {
        const h = g.hostages.filter((x) => x.alive && !x.rescued);
        if (h.length) return this.near(p, h[(mark(p.id) >> 1) % Math.min(2, h.length)].pos, 5);
      }
      if (b.push) return W.center(...this.siteCell(b.push, p));
      return W.spawns.ct[0];
    }
    // Counter-terrorists
    if (bomb?.state === "planted") return bomb.pos;
    if (g.hasHostages) {
      const mine = g.hostages.find((h) => h.follow === p.id && h.alive && !h.rescued);
      if (mine) return W.nearestRescue(p.pos);
      const free = g.hostages.filter((h) => h.alive && !h.rescued && !h.follow);
      const goForIt = !g.hasBomb || mark(p.id) % 2 === 0;
      if (free.length && goForIt) return free.sort((a, c) => flat(a.pos, p.pos) - flat(c.pos, p.pos))[0].pos;
    }
    if (b.heard && g.time - b.heard.at < 4) return b.heard.pos;
    if (b.role) return W.center(...this.siteCell(b.role, p));
    return W.spawns.t[0];
  }

  // wayRound picks somewhere to go by way of, so that a team doesn't all
  // take the one shortest route: a spot that makes the trip a bit longer, but
  // not silly. null means straight there.
  wayRound(p, b) {
    const g = this.g, W = g.world;
    if (g.team(p.side).length <= 6 || g.rand() < 0.3) return null; // a small team sticks together
    const site = p.side === "t" ? b.push : b.role;
    const h = g.hasHostages && g.hostages.length ? g.hostages[mark(p.id) % g.hostages.length].pos : null;
    const goal = site && !(h && mark(p.id) % 2) ? W.center(...this.siteCell(site, p)) : h;
    if (!goal) return null;
    const len = (a, z) => W.path(a, z)?.length ?? Infinity;
    const straight = len(p.pos, goal);
    for (let i = 0; i < 6; i++) {
      const c = [Math.floor(g.rand() * W.w), Math.floor(g.rand() * W.h)];
      if (!W.walkable(...c)) continue;
      const at = W.center(...c);
      const trip = len(p.pos, at) + len(at, goal);
      if (trip > straight * 1.1 && trip < straight * 1.5) return at;
    }
    return null;
  }

  siteCell(site, p) {
    const cells = this.g.world.sites[site];
    return cells[(mark(p.id) * 7) % cells.length];
  }

  near(p, pos, r) {
    const a = (mark(p.id) * 2.4) % (Math.PI * 2);
    const W = this.g.world;
    const spot = [pos[0] + Math.cos(a) * r * 0.6, 0, pos[2] + Math.sin(a) * r * 0.6];
    return W.walkable(...W.cellOf(spot)) ? spot : pos;
  }

  objectiveActions(p, b, cmd) {
    const g = this.g;
    b.planting = false;
    // Plant on arrival.
    if (p.slots[5] && g.round.phase === "live") {
      const site = g.world.siteAt(p.pos);
      if (site && (site === this.plan.tSite || flat(p.pos, b.goal || p.pos) < 3)) {
        b.planting = true;
        if (p.active === 5) cmd.use = true;
        else cmd.slot = `5:${b.n}`;
      }
    }
    // Defuse when close and nobody is in sight.
    if (p.side === "ct" && g.bomb?.state === "planted" && flat(p.pos, g.bomb.pos) < 1.3) cmd.use = true;
    // Pick up hostages.
    if (p.side === "ct" && g.hasHostages && !g.hostages.some((h) => h.follow === p.id)) {
      for (const h of g.hostages) {
        if (h.alive && !h.rescued && !h.follow && flat(p.pos, h.pos) < 1.8) {
          cmd.yaw = b.yaw = yawTo(p.pos, h.pos);
          cmd.pitch = b.pitch = -0.4;
          if (b.n % 10 === 0) cmd.use = true;
        }
      }
    }
  }

  // ---------- moving ----------

  steer(p, b, cmd, fighting) {
    const g = this.g;
    const out = { dir: null, stop: false, chase: null };
    if (g.round.phase === "freeze" || p.using) return out;
    let goal = b.goal;
    if (!goal) return out;
    if (b.via) {
      // Forget the scenic route once there's something to run to.
      if (g.bomb?.state === "planted" || (b.heard && g.time - b.heard.at < 4) || flat(p.pos, b.via) < 3) b.via = null;
      else goal = b.via;
    }
    if (flat(p.pos, goal) < 0.8) return out;
    b.repath -= 1 / 64;
    if (!b.path || b.repath <= 0 || (b.pathGoal && flat(b.pathGoal, goal) > 2)) {
      b.path = g.world.path(p.pos, goal);
      b.pathGoal = goal;
      b.repath = 1.5 + g.rand();
    }
    if (!b.path?.length) return out;
    while (b.path.length > 1 && flat(p.pos, b.path[0]) < 0.9) b.path.shift();
    const next = b.path[0];
    const dx = next[0] - p.pos[0], dz = next[2] - p.pos[2];
    const len = Math.hypot(dx, dz) || 1;
    out.dir = [dx / len, dz / len];
    // Stuck on something: hop and sidestep.
    if (b.n % 32 === 0) {
      const moved = flat(p.pos, b.lastPos);
      b.stuck = moved < 0.3 ? b.stuck + 1 : 0;
      b.lastPos = [...p.pos];
      if (b.stuck >= 2) {
        cmd.jump = true;
        b.strafe = -b.strafe;
        b.path = null;
      }
    }
    return out;
  }

  applyMove(p, cmd, m) {
    let dir = m.dir;
    if (m.chase) {
      const dx = m.chase[0] - p.pos[0], dz = m.chase[2] - p.pos[2];
      const l = Math.hypot(dx, dz) || 1;
      dir = [dx / l, dz / l];
    }
    if (!dir || (m.stop && !m.chase)) return;
    const f = [-Math.sin(cmd.yaw), -Math.cos(cmd.yaw)];
    const r = [Math.cos(cmd.yaw), -Math.sin(cmd.yaw)];
    cmd.fwd = Math.max(-1, Math.min(1, (dir[0] * f[0] + dir[1] * f[1]) * 1.5));
    cmd.side = Math.max(-1, Math.min(1, (dir[0] * r[0] + dir[1] * r[1]) * 1.5));
  }
}
