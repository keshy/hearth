import { Mathf, V, v3, Q } from "../core/Unity.js";
import { Engine, Time } from "../core/Engine.js";
import { makeEnum } from "../../sim/core/Enum.js";
import { DeliveryCamera } from "../core/GameSettings.js";

export const CamMode = makeEnum("Delivery", "Follow", "Focus", "FieldTop", "FieldGround", "Orbit", "Replay");

/**
 * Broadcast-style camera. Before and during the delivery it uses the selected delivery camera;
 * after contact it cuts between fixed elevated positions around the ground (like TV) and pans and
 * zooms to keep the ball and the chasing fielder in shot.
 */
export class CameraDirector {
  constructor() {
    this.mode = CamMode.Delivery;
    this.delivery = DeliveryCamera.Broadcast;
    this.boundaryRadius = 68;

    this._pos = v3(0, 6.2, -28);
    this._look = v3(0, 0.9, 5.2);
    this._fov = 30;
    this._followCam = -1;
    this._lastCut = 0;
    this._focus = v3();
    this._focusDist = 12;
    this._orbitAngle = 0;

    /** () => Vector3 */
    this.ball = null;
    /** () => Vector3 */
    this.interest = null;
    /** () => Vector3[] | null, points to keep in shot with the ball (the creases while runs are being called). */
    this.keepInShot = null;
    /** () => { pos, look, fov }, the camera for the replay on now. */
    this.replayShot = null;

    this._unsub = null;
  }

  /** Starts driving the camera every frame (LateUpdate). */
  attach() {
    if (this._unsub) return this;
    this._unsub = Engine.onLateUpdate(() => this.lateUpdate());
    return this;
  }

  detach() {
    this._unsub?.();
    this._unsub = null;
  }

  setDelivery(d, snap = true) {
    this.delivery = d;
    this.mode = CamMode.Delivery;
    if (snap) this.snap();
  }

  follow() {
    if (this.mode === CamMode.Follow) return;
    this.mode = CamMode.Follow;
    this._followCam = -1;
  }

  focusOn(point, distance = 10) {
    this.mode = CamMode.Focus;
    this._focus = point.clone();
    this._focusDist = distance;
  }

  snap() {
    const t = this._target();
    this._pos = t.pos;
    this._look = t.look;
    this._fov = t.fov;
    this._apply();
  }

  lateUpdate() {
    if (!Engine.camera) return;
    const t = this._target();
    const k = 1 - Math.exp(-(this.mode === CamMode.Follow ? 7 : 5) * Time.unscaledDeltaTime);
    const kp = this.mode === CamMode.Follow ? 1 : k;
    this._pos = V.lerp(this._pos, t.pos, kp);
    this._look = V.lerp(this._look, t.look, k);
    this._fov = Mathf.lerp(this._fov, t.fov, k);
    this._apply();
  }

  _apply() {
    const dir = V.sub(this._look, this._pos);
    if (V.sqrMagnitude(dir) > 1e-4) {
      const up = Math.abs(V.normalized(dir).y) > 0.95 ? V.forward : V.up;
      Engine.placeCameraRot(this._pos, Q.lookRotation(dir, up), this._fov);
    } else {
      Engine.placeCamera(this._pos, V.add(this._pos, V.forward), this._fov);
    }
  }

  _target() {
    let pos, look, fov;
    switch (this.mode) {
      case CamMode.Follow:
        return this._followTarget();
      case CamMode.Focus:
        pos = V.add(this._focus, v3(0, 3.5, -this._focusDist));
        if (this._focus.z < 0) pos = V.add(this._focus, v3(0, 3.5, this._focusDist));
        look = V.add(this._focus, V.mul(V.up, 1.1));
        fov = 30;
        return { pos, look, fov };
      case CamMode.FieldTop: {
        // The fov is vertical, so a portrait screen needs the camera higher to fit the ground's width.
        const aspect = window.innerWidth / Math.max(1, window.innerHeight);
        return { pos: v3(0, this.boundaryRadius * 2.3 * Math.max(1, 1 / aspect), 6), look: v3(0, 0, 6.5), fov: 52 };
      }
      case CamMode.FieldGround:
        return { pos: v3(0, 1.8, -16), look: v3(0, 1.2, 10), fov: 70 };
      case CamMode.Orbit: {
        this._orbitAngle += Time.unscaledDeltaTime * 4;
        const a = this._orbitAngle * Mathf.Deg2Rad;
        // Inside the rope: the stands start just beyond the boundary.
        const r = this.boundaryRadius * 0.8;
        return { pos: v3(Math.sin(a) * r, 16, Math.cos(a) * r), look: v3(0, 0, 0), fov: 55 };
      }
      case CamMode.Replay:
        if (this.replayShot) return this.replayShot();
        pos = v3(-9, 1.4, 9.6);
        look = v3(0, 0.8, 9.4);
        fov = 34;
        if (this.ball) look = V.lerp(look, this.ball(), 0.5);
        return { pos, look, fov };
    }
    return CameraDirector.deliveryTarget(this.delivery);
  }

