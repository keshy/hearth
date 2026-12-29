// What computer players want: spacing, drives, passes, screens and shot choice with the ball;
// staying in front, helping, contesting and boxing out without it.

import { COURT, rimDistance, isThree } from "./court.js";
import { predict } from "./ball.js";
import { dist, facing, lerp } from "./game.js";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
// Where each role spaces the floor: metres out from the rim, and across.
const SPOTS = [[8.3, 0.4], [5.6, 6.0], [5.6, -6.0], [0.5, 7.0], [2.2, -2.9]];
const go = (p, x, z, o = {}) => { p.want = { x, z, sprint: false, pace: 1, ...o }; };

export function think(g, dt) {
  if (g.phase === "final" || g.phase === "break") { for (const p of g.players) go(p, p.p.x, p.p.z); return; }
  if (g.phase === "tip") return;
  if (g.phase === "between") { g.timer -= dt; if (g.timer <= 0) g.giveFree(); return; }
  if (g.phase === "free") return freeThrow(g);
  const b = g.ball, off = g.phase === "dead" && g.next?.type === "inbound" ? g.next.team : g.possession;
  if (g.phase === "inbound") inbound(g);
  const landing = b.state === "loose" || b.state === "shot" ? land(g) : null;
  for (const p of g.players) {
    if (g.phase === "inbound" && p === g.inbound?.thrower) continue;
    p.mind.clock = (p.mind.clock ?? g.rand() * 0.3) - dt;
    if (g.isHuman(p) && g.phase === "live") continue;
    if (landing && g.phase === "live" && chase(g, p, landing)) continue;
    if (p.team === off) (g.holder === p && g.phase === "live" ? handle : space)(g, p, dt);
    else defend(g, p, dt);
  }
}

// ---- Loose balls and rebounds -----------------------------------------------------------------------

function land(g) {
  const b = g.ball;
  if (!b.landing || g.time - b.landingAt > 0.12) { const f = predict(b, 2.5, 2.5); b.landing = { x: f.at.x, z: f.at.z, time: f.time, scored: f.scored }; b.landingAt = g.time; }
  return { ...b.landing, time: b.landing.time - (g.time - b.landingAt) };
}

function chase(g, p, at) {
  const b = g.ball, shot = b.state === "shot", mates = g.team(p.team);
  if (shot && p.act) return false;
  const rank = mates.filter((m) => dist(m.p, at) < dist(p.p, at)).length;
  const crash = shot || b.offRim ? (p.team === g.possession ? rank < 2 && p.data.rebound > 62 : rank < 3) : rank < 2;
  if (!crash) return false;
  if (shot && rimDistance(p.p, b.shot?.side ?? 1) > 6.5) return false;
  let { x, z } = at;
  const foe = g.team(1 - p.team).filter((m) => dist(m.p, at) < 3).sort((m, n) => dist(m.p, p.p) - dist(n.p, p.p))[0];
  // Get a body between your man and where it's coming down.
  if (foe && (shot || at.time > 0.5) && p.team !== g.possession) { x = lerp(at.x, foe.p.x, 0.32); z = lerp(at.z, foe.p.z, 0.32); }
  go(p, x, z, { sprint: true, face: facing(p.p, b.p) });
  const reach = g.reach(p) - p.h, up = 0.12 + Math.sqrt((2 * g.leap(p)) / 9.81);
  if (!p.act && !g.isHuman(p) && b.v.y < 1 && b.p.y > reach + 0.1 && Math.hypot(b.p.x + b.v.x * up - p.p.x, b.p.z + b.v.z * up - p.p.z) < 0.85 && b.p.y + b.v.y * up - 4.9 * up * up < reach + g.leap(p) + 0.1 && (b.offRim || !shot)) g.jump(p);
  return true;
}

// ---- With the ball ------------------------------------------------------------------------------------

