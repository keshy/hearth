import { makeEnum, nameOf } from "../core/Enum.js";
import { Geometry } from "../core/Geometry.js";
import { assignInit, clamp, idiv, toMap } from "../core/MathUtil.js";
import { SimRandom, seedMix } from "../core/SimRandom.js";
import { BattingAI, BattingSituation } from "../ai/BattingAI.js";
import { BowlingAI } from "../ai/BowlingAI.js";
import { AssistLevel } from "../batting/ShotResolver.js";
import { BatterForm, BowlerSpell, FormModifiers } from "../batting/BatterForm.js";
import { EventBus, MatchEvent, MatchEventKind } from "../events/MatchEvents.js";
import { RunningPolicy } from "../fielding/FieldingSim.js";
import { BallCondition, ContactQuality, ExtraType, MatchFormat } from "../model/Enums.js";
import { PitchConditions } from "../physics/PitchConditions.js";
import { FormatRules } from "../rules/FormatRules.js";
import { Match, MatchSide } from "../rules/Match.js";
import { PitchEnd, UmpireCrew } from "../rules/UmpireCrew.js";
import { DeliveryContext, DeliverySimulator } from "./DeliverySimulator.js";
import { SledgePenaltyRuns, SledgeResult, Sledging } from "./Sledging.js";

export class MatchSetup {
  constructor(init = {}) {
    this.rules = FormatRules.T20();
    /** @type {import("../model/Roster.js").Team} */
    this.home = null;
    /** @type {import("../model/Roster.js").Team} */
    this.away = null;
    /** @type {import("../model/Roster.js").MatchSquad} */
    this.homeSquad = null;
    /** @type {import("../model/Roster.js").MatchSquad} */
    this.awaySquad = null;
    /** @type {Map<string, import("../model/Roster.js").Player>} (a plain object keyed by id is converted) */
    this.players = new Map();
    this.pitch = new PitchConditions();
    this.boundaryRadius = Geometry.defaultBoundaryRadius;
    this.userTeamId = null;
    this.assist = AssistLevel.Pro;
    /** Computer-controlled sides sometimes sledge. */
    this.aiSledging = true;
    /** C# ulong: number or BigInt. */
    this.seed = 12345;
    assignInit(this, init);
    this.players = toMap(this.players);
  }
}

export const SessionState = makeEnum("AwaitingToss", "AwaitingBowler", "AwaitingDelivery", "AwaitingShot", "InningsBreak", "Finished", "AwaitingRuns");

/** Runs a match ball by ball. User-controlled actions are passed in; everything else uses the AI. */
export class MatchSession {
  /** @param {MatchSetup} setup */
  constructor(setup) {
    if (!(setup instanceof MatchSetup)) setup = new MatchSetup(setup);
    this.setup = setup;
    this.match = new Match(setup.rules,
      new MatchSide({ teamId: setup.home.id, name: setup.home.name, battingOrder: setup.homeSquad.playingXI }),
      new MatchSide({ teamId: setup.away.id, name: setup.away.name, battingOrder: setup.awaySquad.playingXI }));
    this.events = new EventBus();
    this.umpires = new UmpireCrew();

    this._state = SessionState.AwaitingToss;
    /** @type {import("../fielding/FieldSetting.js").FieldSetting|null} */
    this._field = null;
    /** @type {import("./DeliverySimulator.js").IncomingDelivery|null} */
    this._pending = null;
    /** @type {import("./DeliverySimulator.js").DeliveryReport|null} */
    this._lastReport = null;

    this._rng = new SimRandom(setup.seed);
    this._deliveryCounter = 0;
    this._bouncersThisOver = 0;
    /** @type {Map<string, import("../fielding/FieldSetting.js").FieldSetting>} */
    this._userFields = new Map();
    /** Batter states for the current innings, by player id. @type {Map<string, BatterForm>} */
    this._forms = new Map();
    /** Bowlers' spells for the current innings, by player id. @type {Map<string, BowlerSpell>} */
    this._spells = new Map();
    /** @type {FormModifiers|null} the striker's modifiers for the delivery in flight */
    this._pendingForm = null;
    this._sledging = new Sledging();
    this._sledgeRng = new SimRandom(seedMix(setup.seed, 0x51ED6E, 7));
    this._pendingPenalty = 0;
    this._answerBack = false;
  }

