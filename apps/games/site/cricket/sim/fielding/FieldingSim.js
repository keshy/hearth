import { Geometry } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { Vec3 } from "../core/Vec3.js";
import { BallPhysics, BallState, FlightModel, TrajectorySample } from "../physics/BallPhysics.js";

export class FielderState {
  constructor(init = {}) {
    /** @type {import("../model/Roster.js").Player} */
    this.player = null;
    this.position = Vec3.zero;
    this.isKeeper = false;
    this.isBowler = false;
    /** The bowler's extra time to get balanced after letting the ball go: a fast one is still falling away. */
    this.recovery = 0;
    assignInit(this, init);
  }

  static acceleration = 6;

  get runSpeed() { return 6.2 + (2.6 * this.player.fielding.speed) / 100; }
  get reaction() {
    if (this.isKeeper) return 0.12;
    const set = 0.32 - (0.12 * this.player.fielding.groundFielding) / 100;
    return this.isBowler ? set + this.recovery : set;
  }
  get throwSpeed() { return 22 + (12 * this.player.fielding.throwing) / 100; }
  get catchSkill() { return (this.isKeeper ? this.player.fielding.keeping : this.player.fielding.catching) / 100; }

  /** Distance covered from a standing start after reacting, accelerating to top speed. */
  covered(time) {
    const a = FielderState.acceleration;
    const t = Math.max(0, time - this.reaction);
    const runSpeed = this.runSpeed;
    const tAcc = runSpeed / a;
    return t < tAcc ? 0.5 * a * t * t : 0.5 * a * tAcc * tAcc + runSpeed * (t - tAcc);
  }

  timeToCover(distance) {
    const a = FielderState.acceleration;
    const runSpeed = this.runSpeed;
    const tAcc = runSpeed / a;
    const dAcc = 0.5 * a * tAcc * tAcc;
    const t = distance <= dAcc ? Math.sqrt((2 * distance) / a) : tAcc + (distance - dAcc) / runSpeed;
    return this.reaction + t;
  }
}

export class FielderMove {
  constructor(init = {}) {
    this.playerId = null;
    this.from = Vec3.zero;
    this.to = Vec3.zero;
    this.startTime = 0;
    this.endTime = 0;
    this.dive = false;
    assignInit(this, init);
  }
}

/** How the batting side runs: lower margin = more aggressive. */
export class RunningPolicy {
  constructor(init = {}) {
    this.safetyMargin = 0.35;
    this.judgementNoise = 0.2;
    this.maxRuns = 4;
    this.strikerSpeed = 0.5;
    this.nonStrikerSpeed = 0.5;
    /** The player calls the runs: resolve() leaves them open for FieldingSim.run. */
    this.manual = false;
    assignInit(this, init);
  }

  static get normal() { return new RunningPolicy(); }
  static get aggressive() { return new RunningPolicy({ safetyMargin: 0.15, judgementNoise: 0.25 }); }
  static get cautious() { return new RunningPolicy({ safetyMargin: 0.55, judgementNoise: 0.2 }); }
}

export class FieldingResult {
  constructor(init = {}) {
    /** @type {TrajectorySample[]} */
    this.ballPath = [];
    this.boundary = 0;
    this.boundaryTime = 0;
    this.caught = false;
    this.dropped = false;
    this.fielderId = null;
    this.collectPoint = Vec3.zero;
    this.collectTime = 0;
    this.throwToStrikersEnd = false;
    this.throwArrivalTime = 0;
    /** When an ordinary throw would be in, and the same had the ball been picked up cleanly (what a batter can judge). */
    this.throwEstimate = 0;
    this.cleanEstimate = 0;
    /** Seconds for the first run and each one after it. */
    this.firstRun = 3.1;
    this.nextRun = 2.65;
    /** The batters may still run: waiting for the player's calls. */
    this.awaitingRuns = false;
    /** Each run set out on: { start, end, dur, back, turn } in seconds from contact. */
    this.legs = [];
    this.runsCompleted = 0;
    this.runOut = false;
    this.runOutAtStrikersEnd = false;
    this.runOutStriker = false;
    this.catchWasDifficult = false;
    /** @type {FielderMove[]} */
    this.moves = [];
    assignInit(this, init);
  }
}

/** Chance of a direct hit and of a wayward throw for a middling arm, and the time each gains or loses. */
const DirectHit = 0.12;
const DirectHitGain = 0.35;
const Wayward = 0.12;
const WaywardLoss = 0.6;

/** How much harder a catch is for a keeper up to the stumps with no time to see it. */
const KeeperSnap = 0.15;

