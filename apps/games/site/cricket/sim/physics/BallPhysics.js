import { Geometry } from "../core/Geometry.js";
import { assignInit, clamp } from "../core/MathUtil.js";
import { Vec3 } from "../core/Vec3.js";
import { DetMath } from "../core/DetMath.js";

/** Ball position/velocity/spin at a moment. C# struct: use clone() before mutating a copy. */
export class BallState {
  constructor(init = {}) {
    this.position = Vec3.zero;
    this.velocity = Vec3.zero;
    /** Angular velocity (rad/s). Drives Magnus drift/dip and turn off the pitch. */
    this.spin = Vec3.zero;
    this.time = 0;
    this.bounces = 0;
    assignInit(this, init);
  }

  clone() {
    const c = new BallState();
    c.position = this.position;
    c.velocity = this.velocity;
    c.spin = this.spin;
    c.time = this.time;
    c.bounces = this.bounces;
    return c;
  }
}

/** Aerodynamic behaviour set at release; stays constant through the flight. C# struct. */
export class FlightModel {
  constructor(init = {}) {
    /** Lateral swing acceleration factor: sign is direction (+X), magnitude 0–1. */
    this.swing = 0;
    /** 0–1: how late the swing happens (late swing is harder to play). */
    this.swingLateness = 0;
    /** Lateral deviation off the pitch from the seam, signed, metres/second. */
    this.seamDeviation = 0;
    /** Lateral turn off the pitch from spin, signed, metres/second before grip scaling. */
    this.turn = 0;
    /** Extra vertical speed change at bounce (top spin kicks, back spin skids). */
    this.bounceKick = 0;
    assignInit(this, init);
  }

  clone() { return new FlightModel(this); }
}

export class TrajectorySample {
  constructor(position = Vec3.zero, time = 0) {
    this.position = position;
    this.time = time;
  }

  clone() { return new TrajectorySample(this.position, this.time); }
}

const CROSS_SECTION = Math.PI * Geometry.ballRadius * Geometry.ballRadius;

/** Deterministic ball integrator: gravity, quadratic drag, Magnus, swing and bounce. */
export class BallPhysics {
  static gravity = 9.81;
  static dt = 1 / 500;
  static dragCoefficient = 0.45;
  static magnusCoefficient = 1.0e-4;
  static maxSwingAccel = 5.5;

  static dragK(c) {
    return (0.5 * c.airDensity * BallPhysics.dragCoefficient * CROSS_SECTION) / Geometry.ballMass;
  }

  /** Swing efficiency by speed: conventional swing peaks around 120–130 km/h. */
  static swingEfficiency(speed) {
    const kph = speed * 3.6;
    if (kph < 60) return 0.15;
    if (kph < 120) return 0.15 + (0.85 * (kph - 60)) / 60;
    if (kph < 135) return 1;
    return Math.max(0.55, 1 - (kph - 135) / 40);
  }

  /** Advances s by one dt. Mutates s in place (C# ref). */
  static step(s, f, c, distanceAtRelease) {
    const v = s.velocity;
    const speed = v.length;
    const dt = BallPhysics.dt;

    // Inlined vector maths (hot loop): a = g - v*k*|v| + (spin x v)*magnus [+ swing].
    const k = BallPhysics.dragK(c) * speed;
    const m = BallPhysics.magnusCoefficient;
    const w = s.spin;
    let ax = -v.x * k + (w.y * v.z - w.z * v.y) * m;
    let ay = -BallPhysics.gravity - v.y * k + (w.z * v.x - w.x * v.z) * m;
    const az = -v.z * k + (w.x * v.y - w.y * v.x) * m;

    if (s.bounces === 0 && f.swing !== 0) {
      // Swing ramps up along the flight; late swing concentrates it near the batter.
      const travelled = s.position.z - (Geometry.strikerStumpsZ - distanceAtRelease);
      const progress = clamp(travelled / Math.max(distanceAtRelease, 1), 0, 1);
      const ramp = DetMath.pow(progress, 1 + 2 * f.swingLateness);
      const lateral = f.swing * BallPhysics.maxSwingAccel * BallPhysics.swingEfficiency(speed) * c.swingAssist * (0.4 + 1.2 * ramp);
      ax += lateral;
    }

    const nv = new Vec3(v.x + ax * dt, v.y + ay * dt, v.z + az * dt);
    s.velocity = nv;
    s.position = new Vec3(s.position.x + nv.x * dt, s.position.y + nv.y * dt, s.position.z + nv.z * dt);
    s.time += dt;
  }

  /** Resolves a pitch contact: restitution, speed loss, seam, turn. Mutates s (C# ref). */
  static bounce(s, f, c, rng, onPitch) {
    const variability = onPitch ? c.variability : 0.05;
    const e = (onPitch ? c.restitution : 0.35) * (1 + 0.08 * variability * rng.nextGaussian());
    const loss = onPitch ? c.speedLoss : 0.35;

    const v = s.velocity;
    const vy = -v.y * e + (onPitch ? f.bounceKick : 0);
    let vx = v.x * (1 - loss);
    const vz = v.z * (1 - loss);

    if (onPitch && s.bounces === 0) {
      vx += f.seamDeviation * c.seamMovement;
      vx += f.turn * c.grip;
    }

    s.velocity = new Vec3(vx, Math.max(vy, 0), vz);
    s.position = new Vec3(s.position.x, Geometry.ballRadius, s.position.z);
    s.spin = s.spin.mul(0.6);
    s.bounces++;
  }

  static isOnPitch(p) {
    return Math.abs(p.x) <= Geometry.pitchWidth / 2 && Math.abs(p.z) <= Geometry.halfPitch + 1.5;
  }

  /**
   * Simulates from release until the ball passes stopZ, stops, or hits the time cap.
   * Records samples (TrajectorySample[]) every sampleEvery steps when samples is an array.
   * Returns the final BallState (start is not mutated).
   */
  static simulate(start, f, c, rng, stopZ, samples = null, sampleEvery = 5, maxTime = 4, onBounce = null) {
    const s = start.clone();
    const distance = Math.abs(Geometry.strikerStumpsZ - start.position.z);
    let step = 0;
    samples?.push(new TrajectorySample(s.position, s.time));

    while (s.time < maxTime && s.position.z < stopZ) {
      BallPhysics.step(s, f, c, distance);
      if (s.position.y <= Geometry.ballRadius && s.velocity.y < 0) {
        BallPhysics.bounce(s, f, c, rng, BallPhysics.isOnPitch(s.position));
        onBounce?.(s.clone());
        samples?.push(new TrajectorySample(s.position, s.time));
      }
      if (samples != null && ++step % sampleEvery === 0) samples.push(new TrajectorySample(s.position, s.time));
      if (s.velocity.lengthSquared < 0.01) break;
    }
    return s;
  }

  /** Linear interpolation into recorded samples (used by replays and ball tracking). */
  static sampleAt(samples, t) {
    if (samples.length === 0) return Vec3.zero;
    if (t <= samples[0].time) return samples[0].position;
    for (let i = 1; i < samples.length; i++) {
      if (samples[i].time >= t) {
        const a = samples[i - 1];
        const b = samples[i];
        const span = b.time - a.time;
        return span <= 0 ? b.position : Vec3.lerp(a.position, b.position, (t - a.time) / span);
      }
    }
    return samples[samples.length - 1].position;
  }
}
