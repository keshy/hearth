import { THREE, Mathf, V, v3, Q, Color, Random, transformDirection, worldPos } from "../core/Unity.js";
import { Engine, Time } from "../core/Engine.js";
import { Input, TouchPhase } from "../core/Input.js";
import { Conv } from "../core/Conv.js";
import { GameApp } from "../core/GameApp.js";
import { ControlPreset, DeliveryCamera } from "../core/GameSettings.js";
import { makeEnum } from "../../sim/core/Enum.js";
import { Vec3 } from "../../sim/core/Vec3.js";
import { Geometry, LengthBand, LineBand } from "../../sim/core/Geometry.js";
import {
  Handedness, BowlerType, MatchFormat, ShotType, Footwork, TimingGrade, ContactQuality, DismissalType, ExtraType, BowlingSide,
} from "../../sim/model/Enums.js";
import { MatchSetup, MatchSession, SessionState } from "../../sim/play/MatchSession.js";
import { PitchConditions } from "../../sim/physics/PitchConditions.js";
import { BallPhysics } from "../../sim/physics/BallPhysics.js";
import { CommentaryEngine } from "../../sim/commentary/CommentaryEngine.js";
import { CommentaryBank } from "../../sim/commentary/CommentaryBank.js";
import { MatchPreview } from "../../sim/commentary/MatchPreview.js";
import { ShotIntent, ShotCommand } from "../../sim/batting/ShotCatalog.js";
import { BowlingIntent, DeliveryPlanner } from "../../sim/bowling/DeliveryPlanner.js";
import { MatchEventKind } from "../../sim/events/MatchEvents.js";
import { PitchEnd } from "../../sim/rules/UmpireCrew.js";
import { StadiumBuilder, ROPE_RADIUS } from "../world/StadiumBuilder.js";
import { Mats } from "../world/Mats.js";
import { Rig, Anim, UmpireSignal, ShotAnim } from "../characters/Rig.js";
import { Kit, Headwear } from "../characters/Kit.js";
import { BallTrack } from "./BallTrack.js";
import { BallTrail } from "./BallTrail.js";
import { BattingInput } from "./BattingInput.js";
import { BowlingInput } from "./BowlingInput.js";
import { CamMode } from "./CameraDirector.js";
import { PracticeMode } from "./MatchConfig.js";
import { ScoreSnapshot } from "./ScoreSnapshot.js";
import { MatchField } from "./MatchField.js";
import { MatchHud, typeName } from "./MatchHud.js";
import { MatchOnline } from "./MatchOnline.js";
import { MatchRunning } from "./MatchRunning.js";
import { MatchReplay } from "./MatchReplay.js";

export const Phase = makeEnum("Toss", "PreOver", "PreBall", "RunUp", "Flight", "Outcome", "InningsBreak", "Finished", "Remote", "Preview", "Replay");

const UI_GOLD = new Color(0.98, 0.76, 0.18);
const UI_BAD = new Color(1, 0.42, 0.36);

const simPos = (x, z) => Conv.toUnity(new Vec3(x, 0, z));

/** IncomingDelivery.AtZ returns a (time, state) tuple in C#; accept either JS shape. */
/** Where a boundary ball first pitched in the outfield (sim coords), or null if it ran along the ground from the bat. */
function firstBounce(path) {
  if (path.length === 0) return null;
  const start = path[0].position;
  for (let i = 1; i < path.length; i++) {
    const p = path[i].position;
    if (p.y > Geometry.ballRadius + 0.005 || path[i - 1].position.y <= p.y) continue;
    return Math.hypot(p.x - start.x, p.z - start.z) > 25 ? p : null;
  }
  return null;
}

function atZ(inc, z) {
  const r = inc.atZ(z);
  return Array.isArray(r) ? { time: r[0], state: r[1] } : r;
}

/** MatchSession.XI(teamId) (camelCased as xi, or kept as XI). */
function xiOf(s, teamId) {
  return (s.xi ?? s.XI ?? s.xI).call(s, teamId);
}

function shotAnim(init) {
  return Object.assign(new ShotAnim(), init);
}

const rpos = (rig) => rig.root.position.clone();
const setRpos = (rig, p) => rig.root.position.copy(p);

/**
 * Presents a MatchSession ball by ball: builds the venue and players, runs the run-up,
 * plays the simulated ball path in real time, takes the user's input, then replays the fielding
 * response, umpire signals, crowd and commentary.
 */
export class MatchController {
  constructor() {
    this.cfg = null;
    this.s = null;
    this.phase = Phase.Toss;
    this.paused = false;
    this.sledgeQueued = false;
    /** The user's last sledge, shown briefly. */
    this.sledgeLine = "";
    this.sledgeLineAt = -99;
    this.sledgeTarget = "";
    this._sledgeIdx = 0;
    this.fieldEditing = false;

    this.settings = null;
    this.audio = null;
    this.voice = null;
    this.director = null;

    this.batting = new BattingInput();
    this.bowling = new BowlingInput();

    /** (MatchController) => void */
    this.onExit = null;

    this.root = null;
    this._commentary = null;
    this._stadium = null;
    this._rigs = new Map();
    this._umpA = null;
    this._umpB = null;
    this._ball = null;
    this._ballShadow = null;
    this._marker = null;
    this._bounceHint = null;
    this._aimArrow = null;
    this._trail = null;
    this._pendingEvents = [];
    this._ridingTeamId = null;
    this._unsubEvents = null;
    this._unsubUpdate = null;
    this._unsubLate = null;
    this._disposed = false;
    this._frameDt = 0;

    // Per-ball state.
    this._incoming = null;
    this._report = null;
    this._track = null;
    this._phaseTime = 0;
    this._runUpT = 0;
    this._runUpDur = 0;
    this._runUpLen = 0;
    this._bt = 0;
    this._endBt = 0;
    this._bounced = false;
    this._contactPlayed = false;
    this._stumpsBroken = false;
    this._caughtAttached = false;
    this._ballHolder = null;
    this._swingTime = -1;
    this._userIntent = null;
    /** The player's running calls while the runs are open, else null. */
    this._runCalls = null;
    this._sendShot = null;
    this._bowlerStart = v3();
    this._bowlerRelease = v3();
    this._bowlerBodyX = 0;
    this._contactBt = Number.MAX_VALUE;
    this._throwArriveBt = 0;
    this._pickup = null;
    this._bowlerReceiving = false;
    this._boundaryNote = "";
    this._boundaryMarkAt = null;
    this._plannedIntent = null;
    this._whooshed = false;
    this._ballOver = 0;
    this._recorded = false;

    // HUD state.
    this.banner = "";
    this.bannerSub = "";
    this.bannerColor = Color.white;
    this.bannerTime = 0;
    this.timingFeedback = "";
    this.thisOver = [];
    this.score = null;
    this.practiceBalls = 0;
    this.practiceRuns = 0;
    this.practiceOuts = 0;

    this.tossWinnerId = null;
    this.tossCalled = false;

    this._initField();
    this._initHud();
    this._initOnline();
    this._initReplay();
  }

  get finished() { return this.s?.state === SessionState.Finished; }

  get awaitingUserBowler() { return this.phase === Phase.PreOver && this.s.state === SessionState.AwaitingBowler && this.userControlsBowling; }
  get awaitingUserDelivery() { return this.phase === Phase.PreBall && this.userControlsBowling && !this.fieldEditing; }
  get userBattingNow() { return this.s.innings != null && this.s.userBatting && this.cfg.userTeamId != null; }
  get userControlsBowling() { return this.s.innings != null && this.s.userBowling && this.cfg.userTeamId != null; }
  get runUpProgress() { return this._runUpDur <= 0 ? 0 : Mathf.clamp01(this._runUpT / this._runUpDur); }
  get showReleaseMeter() { return this.phase === Phase.RunUp && this.userControlsBowling; }

  begin(cfg) {
    this.cfg = cfg;
    const players = cfg.players ?? GameApp.instance.roster.players;
    const setup = new MatchSetup({
      rules: cfg.rules,
      home: cfg.home,
      away: cfg.away,
      homeSquad: cfg.homeSquad,
      awaySquad: cfg.awaySquad,
      players,
      pitch: cfg.pitchConditions ? new PitchConditions(cfg.pitchConditions) : new PitchConditions({
        type: cfg.pitch,
        humidity: cfg.stadium.humidity,
        altitudeM: cfg.stadium.altitudeM,
        overcast: cfg.night ? 0.2 : 0.3,
      }),
      boundaryRadius: cfg.boundaryRadius ?? Mathf.clamp(cfg.stadium.averageBoundary, 55, 80),
      userTeamId: cfg.userTeamId,
      assist: cfg.assist ?? this.settings.assist,
      aiSledging: this.settings.sledging && !cfg.online,
      seed: cfg.seed,
    });
    this.s = new MatchSession(setup);
    this._unsubEvents = this.s.events.subscribe((e) => this._pendingEvents.push(e));
    this._commentary = new CommentaryEngine(CommentaryBank.default(), (id) => this.s.p(id), (id) => this.s.teamById(id)?.name ?? id,
      BigInt.asUintN(64, BigInt(cfg.seed) ^ 0xC0FFEEn));

    this.root = new THREE.Group();
    this.root.name = "Match";
    Engine.world.add(this.root);

    this._stadium = StadiumBuilder.build(cfg.stadium, setup.boundaryRadius, setup.pitch, cfg.night, { whiteBall: cfg.rules.format !== MatchFormat.Test });
    this.root.add(this._stadium.root);
    this.director.boundaryRadius = setup.boundaryRadius;
    this.director.ball = () => (this._ball != null ? this._ball.position.clone() : V.zero);
    this.director.interest = () => this._interestPoint();
    this.director.keepInShot = () => this._runningEnds();
    this.director.setDelivery(this.settings.camera);

    this._buildBall();
    this._buildUmpires();
    this.audio.crowdOn = true;

    this.phase = Phase.Toss;
    if (cfg.online) this._beginOnline();
    else if (cfg.practice !== PracticeMode.None) this._startPractice();
    else if (cfg.userTeamId == null) { this.s.autoToss(); this._afterToss(); }

    this._unsubUpdate = Engine.onUpdate((dt) => this._update(dt));
    this._unsubLate = Engine.onLateUpdate((dt) => this._lateUpdate(dt));
    this._buildHud();
  }

  // ---- Toss ---------------------------------------------------------------------------

  callToss(heads) {
    this.tossCalled = true;
    const coinHeads = Random.value < 0.5;
    const user = this.cfg.userTeamId;
    const other = user === this.cfg.home.id ? this.cfg.away.id : this.cfg.home.id;
    this.tossWinnerId = coinHeads === heads ? user : other;
    if (this.tossWinnerId === other) {
      const bat = this.cfg.rules.format === MatchFormat.Test || Random.value < 0.4;
      this.s.toss(other, bat);
      this._afterToss();
    }
  }

