// Moves the players through a ball (mixed into MatchController): the run-up and delivery, the shot,
// and everything the field does. Each move is worked out backwards from where the ball really is
// (characters/Moves.js), so bats, hands and dives meet it. The sim's timings are never changed.

import { Mathf, Random, V, v3 } from "../core/Unity.js";
import { Conv } from "../core/Conv.js";
import { Vec3 } from "../../sim/core/Vec3.js";
import { Geometry, LengthBand } from "../../sim/core/Geometry.js";
import { BowlerType, BowlingSide, ContactQuality, CreasePosition, DismissalType, Footwork, Handedness } from "../../sim/model/Enums.js";
import { BowlingIntent, DeliveryPlanner } from "../../sim/bowling/DeliveryPlanner.js";
import { ShotCommand } from "../../sim/batting/ShotCatalog.js";
import { Anim } from "../characters/Rig.js";
import { mix } from "../characters/BodySolver.js";
import { DIVE_FROM, bowlerRun, planBowl, planDive, planShot, planTake, shotStyle, throwBody } from "../characters/Moves.js";
import { CamMode } from "./CameraDirector.js";
import { Phase } from "./MatchController.js";

const simPos = (x, z) => Conv.toUnity(new Vec3(x, 0, z));
const flat = (v) => v3(v.x, 0, v.z);
const rpos = (rig) => rig.root.position.clone();
const ease = (t, a, b) => Mathf.smoothStep(0, 1, (t - a) / (b - a));
/** Unit direction along the ground, or null when there's hardly any. */
const heading = (v, least = 1e-3) => { const l = Math.hypot(v.x, v.z); return l > least ? v3(v.x / l, 0, v.z / l) : null; };

/** Seconds a fielder starts shaping for the ball before it arrives, and leaves the ground in a dive. */
const Shape = 0.42, TakeOff = 0.36;
/** Where on the bat an edge is, metres from the middle towards the off side (or up, for a cross bat). */
const EDGE = { [ContactQuality.OutsideEdge]: 0.07, [ContactQuality.InsideEdge]: -0.07, [ContactQuality.TopEdge]: 0.06, [ContactQuality.BottomEdge]: -0.06, [ContactQuality.Miss]: 0.16 };

export class MatchMoves {
  _resetMoves() {
    this._waitPlan = this._shotPlan = this._leavePlan = null;
    this._batRest = false;
    this._takes = new Map();
    this._from = new Map();
    this._heldBy = null;
    this._keeperTake = null;
    this._runFrom = new Map();
  }

  // ---- Bowling ----------------------------------------------------------------------------

  /** Works out the bowler's run and action for the side of the wicket they are bowling from. */
  _planBowler() {
    const S = this.s, bowler = S.bowler, spin = bowler.isSpinner;
    const from = this._remoteBowl ?? this._pendingBowl ?? (this.userControlsBowling ? this.bowling : null);
    const side = from?.side ?? BowlingSide.OverTheWicket, crease = from?.crease ?? CreasePosition.Normal;
    const left = bowler.bowlingArm === Handedness.Left, arm = left ? -1 : 1;
    const release = DeliveryPlanner.releasePoint(new BowlingIntent({ side, crease }), bowler.bowlingArm, spin);
    const medium = bowler.bowling.type === BowlerType.Medium;
    this._bowlerBodyX = release.x + 0.25 * arm;
    this._runUpDur = spin ? 1.0 : medium ? 1.35 : 1.6;
    const rig = this._rigOf(bowler.id);
    this._bowl = {
      key: `${bowler.id}|${side}|${crease}`, rig, left,
      run: bowlerRun(Geometry.bowlerPoppingZ, this._runUpDur, spin ? 4.2 : medium ? 6.4 : 7.2, spin),
      plan: null, release: Conv.toUnity(release), spin,
    };
    // Nobody bowls in a hat; whoever bowled last over gets theirs back.
    for (const r of this._rigs.values()) r.wearHat(r !== rig);
    rig.place(this._bowlerAt(-this._runUpDur), V.forward);
    rig.idle();
  }

