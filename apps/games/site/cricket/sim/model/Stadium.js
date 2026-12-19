import { makeEnum } from "../core/Enum.js";
import { assignInit } from "../core/MathUtil.js";
import { PitchType } from "./Enums.js";

export const Roof = makeEnum("Open", "Partial", "Covered");

export class Stadium {
  constructor(init = {}) {
    this.id = "";
    this.name = "";
    this.city = "";
    this.country = "";
    this.capacity = 30000;
    this.boundaryStraight = 70;
    this.boundarySquare = 65;
    this.defaultPitch = PitchType.Balanced;
    this.altitudeM = 0;
    this.humidity = 0.5;
    this.floodlights = true;
    this.roof = Roof.Open;

    /** Visual kit selection for the modular stadium builder. */
    this.standStyle = "bowl";
    this.primaryColor = "#1E3A5F";
    this.seatColor = "#2E6DB4";
    this.tiers = 2;
    assignInit(this, init);
  }

  get averageBoundary() { return (this.boundaryStraight + this.boundarySquare) / 2; }

  static fromJSON(o) { return new Stadium(o); }
}