  chooseAfterToss(bat) {
    if (this.s.state !== SessionState.AwaitingToss) return;
    this.s.toss(this.cfg.userTeamId, bat);
    if (this.online) this.online.send("toss", { bat });
    this._afterToss();
  }

  _afterToss() {
    this._flushEvents();
    this._refreshScore();
    const fresh = this.s.match.inningsList.length === 1 && this.s.innings.legalBalls === 0 && this.s.innings.currentOver === 0;
    if (this.settings.matchPreview && fresh && !this.online && this.cfg.practice === PracticeMode.None && !this._previewShown) this._beginPreview();
    else this._setPhase(Phase.PreOver);
  }

  // ---- Pre-match show ---------------------------------------------------------------------

  _beginPreview() {
    this._previewShown = true;
    this.preview = MatchPreview.build({
      session: this.s, stadium: this.cfg.stadium, formatName: this._formatName(), night: !!this.cfg.night, seed: this.cfg.seed,
    });
    this.previewSlide = -1;
    this.director.mode = CamMode.Orbit;
    this._setPhase(Phase.Preview);
    this.nextPreviewSlide();
  }

  /** Moves the show on a slide; past the last one, starts the match. */
  nextPreviewSlide() {
    if (this.phase !== Phase.Preview) return;
    this.previewSlide++;
    const slide = this.preview.slides[this.previewSlide];
    if (!slide) { this.skipPreview(); return; }
    this._slideT = 0;
    this._slideIdle = 0;
    this.voice.play(slide.lines);
  }

  skipPreview() {
    if (this.phase !== Phase.Preview) return;
    this.voice.clear();
    this.preview = null;
    this.director.setDelivery(this.settings.camera);
    this._setPhase(Phase.PreOver);
  }

  _stepPreview(dt) {
    if (Input.getKeyDown("Space") || Input.getKeyDown("Enter") || Input.getKeyDown("NumpadEnter")) { this.skipPreview(); return; }
    const tapped = Input.getMouseButtonDown(0) || (Input.touchCount > 0 && Input.getTouch(0).phase === TouchPhase.Began);
    if (Input.getKeyDown("ArrowRight") || tapped) { this.nextPreviewSlide(); return; }
    this._slideT += dt;
    // Each slide lasts as long as the commentators talk over it, then a beat to take it in.
    this._slideIdle = this.voice.idle ? this._slideIdle + dt : 0;
    if ((this._slideT > 5 && this._slideIdle > 1.4) || this._slideT > 18) this.nextPreviewSlide();
  }

  _startPractice() {
    const user = this.cfg.userTeamId;
    this.s.toss(user, this.cfg.practice === PracticeMode.Batting);
    this._afterToss();
  }

  // ---- Main loop --------------------------------------------------------------------------

  _update(dt) {
    if (this.s == null || this._disposed) return;
    this._frameDt = dt;
    if (!this.paused && !this.fieldEditing) {
      try { this._step(dt); } catch (e) { this._recover(e); }
    }
    if (!Input.blocked) this._handleHotkeys();
    if (this.phase === Phase.Replay) return;
    this._stadium?.strikerStumps.tick();
    this._stadium?.bowlerStumps.tick();
  }

  _lateUpdate(dt) {
    if (this.s == null || this._disposed) return;
    this._fieldLateUpdate();
    if (this.phase === Phase.Replay) this._poseReplay();
    else {
      for (const r of this._rigs.values()) r.update(dt);
      this._umpA?.update(dt);
      this._umpB?.update(dt);
      this._recordFrame();
    }
    if (this._ball) {
      this._trail.update(this._ball.position);
      this._trail.mesh.visible = this._ball.visible;
    }
    this._scaleMarkers();
    this._drawHud();
  }

  /** Grow the pitch rings with camera distance so they stay readable from the far end. */
  _scaleMarkers() {
    const cam = Engine.camera?.position;
    if (!cam) return;
    for (const r of [this._marker, this._bounceHint, this._boundaryMark]) {
      if (!r?.visible) continue;
      const k = Mathf.clamp(cam.distanceTo(r.getWorldPosition(_tmp)) / 16, 1, 2.6);
      r.scale.set(k, 1, k);
    }
  }

  _handleHotkeys() {
    if (Input.getKeyDown("Escape") || Input.getKeyDown("KeyP")) {
      if (this.fieldEditing) this.closeFieldEditor(false);
      else this.paused = !this.paused;
    }
    if (this.paused || this.fieldEditing) return;
    if (Input.getKeyDown("KeyC")) this.cycleCamera();
    if (Input.getKeyDown("KeyH")) { this.settings.controlsCard = !this.settings.controlsCard; this.settings.save(); }
    if (Input.getKeyDown("KeyM") && this.awaitingUserDelivery) this.bowlingOptionsOpen = !this.bowlingOptionsOpen;
    if (Input.getKeyDown("KeyF") && this.canEditField) this.openFieldEditor();
    if (Input.getKeyDown("KeyG")) this.sledge();
    // A finger on the field means a touch screen, whatever the saved preset says.
    if (Input.touchCount > 0 && this.settings.controls !== ControlPreset.Touch && matchMedia("(hover: none)").matches) {
      this.settings.controls = ControlPreset.Touch;
      this.batting.preset = ControlPreset.Touch;
      this.settings.save();
    }
  }

  /** Whether the user can have a word with the opposition right now. */
  get canSledge() {
    if (!this.settings.sledging || this.sledgeQueued || this.paused || this.fieldEditing || this.s.innings == null) return false;
    if (this.awaitingUserDelivery) return this.s.canSledge(true);
    if (this.userBattingNow && this._report == null && (this.phase === Phase.PreBall || this.phase === Phase.RunUp || this.phase === Phase.Flight))
      return this.s.canSledge(false);
    return false;
  }

  /** Queues a sledge: the bowler's lands as they bowl, the batter's after the ball. */
  sledge() {
    if (!this.canSledge) return;
    this.sledgeQueued = true;
    if (this.userControlsBowling) this.bowling.sledge = true;
    const target = this.userControlsBowling ? this.s.striker : this.s.bowler;
    this.sledgeLine = `You: "${MatchController.sledgeLine(this.userControlsBowling, this._sledgeIdx++)}"`;
    this.sledgeLineAt = Time.time;
    this.sledgeTarget = target?.shortName ?? "";
  }

  static sledgeLine(bowling, i) {
    const lines = bowling
      ? ["Bring your bat next time?", "You won't last the over.", "Nice leave. Shame about the rest.", "Plenty of time for lunch, mate.", "Had a bet on you, you know. Against."]
      : ["That all you've got?", "Bowl one at the stumps, go on.", "My nan bowls quicker.", "Keep 'em coming, I'm enjoying this.", "Is that the slower ball or the quick one?"];
    return lines[i % lines.length];
  }

  cycleCamera() {
    this.settings.camera = (this.settings.camera + 1) % DeliveryCamera.names.length;
    this.settings.save();
    if (this.director.mode === CamMode.Delivery) this.director.setDelivery(this.settings.camera, false);
    else this.director.delivery = this.settings.camera;
  }

  _step(dt) {
    this._phaseTime += dt;
    // Aim before polling the swing, so a direction pressed with the shot key counts this frame.
    if (this._aimArrow != null) this._updateAim(dt);
    switch (this.phase) {
      case Phase.Toss: if (this.online) this._onlineToss(); break;
      case Phase.Preview: this._stepPreview(dt); break;
      case Phase.Remote: this._stepRemote(); break;
      case Phase.PreOver: this._stepPreOver(); break;
      case Phase.PreBall: this._stepPreBall(); break;
      case Phase.RunUp: this._stepRunUp(dt); break;
      case Phase.Flight: this._stepFlight(dt * Mathf.clamp(this.settings.deliverySpeed, 0.4, 1)); break;
      case Phase.Outcome: this._stepOutcome(); break;
      case Phase.Replay: this._stepReplay(dt); break;
    }
  }

  _setPhase(p) {
    if (this.phase === Phase.Replay && p !== Phase.Replay) this._endReplay();
    this.phase = p;
    this._phaseTime = 0;
  }

  _stepPreOver() {
    const S = this.s;
    switch (S.state) {
      case SessionState.InningsBreak:
        this._enterInningsBreak();
        return;
      case SessionState.Finished:
        this._enterFinished();
        return;
      case SessionState.AwaitingDelivery:
        this._prepareBall();
        return;
      case SessionState.AwaitingBowler:
        if (this.userControlsBowling) return; // HUD shows the bowler picker.
        if (this.online) { this._onlineAwaitOver(); return; }
        if (this.cfg.practice === PracticeMode.Batting && this.cfg.practiceOpponentId != null && S.innings.canBowlNextOver(this.cfg.practiceOpponentId) == null)
          this.startOver(this.cfg.practiceOpponentId);
        else this.startOver(null);
        return;
    }
  }

  /** field: the opponent's field for their over (online). */
  startOver(bowlerId, field = null) {
    if (this.s.state !== SessionState.AwaitingBowler) return;
    this.s.startOver(bowlerId ?? undefined);
    if (field) this.s.setField(field);
    else if (this.online && this.userControlsBowling) this._onlineSendOver();
    this.thisOver.length = 0;
    this._flushEvents();
    if (this.userControlsBowling) this.bowling.setBowler(this.s.bowler);
    this._prepareBall();
  }

  // ---- Ball setup -------------------------------------------------------------------------

  _prepareBall() {
    this._ensureRigs();
    this._incoming = null;
    this._report = null;
    this._track = null;
    this._bt = 0;
    this._bounced = this._contactPlayed = this._stumpsBroken = this._caughtAttached = false;
    this._ballHolder = null;
    this._swingTime = -1;
    this._userIntent = null;
    this._runCalls = null;
    this._sendShot = null;
    this._recorder.clear();
    this._contactBt = Number.MAX_VALUE;
    this._plannedIntent = null;
    this._whooshed = false;
    this._ballOver = this.s.innings.currentOver;
    this._throwArriveBt = 0;
    this._pickup = null;
    this._bowlerReceiving = false;
    this._boundaryNote = "";
    this._boundaryMarkAt = null;
    this._boundaryMark.visible = false;
    this._resetOnlineBall();
    this.batting.preset = this.settings.controls;
    this.sledgeQueued = false;
    this.batting.resetBall();
    this._unaimedSwing = null;
    this.bowling.resetBall();
    this._stadium.strikerStumps.reset();
    this._stadium.bowlerStumps.reset();
    this._trail.clear();
    this._trail.emitting = false;
    this._ball.visible = false;
    this._ballShadow.visible = false;
    this._bounceHint.visible = false;
    this._movePreview.visible = false;
    this._moveKey = "";
    this.director.setDelivery(this.settings.camera, this.director.mode !== CamMode.Delivery);
    this._placeForBall();
    this._refreshScore();
    this._setPhase(Phase.PreBall);
  }

  get _ballBowler() { return this._incoming?.context.bowler ?? this.s.bowler; }
  get _ballStriker() { return this._incoming?.context.striker ?? this.s.striker; }
  get _strikerHand() { return this._ballStriker?.battingHand ?? Handedness.Right; }
  get _batterSign() { return this._strikerHand === Handedness.Right ? 1 : -1; }