/** Simulates the ball across the outfield and the fielding side's response. */
export class FieldingSim {
  static sampleDt = 0.02;
  static rollingDecel = 3.0;
  static standingReach = 1.0;
  static diveReach = 2.4;
  /** Seconds the hands need to get to full standing reach; a keeper up to the stumps has far less. */
  static handsTime = 1;
  /** How long a diving keeper will leave an edge for a slip who can take it standing. */
  static leaveForSlip = 0.3;

  /**
   * C# out params become a returned object:
   * { samples: TrajectorySample[], boundary: 0|4|6, boundaryTime, firstBounceTime } (times Number.MAX_VALUE when none).
   */
  static simulateOutfield(start, velocity, spin, c, boundaryRadius) {
    const samples = [];
    const s = new BallState({ position: start, velocity, spin });
    const noFlight = new FlightModel();
    let boundary = 0;
    let boundaryTime = Number.MAX_VALUE;
    let firstBounceTime = Number.MAX_VALUE;
    let rolling = false;
    let nextSample = 0;
    const dt = BallPhysics.dt * 2;

    while (s.time < 14) {
      if (s.time >= nextSample) {
        samples.push(new TrajectorySample(s.position, s.time));
        nextSample += FieldingSim.sampleDt;
      }

      if (rolling) {
        const h = s.velocity.horizontal;
        const speed = h.length;
        if (speed < 0.25) break;
        const decel = FieldingSim.rollingDecel + BallPhysics.dragK(c) * speed * speed;
        const newSpeed = Math.max(0, speed - decel * dt);
        s.velocity = h.normalized.mul(newSpeed);
        s.position = s.position.add(s.velocity.mul(dt));
        s.time += dt;
      } else {
        let sub = 0;
        while (sub < dt) {
          BallPhysics.step(s, noFlight, c, 0);
          sub += BallPhysics.dt;
        }
        if (s.position.y <= Geometry.ballRadius && s.velocity.y < 0) {
          if (s.bounces === 0) firstBounceTime = s.time;
          // Shallow impacts skid on and keep most of their pace; steep ones (skiers) die.
          const steepness = clamp(-s.velocity.y / Math.max(s.velocity.horizontal.length, 1), 0, 1);
          const keep = 0.92 - 0.45 * steepness;
          if (-s.velocity.y < 1.2) {
            rolling = true;
            s.position = new Vec3(s.position.x, Geometry.ballRadius, s.position.z);
            s.velocity = s.velocity.horizontal.mul(keep);
            s.bounces++;
          } else {
            s.velocity = new Vec3(s.velocity.x * keep, -s.velocity.y * 0.38, s.velocity.z * keep);
            s.position = new Vec3(s.position.x, Geometry.ballRadius, s.position.z);
            s.bounces++;
          }
        }
      }

      if (s.position.horizontal.length >= boundaryRadius) {
        boundary = s.bounces === 0 ? 6 : 4;
        boundaryTime = s.time;
        samples.push(new TrajectorySample(s.position, s.time));
        break;
      }
    }
    if (samples.length === 0 || samples[samples.length - 1].time < s.time) {
      samples.push(new TrajectorySample(s.position, s.time));
    }
    return { samples, boundary, boundaryTime, firstBounceTime };
  }