  /** Re-aims the run-up if the side or crease was changed after the bowler took their mark. */
  _replanBowler() {
    const b = this._bowl;
    if (b && this.userControlsBowling && b.key !== `${this.s.bowler.id}|${this.bowling.side}|${this.bowling.crease}`) this._planBowler();
  }

  /** Where the bowler is, t seconds from release. */
  _bowlerAt(t) {
    const x = this._bowlerBodyX, out = Mathf.sign(x);
    const off = t < 0 ? 0.15 * Mathf.clamp01(-t / this._runUpDur) : -1.6 * Mathf.clamp01((t - 0.2) / 1.1) ** 2;
    const p = simPos(x + out * off, 0);
    p.z = this._bowl.run(t);
    return p;
  }

  _animateBowler(t) {
    const b = this._bowl;
    if (!b || this._bowlerReceiving) return;
    // Once they go after the ball themselves, the run-through is over.
    let chasing = false;
    for (const m of this._takes.keys()) if (this._rigs.get(m.playerId) === b.rig) chasing = true;
    if (!chasing) b.rig.root.position.copy(this._bowlerAt(t));
    b.plan ??= planBowl(b.rig, { release: b.release, creaseZ: Geometry.bowlerPoppingZ, left: b.left, spin: b.spin });
    if (t >= b.plan.start && t < b.plan.end) b.rig.play(Anim.Bowl, () => b.plan(t, b.rig.gait()), b.plan, 0.05);
    else if (b.rig.current === Anim.Bowl) b.rig.idle();
  }

  // ---- Batting ----------------------------------------------------------------------------

  /** The striker shapes for the ball that is coming, then plays the shot through where it is hit. */
  _animateStriker() {
    const inc = this._incoming, r = this._report, bt = this._bt;
    if (this._runningNow) return;
    const rig = this._rigOf(this._ballStriker.id);
    if (r != null && this._swingTime >= 0) this._shotPlan ??= this._planShot(rig, r);
    else if (r != null) this._leavePlan ??= { ...this._planWait(rig, true), from: bt };
    const shot = this._shotPlan ?? this._leavePlan;
    if (!shot || shot.from > 0) this._waitPlan ??= this._planWait(rig, false);
    if (shot?.start != null && bt >= shot.start && !this._whooshed) {
      this._whooshed = true;
      if (!r.shot.madeContact) this.audio.whoosh();
    }
    if (shot && bt - shot.at > (shot === this._leavePlan ? 0.8 : 1.5)) {
      // The ball is on its way: stand up and watch it.
      if (!this._batRest) { this._batRest = true; rig.recentre(); rig.idle(); }
      return;
    }
    const wait = this._waitPlan, ball = this._ball.position.clone();
    rig.play(Anim.Swing, () => {
      if (!shot) return wait.plan(bt - wait.at, ball);
      const now = shot.plan(bt - shot.at, ball);
      const k = wait ? ease(bt, shot.from, shot.from + shot.blend) : 1;
      return k < 1 ? mix(wait.plan(bt - wait.at, ball), now, k) : now;
    }, this, 0.12);
  }

  /** Forward or back to the length, bat up, before the shot is known (or all the way, for a leave). */
  _planWait(rig, leave) {
    const inc = this._incoming, sign = this._batterSign;
    const back = inc.length === LengthBand.Short || inc.length === LengthBand.Bouncer;
    const at = inc.atZ(Geometry.strikerPoppingZ + (back ? 0.45 : -0.55));
    const time = Array.isArray(at) ? at[0] : at.time, p = (Array.isArray(at) ? at[1] : at.state).position;
    const contact = Conv.toUnity(new Vec3(Mathf.clamp(p.x * sign, -0.25, 0.5) * sign, Mathf.clamp(p.y, 0.3, 1.2), p.z));
    return {
      at: time, blend: 0.2,
      plan: planShot(rig, { contact, out: V.back, swing: 0.2, style: { foot: back ? "back" : "front" }, waiting: true, leave }),
    };
  }

