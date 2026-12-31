import { makeEnum } from "../core/Enum.js";
import { Geometry } from "../core/Geometry.js";
import { assignInit } from "../core/MathUtil.js";
import { Handedness } from "../model/Enums.js";

export const TrackingCall = makeEnum("NotOut", "UmpiresCall", "Out");

/** Hawk-Eye-style projection used for LBW and reviews. */
export class BallTracking {
  constructor(init = {}) {
    this.pitchedX = 0;
    this.pitchedOutsideLeg = false;
    this.impactX = 0;
    this.impactOutsideOff = false;
    this.impactInLine = false;
    this.stumpsX = 0;
    this.stumpsY = 0;
    this.pitching = TrackingCall.NotOut;
    this.impact = TrackingCall.NotOut;
    this.wickets = TrackingCall.NotOut;
    assignInit(this, init);
  }
}

const STUMP_ZONE = Geometry.stumpsHalfWidth + Geometry.ballRadius;

export class Umpiring {
  /** Convert a world X into the batter's frame (+ = off side). */
  static batterX(worldX, batter) {
    return batter === Handedness.Right ? worldX : -worldX;
  }

  static hitsStumps(stumpsX, stumpsY) {
    return Math.abs(stumpsX) <= STUMP_ZONE && stumpsY <= Geometry.stumpHeight + Geometry.ballRadius && stumpsY >= 0;
  }

  /** Check the normal guard and the position reached for the shot, both in the batter's frame. */
  static isWide(batterXAtCrease, heightAtCrease, limitedOvers, stroke = null) {
    if (limitedOvers && heightAtCrease > 1.9) return true;
    const offLimit = limitedOvers ? Geometry.wideLineX : 1.35;
    const legLimit = limitedOvers ? -(STUMP_ZONE + 0.15) : -1.35;
    const reachable = (x) => (x >= legLimit && x <= offLimit) || Math.abs(x - Geometry.strikerGuardX) <= 0.24;
    if (reachable(batterXAtCrease)) return false;
    return !stroke || (limitedOvers && stroke.height > 1.9) || !reachable(stroke.x - stroke.sideStep);
  }

  static isHeadHighNoBall(heightAtCrease, bounced) {
    return !bounced && heightAtCrease > 1.05;
  }

  /**
   * Projects the delivery for an LBW. bounceX/impact/stumps are batter-frame X values;
   * offeredShot = the batter genuinely played at the ball.
   */
  static track(bounceX, bounced, impactX, stumpsX, stumpsY, offeredShot) {
    const t = new BallTracking({
      pitchedX: bounceX,
      pitchedOutsideLeg: bounced && bounceX < -STUMP_ZONE,
      impactX,
      impactOutsideOff: impactX > STUMP_ZONE,
      impactInLine: Math.abs(impactX) <= STUMP_ZONE,
      stumpsX,
      stumpsY,
    });

    t.pitching = t.pitchedOutsideLeg ? TrackingCall.NotOut : TrackingCall.Out;

    if (t.impactInLine) t.impact = Math.abs(impactX) > STUMP_ZONE - Geometry.ballRadius ? TrackingCall.UmpiresCall : TrackingCall.Out;
    else if (t.impactOutsideOff && !offeredShot) t.impact = TrackingCall.Out;
    else t.impact = TrackingCall.NotOut;

    if (!Umpiring.hitsStumps(stumpsX, stumpsY)) t.wickets = TrackingCall.NotOut;
    else {
      // Umpire's call unless at least half the ball is hitting the stumps zone.
      const clipping = Math.abs(stumpsX) > Geometry.stumpsHalfWidth || stumpsY > Geometry.stumpHeight - Geometry.ballRadius;
      t.wickets = clipping ? TrackingCall.UmpiresCall : TrackingCall.Out;
    }
    return t;
  }

  /** The on-field umpire's decision, with human error scaled by how marginal it is. */
  static onFieldLbw(t, rng, umpireSkill = 0.9) {
    if (t.pitching === TrackingCall.NotOut) return rng.chance(0.02 * (1 - umpireSkill));
    const trulyOut = t.impact !== TrackingCall.NotOut && t.wickets !== TrackingCall.NotOut;
    const marginal = t.impact === TrackingCall.UmpiresCall || t.wickets === TrackingCall.UmpiresCall;
    const errorChance = (marginal ? 0.35 : 0.06) * (1.2 - umpireSkill);
    return rng.chance(errorChance) ? !trulyOut : trulyOut;
  }

  /** DRS result for an LBW review: umpire's call keeps the on-field decision. */
  static reviewLbw(t, onFieldOut) {
    if (t.pitching === TrackingCall.NotOut || t.impact === TrackingCall.NotOut || t.wickets === TrackingCall.NotOut) return false;
    if (t.impact === TrackingCall.UmpiresCall || t.wickets === TrackingCall.UmpiresCall) return onFieldOut;
    return true;
  }
}
