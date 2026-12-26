// Online two-player matches (mixed into MatchController). Each device controls its own team and
// applies the opponent's decisions from the room log at the matching point of the ball:
//   toss  — the toss winner's call          over  — bowler and field for a new over
//   field — a field change between balls    bowl  — a delivery          shot — the batter's response, with
//                                                                             any runs they called
// The bowler bowls on their device, then waits; the batter's device plays that delivery in real time
// and sends the shot back, and the bowler's device plays the same ball through with it.
// Entries are rounded on the way out and the sender applies the decoded copy too, so both devices
// feed the deterministic sim exactly the same numbers.

import { SessionState } from "../../sim/play/MatchSession.js";
import { BowlingIntent } from "../../sim/bowling/DeliveryPlanner.js";
import { ShotIntent } from "../../sim/batting/ShotCatalog.js";
import { FieldSetting, FielderSpot } from "../../sim/fielding/FieldSetting.js";
import { Phase } from "./MatchController.js";

const r4 = (v) => Math.round(v * 1e4) / 1e4;
const r2 = (v) => Math.round(v * 100) / 100;

export const Wire = {
  bowl: {
    encode: (b) => [b.delivery, b.side, b.crease, r4(b.targetX), r4(b.targetZ), r4(b.effort), r4(b.variation), r4(b.releaseError), b.sledge ? 1 : 0],
    decode: (a) => new BowlingIntent({
      delivery: a[0], side: a[1], crease: a[2], targetX: a[3], targetZ: a[4], effort: a[5], variation: a[6], releaseError: a[7], sledge: a[8] === 1,
    }),
  },
  shot: {
    encode: (s) => [s.command, r2(s.directionDeg), s.lofted ? 1 : 0, s.footwork, r4(s.power), s.swingTime == null ? null : r4(s.swingTime), s.explicit ?? null, s.sledge ? 1 : 0],
    decode: (a) => new ShotIntent({
      command: a[0], directionDeg: a[1], lofted: a[2] === 1, footwork: a[3], power: a[4], swingTime: a[5], explicit: a[6], sledge: a[7] === 1,
    }),
  },
  /** Running calls, or null when the batters judged the runs themselves. */
  runs: {
    encode: (calls) => calls?.map((c) => [c.t, c.back ? 1 : 0]) ?? null,
    decode: (a) => a?.map(([t, back]) => ({ t, back: back === 1 })) ?? null,
  },
  field: {
    encode: (f) => [f.name, f.keeperStandingUp ? 1 : 0, f.spots.flatMap((s) => [r2(s.angleDeg), r2(s.distance)])],
    decode: (a) => {
      const spots = [];
      for (let i = 0; i + 1 < a[2].length; i += 2) spots.push(new FielderSpot(a[2][i], a[2][i + 1]));
      return new FieldSetting({ name: a[0], keeperStandingUp: a[1] === 1, spots });
    },
  },
};

/** Round trip through the wire format: what the other device will see. */
const wired = (kind, v) => Wire[kind].decode(Wire[kind].encode(v));

export class MatchOnline {
  get online() { return this.cfg?.online ?? null; }

  _initOnline() {
    /** The opponent's entries not yet applied, oldest first. */
    this._remote = [];
    /** My delivery, sent and waiting for the batter's shot. */
    this._pendingBowl = null;
    /** The opponent's delivery that I'm about to face. */
    this._remoteBowl = null;
    /** The opponent's shot to my delivery. */
    this._remoteShot = null;
    /** The runs they called on it, or null. */
    this._remoteRuns = null;
    this.netWarning = "";
  }

  /** Replays the decisions already in the room (after a reload), then follows the opponent live. */
  _beginOnline() {
    const net = this.online;
    const m = net.state.match;
    this.tossWinnerId = m.tossWinner;
    this.tossCalled = true;
    const log = net.takeBacklog();
    const last = log.length - 1;
    for (let i = 0; i < log.length; i++) {
      const e = log[i];
      // A delivery with no shot yet is still in play: I face it live, or I wait for the batter.
      if (e.k === "bowl" && i === last) {
        if (e.by === net.me) this._pendingBowl = Wire.bowl.decode(e.d);
        else this._remote.push(e);
        break;
      }
      this._applyQuiet(e);
    }
    net.onEntries = (entries) => this._remote.push(...entries);
    this._pendingEvents.length = 0;

    const S = this.s;
    switch (S.state) {
      case SessionState.AwaitingToss: break;
      case SessionState.InningsBreak: this._enterInningsBreak(); break;
      case SessionState.Finished: this._enterFinished(); break;
      case SessionState.AwaitingBowler: this._afterToss(); break;
      default: this._flushEvents(); this._prepareBall(); break;
    }
  }

