import { Mathf } from "../core/Unity.js";
import { Time } from "../core/Engine.js";
import { Input } from "../core/Input.js";
import { ControlPreset, DeliveryCamera } from "../core/GameSettings.js";
import { ControlsHelp } from "../ui/ControlsHelp.js";
import { nameOf } from "../../sim/core/Enum.js";
import { Geometry, Bands, LengthBand } from "../../sim/core/Geometry.js";
import { BowlerType, Handedness, BowlingSide, CreasePosition, DismissalType, MatchFormat, Footwork } from "../../sim/model/Enums.js";
import { AssistLevel } from "../../sim/batting/ShotResolver.js";
import { DeliveryPlanner } from "../../sim/bowling/DeliveryPlanner.js";
import { DeliveryProfiles } from "../../sim/bowling/DeliveryProfiles.js";
import { FieldPresets } from "../../sim/fielding/FieldSetting.js";
import { SessionState } from "../../sim/play/MatchSession.js";
import { WeaknessNames } from "../../sim/batting/BatterForm.js";
import { BattingInput } from "./BattingInput.js";
import { BowlingInput } from "./BowlingInput.js";
import { PracticeMode } from "./MatchConfig.js";
import { SavedFields } from "../core/SavedFields.js";
import { Phase } from "./MatchController.js";

// ---- Tiny DOM kit: build once, then only touch what changed ----------------------------------------

function h(tag, cls, parent, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  parent?.appendChild(e);
  return e;
}

function btn(parent, label, onClick, cls = "") {
  const b = h("button", `mh-btn ${cls}`.trim(), parent);
  b.type = "button";
  b.tabIndex = -1;
  if (label != null) b.innerHTML = label;
  b.addEventListener("click", (e) => {
    e.preventDefault();
    b.blur();
    if (!b.disabled) onClick(e);
  });
  // Keep focus off buttons so Space never re-clicks one.
  b.addEventListener("pointerdown", (e) => e.preventDefault());
  return b;
}

function show(el, on) {
  on = !!on;
  if (el._shown !== on) {
    el._shown = on;
    el.hidden = !on;
  }
  return on;
}

function txt(el, s) {
  s = s ?? "";
  if (el._t !== s) {
    el._t = s;
    el.textContent = s;
  }
}

function html(el, s) {
  if (el._h !== s) {
    el._h = s;
    el.innerHTML = s;
  }
}