  /**
   * @param {FielderState[]} fielders
   * @param {RunningPolicy} running
   * @returns {FieldingResult}
   */
  static resolve(contactPoint, exitVelocity, exitSpin, fielders, pitch, boundaryRadius, running, rng) {
    const result = new FieldingResult();
    const out = FieldingSim.simulateOutfield(contactPoint, exitVelocity, exitSpin, pitch, boundaryRadius);
    result.ballPath = out.samples;
    const { boundary, boundaryTime } = out;
    const firstBounce = out.firstBounceTime;

    let best = null;
    let bestTime = Number.MAX_VALUE;
    let bestPoint = Vec3.zero;
    let bestIsCatch = false;
    let bestDive = false;

    for (const f of fielders) {
      const reaction = f.reaction;
      const fx = f.position.x;
      const fz = f.position.z;
      for (const sample of result.ballPath) {
        if (sample.time >= boundaryTime) break;
        if (sample.time >= bestTime) break;

        const inAir = sample.time < firstBounce;
        const h = sample.position.y;
        const catchable = inAir && h > 0.15 && h < (f.isKeeper ? 2.4 : 3.0);
        const gatherable = !inAir && h < 0.9;
        if (!catchable && !gatherable) continue;

        // Horizontal distance (same arithmetic as Vec3.distance of the .horizontal vectors).
        const dx = fx - sample.position.x;
        const dz = fz - sample.position.z;
        const dist = Math.sqrt(dx * dx + 0 + dz * dz);
        const covered = f.covered(sample.time);
        const sinceReaction = sample.time - reaction;
        if (sinceReaction < 0.05) continue;
        // Hardly any time to react: only a ball close to the hands can be reached.
        const reach = FieldingSim.standingReach * clamp(sinceReaction / FieldingSim.handsTime, 0.3, 1);
        if (covered + reach >= dist) {
          best = f; bestTime = sample.time; bestPoint = sample.position; bestIsCatch = catchable; bestDive = false;
          break;
        }
        // A full-length dive takes time to launch.
        const diveReach = reach + (FieldingSim.diveReach - FieldingSim.standingReach) * clamp(sinceReaction / 0.4, 0, 1);
        if (covered + diveReach >= dist) {
          best = f; bestTime = sample.time; bestPoint = sample.position; bestIsCatch = catchable; bestDive = true;
          break;
        }
      }
    }

    if (best != null && best.isKeeper && bestIsCatch && bestDive) {
      const slip = slipTaking(result.ballPath, fielders, best, bestTime, firstBounce);
      if (slip) { best = slip.fielder; bestTime = slip.sample.time; bestPoint = slip.sample.position; bestDive = false; }
    }

    if (best == null) {
      result.boundary = boundary;
      result.boundaryTime = boundaryTime;
      if (boundary === 0) {
        // Ball stopped in a gap: the nearest fielder runs to it.
        const end = result.ballPath[result.ballPath.length - 1];
        best = nearest(fielders, end.position);
        const dist = Vec3.distance(best.position.horizontal, end.position.horizontal);
        bestTime = Math.max(end.time, best.timeToCover(dist));
        bestPoint = end.position;
      } else {
        const last = result.ballPath[result.ballPath.length - 1].position;
        const chaser = nearest(fielders, last);
        addMove(result, chaser, last, boundaryTime + 0.3, false);
        return result;
      }
    }

    const cleanTime = bestTime;
    result.fielderId = best.player.id;
    addMove(result, best, bestPoint, bestTime, bestDive);

    if (bestIsCatch) {
      const ballSpeed = speedAt(result.ballPath, bestTime);
      const reactionWindow = bestTime - best.reaction;
      const difficulty = 0.03 + (bestDive ? 0.3 : 0) + 0.25 * clamp((ballSpeed - 25) / 20, 0, 1) +
        (bestPoint.y > 2.2 || bestPoint.y < 0.35 ? 0.1 : 0) +
        (best.isKeeper ? KeeperSnap * clamp(1 - reactionWindow / 0.25, 0, 1) : 0.45 * clamp(1 - reactionWindow / 0.5, 0, 1));
      const p = clamp((0.7 + 0.3 * best.catchSkill) * (1 - 0.8 * difficulty), 0.03, 0.98);
      result.catchWasDifficult = difficulty > 0.4;
      if (rng.nextFloat() < p) {
        result.caught = true;
        result.collectPoint = bestPoint;
        result.collectTime = bestTime;
        return result;
      }
      result.dropped = true;
      bestTime += 0.8;
    } else if (rng.chance((1 - best.player.fielding.groundFielding / 100) * 0.06)) {
      bestTime += 1.1;
    }

    result.collectPoint = bestPoint;
    result.collectTime = bestTime;
    planThrow(result, best, running, bestTime - cleanTime, rng);
    if (running.manual) result.awaitingRuns = true;
    else settleRuns(result, plannedLegs(result, running, rng));
    return result;
  }

  /**
   * Settles the running from the player's calls, in order: { t, back } with t in seconds from contact.
   * A call during a run lines up the next one (one at a time); "back" cancels that, or turns the
   * batters round. Nothing counts once the throw is in. Safe to call again as calls are added.
   */
  static run(result, calls) {
    const legs = [];
    for (const c of calls) {
      if (c.t >= result.throwArrivalTime) break;
      const last = legs[legs.length - 1];
      if (c.back) {
        if (!last || last.back || c.t >= last.end) continue;
        if (c.t <= last.start) { legs.pop(); continue; }
        last.back = true;
        last.turn = c.t;
        last.end = c.t + (c.t - last.start) + FieldingSim.turnTime;
        continue;
      }
      if (last && c.t < last.start) continue;
      const start = last ? Math.max(c.t, last.end) : c.t;
      const dur = legs.length === 0 ? result.firstRun : result.nextRun;
      legs.push({ start, end: start + dur, dur, back: false, turn: 0 });
    }
    settleRuns(result, legs);
    return result;
  }

  /** Seconds to spare on a run called at t, as a batter would judge it (negative: short of the crease). */
  static runMargin(result, t) {
    const last = result.legs[result.legs.length - 1];
    const start = last ? Math.max(t, last.end) : t;
    const estimate = t < result.collectTime ? result.cleanEstimate : result.throwEstimate;
    return estimate - start - (last ? result.nextRun : result.firstRun);
  }

  /** Extra time lost stopping and turning when sent back. */
  static turnTime = 0.35;
}