  /** Whether the fielding side (or the batting side) still has its word this over. */
  canSledge(fielding) {
    const inn = this.innings;
    if (inn == null || inn.isComplete) return false;
    return this._sledging.canSledge(fielding ? inn.bowlingTeamId : inn.battingTeamId, inn.currentOver);
  }

  /** Whether the umpires have already warned that side this innings. */
  sledgeWarned(fielding) {
    const inn = this.innings;
    return inn != null && this._sledging.warned(fielding ? inn.bowlingTeamId : inn.battingTeamId);
  }

  /** The current bowler's state from the batters' sledging, or null. */
  bowlerRiled(playerId) { return this._sledging.bowlerState(playerId); }

  /** Whether a computer side fancies a word this ball. */
  _aiSledges(fielding, ctx) {
    if (!this.setup.aiSledging || !this.canSledge(fielding)) return false;
    const inn = this.innings;
    const team = fielding ? inn.bowlingTeamId : inn.battingTeamId;
    if (this._sledging.warned(team) && this._sledging.heat(team) > 0.5) return false;
    const form = this.formOf(ctx.striker.id);
    const last = this._lastReport;
    const hitForFour = last != null && last.outcome.boundary > 0 && last.incoming?.context?.bowler?.id === ctx.bowler.id;
    let p;
    if (fielding) {
      p = 0.02;
      if (form && form.settled > 0.7 && form.confidence > 0.6) p += 0.05;
      if (form && form.balls < 3) p += 0.03;
      if (hitForFour) p += 0.06;
    } else {
      p = 0.006 + (hitForFour ? 0.04 * ctx.striker.batting.aggression / 100 : 0);
    }
    if (this._sledging.heat(team) > 1.2) p *= 0.3;
    return this._sledgeRng.chance(p);
  }

  _publishSledge(res, fielding) {
    const inn = this.innings;
    const o = res.outcome;
    const team = fielding ? inn.bowlingTeamId : inn.battingTeamId;
    const ids = fielding ? { bowlerId: o.fromId, batterId: o.toId } : { bowlerId: o.toId, batterId: o.fromId };
    this.events.publish(new MatchEvent(MatchEventKind.Sledge, { innings: inn, ...ids, sledge: o, teamId: team }));
    if (res.warning) this.events.publish(new MatchEvent(MatchEventKind.UmpireWarning, { innings: inn, ...ids, teamId: team }));
  }

  /** The batter's state this innings (created on first use). */
  formOf(playerId) {
    if (playerId == null) return null;
    let f = this._forms.get(playerId);
    if (!f) {
      const p = this.p(playerId);
      if (!p) return null;
      f = new BatterForm(p, this.setup.seed, this.setup.rules.format);
      this._forms.set(playerId, f);
    }
    return f;
  }

  get strikerForm() { return this.formOf(this.innings?.striker.playerId); }

  /** 0 = fresh, 1 = spent. */
  bowlerFatigue(playerId) {
    const spell = this._spells.get(playerId);
    const p = this.p(playerId);
    return spell && p ? spell.fatigue(p) : 0;
  }

  /** How tired the bowler would be if they bowled the next over. */
  _nextOverFatigue(playerId) {
    const spell = this._spells.get(playerId);
    const p = this.p(playerId);
    if (!spell || !p) return 0;
    const probe = new BowlerSpell();
    probe.lastOver = spell.lastOver;
    probe.spell = spell.spell;
    probe.startOver(this.innings.currentOver);
    return probe.fatigue(p);
  }

  /** Overs in the bowler's current spell. */
  spellOvers(playerId) { return this._spells.get(playerId)?.spell ?? 0; }

  get state() { return this._state; }
  get field() { return this._field; }
  get pending() { return this._pending; }
  get lastReport() { return this._lastReport; }

  get innings() { return this.match.current; }
  /** Player by id, or null. */
  p(id) { return id != null ? this.setup.players.get(id) ?? null : null; }
  teamById(id) { return id === this.setup.home.id ? this.setup.home : this.setup.away; }
  squadOf(teamId) { return teamId === this.setup.home.id ? this.setup.homeSquad : this.setup.awaySquad; }
  /** Playing XI as Player objects, in batting order (C# XI). */
  xi(teamId) { return this.squadOf(teamId).playingXI.map((id) => this.p(id)); }