/** What a shot by p from where he stands is worth, in points. */
export function worth(g, p) {
  const kind = g.shotKind(p), c = g.makeChance(p, kind, g.contest(p), 0.9);
  // Threes are marked down a little, or nobody would ever go inside.
  return c * (kind === "jumper" && isThree(p.p, g.side(p.team)) ? 2.6 : kind === "jumper" ? 1.85 : 2) + (kind === "jumper" ? 0 : 0.1);
}

/** How far above (or below) his team-mates a player is: the better ones take more of the shots. */
const star = (g, p) => clamp(p.data.overall - g.team(p.team).reduce((s, q) => s + q.data.overall, 0) / 5, -9, 12);

/** How far past his fair share of the shots a player has gone; stars are allowed more. */
function hog(g, p) {
  const all = g.team(p.team).reduce((s, q) => s + q.stats.fga, 0);
  return all < 8 ? 0 : clamp(p.stats.fga / all - 0.22 - star(g, p) * 0.012, -0.12, 0.3);
}

function handle(g, p, dt) {
  const m = p.mind, s = g.side(p.team), rim = g.rim(p.team), d = rimDistance(p.p, s), foes = g.team(1 - p.team);
  if (p.act || p.stun > 0) return;
  const back = s * p.p.x < 1;
  const left = Math.min(g.shotClock, g.clock), guard = foes.reduce((a, b) => (dist(a.p, p.p) < dist(b.p, p.p) ? a : b)), gap = dist(guard.p, p.p);

  if (m.clock <= 0) {
    m.clock = 0.2 + g.rand() * 0.14;
    const mine = worth(g, p), early = clamp((left - 4) / 18, 0, 1);
    // Take a good look early and accept a tougher shot as the clock runs down.
    let want = lerp(0.82, 1.08, early) + (d > 7 ? 0.05 + clamp((80 - p.data.three) * 0.006, 0, 0.2) : 0) - star(g, p) * 0.016 + hog(g, p) * 0.7;
    if (left < 1.4) want = 0;
    if (d > 8.6 && left > 1) want = 9;
    if (back && left > 0.8) want = 9;
    if (p.held > 0.25 && mine > want + (g.rand() - 0.5) * 0.12) { g.startShot(p); return; }
    if (!back || g.team(p.team).some((q) => s * q.p.x > s * p.p.x + 5)) {
      let best = null, most = Math.max(mine, m.drive ? (d < 4.5 ? 1.08 : 0.98) : 0.84) + 0.06 - (p.held > 4 ? 0.12 : 0) - (gap < 1 ? 0.05 : 0);
      for (const q of g.team(p.team)) {
        if (q === p || q.act || q.stun > 0) continue;
        const open = g.laneOpen(p, q), far = dist(p.p, q.p);
        if (open < 0.35 || far > 13 || far < 1.6 || (g.crossed && s * q.p.x < 0.5)) continue;
        const v = (back ? 0.7 + s * (q.p.x - p.p.x) * 0.05 : worth(g, q)) * lerp(0.72, 1, open) + (p.data.pass - 72) * 0.004 + star(g, q) * 0.012 - hog(g, q) * 0.5 + (g.isHuman(q) ? 0.03 : 0);
        if (v > most) { most = v; best = q; }
      }
      if (best && (p.held > 0.8 || m.drive) && g.pass(p, best)) { m.drive = null; return; }
    }
    // Attack: more likely with room, a quick first step, or a screen just set.
    if (!m.drive && !back && d < 10.5) {
      const edge = (p.data.speed + p.data.handle + p.data.finish - guard.data.defence - guard.data.speed - 75) * 0.006, screen = g.players.some((q) => q.mind.screen && q.team === p.team && dist(q.p, p.p) < 2);
      // Set up first, unless there's a clear path.
      const ready = g.shotClock < 22 || gap > 2.4;
      if (ready && p.held > 0.5 && g.chance(clamp(0.05 + clamp(edge, -0.1, 0.15) * 0.15 + star(g, p) * 0.004 - hog(g, p) * 0.12, 0.005, 0.13) + (screen ? 0.2 : 0) + (left < 9 ? 0.06 : 0) + (gap > 1.9 ? 0.03 : 0))) { m.drive = { side: g.chance(0.5) ? 1 : -1, until: g.time + 2.1 }; if (gap < 1.7 && g.chance(0.5)) g.cross(p); }
    }
    if (m.drive && g.time > m.drive.until) m.drive = null;
  }

  if (back) {
    const clear = Math.min(...foes.map((f) => dist(f.p, p.p)));
    go(p, s * 5, clamp(p.p.z * 0.6, -4, 4) + (clear < 1.6 ? Math.sign(p.p.z - guard.p.z || 1) * 1.6 : 0), { sprint: s * g.ball.p.x < 1 && clear > 1.5 });
    return;
  }
  if (m.drive) {
    // Turn the corner on the defender, then straight at the rim.
    const a = facing(p.p, rim), beat = Math.cos(facing(p.p, guard.p) - a) < 0.25 || gap > 2.2, w = beat ? 0 : m.drive.side * clamp(1.9 - gap * 0.35, 0.9, 1.7);
    const ahead = Math.min(3, d);
    go(p, p.p.x + Math.sin(a) * ahead + Math.cos(a) * w, p.p.z + Math.cos(a) * ahead - Math.sin(a) * w, { sprint: true });
    if (d < 2.9 && p.held > 0.3 && worth(g, p) > (left < 5 ? 0.6 : 0.94)) g.startShot(p);
    else if (d > 3 && d < 6.4 && gap > 0.95 && !beat && p.data.mid > 70 && g.contest(p) < 0.55 && g.chance(0.02 + (p.data.mid - 70) * 0.001)) { m.drive = null; g.startShot(p); }   // pull up
    else if (d < 1.5) { m.drive = null; m.clock = 0; if (g.contest(p) < 0.62 || left < 4) g.startShot(p); }
    return;
  }
  m.sway = (m.sway ?? g.rand() * 6) + dt * 0.8;
  const out = 8.2 + Math.sin(m.sway * 1.7) * 0.4;
  go(p, s * (COURT.rimX - out), clamp(Math.sin(m.sway) * 3.2, -4.5, 4.5), { pace: 0.42, face: facing(p.p, rim) });
}