/** A fielder behind the bat who can take the ball standing, just after the diving keeper would have got to it. */
function slipTaking(path, fielders, keeper, keeperTime, firstBounce) {
  for (const sample of path) {
    if (sample.time < keeperTime) continue;
    if (sample.time > keeperTime + FieldingSim.leaveForSlip || sample.time >= firstBounce) return null;
    const h = sample.position.y;
    if (h <= 0.15 || h >= 2.4) continue;
    for (const f of fielders) {
      if (f === keeper || f.position.z < Geometry.strikerStumpsZ) continue;
      const dx = f.position.x - sample.position.x, dz = f.position.z - sample.position.z;
      if (f.covered(sample.time) + FieldingSim.standingReach >= Math.sqrt(dx * dx + dz * dz)) return { fielder: f, sample };
    }
  }
  return null;
}

/** Which end the throw goes to and when it gets there: now and then a direct hit, now and then wayward. */
function planThrow(result, fielder, running, fumbled, rng) {
  const strikerEnd = new Vec3(0, 1, Geometry.strikerStumpsZ);
  const bowlerEnd = new Vec3(0, 1, Geometry.bowlerStumpsZ);
  const arm = fielder.player.fielding.throwing / 100;
  const release = 0.35 + 0.3 * (1 - arm);

  const throwTime = (end) => {
    const d = Vec3.distance(result.collectPoint, end);
    const speed = fielder.throwSpeed * (d > 40 ? 0.85 : 1);
    return result.collectTime + release + d / speed + 0.25;
  };
  const toStriker = throwTime(strikerEnd);
  const toBowler = throwTime(bowlerEnd);
  result.throwToStrikersEnd = toStriker <= toBowler;
  result.throwEstimate = Math.min(toStriker, toBowler);
  result.cleanEstimate = result.throwEstimate - fumbled;

  const u = rng.nextFloat();
  const quality = u < DirectHit * (0.5 + arm) ? -DirectHitGain : u > 1 - Wayward * (1.5 - arm) ? WaywardLoss : 0;
  result.throwArrivalTime = Math.max(result.collectTime + 0.3, result.throwEstimate + quality);

  const batterSpeed = Math.min(running.strikerSpeed, running.nonStrikerSpeed);
  result.firstRun = 3.4 - 0.6 * batterSpeed;
  result.nextRun = 2.9 - 0.5 * batterSpeed;
}

/** The runs a computer batter sets out on: as many as look safe, judged with a little error. */
function plannedLegs(result, running, rng) {
  const legs = [];
  let end = 0.3;
  for (let k = 1; k <= running.maxRuns; k++) {
    const dur = k === 1 ? result.firstRun : result.nextRun;
    const judged = result.throwEstimate + rng.nextGaussian() * running.judgementNoise;
    if (end + dur + running.safetyMargin >= judged) break;
    legs.push({ start: end, end: end + dur, dur, back: false, turn: 0 });
    end += dur;
  }
  return legs;
}

/** Counts the completed runs, and the run out if anyone is short when the throw comes in. */
function settleRuns(result, legs) {
  result.legs = legs;
  result.runsCompleted = 0;
  result.runOut = false;
  result.runOutAtStrikersEnd = false;
  result.runOutStriker = false;
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    if (leg.start >= result.throwArrivalTime) { legs.length = i; return; }
    if (leg.end <= result.throwArrivalTime) {
      if (!leg.back) result.runsCompleted++;
      continue;
    }
    result.runOut = true;
    result.runOutAtStrikersEnd = result.throwToStrikersEnd;
    // From their own ends the striker makes for the bowler's end; sent back, or a run later, the other way.
    const strikerToBowlersEnd = (result.runsCompleted % 2 === 0) !== leg.back;
    result.runOutStriker = result.runOutAtStrikersEnd ? !strikerToBowlersEnd : strikerToBowlersEnd;
    legs.length = i + 1;
    return;
  }
}

function nearest(fielders, p) {
  let best = fielders[0];
  let bestDist = Number.MAX_VALUE;
  for (const f of fielders) {
    const d = Vec3.distance(f.position.horizontal, p.horizontal);
    if (d < bestDist) {
      bestDist = d;
      best = f;
    }
  }
  return best;
}

function speedAt(path, t) {
  for (let i = 1; i < path.length; i++) {
    if (path[i].time >= t) {
      const dt = path[i].time - path[i - 1].time;
      return dt <= 0 ? 0 : Vec3.distance(path[i].position, path[i - 1].position) / dt;
    }
  }
  return 0;
}

function addMove(result, f, target, arriveTime, dive) {
  result.moves.push(new FielderMove({
    playerId: f.player.id,
    from: f.position,
    to: new Vec3(target.x, 0, target.z),
    startTime: f.reaction,
    endTime: Math.max(f.reaction + 0.1, arriveTime),
    dive,
  }));
}