  _planShot(rig, r) {
    const intent = r.intent, shot = r.shot, spec = shot.shot;
    const foot = intent.footwork === Footwork.Auto ? spec.foot : intent.footwork;
    const style = shotStyle(spec.type, foot, spec.lofted || intent.lofted);
    if (intent.command === ShotCommand.Defend) Object.assign(style, { defend: true, bat: "straight", kneel: false, glance: false });
    style.edge = EDGE[shot.contact] ?? 0;
    const swing = Math.max(spec.swingDuration, 0.12);
    const at = shot.madeContact ? this._contactBt : this._swingTime + swing;
    const speed = shot.madeContact && shot.contact === ContactQuality.Middle
      ? (shot.exitVelocity.length - 6) / 1.1 : spec.maxBatSpeed * (0.5 + 0.5 * (intent.power ?? 0.6));
    const plan = planShot(rig, {
      contact: Conv.toUnity(shot.contactPoint), out: this._batTravelDirection(), style, swing,
      batSpeed: style.defend ? 5 : Mathf.clamp(speed, 12, 32),
    });
    return { plan, at, from: this._bt, blend: Mathf.clamp((at - this._bt) * 0.8, 0.03, 0.16), start: at - swing };
  }

  /** The batter-frame angle the bat is swung along: where the ball goes off the middle, else the aimed shot. */
  _swingAimDeg() {
    const shot = this._report.shot;
    if (shot.contact === ContactQuality.Middle || shot.contact === ContactQuality.BottomEdge) return shot.directionDeg;
    return Mathf.clamp(this._report.intent.directionDeg, shot.shot.minDeg - 10, shot.shot.maxDeg + 10);
  }

  /** World direction of the bat through the ball, inclined for lofted shots. */
  _batTravelDirection() {
    const shot = this._report.shot;
    const th = this._swingAimDeg() * Mathf.Deg2Rad;
    const along = v3(-Math.sin(th) * this._batterSign, 0, -Math.cos(th));
    let el = shot.contact === ContactQuality.Middle ? Mathf.clamp(shot.elevationDeg, -8, 40) : shot.shot.baseElevationDeg;
    el *= Mathf.Deg2Rad;
    return V.normalized(V.add(V.mul(along, Math.cos(el)), V.mul(V.up, Math.sin(el))));
  }

  _animateDelivery() {
    this._animateBowler(this._bt);
    this._animateStriker();
    this._animateKeeper();
  }

  // ---- Keeper -----------------------------------------------------------------------------

  /** Takes the ball that goes past the bat, or stands up out of the crouch. */
  _animateKeeper() {
    const keeper = this._keeperRig(), k = this._keeperTake, bt = this._bt;
    if (keeper == null) return;
    if (k && bt > k.at - 0.6 && bt < k.at + 1.2) {
      const p = V.lerp(k.from, k.stand, ease(bt, k.at - 0.6, k.at - 0.05));
      keeper.root.position.copy(p);
      keeper.face(V.back, 14);
      if (bt > k.at - Shape) keeper.play(Anim.Gather, () => k.plan(bt - k.at), k, 0.2);
      if (bt >= k.at) this._heldBy = keeper;
    } else if (bt > this._incoming.timeAtCrease + 0.35 && keeper.current === Anim.Keep) keeper.ready();
  }

  /** Called with the ball's path built: whether a ball that beat the bat ends in the gloves. */
  _planKeeperTake() {
    const r = this._report, o = r.outcome, keeper = this._keeperRig();
    if (!keeper || r.shot?.madeContact || r.hitPad || r.fielding != null || o.runsRun > 0 || o.boundary > 0) return;
    if (o.isWicket && o.dismissal.type === DismissalType.Bowled) return;
    const track = this._track, at = track.end, ball = track.last, from = rpos(keeper);
    const stand = v3(ball.x, 0, Math.max(from.z, ball.z + 0.35));
    if (V.distance(stand, from) > 3.2 || ball.y > 2.7) return;
    this._keeperTake = { at, from, stand, plan: planTake(keeper, { ball, vel: track.velocityAt(at - 0.03) }) };
    this._endBt = Math.max(this._endBt, at + 0.5);
  }

