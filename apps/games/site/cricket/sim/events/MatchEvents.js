import { makeEnum } from "../core/Enum.js";
import { assignInit } from "../core/MathUtil.js";
import { DismissalType } from "../model/Enums.js";

export const MatchEventKind = makeEnum(
  "MatchStart",
  "InningsStart",
  "OverStart",
  "DeliveryBowled",
  "Dot",
  "Runs",
  "Four",
  "Six",
  "Wicket",
  "Wide",
  "NoBall",
  "FreeHit",
  "Dropped",
  "Beaten",
  "NearMiss",
  "EdgeSafe",
  "OverComplete",
  "Maiden",
  "Milestone",
  "BowlerMilestone",
  "PartnershipMilestone",
  "NewBatter",
  "InningsEnd",
  "MatchEnd",
  "Sledge",
  "UmpireWarning",
  "PenaltyRuns",
);

/** A sim fact the presentation (audio, crowd, commentary, cameras, HUD) can react to. */
export class MatchEvent {
  /** fields: { report, ball, innings, batterId, bowlerId, fielderId, dismissal, value, text } */
  constructor(kind, fields = {}) {
    this.kind = kind;
    /** @type {import("../play/DeliverySimulator.js").DeliveryReport|null} */
    this.report = null;
    /** @type {import("../rules/Innings.js").BallResult|null} */
    this.ball = null;
    /** @type {import("../rules/Innings.js").Innings|null} */
    this.innings = null;
    this.batterId = null;
    this.bowlerId = null;
    this.fielderId = null;
    /** DismissalType */
    this.dismissal = DismissalType.None;
    this.value = 0;
    this.text = null;
    /** @type {import("../play/Sledging.js").SledgeOutcome|null} */
    this.sledge = null;
    this.teamId = null;
    assignInit(this, fields);
  }
}

export class EventBus {
  constructor() {
    this._listeners = [];
    this._history = [];
  }

  /** Every event published so far, in order. */
  get history() { return this._history; }

  /** Adds a listener (C# `Published += fn`). Returns an unsubscribe function. */
  subscribe(fn) {
    this._listeners.push(fn);
    return () => {
      const i = this._listeners.indexOf(fn);
      if (i >= 0) this._listeners.splice(i, 1);
    };
  }

  /** Same as subscribe. */
  on(fn) { return this.subscribe(fn); }

  /** Same as subscribe (mirrors the C# event name). */
  published(fn) { return this.subscribe(fn); }

  publish(e) {
    this._history.push(e);
    for (const fn of [...this._listeners]) fn(e);
  }
}