  get striker() { return this.p(this.innings?.striker.playerId); }
  get nonStriker() { return this.p(this.innings?.nonStriker.playerId); }
  get bowler() { return this.p(this.innings?.currentBowlerId); }
  get userBatting() { return this.innings != null && this.innings.battingTeamId === this.setup.userTeamId; }
  get userBowling() { return this.innings != null && this.innings.bowlingTeamId === this.setup.userTeamId; }

  get ballCondition() {
    if (this.innings == null) return BallCondition.New;
    let overs = this.innings.currentOver;
    if (this.setup.rules.newBallAfterOvers > 0) overs %= this.setup.rules.newBallAfterOvers;
    if (this.setup.rules.format === MatchFormat.ODI) overs = idiv(overs, 2); // one new ball from each end
    return overs < 12 ? BallCondition.New : overs < 35 ? BallCondition.Worn : BallCondition.Old;
  }

  toss(winnerTeamId, electToBat) {
    if (this._state !== SessionState.AwaitingToss) throw new Error("Toss already done.");
    this.match.toss(winnerTeamId, electToBat);
    this.events.publish(new MatchEvent(MatchEventKind.MatchStart, { innings: this.innings }));
    this._beginInnings();
  }

  /** Simulated toss: random winner, AI picks based on format. */
  autoToss() {
    const winner = this._rng.chance(0.5) ? this.setup.home.id : this.setup.away.id;
    this.toss(winner, this.setup.rules.format === MatchFormat.Test || this._rng.chance(0.4));
  }

  setUserField(bowlerId, field) { this._userFields.set(bowlerId, field.clone()); }

  /** Bowler choices that are legal for the next over. */
  availableBowlers() {
    const inn = this.innings;
    const keeperId = this.squadOf(inn.bowlingTeamId).wicketKeeperId;
    return this.xi(inn.bowlingTeamId).filter((p) => p.canBowl && p.id !== keeperId && inn.canBowlNextOver(p.id) == null);
  }

  startOver(bowlerId = null) {
    if (this._state !== SessionState.AwaitingBowler) throw new Error(`Not ready for a new over (${nameOf(SessionState, this._state)}).`);
    const phase = BowlingAI.phase(this.innings);
    const bowler = bowlerId != null
      ? this.p(bowlerId)
      : BowlingAI.pickBowler(this.innings, this.xi(this.innings.bowlingTeamId), phase, this.setup.pitch, (id) => this._nextOverFatigue(id));
    this.innings.startOver(bowler.id);
    this._bouncersThisOver = 0;
    let spell = this._spells.get(bowler.id);
    if (!spell) this._spells.set(bowler.id, spell = new BowlerSpell());
    spell.startOver(this.innings.currentOver);

    const userField = this.userBowling ? this._userFields.get(bowler.id) : undefined;
    this._field = userField ? userField.clone() : BowlingAI.pickField(phase, bowler, this.setup.rules.format);
    this._assignFielders();

    this.events.publish(new MatchEvent(MatchEventKind.OverStart, { innings: this.innings, bowlerId: bowler.id, value: this.innings.currentOver }));
    this._state = SessionState.AwaitingDelivery;
  }

  setField(field) {
    this._field = field.clone();
    this._assignFielders();
  }

  /** @returns {DeliveryContext} */
  buildContext() {
    const inn = this.innings;
    const bowlingSquad = this.squadOf(inn.bowlingTeamId);
    const xi = this.xi(inn.bowlingTeamId);
    const keeper = this.p(bowlingSquad.wicketKeeperId) ?? xi[xi.length - 1];
    const fielders = this._field.spots.map((s) => this.p(s.playerId)).filter((p) => p != null);

    return new DeliveryContext({
      bowler: this.bowler,
      striker: this.striker,
      nonStriker: this.nonStriker,
      keeper,
      fielders,
      field: this._field,
      pitch: this.setup.pitch,
      ball: this.ballCondition,
      rules: this.setup.rules,
      freeHit: inn.freeHitNext,
      bouncersThisOver: this._bouncersThisOver,
      boundaryRadius: this.setup.boundaryRadius,
      assist: this.setup.assist,
      running: this.setup.rules.isLimitedOvers ? RunningPolicy.normal : RunningPolicy.cautious,
      bowlerFatigue: this.bowlerFatigue(this.innings.currentBowlerId),
      bowlerNeedle: this._sledging.bowlerState(this.innings.currentBowlerId)?.needle ?? 0,
      bowlerFire: this._sledging.bowlerState(this.innings.currentBowlerId)?.fire ?? 0,
      seed: seedMix(this.setup.seed, 1000003, ++this._deliveryCounter),
    });
  }

