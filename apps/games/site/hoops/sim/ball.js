// Ball flight and its contact with the rim, backboard and floor. No rendering and no randomness, so
// the same throw always does the same thing.

import { COURT, rimAt } from "./court.js";

export const GRAVITY = 9.81;
const STEP = 1 / 480;
const RIM_BOUNCE = 0.52, BOARD_BOUNCE = 0.68, FLOOR_BOUNCE = 0.76;

export const makeBall = () => ({ p: { x: 0, y: 1, z: 0 }, v: { x: 0, y: 0, z: 0 } });

/** Launch velocity that carries the ball from `from` through `to`, leaving at `angle` radians. */
export function launch(from, to, angle) {
  const dx = to.x - from.x, dz = to.z - from.z, h = to.y - from.y;
  const d = Math.max(0.05, Math.hypot(dx, dz));
  // An angle too flat to get there is raised until it can.
  const a = Math.max(angle, Math.atan2(h, d) + 0.12);
  const c = Math.cos(a);
  const speed = Math.sqrt((GRAVITY * d * d) / (2 * c * c * (d * Math.tan(a) - h)));
  return { x: (dx / d) * speed * c, y: speed * Math.sin(a), z: (dz / d) * speed * c };
}

/** Release angle that gives a soft arc from this distance. */
export const shotAngle = (d) => (d < 2 ? 1.12 : d < 5 ? 0.96 : 0.88);

function bounce(b, nx, ny, nz, depth, restitution) {
  b.p.x += nx * depth; b.p.y += ny * depth; b.p.z += nz * depth;
  const vn = b.v.x * nx + b.v.y * ny + b.v.z * nz;
  if (vn >= 0) return 0;
  const j = -(1 + restitution) * vn;
  b.v.x += j * nx; b.v.y += j * ny; b.v.z += j * nz;
  return -vn;
}

function hitRim(b, side) {
  const r = rimAt(side), dx = b.p.x - r.x, dz = b.p.z - r.z;
  const flat = Math.hypot(dx, dz);
  if (flat < 1e-6) return 0;
  // Nearest point on the ring.
  const cx = r.x + (dx / flat) * COURT.rimRadius, cz = r.z + (dz / flat) * COURT.rimRadius;
  const ex = b.p.x - cx, ey = b.p.y - r.y, ez = b.p.z - cz;
  const dist = Math.hypot(ex, ey, ez), reach = COURT.ballRadius + COURT.rimTube;
  if (dist >= reach || dist < 1e-6) return 0;
  return bounce(b, ex / dist, ey / dist, ez / dist, reach - dist, RIM_BOUNCE);
}

function hitBoard(b, side) {
  const y = Math.min(COURT.boardTop, Math.max(COURT.boardBottom, b.p.y));
  const z = Math.min(COURT.boardHalfWidth, Math.max(-COURT.boardHalfWidth, b.p.z));
  // The board is 5 cm thick behind its face.
  const along = Math.min(COURT.boardX + 0.05, Math.max(COURT.boardX, side * b.p.x));
  const ex = b.p.x - side * along, ey = b.p.y - y, ez = b.p.z - z;
  const dist = Math.hypot(ex, ey, ez);
  if (dist >= COURT.ballRadius) return 0;
  if (dist < 1e-6) return bounce(b, -side, 0, 0, COURT.ballRadius, BOARD_BOUNCE);
  return bounce(b, ex / dist, ey / dist, ez / dist, COURT.ballRadius - dist, BOARD_BOUNCE);
}

/**
 * Moves a loose ball on by dt. Calls on(event) with { type: "rim" | "board" | "floor", speed, side }
 * or { type: "score", side, clean }.
 */
export function stepBall(b, dt, on = () => {}) {
  let left = dt;
  while (left > 1e-9) {
    const h = Math.min(STEP, left);
    left -= h;
    const before = b.p.y;
    b.v.y -= GRAVITY * h;
    b.p.x += b.v.x * h; b.p.y += b.v.y * h; b.p.z += b.v.z * h;

    const side = b.p.x >= 0 ? 1 : -1;
    if (Math.abs(b.p.x) > COURT.rimX - 1 && b.p.y > 2.3 && b.p.y < 4.4) {
      const rim = hitRim(b, side);
      if (rim > 0.15) { b.touched = true; on({ type: "rim", speed: rim, side }); }
      const board = hitBoard(b, side);
      if (board > 0.15) { b.touched = true; on({ type: "board", speed: board, side }); }
      const off = Math.hypot(b.p.x - side * COURT.rimX, b.p.z);
      if (before > COURT.rimHeight && b.p.y <= COURT.rimHeight && b.v.y < 0 && off < COURT.rimRadius) {
        on({ type: "score", side, clean: !b.touched });
        // The net takes the pace off and drops it nearly straight down.
        b.v.x *= 0.25; b.v.z *= 0.25; b.v.y *= 0.55;
      }
    }
    if (b.p.y < COURT.ballRadius) {
      const hit = bounce(b, 0, 1, 0, COURT.ballRadius - b.p.y, FLOOR_BOUNCE);
      b.v.x *= 0.985; b.v.z *= 0.985;
      if (hit > 0.4) on({ type: "floor", speed: hit });
      else b.v.y = 0;
    }
  }
}

/** Follows a throw without disturbing it: does it go in, and where does it come down to `height`? */
export function predict(ball, height = 2.4, seconds = 4) {
  const b = { p: { ...ball.p }, v: { ...ball.v } };
  let scored = false, t = 0;
  while (t < seconds) {
    stepBall(b, 1 / 120, (e) => { if (e.type === "score") scored = true; });
    t += 1 / 120;
    if (b.v.y < 0 && b.p.y <= height) break;
  }
  return { scored, time: t, at: { ...b.p } };
}
