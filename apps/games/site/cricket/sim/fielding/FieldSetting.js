import { Geometry } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { Vec3 } from "../core/Vec3.js";
import { Handedness } from "../model/Enums.js";
import { DetMath } from "../core/DetMath.js";

/** A named fielding position in the batter's frame (angle in degrees, distance from the striker's stumps). */
export class NamedPosition {
  constructor(id, name, angleDeg, distance) {
    this.id = id;
    this.name = name;
    this.angleDeg = angleDeg;
    this.distance = distance;
  }
}

const ALL_POSITIONS = Object.freeze([
  new NamedPosition("slip1", "First slip", 168, 19),
  new NamedPosition("slip2", "Second slip", 162, 20),
  new NamedPosition("slip3", "Third slip", 156, 21),
  new NamedPosition("slipspin", "Slip (close, for spin)", 160, 4.5),
  new NamedPosition("gully", "Gully", 132, 18),
  new NamedPosition("sillypoint", "Silly point", 85, 6),
  new NamedPosition("point", "Point", 95, 24),
  new NamedPosition("backpoint", "Backward point", 112, 23),
  new NamedPosition("cover", "Cover", 62, 26),
  new NamedPosition("extracover", "Extra cover", 45, 27),
  new NamedPosition("shortcover", "Short cover", 55, 14),
  new NamedPosition("midoff", "Mid-off", 14, 25),
  new NamedPosition("midon", "Mid-on", -14, 25),
  new NamedPosition("midwicket", "Midwicket", -58, 25),
  new NamedPosition("shortmidwicket", "Short midwicket", -55, 14),
  new NamedPosition("squareleg", "Square leg", -88, 24),
  new NamedPosition("backsquare", "Backward square leg", -115, 24),
  new NamedPosition("shortleg", "Short leg", -95, 6),
  new NamedPosition("legslip", "Leg slip", -165, 17),
  new NamedPosition("shortfine", "Short fine leg", -145, 22),
  new NamedPosition("fineleg", "Fine leg", -160, 60),
  new NamedPosition("thirdman", "Third man", 142, 62),
  new NamedPosition("deeppoint", "Deep point", 98, 64),
  new NamedPosition("deepcover", "Deep cover", 55, 66),
  new NamedPosition("deepextracover", "Deep extra cover", 38, 67),
  new NamedPosition("longoff", "Long-off", 12, 68),
  new NamedPosition("longon", "Long-on", -12, 68),
  new NamedPosition("cowcorner", "Cow corner", -40, 67),
  new NamedPosition("deepmidwicket", "Deep midwicket", -60, 66),
  new NamedPosition("deepsquare", "Deep square leg", -88, 64),
  new NamedPosition("deepbacksquare", "Deep backward square", -125, 63),
  new NamedPosition("deepfine", "Deep fine leg", -165, 64),
]);

const BY_ID = new Map(ALL_POSITIONS.map((p) => [p.id, p]));

export class FieldPositions {
  static all = ALL_POSITIONS;

  static get(id) {
    const p = BY_ID.get(id);
    if (!p) throw new Error(`Unknown fielding position '${id}'.`);
    return p;
  }

  static toWorld(angleDeg, distance, batter) {
    const sign = batter === Handedness.Right ? 1 : -1;
    const th = (angleDeg * Math.PI) / 180;
    return new Vec3(DetMath.sin(th) * distance * sign, 0, Geometry.strikerStumpsZ - DetMath.cos(th) * distance);
  }

  /** Returns { angleDeg, distance } in the batter's frame. */
  static fromWorld(p, batter) {
    const sign = batter === Handedness.Right ? 1 : -1;
    const dx = p.x * sign;
    const dz = Geometry.strikerStumpsZ - p.z;
    return { angleDeg: (DetMath.atan2(dx, dz) * 180) / Math.PI, distance: Math.sqrt(dx * dx + dz * dz) };
  }

  /** The nearest named position, for labelling a dragged fielder. */
  static nearest(world, batter) {
    let best = null;
    let bestDist = Number.MAX_VALUE;
    for (const p of ALL_POSITIONS) {
      const d = Vec3.distance(world, FieldPositions.toWorld(p.angleDeg, p.distance, batter));
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }
}

export class FielderSpot {
  constructor(angleDeg = 0, distance = 0, playerId = "") {
    this.playerId = playerId;
    /** Batter-frame placement so the field flips automatically for left-handers. */
    this.angleDeg = angleDeg;
    this.distance = distance;
  }