  _placeForBall() {
    const S = this.s;
    const inn = S.innings;
    const over = inn.currentOver;
    const farEnd = S.umpires.bowlingEnd(over) === PitchEnd.Far;
    this._stadium.venue.quaternion.copy(Q.euler(0, farEnd ? 180 : 0, 0));

    const bowler = S.bowler;
    const spinner = bowler.isSpinner;
    const side = this._remoteBowl?.side ?? this._pendingBowl?.side ?? (this.userControlsBowling ? this.bowling.side : BowlingSide.OverTheWicket);
    const release = DeliveryPlanner.releasePoint(new BowlingIntent({ side }), bowler.bowlingArm, spinner);
    const armSign = bowler.bowlingArm === Handedness.Right ? 1 : -1;
    this._bowlerBodyX = release.x + 0.25 * armSign;
    this._runUpLen = spinner ? 5.5 : bowler.bowling.type === BowlerType.Medium ? 10 : 13;
    this._runUpDur = spinner ? 1.0 : bowler.bowling.type === BowlerType.Medium ? 1.35 : 1.6;
    this._bowlerRelease = simPos(this._bowlerBodyX, release.z - 0.15);
    this._bowlerStart = simPos(this._bowlerBodyX + 0.15 * Mathf.sign(this._bowlerBodyX), release.z - 0.15 - this._runUpLen);

    const bRig = this._rigOf(bowler.id);
    bRig.place(this._bowlerStart, V.forward);
    bRig.idle();

    const striker = this._rigOf(S.striker.id);
    striker.root.scale.set(this._strikerHand === Handedness.Left ? -1 : 1, 1, 1);
    striker.place(simPos(-0.32 * this._batterSign, Geometry.strikerPoppingZ + 0.3), this._strikerHand === Handedness.Right ? V.left : V.right);
    striker.stance();

    const ns = this._rigOf(S.nonStriker.id);
    ns.root.scale.set(S.nonStriker.battingHand === Handedness.Left ? -1 : 1, 1, 1);
    ns.place(simPos(-Mathf.sign(this._bowlerBodyX) * 1.3, Geometry.bowlerPoppingZ - 0.4), V.forward);
    ns.idle();

    let keeperId = S.squadOf(inn.bowlingTeamId).wicketKeeperId;
    const xi = xiOf(S, inn.bowlingTeamId);
    if (keeperId === bowler.id) keeperId = xi[xi.length - 1].id;
    const keeper = this._rigOf(keeperId);
    const up = S.field.keeperStandingUp;
    keeper.place(simPos(0.3 * this._batterSign, Geometry.strikerStumpsZ + (up ? 0.9 : 15)), V.back);
    keeper.keep();

    for (const spot of S.field.spots) {
      if (!spot.playerId) continue;
      const r = this._rigOf(spot.playerId);
      const pos = Conv.toUnity(spot.world(this._strikerHand));
      r.place(pos, V.sub(simPos(0, Geometry.strikerStumpsZ), pos));
      r.idle();
    }

    const bEnd = S.umpires.bowlersEndUmpire(over);
    const bEndRig = bEnd === S.umpires.a ? this._umpA : this._umpB;
    const sqRig = bEndRig === this._umpA ? this._umpB : this._umpA;
    bEndRig.place(simPos(-Mathf.sign(this._bowlerBodyX) * 0.45, Geometry.bowlerStumpsZ - 2), V.forward);
    bEndRig.idle();
    const sqPos = simPos(-this._batterSign * 24, Geometry.strikerPoppingZ);
    sqRig.place(sqPos, V.sub(simPos(0, Geometry.strikerPoppingZ), sqPos));
    sqRig.idle();

    // Players no longer on the field (dismissed batters) leave.
    const onField = new Set(xi.map((p) => p.id));
    onField.add(S.striker.id);
    onField.add(S.nonStriker.id);
    for (const id of [...this._rigs.keys()]) {
      if (onField.has(id)) continue;
      Engine.destroy(this._rigs.get(id).root);
      this._rigs.delete(id);
    }
  }

  _ensureRigs() {
    const inn = this.s.innings;
    if (this._ridingTeamId !== inn.bowlingTeamId) {
      for (const r of this._rigs.values()) Engine.destroy(r.root);
      this._rigs.clear();
      this._ridingTeamId = inn.bowlingTeamId;
    }
  }

  _rigOf(playerId) {
    let rig = this._rigs.get(playerId);
    if (rig) return rig;
    const S = this.s;
    const p = S.p(playerId);
    const inn = S.innings;
    const batting = playerId === inn.striker.playerId || playerId === inn.nonStriker.playerId;
    const team = S.teamById(batting ? inn.battingTeamId : inn.bowlingTeamId);
    const keeperId = S.squadOf(inn.bowlingTeamId).wicketKeeperId;
    const keeper = !batting && playerId === keeperId;
    const test = this.cfg.rules.format === MatchFormat.Test;
    const head = batting ? Headwear.Helmet
      : keeper && S.field != null && S.field.keeperStandingUp ? Headwear.Helmet
        : test && (p.appearance.hair % 3 === 0) ? Headwear.SunHat : Headwear.Cap;
    const look = Kit.forPlayer(p, team, test, head, batting, keeper);
    rig = Rig.create(p.shortName, look, this.root);
    this._rigs.set(playerId, rig);
    return rig;
  }

  _buildUmpires() {
    const comp = this.cfg.competition;
    this._umpA = Rig.create("Umpire A", Kit.umpire(comp, 0.35), this.root);
    this._umpB = Rig.create("Umpire B", Kit.umpire(comp, 0.7), this.root);
  }