// ---- Without the ball -----------------------------------------------------------------------------------

function space(g, p, dt) {
  const s = g.side(p.team), h = g.holder, m = p.mind, five = g.team(p.team);
  m.screen = false;
  if (g.ball.state === "pass" && g.ball.target === p) {   // come to the ball
    const b = g.ball, t = Math.max(0, b.due - b.flight);
    return go(p, b.p.x + b.v.x * t, b.p.z + b.v.z * t, { sprint: true, face: facing(p.p, b.p) });
  }
  // The handler has the top; whoever's spot he took fills in for him.
  const holder = h?.team === p.team ? h : g.ball.target?.team === p.team ? g.ball.target : five.find((q) => q.role === 0);
  let slot = p.role;
  if (holder.role !== 0 && p.role === 0) slot = holder.role;
  let [out, across] = SPOTS[slot];
  if (slot === 4 && p.data.three > 77) [out, across] = [7.7, -3.6];
  let x = s * (COURT.rimX - out), z = across;
  // Slide away from a drive to keep a passing lane.
  if (holder.mind.drive && dist(holder.p, { x, z }) < 3.2 && slot !== 4) { x -= s * 1.2; z += Math.sign(z || 1) * 0.5; }

  if (g.phase === "live" && h && s * h.p.x > 2) {
    m.next = (m.next ?? 2 + g.rand() * 6) - dt;
    if (slot === 4 && !m.job && h.role !== 4 && m.next < 0 && g.shotClock > 6 && rimDistance(h.p, s) > 6.2) { m.job = { type: "screen", until: g.time + 2.6 }; m.next = 6 + g.rand() * 5; }
    if (slot !== 4 && !m.job && m.next < 0) {
      const d = g.team(1 - p.team)[p.slot];
      m.next = 4 + g.rand() * 6;
      if (dist(d.p, p.p) > 1.5 ? g.chance(0.25) : g.chance(0.6)) m.job = { type: "cut", until: g.time + 1.9 };
    }
    if (m.job && g.time > m.job.until) m.job = m.job.type === "screen" ? { type: "roll", until: g.time + 1.8 } : null;
    if (m.job?.type === "screen") {
      const d = g.team(1 - p.team).reduce((a, b) => (dist(a.p, h.p) < dist(b.p, h.p) ? a : b)), side = Math.sign(p.p.z - h.p.z || 1);
      x = d.p.x; z = d.p.z + side * 0.72;
      if (dist(p.p, { x, z }) < 0.6) { m.screen = true; m.set = (m.set ?? 0) + dt; if (m.set > 0.9 || h.mind.drive) { m.job = { type: "roll", until: g.time + 1.8 }; m.set = 0; } }
      return go(p, x, z, { sprint: true, face: facing(p.p, d.p) });
    }
    if (m.job) return go(p, s * (COURT.rimX - 1.1), clamp(p.p.z * 0.35, -1.6, 1.6), { sprint: true, face: undefined });
  } else m.job = null;

  const far = dist(p.p, { x, z });
  go(p, x, z, { sprint: far > 4, pace: far > 1.2 ? 1 : 0.6, face: far < 2 && h ? facing(p.p, h.p) : undefined });
}

