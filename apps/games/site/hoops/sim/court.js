// Court geometry in metres. Origin at centre court on the floor: +X runs toward the right-hand
// basket, +Y is up, +Z toward the near sideline (where the broadcast camera sits).

export const COURT = {
  halfLength: 14.325,      // 94 ft
  halfWidth: 7.62,         // 50 ft
  rimHeight: 3.048,        // 10 ft
  rimRadius: 0.2286,       // 18 in across
  rimTube: 0.009,
  rimX: 12.725,            // rim centre, 5 ft 3 in from the baseline
  boardX: 13.106,          // face of the backboard, 4 ft from the baseline
  boardHalfWidth: 0.9144,
  boardBottom: 2.9,
  boardTop: 3.967,
  ballRadius: 0.1194,
  arcRadius: 7.239,        // 23 ft 9 in
  cornerZ: 6.706,          // 22 ft
  laneHalfWidth: 2.438,
  freeThrowX: 8.534,       // 15 ft from the backboard
  restricted: 1.219,
};

/** Rim centre for the basket at side +1 (right) or -1 (left). */
export const rimAt = (side) => ({ x: side * COURT.rimX, y: COURT.rimHeight, z: 0 });

/** Distance on the floor from a point to the basket at `side`. */
export const rimDistance = (p, side) => Math.hypot(p.x - side * COURT.rimX, p.z);

/** Is a shot from here worth three? The line itself counts as two. */
export function isThree(p, side) {
  const along = side * p.x;
  // The corner lines are straight until they meet the arc.
  const meet = COURT.rimX - Math.sqrt(COURT.arcRadius ** 2 - COURT.cornerZ ** 2);
  if (along >= meet) return Math.abs(p.z) > COURT.cornerZ;
  return rimDistance(p, side) > COURT.arcRadius;
}

export const inLane = (p, side) =>
  side * p.x >= COURT.freeThrowX && side * p.x <= COURT.halfLength && Math.abs(p.z) <= COURT.laneHalfWidth;

export const inRestricted = (p, side) => rimDistance(p, side) < COURT.restricted;

export const inBounds = (p, margin = 0) =>
  Math.abs(p.x) <= COURT.halfLength - margin && Math.abs(p.z) <= COURT.halfWidth - margin;

export const inBackcourt = (p, side) => side * p.x < 0;