  // ---- Fielding ---------------------------------------------------------------------------

  /** The collecting fielder's own run to the ball (the last move the sim gave them). */
  _fielderMove(f) {
    let mv = null;
    for (const m of f.moves) if (m.playerId === f.fielderId) mv = m;
    return mv;
  }

  /**
   * Whether a fielder really has to dive. The sim lets them take a ball as soon as a dive would reach it,
   * but one they can get to on their feet looks better picked up on the run.
   */
  static mustDive(m) {
    if (!m.dive) return false;
    const T = m.endTime - m.startTime, need = V.distance(Conv.toUnity(m.from), Conv.toUnity(m.to)) - 0.85;
    return need > (T < 1.1 ? 3.9 * T * T : 4.7 + 8.6 * (T - 1.1));
  }

  /** Where to stand to take a ball: just beyond it on its line, or short of it when there's no time to get round. */
  _standFor(ball, vel, from, time, beyond) {
    const dir = heading(V.sub(ball, from));
    const line = Math.hypot(vel.x, vel.z) > 1.2 ? heading(vel) : dir ? V.neg(dir) : null;
    const far = V.distance(flat(ball), flat(from));
    const stand = flat(line ? V.add(ball, V.mul(line, beyond)) : ball);
    if (dir && V.distance(stand, flat(from)) / Math.max(time, 0.05) > 6) return flat(V.sub(ball, V.mul(dir, Math.min(0.75, far))));
    return stand;
  }

  /**
   * Adds the ball's path up to the pickup and works out how the fielder takes it. A clean take
   * follows the sim to the collect time; a fumble (the sim's extra delay) spills the ball off the
   * hands and the fielder chases it down. Returns the pickup plan used by the animation.
   */
  _planPickup(track, f) {
    const mv = this._fielderMove(f);
    const reach = mv ? mv.endTime : f.collectTime;
    const dive = mv != null && MatchMoves.mustDive(mv);
    const fumble = mv != null && !dive && f.collectTime - reach > 0.4;
    const approach = mv ? heading(V.sub(Conv.toUnity(mv.to), Conv.toUnity(mv.from))) : null;
    let reachBall, reachVel;
    if (fumble) {
      track.addSim(f.ballPath, this._contactBt, this._contactBt + reach);
      reachBall = track.last.clone();
      reachVel = track.velocityAt(track.end - 0.03);
      const dir = heading(reachVel) ?? approach ?? v3(0, 0, 1);
      const across = v3(-dir.z, 0, dir.x);
      const pace = Math.hypot(reachVel.x, reachVel.z);
      // Off the hands or the shin: most of the pace gone, popping up and away to one side.
      const spill = V.add(V.add(V.mul(dir, Math.min(pace * 0.16, 3)), V.mul(across, Random.range(-1.6, 1.6))), V.mul(V.up, f.dropped ? 0.8 : 1.5));
      track.addBallistic(reachBall, spill, track.end, Math.max(0.25, f.collectTime - reach));
    } else {
      track.addSim(f.ballPath, this._contactBt, this._contactBt + f.collectTime);
    }
    const collectBt = this._contactBt + f.collectTime;
    const ballAt = track.at(collectBt);
    track.add(collectBt, ballAt);
    reachBall ??= ballAt;
    reachVel ??= track.velocityAt(collectBt - 0.03);
    const stand = mv && !dive ? this._standFor(reachBall, reachVel, Conv.toUnity(mv.from), mv.endTime - mv.startTime, 0.5) : null;
    const chaseStand = fumble ? this._standFor(ballAt, V.zero, stand, 1, 0.5) : null;
    this._pickup = {
      move: mv, dive, stand, chaseStand, ballAt, reachBall, reachVel, fumble,
      reachBt: this._contactBt + reach, collectBt,
      releaseBt: Number.MAX_VALUE, arriveBt: Number.MAX_VALUE, selfReturn: false, hand: null, offset: null,
    };
    return this._pickup;
  }