function cls(el, name, on) {
  on = !!on;
  const k = `_c_${name}`;
  if (el[k] !== on) {
    el[k] = on;
    el.classList.toggle(name, on);
  }
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

/** What the variation slider controls for a delivery. */
function movementLabel(p) {
  if (!p) return "Swing";
  if (p.turn) return "Turn";
  if (p.swing) return "Swing";
  if (p.seam) return "Seam";
  return "Spin";
}

/** "Swings 24 cm away, then 9 cm in off the pitch" from the controller's preview (metres, + = away). */
function movementText(m, loose) {
  const tail = loose ? "less accurate" : "[ ] for more or less";
  const part = (v) => `${Math.round(Math.abs(v) * 100)} cm ${v > 0 ? "away" : "in"}`;
  const air = Math.abs(m.swing) >= 0.03, pitch = Math.abs(m.offPitch) >= 0.03;
  if (air && pitch) return `swings ${part(m.swing)}, then ${part(m.offPitch)} off the pitch · ${tail}`;
  if (air) return `swings ${part(m.swing)} · ${tail}`;
  if (pitch) return `moves ${part(m.offPitch)} off the pitch · ${tail}`;
  return "goes straight on";
}

function slider(parent, label, min, max, step, get, set, fmt = (v) => v.toFixed(2)) {
  const wrap = h("label", "mh-slider", parent);
  const name = h("span", "mh-slider-label", wrap, label);
  const input = h("input", "", wrap);
  input.type = "range";
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.tabIndex = -1;
  const val = h("span", "mh-slider-val", wrap);
  input.addEventListener("input", () => set(parseFloat(input.value)));
  const release = () => input.blur();
  input.addEventListener("change", release);
  input.addEventListener("pointerup", release);
  return {
    el: wrap,
    name,
    sync() {
      const v = get();
      if (document.activeElement !== input && input._v !== v) {
        input._v = v;
        input.value = String(v);
      }
      txt(val, fmt(v));
    },
  };
}

function rowsOf(list) {
  return [...(list ?? [])].map((r) => (Array.isArray(r) ? { key: r[0], action: r[1] } : { key: r.key ?? r.item1, action: r.action ?? r.item2 }));
}

export function typeName(t) {
  switch (t) {
    case BowlerType.Fast: return "Fast";
    case BowlerType.FastMedium: return "Fast-medium";
    case BowlerType.Medium: return "Medium";
    case BowlerType.OffSpin: return "Off-spin";
    case BowlerType.LeftArmOrthodox: return "Left-arm orthodox";
    case BowlerType.LegSpin: return "Leg-spin";
    case BowlerType.LeftArmWrist: return "Left-arm wrist spin";
    default: return "Part-time";
  }
}

const CAMERA_NAMES = ["Broadcast", "Low broadcast", "Batter's eye", "Bowler's eye", "Side-on"];
const CREASE_NAMES = ["Close to stumps", "Normal crease", "Wide of crease"];
const CONTROL_NAMES = ["Classic keys", "Mouse", "Touch / swipe"];
const ASSIST_NAMES = ["Beginner", "Pro", "Legend"];

/** The match HUD (port of MatchController.Hud.cs's IMGUI). Mixed into MatchController. */
export class MatchHud {
  _initHud() {
    this._showCard = false;
    this._cardInnings = -1;
    /** Full bowling options (deliveries, sliders, side, crease) are only shown when asked for. */
    this.bowlingOptionsOpen = false;
    this._hud = null;
  }

  _disposeHud() {
    this._hud?.root.remove();
    this._hud = null;
  }

  _buildHud() {
    const host = document.getElementById("hud") ?? document.body;
    this._hud?.root.remove();
    const root = h("div", "mh", host);
    const H = (this._hud = { root });

    // Toss.
    H.net = h("div", "mh-net", root);
    H.preview = h("div", "mh-panel mh-preview", root);
    H.previewBody = h("div", "mh-pv-body", H.preview);
    H.previewBody.addEventListener("click", () => this.nextPreviewSlide());
    H.previewSay = h("div", "mh-pv-say", H.preview);
    const pvFoot = h("div", "mh-pv-foot", H.preview);
    H.previewDots = h("div", "mh-pv-dots", pvFoot);
    btn(pvFoot, "Next", () => this.nextPreviewSlide(), "mh-pv-next");
    btn(pvFoot, "Skip to the game<small class='mh-key'>Space</small>", () => this.skipPreview(), "mh-primary mh-pv-skip");
    H.toss = h("div", "mh-panel mh-toss", root);
    H.tossTitle = h("h2", "mh-h1", H.toss);
    H.tossSub = h("div", "mh-small", H.toss);
    H.tossPrompt = h("div", "mh-center mh-body", H.toss);
    H.tossRow1 = h("div", "mh-row mh-row-2", H.toss);
    btn(H.tossRow1, "Heads", () => this.callToss(true), "mh-big");
    btn(H.tossRow1, "Tails", () => this.callToss(false), "mh-big");
    H.tossRow2 = h("div", "mh-row mh-row-2", H.toss);
    btn(H.tossRow2, "Bat", () => this.chooseAfterToss(true), "mh-big");
    btn(H.tossRow2, "Bowl", () => this.chooseAfterToss(false), "mh-big");

    // Score bug.
    H.topLeft = h("div", "mh-topleft", root);
    H.bug = h("div", "mh-bug", H.topLeft);
    H.bugToggle = h("button", "mh-bug-toggle", H.bug);
    H.bugToggle.type = "button";
    H.bugToggle.setAttribute("aria-controls", "mh-score-details");
    H.bugToggle.addEventListener("pointerdown", (e) => e.preventDefault());
    H.bugToggle.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") e.stopPropagation();
    });
    H.bugToggle.addEventListener("click", () => {
      this.settings.compactScore = !this.settings.compactScore;
      this.settings.save();
    });
    H.bugMain = h("span", "mh-bug-main", H.bugToggle);
    H.bugTeam = h("span", "mh-bug-team", H.bugMain);
    H.bugScore = h("span", "mh-bug-score", H.bugMain);
    H.bugOvers = h("span", "mh-bug-overs", H.bugMain);
    H.bugPhase = h("span", "mh-pill mh-bug-phase", H.bugMain);
    H.bugTarget = h("span", "mh-bug-target", H.bugMain);
    H.practiceStats = h("span", "mh-bug-practice", H.bugToggle);
    H.bugAction = h("span", "mh-bug-action", H.bugToggle);
    H.bugDetails = h("div", "mh-bug-details", H.bug);
    H.bugDetails.id = "mh-score-details";
    H.bugPlayers = h("div", "mh-bug-players", H.bugDetails);
    const bats = h("div", "mh-bug-bats", H.bugPlayers);
    H.bugStriker = h("div", "mh-bug-line mh-on-strike", bats);
    H.bugNonStriker = h("div", "mh-bug-line", bats);
    const bowl = h("div", "mh-bug-bowl", H.bugPlayers);
    h("div", "mh-bug-label", bowl, "Bowling");
    H.bugBowler = h("div", "mh-bug-line", bowl);
    H.bugSituation = h("div", "mh-bug-situation", H.bugDetails);
    H.form = h("div", "mh-bug-form", H.bugDetails);
    H.practiceLine = h("div", "mh-bug-situation", H.bugDetails);
    H.over = h("div", "mh-over", H.bugDetails);
    h("span", "mh-over-label", H.over, "This over");
    H.overBalls = h("div", "mh-over-balls", H.over);

    // Top buttons.
    H.top = h("div", "mh-top", root);
    H.topRow = h("div", "mh-top-row", H.top);
    H.fieldBtn = btn(H.topRow, "Field", () => this.openFieldEditor());
    H.skipBtn = btn(H.topRow, "Skip ▶▶", () => this.skipBall());
    H.scoreBtn = btn(H.topRow, "Score", () => { this._showCard = !this._showCard; });
    btn(H.topRow, "Camera", () => this.cycleCamera());
    btn(H.topRow, "Menu", () => { this.paused = !this.paused; });
    H.camLine = h("div", "mh-small mh-camline", H.top);

    // Banner and caption.
    H.banner = h("div", "mh-banner", root);
    H.bannerMain = h("div", "mh-banner-main", H.banner);
    H.bannerSub = h("div", "mh-banner-sub", H.banner);
    H.caption = h("div", "mh-caption", root);

    // Controls card.
    H.card = h("div", "mh-panel mh-card", root);

    // Bowler picker.
    H.picker = h("div", "mh-panel mh-picker", root);

    // Compact bowling bar.
    H.bowlWrap = h("div", "mh-bowlwrap", root);
    H.bowlHint = h("div", "mh-small mh-center mh-bowlhint", H.bowlWrap);
    H.bowlBar = h("div", "mh-bowlbar", H.bowlWrap);
    btn(H.bowlBar, "◀", () => { const n = this.bowling.repertoire.length; this.bowling.select((this.bowling.deliveryIndex + n - 1) % n); }, "mh-arrow");
    H.bowlName = h("div", "mh-bowlname", H.bowlBar);
    btn(H.bowlBar, "▶", () => { const n = this.bowling.repertoire.length; this.bowling.select((this.bowling.deliveryIndex + 1) % n); }, "mh-arrow");
    H.pace = slider(H.bowlBar, "Pace", 0.3, 1, 0.01, () => this.bowling.effort, (v) => { this.bowling.effort = v; }, (v) => this._paceText(v));
    H.move = slider(H.bowlBar, "Swing", 0, 1, 0.01, () => this.bowling.variation, (v) => { this.bowling.variation = v; }, (v) => `${Math.round(v * 100)}%`);
    html(H.pace.name, "Pace <kbd>−</kbd><kbd>+</kbd>");
    H.sideBtn = btn(H.bowlBar, "Over", () => this.bowling.toggleSide(), "mh-side");
    H.sledgeBowl = btn(H.bowlBar, "", () => this.sledge(), "mh-opt mh-sledge");
    btn(H.bowlBar, "Options<small class='mh-key'>M</small>", () => { this.bowlingOptionsOpen = true; }, "mh-opt");
    btn(H.bowlBar, "BOWL<small class='mh-key'>Space</small>", () => this.startRunUp(), "mh-primary mh-bowl");

    // Full bowling options.
    H.opts = h("div", "mh-panel mh-opts", root);
    const optsHead = h("div", "mh-opts-head", H.opts);
    H.optsTitle = h("div", "mh-h2", optsHead);
    btn(optsHead, "Hide<small class='mh-key'>M</small>", () => { this.bowlingOptionsOpen = false; }, "mh-opt");
    H.optsDeliveries = h("div", "mh-opts-deliveries", H.opts);
    const optsBody = h("div", "mh-opts-body", H.opts);
    const sliders = h("div", "mh-opts-sliders", optsBody);
    H.effort = slider(sliders, "Effort (pace)", 0.3, 1, 0.01, () => this.bowling.effort, (v) => { this.bowling.effort = v; });
    H.variation = slider(sliders, "Swing / spin", 0, 1, 0.01, () => this.bowling.variation, (v) => { this.bowling.variation = v; });
    const optBtns = h("div", "mh-opts-btns", optsBody);
    H.optSide = btn(optBtns, "", () => this.bowling.toggleSide());
    H.optCrease = btn(optBtns, "", () => { this.bowling.crease = (this.bowling.crease + 1) % 3; });
    const optInfo = h("div", "mh-opts-info", optsBody);
    H.optLength = h("div", "mh-small", optInfo);
    h("div", "mh-small mh-dim", optInfo, "Drag the yellow marker (or WASD) to set line and length. 1–9 picks a delivery, O switches sides.");
    btn(optsBody, "BOWL<small class='mh-key'>Space</small>", () => this.startRunUp(), "mh-primary mh-bowl-big");

    // Release meter.
    H.release = h("div", "mh-release", root);
    H.releaseLabel = h("div", "mh-center mh-body", H.release);
    const bar = h("div", "mh-release-bar", H.release);
    const ok = 0.14, good = 0.06;
    const okZone = h("div", "mh-zone mh-zone-ok", bar);
    okZone.style.left = `${(BowlingInput.SweetSpot - ok) * 100}%`;
    okZone.style.width = `${ok * 200}%`;
    const goodZone = h("div", "mh-zone mh-zone-good", bar);
    goodZone.style.left = `${(BowlingInput.SweetSpot - good) * 100}%`;
    goodZone.style.width = `${good * 200}%`;
    H.needle = h("div", "mh-needle", bar);

    // Batting: aim read-out, touch toggles, timing.
    H.aim = h("div", "mh-aim", root);
    H.touch = h("div", "mh-touch", root);
    H.loftBtn = btn(H.touch, "LOFT", () => { this.batting.touchLoft = !this.batting.touchLoft; }, "mh-big");
    H.frontBtn = btn(H.touch, "FRONT", () => { this.batting.touchFoot = this.batting.touchFoot === Footwork.Front ? Footwork.Auto : Footwork.Front; }, "mh-big");
    H.backBtn = btn(H.touch, "BACK", () => { this.batting.touchFoot = this.batting.touchFoot === Footwork.Back ? Footwork.Auto : Footwork.Back; }, "mh-big");
    // Running between the wickets: the calls, and how far the batters have got.
    H.run = h("div", "mh-run", root);
    H.runInfo = h("div", "mh-run-info", H.run);
    H.runTrack = h("div", "mh-run-track", H.run);
    H.runDot = h("i", "mh-run-dot", H.runTrack);
    H.runRow = h("div", "mh-run-row", H.run);
    H.goBackBtn = btn(H.runRow, "GO BACK<small class='mh-key'>B</small>", () => this.callBack(), "mh-big mh-run-back");
    H.runBtn = btn(H.runRow, "RUN", () => this.callRun(), "mh-big mh-run-go");
    H.replay = h("div", "mh-replay", root);
    h("b", "", H.replay, "REPLAY");
    h("span", "", H.replay, "Tap or Space to skip");
    H.power = h("div", "mh-power", root);
    h("div", "mh-power-label", H.power, "Power");
    H.powerBtns = BattingInput.PowerNames.map((name, i) => btn(H.power, `${name}<small class='mh-key'>${i + 1}</small>`, () => { this.batting.powerLevel = i; }, "mh-power-btn"));
    H.timing = h("div", "mh-timing", root);
    H.sledgeWrap = h("div", "mh-sledgewrap", root);
    H.sledgeBat = btn(H.sledgeWrap, "", () => this.sledge(), "mh-sledge");

    // Field editor.
    H.fieldLabels = h("div", "mh-fieldlabels", root);
    H.fieldLabelPool = [];
    H.fieldPanel = h("div", "mh-panel mh-fieldpanel", root);
    const fieldHead = h("div", "mh-fieldhead", H.fieldPanel);
    h("div", "mh-h2", fieldHead, "Set the field");
    // Folding the panel away uncovers the fielders behind it (most of the ground on a phone).
    H.fieldFold = btn(fieldHead, "", () => { this._fieldPanelFolded = !this._fieldPanelFolded; }, "mh-fold");
    h("div", "mh-small mh-fieldhint", H.fieldPanel, "Drag fielders to move them. Presets:");
    const presets = h("div", "mh-col mh-presets", H.fieldPanel);
    for (const preset of FieldPresets.all()) btn(presets, esc(preset.name), () => this.applyPreset(preset));
    h("div", "mh-small mh-fieldhint", H.fieldPanel, "Shared fields:");
    H.savedFields = h("div", "mh-col mh-presets mh-savedfields", H.fieldPanel);
    const saveRow = h("div", "mh-saverow", H.fieldPanel);
    H.saveName = h("input", "mh-input", saveRow);
    H.saveName.type = "text";
    H.saveName.maxLength = SavedFields.MaxName;
    H.saveName.enterKeyHint = "done";
    H.saveName.setAttribute("aria-label", "Name for this field");
    const save = () => {
      const input = H.saveName.value;
      void this._changeSavedFields(() => this.saveCustomField(input), (name) => {
        if (H.saveName.value === input) H.saveName.value = "";
        H.saveName.blur();
        return `Saved “${name}” to Hearth.`;
      });
    };
    H.saveName.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); save(); } });
    H.saveField = btn(saveRow, "Save", save, "mh-primary");
    H.keeperBtn = btn(H.fieldPanel, "", () => this.toggleKeeperUp());
    H.viewBtn = btn(H.fieldPanel, "", () => this.toggleFieldView());
    H.fieldIssues = h("div", "mh-small mh-issues", H.fieldPanel);
    H.fieldDone = h("div", "mh-fielddone", root);
    btn(H.fieldDone, "Cancel", () => this.closeFieldEditor(false), "mh-big");
    H.doneBtn = btn(H.fieldDone, "Done", () => this.closeFieldEditor(true), "mh-big mh-primary");

    // Innings break.
    H.brk = h("div", "mh-panel mh-break", root);
    h("div", "mh-h1", H.brk, "Innings break");
    H.brkLines = h("div", "mh-lines", H.brk);
    H.brkFollow = h("div", "mh-body", H.brk, "You can enforce the follow-on.");
    H.brkRowFollow = h("div", "mh-row mh-row-2", H.brk);
    btn(H.brkRowFollow, "Enforce follow-on", () => this.continueAfterBreak(true), "mh-big");
    btn(H.brkRowFollow, "Bat again", () => this.continueAfterBreak(false), "mh-big");
    H.brkRow = h("div", "mh-row mh-row-2", H.brk);
    H.brkCardBtn = btn(H.brkRow, "Scorecard", () => { this._showCard = !this._showCard; }, "mh-big");
    btn(H.brkRow, "Continue", () => this.continueAfterBreak(false), "mh-big mh-primary");

    // Result.
    H.fin = h("div", "mh-panel mh-finished", root);
    h("div", "mh-h1", H.fin, "Match over");
    H.finResult = h("div", "mh-h2 mh-accent", H.fin);
    H.finLines = h("div", "mh-lines", H.fin);
    const finRow = h("div", "mh-row mh-row-2", H.fin);
    H.finCardBtn = btn(finRow, "Scorecard", () => { this._showCard = !this._showCard; }, "mh-big");
    H.finExit = btn(finRow, "Main menu", () => this.exit(), "mh-big mh-primary");

    // Scorecard.
    H.sc = h("div", "mh-panel mh-scorecard", root);

    // Pause.
    H.pause = h("div", "mh-pause", root);
    const pp = h("div", "mh-panel mh-pausepanel", H.pause);
    h("div", "mh-h1", pp, "Paused");
    btn(pp, "Resume", () => { this.paused = false; }, "mh-primary mh-span");
    H.pSimOver = btn(pp, "Simulate to end of over", () => { this.paused = false; this.simToEndOfOver(); });
    H.pSimInn = btn(pp, "Simulate innings", () => { this.paused = false; this.simInnings(); });
    H.pSimMatch = btn(pp, "Simulate match", () => { this.paused = false; this.simMatch(); });
    H.pDeclare = btn(pp, "Declare innings", () => { this.paused = false; this.declare(); });
    H.pControls = btn(pp, "", () => { this.settings.controls = (this.settings.controls + 1) % 3; });
    H.pAssist = btn(pp, "", () => {
      this.settings.assist = (this.settings.assist + 1) % 3;
      this.s.setup.assist = this.settings.assist;
    });
    H.pSpeed = slider(pp, "Ball speed", 0.4, 1, 0.01, () => this.settings.deliverySpeed, (v) => { this.settings.deliverySpeed = v; }, (v) => `${v.toFixed(2)}x`);
    H.pSpeed.el.classList.add("mh-span");
    H.pMarker = btn(pp, "", () => { this.settings.showPitchMarkerWhenBatting = !this.settings.showPitchMarkerWhenBatting; }, "mh-toggle");
    H.pCommentary = btn(pp, "", () => { this.settings.commentary = !this.settings.commentary; }, "mh-toggle");
    H.pRunning = btn(pp, "", () => { this.settings.manualRunning = !this.settings.manualRunning; }, "mh-toggle");
    H.pReplays = btn(pp, "", () => { this.settings.replays = !this.settings.replays; }, "mh-toggle");
    if (window.hearth?.feedback) btn(pp, "Send feedback", () => window.hearth.feedback(), "mh-span");
    H.pQuit = btn(pp, "Quit to menu", () => { this.paused = false; this.exit(); }, "mh-span");
    H.pAbandon = btn(pp, "Abandon the match", () => { this.paused = false; this.abandoned = true; this.exit(); }, "mh-span");

    for (const k of Object.keys(H)) if (H[k] instanceof HTMLElement && H[k] !== root && H[k].parentElement === root) show(H[k], false);
  }

  _drawHud() {
    const H = this._hud;
    if (!H || this.s == null) return;
    const S = this.s;
    // The toss and the pre-match show have the screen to themselves.
    const inToss = this.phase === Phase.Toss || this.phase === Phase.Preview;

    if (show(H.toss, this.phase === Phase.Toss)) this._drawToss();
    if (show(H.preview, this.phase === Phase.Preview && this.preview != null)) this._drawPreview();
    const net = this.netStatus;
    if (show(H.net, !!net && !inToss)) txt(H.net, net);
    const sc = this.score;
    show(H.topLeft, !inToss);
    if (show(H.bug, !inToss && sc != null)) this._drawScoreBug();
    if (show(H.top, !inToss)) this._drawTopButtons();
    this._drawBanner(!inToss);
    this._drawCaption(!inToss && !this.awaitingUserBowler && !(this.awaitingUserDelivery && this.bowlingOptionsOpen) && !this.fieldEditing);

    const editing = !inToss && this.fieldEditing;
    cls(H.root, "mh-editing", editing);
    show(H.fieldLabels, editing);
    show(H.fieldPanel, editing);
    show(H.fieldDone, editing);
    if (editing) this._drawFieldEditor();

    const live = !inToss && !editing;
    const picker = live && this.awaitingUserBowler;
    const bowlPanel = live && !picker && this.awaitingUserDelivery;
    if (show(H.picker, picker)) this._drawBowlerPicker();
    show(H.bowlWrap, bowlPanel && !this.bowlingOptionsOpen);
    show(H.opts, bowlPanel && this.bowlingOptionsOpen);
    if (bowlPanel) this._drawBowlingPanel();
    if (show(H.release, live && this.showReleaseMeter)) this._drawReleaseMeter();

    const running = live && this.phase === Phase.Flight && this.canCallRuns;
    if (show(H.run, running)) this._drawRunning();
    show(H.replay, live && this.phase === Phase.Replay);
    const battingHelp = live && !running && this.userBattingNow && (this.phase === Phase.PreBall || this.phase === Phase.RunUp || this.phase === Phase.Flight);
    show(H.aim, battingHelp);
    show(H.touch, battingHelp && this.settings.controls === ControlPreset.Touch);
    show(H.power, battingHelp && this.settings.controls !== ControlPreset.Touch);
    if (battingHelp) this._drawBattingHelp();
    if (show(H.sledgeWrap, battingHelp && this.settings.sledging)) this._drawSledge(H.sledgeBat, false);
    if (bowlPanel && !this.bowlingOptionsOpen && show(H.sledgeBowl, this.settings.sledging)) this._drawSledge(H.sledgeBowl, true);
    let card = null;
    if (this.settings.controlsCard) {
      if (battingHelp) card = { title: "Batting · H hides", rows: rowsOf(ControlsHelp.batting(this.settings.controls)), tip: ControlsHelp.battingTip };
      else if (bowlPanel && !this.bowlingOptionsOpen) card = { title: "Bowling · H hides", rows: rowsOf(ControlsHelp.bowling), tip: ControlsHelp.bowlingTip };
    }
    if (show(H.card, card != null)) this._drawCard(card);

    const timing = live && !!this.timingFeedback && this.userBattingNow && (this.phase === Phase.Outcome || this.phase === Phase.PreBall);
    if (show(H.timing, timing)) this._drawTiming();

    if (show(H.brk, live && this.phase === Phase.InningsBreak)) this._drawInningsBreak();
    if (show(H.fin, live && this.phase === Phase.Finished)) this._drawFinished();
    const cardOn = live && (this._showCard || Input.getKey("Tab")) && S.match.inningsList.length > 0;
    if (show(H.sc, cardOn)) this._drawScorecard();
    if (show(H.pause, live && this.paused)) this._drawPause();
    this._stackAboveControls();
  }

  /** Lifts the caption and timing read-out clear of whichever bottom controls are showing, whatever their size. */
  _stackAboveControls() {
    const H = this._hud;
    const vh = window.innerHeight;
    let clear = 0;
    for (const e of [H.bowlWrap, H.release, H.touch, H.power, H.sledgeWrap, H.run]) if (!e.hidden) clear = Math.max(clear, vh - e.getBoundingClientRect().top);
    const base = clear > 0 ? clear + 10 : null;
    const set = (e, px) => { const v = px == null ? "" : `${Math.round(px)}px`; if (e.style.bottom !== v) e.style.bottom = v; };
    set(H.caption, base);
    // A two-line caption is taller than the stylesheet allows for, so the timing read-out follows its real top.
    const capTop = H.caption.hidden || !H.caption.offsetHeight ? null : vh - H.caption.getBoundingClientRect().top + 8;
    set(H.timing, capTop ?? base);
  }

  // ---- Toss ---------------------------------------------------------------------------------

  _drawToss() {
    const H = this._hud;
    const cfg = this.cfg;
    txt(H.tossTitle, `${cfg.home.name} v ${cfg.away.name}`);
    txt(H.tossSub, `${cfg.stadium.name}, ${cfg.stadium.city} · ${this._formatName()}`);
    const won = this.tossCalled && this.tossWinnerId === cfg.userTeamId;
    txt(H.tossPrompt, !this.tossCalled ? "Call the toss" : won ? "You won the toss! You will…" : this.online ? this.netStatus : "");
    show(H.tossRow1, !this.tossCalled);
    show(H.tossRow2, won);
  }

  // ---- Pre-match show -------------------------------------------------------------------------

  _drawPreview() {
    const H = this._hud;
    const pv = this.preview;
    const i = this.previewSlide;
    const key = `${i}`;
    if (H.preview._key !== key) {
      H.preview._key = key;
      const slide = pv.slides[i];
      H.preview.dataset.kind = slide?.kind ?? "";
      H.previewBody.innerHTML = slide ? this._previewSlideHtml(pv, slide) : "";
      H.previewDots.innerHTML = pv.slides.map((_, k) => `<i class="${k === i ? "on" : k < i ? "done" : ""}"></i>`).join("");
    }
    const line = this.voice?.caption ?? "";
    const own = pv.slides[i]?.lines.some((l) => l.text === line);
    txt(H.previewSay, own ? line : "");
  }

  _previewSlideHtml(pv, slide) {
    const colors = (t) => {
      const k = t.kits?.limited;
      return `--c1:${k?.primary ?? "#345"};--c2:${k?.secondary ?? "#678"}`;
    };
    const badge = (t) => `<div class="mh-pv-badge" style="${colors(t)}"><span>${esc(t.shortName || t.name.slice(0, 3))}</span></div>`;
    const bar = (v, cls = "") => `<span class="mh-pv-bar ${cls}"><i style="width:${Math.round(Math.max(0, Math.min(100, v)))}%"></i></span>`;
    const a = pv.first.team, b = pv.second.team;
    switch (slide.kind) {
      case "intro": {
        const toss = pv.tossWinner ? `${esc(pv.tossWinner.name)} won the toss and chose to ${pv.choseBat ? "bat" : "bowl"}` : "";
        return `<div class="mh-pv-kicker">${esc(this._formatName())} · ${esc(this.cfg.stadium.name)}${this.cfg.stadium.city ? `, ${esc(this.cfg.stadium.city)}` : ""}</div>
          <div class="mh-pv-match">${badge(a)}<div class="mh-pv-vs">v</div>${badge(b)}</div>
          <div class="mh-pv-names"><span>${esc(a.name)}</span><span>${esc(b.name)}</span></div>
          <div class="mh-pv-toss">${toss}</div>
          <div class="mh-pv-tags">${pv.conditions.map((c) => `<span class="mh-chip">${esc(c)}</span>`).join("")}</div>`;
      }
      case "team": {
        const t = slide.team;
        const batsFirst = t === pv.first;
        const rows = t.xi.map((p, k) => `<div class="mh-pv-row" style="animation-delay:${(0.15 + k * 0.11).toFixed(2)}s">
            <span class="mh-pv-no">${p.order}</span>
            <span class="mh-pv-name">${esc(p.name)}${p.captain ? ` <b class="mh-pv-mark">C</b>` : ""}${p.keeper ? ` <b class="mh-pv-mark mh-pv-wk">WK</b>` : ""}</span>
            <span class="mh-pv-role">${p.roleTag}</span>
            <span class="mh-pv-style">${esc(p.style || p.hand)}</span>
            <span class="mh-pv-skills">${bar(p.bat, "bat")}${bar(p.bowl, "bowl")}</span>
          </div>`).join("");
        const chips = [`Batting ${Math.round(t.batting)}`, `Pace ${Math.round(t.paceAttack)}`, `Spin ${Math.round(t.spinAttack)}`,
          `Bats to #${t.depthTo}`, `${t.bowlingOptions} bowling options`, `${t.attackKind} attack`];
        return `<div class="mh-pv-teamhead" style="${colors(t.team)}">${badge(t.team)}<div><div class="mh-pv-kicker">${batsFirst ? "Batting first" : "Bowling first"}</div>
            <div class="mh-pv-title">${esc(t.team.name)} XI</div></div></div>
          <div class="mh-pv-tags">${chips.map((c) => `<span class="mh-chip">${esc(c)}</span>`).join("")}</div>
          <div class="mh-pv-key"><span>${bar(100, "bat")} Batting</span><span>${bar(100, "bowl")} Bowling</span></div>
          <div class="mh-pv-xi">${rows}</div>`;
      }
      case "balance": {
        const rows = pv.comparison.map((c, k) => {
          const split = Math.max(12, Math.min(88, 50 + (c.a - c.b) * 2.5));
          const lead = c.a > c.b + 1.5 ? "a" : c.b > c.a + 1.5 ? "b" : "";
          return `<div class="mh-pv-cmp" style="animation-delay:${(0.1 + k * 0.15).toFixed(2)}s">
            <span class="mh-pv-num ${lead === "a" ? "lead" : ""}">${Math.round(c.a)}</span>
            <span class="mh-pv-split" style="${colors(a)}"><i class="l" style="width:${split.toFixed(1)}%"></i><i class="r" style="--c1:${b.kits?.limited?.primary ?? "#789"}"></i><em>${esc(c.label)}</em></span>
            <span class="mh-pv-num ${lead === "b" ? "lead" : ""}">${Math.round(c.b)}</span>
          </div>`;
        }).join("");
        const fav = pv.favourite ? `<b>${esc(pv.favourite.team.name)}</b> favourites · ${pv.favourite.pct}%` : "Too close to call";
        const battle = pv.first.bestBatter && pv.second.bestBowler
          ? `<div class="mh-pv-battle"><span class="mh-pv-kicker">Battle to watch</span><div>${esc(pv.first.bestBatter.name)} <small>${esc(a.shortName)}</small> <span class="mh-pv-vs">v</span> ${esc(pv.second.bestBowler.name)} <small>${esc(b.shortName)}</small></div></div>` : "";
        return `<div class="mh-pv-kicker">Team balance</div>
          <div class="mh-pv-h2h"><span>${badge(a)}${esc(a.name)}</span><span>${esc(b.name)}${badge(b)}</span></div>
          ${rows}
          <div class="mh-pv-verdict"><div><span class="mh-pv-kicker">On paper</span><div>${fav}</div></div>${battle}<div><span class="mh-pv-kicker">Par score</span><div>${pv.par}</div></div></div>`;
      }
    }
    return "";
  }

  _formatName() {
    const rules = this.cfg.rules;
    if (this.cfg.practice !== PracticeMode.None) return "Practice";
    return rules.format === MatchFormat.Test ? "Test match" : `${rules.oversPerInnings}-over ${rules.format === MatchFormat.T20 ? "T20" : "ODI"}`;
  }

  // ---- Scoreboard -----------------------------------------------------------------------------

  /** The striker's state and what the fielding side has learned about them; the bowler's spell. */
  _drawForm() {
    const H = this._hud;
    const S = this.s;
    const form = S.innings ? S.strikerForm : null;
    if (!show(H.form, !!form && S.state !== SessionState.Finished)) return;
    const focus = form.effectiveFocus;
    const hue = Math.round(Mathf.clamp01((focus - 0.3) / 0.6) * 110);
    const tags = form.describe().map((t) => `<span class="mh-chip">${esc(t)}</span>`).join("");
    const names = (list) => list.map((w) => WeaknessNames[w.kind]).join(" and ");
    let weak;
    if (S.userBatting) {
      weak = `<span class="mh-weak mh-weak-own">Your weak spot: ${esc(names(form.weaknesses))}</span>`;
    } else if (form.known.length) {
      weak = `<span class="mh-weak">Spotted: struggles against ${esc(names(form.known))}</span>`;
    } else {
      weak = S.userBowling ? `<span class="mh-weak mh-dimtxt">No weakness spotted yet: vary line, length and pace</span>` : "";
    }
    const bowlerId = S.innings.currentBowlerId;
    const tired = S.bowlerFatigue(bowlerId);
    const spell = tired > 0.05 ? `<span class="mh-weak mh-dimtxt">${esc(S.bowler?.shortName ?? "Bowler")} tiring · ${S.spellOvers(bowlerId)}-over spell</span>` : "";
    const riled = S.bowlerRiled(bowlerId);
    const bname = esc(S.bowler?.shortName ?? "Bowler");
    const mood = riled == null ? "" : riled.needle > 0.1 ? `<span class="mh-weak">${bname} rattled by the chat</span>`
      : riled.fire > 0.1 ? `<span class="mh-weak-own">${bname} fired up</span>` : "";
    html(H.form, `<div class="mh-form-row"><span class="mh-form-label">Focus</span><span class="mh-focus"><i style="width:${Math.round(focus * 100)}%;background:hsl(${hue} 75% 50%)"></i></span>${tags}</div>${weak}${spell}${mood}`);
  }

  _drawScoreBug() {
    const H = this._hud;
    const sc = this.score;
    const practice = this.cfg.practice !== PracticeMode.None;
    const expanded = !this.settings.compactScore;
    if (H.bugDetails._shown !== expanded) {
      show(H.bugDetails, expanded);
      cls(H.bug, "mh-compact", !expanded);
      H.bugToggle.setAttribute("aria-expanded", String(expanded));
      txt(H.bugAction, expanded ? "Minimize" : "Details");
    }
    show(H.practiceStats, practice);
    show(H.bugMain, !practice);
    if (practice) {
      txt(H.practiceStats, `Nets · Balls ${this.practiceBalls} · Runs ${this.practiceRuns} · Out ${this.practiceOuts}`);
    } else {
      txt(H.bugTeam, sc.battingShort);
      txt(H.bugScore, sc.score);
      txt(H.bugOvers, `(${sc.overs})`);
      if (show(H.bugPhase, !!sc.phase)) txt(H.bugPhase, sc.phase);
      if (show(H.bugTarget, sc.target != null)) txt(H.bugTarget, `Target ${sc.target}`);
    }
    if (!expanded) return;
    show(H.bugPlayers, !practice);
    show(H.bugSituation, !practice);
    show(H.over, !practice);
    if (show(H.practiceLine, practice)) {
      show(H.form, false);
      txt(H.practiceLine, [sc.striker.trim(), sc.bowler].filter(Boolean).join(" · "));
      return;
    }
    html(H.bugStriker, sc.strikerName ? `<span class="mh-strike">▶</span><span class="mh-name">${esc(sc.strikerName)}</span><span class="mh-fig">${esc(sc.strikerFigures)}</span>` : "");
    html(H.bugNonStriker, sc.nonStrikerName ? `<span class="mh-strike"></span><span class="mh-name">${esc(sc.nonStrikerName)}</span><span class="mh-fig">${esc(sc.nonStrikerFigures)}</span>` : "");
    html(H.bugBowler, sc.bowlerName ? `<span class="mh-name">${esc(sc.bowlerName)}</span><span class="mh-fig">${esc(sc.bowlerFigures)}</span>` : "");
    txt(H.bugSituation, sc.situation);
    this._drawForm();

    const balls = this.thisOver.slice(-10);
    const key = balls.join("|");
    if (H.overBalls._k !== key) {
      H.overBalls._k = key;
      H.overBalls.textContent = "";
      for (const b of balls) {
        const kind = b === "W" ? "mh-ball-w" : b === "4" || b === "6" ? "mh-ball-b" : "";
        h("span", `mh-ball ${kind}`, H.overBalls, b);
      }
    }
  }

  _drawTopButtons() {
    const H = this._hud;
    cls(H.scoreBtn, "mh-sel", this._showCard);
    const canField = this.canEditField;
    show(H.fieldBtn, canField);
    show(H.skipBtn, !canField && ((this.phase === Phase.Flight && this._report != null) || this.phase === Phase.Outcome || this.phase === Phase.Replay));
    txt(H.camLine, `Camera: ${CAMERA_NAMES[this.settings.camera] ?? nameOf(DeliveryCamera, this.settings.camera)}  ·  C cycles · Tab scorecard · Esc menu`);
  }

  _drawBanner(allowed) {
    const H = this._hud;
    if (!show(H.banner, allowed && !!this.banner)) return;
    const age = Time.time - this.bannerTime;
    const a = Mathf.clamp01(1 - (age - 1.6) / 0.6);
    const pop = 1 + 0.25 * Math.exp(-age * 10);
    txt(H.bannerMain, this.banner);
    if (show(H.bannerSub, !!this.bannerSub)) txt(H.bannerSub, this.bannerSub);
    H.banner.style.opacity = a.toFixed(3);
    H.banner.style.setProperty("--pop", pop.toFixed(3));
    H.banner.style.setProperty("--banner-color", this.bannerColor.toCss());
  }

  /** The Sledge button: ready, said this ball, or spent for the over, plus any umpire's warning. */
  _drawSledge(b, bowling) {
    const S = this.s;
    const warned = S.sledgeWarned(bowling);
    const state = this.sledgeQueued ? "Said it" : this.canSledge ? "Sledge" : "Next over";
    const sub = this.sledgeQueued ? "" : warned ? "Warned" : "G";
    html(b, `${state}${sub ? `<small class='${sub === "G" ? "mh-key" : "mh-warn"}'>${sub}</small>` : ""}`);
    b.disabled = !this.canSledge && !this.sledgeQueued;
    cls(b, "mh-sel", this.sledgeQueued);
    b.title = bowling ? "Have a word with the batter: it may cost them focus, or fire them up" : "Have a word with the bowler: it may put them off their line, or fire them up";
  }

  _drawCaption(allowed) {
    const H = this._hud;
    const chirp = Time.time - this.sledgeLineAt;
    if (allowed && chirp < 2.6 && this.sledgeLine && !(this.voice?.captionTime > this.sledgeLineAt)) {
      show(H.caption, true);
      txt(H.caption, this.sledgeTarget ? `To ${this.sledgeTarget} — ${this.sledgeLine}` : this.sledgeLine);
      H.caption.style.opacity = Mathf.clamp01((2.6 - chirp) * 2).toFixed(3);
      return;
    }
    const v = this.voice;
    const caption = v?.caption;
    const age = v ? Time.time - (v.captionTime ?? 0) : 99;
    if (!show(H.caption, allowed && !!caption && this.settings.commentary && age <= 6)) return;
    txt(H.caption, caption);
    H.caption.style.opacity = Mathf.clamp01(6 - age).toFixed(3);
  }

  _drawTiming() {
    const H = this._hud;
    const t = this.timingFeedback;
    txt(H.timing, `Timing: ${t}`);
    const kind = t.startsWith("Perfect") ? "good" : t.startsWith("Good") ? "ok" : t.startsWith("Left") ? "neutral" : "bad";
    if (H.timing._kind !== kind) {
      H.timing._kind = kind;
      H.timing.dataset.kind = kind;
    }
  }

  _drawCard(card) {
    const H = this._hud;
    const key = card.title + card.rows.map((r) => r.key + r.action).join("|");
    if (H.card._k === key) return;
    H.card._k = key;
    H.card.textContent = "";
    h("div", "mh-h2", H.card, card.title);
    const list = h("div", "mh-keys", H.card);
    for (const r of card.rows) {
      const row = h("div", "mh-keyrow", list);
      h("span", "mh-keycap", row, r.key);
      h("span", "mh-keyaction", row, r.action);
    }
    if (card.tip) h("div", "mh-small mh-tip", H.card, card.tip);
  }

  // ---- Bowling -------------------------------------------------------------------------------

  _drawBowlerPicker() {
    const H = this._hud;
    const S = this.s;
    const list = S.availableBowlers();
    const inn = S.innings;
    const key = `${inn.currentOver}|${list.map((p) => p.id).join(",")}|${inn.bowlers.map((b) => b.legalBalls + ":" + b.runs).join(",")}`;
    if (H.picker._k === key) return;
    H.picker._k = key;
    H.picker.textContent = "";
    h("div", "mh-h2", H.picker, `Over ${inn.currentOver + 1} — choose your bowler`);
    const col = h("div", "mh-col mh-picklist", H.picker);
    for (const p of list) {
      const card = inn.bowlers.find((b) => b.playerId === p.id);
      const figs = card == null ? "—" : `${card.oversText}-${card.maidens}-${card.runs}-${card.wickets}`;
      btn(col, `<span class="mh-pick-name">${esc(p.shortName)}</span><small>${esc(typeName(p.bowling.type))} · ${p.bowling.paceKph} km/h · ${figs}</small>`,
        () => this.startOver(p.id), "mh-pick");
    }
    btn(col, "Let the captain decide", () => this.startOver(null), "mh-pick mh-dimbtn");
  }

  /** Effort as the speed it should come out at (the planner's formula, before release noise). */
  _paceText(effort) {
    const skills = this.s.bowler?.bowling;
    const profile = DeliveryProfiles.get(this.bowling.delivery);
    if (!skills || !profile) return `${Math.round(effort * 100)}%`;
    const base = skills.paceKph > 0 ? skills.paceKph : DeliveryProfiles.isSpin(skills.type) ? 88 : 130;
    const kph = base * profile.speedFactor * (0.9 + 0.14 * effort);
    return `${Math.round(kph)} km/h${effort > 0.85 ? " ⚠" : ""}`;
  }

  _drawBowlingPanel() {
    const H = this._hud;
    const S = this.s;
    const b = this.bowling;
    const n = b.repertoire.length;
    const deliveryName = (d) => DeliveryProfiles.get(d)?.displayName ?? "";
    if (!this.bowlingOptionsOpen) {
      html(H.bowlName, `<small class='mh-key'>${b.deliveryIndex + 1}</small> ${esc(n ? deliveryName(b.repertoire[b.deliveryIndex]) : "")}`);
      H.pace.sync();
      html(H.move.name, `${movementLabel(DeliveryProfiles.get(b.delivery))} <kbd>[</kbd><kbd>]</kbd>`);
      H.move.sync();
      txt(H.sideBtn, b.side === BowlingSide.OverTheWicket ? "Over" : "Round");
      const m = this.movement;
      const loose = DeliveryPlanner.looseness(DeliveryProfiles.get(b.delivery), b.variation) > 0;
      const move = m ? movementText(m, loose) : "";
      txt(H.bowlHint, `${S.bowler.shortName} to ${S.striker.shortName} · ${move || "drag the marker or WASD for line and length"}`);
      return;
    }
    const bowler = S.bowler;
    txt(H.optsTitle, `${bowler.shortName} · ${typeName(bowler.bowling.type)} · to ${S.striker.shortName} (${S.striker.battingHand === Handedness.Right ? "RHB" : "LHB"})`);
    const key = `${b.repertoire.join(",")}`;
    if (H.optsDeliveries._k !== key) {
      H.optsDeliveries._k = key;
      H.optsDeliveries.textContent = "";
      H.deliveryBtns = b.repertoire.map((d, i) => btn(H.optsDeliveries, `<small class='mh-key'>${i + 1}</small> ${esc(deliveryName(d))}`, () => b.select(i), "mh-delivery"));
    }
    H.deliveryBtns?.forEach((e, i) => cls(e, "mh-sel", i === b.deliveryIndex));
    H.effort.sync();
    H.variation.sync();
    txt(H.optSide, b.side === BowlingSide.OverTheWicket ? "Over the wicket" : "Round the wicket");
    txt(H.optCrease, CREASE_NAMES[b.crease] ?? nameOf(CreasePosition, b.crease));
    const len = Geometry.strikerStumpsZ - b.targetZ;
    txt(H.optLength, `Length: ${nameOf(LengthBand, Bands.length(b.targetZ))} (${len.toFixed(1)} m)`);
  }

  _drawReleaseMeter() {
    const H = this._hud;
    const hit = this.bowling.releaseMeterHit;
    const needle = hit ?? this.runUpProgress;
    H.needle.style.left = `${(needle * 100).toFixed(2)}%`;
    txt(H.releaseLabel, hit != null ? "Released" : "Press Space / tap in the green to release");
  }

  // ---- Batting --------------------------------------------------------------------------------

  _drawBattingHelp() {
    const H = this._hud;
    const aimDeg = this.batting.aimDeg;
    const touch = this.settings.controls === ControlPreset.Touch;
    // On touch the flick itself aims, so there is nothing to show until the swing.
    const aim = touch ? "Aim: flick where you want it, faster = harder"
      : aimDeg != null ? `Aim: ${this.constructor.aimRegion(aimDeg)} (${Math.round(aimDeg)}°)`
      : `Aim: auto (${this.settings.controls === ControlPreset.Mouse ? "point at the ground" : "hold arrows / WASD"} to choose)`;
    const f = this.aimField;
    const field = !f ? ""
      : `   ·   Along the ground: ${f.ground ? (f.ground.keeper ? "straight to the keeper" : `fielder at ${f.ground.region}`) : "gap"}   ·   In the air: ${f.air ? `deep fielder at ${f.air.region}` : "clear to the rope"}`;
    txt(H.aim, `${aim}${field}${touch ? "" : "   ·   H: controls"}`);
    if (!touch) {
      const level = this.batting.effectivePower;
      H.powerBtns.forEach((b, i) => cls(b, "mh-sel", i === level));
      return;
    }
    cls(H.loftBtn, "mh-sel", this.batting.touchLoft);
    cls(H.frontBtn, "mh-sel", this.batting.touchFoot === Footwork.Front);
    cls(H.backBtn, "mh-sel", this.batting.touchFoot === Footwork.Back);
  }

  /** RUN is coloured by how the run looks right now; the dot is the batters between the creases. */
  _drawRunning() {
    const H = this._hud;
    const f = this._report.fielding, t = this._sinceContact;
    const { crossed, k } = this._runPosition();
    const done = f.legs.filter((l) => !l.back && l.end <= t).length;
    const under = f.legs.some((l) => t >= l.start && t < l.end);
    const odds = this.runOdds, queued = this.runQueued, open = this.canRun;
    const word = queued ? "Next run called" : !open ? "No time" : odds === "safe" ? "Safe" : odds === "tight" ? "Tight" : "Risky";
    html(H.runBtn, `RUN${done + (under ? 1 : 0) > 0 ? ` ${done + (under ? 2 : 1)}` : ""}<small>${word}<span class='mh-key'> · R</span></small>`);
    if (H.runBtn.dataset.odds !== odds) H.runBtn.dataset.odds = odds;
    H.runBtn.disabled = !open;
    H.goBackBtn.disabled = !this.canGoBack;
    const ballWord = t < f.collectTime ? "Ball in the field" : "Throw coming in";
    txt(H.runInfo, `${done === 0 ? "" : `${done} run${done > 1 ? "s" : ""} · `}${ballWord}`);
    H.runDot.style.left = `${((crossed ? 1 - k : k) * 100).toFixed(1)}%`;
  }

  // ---- Field editor ------------------------------------------------------------------------------

  async _changeSavedFields(change, message) {
    if (this._fieldBusy) return;
    const session = this._fieldSession;
    const showMessage = (note) => {
      if (this.fieldEditing && this._fieldSession === session) this._fieldNote = note;
    };
    this._fieldBusy = true;
    showMessage("Updating shared fields…");
    try {
      const result = await change();
      if (this.fieldEditing && this._fieldSession === session) showMessage(message(result));
    } catch (error) {
      showMessage(error.message);
    } finally {
      this._fieldBusy = false;
    }
  }

  _drawFieldEditor() {
    const H = this._hud;
    const labels = this.fieldLabels();
    while (H.fieldLabelPool.length < labels.length) {
      const e = h("div", "mh-flabel", H.fieldLabels);
      e._name = h("div", "mh-flabel-name", e);
      e._player = h("div", "mh-flabel-player", e);
      H.fieldLabelPool.push(e);
    }
    H.fieldLabelPool.forEach((e, i) => {
      const l = labels[i];
      if (!show(e, !!l)) return;
      txt(e._name, l.name);
      txt(e._player, l.player);
      cls(e, "mh-dragging", l.dragging);
      // Deep fielders near a narrow screen's edge keep their whole label on screen.
      const half = (e.offsetWidth || 0) / 2 + 4;
      const x = Math.min(Math.max(l.x, half), window.innerWidth - half);
      e.style.transform = `translate(${x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, calc(-100% - 2px))`;
    });
    if (H.savedFields._v !== SavedFields.version) {
      H.savedFields._v = SavedFields.version;
      H.savedFields.textContent = "";
      const saved = SavedFields.list();
      for (const { key, field } of saved) {
        const row = h("div", "mh-savedfield", H.savedFields);
        btn(row, esc(field.name), () => { this.applyPreset(field); this._fieldNote = `Using “${field.name}”.`; });
        if (key) {
          btn(row, "×", () => {
            if (!this._fieldBusy && confirm(`Delete “${field.name}” from shared fields on every device?`)) {
              void this._changeSavedFields(() => SavedFields.remove(key), () => `Deleted “${field.name}”.`);
            }
          }, "mh-del").setAttribute("aria-label", `Delete ${field.name}`);
        }
      }
      if (!saved.length) h("div", "mh-small mh-dim mh-nosaved", H.savedFields, "None yet: set a field, name it and save it.");
    }
    H.saveField.disabled = this._fieldBusy;
    if (document.activeElement !== H.saveName) H.saveName.placeholder = SavedFields.suggestName();
    cls(H.fieldPanel, "mh-folded", this._fieldPanelFolded);
    html(H.fieldFold, this._fieldPanelFolded ? "Show ▴" : "Hide ▾");
    H.fieldFold.setAttribute("aria-expanded", String(!this._fieldPanelFolded));
    const f = this.editingField;
    txt(H.keeperBtn, f?.keeperStandingUp ? "Keeper: standing up" : "Keeper: standing back");
    txt(H.viewBtn, this.groundView ? "View: ground level" : "View: overhead");
    const issues = this.fieldIssues();
    const legal = issues.length === 0 ? "Field is legal." : issues.join("\n");
    txt(H.fieldIssues, this._fieldNote ? `${this._fieldNote}\n${legal}` : legal);
    cls(H.fieldIssues, "mh-bad", issues.length > 0);
    cls(H.fieldIssues, "mh-good", issues.length === 0);
    H.doneBtn.disabled = issues.length > 0;
  }

  // ---- Breaks, result, pause, scorecard --------------------------------------------------------

  _lines(el, lines) {
    const key = lines.join("|");
    if (el._k === key) return;
    el._k = key;
    el.textContent = "";
    for (const l of lines) h("div", "mh-line", el, l);
  }

  _drawInningsBreak() {
    const H = this._hud;
    this._lines(H.brkLines, this.score?.inningsSummaries ?? []);
    const fo = this.canEnforceFollowOn;
    show(H.brkFollow, fo);
    show(H.brkRowFollow, fo);
    show(H.brkRow, !fo);
    cls(H.brkCardBtn, "mh-sel", this._showCard);
  }

  _drawFinished() {
    const H = this._hud;
    txt(H.finResult, this.score?.result ?? "");
    this._lines(H.finLines, this.score?.inningsSummaries ?? []);
    cls(H.finCardBtn, "mh-sel", this._showCard);
    txt(H.finExit, this.cfg.tournament != null ? "Back to tournament" : "Main menu");
  }

  _drawPause() {
    const H = this._hud;
    const S = this.s;
    const between = this.phase === Phase.PreBall || this.phase === Phase.PreOver || this.phase === Phase.Outcome || this.phase === Phase.InningsBreak;
    const live = this.cfg.practice === PracticeMode.None && S.state !== SessionState.Finished;
    H.pSimOver.disabled = H.pSimInn.disabled = H.pSimMatch.disabled = !(between && live);
    for (const b of [H.pSimOver, H.pSimInn, H.pSimMatch, H.pAssist]) show(b, !this.online);
    show(H.pDeclare, !this.cfg.rules.isLimitedOvers && this.userBattingNow);
    const rejoinable = !!this.online && !this.finished;
    txt(H.pQuit, rejoinable ? `Leave for now · rejoin with ${this.online.code}` : "Quit to menu");
    show(H.pAbandon, rejoinable);
    H.pDeclare.disabled = !between;
    html(H.pControls, `<span>Controls</span><b>${CONTROL_NAMES[this.settings.controls] ?? ""}</b>`);
    html(H.pAssist, `<span>Timing assist</span><b>${ASSIST_NAMES[this.settings.assist] ?? nameOf(AssistLevel, this.settings.assist)}</b>`);
    H.pSpeed.sync();
    html(H.pMarker, `<span>Show bounce marker when batting</span><b>${this.settings.showPitchMarkerWhenBatting ? "On" : "Off"}</b>`);
    cls(H.pMarker, "mh-sel", this.settings.showPitchMarkerWhenBatting);
    html(H.pCommentary, `<span>Commentary</span><b>${this.settings.commentary ? "On" : "Off"}</b>`);
    cls(H.pCommentary, "mh-sel", this.settings.commentary);
    html(H.pRunning, `<span>Call your own runs</span><b>${this.settings.manualRunning ? "On" : "Off"}</b>`);
    cls(H.pRunning, "mh-sel", this.settings.manualRunning);
    html(H.pReplays, `<span>Replays</span><b>${this.settings.replays ? "On" : "Off"}</b>`);
    cls(H.pReplays, "mh-sel", this.settings.replays);
  }

  _drawScorecard() {
    const H = this._hud;
    const S = this.s;
    const list = S.match.inningsList;
    const idx = this._cardInnings < 0 || this._cardInnings >= list.length ? list.length - 1 : this._cardInnings;
    const inn = list[idx];
    const key = `${idx}/${list.length}/${inn.runs}/${inn.wickets}/${inn.legalBalls}/${inn.extras.total}/${inn.isComplete}/${inn.strikerIndex}/${inn.nonStrikerIndex}`;
    if (H.sc._k === key) return;
    H.sc._k = key;
    H.sc.textContent = "";
    const head = h("div", "mh-sc-head", H.sc);
    h("div", "mh-h2", head, `${S.teamById(inn.battingTeamId).name} — ${inn.runs}/${inn.wickets} (${inn.oversText} ov)`);
    const tabs = h("div", "mh-sc-tabs", head);
    for (let i = 0; i < list.length; i++) {
      const b = btn(tabs, String(i + 1), () => { this._cardInnings = i; }, "mh-tab");
      cls(b, "mh-sel", i === idx);
    }
    btn(tabs, "Close", () => { this._showCard = false; });
    const table = (cols, rows, numFrom) => {
      const t = h("table", "mh-table", H.sc);
      const tr = h("tr", "", h("thead", "", t));
      cols.forEach((c, i) => h("th", i >= numFrom ? "mh-num" : "", tr, c));
      const tb = h("tbody", "", t);
      for (const r of rows) {
        const row = h("tr", "", tb);
        r.forEach((c, i) => h("td", i >= numFrom ? "mh-num" : "", row, c));
      }
    };
    const bat = inn.batters.filter((b) => b.batted).map((c) => {
      const p = S.p(c.playerId);
      const how = c.dismissal != null ? this._dismissalText(c.dismissal) : inn.isComplete ? "not out" : (c === inn.striker || c === inn.nonStriker) ? "batting" : "not out";
      return [p?.shortName ?? c.playerId, how, String(c.runs), String(c.balls), String(c.fours), String(c.sixes), c.strikeRate.toFixed(1)];
    });
    table(["Batter", "", "R", "B", "4s", "6s", "SR"], bat, 2);
    const e = inn.extras;
    h("div", "mh-small mh-extras", H.sc, `Extras ${e.total} (w ${e.wides}, nb ${e.noBalls}, b ${e.byes}, lb ${e.legByes}${e.penalty ? `, pen ${e.penalty}` : ""})`);
    const bowl = inn.bowlers.map((b) => [S.p(b.playerId)?.shortName ?? b.playerId, b.oversText, String(b.maidens), String(b.runs), String(b.wickets), b.economy.toFixed(2)]);
    table(["Bowler", "O", "M", "R", "W", "Econ"], bowl, 1);
  }

  _dismissalText(d) {
    const S = this.s;
    const bowler = () => S.p(d.bowlerId)?.shortName ?? "";
    const fielder = () => S.p(d.fielderId)?.shortName ?? "";
    switch (d.type) {
      case DismissalType.Bowled: return `b ${bowler()}`;
      case DismissalType.Caught: return d.fielderId === d.bowlerId ? `c & b ${bowler()}` : `c ${fielder()} b ${bowler()}`;
      case DismissalType.Lbw: return `lbw b ${bowler()}`;
      case DismissalType.Stumped: return `st ${fielder()} b ${bowler()}`;
      case DismissalType.RunOut: return `run out (${fielder()})`;
      default: return nameOf(DismissalType, d.type);
    }
  }
}