  _buildBall() {
    // White ball in limited-overs cricket; red in Tests, pink under lights.
    const white = this.cfg.rules.format !== MatchFormat.Test;
    const ballColor = white ? new Color(0.97, 0.97, 0.95) : this.cfg.night ? new Color(0.93, 0.3, 0.55) : new Color(0.65, 0.06, 0.06);
    this._ball = part("Ball", "sphere", this.root, V.zero, V.mul(V.one, 0.1), Mats.lit(ballColor, 0.7));
    this._ball.castShadow = true;
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.045, 6, 40), Mats.lit(white ? new Color(0.62, 0.64, 0.6) : new Color(0.95, 0.9, 0.78), 0.3));
    seam.name = "Seam";
    this._ball.add(seam);
    this._trail = new BallTrail(this.root, { time: 0.12, startWidth: 0.07, startAlpha: white ? 0.5 : 0.7, color: white ? null : ballColor.toThree() });
    this._ballShadow = part("BallShadow", "cylinder", this.root, V.zero, v3(0.09, 0.001, 0.09), Mats.unlit(new Color(0.05, 0.08, 0.04)));
    this._marker = this._buildRing("PitchMarker", new Color(1, 0.85, 0.1), 0.36);
    this._bounceHint = this._buildRing("BounceHint", new Color(0.4, 0.9, 1), 0.3);
    this._boundaryMark = this._buildBoundaryMark();
    this._marker.visible = false;
    this._bounceHint.visible = false;
    this._buildMovePreview();

    this._aimArrow = new THREE.Group();
    this._aimArrow.name = "AimArrow";
    this.root.add(this._aimArrow);
    // Overlay materials, like the pitch markers: the pitch is depth-biased toward the camera and would hide a plain arrow.
    this._aimMats = { gap: overlayMat(new Color(0.3, 1, 0.45)), blocked: overlayMat(new Color(1, 0.3, 0.25)) };
    const edge = overlayMat(new Color(0.04, 0.04, 0.04));
    this._aimParts = [];
    for (const [n, at, len, turn] of [["Shaft", v3(0, 0.02, 5.5), 8, 0], ["HeadL", v3(-0.22, 0.021, 9.25), 0.8, 35], ["HeadR", v3(0.22, 0.021, 9.25), 0.8, -35]]) {
      const q = Q.euler(0, turn, 0);
      part(`${n}Edge`, "cube", this._aimArrow, at, v3(0.15, 0.002, len + 0.08), edge, q).renderOrder = 18;
      const fill = part(n, "cube", this._aimArrow, at, v3(0.08, 0.004, len), this._aimMats.gap, q);
      fill.renderOrder = 19;
      this._aimParts.push(fill);
    }
    this._aimArrow.visible = false;
    this.aimField = null;
  }

  /** While the player is batting: steer the aim and show it as an arrow on the ground from the batter. */
  _updateAim(dt) {
    const aiming = this.userBattingNow && this._report == null && (this.phase === Phase.PreBall || this.phase === Phase.RunUp || this.phase === Phase.Flight);
    if (aiming) {
      const strikerPos = rpos(this._rigOf(this._ballStriker.id));
      this.batting.updateAim(strikerPos, this._strikerHand, this._incoming != null ? this._autoShotAngle() : 0, dt);
    }
    const show = aiming && this.batting.aimDeg != null && this.settings.controls !== ControlPreset.Touch;
    this._aimArrow.visible = show;
    this.aimField = aiming && this.batting.aimDeg != null ? this._fieldersOnLine(this.batting.aimDeg) : null;
    if (!show) return;
    const mat = this.aimField.ground ? this._aimMats.blocked : this._aimMats.gap;
    for (const c of this._aimParts) c.material = mat;
    const th = this.batting.aimDeg * Mathf.Deg2Rad;
    const dir = v3(-Math.sin(th) * this._batterSign, 0, -Math.cos(th));
    const origin = simPos(-0.1 * this._batterSign, Geometry.strikerPoppingZ - 0.3);
    this._aimArrow.position.copy(origin);
    this._aimArrow.quaternion.copy(Q.lookRotation(dir, V.up));
    // Seen side-on from a low camera the line is squashed to a hair, so widen it as it turns across the screen.
    this._aimArrow.scale.x = 1 + 3 * Math.abs(V.dot(dir, BattingInput.camRight()));
  }

  /**
   * Fielders on the line of a batter-frame aim: the nearest one in the ring that a ground shot would
   * run at, and the nearest deep one a lofted shot would carry to. Each is { region, deep } or null.
   */
  _fieldersOnLine(aimDeg) {
    const spots = this.s?.field?.spots ?? [];
    let ground = null, air = null, gBest = 1e9, aBest = 1e9;
    // Straight behind along the ground runs to a keeper standing back; one up at the stumps is soon past.
    if (this.s?.field && !this.s.field.keeperStandingUp && Math.abs(Mathf.deltaAngle(180, aimDeg)) < 12) {
      gBest = 0;
      ground = { region: "Keeper", keeper: true, deep: false };
    }
    for (const s of spots) {
      if (!s.playerId) continue;
      const off = Math.abs(Mathf.deltaAngle(s.angleDeg, aimDeg));
      const deep = s.distance >= 40;
      // A ring fielder covers a wider angle close in; a deep one has longer to run across.
      if (!deep && s.distance > 6 && off < 10 && off < gBest) { gBest = off; ground = { region: MatchController.aimRegion(s.angleDeg), deep }; }
      if (deep && off < 9 && off < aBest) { aBest = off; air = { region: MatchController.aimRegion(s.angleDeg), deep }; }
    }
    return { ground, air };
  }

  /** Fielding region a batter-frame angle points at, for the aim read-out. */
  static aimRegion(deg) {
    if (deg >= -10 && deg <= 10) return "Straight";
    if (deg > 10 && deg <= 35) return "Mid-off";
    if (deg > 35 && deg <= 70) return "Cover";
    if (deg > 70 && deg <= 110) return "Point";
    if (deg > 110 && deg <= 150) return "Third man";
    if (deg > 150) return "Fine (off side)";
    if (deg < -10 && deg >= -35) return "Mid-on";
    if (deg < -35 && deg >= -70) return "Mid-wicket";
    if (deg < -70 && deg >= -110) return "Square leg";
    if (deg < -110 && deg >= -150) return "Fine leg";
    return "Fine (leg side)";
  }

  _buildRing(name, color, size) {
    const root = new THREE.Group();
    root.name = name;
    this.root.add(root);
    const dark = new Color(color.r * 0.3, color.g * 0.3, color.b * 0.3);
    const layers = [["Edge", 1.2, new Color(0.04, 0.04, 0.04)], ["Outer", 1, color], ["Inner", 0.7, dark], ["Dot", 0.25, color]];
    layers.forEach(([n, k, c], i) => {
      part(n, "cylinder", root, v3(0, 0.012 + 0.002 * i, 0), v3(size * k, 0.002, size * k), overlayMat(c)).renderOrder = 20 + i;
    });
    return root;
  }

  /** A flat ring left where a six landed (gold) or a four bounced (white), so the call is easy to read. */
  _buildBoundaryMark() {
    const root = new THREE.Group();
    root.name = "BoundaryMark";
    this.root.add(root);
    const edge = overlayMat(new Color(0.04, 0.04, 0.04));
    const six = overlayMat(new Color(1, 0.78, 0.1)), four = overlayMat(new Color(0.95, 0.97, 1));
    part("Edge", "cylinder", root, v3(0, 0.02, 0), v3(1.5, 0.002, 1.5), edge).renderOrder = 20;
    const fill = part("Fill", "cylinder", root, v3(0, 0.022, 0), v3(1.25, 0.002, 1.25), four);
    fill.renderOrder = 21;
    part("Dot", "cylinder", root, v3(0, 0.024, 0), v3(0.4, 0.002, 0.4), edge).renderOrder = 22;
    root.userData.color = (isSix) => { fill.material = isSix ? six : four; };
    root.visible = false;
    return root;
  }

  /** Dots tracing where the selected delivery will go (ground track), so swing and turn are visible before bowling. */
  _buildMovePreview() {
    this._movePreview = new THREE.Group();
    this._movePreview.name = "MovePreview";
    this.root.add(this._movePreview);
    const air = overlayMat(new Color(1, 0.97, 0.75)), off = overlayMat(new Color(1, 0.45, 0.1));
    this._moveDots = [];
    for (let i = 0; i < 48; i++) {
      const d = part("Dot", "cylinder", this._movePreview, V.zero, v3(0.11, 0.002, 0.11), air);
      d.renderOrder = 19;
      d.userData.mats = { air, off };
      this._moveDots.push(d);
    }
    this._movePreview.visible = false;
    this._moveKey = "";
    this.movement = null;
  }

  /**
   * The selected delivery bowled perfectly (no release error, no random scatter), traced through the
   * real ball physics. Returns { pts, bounceIndex, swing, offPitch } with movement in metres in the
   * batter's frame (+ = away towards the off side).
   */
  _previewDelivery() {
    const S = this.s, b = this.bowling;
    const intent = b.build(0);
    intent.releaseError = 0;
    const still = { nextGaussian: () => 0, chance: () => false, range: (lo) => lo, rangeInt: (lo) => lo, next: () => 0.5 };
    const pitch = S.setup.pitch;
    const plan = DeliveryPlanner.plan(intent, S.bowler, S.striker.battingHand, S.ballCondition, pitch, still);
    const st = plan.release.clone();
    const rel = st.position, v0 = st.velocity;
    const distance = Math.abs(Geometry.strikerStumpsZ - rel.z);
    const pts = [rel];
    let bounceIndex = -1, pre = null;
    while (st.position.z < Geometry.strikerStumpsZ && st.time < 4) {
      BallPhysics.step(st, plan.flight, pitch, distance);
      if (st.position.y <= Geometry.ballRadius && st.velocity.y < 0) {
        if (pre == null) { pre = { p: st.position, v: st.velocity }; bounceIndex = pts.length; }
        BallPhysics.bounce(st, plan.flight, pitch, still, BallPhysics.isOnPitch(st.position));
      }
      pts.push(st.position);
    }
    const sign = S.striker.battingHand === Handedness.Right ? 1 : -1;
    const straightAt = (p, v, z) => p.x + (v.x / v.z) * (z - p.z);
    const end = pts[pts.length - 1];
    const swing = pre ? (pre.p.x - straightAt(rel, v0, pre.p.z)) * sign : (end.x - straightAt(rel, v0, end.z)) * sign;
    const offPitch = pre ? (end.x - straightAt(pre.p, pre.v, end.z)) * sign : 0;
    return { pts, bounceIndex, swing, offPitch };
  }

  _updateMovePreview() {
    const b = this.bowling;
    const show = this.userControlsBowling && this.phase === Phase.PreBall && this.s?.striker && this.s?.bowler;
    this._movePreview.visible = !!show;
    if (!show) { this.movement = null; return; }
    const key = [b.delivery, b.side, b.crease, b.targetX.toFixed(2), b.targetZ.toFixed(2), b.effort.toFixed(2), b.variation.toFixed(2), this.s.striker.id, this.s.bowler.id].join("|");
    if (key === this._moveKey) return;
    this._moveKey = key;
    const m = this._previewDelivery();
    this.movement = m;
    // Evenly spaced dots along the ground track, from a few metres out of the hand to the stumps.
    const pts = m.pts;
    let next = pts[0].z + 3, used = 0;
    for (let i = 1; i < pts.length && used < this._moveDots.length; i++) {
      if (pts[i].z < next) continue;
      next += 0.55;
      const d = this._moveDots[used++];
      d.visible = true;
      d.material = m.bounceIndex >= 0 && i >= m.bounceIndex ? d.userData.mats.off : d.userData.mats.air;
      d.position.copy(Conv.toUnity(new Vec3(pts[i].x, 0.01, pts[i].z)));
    }
    for (let i = used; i < this._moveDots.length; i++) this._moveDots[i].visible = false;
  }

  // ---- Phases -------------------------------------------------------------------------------

  _stepPreBall() {
    if (this.online && this._pendingBowl) { this._marker.visible = false; this._setPhase(Phase.Remote); return; }
    if (this.online && !this.userControlsBowling) { this._onlineAwaitDelivery(); return; }
    this._marker.visible = this.userControlsBowling;
    if (this.userControlsBowling) {
      const go = this.bowling.pollSetup(this._strikerHand);
      this._marker.position.copy(Conv.toUnity(new Vec3(this.bowling.targetX, 0, this.bowling.targetZ)));
      this._updateMovePreview();
      if (go) this.startRunUp();
      return;
    }
    if (this._phaseTime > (this.userBattingNow ? 0.7 : 0.35)) this.startRunUp();
  }

  startRunUp() {
    if (this.phase !== Phase.PreBall) return;
    this._runUpT = 0;
    this.bowling.runUpStarted = true;
    if (this.userControlsBowling) this._plannedIntent = null;
    this._setPhase(Phase.RunUp);
  }

  _stepRunUp(dt) {
    const S = this.s;
    this._runUpT += dt;
    const bowler = this._rigOf(S.bowler.id);
    const k = Mathf.clamp01(this._runUpT / this._runUpDur);
    setRpos(bowler, V.lerp(this._bowlerStart, this._bowlerRelease, k));
    const bowlStart = this._runUpDur - 0.56;
    if (this._runUpT >= bowlStart) bowler.bowl((this._runUpT - bowlStart) / 0.9, S.bowler.bowlingArm === Handedness.Left);

    if (this.userControlsBowling) {
      this.bowling.pollRunUp(k);
      this._marker.position.copy(Conv.toUnity(new Vec3(this.bowling.targetX, 0, this.bowling.targetZ)));
    }

    // Close fielders crouch; the ring walks in as the bowler approaches.
    for (const spot of S.field.spots) {
      if (!spot.playerId) continue;
      const r = this._rigOf(spot.playerId);
      const home = Conv.toUnity(spot.world(this._strikerHand));
      const toBat = V.sub(simPos(0, Geometry.strikerStumpsZ), home);
      const slip = spot.distance < 25 && Math.abs(spot.angleDeg) > 150;
      const walk = spot.distance > 20 && !slip ? 2.2 * k : 0;
      setRpos(r, V.add(home, V.mul(V.normalized(toBat), walk)));
      if (k > 0.6) r.ready();
    }

    if (this._runUpT >= this._runUpDur) this._release();
  }

  _release() {
    if (this.online && this.userControlsBowling && !this._pendingBowl) {
      this._onlineSendDelivery();
      this._marker.visible = false;
      this._movePreview.visible = false;
      this._setPhase(Phase.Remote);
      return;
    }
    let intent = this._pendingBowl ?? this._remoteBowl;
    if (intent == null && this.userControlsBowling) intent = this.bowling.build(this._runUpDur);
    this._incoming = this.s.bowl(intent ?? undefined);
    this._flushEvents();
    this._track = new BallTrack();
    this._track.addSim(this._incoming.path, 0);
    this._bt = 0;
    this._marker.visible = false;
    this._movePreview.visible = false;
    this._ball.visible = true;
    this._ballShadow.visible = true;
    this._ball.position.copy(this._track.at(0));
    this._trail.clear();
    this._trail.emitting = true;
    if (this.userBattingNow && this.settings.showPitchMarkerWhenBatting && this._incoming.bounced) {
      this._bounceHint.visible = true;
      this._bounceHint.position.copy(Conv.toUnity(this._incoming.bouncePoint));
    }

    if (!this.userBattingNow) this._resolve(this._remoteShot);
    this._setPhase(Phase.Flight);
  }

  _resolve(intent) {
    let sendShot = null;
    if (intent != null && this.userBattingNow && this.sledgeQueued) intent.sledge = true;
    if (this.online && this.userBattingNow && intent != null) ({ shot: intent, send: sendShot } = this._onlineSendShot(intent));
    // My own shots leave the running to me; an opponent's come with the runs they called.
    const mine = this.userBattingNow && intent != null;
    this._report = this.s.playShot(intent ?? undefined, mine ? { manualRuns: this.settings.manualRunning } : { runs: this._remoteRuns });
    this._sendShot = sendShot;
    this._runCalls = this.s.state === SessionState.AwaitingRuns ? [] : null;
    this._userIntent = intent;
    const used = this._report.intent;
    this._swingTime = used != null && used.swingTime != null && used.command !== ShotCommand.Leave ? used.swingTime : -1;
    this._buildTrack();
    if (intent != null && intent.command !== ShotCommand.Leave) {
      const shot = this._report.shot;
      const ms = Mathf.roundToInt(shot.timingError * 1000);
      const edge = MatchController.edgeName(shot.contact);
      this.timingFeedback = shot.timing === TimingGrade.Missed ? "Missed" : `${MatchController.timingName(shot.timing)} (${ms >= 0 ? "+" : ""}${ms} ms) · ${shot.shot.name}${edge ? ` · ${edge}` : ""}`;
    } else if (intent != null) this.timingFeedback = "Left alone";
    if (this._runCalls == null) this._shotScored(null);
  }

  /** The ball is scored: tell the opponent (with the runs I called, if I ran), and count it in the nets. */
  _shotScored(calls) {
    this._sendShot?.(calls);
    this._sendShot = null;
    if (this.cfg.practice === PracticeMode.Batting || this.cfg.practice === PracticeMode.Bowling) {
      this.practiceBalls++;
      this.practiceRuns += this._report.outcome.completedRuns;
      if (this._report.outcome.isWicket) this.practiceOuts++;
    }
  }

  /** A mis-hit sends the ball away from the aim; say so, or it reads as the controls ignoring you. */
  static edgeName(c) {
    switch (c) {
      case ContactQuality.InsideEdge: return "inside edge";
      case ContactQuality.OutsideEdge: return "outside edge";
      case ContactQuality.TopEdge: return "top edge";
      case ContactQuality.BottomEdge: return "bottom edge";
      case ContactQuality.Miss: return "beaten";
      default: return "";
    }
  }

    static timingName(g) {
    switch (g) {
      case TimingGrade.Perfect: return "Perfect";
      case TimingGrade.Good: return "Good";
      case TimingGrade.Early: return "Early";
      case TimingGrade.Late: return "Late";
      case TimingGrade.VeryEarly: return "Very early";
      case TimingGrade.VeryLate: return "Very late";
      default: return "Missed";
    }
  }

  /** Joins the delivery path with what happened next: deflection, outfield path, catch or throw. */
  _buildTrack() {
    const r = this._report;
    const inc = this._incoming;
    const shot = r.shot;
    const track = new BallTrack();
    const stumpsT = atZ(inc, Geometry.strikerStumpsZ).time;
    const crease = inc.timeAtCrease;
    this._endBt = crease + 1.0;
    const o = r.outcome;

    if (shot != null && shot.madeContact) {
      this._contactBt = shot.contactTime;
      track.addSim(inc.path, 0, this._contactBt);
      track.add(this._contactBt, Conv.toUnity(shot.contactPoint));
      if (r.playedOn && r.fielding == null) {
        track.addArc(Conv.toUnity(shot.contactPoint), V.add(simPos(0, Geometry.strikerStumpsZ), V.mul(V.up, 0.3)), this._contactBt, this._contactBt + 0.12, 0.05);
        this._endBt = this._contactBt + 1.4;
      } else if (r.fielding != null) {
        const f = r.fielding;
        if (f.caught) {
          track.addSim(f.ballPath, this._contactBt, this._contactBt + f.collectTime);
          track.add(this._contactBt + f.collectTime, Conv.toUnity(f.collectPoint));
          this._endBt = this._contactBt + f.collectTime + 1.6;
        } else if (f.boundary > 0) {
          track.addSim(f.ballPath, this._contactBt, this._contactBt + f.boundaryTime);
          this._ropeFinish(track, f);
          this._endBt = this._contactBt + f.boundaryTime + 1.2;
        } else {
          const pk = this._planPickup(track, f);
          const collect = pk.ballAt.clone();
          collect.y = Math.max(collect.y, 0.4);
          const throwStart = this._contactBt + f.collectTime + 0.35;
          const arrive = Math.max(this._contactBt + f.throwArrivalTime, throwStart + 0.25);
          const receiver = f.throwToStrikersEnd ? inc.context.keeper?.id : inc.context.bowler.id;
          if (receiver != null && receiver === f.fielderId) {
            // The keeper (or bowler) fielded it at their own end: nothing to throw.
            this._throwArriveBt = this._contactBt + f.collectTime;
            this._endBt = this._contactBt + f.collectTime + 1.0;
            pk.selfReturn = true;
          } else {
            // Into the gloves of whoever is over the stumps, not at bare stumps.
            const target = V.add(this._receiverStand(f.throwToStrikersEnd), V.mul(V.up, 0.85));
            const dist = V.distance(collect, target);
            track.add(throwStart, V.add(collect, V.mul(V.up, 1.2)));
            track.addArc(V.add(collect, V.mul(V.up, 1.2)), target, throwStart, arrive, Mathf.clamp(dist * 0.05, 0.3, 6));
            pk.releaseBt = throwStart;
            pk.arriveBt = arrive;
            this._throwArriveBt = arrive;
            this._endBt = arrive + 0.6;
          }
        }
      }
    } else if (r.hitPad) {
      const { time: padT, state: padState } = atZ(inc, shot.contactZ);
      track.addSim(inc.path, 0, padT);
      const p = Conv.toUnity(padState.position);
      track.add(padT, p);
      track.addBallistic(p, v3(Random.range(-1.5, 1.5), 0.8, -2.5), padT, 1.0);
      this._endBt = padT + 1.4;
    } else if (o.isWicket && o.dismissal.type === DismissalType.Bowled) {
      track.addSim(inc.path, 0, stumpsT);
      const p = Conv.toUnity(atZ(inc, Geometry.strikerStumpsZ).state.position);
      track.add(stumpsT, p);
      track.addBallistic(p, v3(Random.range(-2, 2), 1.2, 6), stumpsT, 0.8);
      this._endBt = stumpsT + 1.4;
    } else {
      track.addSim(inc.path, 0);
      this._endBt = Math.max(crease + 1.0, track.end + 0.3);
    }

    this._track = track;
    this._extendForRunning();
  }

  _stepFlight(dt) {
    const prev = this._bt;
    this._bt += dt;

    if (this._report == null && this.userBattingNow) {
      const held = this._unaimedSwing;
      if (held != null) {
        // A swing with no direction yet waits a moment: "left and Space together" rarely lands in one frame.
        const deg = this.batting.keyAngle(this._strikerHand);
        if (deg != null) held.intent.directionDeg = deg;
        if (deg != null || Time.unscaledTime - held.at >= MatchController.AimGrace || this._bt >= held.intent.swingTime + 0.12) {
          this._unaimedSwing = null;
          this._resolve(held.intent);
        }
      } else {
        const auto = this._autoShotAngle();
        const intent = this.batting.poll(this._bt, this.settings.inputLatency, rpos(this._rigOf(this._ballStriker.id)), this._strikerHand, auto);
        if (intent != null && this.batting.lastSwingUnaimed && intent.command === ShotCommand.Play) this._unaimedSwing = { intent, at: Time.unscaledTime };
        else if (intent != null) this._resolve(intent);
        else if (this._bt > this._incoming.timeAtCrease + 0.12) this._resolve(ShotIntent.leave());
      }
    }

    if (this._runCalls != null) this._stepRunning();

    this._updateBall(prev);
    this._animateDelivery();
    if (this._report != null) this._animateAfter();

    if (this._report != null && this._bt >= this._endBt) this._enterOutcome();
  }

  /** Seconds a swing with no direction waits for an arrow pressed a beat after the shot key. */
  static AimGrace = 0.1;

  /** When the player gives no direction, play the natural shot for the line and length. */
  _autoShotAngle() {
    const inc = this._incoming;
    const shortBall = inc.length === LengthBand.Short || inc.length === LengthBand.Bouncer;
    switch (inc.line) {
      case LineBand.WideOff: return shortBall ? 100 : 60;
      case LineBand.Off: return shortBall ? 90 : 30;
      case LineBand.Stumps: return shortBall ? -60 : 0;
      case LineBand.Leg: return shortBall ? -80 : -45;
      default: return -120;
    }
  }

  /** Rolls the ball along the ground (the seam shows it) and tumbles it in the air. */
  _spinBall(before, held) {
    if (held) return;
    const d = V.sub(this._ball.position, before);
    const dist = Math.hypot(d.x, d.z);
    if (dist < 1e-4 || dist > 3) return;
    const axis = V.normalized(v3(d.z, 0, -d.x));
    const rolling = this._ball.position.y < 0.07;
    this._ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, (dist / 0.036) * (rolling ? 1 : 0.35)));
  }

  _updateBall(prevBt) {
    if (this._track == null) return;
    const before = this._ball.position.clone();
    const pk = this._pickup;
    const holder = pk ? this._rigs.get(this._report?.fielding?.fielderId ?? "") : null;
    let held = false;
    if (this._caughtAttached && this._ballHolder != null && this._ballHolder.rightHand != null) {
      this._ball.position.copy(worldPos(this._ballHolder.rightHand));
      held = true;
    } else if (pk && holder?.rightHand && this._bt >= pk.collectBt && this._bt < pk.releaseBt && !pk.move?.dive) {
      // In the fielder's hand from the pickup until the throw leaves it.
      const hand = worldPos(holder.rightHand);
      pk.hand = hand;
      this._ball.position.copy(V.lerp(this._track.at(pk.collectBt), hand, Mathf.clamp01((this._bt - pk.collectBt) / 0.08)));
      held = true;
    } else if (pk && pk.hand && this._bt >= pk.releaseBt && this._bt < pk.arriveBt) {
      // The throw starts from the hand, not the planned point, and converges on the arc.
      pk.offset ??= V.sub(pk.hand, this._track.at(pk.releaseBt));
      const k = (this._bt - pk.releaseBt) / Math.max(pk.arriveBt - pk.releaseBt, 0.05);
      this._ball.position.copy(V.add(this._track.at(this._bt), V.mul(pk.offset, 1 - k)));
    } else this._ball.position.copy(this._track.at(this._bt));
    this._spinBall(before, held);
    this._ballShadow.position.set(this._ball.position.x, 0.006, this._ball.position.z);

    const inc = this._incoming;
    if (!this._bounced && inc.bounced && this._bt >= inc.bounceTime && (this._contactBt === Number.MAX_VALUE || inc.bounceTime < this._contactBt)) {
      this._bounced = true;
      this.audio.bounce(inc.speedKph / 3.6);
    }
    if (this._report == null) return;

    if (!this._contactPlayed) {
      const shot = this._report.shot;
      if (shot.madeContact && this._bt >= this._contactBt) {
        this._contactPlayed = true;
        const defensive = this._report.intent?.command === ShotCommand.Defend || shot.shot.type === ShotType.ForwardDefence || shot.shot.type === ShotType.BackDefence;
        if (defensive && shot.contact === ContactQuality.Middle) this.audio.defend(); else this.audio.bat(shot.contact, this._report.intent?.power ?? 0.6);
      } else if (this._report.hitPad && this._bt >= atZ(inc, shot.contactZ).time) {
        this._contactPlayed = true;
        this.audio.pad();
      }
    }

    if (!this._stumpsBroken) {
      const o = this._report.outcome;
      const f = this._report.fielding;
      if (o.isWicket && o.dismissal.type === DismissalType.Bowled) {
        const t = this._report.playedOn && this._contactBt < Number.MAX_VALUE ? this._contactBt + 0.12 : atZ(inc, Geometry.strikerStumpsZ).time;
        if (this._bt >= t) this._breakStumps(this._stadium.strikerStumps, 1);
      } else if (o.isWicket && o.dismissal.type === DismissalType.Stumped && this._bt >= this._track.end) {
        this._breakStumps(this._stadium.strikerStumps, -1);
      } else if (f != null && f.runOut && this._bt >= this._contactBt + f.throwArrivalTime) {
        this._breakStumps(f.runOutAtStrikersEnd ? this._stadium.strikerStumps : this._stadium.bowlerStumps, f.runOutAtStrikersEnd ? 1 : -1);
      }
    }

    const fr = this._report.fielding;
    const catcher = fr ? this._rigs.get(fr.fielderId ?? "") : null;
    if (fr != null && fr.caught && !this._caughtAttached && this._bt >= this._contactBt + fr.collectTime && catcher) {
      this._caughtAttached = true;
      this._ballHolder = catcher;
      this.audio.glove();
      catcher.celebrate();
    }
  }

  _breakStumps(set, dir) {
    this._stumpsBroken = true;
    set.break(dir);
    this.audio.stumps();
  }

  _animateDelivery() {
    // Bowler follow-through.
    const bowler = this._rigOf(this._ballBowler.id);
    const ft = Mathf.clamp01(this._bt / 1.1);
    const bowlT = 0.62 + this._bt / 0.9;
    if (bowlT <= 1) bowler.bowl(bowlT, this._ballBowler.bowlingArm === Handedness.Left);
    else if (bowler.current === Anim.Bowl) bowler.idle();
    const veer = v3(-Mathf.sign(this._bowlerBodyX), 0, 0);
    if (!this._bowlerReceiving) setRpos(bowler, V.add(V.add(this._bowlerRelease, V.mul(V.forward, 3.2 * (1 - (1 - ft) * (1 - ft)))), V.mul(veer, 1.6 * ft * ft)));

    // Striker.
    const striker = this._rigOf(this._ballStriker.id);
    // Batting: pick-up as the ball is delivered, then a swing whose bat path runs through the contact point
    // along the direction the ball leaves the bat.
    const inc = this._incoming;
    const pickUp = Mathf.clamp01((this._bt - (inc.timeAtCrease - 0.62)) / 0.3);
    const genericContact = V.add(simPos(0, Geometry.strikerPoppingZ - 0.55), V.mul(V.up, 0.4));
    const running = this._runningNow;
    if (!running && this._report != null && this._swingTime >= 0) {
      const intent = this._report.intent;
      const shot = this._report.shot;
      const spec = shot.shot;
      const dur = Math.max(spec.swingDuration, 0.05);
      const swingStart = shot.madeContact ? this._contactBt - dur : this._swingTime;
      const progress = (this._bt - swingStart) / dur;
      const defensive = intent.command === ShotCommand.Defend || spec.type === ShotType.ForwardDefence || spec.type === ShotType.BackDefence;
      if (progress >= 0 && !this._whooshed) {
        this._whooshed = true;
        if (!shot.madeContact) this.audio.whoosh();
      }
      const blend = Mathf.smoothStep(0, 1, Mathf.clamp01(progress / 0.35));
      striker.swing(shotAnim({
        progress: progress >= 0 ? Math.min(progress, 1.8) : pickUp - 1,
        aimDeg: defensive ? 0 : this._swingAimDeg(),
        lofted: spec.lofted || intent.lofted,
        horizontal: MatchController.isHorizontal(spec.type),
        defensive,
        front: (intent.footwork === Footwork.Auto ? spec.foot : intent.footwork) !== Footwork.Back,
        driven: true,
        contact: V.lerp(genericContact, Conv.toUnity(shot.contactPoint), blend),
        direction: V.slerp(V.back, this._batTravelDirection(), blend),
      }));
      const foot = intent.footwork === Footwork.Auto ? spec.foot : intent.footwork;
      const step = foot === Footwork.Advance ? 1.6 : foot === Footwork.Front ? 0.35 : -0.25;
      const stepK = Mathf.clamp01((this._bt - (inc.timeAtCrease - 0.55)) / 0.35);
      const basePos = simPos(-0.32 * this._batterSign, Geometry.strikerPoppingZ + 0.3);
      setRpos(striker, V.add(basePos, V.mul(V.back, step * stepK)));
    } else if (!running && this._report != null && this._bt > inc.timeAtCrease - 0.3) {
      striker.swing(shotAnim({ leave: true, progress: Mathf.clamp01((this._bt - (inc.timeAtCrease - 0.3)) / 0.25) }));
    } else if (!running && pickUp > 0 && this._report == null) {
      striker.swing(shotAnim({ progress: pickUp - 1, front: true, driven: true, contact: genericContact, direction: V.back }));
    }

    // Keeper rises once the ball has gone past or been hit.
    const keeper = this._keeperRig();
    if (keeper != null && this._bt > inc.timeAtCrease + 0.35 && keeper.current === Anim.Keep) keeper.ready();
  }

  /** The batter-frame angle the bat is swung along: where the ball goes off the middle, else the aimed shot. */
  _swingAimDeg() {
    const shot = this._report.shot;
    if (shot.contact === ContactQuality.Middle || shot.contact === ContactQuality.BottomEdge) return shot.directionDeg;
    return Mathf.clamp(this._report.intent.directionDeg, shot.shot.minDeg - 10, shot.shot.maxDeg + 10);
  }

  /** World direction of the bat through the ball, inclined for lofted shots. */
  _batTravelDirection() {
    const shot = this._report.shot;
    const th = this._swingAimDeg() * Mathf.Deg2Rad;
    const flat = v3(-Math.sin(th) * this._batterSign, 0, -Math.cos(th));
    let el = shot.contact === ContactQuality.Middle ? Mathf.clamp(shot.elevationDeg, -8, 40) : shot.shot.baseElevationDeg;
    el *= Mathf.Deg2Rad;
    return V.normalized(V.add(V.mul(flat, Math.cos(el)), V.mul(V.up, Math.sin(el))));
  }

  static isHorizontal(t) {
    return t === ShotType.SquareCut || t === ShotType.LateCut || t === ShotType.UpperCut || t === ShotType.Pull || t === ShotType.Hook ||
      t === ShotType.Sweep || t === ShotType.SlogSweep || t === ShotType.ReverseSweep || t === ShotType.Paddle || t === ShotType.Ramp;
  }

  /**
   * What the ball does at the rope, and how the four or six is read out. A six carries on over it;
   * a four still in the air bounces on over; one along the ground pops over the cushion if it is
   * running hard, or dies against it.
   */
  _ropeFinish(track, f) {
    const v = track.velocityAt(track.end - 0.03);
    const at = track.last.clone();
    const flat = (p) => Math.hypot(p.x, p.z);
    const hSpeed = Math.hypot(v.x, v.z);
    const out = v3(at.x, 0, at.z).normalize();
    let land = null, note;
    if (f.boundary === 6) {
      land = track.addBallistic(at, v, track.end, 1.2);
      const from = Conv.toUnity(f.ballPath[0].position);
      const carry = land ? Math.hypot(land.x - from.x, land.z - from.z) : 0;
      note = carry > 0 ? `Carried the rope · ${Math.round(carry)} m` : "Carried the rope";
    } else {
      if (at.y > ROPE_RADIUS * 1.8) track.addBallistic(at, V.mul(v, 0.85), track.end, 1.2);
      else if (hSpeed > 3.2) {
        const kick = Math.min(4.5, 0.35 * hSpeed + 0.8);
        track.addBallistic(at, v3(v.x * 0.5, kick, v.z * 0.5), track.end, 1.2);
      } else {
        // Dies against the cushion.
        const rest = V.sub(at, V.mul(out, ROPE_RADIUS + 0.04));
        rest.y = 0.036;
        track.add(track.end + 0.35, rest);
      }
      const bounce = firstBounce(f.ballPath);
      if (bounce) {
        land = Conv.toUnity(bounce);
        const inside = Math.max(0, this._stadium.boundaryRadius - flat(land));
        note = inside < 0.5 ? "Bounced just inside the rope" : `Bounced ${Math.round(inside)} m inside the rope`;
      } else note = "Raced along the ground";
    }
    this._boundaryNote = note;
    this._boundaryMark.visible = false;
    this._boundaryMarkAt = land;
    this._boundaryMark.userData.color(f.boundary === 6);
  }

  /** The collecting fielder's own run to the ball (the last move the sim gave them). */
  _fielderMove(f) {
    let mv = null;
    for (const m of f.moves) if (m.playerId === f.fielderId) mv = m;
    return mv;
  }

  /**
   * Adds the ball's path up to the pickup and works out how the fielder takes it. A clean take
   * follows the sim to the collect time; a fumble (the sim's extra delay) spills the ball off the
   * hands and the fielder chases it down. Returns the pickup plan used by the animation.
   */
  _planPickup(track, f) {
    const mv = this._fielderMove(f);
    const reach = mv ? mv.endTime : f.collectTime;
    const fumble = mv != null && !mv.dive && f.collectTime - reach > 0.4;
    const flat = (v) => { const l = Math.hypot(v.x, v.z); return l > 1e-3 ? v3(v.x / l, 0, v.z / l) : null; };
    let approach = null;
    if (mv) approach = flat(V.sub(Conv.toUnity(mv.to), Conv.toUnity(mv.from)));
    let reachBall, reachVel;
    if (fumble) {
      track.addSim(f.ballPath, this._contactBt, this._contactBt + reach);
      reachBall = track.last.clone();
      reachVel = track.velocityAt(track.end - 0.03);
      const dir = flat(reachVel) ?? approach ?? v3(0, 0, 1);
      const across = v3(-dir.z, 0, dir.x);
      const pace = Math.hypot(reachVel.x, reachVel.z);
      // Off the hands or the shin: most of the pace gone, popping up and away to one side.
      const spill = V.add(V.add(V.mul(dir, Math.min(pace * 0.16, 3)), V.mul(across, Random.range(-1.6, 1.6))), V.mul(V.up, f.dropped ? 0.8 : 1.5));
      track.addBallistic(reachBall, spill, track.end, Math.max(0.25, f.collectTime - reach));
    } else {
      track.addSim(f.ballPath, this._contactBt, this._contactBt + f.collectTime);
    }
    const collectBt = this._contactBt + f.collectTime;
    const ballAt = track.at(collectBt);
    reachBall ??= ballAt;
    reachVel ??= track.velocityAt(collectBt - 0.03);
    // Stand just beyond the ball along its line so it runs into the hands; short of a dead ball.
    const standFor = (ball, vel, runDir) => {
      const along = Math.hypot(vel.x, vel.z) > 1.2 ? flat(vel) : runDir ? V.neg(runDir) : null;
      const p = along ? V.add(ball, V.mul(along, 0.55)) : ball.clone();
      p.y = 0;
      return p;
    };
    const stand = mv && !mv.dive ? standFor(reachBall, reachVel, approach) : null;
    const chaseStand = fumble ? standFor(ballAt, v3(0, 0, 0), flat(V.sub(ballAt, stand))) : null;
    this._pickup = {
      move: mv, stand, chaseStand, ballAt, fumble,
      reachBt: this._contactBt + reach, collectBt,
      lowReach: reachBall.y < 0.5 ? 1 : 0.25, low: ballAt.y < 0.5 ? 1 : 0.25,
      releaseBt: Number.MAX_VALUE, arriveBt: Number.MAX_VALUE, selfReturn: false, hand: null, offset: null,
    };
    return this._pickup;
  }

  /**
   * Fraction of a fielder's run covered at tc: accelerate, cruise, then ease up into position when
   * there is time (the sim only fixes when they get there).
   */
  static moveProgress(m, tc, distance) {
    const T = m.endTime - m.startTime;
    if (T <= 0.05 || distance < 0.05) return 1;
    const t = Mathf.clamp(tc - m.startTime, 0, T);
    const a = 6, d = 7;
    let c = 1 / (2 * a) + 1 / (2 * d), decel = true;
    let disc = T * T - 4 * c * distance;
    if (disc < 0) { c = 1 / (2 * a); disc = T * T - 4 * c * distance; decel = false; }
    if (disc < 0) return t / T;
    const v = (T - Math.sqrt(disc)) / (2 * c);
    const ta = v / a, td = decel ? v / d : 0, cruise = Math.max(0, T - ta - td);
    let s;
    if (t < ta) s = 0.5 * a * t * t;
    else if (t < ta + cruise) s = 0.5 * a * ta * ta + v * (t - ta);
    else { const u = t - ta - cruise; s = 0.5 * a * ta * ta + v * cruise + v * u - 0.5 * d * u * u; }
    return Mathf.clamp01(s / distance);
  }

  /** Where the keeper (striker's end) or bowler (other end) stands to take a return: just behind the stumps. */
  _receiverStand(strikersEnd) {
    return strikersEnd ? simPos(0.15 * this._batterSign, Geometry.strikerStumpsZ + 0.7) : simPos(-0.55 * this._batterSign, Geometry.bowlerStumpsZ - 0.35);
  }

  _keeperRig() {
    const id = this._incoming?.context.keeper?.id ?? this.s.squadOf(this.s.innings.bowlingTeamId).wicketKeeperId;
    return id != null ? this._rigs.get(id) ?? null : null;
  }

  _animateAfter() {
    const f = this._report.fielding;
    if (f != null && this._contactBt < Number.MAX_VALUE && this._bt >= this._contactBt) {
      const tc = this._bt - this._contactBt;
      if (tc > 0.45 && this.director.mode === CamMode.Delivery && (f.boundary > 0 || (f.ballPath.length > 0 && V.distance(this._track.last, simPos(0, 8)) > 14)))
        this.director.follow();

      const pk = this._pickup;
      for (const m of f.moves) {
        const rig = this._rigs.get(m.playerId);
        if (!rig) continue;
        const mine = pk != null && m === pk.move && pk.stand != null;
        const from = Conv.toUnity(m.from);
        const to = mine ? pk.stand : Conv.toUnity(m.to);
        if (tc < m.startTime) continue;
        if (mine && pk.fumble && this._bt > pk.reachBt + 0.15) continue;
        const k = MatchController.moveProgress(m, tc, V.distance(from, to));
        setRpos(rig, V.lerp(from, to, k));
        if (k < 0.97 || !mine) rig.face(V.sub(to, from));
        else rig.face(V.sub(pk.ballAt, to), 14);
        if (m.dive && k > 0.7 && tc < m.endTime + 0.8) rig.dive(V.dot(V.sub(to, from), transformDirection(rig.root, V.right)) > 0 ? 1 : -1, (k - 0.7) / 0.3 + Math.max(0, tc - m.endTime));
        else if (k >= 1 && rig.current === Anim.Dive && tc > m.endTime + 0.8) rig.idle();
      }

      if (f.boundary > 0 && this._boundaryMarkAt && this._bt >= (this._boundaryMarkAt.t ?? this._contactBt + f.boundaryTime) && !this._boundaryMark.visible) {
        this._boundaryMark.position.set(this._boundaryMarkAt.x, 0, this._boundaryMarkAt.z);
        this._boundaryMark.visible = true;
      }

      const fielder = this._rigs.get(f.fielderId ?? "");
      if (!f.caught && f.boundary === 0 && fielder && pk) this._animatePickup(fielder, pk);
      if (!f.caught && f.boundary === 0 && fielder) {
        const receiver = f.throwToStrikersEnd ? this._keeperRig() : this._rigOf(this._ballBowler.id);
        const throwT = (tc - f.collectTime - 0.12) / 0.4;
        if (throwT >= 0 && throwT <= 1.2 && receiver !== fielder) {
          fielder.face(V.sub(this._receiverStand(f.throwToStrikersEnd), rpos(fielder)), 20);
          fielder.throw(Mathf.clamp01(throwT));
        } else if (throwT > 1.2 && fielder.current === Anim.Throw) fielder.idle();

        // The receiver hurries over the stumps in time to take the return.
        if (receiver != null && receiver !== fielder && tc > 0.35) {
          if (!f.throwToStrikersEnd) this._bowlerReceiving = true;
          const stand = this._receiverStand(f.throwToStrikersEnd);
          const left = this._throwArriveBt - this._bt - 0.15;
          const dist = V.distance(rpos(receiver), stand);
          const speed = Math.max(6, left > 0.05 ? dist / left : 40);
          setRpos(receiver, V.moveTowards(rpos(receiver), stand, speed * this._frameDt));
          receiver.face(V.sub(rpos(fielder), stand));
          if (dist < 0.05 && receiver.current !== Anim.Ready) receiver.ready();
        }
      } else if (f.caught && this._caughtAttached) {
        this._rigOf(this._ballBowler.id).celebrate();
      }
    }

    this._animateRunning();
  }

  /** Crouch and gather (twice for a fumble, with a chase in between). */
  _animatePickup(fielder, pk) {
    const bt = this._bt;
    if (pk.move?.dive) return;
    if (pk.fumble && bt > pk.reachBt + 0.15 && bt < pk.collectBt) {
      const k = MatchController.moveProgress({ startTime: pk.reachBt + 0.3, endTime: pk.collectBt - 0.05 }, bt, V.distance(pk.stand, pk.chaseStand));
      setRpos(fielder, V.lerp(pk.stand, pk.chaseStand, k));
      fielder.face(V.sub(pk.ballAt, rpos(fielder)), 14);
    }
    const window = (g) => (bt - (g - 0.28)) / 0.56;
    const tReach = pk.fumble ? window(pk.reachBt) : -1;
    const tTake = window(pk.collectBt);
    if (tReach >= 0 && tReach < 0.75) fielder.gather(Mathf.clamp01(tReach), pk.lowReach);
    else if (tTake >= 0 && tTake < 0.71) fielder.gather(tTake, pk.low);
    else if (tTake >= 0.71 && pk.selfReturn && fielder.current === Anim.Gather) fielder.ready();
    else if (tTake < 0 && fielder.current === Anim.Gather && !(tReach >= 0 && tReach < 0.75)) fielder.idle();
  }

  _interestPoint() {
    const f = this._report?.fielding;
    const r = f ? this._rigs.get(f.fielderId ?? "") : null;
    if (r) return V.add(rpos(r), V.up);
    return this._ball != null ? this._ball.position.clone() : V.zero;
  }

  // ---- Outcome --------------------------------------------------------------------------------

  _enterOutcome() {
    const S = this.s;
    this._setPhase(Phase.Outcome);
    const o = this._report.outcome;
    let ballText;
    if (o.isWicket) {
      const d = o.dismissal;
      const outName = S.p(d.batterOutId)?.shortName ?? "";
      let how;
      switch (d.type) {
        case DismissalType.Caught: how = this._report.caughtBehind ? "Caught behind" : this._report.caughtAtSlip ? `Caught at slip by ${S.p(d.fielderId)?.shortName}` : `Caught by ${S.p(d.fielderId)?.shortName}`; break;
        case DismissalType.Bowled: how = this._report.playedOn ? "Played on" : "Bowled"; break;
        case DismissalType.Lbw: how = "LBW"; break;
        case DismissalType.RunOut: how = "Run out"; break;
        case DismissalType.Stumped: how = "Stumped"; break;
        default: how = DismissalType.names[d.type];
      }
      this._showBanner(`OUT!  ${outName}`, UI_BAD, how);
      ballText = "W";
      this._signal(d.type === DismissalType.Bowled ? UmpireSignal.None : UmpireSignal.Out);
      this.audio.cheer(1);
      for (const spot of (this._incoming?.context.field ?? S.field).spots) {
        const rr = this._rigs.get(spot.playerId ?? "");
        if (rr && Random.value < 0.6) rr.celebrate();
      }
      this._rigOf(this._ballBowler.id).celebrate();
    } else if (o.boundary === 6) {
      this._showBanner("SIX!", UI_GOLD, this._boundaryNote);
      ballText = "6";
      this._signal(UmpireSignal.Six);
      this.audio.cheer(1);
    } else if (o.boundary === 4) {
      this._showBanner(o.offBat ? "FOUR!" : "FOUR BYES", UI_GOLD, this._boundaryNote);
      ballText = "4";
      this._signal(UmpireSignal.Four);
      this.audio.cheer(0.75);
    } else {
      const runs = o.runsRun;
      ballText = runs === 0 ? "•" : String(runs);
      if (o.extra === ExtraType.Wide) { this._showBanner("WIDE", Color.white); ballText = runs > 0 ? `${runs + 1}wd` : "wd"; this._signal(UmpireSignal.Wide); }
      else if (o.extra === ExtraType.NoBall) { this._showBanner("NO BALL", Color.white); ballText = runs > 0 ? `nb+${runs}` : "nb"; this._signal(UmpireSignal.NoBall); }
      else if (o.extra === ExtraType.Bye) { this._showBanner(`${runs} BYE${runs > 1 ? "S" : ""}`, Color.white); this._signal(UmpireSignal.Bye); }
      else if (o.extra === ExtraType.LegBye) { this._showBanner(`${runs} LEG BYE${runs > 1 ? "S" : ""}`, Color.white); this._signal(UmpireSignal.LegBye); }
      else if (runs > 0) this._showBanner(runs === 1 ? "1 RUN" : `${runs} RUNS`, Color.white);
      else if (this._report.beaten || this._report.nearMissStumps) { this._showBanner("BEATEN!", Color.white); this.audio.ooh(); }
      else if (this._report.fielding != null && this._report.fielding.dropped) { this._showBanner("DROPPED!", UI_BAD); this.audio.ooh(); }
      else { this.banner = ""; this.bannerSub = ""; }
      if (runs > 0 && o.extra === ExtraType.None) this.audio.applause(0.25 + 0.1 * runs);
    }
    if (o.extra === ExtraType.NoBall && S.innings.freeHitNext) this._showBanner("NO BALL · FREE HIT", UI_GOLD);
    this.thisOver.push(ballText);
    this._flushEvents();
    this._refreshScore();
    if (this.cfg.practice !== PracticeMode.None && S.state === SessionState.InningsBreak) this._restartPractice();
  }

  _showBanner(text, c, sub = "") {
    this.banner = text;
    this.bannerSub = sub;
    this.bannerColor = c;
    this.bannerTime = Time.time;
  }

  _signal(sig) {
    if (sig === UmpireSignal.None) return;
    const bEnd = this.s.umpires.bowlersEndUmpire(this._ballOver);
    const rig = bEnd === this.s.umpires.a ? this._umpA : this._umpB;
    rig.signal(sig);
  }

  _stepOutcome() {
    const hold = this.banner.startsWith("OUT") ? 2.2 : !this.banner ? 0.7 : 1.4;
    const skip = Input.getKeyDown("Space") || Input.getKeyDown("Enter") ||
      ((Input.getMouseButtonDown(0) || (Input.touchCount > 0 && Input.getTouch(0).phase === TouchPhase.Began)) && this._phaseTime > 0.25);
    if (this._phaseTime < hold && !skip) return;
    this.banner = "";
    this.bannerSub = "";
    if (!this._startReplay()) this._advanceAfterBall();
  }

  _advanceAfterBall() {
    this._umpA?.idle();
    this._umpB?.idle();
    switch (this.s.state) {
      case SessionState.AwaitingDelivery: this._prepareBall(); break;
      case SessionState.AwaitingBowler: this._setPhase(Phase.PreOver); break;
      case SessionState.InningsBreak: this._enterInningsBreak(); break;
      case SessionState.Finished: this._enterFinished(); break;
    }
  }

  /** A presentation bug must never stall the match: the sim state is authoritative, so carry on from it. */
  _recover(e) {
    console.error(e);
    try {
      if (this.s.state === SessionState.AwaitingRuns) this._settleRunning();
      if (this.phase === Phase.Flight && this._report != null) this._enterOutcome();
      else if (this.phase === Phase.Flight || this.phase === Phase.RunUp) {
        if (this._incoming == null) this._release();
        // Online, only the batter's device decides the shot; the bowler's waits for it.
        if (this.online && !this.userBattingNow && this._report == null) return;
        if (this._report == null) this._resolve(ShotIntent.leave());
        this._enterOutcome();
      } else this._advanceAfterBall();
    } catch (again) {
      console.error(again);
      try { this._advanceAfterBall(); } catch (third) { console.error(third); }
    }
  }

  skipBall() {
    if (this.phase === Phase.Flight && this._report != null) this._bt = Math.max(this._bt, this._endBt);
    else if (this.phase === Phase.Outcome) this._phaseTime = 99;
    else if (this.phase === Phase.Replay) this._advanceAfterBall();
  }

  // ---- Innings and match end ------------------------------------------------------------------

  get canEnforceFollowOn() {
    const S = this.s;
    return S.state === SessionState.InningsBreak && S.match.canEnforceFollowOn() &&
      (this.cfg.userTeamId == null || S.innings.bowlingTeamId === this.cfg.userTeamId);
  }

  _enterInningsBreak() {
    if (this.phase === Phase.InningsBreak) return;
    this._setPhase(Phase.InningsBreak);
    this.director.mode = CamMode.Orbit;
    this._flushEvents();
    this._refreshScore();
    this.audio.applause(0.8);
  }

  continueAfterBreak(followOn = false) {
    if (this.s.state !== SessionState.InningsBreak) return;
    this.s.continueAfterBreak(followOn);
    this._flushEvents();
    this._ridingTeamId = null;
    if (this.s.state === SessionState.Finished) { this._enterFinished(); return; }
    this.director.setDelivery(this.settings.camera);
    this._setPhase(Phase.PreOver);
  }

  _enterFinished() {
    if (this.phase === Phase.Finished) return;
    this._setPhase(Phase.Finished);
    this.director.mode = CamMode.Orbit;
    this._flushEvents();
    this._refreshScore();
    this.audio.cheer(0.9);
    this.audio.applause(1);
    if (!this._recorded && this.cfg.tournament != null && this.cfg.fixture != null) {
      this._recorded = true;
      this.cfg.tournament.record(this.cfg.fixture, this.s.match);
      GameApp.instance.saveTournament();
    }
  }

  /** Nets never end: once all ten are out, a fresh session starts with the same sides. */
  _restartPractice() {
    this.cfg.seed = typeof this.cfg.seed === "bigint" ? this.cfg.seed + 1n : this.cfg.seed + 1;
    for (const r of this._rigs.values()) Engine.destroy(r.root);
    this._rigs.clear();
    this._ridingTeamId = null;
    const setup = this.s.setup;
    this._unsubEvents?.();
    this.s = new MatchSession(new MatchSetup({
      rules: setup.rules, home: setup.home, away: setup.away, homeSquad: setup.homeSquad, awaySquad: setup.awaySquad,
      players: setup.players, pitch: setup.pitch, boundaryRadius: setup.boundaryRadius, userTeamId: setup.userTeamId,
      assist: this.settings.assist, aiSledging: setup.aiSledging, seed: this.cfg.seed,
    }));
    this._unsubEvents = this.s.events.subscribe((e) => this._pendingEvents.push(e));
    this._pendingEvents.length = 0;
    this._startPractice();
  }

  // ---- Simulation shortcuts -----------------------------------------------------------------------

  simToEndOfOver() { this._simUntil(() => this.s.state === SessionState.AwaitingBowler); }
  simInnings() { this._simUntil(() => false, true); }
  simMatch() { this._simUntil(() => false, false); }

  _simUntil(stop, stopAtBreak = true) {
    const S = this.s;
    if (this.phase === Phase.Flight || this.phase === Phase.RunUp) return;
    if (S.state === SessionState.AwaitingToss) return;
    let guard = 0;
    if (S.state === SessionState.AwaitingDelivery || S.state === SessionState.AwaitingBowler || S.state === SessionState.InningsBreak) {
      do {
        if (S.state === SessionState.InningsBreak) {
          if (stopAtBreak && guard > 0) break;
          S.continueAfterBreak();
          this._ridingTeamId = null;
          continue;
        }
        S.simulateBall();
      } while (S.state !== SessionState.Finished && !stop() && ++guard < 6000);
    }
    this._pendingEvents.length = 0;
    this.voice.clear();
    this.thisOver.length = 0;
    this._umpA.idle();
    this._umpB.idle();
    this.banner = "";
    this.bannerSub = "";
    this._refreshScore();
    switch (S.state) {
      case SessionState.Finished: this._enterFinished(); break;
      case SessionState.InningsBreak: this._enterInningsBreak(); break;
      default: this._setPhase(Phase.PreOver); break;
    }
  }

  declare() {
    if (this.cfg.rules.isLimitedOvers || !this.userBattingNow) return;
    if (this.phase !== Phase.PreBall && this.phase !== Phase.PreOver) return;
    this.s.declare();
    this._flushEvents();
    this._advanceAfterBall();
  }

  // ---- Commentary and events --------------------------------------------------------------------

  _flushEvents() {
    if (this._pendingEvents.length === 0) return;
    for (const e of this._pendingEvents) {
      if (this.settings.commentary) this.voice.enqueue(this._commentary.onEvent(e));
      if (e.kind === MatchEventKind.Milestone || e.kind === MatchEventKind.BowlerMilestone) this.audio.applause(1);
    }
    this._pendingEvents.length = 0;
    this.audio.setTension(this._tension());
  }

  _tension() {
    const inn = this.s.innings;
    if (inn == null) return 0.3;
    if (inn.runsRequired != null && inn.ballsRemaining != null && inn.ballsRemaining > 0) {
      const rrr = inn.runsRequired * 6 / inn.ballsRemaining;
      return Mathf.clamp01(0.3 + (inn.ballsRemaining < 36 ? 0.4 : 0) + Math.abs(rrr - inn.runRate) * 0.03);
    }
    return 0.3 + 0.05 * inn.wickets;
  }

  _refreshScore() { this.score = ScoreSnapshot.from(this.s, this.cfg); }

  /** Leaves the match: tears everything down, then tells the app (which may call dispose again). */
  exit() {
    if (this.settings) this.settings.save();
    const cb = this.onExit;
    this.dispose();
    cb?.(this);
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._unsubUpdate?.();
    this._unsubLate?.();
    this._unsubEvents?.();
    this._unsubUpdate = this._unsubLate = this._unsubEvents = null;
    this._disposeHud();
    if (this.director) {
      this.director.ball = null;
      this.director.interest = null;
      this.director.keepInShot = null;
    }
    try { this._stadium?.destroy(); } catch (e) { console.error(e); }
    this._stadium = null;
    if (this.root) Engine.destroy(this.root);
    this.root = null;
    this._rigs.clear();
    this.voice?.clear();
    if (this.audio) this.audio.crowdOn = false;
  }
}