  /**
   * Fraction of a fielder's run covered at tc: accelerate, cruise, then ease up into position when
   * there is time (the sim only fixes when they get there).
   */
  static moveProgress(m, tc, distance) {
    const T = m.endTime - m.startTime;
    if (T <= 0.05 || distance < 0.05) return 1;
    const t = Mathf.clamp(tc - m.startTime, 0, T);
    const a = 9, d = 8;
    let c = 1 / (2 * a) + 1 / (2 * d), decel = true;
    let disc = T * T - 4 * c * distance;
    if (disc < 0) { c = 1 / (2 * a); disc = T * T - 4 * c * distance; decel = false; }
    if (disc < 0) return t / T;
    const v = (T - Math.sqrt(disc)) / (2 * c);
    const ta = v / a, td = decel ? v / d : 0, cruise = Math.max(0, T - ta - td);
    let s;
    if (t < ta) s = 0.5 * a * t * t;
    else if (t < ta + cruise) s = 0.5 * a * ta * ta + v * (t - ta);
    else { const u = t - ta - cruise; s = 0.5 * a * ta * ta + v * cruise + v * u - 0.5 * d * u * u; }
    return Mathf.clamp01(s / distance);
  }

  /** Where the keeper (striker's end) or bowler (other end) stands to take a return: just behind the stumps. */
  _receiverStand(strikersEnd) {
    return strikersEnd ? simPos(0.15 * this._batterSign, Geometry.strikerStumpsZ + 0.7) : simPos(-0.55 * this._batterSign, Geometry.bowlerStumpsZ - 0.35);
  }

  /** Where a throw from a fielder reaches the receiver's hands: chest high, on the thrower's side. */
  _throwTarget(strikersEnd, from) {
    const stand = this._receiverStand(strikersEnd), to = heading(V.sub(from, stand)) ?? V.back;
    return V.add(V.add(stand, V.mul(to, 0.38)), V.mul(V.up, 1.05));
  }

  _keeperRig() {
    const id = this._incoming?.context.keeper?.id ?? this.s.squadOf(this.s.innings.bowlingTeamId).wicketKeeperId;
    return id != null ? this._rigs.get(id) ?? null : null;
  }

  /** How one fielder gets to the ball: { from, stand, end, dive, ball, at, plan }, times from contact. */
  _takeFor(m, rig) {
    let k = this._takes.get(m);
    if (k) return k;
    const f = this._report.fielding, pk = this._pickup, c = this._contactBt;
    const from = rpos(rig), mine = m.playerId === f.fielderId && m === (pk?.move ?? this._fielderMove(f));
    const ball = mine && f.caught ? Conv.toUnity(f.collectPoint) : mine && pk ? pk.reachBall : this._track.at(c + m.endTime);
    const at = c + (mine && f.caught ? f.collectTime : m.endTime);
    const vel = this._track.velocityAt(at - 0.03);
    const gap = V.sub(flat(ball), from), far = V.magnitude(gap);
    k = { from, ball, at, vel, end: m.endTime, dive: MatchMoves.mustDive(m), stand: Conv.toUnity(m.to), plan: null, mine };
    if (k.dive) {
      k.stand = V.sub(flat(ball), V.mul(heading(gap) ?? V.back, Math.min(DIVE_FROM, far)));
      k.end = Math.max(m.startTime + 0.05, m.endTime - TakeOff);
      k.plan = planDive(rig, { ball });
    } else if (mine) {
      k.stand = f.caught ? this._standFor(ball, vel, from, m.endTime - m.startTime, 0.35) : this._standFor(ball, vel, from, m.endTime - m.startTime, 0.5);
      k.plan = planTake(rig, { ball, vel });
    }
    this._takes.set(m, k);
    return k;
  }

  /** Legs keep running under a fielder who is taking the ball on the move. */
  static onTheRun(sample, rig) {
    const k = Mathf.clamp01((rig.speed - 1.2) / 2.5);
    return k <= 0 ? sample : { ...sample, feet: mix(sample, rig.gait(), k).feet, brace: null };
  }