  /** Phase 1: bowl. Pass null to let the AI choose the delivery. */
  bowl(intent = null) {
    if (this._state !== SessionState.AwaitingDelivery) throw new Error(`Not ready to bowl (${nameOf(SessionState, this._state)}).`);
    const ctx = this.buildContext();
    const inn = this.innings;
    if ((intent != null ? !!intent.sledge : this._aiSledges(true, ctx)) && this.canSledge(true)) {
      const res = this._sledging.bowlerSledges(inn.bowlingTeamId, inn.currentOver, ctx.bowler, ctx.striker, this.formOf(ctx.striker.id), this._sledgeRng);
      if (res.outcome.result === SledgeResult.Penalty) this._pendingPenalty += SledgePenaltyRuns;
      this._publishSledge(res, true);
    }
    intent ??= BowlingAI.choose(ctx.bowler, ctx.striker.battingHand, BowlingAI.phase(this.innings), ctx.ball, this._rng,
      this.strikerForm, ctx.maxBouncersPerOver - ctx.bouncersThisOver);
    this._pending = DeliverySimulator.bowl(ctx, intent);
    this.events.publish(new MatchEvent(MatchEventKind.DeliveryBowled, { innings: this.innings, bowlerId: ctx.bowler.id, batterId: ctx.striker.id }));
    this._state = SessionState.AwaitingShot;
    return this._pending;
  }

  /**
   * Phase 2: the batter's response. Pass null to let the AI bat.
   * manualRuns: the player calls the running, so a ball that stays in the field waits in AwaitingRuns
   * for finishRuns. runs: calls already made (an online opponent's), settled straight away.
   */
  playShot(intent = null, { manualRuns = false, runs = null } = {}) {
    if (this._state !== SessionState.AwaitingShot) throw new Error(`No delivery in flight (${nameOf(SessionState, this._state)}).`);
    const situation = new BattingSituation({ intent: this._battingIntent(), test: this.setup.rules.format === MatchFormat.Test });
    const pending = this._pending;
    const form = this.formOf(pending.context.striker.id);
    const mods = form ? form.modifiers(pending) : FormModifiers.neutral;
    mods.lapse = this._rng.chance(mods.lapseChance);
    this._pendingForm = mods;
    const human = intent != null;
    const answerBack = human ? !!intent.sledge : this._aiSledges(false, pending.context);
    intent ??= BattingAI.choose(pending, pending.context.striker, situation, this._rng, mods);

    const report = DeliverySimulator.resolve(pending, intent, { human, form: mods, manualRuns: human && (manualRuns || runs != null) });
    report.form = mods;
    this._lastReport = report;
    this._answerBack = answerBack;
    if (report.fielding?.awaitingRuns) {
      if (runs == null) { this._state = SessionState.AwaitingRuns; return report; }
      DeliverySimulator.finishRuns(report, runs);
    }
    return this._completeBall(report);
  }

  /** Phase 3, when the player runs: settles their calls ({ t, back } from contact) and scores the ball. */
  finishRuns(calls) {
    if (this._state !== SessionState.AwaitingRuns) throw new Error(`No runs to settle (${nameOf(SessionState, this._state)}).`);
    return this._completeBall(DeliverySimulator.finishRuns(this._lastReport, calls));
  }

