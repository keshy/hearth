// Replays of wickets and boundaries (mixed into MatchController): after the umpire's signal, the ball
// is shown again in slow motion from a camera picked for what happened. Any tap or key skips it.

import { V, v3 } from "../core/Unity.js";
import { Input, TouchPhase } from "../core/Input.js";
import { Conv } from "../core/Conv.js";
import { Vec3 } from "../../sim/core/Vec3.js";
import { Geometry } from "../../sim/core/Geometry.js";
import { DismissalType } from "../../sim/model/Enums.js";
import { CamMode } from "./CameraDirector.js";
import { ReplayRecorder, fitFov, panShot } from "./Replay.js";
import { Phase } from "./MatchController.js";

const at = (x, y, z) => Conv.toUnity(new Vec3(x, y, z));
const Slow = 0.35;
/** The quick parts are hurried along so no replay outstays its welcome (seconds on screen). */
const QuickPart = 3;

export class MatchReplay {
  _initReplay() {
    this._recorder = new ReplayRecorder();
    this._replay = null;
  }

  /** Copies this frame. The clock runs on through the outcome, so the stumps and celebrations are kept. */
  _recordFrame() {
    if (!this.settings.replays || this.paused || this.fieldEditing) return;
    let t;
    if (this.phase === Phase.Flight) t = this._bt;
    else if (this.phase === Phase.Outcome && this._report != null) t = this._endBt + this._phaseTime;
    else return;
    if (this._recorder.count === 0) {
      const st = this._stadium;
      this._recorder.begin([
        this._ball, ...[...this._rigs.values(), this._umpA, this._umpB].map((r) => r.root),
        ...[st.strikerStumps, st.bowlerStumps].flatMap((s) => [...s.stumps, ...s.bails]),
      ]);
    }
    this._recorder.record(t);
  }

  /** What to show again: { from, to, slow: [[a, b]…], shot } on the ball's clock, or null for an ordinary ball. */
  _planReplay() {
    const r = this._report;
    if (!this.settings.replays || r == null || this._recorder.count < 10) return null;
    const o = r.outcome, f = r.fielding, c = this._contactBt, sign = this._batterSign;
    const sz = Geometry.strikerStumpsZ, bz = Geometry.bowlerStumpsZ;
    const ball = () => this._ball.position.clone();
    // Low behind the hitter: on the batter until the ball is hit, then where it goes.
    const hitter = at(0, 1.1, sz - 1.3);
    const chase = (width) => {
      const v = r.shot.exitVelocity, l = Math.hypot(v.x, v.z) || 1;
      return panShot(at((-v.x / l) * 15, 5, sz - 1.5 - (v.z / l) * 15), () => (this._replay.t < c + 0.08 ? hitter : ball()), width, 6);
    };
    const near = (x, y, z, look, width) => panShot(at(x, y, z), () => V.lerp(ball(), look, 0.85), width, 2.6);

    if (o.isWicket) {
      const type = o.dismissal.type;
      if (type === DismissalType.Caught && f) {
        const taken = c + f.collectTime, p = f.collectPoint;
        const behind = p.z > sz && Math.hypot(p.x, p.z - sz) < 26;
        // Edges: from the off side in front of the bat, with the cordon beyond.
        if (behind) return { from: c - 0.5, to: taken + 0.8, slow: [[c - 0.5, taken + 0.8]], shot: panShot(at(3.2 * sign, 2.2, sz - 9), ball, 5, 3) };
        return { from: c - 0.5, to: taken + 0.9, slow: [[c - 0.5, c + 0.3], [taken - 0.6, taken + 0.5]], shot: chase(9) };
      }
      if (type === DismissalType.RunOut && f) {
        const end = f.runOutAtStrikersEnd, inAt = c + f.throwArrivalTime, z = end ? sz : bz;
        // Square of the stumps, wide enough for the batter who was short.
        const ctx = r.incoming.context, rig = this._rigs.get((f.runOutStriker ? ctx.striker : ctx.nonStriker).id);
        const wicket = at(0, 0.8, z), cam = at(12 * sign, 2, z);
        const shot = () => {
          const p = rig ? v3(rig.root.position.x, 0.8, rig.root.position.z) : wicket;
          const gap = Math.min(V.distance(p, wicket), 9), look = V.lerp(wicket, p, gap / Math.max(V.distance(p, wicket), 0.1) / 2);
          return { pos: cam.clone(), look, fov: fitFov(gap + 2.6, 3, V.distance(cam, look)) };
        };
        return { from: inAt - 1.1, to: inAt + 0.6, slow: [[inAt - 1.1, inAt + 0.6]], shot };
      }
      const hit = this._incoming.timeAtCrease;
      const to = Math.min(hit + 1.1, this._recorder.end);
      return { from: hit - 0.7, to, slow: [[hit - 0.7, to]], shot: near(4.6 * sign, 1.3, sz - 5, at(0, 0.6, sz - 0.4), 3.2) };
    }
    if (o.boundary > 0 && f) {
      return { from: c - 0.6, to: c + f.boundaryTime + 0.7, slow: [[c - 0.6, c + 0.35]], shot: chase(o.boundary === 6 ? 13 : 10) };
    }
    return null;
  }

  /** Starts the replay if this ball earned one. */
  _startReplay() {
    const plan = this._planReplay();
    if (!plan) return false;
    plan.from = Math.max(plan.from, this._recorder.start);
    plan.to = Math.min(plan.to, this._recorder.end);
    if (plan.to - plan.from < 0.3) return false;
    const slow = plan.slow.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(b, plan.to) - Math.max(a, plan.from)), 0);
    plan.quick = Math.max(1, (plan.to - plan.from - slow) / QuickPart);
    plan.t = plan.from;
    plan.hold = 0;
    this._replay = plan;
    this._setPhase(Phase.Replay);
    this._recorder.apply(plan.t);
    this._trail.clear();
    this._bounceHint.visible = false;
    this.director.replayShot = plan.shot;
    this.director.mode = CamMode.Replay;
    this.director.snap();
    return true;
  }

  _stepReplay(dt) {
    const p = this._replay;
    const skip = Input.getKeyDown("Space") || Input.getKeyDown("Enter") || Input.getMouseButtonDown(0) ||
      (Input.touchCount > 0 && Input.getTouch(0).phase === TouchPhase.Began);
    const slow = p.slow.some(([a, b]) => p.t >= a && p.t < b);
    p.t = Math.min(p.to, p.t + dt * (slow ? Slow : p.quick));
    if (p.t >= p.to) p.hold += dt;
    if ((skip && this._phaseTime > 0.25) || p.hold > 0.35) this._advanceAfterBall();
  }

  /** Leaves everything as the ball ended and gives the camera back. */
  _endReplay() {
    this._replay = null;
    this._recorder.apply(this._recorder.end);
    this._ballShadow.position.set(this._ball.position.x, 0.006, this._ball.position.z);
    this.director.replayShot = null;
    this.director.setDelivery(this.settings.camera);
  }

  /** Poses the recorded frame instead of animating (called from the late update). */
  _poseReplay() {
    this._recorder.apply(this._replay.t);
    this._ballShadow.position.set(this._ball.position.x, 0.006, this._ball.position.z);
  }
}
