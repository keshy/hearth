import { makeEnum } from "./Enum.js";

/** Field and equipment dimensions in metres (Laws of Cricket). */
export class Geometry {
  static pitchLength = 20.12;
  static halfPitch = 20.12 / 2;
  static pitchWidth = 3.05;
  static creaseToStumps = 1.22;
  static returnCreaseHalfWidth = 1.32;

  /** Z of the striker's stumps (the batting end). */
  static strikerStumpsZ = Geometry.halfPitch;
  static bowlerStumpsZ = -Geometry.halfPitch;
  static strikerPoppingZ = Geometry.strikerStumpsZ - Geometry.creaseToStumps;
  static bowlerPoppingZ = Geometry.bowlerStumpsZ + Geometry.creaseToStumps;
  /** Normal batting guard, with X expressed in the batter's frame. */
  static strikerGuardX = -0.32;
  static strikerGuardZ = Geometry.strikerPoppingZ + 0.3;

  static stumpHeight = 0.711;
  static stumpsHalfWidth = 0.1143;
  static ballRadius = 0.036;
  static ballMass = 0.156;

  /** Distance from the pitch centre to the inner 30-yard circle. */
  static innerCircleRadius = 27.43;

  static defaultBoundaryRadius = 68;

  /** Distance of the bounce point from the striker's stumps, used for length bands. */
  static lengthFromStumps(bounceZ) {
    return Geometry.strikerStumpsZ - bounceZ;
  }

  /** Wide guideline for limited-overs cricket (about 0.89 m from middle stump). */
  static wideLineX = 0.89;
}

export const LengthBand = makeEnum("FullToss", "Yorker", "Full", "Good", "Short", "Bouncer");

export const LineBand = makeEnum("WideLeg", "Leg", "Stumps", "Off", "WideOff");

export class Bands {
  static length(bounceZ, bounced = true) {
    if (!bounced) return LengthBand.FullToss;
    const d = Geometry.lengthFromStumps(bounceZ);
    if (d < 1.6) return LengthBand.Yorker;
    if (d < 4.5) return LengthBand.Full;
    if (d < 7.0) return LengthBand.Good;
    if (d < 9.5) return LengthBand.Short;
    return LengthBand.Bouncer;
  }

  /** X at the stumps, in the batter's frame (+ is off side). */
  static line(xAtStumps) {
    if (xAtStumps > 0.6) return LineBand.WideOff;
    if (xAtStumps > Geometry.stumpsHalfWidth + Geometry.ballRadius) return LineBand.Off;
    if (xAtStumps >= -(Geometry.stumpsHalfWidth + Geometry.ballRadius)) return LineBand.Stumps;
    if (xAtStumps > -0.6) return LineBand.Leg;
    return LineBand.WideLeg;
  }
}