  world(batter) { return FieldPositions.toWorld(this.angleDeg, this.distance, batter); }

  clone() { return new FielderSpot(this.angleDeg, this.distance, this.playerId); }

  static fromJSON(o) { return new FielderSpot(o.angleDeg ?? 0, o.distance ?? 0, o.playerId ?? ""); }
}

/** Nine outfield/close fielders. The bowler and wicketkeeper are placed separately. */
export class FieldSetting {
  constructor(init = {}) {
    this.name = "Custom";
    /** @type {FielderSpot[]} */
    this.spots = [];
    this.keeperStandingUp = false;
    assignInit(this, init);
    this.spots = this.spots.map((s) => (s instanceof FielderSpot ? s : FielderSpot.fromJSON(s)));
  }

  static fromNamed(name, keeperUp, ...ids) {
    return new FieldSetting({
      name,
      keeperStandingUp: keeperUp,
      spots: ids.map((id) => {
        const p = FieldPositions.get(id);
        return new FielderSpot(p.angleDeg, p.distance);
      }),
    });
  }

  clone() {
    return new FieldSetting({
      name: this.name,
      keeperStandingUp: this.keeperStandingUp,
      spots: this.spots.map((s) => s.clone()),
    });
  }

  static fromJSON(o) { return new FieldSetting(o); }
}

export class FieldPresets {
  static paceAttacking() {
    return FieldSetting.fromNamed("Attacking (pace)", false,
      "slip1", "slip2", "slip3", "gully", "point", "cover", "midoff", "midon", "fineleg");
  }

  static paceBalanced() {
    return FieldSetting.fromNamed("Balanced (pace)", false,
      "slip1", "gully", "point", "cover", "midoff", "midon", "midwicket", "squareleg", "fineleg");
  }

  static powerplayT20() {
    return FieldSetting.fromNamed("Powerplay", false,
      "slip1", "point", "cover", "midoff", "midon", "midwicket", "squareleg", "thirdman", "fineleg");
  }

  static deathOvers() {
    return FieldSetting.fromNamed("Death overs", false,
      "point", "shortcover", "deepcover", "longoff", "longon", "deepmidwicket", "deepsquare", "backpoint", "shortfine");
  }

  static spinAttacking() {
    return FieldSetting.fromNamed("Attacking (spin)", true,
      "slipspin", "sillypoint", "shortleg", "point", "cover", "midoff", "midon", "midwicket", "deepsquare");
  }

  static spinDefensive() {
    return FieldSetting.fromNamed("Defensive (spin)", true,
      "point", "cover", "longoff", "longon", "deepmidwicket", "midwicket", "squareleg", "shortfine", "deepcover");
  }

  static all() {
    return [
      FieldPresets.paceAttacking(), FieldPresets.paceBalanced(), FieldPresets.powerplayT20(),
      FieldPresets.deathOvers(), FieldPresets.spinAttacking(), FieldPresets.spinDefensive(),
    ];
  }
}

export class FieldValidator {
  /** The 30-yard circle: two semicircles around each set of stumps joined by straight lines. */
  static isInsideCircle(p) {
    const z = clamp(p.z, Geometry.bowlerStumpsZ, Geometry.strikerStumpsZ);
    const dx = p.x;
    const dz = p.z - z;
    return dx * dx + dz * dz <= Geometry.innerCircleRadius * Geometry.innerCircleRadius;
  }

  /** Returns a list of human-readable issues (empty when legal). */
  static validate(field, batter, maxOutsideCircle, limitedOvers) {
    const issues = [];
    if (field.spots.length !== 9) issues.push(`Field has ${field.spots.length} fielders; it needs 9 plus bowler and keeper.`);

    const outside = field.spots.filter((s) => !FieldValidator.isInsideCircle(s.world(batter))).length;
    if (limitedOvers && outside > maxOutsideCircle) {
      issues.push(`${outside} fielders outside the circle; the limit is ${maxOutsideCircle}.`);
    }

    if (limitedOvers) {
      const inside = field.spots.length - outside;
      if (inside < 4) issues.push("At least 4 fielders (plus bowler and keeper) must be inside the circle.");
    }

    const legSide = field.spots.filter((s) => s.angleDeg < 0).length;
    if (legSide > 5) issues.push(`${legSide} fielders on the leg side; the limit is 5.`);

    const behindSquareLeg = field.spots.filter((s) => s.angleDeg < -90).length;
    if (behindSquareLeg > 2) issues.push(`${behindSquareLeg} fielders behind square on the leg side; the limit is 2.`);

    return issues;
  }
}