  /** Applies an entry to the sim only (catching up). */
  _applyQuiet(e) {
    const S = this.s;
    if (S.state === SessionState.InningsBreak) S.continueAfterBreak();
    if (S.state === SessionState.Finished) return;
    switch (e.k) {
      case "toss": S.toss(this.tossWinnerId, !!e.d.bat); break;
      case "over": S.startOver(e.d.bowler); S.setField(Wire.field.decode(e.d.field)); break;
      case "field": S.setField(Wire.field.decode(e.d)); break;
      case "bowl": S.bowl(Wire.bowl.decode(e.d)); break;
      case "shot": S.playShot(Wire.shot.decode(e.d.intent), { runs: Wire.runs.decode(e.d.runs) }); break;
    }
  }

  _peekRemote(kind) {
    const e = this._remote[0];
    return e && e.k === kind ? e : null;
  }

  _checksum() {
    return this.s.match.inningsList.map((i) => `${i.runs}/${i.wickets}/${i.legalBalls}`).join(",");
  }

  // ---- Hooks called by the controller ---------------------------------------------------------

  _onlineToss() {
    const e = this._peekRemote("toss");
    if (!e) return;
    this._remote.shift();
    this.s.toss(this.tossWinnerId, !!e.d.bat);
    this._afterToss();
  }

  /** The opponent picks the bowler for their over. Returns true once it's applied. */
  _onlineAwaitOver() {
    const e = this._peekRemote("over");
    if (!e) return false;
    this._remote.shift();
    this.startOver(e.d.bowler, Wire.field.decode(e.d.field));
    return true;
  }

  /** I picked the bowler: tell the batter, with the field I'm using. */
  _onlineSendOver() {
    const field = wired("field", this.s.field);
    this.s.setField(field);
    this.online.send("over", { bowler: this.s.bowler.id, field: Wire.field.encode(field) });
  }

  _onlineSendField(field) {
    const f = wired("field", field);
    this.online.send("field", Wire.field.encode(f));
    return f;
  }

  /** Batter's side of PreBall: apply field changes, then start the run-up when the delivery arrives. */
  _onlineAwaitDelivery() {
    while (this._peekRemote("field")) {
      this.s.setField(Wire.field.decode(this._remote.shift().d));
      this._placeForBall();
    }
    const e = this._peekRemote("bowl");
    if (!e) return;
    this._remote.shift();
    this._remoteBowl = Wire.bowl.decode(e.d);
    this._placeForBall();
    this.startRunUp();
  }

  /** Bowler released: send the delivery and wait for the shot. */
  _onlineSendDelivery() {
    this._pendingBowl = wired("bowl", this.bowling.build(this._runUpDur));
    this.online.send("bowl", Wire.bowl.encode(this._pendingBowl));
  }

  _onlineSendShot(intent) {
    const shot = wired("shot", intent);
    return { shot, send: (calls) => this.online.send("shot", { intent: Wire.shot.encode(shot), runs: Wire.runs.encode(calls), sum: this._checksum() }) };
  }

  /** Bowler waiting: play the ball through once the batter's shot arrives. */
  _stepRemote() {
    const e = this._peekRemote("shot");
    if (!e) return;
    this._remote.shift();
    this._remoteShot = Wire.shot.decode(e.d.intent);
    this._remoteRuns = Wire.runs.decode(e.d.runs);
    this._release();
    if (e.d.sum && e.d.sum !== this._checksum()) {
      console.warn("Online match out of step", e.d.sum, this._checksum());
      this.netWarning = `Out of step: ${this.online.opponentName}'s screen has ${e.d.sum.split(",").pop().split("/").slice(0, 2).join("/")}.`;
    } else if (e.d.sum) this.netWarning = "";
  }

  _resetOnlineBall() {
    this._pendingBowl = null;
    this._remoteBowl = null;
    this._remoteShot = null;
    this._remoteRuns = null;
  }

  /** One line for the HUD: who we're waiting on, or a connection problem. */
  get netStatus() {
    const net = this.online;
    if (!net) return "";
    const who = net.opponentName;
    if (net.gone || (net.room && net.room.players.length < 2)) return `${who} has left the match.`;
    const opp = net.opponent;
    const away = opp && !opp.online ? ` ${who} seems to be offline.` : "";
    const S = this.s;
    let wait = "";
    if (this.phase === Phase.Toss && this.tossWinnerId !== this.cfg.userTeamId) wait = `${who} won the toss and is deciding`;
    else if (this.phase === Phase.PreOver && S.state === SessionState.AwaitingBowler && !this.userControlsBowling) wait = `${who} is choosing a bowler`;
    else if (this.phase === Phase.PreBall && this.userBattingNow && !this._remoteBowl) wait = `${who} is setting up the delivery`;
    else if (this.phase === Phase.Remote) wait = `Waiting for ${who} to play it`;
    const text = (wait ? `${wait}…` : "") + away + (this.netWarning ? ` ${this.netWarning}` : "");
    return text.trim();
  }
}