  /** Scores a resolved delivery and moves the match on. */
  _completeBall(report) {
    const pending = this._pending;
    const form = this.formOf(pending.context.striker.id);
    form?.afterBall(report, report.form);
    this._sledging.afterDelivery(pending.context.bowler.id);
    if (report.wasBouncer) this._bouncersThisOver++;

    const inn = this.innings;
    const strikerBefore = inn.striker;
    const strikerRunsBefore = strikerBefore.runs;
    const bowlerCard = inn.bowlerCard(pending.context.bowler.id);
    const bowlerWicketsBefore = bowlerCard.wickets;
    const canAnswer = this._answerBack && this.canSledge(false);
    const overOfBall = inn.currentOver;

    const result = inn.apply(report.outcome);
    this._publishBallEvents(report, result, strikerBefore, strikerRunsBefore, bowlerWicketsBefore);
    if (this._pendingPenalty > 0 && !inn.isComplete) {
      inn.awardPenalty(this._pendingPenalty);
      this.events.publish(new MatchEvent(MatchEventKind.PenaltyRuns, { innings: inn, value: this._pendingPenalty, teamId: inn.battingTeamId }));
    }
    this._pendingPenalty = 0;
    if (canAnswer && !inn.isComplete && !result.wicketFell) {
      const res = this._sledging.batterSledges(inn.battingTeamId, overOfBall, pending.context.striker, pending.context.bowler, form, this._sledgeRng);
      this._publishSledge(res, false);
    }

    this._pending = null;
    const rules = this.setup.rules;
    if (!rules.isLimitedOvers && this.match.oversBowled >= rules.oversPerDay * rules.days) {
      this.match.endForTime();
      this.events.publish(new MatchEvent(MatchEventKind.InningsEnd, { innings: this.innings }));
      this._finish();
    } else if (this.innings.isComplete) this._endInnings();
    else this._state = result.overCompleted ? SessionState.AwaitingBowler : SessionState.AwaitingDelivery;
    return report;
  }

  /** Simulates one full ball with the AI on both sides (also used for fast-forward). Returns null if nothing to play. */
  simulateBall() {
    if (this._state === SessionState.InningsBreak) this.continueAfterBreak();
    if (this._state === SessionState.AwaitingBowler) this.startOver();
    if (this._state !== SessionState.AwaitingDelivery) return null;
    this.bowl();
    return this.playShot();
  }

  continueAfterBreak(enforceFollowOn = false) {
    if (this._state !== SessionState.InningsBreak) return;
    this.match.advance(enforceFollowOn);
    if (this.match.isOver) this._finish();
    else this._beginInnings();
  }

  declare() {
    this.innings.declare();
    this._endInnings();
  }

  _battingIntent() {
    const inn = this.innings;
    const rules = this.setup.rules;
    if (!rules.isLimitedOvers) return 0.2 + 0.02 * Math.max(0, inn.wickets - 7);
    const phase = inn.legalBalls / (rules.oversPerInnings * rules.ballsPerOver);
    const t20 = rules.format === MatchFormat.T20;
    let intent = t20 ? 0.5 + 0.4 * phase : 0.32 + 0.45 * phase * phase;
    const required = inn.runsRequired;
    const remaining = inn.ballsRemaining;
    if (required != null && remaining != null && remaining > 0) {
      const rrr = (required * 6) / remaining;
      intent += clamp((rrr - 8) * 0.06, -0.2, 0.4);
    }
    intent -= inn.wickets * 0.02;
    return clamp(intent, 0.1, 1);
  }

  _assignFielders() {
    const inn = this.innings;
    const squad = this.squadOf(inn.bowlingTeamId);
    const pool = squad.playingXI.filter((id) => id !== inn.currentBowlerId && id !== squad.wicketKeeperId);
    const spots = this._field.spots;
    for (let i = 0; i < spots.length; i++) spots[i].playerId = i < pool.length ? pool[i] : "";
  }

  _beginInnings() {
    this._bouncersThisOver = 0;
    this._forms = new Map();
    this._spells = new Map();
    this._sledging = new Sledging();
    this._pendingPenalty = 0;
    this.umpires.firstOverFrom = this.match.inningsList.length % 2 === 1 ? PitchEnd.Pavilion : PitchEnd.Far;
    const inn = this.innings;
    this.events.publish(new MatchEvent(MatchEventKind.InningsStart, { innings: inn }));
    this.events.publish(new MatchEvent(MatchEventKind.NewBatter, { innings: inn, batterId: inn.striker.playerId }));
    this.events.publish(new MatchEvent(MatchEventKind.NewBatter, { innings: inn, batterId: inn.nonStriker.playerId }));
    if (this.setup.rules.format === MatchFormat.Test) this.setup.pitch.wear = clamp((this.match.day - 1) / 4, 0, 1);
    this._state = SessionState.AwaitingBowler;
  }

