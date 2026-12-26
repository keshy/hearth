// The player's running between the wickets (mixed into MatchController). A shot that stays in the
// field leaves the runs open: each RUN call sets the batters off (or lines up another), GO BACK turns
// them round, and the throw coming in settles it. The sim times every run, so what the screen shows
// is what counts; online, the calls travel with the shot.

import { Mathf, V, v3 } from "../core/Unity.js";
import { Input } from "../core/Input.js";
import { Conv } from "../core/Conv.js";
import { Vec3 } from "../../sim/core/Vec3.js";
import { Geometry } from "../../sim/core/Geometry.js";
import { FieldingSim } from "../../sim/fielding/FieldingSim.js";
import { SessionState } from "../../sim/play/MatchSession.js";
import { Phase } from "./MatchController.js";

const r3 = (v) => Math.round(v * 1e3) / 1e3;
/** Seconds after contact before runs can be called, so a double tap on the shot isn't a run. */
const Settle = 0.2;
/** Seconds to spare for a run to be called safe, or worth a gamble. */
const SafeMargin = 0.45, TightMargin = -0.05;

export class MatchRunning {
  /** The batters may still be sent for runs on this ball. */
  get canCallRuns() {
    return this._runCalls != null && this._sinceContact >= Settle && this._sinceContact < this._report.fielding.throwArrivalTime;
  }

  get _sinceContact() { return this._bt - this._contactBt; }

  /** A run is lined up behind the one in progress. */
  get runQueued() {
    const legs = this._runCalls ? this._report.fielding.legs : [];
    return legs.length > 0 && legs[legs.length - 1].start > this._sinceContact;
  }

  /** A run called now could still be set out on, as far as a batter can tell. */
  get canRun() {
    if (!this.canCallRuns || this.runQueued) return false;
    const f = this._report.fielding, last = f.legs.at(-1);
    return last == null || last.end < Math.max(this._sinceContact, this._throwJudged);
  }

  /** When the throw looks like coming in: a batter can't foresee a fumble, a direct hit or a wayward one. */
  get _throwJudged() {
    const f = this._report.fielding;
    return this._sinceContact < f.collectTime ? f.cleanEstimate : f.throwEstimate;
  }

  /** The batters are between the wickets and could still turn round. */
  get canGoBack() {
    if (!this.canCallRuns) return false;
    const last = this._report.fielding.legs.at(-1);
    return last != null && !last.back && this._sinceContact < last.end;
  }

  /** "safe", "tight" or "risky" for a run called now. */
  get runOdds() {
    const m = FieldingSim.runMargin(this._report.fielding, this._sinceContact);
    return m >= SafeMargin ? "safe" : m >= TightMargin ? "tight" : "risky";
  }

  callRun() { if (this.canRun) this._call(false); }
  callBack() { if (this.canGoBack) this._call(true); }

  _call(back) {
    if (this.paused) return;
    this._runCalls.push({ t: r3(this._sinceContact), back });
    FieldingSim.run(this._report.fielding, this._runCalls);
  }

  /** Every frame while the runs are open: take calls, and settle once the throw is in. */
  _stepRunning() {
    if (Input.getKeyDown("KeyR") || Input.getKeyDown("Enter") || Input.getKeyDown("NumpadEnter")) this.callRun();
    if (Input.getKeyDown("KeyB") || Input.getKeyDown("Backspace")) this.callBack();
    if (this._sinceContact >= this._report.fielding.throwArrivalTime) this._settleRunning();
  }

  _settleRunning() {
    if (this.s.state !== SessionState.AwaitingRuns) return;
    const calls = this._runCalls;
    this.s.finishRuns(calls);
    this._runCalls = null;
    this._shotScored(calls);
    this._extendForRunning();
  }

  /** The runs being shown: the sim's own timings, or evenly paced ones for byes. */
  _legs() {
    const f = this._report?.fielding;
    if (f) return f.legs;
    const n = this._report?.outcome.runsRun ?? 0;
    if (n === 0) return [];
    return Array.from({ length: n }, (_, i) => ({ start: 0.35 + 2.8 * i, end: 0.35 + 2.8 * (i + 1), dur: 2.8, back: false, turn: 0 }));
  }

  get _runZero() { return this._contactBt < Number.MAX_VALUE ? this._contactBt : this._incoming.timeAtCrease; }

  /** Holds the ball open until the batters are home, or the run out has been seen. */
  _extendForRunning() {
    const f = this._report.fielding, legs = this._legs();
    if (this._runCalls) this._endBt = Math.max(this._endBt, this._runZero + f.throwArrivalTime + 0.6);
    if (legs.length === 0) return;
    this._endBt = Math.max(this._endBt, f?.runOut ? this._runZero + f.throwArrivalTime + 1.1 : this._runZero + legs.at(-1).end + 0.4);
  }

  get _runningNow() {
    if (this._report == null) return false;
    const legs = this._legs();
    return legs.length > 0 && this._bt >= this._runZero + legs[0].start;
  }

  /** How far across the batters are: { home, k } with k 0 at the end they set out from, 1 across. */
  _runPosition() {
    const t = this._bt - this._runZero;
    let crossed = false, k = 0, heading = 1;
    for (const leg of this._legs()) {
      if (t < leg.start) break;
      if (k >= 1) { crossed = !crossed; k = 0; }
      heading = 1;
      if (!leg.back || t < leg.turn) k = Mathf.clamp01((t - leg.start) / leg.dur);
      else {
        k = ((leg.turn - leg.start) / leg.dur) * (1 - Mathf.clamp01((t - leg.turn) / (leg.end - leg.turn)));
        heading = -1;
      }
    }
    return { crossed, k, heading };
  }

  /** The creases the camera must keep in shot while the player is calling runs. */
  _runningEnds() {
    if (this.phase !== Phase.Flight || !this.canCallRuns) return null;
    return [Geometry.strikerPoppingZ, Geometry.bowlerPoppingZ].map((z) => Conv.toUnity(new Vec3(0, 0.9, z)));
  }

  _animateRunning() {
    if (!this._runningNow) return;
    const { crossed, k, heading } = this._runPosition();
    // The batters ran using the identities they had before the sim swapped strike.
    const ctx = this._report.incoming.context;
    const zA = Geometry.strikerPoppingZ + 0.6, zB = Geometry.bowlerPoppingZ - 0.6;
    const place = (id, startsAtStriker, lane) => {
      const rig = this._rigs.get(id);
      if (!rig) return;
      const atStriker = startsAtStriker !== crossed;
      const from = atStriker ? zA : zB, to = atStriker ? zB : zA;
      const at = Conv.toUnity(new Vec3(lane, 0, Mathf.lerp(from, to, k)));
      // They set off from wherever the shot left them and drift across into their lane.
      let off = this._runFrom.get(id);
      if (!off) {
        rig.recentre();
        rig.idle();
        this._runFrom.set(id, off = { by: V.sub(rig.root.position, at), bt: this._bt });
      }
      rig.root.position.copy(V.add(at, V.mul(off.by, 1 - Mathf.smoothStep(0, 1, (this._bt - off.bt) / 0.7))));
      rig.face(v3(0, 0, (to - from) * heading));
    };
    place(ctx.striker.id, true, 1.1 * this._batterSign);
    place(ctx.nonStriker.id, false, -1.1 * this._batterSign);
  }
}