  _animateAfter() {
    const f = this._report.fielding;
    if (f != null && this._contactBt < Number.MAX_VALUE && this._bt >= this._contactBt) {
      const tc = this._bt - this._contactBt;
      if (tc > 0.45 && this.director.mode === CamMode.Delivery && (f.boundary > 0 || (f.ballPath.length > 0 && V.distance(this._track.last, simPos(0, 8)) > 14)))
        this.director.follow();

      for (const m of f.moves) {
        const rig = this._rigs.get(m.playerId);
        if (rig && tc >= m.startTime) this._animateMove(m, rig, tc);
      }

      if (f.boundary > 0 && this._boundaryMarkAt && this._bt >= (this._boundaryMarkAt.t ?? this._contactBt + f.boundaryTime) && !this._boundaryMark.visible) {
        this._boundaryMark.position.set(this._boundaryMarkAt.x, 0, this._boundaryMarkAt.z);
        this._boundaryMark.visible = true;
      }

      const fielder = this._rigs.get(f.fielderId ?? "");
      if (!f.caught && f.boundary === 0 && fielder) {
        const receiver = f.throwToStrikersEnd ? this._keeperRig() : this._rigOf(this._ballBowler.id);
        if (this._pickup) this._animatePickup(fielder, this._pickup, f, receiver !== fielder);
        if (receiver != null && receiver !== fielder && tc > 0.15) this._animateReceiver(receiver, fielder, f);
      } else if (f.caught && fielder && this._bt > this._contactBt + f.collectTime + (fielder.current === Anim.Dive ? 1.05 : 0.6)) {
        if (fielder.current === Anim.Gather || fielder.current === Anim.Dive) { fielder.recentre(); fielder.celebrate(); }
        this._rigOf(this._ballBowler.id).celebrate();
      }
    }

    this._animateRunning();
  }

  /** A fielder's run to the ball and, for the one who gets there, the catch or the dive. */
  _animateMove(m, rig, tc) {
    const f = this._report.fielding, pk = this._pickup, bt = this._bt;
    const k = this._takeFor(m, rig);
    if (k.done) return;
    const t = bt - k.at;
    if (k.dive) {
      if (t > (k.mine && !f.caught ? 0.12 : 1.1)) {
        // Off the ground: a throw from the knees, or back up.
        k.done = true;
        if (!f.caught) { rig.recentre(); rig.idle(); }
        return;
      }
    } else if (k.mine && t > (pk?.fumble ? 0.15 : 0.6)) { k.done = true; return; }

    const p = MatchMoves.moveProgress({ startTime: m.startTime, endTime: k.end }, tc, V.distance(k.from, k.stand));
    rig.root.position.copy(V.lerp(k.from, k.stand, p));
    const travel = V.sub(k.stand, k.from), toBall = V.sub(this._ball.position, rig.root.position);
    // Short moves are made side on, watching the ball; longer ones at a sprint, turning in at the end.
    const near = V.magnitude(travel) < 2.6 || (!k.dive && (k.end - tc < 0.3 || p > 0.97));
    if (t < 0 || !k.mine) rig.face(near ? (k.dive || V.magnitude(flat(toBall)) > 1 ? toBall : V.neg(k.vel)) : travel, near ? 14 : 10);
    if (k.dive && t > -TakeOff) rig.play(Anim.Dive, () => k.plan(t), k, 0.1);
    else if (k.mine && k.plan && !k.dive && t > -Shape && (f.caught || pk)) rig.play(Anim.Gather, () => MatchMoves.onTheRun(this._withThrow(k.plan(t), pk), rig), k, 0.15);
  }

  /** Blends a take into the throw that follows it. */
  _withThrow(sample, pk) {
    if (!pk || pk.fumble || pk.releaseBt === Number.MAX_VALUE) return sample;
    return mix(sample, throwBody(this._bt - pk.releaseBt), ease(this._bt, pk.collectBt + 0.02, pk.collectBt + 0.17));
  }

