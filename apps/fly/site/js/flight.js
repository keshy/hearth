// Bird flight: flapping adds lift and speed, gliding trades height for
// distance, banking turns, and the ground (rooftops included) stops you.
// Heights are meters; heading is radians clockwise from north.

export const BIRD = {
  cruise: 11, // m/s, the speed a glide settles to
  minSpeed: 7, // below this the bird stalls and noses down
  maxSpeed: 34,
  sink: 2.0, // m/s lost gliding level at cruise (about 5:1, so a glide visibly descends)
  flapLift: 2.8, // m/s of climb added per wingbeat
  flapThrust: 1.0, // m/s of speed added per wingbeat
  flapEvery: 0.3, // seconds between wingbeats while flap is held
  liftCap: 7,
  liftDecay: 1.6, // per second
  maxBank: 0.85, // radians, about 49°
  bankRate: 2.5,
  maxClimb: 0.35, // radians of nose-up flight path
  maxDive: -0.75,
  pathRate: 1.2,
  drag: 0.25, // how fast speed settles back to cruise once flapping stops
  clearance: 1.5, // perch this far above the surface
  ceiling: 2500, // meters above the ground birds give up climbing
  turnWhilePerched: 1.2, // radians per second
};

const EARTH = 6371008.8;
const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const wrap = (a) => ((a % TAU) + TAU) % TAU;

export function newBird({ lat, lng, height, heading = 0 }) {
  return { lat, lng, height, heading: wrap(heading), bank: 0, path: 0, speed: BIRD.cruise, lift: 0, flapClock: 0, perched: false };
}

// offset moves a point east and north by meters.
export function offset(lat, lng, east, north) {
  const dLat = (north / EARTH) * (180 / Math.PI);
  const dLng = (east / (EARTH * Math.cos((lat * Math.PI) / 180))) * (180 / Math.PI);
  return { lat: lat + dLat, lng: lng + dLng };
}

// ahead is the point the bird will reach in `seconds` at its current speed,
// used to look for walls before flying into them.
export function ahead(b, seconds = 1, pace = 1) {
  const d = Math.max(b.speed, 4) * seconds * pace;
  return offset(b.lat, b.lng, d * Math.sin(b.heading), d * Math.cos(b.heading));
}

// step advances the bird by dt seconds.
// input: { flap, steer (-1 left … 1 right), pitch (-1 dive … 1 climb) }
// env: { ground, aheadGround, wind: {e, n} m/s, pace }
export function step(b, input, dt, env = {}) {
  const out = { flapped: false, bonk: false, landed: false, ceiling: false };
  dt = clamp(dt, 0, 0.1);
  const ground = Number.isFinite(env.ground) ? env.ground : -Infinity;
  const pace = env.pace || 1;
  const steer = clamp(input.steer || 0, -1, 1);
  const pitch = clamp(input.pitch || 0, -1, 1);

  b.flapClock -= dt;
  if (input.flap && b.flapClock <= 0) {
    b.flapClock = BIRD.flapEvery;
    out.flapped = true;
    if (b.perched) {
      b.perched = false;
      b.speed = BIRD.cruise * 0.7;
      b.lift = BIRD.liftCap * 0.8;
    } else {
      b.lift = Math.min(BIRD.liftCap, b.lift + BIRD.flapLift);
      b.speed = Math.min(BIRD.maxSpeed, b.speed + BIRD.flapThrust);
    }
  }

  if (b.perched) {
    b.heading = wrap(b.heading + steer * BIRD.turnWhilePerched * dt);
    if (Number.isFinite(ground)) b.height = ground + BIRD.clearance;
    return out;
  }

  b.bank += (steer * BIRD.maxBank - b.bank) * Math.min(1, BIRD.bankRate * dt);
  b.heading = wrap(b.heading + ((9.81 * Math.tan(b.bank)) / Math.max(b.speed, BIRD.minSpeed)) * dt);

  const target = pitch >= 0 ? pitch * BIRD.maxClimb : -pitch * BIRD.maxDive;
  b.path += (target - b.path) * Math.min(1, BIRD.pathRate * dt);
  b.speed += (-9.81 * Math.sin(b.path) - BIRD.drag * (b.speed - BIRD.cruise)) * dt;
  if (b.speed < BIRD.minSpeed) b.path += (BIRD.maxDive * 0.6 - b.path) * Math.min(1, 2 * dt);
  b.speed = clamp(b.speed, 3, BIRD.maxSpeed);

  let vz = b.speed * Math.sin(b.path) - BIRD.sink / Math.max(0.35, Math.cos(b.bank)) + b.lift;
  b.lift *= Math.exp(-BIRD.liftDecay * dt);
  if (b.height > ground + BIRD.ceiling && vz > 0) {
    vz = -0.5;
    b.lift = 0;
    out.ceiling = true;
  }

  const blocked = Number.isFinite(env.aheadGround) && env.aheadGround > b.height + 0.5;
  if (blocked) {
    b.speed = 3;
    b.lift = 0;
    b.path = BIRD.maxDive * 0.3;
    out.bonk = true;
  } else {
    const hs = b.speed * Math.cos(b.path);
    const east = hs * Math.sin(b.heading) + (env.wind?.e || 0);
    const north = hs * Math.cos(b.heading) + (env.wind?.n || 0);
    Object.assign(b, offset(b.lat, b.lng, east * pace * dt, north * pace * dt));
  }
  b.height += vz * pace * dt;

  if (b.height <= ground + BIRD.clearance) {
    b.height = ground + BIRD.clearance;
    Object.assign(b, { perched: true, speed: 0, lift: 0, path: 0, bank: 0 });
    out.landed = true;
  }
  return out;
}