// ---- Defence ----------------------------------------------------------------------------------------------

function defend(g, p, dt) {
  const s = g.side(1 - p.team), rim = g.rim(1 - p.team), h = g.holder?.team !== p.team ? g.holder : null, man = g.team(1 - p.team)[p.slot], m = p.mind;
  const skill = g.humans.includes(1 - p.team) ? lerp(0.72, 1.08, g.level) : 1;
  m.screen = false;
  const mine = h === man, d = rimDistance(man.p, s);

  if (mine) {
    const gap = clamp(0.85 + (d - 3) * 0.10, 0.62, d > 9.5 ? 3.4 : man.data.three < 68 ? 1.9 : 1.35), t = 0.16 * skill, ax = man.p.x + man.v.x * t, az = man.p.z + man.v.z * t, a = Math.atan2(rim.x - ax, rim.z - az);
    const k = Math.min(gap, Math.max(0.5, d - 0.6));
    const x = ax + Math.sin(a) * k, z = az + Math.cos(a) * k;
    go(p, x, z, { sprint: dist(p.p, { x, z }) > 0.7, pace: skill, face: facing(p.p, man.p) });
    if (g.phase === "live" && !p.act) {
      m.poke = (m.poke ?? 1.5 + g.rand() * 3) - dt;
      if (m.poke < 0) { m.poke = 2.2 + g.rand() * 4; if (dist(p.p, man.p) < 1.25 && !man.act) g.steal(p); }
      contestShot(g, p, man, skill);
    }
    return;
  }

  const ball = h ?? g.ball.target ?? null, bp = ball?.p ?? g.ball.p;
  if (h && g.phase === "live") {
    // Help: the nearest big, or whoever is closest, steps in front of a drive that has got past its man.
    const hd = rimDistance(h.p, s), own = g.team(p.team)[h.slot], beaten = hd < 5.5 && (dist(own.p, h.p) > 1.7 || rimDistance(own.p, s) > hd);
    if (beaten) {
      const helper = g.team(p.team).filter((q) => q !== own && !g.isHuman(q)).sort((a, b) => rimDistance(a.p, s) + dist(a.p, h.p) * 0.6 - a.data.block * 0.02 - (rimDistance(b.p, s) + dist(b.p, h.p) * 0.6 - b.data.block * 0.02))[0];
      if (helper === p) {
        const k = clamp(hd * 0.45, 0.7, 2), a = facing(rim, h.p);
        go(p, rim.x + Math.sin(a) * k, rim.z + Math.cos(a) * k, { sprint: true, face: facing(p.p, h.p) });
        return contestShot(g, p, h, skill);
      }
    }
    contestShot(g, p, h, skill);
  }
  // Off the ball: between your man and the rim, shading toward the ball the further away he is.
  const away = clamp(dist(man.p, bp) / 11, 0, 1), sag = man.data.three > 78 ? 0.6 : 1;
  let x = lerp(man.p.x, rim.x, clamp(0.16 + away * 0.24 * sag, 0, 0.5)), z = lerp(man.p.z, rim.z, clamp(0.16 + away * 0.24 * sag, 0, 0.5));
  x = lerp(x, bp.x, 0.07 * sag); z = lerp(z, bp.z, 0.07 * sag);
  if (g.ball.state === "pass" && g.ball.target === man) { const a = facing(man.p, rim); x = man.p.x + Math.sin(a) * 1.0; z = man.p.z + Math.cos(a) * 1.0; }   // close out
  const back = s * man.p.x < -1;
  if (back) { x = s * clamp(s * man.p.x + 6, 1, 9); }
  const gap = dist(p.p, { x, z });
  go(p, x, z, { sprint: gap > 1.4, pace: gap > 0.8 ? skill : 0.7, face: gap < 3 ? facing(p.p, bp) : undefined });
}

