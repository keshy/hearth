// A five-on-five game: movement, the ball, the rules and the clock. No rendering, and all chance comes
// from the seed, so a game can be replayed exactly. ai.js decides what computer players want to do.

import { COURT, rimAt, rimDistance, isThree, inBackcourt } from "./court.js";
import { GRAVITY, makeBall, launch, shotAngle, stepBall, predict } from "./ball.js";
import { think } from "./ai.js";

export const STEP = 1 / 60;
export const SHOT = { jumper: 0.62, free: 0.80, layup: 0.52, dunk: 0.56 };   // seconds from start to ideal release
const LAND = { jumper: 0.55, free: 0.6, layup: 0.55, dunk: 0.75 };           // and from release to moving again
const STEAL_REACH = 1.35;
const CONTEST_NEAR = 1.65;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const turnTo = (from, to, most) => { const d = Math.atan2(Math.sin(to - from), Math.cos(to - from)); return from + clamp(d, -most, most); };
export const facing = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);            // 0 faces +Z

function random(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const newStats = () => ({ pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, ast: 0, stl: 0, blk: 0, to: 0, pf: 0, sec: 0 });

export class Game {
  /**
   * teams: [home, away] from a league file. minutes: length of a quarter. humans: which teams a person
   * plays, e.g. [0]. level: computer skill against people, 0 (gentle) to 1 (tough).
   */
  constructor({ teams, seed = 1, minutes = 3, humans = [], level = 0.5, quarters = 4, practice = false }) {
    Object.assign(this, { teams, minutes, humans, level, quarters, practice });
    this.rand = random(seed);
    this.time = 0; this.period = 1; this.clock = minutes * 60; this.shotClock = 24;
    this.score = [0, 0]; this.fouls = [0, 0]; this.line = [[0], [0]];
    this.events = []; this.ball = { ...makeBall(), state: "dead", holder: null, last: null };
    this.squads = teams.map((t, team) => t.players.map((data, n) => ({ data, team, n, stats: newStats(), energy: 1 })));
    this.players = this.squads.flatMap((s, team) => s.slice(0, 5).map((m, slot) => this.enter(m, team, slot)));
    this.assign(0); this.assign(1);
    this.control = [0, 5]; this.inputs = [{}, {}];
    this.possession = 0; this.setPhase("tip", 2.2); this.placeTip();
    if (practice) this.startPractice();
  }

  enter(member, team, slot, at = { x: 0, z: 0 }) {
    return { id: team * 5 + slot, team, slot, member, data: member.data, stats: member.stats, p: { ...at }, v: { x: 0, z: 0 }, face: 0, h: 0, act: null, want: { x: at.x, z: at.z, sprint: false }, hand: 1, dribble: false, held: 0, stun: 0, mind: {}, radius: 0.34 + (member.data.weight - 80) * 0.0012 };
  }

  /** Who does what with the ball: 0 runs the offence, 4 works inside and screens, the rest space the floor. */
  assign(t) {
    const left = this.team(t), take = (f) => left.splice(left.indexOf(left.reduce((a, b) => (f(b) > f(a) ? b : a))), 1)[0];
    take((p) => p.data.handle * 0.6 + p.data.pass * 0.25 + p.data.overall * 0.9).role = 0;
    take((p) => p.data.height * 60 + p.data.finish * 0.3 + p.data.strength * 0.2 - p.data.three * 0.25).role = 4;
    take((p) => p.data.handle * 0.5 + p.data.overall).role = 1;
    take((p) => p.data.three * 0.5 + p.data.overall).role = 2;
    left[0].role = 3;
  }

  // ---- Small questions --------------------------------------------------------------------------
  side(team) { return (team === 0 ? 1 : -1) * (this.period > this.quarters / 2 ? -1 : 1); }   // the basket a team attacks
  rim(team) { return rimAt(this.side(team)); }
  team(t) { return this.players.slice(t * 5, t * 5 + 5); }
  get holder() { return this.ball.holder; }
  isHuman(p) { return this.humans.includes(p.team) && this.control[p.team] === p.id; }
  reach(p) { return p.data.height * 1.31 + p.h; }
  leap(p) { return 0.42 + (p.data.jump - 50) * 0.009; }
  emit(type, data = {}) { this.events.push({ type, time: this.time, ...data }); }
  drain() { const e = this.events; this.events = []; return e; }
  setPhase(phase, timer = 0) { this.phase = phase; this.timer = timer; }
  chance(p) { return this.rand() < p; }

  // ---- Shooting ---------------------------------------------------------------------------------

  /** How bothered a shot from here would be, 0 (open) to 1 (smothered). */
  contest(p) {
    let most = 0;
    const rim = this.rim(p.team);
    for (const d of this.team(1 - p.team)) {
      const gap = dist(d.p, p.p);
      if (gap > 2.6) continue;
      const toRim = Math.cos(facing(p.p, rim) - facing(p.p, d.p));
      const height = clamp((d.data.height - p.data.height) * 1.2 + (d.h - p.h * 0.5) * 0.8, -0.25, 0.26);
      most = Math.max(most, clamp((2.1 - gap) / 1.5, 0, 1) * (0.7 + 0.3 * toRim) * (0.62 + height + (d.data.defence - 74) * 0.010 + (d.act?.type === "jump" ? 0.2 : 0)));
    }
    return clamp(most, 0, 1);
  }

  /** Chance a shot goes in. timing: 1 is a clean release, 0 a dreadful one. */
  makeChance(p, kind, contest, timing = 1) {
    const r = p.data, d = rimDistance(p.p, this.side(p.team)), tired = (1 - p.member.energy) * 0.12;
    let c;
    if (kind === "free") c = 0.76 + (Math.max(r.three, r.mid) - 74) * 0.0085;
    else if (kind === "dunk") c = 0.95 - contest * 0.22;
    else if (kind === "layup") c = (0.79 + (r.finish - 75) * 0.0075) * (1 - 0.34 * contest) - Math.max(0, d - 2) * 0.05;
    else {
      const three = isThree(p.p, this.side(p.team));
      c = three ? 0.465 + (r.three - 76) * 0.0062 - Math.max(0, d - 7.6) * 0.085 : 0.55 + (r.mid - 75) * 0.006 - Math.max(0, d - 3) * 0.008;
      c *= 1 - 0.46 * contest;
      c -= Math.min(0.1, Math.hypot(p.v.x, p.v.z) * 0.025);
    }
    c = (c - tired) * lerp(0.35, 1, timing) + (timing > 0.96 && kind !== "dunk" && this.isHuman(p) ? 0.18 : 0);
    // A perfect release with nobody near, from a sensible distance, is as good as in.
    if (timing === 1 && kind === "jumper" && this.isHuman(p) && contest < 0.25 && d < 8.6) c = Math.max(c, 0.95);
    return clamp(c, 0.01, 0.99);
  }

  shotKind(p) {
    const side = this.side(p.team), d = rimDistance(p.p, side), rim = this.rim(p.team);
    if (d > 4.4) return "jumper";
    const pace = Math.hypot(p.v.x, p.v.z), toward = pace > 0.5 ? Math.cos(Math.atan2(p.v.x, p.v.z) - facing(p.p, rim)) : 0;
    const inFront = side * p.p.x < COURT.rimX + 0.4;
    if (inFront && d < 3.3 && p.data.dunk > 62 && (pace * toward > 2.2 || (d < 1.6 && p.data.height > 2.03)) && this.contest(p) < 0.35 + (p.data.dunk - 60) * 0.011) return "dunk";
    if (d < 2.6 || (pace * toward > 1.8 && d < 4.4)) return "layup";
    return "jumper";
  }

  startShot(p) {
    if (this.holder !== p || p.act || p.stun > 0) return false;
    const kind = this.phase === "free" ? "free" : this.shotKind(p);
    p.act = { type: "shot", kind, t: 0, from: { ...p.p }, ideal: SHOT[kind], released: false, let: null, start: Math.hypot(p.v.x, p.v.z) };
    if (kind === "dunk") { const r = this.rim(p.team), a = facing(r, p.p); p.act.to = { x: r.x + Math.sin(a) * 0.62, z: r.z + Math.cos(a) * 0.62 }; }
    if (kind === "layup") { const r = this.rim(p.team), a = facing(r, p.p); p.act.to = { x: r.x + Math.sin(a) * 0.85, z: r.z + Math.cos(a) * 0.85 }; }
    p.dribble = false;
    this.emit("gather", { player: p, kind });
    return true;
  }

  /** Where the ball leaves the hand. */
  releasePoint(p) {
    const r = this.rim(p.team), a = facing(p.p, r), out = p.act.kind === "layup" ? 0.4 : 0.22;
    return { x: p.p.x + Math.sin(a) * out, y: p.data.height * (p.act.kind === "layup" ? 1.22 : 1.17) + p.h, z: p.p.z + Math.cos(a) * out };
  }

  release(p, timing) {
    const { kind } = p.act, b = this.ball, side = this.side(p.team), contest = kind === "free" ? 0 : this.contest(p);
    p.act.released = true; p.act.releasedAt = p.act.t; p.act.timing = timing;
    const points = kind === "free" ? 1 : isThree(p.act.from, side) ? 3 : 2;
    const shot = { by: p, kind, points, contest, timing, side, from: { ...p.act.from }, distance: rimDistance(p.act.from, side), beat: this.clock <= 0, foul: null, assist: this.time - (p.gotAt ?? -9) < 3.2 && p.gotFrom?.team === p.team ? p.gotFrom : null };
    if (kind !== "free") {
      const blocker = this.blocker(p);
      if (blocker) return this.block(blocker, p, shot);
      const bump = this.bump(p, contest);
      if (bump) shot.foul = bump;
    }
    let c = this.makeChance(p, kind, contest, timing);
    if (shot.foul) c *= kind === "dunk" ? 0.7 : 0.42;
    const goes = this.chance(c);
    b.holder = null; b.last = p; b.touched = false; b.state = "shot"; b.shot = shot; b.spin = -9;
    if (kind === "dunk") {
      const r = this.rim(p.team);
      b.p = { x: r.x + (goes ? 0 : 0.1 * -side), y: COURT.rimHeight + 0.2, z: r.z + (goes ? 0 : 0.17) };
      b.v = goes ? { x: 0, y: -5, z: 0 } : { x: -side * 2, y: 2.6, z: (this.rand() - 0.5) * 2 };
    } else this.aim(b, this.releasePoint(p), this.rim(p.team), kind, goes);
    shot.goes = goes;
    this.emit("release", { player: p, shot });
  }

  /** Finds a real throw that does what the odds decided: drops, or misses by a believable amount. */
  aim(b, from, rim, kind, goes) {
    const d = Math.hypot(rim.x - from.x, rim.z - from.z), ux = (rim.x - from.x) / (d || 1), uz = (rim.z - from.z) / (d || 1);
    const angle = kind === "layup" ? 1.15 : shotAngle(d) + (this.rand() - 0.5) * 0.08;
    let best = null;
    for (let n = 0; n < 24; n++) {
      const wide = goes ? 0.07 * (1 - n / 24) : 0.13 + n * 0.008;
      const long = goes ? (this.rand() - 0.4) * 2 * wide : (this.chance(0.55) ? 1 : -1) * (wide + this.rand() * 0.14), off = goes ? (this.rand() - 0.5) * 2 * wide : (this.rand() - 0.5) * 0.3;
      const to = { x: rim.x + ux * long - uz * off, y: rim.y, z: rim.z + uz * long + ux * off };
      const throwIt = { p: { ...from }, v: launch(from, to, angle) }, seen = predict(throwIt, 2.4);
      best = throwIt;
      if (seen.scored === goes) break;
    }
    b.p = best.p; b.v = best.v;
  }

  blocker(p) {
    const at = this.releasePoint(p), rim = this.rim(p.team);
    for (const d of this.team(1 - p.team)) {
      if (d.act?.type !== "jump" || d.h < 0.12) continue;
      const gap = Math.hypot(d.p.x - at.x, d.p.z - at.z), ahead = Math.cos(facing(p.p, rim) - facing(p.p, d.p));
      if (gap > 1.15 || ahead < -0.3) continue;
      const over = this.reach(d) + 0.12 - at.y, base = p.act.kind === "dunk" ? 0.02 : p.act.kind === "layup" ? 0.24 : 0.035;
      if (over > 0 && this.chance(clamp(base + (d.data.block - 70) * 0.009 + over * 0.1 - gap * 0.12, 0.01, 0.6))) return d;
    }
    return null;
  }

  block(d, p, shot) {
    const b = this.ball, a = facing(p.p, d.p) + (this.rand() - 0.5) * 1.6;
    b.holder = null; b.p = this.releasePoint(p); b.state = "loose"; b.last = d; b.touched = false;
    b.shot = { ...shot, blockedBy: d };
    b.v = { x: Math.sin(a) * (2 + this.rand() * 3), y: 1.5 + this.rand() * 2, z: Math.cos(a) * (2 + this.rand() * 3) };
    d.stats.blk++; p.stats.fga++; if (shot.points === 3) p.stats.tpa++;
    this.emit("block", { player: d, on: p });
  }

  /** Did a defender foul the shooter? */
  bump(p, contest) {
    for (const d of this.team(1 - p.team)) {
      const gap = dist(d.p, p.p);
      if (gap > 0.95) continue;
      const base = p.act.kind === "jumper" ? 0.026 : 0.27;
      if (this.chance(base + (d.act?.type === "jump" ? 0.05 : 0) + contest * 0.03)) return d;
    }
    return null;
  }

  // ---- Passing, stealing, jumping ----------------------------------------------------------------

  canReachBall(defender) {
    const h = this.holder;
    return this.phase === "live" && !!h && h.team !== defender.team && dist(h.p, defender.p) <= STEAL_REACH;
  }

  stealWindow() {
    const h = this.holder;
    return !!h?.dribble && !h.act && Math.abs(h.phase - 0.5) <= 0.24;
  }

  nearShooter(defender) {
    const h = this.holder;
    return !!h && h.team !== defender.team && dist(h.p, defender.p) <= CONTEST_NEAR;
  }

  pass(p, to) {
    if (this.holder !== p || !to || to === p || p.stun > 0 || (p.act && !(p.act.type === "shot" && !p.act.released && p.act.kind !== "dunk")) || this.phase === "free") return false;
    const b = this.ball, from = { x: p.p.x + Math.sin(facing(p.p, to.p)) * 0.4, y: 1.35 + p.h, z: p.p.z + Math.cos(facing(p.p, to.p)) * 0.4 };
    const d = dist(p.p, to.p), pace = clamp(10 + d * 0.45, 11, 17) * (0.9 + p.data.pass * 0.0013);
    let t = d / pace;
    for (let i = 0; i < 2; i++) t = Math.max(0.12, Math.hypot(to.p.x + to.v.x * t - from.x, to.p.z + to.v.z * t - from.z) / pace);
    const err = clamp((86 - p.data.pass) * 0.006, 0, 0.3) * (d / 9), at = { x: clamp(to.p.x + to.v.x * t, -13.7, 13.7) + (this.rand() - 0.5) * err, y: 1.3, z: clamp(to.p.z + to.v.z * t, -7, 7) + (this.rand() - 0.5) * err };
    b.holder = null; b.last = p; b.state = "pass"; b.target = to; b.from = p; b.flight = 0; b.due = t; b.seen = new Set(); b.p = from;
    b.v = { x: (at.x - from.x) / t, y: (at.y - from.y) / t + 0.5 * GRAVITY * t, z: (at.z - from.z) / t };
    p.dribble = false; p.act = { type: "pass", t: 0, long: 0.34, to: to.id };
    p.face = facing(p.p, to.p);
    if (this.humans.includes(p.team)) this.control[p.team] = to.id;
    this.emit("pass", { player: p, to });
    return true;
  }

  /** The team-mate best lined up with a direction, or the best option when there is none. */
  passTarget(p, x = 0, z = 0) {
    let best = null, most = -Infinity;
    for (const m of this.team(p.team)) {
      if (m === p) continue;
      const dx = m.p.x - p.p.x, dz = m.p.z - p.p.z, d = Math.hypot(dx, dz) || 1;
      const s = Math.hypot(x, z) > 0.25 ? ((dx * x + dz * z) / d / Math.hypot(x, z)) * 3 - d * 0.04 + this.laneOpen(p, m) * 0.4 : this.laneOpen(p, m) * 1.5 - this.contest(m) - Math.abs(d - 6) * 0.08;
      if (s > most) { most = s; best = m; }
    }
    return best;
  }

  /** 1 when nobody is near the line of a pass, 0 when somebody is standing in it. */
  laneOpen(p, m) {
    const dx = m.p.x - p.p.x, dz = m.p.z - p.p.z, l2 = dx * dx + dz * dz || 1;
    let open = 1;
    for (const d of this.team(1 - p.team)) {
      const t = ((d.p.x - p.p.x) * dx + (d.p.z - p.p.z) * dz) / l2;
      if (t < 0.08 || t > 1) continue;
      const off = Math.hypot(p.p.x + dx * t - d.p.x, p.p.z + dz * t - d.p.z);
      open = Math.min(open, clamp((off - 0.35) / 1.1, 0, 1));
    }
    return open;
  }

  steal(d) {
    if (d.act || d.stun > 0) return "busy";
    const h = this.holder;
    if (!h || h.team === d.team || this.phase !== "live") return "no-target";
    if (!this.canReachBall(d)) return "steal-far";
    d.act = { type: "reach", t: 0, long: 0.42 };
    d.face = facing(d.p, h.p);
    const skill = (d.data.steal - h.data.handle) * 0.0022, exposed = h.act?.type === "cross" ? 0.05 : h.dribble ? 0.02 : -0.02;
    const timed = this.isHuman(d) && this.stealWindow();
    const hit = this.rand(), win = clamp(0.022 + skill + exposed + (timed ? 0.11 : 0), 0.008, timed ? 0.25 : 0.16);
    if (hit < win) {
      d.stats.stl++; h.stats.to++;
      this.loosen(h, d); this.emit("steal", { player: d, from: h });
    } else if (hit > 0.92) this.foul(d, h, false);
    else { d.stun = 0.3; return "steal-missed"; }
  }

  loosen(h, d) {
    const b = this.ball, a = facing(h.p, d.p);
    b.holder = null; b.state = "loose"; b.last = d; b.shot = null; b.touched = false;
    b.p = { x: lerp(h.p.x, d.p.x, 0.5), y: 0.8, z: lerp(h.p.z, d.p.z, 0.5) }; b.v = { x: Math.sin(a) * 2.6, y: 1, z: Math.cos(a) * 2.6 };
    b.favour = d;
    h.act = null; h.dribble = false; h.stun = 0.45;
  }

  jump(p) {
    if (p.act || p.stun > 0 || this.holder === p) return false;
    const rise = this.leap(p), up = Math.sqrt((2 * rise) / GRAVITY);
    p.act = { type: "jump", t: 0, crouch: 0.10, up, rise, long: 0.10 + up * 2 + 0.16 };
    return true;
  }

  cross(p) {
    if (this.holder !== p || p.act || p.stun > 0) return;
    p.act = { type: "cross", t: 0, long: 0.38 }; p.hand = -p.hand; p.dribble = true;
    // A sharp change of hands can leave the defender flat-footed.
    for (const d of this.team(1 - p.team)) if (dist(d.p, p.p) < 1.8 && !d.stun && this.chance(clamp(0.17 + (p.data.handle - d.data.defence) * 0.008, 0.03, 0.45))) { d.stun = 0.45; if (this.chance(0.25)) { d.stun = 0.95; this.emit("ankles", { player: p, on: d }); } }
  }

  fake(p) {
    p.act = { type: "fake", t: 0, long: 0.45 };
    for (const d of this.team(1 - p.team)) if (dist(d.p, p.p) < 2.2 && !this.isHuman(d) && !d.act && this.chance(0.34 - (d.data.defence - 70) * 0.006)) this.jump(d);
    this.emit("fake", { player: p });
  }

  take(p, how) {
    const b = this.ball, old = b.last;
    b.holder = p; b.state = "held"; b.target = null; b.favour = null; b.shot = null; b.touched = false;
    p.held = 0; p.dribble = false; p.phase = 0;
    p.gotAt = this.time; p.gotFrom = how === "pass" ? b.from : null;
    if (p.act && p.act.type !== "jump") p.act = null;
    if (how === "rebound") { p.stats.reb++; const off = p.team === this.possession; if (off) { p.stats.oreb++; this.shotClock = Math.max(this.shotClock, 14); } this.emit("rebound", { player: p, offence: off }); }
    if (how === "intercept") { p.stats.stl++; if (old) old.stats.to++; this.emit("steal", { player: p, from: old }); }
    if (how === "pass") this.emit("catch", { player: p });
    if (p.team !== this.possession) { this.possession = p.team; this.shotClock = 24; this.crossed = false; this.backcourt = 0; this.emit("turnover", { team: p.team }); }
    b.last = p;
    if (this.humans.includes(p.team)) this.control[p.team] = p.id;
  }

  // ---- Whistles ------------------------------------------------------------------------------------

  foul(d, on, shooting, points = 2, made = false) {
    d.stats.pf++; d.member.fouled = d.stats.pf; this.fouls[d.team]++;
    this.emit("foul", { player: d, on, shooting, made });
    if (d.stats.pf >= 6) this.emit("fouledOut", { player: d });
    const shots = shooting ? (made ? 1 : points) : this.fouls[d.team] > 4 && on.team === this.possession ? 2 : 0;
    if (shots) this.next = { type: "free", shooter: on, shots };
    else { this.next = { type: "inbound", team: on.team, at: this.sideSpot(on.p) }; this.shotClock = Math.max(this.shotClock, 14); }
    this.whistle(1.5);
  }

  whistle(wait) { this.ball.state = "dead"; this.ball.holder = null; this.ball.shot = null; this.setPhase("dead", wait); }

  violation(kind, team, at) {
    const h = this.holder ?? (this.ball.last?.team === team ? this.ball.last : null);
    if (h) h.stats.to++;
    this.emit("violation", { kind, team });
    this.next = { type: "inbound", team: 1 - team, at };
    this.whistle(1.3);
  }

  sideSpot(p) {
    if (Math.abs(p.x) > COURT.halfLength - 0.6) return { x: Math.sign(p.x) * (COURT.halfLength + 0.4), z: clamp(p.z, -6.5, 6.5) * (Math.abs(p.z) < 2 ? 0 : 1) + (Math.abs(p.z) < 2 ? 3 : 0) };
    return { x: clamp(p.x, -12.5, 12.5), z: Math.sign(p.z || 1) * (COURT.halfWidth + 0.4) };
  }

  substitutions() {
    for (const t of [0, 1]) for (const p of this.team(t)) {
      const m = p.member, out = m.stats.pf >= 6;
      if (!out && (m.energy > 0.55 || (this.period >= this.quarters && this.clock < this.minutes * 24))) continue;
      const bench = this.squads[t].filter((b) => b.stats.pf < 6 && !this.players.some((q) => q.member === b) && b.energy > 0.85);
      const like = (b) => Math.abs(b.data.height - p.data.height) * 40 - b.data.overall;
      const b = bench.sort((x, y) => like(x) - like(y))[0];
      if (!b) continue;
      const fresh = this.enter(b, t, p.slot, p.p); fresh.face = p.face;
      this.players[p.id] = fresh;
      if (this.next?.shooter === p) this.next.shooter = fresh;
      this.emit("sub", { on: fresh, off: m });
    }
    // Starters come back once they're rested.
    for (const t of [0, 1]) for (const p of this.team(t)) {
      const s = this.squads[t][p.slot];
      if (p.member !== s && s.energy > 0.92 && s.stats.pf < 6 && !this.players.some((q) => q.member === s) && this.next?.shooter !== p) { const back = this.enter(s, t, p.slot, p.p); back.face = p.face; this.players[p.id] = back; this.emit("sub", { on: back, off: p.member }); }
    }
    this.assign(0); this.assign(1);
  }

  startInbound({ team, at }) {
    const b = this.ball, job = Math.abs(at.x) > COURT.halfLength ? 3 : 2, thrower = this.team(team).find((p) => p.role === job);
    for (const p of this.players) { p.act = null; p.stun = 0; p.dribble = false; p.mind = {}; }
    if (dist(thrower.p, at) > 6) thrower.p = { x: lerp(at.x, thrower.p.x, 0.15), z: lerp(at.z, thrower.p.z, 0.15) };
    if (team !== this.possession) { this.shotClock = 24; }
    this.possession = team; this.crossed = false; this.backcourt = 0;
    b.state = "held"; b.holder = thrower; b.last = thrower; b.shot = null; b.touched = false;
    this.inbound = { thrower, at };
    if (this.humans.includes(team)) this.control[team] = thrower.id;
    this.setPhase("inbound", 0);
    this.emit("inbound", { team });
  }

  startFree({ shooter, shots }) {
    this.free = { shooter, shots, taken: 0 };
    this.possession = shooter.team;
    const s = this.side(shooter.team), line = s * COURT.freeThrowX;
    const mine = this.team(shooter.team).filter((p) => p !== shooter), theirs = this.team(1 - shooter.team);
    const put = (p, x, z) => { p.p = { x, z }; p.v = { x: 0, z: 0 }; p.act = null; p.stun = 0; p.dribble = false; p.face = facing(p.p, rimAt(s)); p.want = { x, z }; };
    put(shooter, line - s * 0.12, 0);
    const byHeight = (l) => [...l].sort((a, b) => b.data.height - a.data.height), [a, b, ...rest] = byHeight(mine), [c, d, e, ...back] = byHeight(theirs);
    put(c, s * 11.9, 2.85); put(d, s * 11.9, -2.85); put(a, s * 10.9, 2.85); put(b, s * 10.9, -2.85); put(e, s * 9.9, 2.85);
    rest.forEach((p, i) => put(p, s * 4.5, i ? 3 : -3)); back.forEach((p, i) => put(p, s * 5.4, i ? 2 : -2));
    this.giveFree();
  }

  giveFree() {
    const { shooter } = this.free, b = this.ball;
    b.state = "held"; b.holder = shooter; b.last = shooter; b.shot = null; b.touched = false; shooter.act = null; shooter.held = 0;
    if (this.humans.includes(shooter.team)) this.control[shooter.team] = shooter.id;
    this.setPhase("free", 0);
    this.emit("freeThrow", { player: shooter, n: this.free.taken + 1, of: this.free.shots });
  }

  placeTip() {
    for (const t of [0, 1]) {
      const s = this.side(t), five = this.team(t), jumper = five.reduce((a, b) => (b.data.height > a.data.height ? b : a));
      let n = 0;
      for (const p of five) {
        const a = p === jumper ? null : [0.9, 2.3, -0.9, -2.3][n++];
        p.p = a === null ? { x: -s * 0.55, z: 0 } : { x: -s * Math.cos(a * 0.7) * 3.2, z: Math.sin(a) * 3.4 };
        p.face = facing(p.p, { x: 0, z: 0 }); p.want = { ...p.p }; if (a === null) this.tipper = Object.assign(this.tipper ?? {}, { [t]: p });
      }
    }
    this.ball.p = { x: 0, y: 1.3, z: 0.25 }; this.ball.state = "dead";
  }

  /** Shooting on your own: everyone else watches from the side, and the ball always comes back. */
  startPractice() {
    const me = this.players[this.control[0]];
    this.players.forEach((p, i) => { if (p !== me) { p.p = { x: -3 + i * 1.1, z: -COURT.halfWidth - 0.7 }; p.want = { ...p.p }; p.face = 0; } });
    me.p = { x: this.side(0) * 6, z: 0 }; me.face = facing(me.p, this.rim(0)); this.crossed = true; this.possession = 0; this.setPhase("live"); this.handBack(me);
  }

  handBack(me) { const b = this.ball; b.holder = me; b.state = "held"; b.last = me; b.shot = null; b.touched = false; b.hitRim = false; b.offRim = false; me.held = 0; this.wayward = 0; }

  practise(inputs) {
    const me = this.players[this.control[0]], b = this.ball;
    this.shotClock = 24; me.member.energy = 1;
    for (const p of this.players) p.want = { ...p.p };
    this.person(0, inputs[0] ?? {}); this.move(me); this.action(me, inputs[0] ?? {}); this.moveBall();
    me.p.x = clamp(me.p.x, -COURT.halfLength + 0.3, COURT.halfLength - 0.3); me.p.z = clamp(me.p.z, -COURT.halfWidth + 0.3, COURT.halfWidth - 0.3);
    if (this.phase === "dead") this.phase = "live";
    if (b.state === "dead") b.state = "loose";
    if (b.holder) return;
    this.wayward = (this.wayward ?? 0) + STEP;
    if (b.state === "loose" && (this.wayward > 2.1 || Math.hypot(b.p.x - me.p.x, b.p.z - me.p.z) < 1) && !me.act) this.handBack(me);
  }

  endPeriod() {
    const last = this.period >= this.quarters && this.score[0] !== this.score[1];
    this.emit("horn", { period: this.period, final: last });
    if (last) { this.setPhase("final"); this.ball.state = "dead"; this.ball.holder = null; return; }
    this.setPhase("break", 3.5); this.ball.state = "dead"; this.ball.holder = null; this.next = null;
  }

  nextPeriod() {
    this.period++; this.clock = (this.period > this.quarters ? Math.max(1, this.minutes * 0.42) : this.minutes) * 60;
    this.fouls = [0, 0]; this.line.forEach((l) => l.push(0)); this.shotClock = 24;
    for (const s of this.squads) for (const m of s) m.energy = Math.min(1, m.energy + 0.3);
    this.emit("period", { period: this.period });
    const team = this.period > this.quarters ? +this.chance(0.5) : [1, 1, 0][(this.period - 2) % 3];
    this.substitutions();
    this.players.forEach((p) => { const s = this.side(p.team); p.p = { x: s * (-2 + p.slot * 1.2) + (p.team === team ? 0 : s * -5), z: [0, 4, -4, 5.5, -1.5][p.slot] }; p.v = { x: 0, z: 0 }; });
    this.startInbound({ team, at: { x: 0, z: COURT.halfWidth + 0.4 } });
  }

  // ---- The step ------------------------------------------------------------------------------------

  /** Moves the game on by one STEP. inputs[team] is { x, z, sprint, shoot, pass, steal, jump, cross, change }. */
  step(inputs = this.inputs) {
    this.time += STEP;
    if (this.practice) { this.practise(inputs); this.last = inputs.map((i) => ({ ...i })); return; }
    const running = this.phase === "live" && this.clock > 0;
    if (running) {
      this.clock = Math.max(0, this.clock - STEP);
      for (const p of this.players) p.stats.sec += STEP;
      if (this.ball.state !== "shot" && !(this.ball.state === "loose" && this.ball.offRim)) this.shotClock = Math.max(0, this.shotClock - STEP);
    }
    for (const s of this.squads) for (const m of s) if (!this.players.some((p) => p.member === m)) m.energy = Math.min(1, m.energy + STEP * 0.022 / this.minutes);

    if (["dead", "break", "tip"].includes(this.phase)) this.wait();
    think(this, STEP);
    for (const t of this.humans) this.person(t, inputs[t] ?? {});
    for (const p of this.players) this.move(p);
    this.separate();
    for (const p of this.players) this.action(p, inputs[p.team] ?? {});
    this.moveBall();
    if (this.phase === "live") this.rules();
    this.last = inputs.map((i) => ({ ...i }));
  }

  wait() {
    this.timer -= STEP;
    if (this.phase === "tip" && this.timer < 0.75 && !this.tossed) { this.tossed = true; this.ball.state = "toss"; this.ball.v = { x: 0, y: 6.4, z: -0.3 }; this.emit("tip"); }
    if (this.timer > 0) return;
    if (this.phase === "tip") {
      const lift = (t) => this.tipper[t].data.height * 8 + this.tipper[t].data.jump * 0.05 + this.rand() * 4, won = lift(0) > lift(1) ? 0 : 1;
      this.jump(this.tipper[0]); this.jump(this.tipper[1]);
      const to = this.team(won).find((p) => p.role === 0), b = this.ball;
      this.possession = won; this.shotClock = 24; this.setPhase("live");
      b.state = "pass"; b.target = to; b.from = this.tipper[won]; b.last = b.from; b.flight = 0; b.due = 0.7; b.seen = new Set(this.players); b.p = { x: 0, y: 3, z: 0 };
      b.v = { x: to.p.x / 0.7, y: (1.3 - 3) / 0.7 + 0.5 * GRAVITY * 0.7, z: to.p.z / 0.7 };
      return;
    }
    if (this.phase === "break") return this.nextPeriod();
    const n = this.next; this.next = null; this.nextIs = n;
    if (this.clock <= 0 && n?.type !== "free") return this.endPeriod();
    this.next = n; this.substitutions(); const go = this.next; this.next = null;
    if (go?.type === "free") this.startFree(go); else if (go) this.startInbound(go);
  }

  /** Turns a person's buttons into what their player wants. */
  person(t, i) {
    const p = this.players[this.control[t]], was = this.last?.[t] ?? {}, hit = (k) => i[k] && !was[k];
    if (this.phase === "final" || this.phase === "break") return;
    const size = Math.min(1, Math.hypot(i.x ?? 0, i.z ?? 0)), mine = this.holder === p;
    if (this.phase === "live" || (this.phase === "inbound" && this.inbound.thrower !== p)) {
      p.want = { x: p.p.x + (i.x ?? 0) * 3, z: p.p.z + (i.z ?? 0) * 3, sprint: !!i.sprint, pace: size, direct: true };
      if (!mine && this.possession !== p.team && this.holder && dist(p.p, this.holder.p) < 4) p.want.face = facing(p.p, this.holder.p);
    }
    if (mine) {
      if (hit("shoot") && this.phase !== "inbound") this.startShot(p);
      if (hit("pass") || hit("okTap") || i.passTo != null) this.pass(p, i.passTo != null ? this.players[i.passTo] : this.passTarget(p, i.x, i.z));
      if (hit("cross") && this.phase === "live") this.cross(p);
    } else if (this.phase === "live") {
      const defending = this.possession !== t;
      const ok = defending && hit("okTap"), okSteal = ok && this.canReachBall(p);
      if (hit("shoot")) {
        const jumped = this.jump(p);
        if (defending) this.coachJump(p, jumped);
      }
      if (defending && (hit("pass") || hit("steal") || okSteal)) {
        const reason = this.steal(p);
        if (reason) this.emit("defenseHint", { player: p, reason });
      }
      if (hit("cross") || hit("change") || (ok && !okSteal)) this.change(t);
    }
  }

  coachJump(p, jumped) {
    const h = this.holder;
    let reason;
    if (!jumped) reason = "busy";
    else if (this.ball.state === "shot") reason = "block-late";
    else if (h && !this.nearShooter(p)) reason = "block-far";
    else if (h) reason = h.act?.type === "shot" ? "contesting" : "block-early";
    if (reason) this.emit("defenseHint", { player: p, reason });
  }

  change(t) {
    const b = this.holder?.p ?? this.ball.p, now = this.control[t];
    const best = this.team(t).filter((p) => p.id !== now).sort((x, y) => dist(x.p, b) - dist(y.p, b))[0];
    this.control[t] = best.id;
  }

  topSpeed(p) {
    const holder = this.holder === p, r = p.data.speed;
    let v = 5.15 + (r - 50) * 0.036;
    if (p.want.sprint) v *= 1.14; else v *= 0.86;
    if (holder) v *= 0.89 + (p.data.handle - 60) * 0.0012;
    return v * (0.86 + 0.14 * p.member.energy);
  }

  move(p) {
    p.stun = Math.max(0, p.stun - STEP);
    const a = p.act, w = p.want;
    if (a?.type === "shot" && a.to && !a.released) {     // gliding to the rim
      const t = clamp(a.t / a.ideal, 0, 1), k = t * t * (3 - 2 * t) * 0.35 + t * 0.65, x = lerp(a.from.x, a.to.x, k), z = lerp(a.from.z, a.to.z, k);
      p.v = { x: (x - p.p.x) / STEP, z: (z - p.p.z) / STEP }; p.p = { x, z };
      p.face = turnTo(p.face, facing(p.p, this.rim(p.team)), 9 * STEP);
      return;
    }
    let vx = 0, vz = 0;
    const planted = p.stun > 0.2 || (a && ["shot", "pass", "fake"].includes(a.type)), air = p.h > 0.02;
    if (!planted) {
      const dx = w.x - p.p.x, dz = w.z - p.p.z, d = Math.hypot(dx, dz);
      if (d > 0.06) { const top = this.topSpeed(p) * (w.direct ? (w.pace ?? 1) : clamp(d / 0.9, 0.12, 1) * (w.pace ?? 1)); vx = (dx / d) * top; vz = (dz / d) * top; if (w.direct && !w.pace) vx = vz = 0; }
    }
    const grip = air ? 1.2 : planted ? 11 : 15 + (p.data.speed - 60) * 0.08, ex = vx - p.v.x, ez = vz - p.v.z, e = Math.hypot(ex, ez), most = grip * STEP;
    if (e > most) { p.v.x += (ex / e) * most; p.v.z += (ez / e) * most; } else { p.v.x = vx; p.v.z = vz; }
    p.p.x += p.v.x * STEP; p.p.z += p.v.z * STEP;
    const pace = Math.hypot(p.v.x, p.v.z);
    const aim = a?.type === "shot" ? facing(p.p, this.rim(p.team)) : w.face ?? (pace > 0.6 ? Math.atan2(p.v.x, p.v.z) : null);
    if (aim !== null && !(a?.type === "pass")) p.face = turnTo(p.face, aim, (air ? 3 : 10) * STEP);
    const work = pace > 5.6 ? 0.0095 : pace > 3 ? 0.0042 : 0;
    p.member.energy = clamp(p.member.energy - (work * STEP * 3 * (1.35 - p.data.stamina * 0.005)) / this.minutes * 1.6, 0, 1);
    if (this.phase === "live" || this.phase === "dead") { const inside = this.holder === p ? 0 : -0.9; if (this.holder !== p) { p.p.x = clamp(p.p.x, -COURT.halfLength + inside, COURT.halfLength - inside); p.p.z = clamp(p.p.z, -COURT.halfWidth + inside, COURT.halfWidth - inside); } }
  }

  separate() {
    if (this.phase === "free") return;
    const all = this.players;
    for (let i = 0; i < 10; i++) for (let j = i + 1; j < 10; j++) {
      const a = all[i], b = all[j], dx = b.p.x - a.p.x, dz = b.p.z - a.p.z, d = Math.hypot(dx, dz), need = a.radius + b.radius + (a.mind.screen || b.mind.screen ? 0.1 : 0);
      if (d >= need || d < 1e-5) continue;
      const push = need - d, fixed = (p) => p.act?.type === "shot" && (p.act.kind === "dunk" || p.act.kind === "layup"), wa = fixed(a) || a.mind.screen ? 0.08 : 1 / (a.data.weight + a.data.strength), wb = fixed(b) || b.mind.screen ? 0.08 / 10 : 1 / (b.data.weight + b.data.strength);
      const ka = fixed(a) || a.mind.screen ? 0.12 : fixed(b) || b.mind.screen ? 0.88 : wa / (wa + wb), nx = dx / d, nz = dz / d;
      a.p.x -= nx * push * ka; a.p.z -= nz * push * ka; b.p.x += nx * push * (1 - ka); b.p.z += nz * push * (1 - ka);
      const closing = (b.v.x - a.v.x) * nx + (b.v.z - a.v.z) * nz;
      if (closing < 0) { a.v.x += closing * nx * ka * 0.8; a.v.z += closing * nz * ka * 0.8; b.v.x -= closing * nx * (1 - ka) * 0.8; b.v.z -= closing * nz * (1 - ka) * 0.8; if (closing < -3.4) this.emit("bump", { a, b, speed: -closing }); }
    }
  }

  action(p, input) {
    const a = p.act;
    if (this.holder === p) { p.held += STEP; if (!a && Math.hypot(p.v.x, p.v.z) > 0.7 && this.phase === "live") p.dribble = true; }
    if (!a) { p.h = Math.max(0, p.h - STEP * 4); return; }
    a.t += STEP;
    if (a.type === "shot") {
      const jump = a.kind === "free" ? 0.05 : a.kind === "dunk" ? Math.max(0.35, COURT.rimHeight + 0.22 - p.data.height * 1.31) : a.kind === "layup" ? this.leap(p) * 0.95 : this.leap(p) * 0.62;
      const from = a.ideal * (a.kind === "jumper" ? 0.62 : 0.34), top = a.ideal + (a.kind === "jumper" ? 0.03 : 0.06), hang = a.kind === "dunk" && a.released ? 0.28 : 0;
      const fall = top + hang + Math.sqrt((2 * jump) / GRAVITY);
      p.h = a.t < from ? 0 : a.t < top ? jump * Math.sin(((a.t - from) / (top - from)) * Math.PI / 2) : a.t < top + hang ? jump : Math.max(0, jump * (1 - ((a.t - top - hang) / (fall - top - hang)) ** 2));
      if (!a.released) {
        const metered = this.isHuman(p) && (a.kind === "jumper" || a.kind === "free");
        if (metered) {
          if (!input.shoot && a.let === null) a.let = a.t;
          if (a.let !== null && a.let < 0.13 && a.kind === "jumper") { p.act = null; p.h = 0; return this.fake(p); }
          if (a.let !== null && a.t >= a.ideal * 0.72) this.release(p, this.timing(p, Math.max(a.let, a.ideal * 0.72) - a.ideal));
          else if (a.t > a.ideal + 0.24) this.release(p, 0.1);
        } else if (a.t >= a.ideal) this.release(p, this.isHuman(p) || a.kind === "free" ? 1 : clamp(1 - Math.abs(this.rand() + this.rand() - 1) * 0.22, 0, 1));
      } else if (a.t > a.releasedAt + LAND[a.kind]) { p.act = null; p.h = 0; }
    } else if (a.type === "jump") {
      const t = a.t - a.crouch;
      p.h = t < 0 ? 0 : Math.max(0, a.rise - 0.5 * GRAVITY * (t - a.up) ** 2);
      if (a.t > a.long) { p.act = null; p.h = 0; }
    } else if (a.t > a.long) p.act = null;
  }

  /** How good a release is, from how early (-) or late (+) it was. Better shooters get more room. */
  timing(p, off) {
    const skill = (Math.max(p.data.three, p.data.mid) - 60) * 0.0006, green = 0.028 + skill + (1 - this.level) * 0.022;
    const e = Math.abs(off);
    return e <= green ? 1 : clamp(0.95 - (e - green) * 5.2, 0, 0.95);
  }

  // ---- The ball ------------------------------------------------------------------------------------

  moveBall() {
    const b = this.ball, h = b.holder;
    if (h) {
      const c = Math.cos(h.face), s = Math.sin(h.face), at = (right, fwd, y) => ({ x: h.p.x + s * fwd - c * right, y, z: h.p.z + c * fwd + s * right });
      if (h.act?.type === "shot") b.p = h.act.kind === "dunk" ? at(0.1, 0.35, h.data.height * lerp(0.7, 1.35, clamp(h.act.t / h.act.ideal, 0, 1)) + h.h) : at(0.08, 0.28, lerp(1.1, h.data.height * 1.15, clamp(h.act.t / h.act.ideal, 0, 1)) + h.h);
      else if (h.dribble) {
        const rate = 1.75 + Math.hypot(h.v.x, h.v.z) * 0.09; h.phase = ((h.phase ?? 0) + STEP * rate) % 1;
        const top = h.data.height * 0.47, u = Math.abs(h.phase * 2 - 1); // 1 in the hand, 0 on the floor
        b.p = at(0.36 * h.hand, 0.34, COURT.ballRadius + (top - COURT.ballRadius) * (1 - (1 - u) ** 1.7));
        if (h.phase >= 0.5 && h.phase - STEP * rate < 0.5) this.emit("dribble", { player: h });
      } else b.p = at(0.12, 0.34, h.data.height * 0.56);
      return;
    }
    if (b.state === "dead" && this.phase !== "dead" && this.phase !== "break" && this.phase !== "final") return;
    const events = [];
    stepBall(b, STEP, (e) => events.push(e));
    for (const e of events) {
      if (e.type === "score") this.scored(e); else this.emit(e.type, { speed: e.speed, side: e.side, at: { ...b.p } });
      if ((e.type === "rim" || e.type === "board") && b.state === "shot") b.hitRim = true;
      if (e.type === "floor" && b.state === "pass") { b.state = "loose"; b.offRim = false; this.finishInbound(); }
      if (e.type === "floor" && b.state === "shot") this.missed();
    }
    if (this.phase !== "live" && this.phase !== "free" && this.phase !== "inbound") return;
    if (b.state === "shot" && b.hitRim && b.v.y < 0 && b.p.y < COURT.rimHeight - 0.05) this.missed();
    if (b.state === "shot" && !b.hitRim && b.p.y < 2.3 && b.v.y < 0) this.missed();
    if (b.state === "pass") { b.flight += STEP; this.catchPass(); } else if (b.state === "loose") this.scramble();
  }

  scored({ side, clean }) {
    const b = this.ball;
    if (!["shot", "loose"].includes(b.state) || (this.phase !== "live" && this.phase !== "free")) return;
    const team = this.side(0) === side ? 0 : 1;
    const shot = b.shot?.by.team === team ? b.shot : null;
    // A deflected attempt can still fall in. It already counted as an attempt in block().
    const deflected = shot?.blockedBy;
    const rim = rimAt(side);
    const by = shot?.by ?? this.team(team).reduce((a, p) => dist(a.p, rim) <= dist(p.p, rim) ? a : p);
    const points = shot?.points ?? 2;
    const assist = deflected ? null : shot?.assist;
    this.score[team] += points; this.line[team][this.period - 1] += points;
    by.stats.pts += points;
    if (shot?.kind === "free") { by.stats.ftm++; by.stats.fta++; }
    else {
      by.stats.fgm++;
      if (!deflected) by.stats.fga++;
      if (points === 3) {
        by.stats.tpm++;
        if (!deflected) by.stats.tpa++;
      }
      if (deflected) deflected.stats.blk--;
      if (assist) assist.stats.ast++;
    }
    this.emit("score", { player: by, team, points, clean, kind: deflected ? "tip" : shot?.kind ?? "tip", distance: shot?.distance ?? 0, assist: assist ?? null, foul: !!shot?.foul, contest: shot?.contest ?? 0, late: this.clock <= 0 });
    if (shot?.kind === "free") return this.afterFree(true);
    if (shot?.foul) return this.foul(shot.foul, by, true, points, true);
    this.next = { type: "inbound", team: 1 - team, at: { x: side * (COURT.halfLength + 0.4), z: 1.7 } };
    b.shot = null; this.setPhase("dead", 1.25);
    b.state = "dead";
  }

  missed() {
    const b = this.ball, shot = b.shot;
    b.state = "loose"; b.shot = null; b.offRim = b.hitRim; b.hitRim = false; b.favour = null; b.landing = null;
    if (!shot) return;
    if (shot.kind === "free") { shot.by.stats.fta++; this.emit("miss", { player: shot.by, shot }); return this.afterFree(false); }
    if (shot.foul) { this.emit("miss", { player: shot.by, shot }); return this.foul(shot.foul, shot.by, true, shot.points, false); }
    shot.by.stats.fga++; if (shot.points === 3) shot.by.stats.tpa++;
    this.emit("miss", { player: shot.by, shot });
    if (this.clock <= 0) return;
    if (b.offRim) this.shotClock = Math.max(this.shotClock, 14);
  }

  afterFree(made) {
    const f = this.free;
    f.taken++;
    if (f.taken < f.shots) { this.ball.state = "dead"; this.ball.shot = null; this.next = null; this.setPhase("between", 1.1); return; }
    if (made) { const s = this.side(f.shooter.team); this.next = { type: "inbound", team: 1 - f.shooter.team, at: { x: s * (COURT.halfLength + 0.4), z: 1.7 } }; this.whistle(1.2); }
    else { this.setPhase("live"); this.ball.state = "loose"; this.ball.offRim = true; if (this.clock <= 0) this.endPeriod(); }
  }

  catchPass() {
    const b = this.ball, to = b.target;
    if (b.flight > 0.08) for (const p of this.players) {
      const gap = Math.hypot(p.p.x - b.p.x, p.p.z - b.p.z);
      if (p === to) { if (gap < 0.85 && b.p.y < this.reach(p)) { this.finishInbound(); return this.take(p, "pass"); } continue; }
      if (p.team === to.team || b.seen.has(p) || this.phase === "inbound" || gap > 0.62 || b.p.y > this.reach(p) * 0.95 || p.stun > 0.2) continue;
      b.seen.add(p);
      if (this.chance(clamp(0.10 + (p.data.steal - 70) * 0.004, 0.03, 0.3))) return this.take(p, "intercept");
      if (this.chance(0.05)) { b.v.x = b.v.x * -0.2 + (this.rand() - 0.5) * 3; b.v.z = b.v.z * -0.2 + (this.rand() - 0.5) * 3; b.v.y = 1.5; b.state = "loose"; b.last = p; b.offRim = false; this.emit("tipped", { player: p }); return; }
    }
    if (b.flight > b.due + 0.5) { b.state = "loose"; b.offRim = false; this.finishInbound(); }
  }

  finishInbound() { if (this.phase === "inbound") { this.setPhase("live"); this.inbound = null; } }

  scramble() {
    const b = this.ball, near = [];
    for (const p of this.players) {
      const gap = Math.hypot(p.p.x - b.p.x, p.p.z - b.p.z), high = b.p.y > 1.2;
      if (p.stun > 0.15 || (p.act?.type === "shot" && !p.act.released) || gap > (high ? 0.78 : 0.66) || b.p.y > 2.5 + (this.reach(p) - 2.5) * 0.5) continue;
      if (b.offRim && b.v.y > 0.5 && b.p.y > 2.4) continue;
      near.push({ p, s: (1 - gap) * 1.6 + (p.data.rebound - 60) * 0.022 + this.reach(p) * 0.2 + this.rand() * 1.2 + (b.favour === p ? 2 : 0) });
    }
    if (!near.length) return;
    // Several hands on it can knock it loose again.
    if (near.length > 1 && b.p.y > 1.6 && this.chance(0.10)) { b.v.x += (this.rand() - 0.5) * 3; b.v.z += (this.rand() - 0.5) * 3; b.v.y = 2.4; return; }
    near.sort((x, y) => y.s - x.s);
    this.take(near[0].p, b.offRim ? "rebound" : "loose");
    b.offRim = false;
  }

  // ---- Rules in live play --------------------------------------------------------------------------

  rules() {
    const b = this.ball, h = b.holder, s = this.side(this.possession);
    if (this.clock <= 0 && b.state !== "shot" && !(h?.act?.type === "shot" && h.act.released)) return this.endPeriod();
    if (h) {
      if (!this.crossed) {
        if (!inBackcourt(h.p, s)) this.crossed = true;
        else if ((this.backcourt += STEP) > 8) return this.violation("eight seconds", h.team, this.sideSpot(h.p));
      } else if (s * h.p.x < -0.25) return this.violation("backcourt", h.team, this.sideSpot(h.p));
      if (!(h.act?.type === "shot") && (Math.abs(h.p.x) > COURT.halfLength || Math.abs(h.p.z) > COURT.halfWidth)) return this.violation("out of bounds", h.team, this.sideSpot(h.p));
      if (this.shotClock <= 0 && !(h.act?.type === "shot" && h.act.released)) return this.violation("shot clock", h.team, this.sideSpot(h.p));
      return;
    }
    if (b.state === "shot") return;
    if (Math.abs(b.p.x) > COURT.halfLength + 0.12 || Math.abs(b.p.z) > COURT.halfWidth + 0.12) {
      if (b.p.y > 0.6 && b.state === "loose" && b.offRim) return;     // still saveable
      const team = b.last?.team ?? this.possession;
      if (b.state === "pass" || team === this.possession) this.violation("out of bounds", team, this.sideSpot(b.p));
      else { this.emit("violation", { kind: "out of bounds", team }); this.next = { type: "inbound", team: 1 - team, at: this.sideSpot(b.p) }; this.whistle(1.2); }
    } else if (this.shotClock <= 0 && b.state === "loose" && !b.offRim) this.violation("shot clock", this.possession, this.sideSpot(b.p));
  }
}