  /** After the ball is in hand (twice for a fumble, with a chase in between): turn and throw. */
  _animatePickup(fielder, pk, f, throwing) {
    const bt = this._bt, dive = pk.dive;
    if (pk.fumble && bt > pk.reachBt + 0.15) {
      const k = MatchMoves.moveProgress({ startTime: pk.reachBt + 0.2, endTime: pk.collectBt - 0.05 }, bt, V.distance(pk.stand, pk.chaseStand));
      fielder.root.position.copy(V.lerp(pk.stand, pk.chaseStand, k));
      pk.second ??= planTake(fielder, { ball: pk.ballAt });
      const t = bt - pk.collectBt;
      if (t < 0) fielder.face(V.sub(pk.ballAt, rpos(fielder)), 14);
      if (t > Math.max(-Shape, pk.reachBt + 0.2 - pk.collectBt) && t < 0.6) {
        fielder.play(Anim.Gather, () => MatchMoves.onTheRun(pk.releaseBt < Number.MAX_VALUE
          ? mix(pk.second(t), throwBody(bt - pk.releaseBt), ease(t, 0.02, 0.17)) : pk.second(t), fielder), pk, 0.15);
      } else if (t <= 0 && fielder.current === Anim.Gather) fielder.idle();
    }
    if (bt < pk.collectBt) return;
    if (throwing && bt < pk.releaseBt + 0.42) {
      if (bt > pk.collectBt + 0.04) fielder.face(V.sub(this._receiverStand(f.throwToStrikersEnd), rpos(fielder)), 16);
      if (dive ? bt > pk.collectBt + 0.12 : bt > pk.collectBt + 0.3) {
        fielder.play(Anim.Throw, () => throwBody(bt - pk.releaseBt, dive ? 0.9 : 0), dive ? this : pk, dive ? 0.2 : 0.1);
      }
    } else if (bt > pk.collectBt + 0.6 && (fielder.current === Anim.Throw || fielder.current === Anim.Gather)) {
      if (throwing) fielder.idle(); else fielder.ready();
    }
  }

  /** The receiver hurries over the stumps in time to take the return. */
  _animateReceiver(receiver, fielder, f) {
    if (!f.throwToStrikersEnd) {
      if (!this._bowlerReceiving && receiver.current === Anim.Bowl) return;
      this._bowlerReceiving = true;
    }
    const stand = this._receiverStand(f.throwToStrikersEnd), at = rpos(receiver);
    const left = this._throwArriveBt - this._bt - 0.15, dist = V.distance(at, stand);
    const speed = Mathf.clamp(left > 0.05 ? dist / left : 40, 4.5, 40);
    receiver.root.position.copy(V.moveTowards(at, stand, speed * this._frameDt));
    receiver.face(dist > 2.5 ? V.sub(stand, at) : V.sub(rpos(fielder), stand));
    const pk = this._pickup, t = pk && pk.arriveBt < Number.MAX_VALUE ? this._bt - pk.arriveBt : -9;
    if (t > -Shape) {
      pk.receive ??= planTake(receiver, { ball: this._track.last, vel: this._track.velocityAt(pk.arriveBt - 0.03) });
      receiver.play(Anim.Gather, () => MatchMoves.onTheRun(pk.receive(t), receiver), pk.receive, 0.15);
      if (t >= 0) this._heldBy = receiver;
    } else if (dist < 0.05 && receiver.current !== Anim.Ready) receiver.ready();
  }

  // ---- The ball in the hand ----------------------------------------------------------------

  /** After the players are posed: a held ball sits in the fingers of whoever has it. */
  _holdBall() {
    if (!this._ball) return;
    const b = this._bowl;
    if (b && this._incoming == null && (this.phase === Phase.PreBall || this.phase === Phase.RunUp || this.phase === Phase.Remote)) {
      this._ball.visible = true;
      this._ball.position.copy(b.rig.palm(b.left));
      return;
    }
    if (this._incoming != null) this._trail.emitting = this._heldBy == null;
    if (this._heldBy && this.phase !== Phase.Replay) this._ball.position.copy(this._heldBy.palm());
    const pk = this._pickup;
    if (pk && this._heldBy) pk.hand = this._ball.position.clone();
  }
}