function contestShot(g, p, h, skill) {
  const a = h.act;
  if (a?.type !== "shot" || a.released || p.act || p.stun > 0) return;
  const gap = dist(p.p, h.p);
  if (gap > (a.kind === "jumper" ? 1.9 : 1.6)) return;
  // One decision per shot: timed to meet the ball, better defenders more often.
  if (p.mind.seen === a) { if (p.mind.go && a.t >= p.mind.at) { g.jump(p); p.mind.go = false; } return; }
  p.mind.seen = a;
  p.mind.go = g.chance(clamp(0.42 + (Math.max(p.data.block, p.data.defence) - 65) * 0.013, 0.2, 0.85) * skill);
  p.mind.at = a.ideal - 0.30 + (g.rand() - 0.5) * 0.14;
}

// ---- Dead balls -----------------------------------------------------------------------------------------------

function inbound(g) {
  const { thrower: t, at } = g.inbound;
  const d = dist(t.p, at);
  go(t, at.x, at.z, { sprint: d > 2, face: d < 1.2 ? facing(t.p, { x: at.x * 0.4, z: 0 }) : undefined });
  if (d > 0.35) { g.inbound.wait = 0; return; }
  g.inbound.wait = (g.inbound.wait ?? 0) + 1 / 60;
  if (g.isHuman(t) && g.inbound.wait < 1.6) return;      // a person can pick; after a moment it goes anyway
  if (g.inbound.wait < 0.45) return;
  const s = g.side(t.team), own = s * at.x < 0;
  const pick = g.team(t.team).filter((p) => p !== t).sort((a, b) => score(b) - score(a))[0];
  function score(p) { return g.laneOpen(t, p) * 3 - dist(p.p, t.p) * 0.16 + (p.role === 0 ? 1.8 : 0) + p.data.handle * 0.012; }
  if (dist(pick.p, t.p) > (own ? 9 : 11) && g.inbound.wait < 2.5) return;
  g.pass(t, pick);
}

function freeThrow(g) {
  const { shooter } = g.free;
  for (const p of g.players) if (!p.act) go(p, p.p.x, p.p.z);
  if (g.holder === shooter && !g.isHuman(shooter) && shooter.held > 1.1) g.startShot(shooter);
}
