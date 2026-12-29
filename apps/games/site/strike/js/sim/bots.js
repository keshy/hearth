// Computer players. They buy what Counter-Strike players buy with the money
// they have, go for the objective, hunt whoever they hear, and fight with a
// reaction time, aim speed and accuracy set by their skill. Each has a
// character of its own (characters.js), which bends all of that.

import { WEAPONS, usableBy } from "../data/weapons.js";
import { EMPTY_CMD, GRENADE, forward } from "./game.js";
import { playing, styleOf, STYLES, BOT_NAMES } from "./characters.js";
import { eyeHeight } from "./world.js";

export const SKILL = {
  easy: {
    name: "Easy", reaction: 1.9, minReaction: 1.4, turn: 2.25, error: 17, head: 0, burst: 1, stopToShoot: 0.15, view: 0.65,
    pace: 0.64, shotGap: 0.62, fireAngle: 0.48, grenades: 0.25,
  },
  normal: { name: "Normal", reaction: 0.45, turn: 7, error: 3.4, head: 0.25, burst: 4, stopToShoot: 0.5, view: 0.5 },
  hard: { name: "Hard", reaction: 0.22, turn: 14, error: 1.4, head: 0.5, burst: 6, stopToShoot: 0.9, view: 0.35 },
};

export { BOT_NAMES };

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
    this.nadeAt = { t: 0, ct: 0 }; // when a team may throw its next grenade
    this.saidAt = 0;
  }

  brain(p) {
    let b = this.brains.get(p.id);
    if (!b) {
      b = { path: null, goal: null, repath: 0, target: null, seenAt: 0, reactAt: 0, lastSeen: null, heard: null, buys: [], bought: 0, stuck: 0, lastPos: [...p.pos], strafe: 1, strafeT: 0, burst: 0, pause: 0, yaw: p.yaw, pitch: 0, n: 0, wander: null, role: null, throwing: null, trail: [], back: null };
      [b.st, b.s] = playing(p.name, this.skill, () => this.g.rand());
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
      [b.st, b.s] = playing(p.name, this.skill, () => g.rand());
      Object.assign(b, {
        path: null, goal: null, target: null, lastSeen: null, heard: null, buys: this.shopping(p, b.st), bought: 0, wander: null, via: undefined, perch: undefined,
        throwing: null, trail: [], back: null, backed: false, leader: undefined,
        // An attack needs its people, so they don't hang back as long.
        wait: p.slots[5] ? 0 : g.rand() * b.st.wait * (p.side === "t" && g.hasBomb ? 0.4 : 1),
        hunts: g.rand() < b.st.hunt, crouches: g.rand() < b.st.crouch,
      });
      b.role = sites.length ? sites[i++ % sites.length] : null;
      // A big team sends a few round to the other site.
      const split = p.side === "t" && sites.length > 1 && g.team("t").length > 6 && mark(p.id) % 4 === 3;
      b.push = split ? sites.find((s) => s !== this.plan.tSite) : this.plan.tSite;
    }
  }

  // shopping is what a bot buys this round, best first.
  shopping(p, st) {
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
    // Their favourite, if they can pay for a vest as well.
    if (!has1 && this.g.rand() < st.taste) {
      const fav = st.guns.find((id) => usableBy(id, p.side) && money >= WEAPONS[id].price + 650 && WEAPONS[id].slot === 1);
      if (fav) want(fav, WEAPONS[fav].price);
    }
    if (!has1 && !list.length) {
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
      if (st.nades > 1) want(r < 0.5 ? "smoke" : "he", 300), want("flash", 200);
    }
    return list;
  }

  update() {
    const g = this.g;
    if (g.round.n !== this.round) this.newRound();
    this.chatter();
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
    this.keepTrail(p, b);
    if (fighting) b.throwing = null;

    // The right weapon in hand.
    const want = this.weaponFor(p, b, fighting);
    if (want && want !== p.active) cmd.slot = `${want}:${b.n}`;

    // During the freeze, one bot a tick, pick a way there.
    if (b.via === undefined && g.round.phase === "freeze" && (b.n + mark(p.id)) % 64 === 0) {
      b.via = this.wayRound(p, b);
      if (b.st.perch) b.perch = this.findPerch(p, b);
    }

    // Where to go.
    if (b.n % 8 === 0 || !b.goal) b.goal = this.objective(p, b);
    const moveDir = this.steer(p, b, cmd, fighting);

    if (fighting) this.fight(p, b, cmd, moveDir);
    else if (this.lob(p, b, cmd)) moveDir.stop = true;
    else {
      this.lookAhead(p, b, cmd);
      // Reload in a quiet moment.
      const s = p.slots[p.active];
      const w = WEAPONS[s?.id];
      if (w?.mag && s.ammo < w.mag * b.st.topUp && s.reserve > 0 && b.n % 32 === 0) cmd.reload = true;
      this.objectiveActions(p, b, cmd);
      this.spam(p, b, cmd);
      // Digging in, and creeping about.
      if (b.crouches && !moveDir.dir && b.goal && !p.using && g.round.phase === "live") cmd.duck = true;
      if (b.st.quiet && b.heard && g.time - b.heard.at < 6 && flat(p.pos, b.heard.pos) < 30) cmd.walk = true;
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
      const inView = to[0] * f[0] + to[2] * f[2] > (b.target === q.id ? -0.2 : b.s.view);
      if (flashed || !inView) continue;
      if (best && d >= best.d) continue;
      const visible = (g.world.clear(eye, head) || g.world.clear(eye, chest)) && !g.smoked(eye, chest);
      if (visible) best = { q, d };
    }
    if (best) {
      if (b.target !== best.q.id) {
        b.target = best.q.id;
        const delay = b.s.reaction * (0.7 + g.rand() * 0.6);
        const freeze = this.skill.minReaction && g.round.phase === "freeze" ? g.round.timer : 0;
        b.reactAt = g.time + freeze + Math.max(this.skill.minReaction ?? 0, delay);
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
    const s = b.s;
    const aimHead = (mark(b.target) + mark(p.id) * 3 + g.round.n) % 10 < s.head * 10;
    const pt = [q.pos[0] + q.vel[0] * 0.05, q.pos[1] + eyeHeight(q.duck) - (aimHead ? -0.03 : 0.55), q.pos[2] + q.vel[2] * 0.05];
    const eye = g.eye(p);
    const wantYaw = yawTo(eye, pt);
    const wantPitch = Math.atan2(pt[1] - eye[1], flat(eye, pt));
    const dist = flat(p.pos, q.pos);
    const gap = this.skill.shotGap;
    // Wobble the aim by skill, a little less the longer we hold on them.
    const elapsed = (g.time - b.reactAt + 0.3) / 0.8;
    const settle = Math.min(1, gap ? Math.max(0, elapsed) : elapsed);
    const err = (s.error * (1.2 - settle * 0.6) * Math.PI) / 180;
    const sway = gap ? Math.max(err, Math.atan2(0.58, dist)) : err;
    const ey = Math.sin(g.time * 3.1 + mark(p.id)) * sway;
    const ep = Math.cos(g.time * 2.3 + mark(p.id)) * err * 0.6;
    const turn = s.turn * (1 / 64);
    b.yaw += Math.max(-turn, Math.min(turn, wrap(wantYaw + ey - b.yaw)));
    b.pitch += Math.max(-turn, Math.min(turn, wantPitch + ep - b.pitch));
    // Recoil drags the aim up; good bots pull down against it.
    const w = WEAPONS[p.slots[p.active]?.id];
    const comp = w?.kick ? (p.recoil * w.kick.v * Math.PI) / 180 * (0.55 + s.stopToShoot * 0.45) : 0;
    cmd.yaw = b.yaw;
    cmd.pitch = b.pitch - comp;
    if (g.time < b.reactAt) return this.sidestep(p, b, cmd, moveDir, q);
    const off = Math.abs(wrap(wantYaw - b.yaw)) + Math.abs(wantPitch - b.pitch);
    // Stop to shoot (good players counter-strafe).
    if (!b.back && g.rand() < s.stopToShoot) moveDir.stop = true;
    if (w?.kind === "knife") {
      moveDir.chase = q.pos;
      if (dist < 1.6) cmd.fire = true;
      return;
    }
    if (gap) {
      const sniper = w?.kind === "sniper";
      if (sniper && !p.zoom && b.n % 6 === 0) cmd.alt = true;
      // Easy bots commit to imperfect shots and pause between rounds fired.
      const ready = !p.reloadEnd && g.time >= Math.max(p.nextFire, p.drawEnd, p.lastShot + gap);
      if (w?.mag && ready && (!sniper || p.zoom) && off < this.skill.fireAngle) cmd.fire = true;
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
      return this.sidestep(p, b, cmd, moveDir, q);
    }
    if (off < 0.08 + Math.min(0.15, 1.5 / Math.max(dist, 1))) {
      cmd.fire = w?.auto ? true : b.n % 3 === 0;
      b.burst++;
      if (b.burst > burstMax * 6) {
        b.burst = 0;
        b.pause = 0.25 + g.rand() * 0.2;
      }
    }
    if (b.crouches && b.n % 120 < 50 && !b.back) cmd.duck = true;
    // Those who can't keep still dance about while they shoot, too.
    if (b.st.strafe > 0.7 && dist < 15) this.sidestep(p, b, cmd, moveDir, q);
  }

  // sidestep: left and right across their line of fire between bursts, for
  // some with a hop.
  sidestep(p, b, cmd, moveDir, q) {
    const g = this.g;
    if (b.back || !p.onGround) return;
    if (g.time > b.strafeT) {
      b.strafeT = g.time + 0.25 + g.rand() * 0.5;
      b.strafe = g.rand() < b.st.strafe ? (g.rand() < 0.5 ? 1 : -1) : 0;
      if (g.rand() < b.st.jump) cmd.jump = true;
    }
    if (!b.strafe) return;
    const dx = q.pos[0] - p.pos[0], dz = q.pos[2] - p.pos[2];
    const l = Math.hypot(dx, dz) || 1;
    moveDir.dir = [(-dz / l) * b.strafe, (dx / l) * b.strafe];
    moveDir.stop = false;
  }

  // keepTrail remembers the last few seconds' steps, and sends the careful
  // ones back along them when they're badly hurt.
  keepTrail(p, b) {
    const g = this.g;
    if (b.n % 48 === 0) {
      b.trail.push([...p.pos]);
      if (b.trail.length > 6) b.trail.shift();
    }
    if (b.back && g.time > b.back.until) b.back = null;
    if (!b.backed && p.hp < b.st.back * 100 && b.trail.length && g.round.phase === "live" && !p.slots[5] && g.bomb?.state !== "planted") {
      b.backed = true;
      b.back = { pos: b.trail[0], until: g.time + 4 };
      b.path = null;
    }
  }

  // spam: some keep firing for a moment at where someone just was.
  spam(p, b, cmd) {
    const g = this.g;
    if (this.skill.shotGap || !b.st.spam || !b.lastSeen || p.using || g.time - b.lastSeen.at > 0.3 + b.st.spam) return;
    const w = WEAPONS[p.slots[p.active]?.id];
    if (!w?.mag || w.kind === "sniper") return;
    const eye = g.eye(p);
    const at = [b.lastSeen.pos[0], b.lastSeen.pos[1] + 1.2, b.lastSeen.pos[2]];
    const yaw = yawTo(eye, at);
    const turn = b.s.turn / 64;
    b.yaw += Math.max(-turn, Math.min(turn, wrap(yaw - b.yaw)));
    b.pitch = Math.atan2(at[1] - eye[1], flat(eye, at));
    cmd.yaw = b.yaw;
    cmd.pitch = b.pitch;
    // Not through a friend's back.
    const f = forward(yaw, 0);
    const mate = g.team(p.side).some((m) => {
      if (m === p || !m.alive) return false;
      const x = m.pos[0] - p.pos[0], z = m.pos[2] - p.pos[2];
      const along = x * f[0] + z * f[2];
      return along > 0 && Math.abs(x * f[2] - z * f[0]) < 0.8;
    });
    if (!mate && Math.abs(wrap(yaw - b.yaw)) < 0.12) cmd.fire = w.auto ? true : b.n % 8 < 2;
  }

  // lob throws a grenade at someone heard, or just gone round a corner. True
  // while they're busy with it.
  lob(p, b, cmd) {
    const g = this.g;
    let t = b.throwing;
    if (!t) {
      const nades = p.slots[4];
      if (!nades.length || (b.n + mark(p.id)) % 16 || p.using || g.round.phase !== "live" || g.time < this.nadeAt[p.side]) return false;
      const spot = b.lastSeen && g.time - b.lastSeen.at < 4 ? b.lastSeen.pos : b.heard && g.time - b.heard.at < 3 ? b.heard.pos
        : b.st.nades > 1 && b.goal && !b.via ? b.goal : null; // the keen ones clear the way first
      if (!spot || g.rand() > b.st.nades * 0.4 * (this.skill.grenades ?? 1)) return false;
      const d = flat(p.pos, spot);
      if (d < 10 || d > 28) return false;
      const id = nades[Math.floor(g.rand() * nades.length)];
      if (id !== "smoke" && g.alive(p.side).some((m) => flat(m.pos, spot) < 8)) return false;
      // The low arc that lands a little short, if the way there is open.
      const eye = g.eye(p);
      const yaw = yawTo(eye, spot);
      const up = 0.5 * Math.asin(Math.min(1, (GRENADE.gravity * d * 0.85) / GRENADE.throw ** 2));
      if (g.world.ray(eye, forward(yaw, up), d * 0.6)) return false;
      t = b.throwing = { id, yaw, pitch: up - 0.1, until: g.time + 2.5, held: 0 };
      this.nadeAt[p.side] = g.time + 3 + g.rand() * 6;
    }
    if (g.time > t.until || !p.slots[4].includes(t.id)) { b.throwing = null; return false; }
    const turn = b.s.turn / 64;
    b.yaw += Math.max(-turn, Math.min(turn, wrap(t.yaw - b.yaw)));
    b.pitch += Math.max(-turn, Math.min(turn, t.pitch - b.pitch));
    cmd.yaw = b.yaw;
    cmd.pitch = b.pitch;
    if (p.active !== 4) cmd.slot = `4:${b.n}`;
    else if (p.slots[4][0] !== t.id) cmd.slot = `4:${b.n}`; // the next one in the hand
    else if (g.time >= p.drawEnd && Math.abs(wrap(t.yaw - b.yaw)) < 0.03) {
      if (t.held++ < 8) cmd.fire = true;
      else b.throwing = null; // let go
    }
    return true;
  }

  // chatter: now and then somebody has something to say about it.
  chatter() {
    const g = this.g;
    if (g.time < this.saidAt) return;
    const say = (p, what, odds) => {
      const lines = STYLES[styleOf(p.name)].say[what];
      if (!lines || g.rand() > odds) return;
      g.emit({ t: "chat", p: p.id, text: lines[Math.floor(g.rand() * lines.length)] });
      this.saidAt = g.time + 9;
    };
    for (const e of g.lastEvents) {
      if (g.time < this.saidAt) return;
      const k = g.players.get(e.k), v = g.players.get(e.v);
      if (e.t === "kill" && k && v && k !== v) {
        // More to say when a person's involved.
        if (k.bot) say(k, "kill", v.bot ? 0.06 : 0.6);
        else if (v.bot) say(v, "die", 0.3);
      } else if (e.t === "roundEnd") {
        const mvp = g.players.get(e.mvp);
        if (mvp?.bot) say(mvp, "win", 0.4);
      }
    }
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
    const turn = b.s.turn * 0.5 / 64;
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
      const own = this.ownWay(p, b);
      if (own) return own;
      // Guards come running when they hear a fight.
      if (this.answers(p, b, 5)) return b.heard.pos;
      if (g.hasHostages && W.hostageSpots.length && (!g.hasBomb || mark(p.id) % 2)) {
        const h = g.hostages.filter((x) => x.alive && !x.rescued);
        if (h.length) return this.near(p, h[(mark(p.id) >> 1) % Math.min(2, h.length)].pos, 5);
      }
      if (b.push) return W.center(...this.siteCell(b.push, p));
      return W.spawns.ct[0];
    }
    // Counter-terrorists
    if (bomb?.state === "planted") return bomb.pos;
    if (!g.hostages.some((h) => h.follow === p.id && h.alive && !h.rescued)) {
      const own = this.ownWay(p, b);
      if (own) return own;
    }
    if (g.hasHostages) {
      const mine = g.hostages.find((h) => h.follow === p.id && h.alive && !h.rescued);
      if (mine) return W.nearestRescue(p.pos);
      const free = g.hostages.filter((h) => h.alive && !h.rescued && !h.follow);
      const goForIt = !g.hasBomb || mark(p.id) % 2 === 0;
      if (free.length && goForIt) return free.sort((a, c) => flat(a.pos, p.pos) - flat(c.pos, p.pos))[0].pos;
    }
    if (this.answers(p, b, 4)) return b.heard.pos;
    if (b.role) return W.center(...this.siteCell(b.role, p));
    return W.spawns.t[0];
  }

  // answers: do they go and see what that shooting was? Always if it's close.
  answers(p, b, secs) {
    return b.heard && this.g.time - b.heard.at < secs && (b.hunts || flat(p.pos, b.heard.pos) < 14);
  }

  // ownWay is what someone's character has them do instead of the plan: a
  // sniper's spot, or staying by a teammate. null for nothing special.
  ownWay(p, b) {
    const g = this.g;
    if (b.perch && !this.answers(p, b, 4)) return b.perch;
    if (!b.st.buddy) return null;
    if (b.leader === undefined) {
      // A real person first, then whoever's nearest, but not another wingman.
      const mates = g.alive(p.side).filter((m) => m !== p && !this.brains.get(m.id)?.st.buddy);
      mates.sort((x, y) => x.bot - y.bot || flat(x.pos, p.pos) - flat(y.pos, p.pos));
      const real = mates.filter((m) => !m.bot);
      b.leader = (real[mark(p.id) % Math.max(1, real.length)] || mates[0])?.id ?? null;
    }
    const lead = g.players.get(b.leader);
    if (!lead?.alive || lead.side !== p.side) return null;
    return flat(p.pos, lead.pos) < 3.5 ? p.pos : lead.pos;
  }

  // findPerch looks for a spot some way off with a clear view of where the
  // trouble will be, the farther the better.
  findPerch(p, b) {
    const g = this.g, W = g.world;
    const site = p.side === "t" ? b.push : b.role;
    const at = site ? W.siteCenter[site] : g.hostages.length ? g.hostages[mark(p.id) % g.hostages.length].pos : null;
    if (!at) return null;
    const see = [at[0], 1.5, at[2]];
    const spots = [];
    for (let i = 0; i < 40; i++) {
      const c = [Math.floor(g.rand() * W.w), Math.floor(g.rand() * W.h)];
      if (!W.walkable(...c)) continue;
      const pos = W.center(...c);
      const d = flat(pos, at);
      if (d > 14 && d < (p.side === "t" ? 30 : 45) && W.clear([pos[0], pos[1] + 1.6, pos[2]], see)) spots.push([d, pos]);
    }
    spots.sort((x, y) => y[0] - x[0]);
    for (const [, pos] of spots.slice(0, 3)) if (W.path(p.pos, pos)?.length) return pos;
    return null;
  }

  // wayRound picks somewhere to go by way of, so that a team doesn't all
  // take the one shortest route: a spot that makes the trip a bit longer, but
  // not silly. null means straight there.
  wayRound(p, b) {
    const g = this.g, W = g.world;
    // A small team mostly sticks together.
    if (g.rand() > b.st.around * (g.team(p.side).length <= 6 ? 0.25 : 1.1)) return null;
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
    // Hanging back for a bit, unless something's already happening.
    if (b.wait && g.time < g.round.liveAt + b.wait && !fighting && !b.heard) return out;
    let goal = b.back ? b.back.pos : b.goal;
    if (!goal) return out;
    if (b.via && !b.back) {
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
    if (fighting) b.stuck = 0; // standing to shoot isn't being stuck
    else if (b.n % 32 === 0) {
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
    if (this.skill.pace) {
      const scale = this.skill.pace / Math.max(1, Math.hypot(cmd.fwd, cmd.side));
      cmd.fwd *= scale;
      cmd.side *= scale;
    }
  }
}