  _endInnings() {
    this.events.publish(new MatchEvent(MatchEventKind.InningsEnd, { innings: this.innings }));
    this._state = SessionState.InningsBreak;
    if (this.match.inningsList.length >= this.setup.rules.inningsPerSide * 2 || this._isChaseDecided()) {
      this.match.advance();
      if (this.match.isOver) this._finish();
    }
  }

  _isChaseDecided() { return this.setup.rules.inningsPerSide === 1 && this.match.inningsList.length === 2; }

  _finish() {
    this._state = SessionState.Finished;
    this.events.publish(new MatchEvent(MatchEventKind.MatchEnd, { innings: this.innings, text: this.match.result.summary }));
  }

  _publishBallEvents(report, result, strikerBefore, strikerRunsBefore, bowlerWicketsBefore) {
    const o = report.outcome;
    const inn = this.innings;
    const batter = result.strikerId;
    const bowler = result.bowlerId;
    const ev = this.events;
    const E = (k) => new MatchEvent(k, { report, ball: result, innings: inn, batterId: batter, bowlerId: bowler });

    if (o.extra === ExtraType.NoBall) ev.publish(E(MatchEventKind.NoBall));
    if (o.extra === ExtraType.Wide) ev.publish(E(MatchEventKind.Wide));

    if (result.wicketFell) {
      const d = o.dismissal;
      const w = E(MatchEventKind.Wicket);
      w.dismissal = d.type;
      w.batterId = d.batterOutId;
      w.fielderId = d.fielderId;
      ev.publish(w);
    } else if (o.boundary === 6) ev.publish(E(MatchEventKind.Six));
    else if (o.boundary === 4) ev.publish(E(MatchEventKind.Four));
    else if (o.runsRun > 0) {
      const r = E(MatchEventKind.Runs);
      r.value = o.runsRun;
      ev.publish(r);
    } else {
      if (report.fielding != null && report.fielding.dropped) {
        const dropped = E(MatchEventKind.Dropped);
        dropped.fielderId = report.fielding.fielderId;
        ev.publish(dropped);
      } else if (report.nearMissStumps) ev.publish(E(MatchEventKind.NearMiss));
      else if (report.beaten && !report.hitPad) ev.publish(E(MatchEventKind.Beaten));
      else if (o.isLegal) ev.publish(E(MatchEventKind.Dot));
    }

    if (!result.wicketFell && report.fielding != null && report.shot.contact === ContactQuality.TopEdge &&
      !report.fielding.dropped && o.boundary === 0) {
      ev.publish(E(MatchEventKind.EdgeSafe));
    }

    if ((strikerRunsBefore < 50 && strikerBefore.runs >= 50) || (strikerRunsBefore < 100 && strikerBefore.runs >= 100)) {
      ev.publish(new MatchEvent(MatchEventKind.Milestone, {
        innings: inn, batterId: strikerBefore.playerId, value: strikerBefore.runs >= 100 ? 100 : 50,
      }));
    }

    const bowlerCard = inn.bowlerCard(bowler);
    if (bowlerWicketsBefore < 5 && bowlerCard.wickets >= 5) {
      ev.publish(new MatchEvent(MatchEventKind.BowlerMilestone, { innings: inn, bowlerId: bowler, value: 5 }));
    }

    if (result.incomingBatterId != null) {
      ev.publish(new MatchEvent(MatchEventKind.NewBatter, { innings: inn, batterId: result.incomingBatterId }));
    }

    if (inn.freeHitNext && !inn.isComplete) {
      ev.publish(new MatchEvent(MatchEventKind.FreeHit, { innings: inn, batterId: inn.striker.playerId }));
    }

    if (result.overCompleted) {
      if (result.maiden) ev.publish(new MatchEvent(MatchEventKind.Maiden, { innings: inn, bowlerId: bowler }));
      ev.publish(new MatchEvent(MatchEventKind.OverComplete, { innings: inn, bowlerId: bowler }));
    }
  }
}
