// Easy arcade keeps the driver in charge of direction. Ease off for the road
// ahead and help a committed turn follow the bend without so much correction.
import { bendPace } from "./physics.js";
import { steerToward } from "./driver.js";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const BRAKING = 4.2; // m/s², below the road tyres' limit with room left for steering

export class RoadAssist {
  constructor(track, spec) {
    this.track = track;
    this.point = {};
    this.limits = Float32Array.from(track.k, (curvature) => Math.max(5, bendPace(track, spec, curvature)));

    // Work backwards from each corner so its braking zone starts early
    // enough even after a long straight. The second lap joins the loop seam.
    const { ds, n } = track;
    for (let pass = 0; pass < (track.loop ? 2 : 1); pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const next = track.idx(i + 1);
        if (next === i) continue;
        const grade = (track.y[next] - track.y[i]) / ds;
        const deceleration = Math.max(2.7, BRAKING + 9.81 * grade);
        this.limits[i] = Math.min(this.limits[i], Math.sqrt(this.limits[next] ** 2 + 2 * deceleration * ds));
      }
    }
  }

  speedAt(s) {
    const index = s / this.track.ds;
    const i = Math.floor(index);
    const a = this.limits[this.track.idx(i)], b = this.limits[this.track.idx(i + 1)];
    return a + (b - a) * (index - i);
  }

  apply(car) {
    const { loc, in: input, speed, m } = car;
    if (car.gear < 0 || car.air || car.upside || input.hand || car.handbrakeBlend > 0.25 ||
        !Number.isFinite(loc.s) || loc.d > loc.half || m[4] < 0.65 ||
        m[2] * loc.tx + m[8] * loc.tz < 0.63 || car.vf < 0) return 0;

    // Leave a moment for brake force to build up. This cap doesn't press
    // the accelerator for the player or take away their manual brake.
    const pace = this.speedAt(loc.s + speed * 0.28);
    const headroom = pace - car.vf;
    input.gas *= clamp(0.28 + headroom * 0.46, 0, 1);
    const brake = clamp(-headroom * 0.29, 0, 0.86);
    const extraBrake = Math.max(0, brake - input.brake);
    input.brake = Math.max(input.brake, brake);

    if (speed > 4 && Math.abs(input.steer) > 0.08) {
      const look = 5 + speed * 0.37;
      const offset = clamp(loc.lat * 0.52, -loc.half * 0.47, loc.half * 0.47);
      const point = this.track.at(loc.s + look, offset, this.point);
      const turn = loc.tx * point.tz - loc.tz * point.tx;
      const matching = clamp((turn * Math.sign(input.steer) - 0.018) / 0.21, 0, 1);
      const guidance = steerToward(car, point);
      const blend = matching * clamp((Math.abs(input.steer) - 0.08) / 0.48, 0, 1) * 0.72;
      input.steer += clamp(guidance - input.steer, -0.44, 0.44) * blend;
    }
    return extraBrake;
  }
}