  static deliveryTarget(d) {
    switch (d) {
      case DeliveryCamera.LowBroadcast: return { pos: v3(0, 2.7, -19), look: v3(0, 1.0, 6.5), fov: 32 };
      case DeliveryCamera.BatterEye: return { pos: v3(-0.1, 1.7, 11.6), look: v3(0, 1.0, -8), fov: 52 };
      case DeliveryCamera.BowlerEye: return { pos: v3(0.7, 2.1, -13.5), look: v3(0, 0.7, 8), fov: 44 };
      case DeliveryCamera.SideOn: return { pos: v3(36, 5, 1), look: v3(0, 1, 1), fov: 34 };
      default: return { pos: v3(0, 6.2, -28), look: v3(0, 0.9, 5.2), fov: 26 };
    }
  }

  _followCamPosition(i) {
    const r = this.boundaryRadius + 26;
    switch (i) {
      case 0: return v3(0, 26, -r); // behind the bowler
      case 1: return v3(0, 26, r); // behind the keeper
      case 2: return v3(r, 22, 0); // square, screen-right side
      default: return v3(-r, 22, 0); // square, screen-left side
    }
  }

  /** From pos, a shot with every point in it on any screen shape. */
  static fitPoints(pos, points) {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    const lo = v3(Infinity, Infinity, Infinity), hi = v3(-Infinity, -Infinity, -Infinity);
    for (const p of points) { lo.min(p); hi.max(p); }
    const look = V.lerp(lo, hi, 0.5);
    const fwd = V.normalized(V.sub(look, pos)), right = V.normalized(V.cross(V.up, fwd)), up = V.cross(fwd, right);
    let half = 0;
    for (const p of points) {
      const d = V.sub(p, pos), z = Math.max(1, V.dot(d, fwd));
      half = Math.max(half, Math.abs(V.dot(d, up)) / z, Math.abs(V.dot(d, right)) / z / aspect);
    }
    return { pos, look, fov: Mathf.clamp(2 * Math.atan(half * 1.25) * Mathf.Rad2Deg, 14, 62) };
  }

  _followTarget() {
    const ball = this.ball ? this.ball() : V.zero;
    const interest = this.interest ? this.interest() : ball;
    const ground = v3(ball.x, 0, ball.z);

    // Pick the fixed camera most behind the ball's travel, with hysteresis between cuts.
    let best = 0;
    let bestScore = -Number.MAX_VALUE;
    for (let i = 0; i < 4; i++) {
      const cp = this._followCamPosition(i);
      let score = -V.dot(V.normalized(v3(cp.x, 0, cp.z)), V.normalized(ground)) * Math.min(V.magnitude(ground), 30);
      if (i === 0) score += 6;
      if (i === this._followCam) score += 8;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    if (this._followCam < 0 || (best !== this._followCam && Time.unscaledTime - this._lastCut > 1.2)) {
      this._followCam = best;
      this._lastCut = Time.unscaledTime;
    }

    const pos = this._followCamPosition(this._followCam);
    const keep = this.keepInShot?.();
    if (keep) return CameraDirector.fitPoints(pos, [ground, ...keep]);
    const look = V.lerp(ball, interest, 0.35);
    const spread = V.distance(v3(ball.x, 0, ball.z), v3(interest.x, 0, interest.z));
    const dist = V.distance(pos, look);
    const fov = Mathf.clamp(2 * Math.atan((spread * 0.6 + 14) / dist) * Mathf.Rad2Deg, 10, 55);
    return { pos, look, fov };
  }
}