// ---- Primitive parts (MeshUtil.Part with Unity's primitive sizes) ---------------------------------

const GEO = {};
function geometry(kind) {
  if (!GEO[kind]) {
    GEO[kind] = kind === "sphere" ? new THREE.SphereGeometry(0.5, 20, 14)
      : kind === "cylinder" ? new THREE.CylinderGeometry(0.5, 0.5, 2, 28)
        : new THREE.BoxGeometry(1, 1, 1);
    GEO[kind].userData.shared = true;
  }
  return GEO[kind];
}

const _tmp = new THREE.Vector3();

/** Unlit, drawn over everything on the pitch (creases, foot marks, the batter's legs) and not tone mapped. */
function overlayMat(c) {
  return new THREE.MeshBasicMaterial({
    color: c.toThree(), transparent: true, opacity: c.a, depthTest: false, depthWrite: false, toneMapped: false,
  });
}

function part(name, kind, parent, localPos, scale, mat, rot = null) {
  const m = new THREE.Mesh(geometry(kind), mat);
  m.name = name;
  m.position.copy(localPos);
  m.scale.copy(scale);
  if (rot) m.quaternion.copy(rot);
  m.castShadow = false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

function mixin(target, source) {
  for (const [k, d] of Object.entries(Object.getOwnPropertyDescriptors(source.prototype))) {
    if (k === "constructor") continue;
    Object.defineProperty(target.prototype, k, d);
  }
}
mixin(MatchController, MatchField);
mixin(MatchController, MatchHud);
mixin(MatchController, MatchOnline);
mixin(MatchController, MatchRunning);
mixin(MatchController, MatchReplay);
MatchController.typeName = typeName;
