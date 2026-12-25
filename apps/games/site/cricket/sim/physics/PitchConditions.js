import { assignInit, clamp } from "../core/MathUtil.js";
import { PitchType } from "../model/Enums.js";
import { DetMath } from "../core/DetMath.js";

/** Surface and atmosphere. Wear goes 0 (fresh) to 1 (day-5 dustbowl). */
export class PitchConditions {
  constructor(init = {}) {
    this.type = PitchType.Balanced;
    this.wear = 0;
    this.humidity = 0.5;
    this.overcast = 0.3;
    this.altitudeM = 0;
    assignInit(this, init);
  }

  /** Vertical coefficient of restitution (bounce/carry). */
  get restitution() {
    let base;
    switch (this.type) {
      case PitchType.Green: base = 0.58; break;
      case PitchType.Flat: base = 0.52; break;
      case PitchType.Dusty: base = 0.46; break;
      case PitchType.Cracked: base = 0.50; break;
      default: base = 0.53;
    }
    return base - 0.06 * this.wear;
  }

  /** Fraction of horizontal speed lost at the bounce. */
  get speedLoss() {
    let base;
    switch (this.type) {
      case PitchType.Green: base = 0.10; break;
      case PitchType.Flat: base = 0.08; break;
      case PitchType.Dusty: base = 0.16; break;
      case PitchType.Cracked: base = 0.13; break;
      default: base = 0.11;
    }
    return base + 0.05 * this.wear;
  }

  /** How much the surface lets spin bite (0–1). */
  get grip() {
    let base;
    switch (this.type) {
      case PitchType.Dusty: base = 0.75; break;
      case PitchType.Cracked: base = 0.6; break;
      case PitchType.Green: base = 0.33; break;
      case PitchType.Flat: base = 0.38; break;
      default: base = 0.48;
    }
    return clamp(base + 0.35 * this.wear, 0, 1);
  }

  /** Lateral movement off the seam (0–1). */
  get seamMovement() {
    let base;
    switch (this.type) {
      case PitchType.Green: base = 0.8; break;
      case PitchType.Cracked: base = 0.6; break;
      case PitchType.Flat: base = 0.28; break;
      case PitchType.Dusty: base = 0.3; break;
      default: base = 0.4;
    }
    return clamp(base + 0.2 * this.overcast, 0, 1);
  }

  /** Unevenness of bounce (variable bounce from cracks/wear). */
  get variability() { return (this.type === PitchType.Cracked ? 0.5 : 0.1) + 0.4 * this.wear; }

  /** Atmospheric swing multiplier (humidity and cloud help conventional swing). */
  get swingAssist() { return 0.7 + 0.4 * this.humidity + 0.3 * this.overcast; }

  get airDensity() { return 1.225 * DetMath.exp(-this.altitudeM / 8500); }

  clone() { return new PitchConditions(this); }

  static fromJSON(o) { return new PitchConditions(o); }
}
