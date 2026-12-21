// Owns settings, roster, saved selections and tournaments, and switches between screens. The
// screens themselves live in Menus.js, Portal.js and TournamentScreens.js (the C# partial class).

import { Engine } from "./Engine.js";
import { Input } from "./Input.js";
import { Mathf } from "./Unity.js";
import { AppScreen, Routes, routeOf } from "./AppScreen.js";
import { GameSettings } from "./GameSettings.js";
import { RosterStore } from "./RosterStore.js";
import { Ui, el } from "../ui/Ui.js";
import { AudioDirector } from "../audio/AudioDirector.js";
import { CommentaryPlayer } from "../audio/CommentaryPlayer.js";
import { Menus } from "./Menus.js";
import { Portal } from "./Portal.js";
import { TournamentScreens } from "./TournamentScreens.js";
import { OnlineScreens } from "./OnlineScreens.js";
import { makeEnum } from "../../sim/core/Enum.js";
import { randomSeed } from "../../sim/core/SimRandom.js";
import { DefaultContent } from "../../sim/data/DefaultContent.js";
import { MatchFormat, PitchType } from "../../sim/model/Enums.js";
import { MatchSquad } from "../../sim/model/Roster.js";
import { PitchConditions } from "../../sim/physics/PitchConditions.js";
import { MatchSession, MatchSetup, SessionState } from "../../sim/play/MatchSession.js";
import { FormatRules, PowerplayPhase } from "../../sim/rules/FormatRules.js";
import { Tournament, TournamentKind } from "../../sim/tournaments/Tournament.js";

export { AppScreen };

// Presentation modules owned by other parts of the port. Loaded with guards so the menus still
// work (and say why matches can't start) if WebGL or one of them is unavailable.
const Mods = {
  MatchController: null,
  MatchConfig: null,
  PracticeMode: makeEnum("None", "Batting", "Bowling"),
  CameraDirector: null,
  CamMode: null,
  StadiumBuilder: null,
  Competition: makeEnum("International", "Franchise", "TestCricket"),
  errors: [],
};

async function optional(path, take) {
  try {
    take(await import(path));
  } catch (e) {
    Mods.errors.push(`${path}: ${e.message}`);
    console.warn(`Optional module ${path} failed to load`, e);
  }
}

const SelectionsKey = "cricket.selections";
const TournamentKey = "cricket.tournament";

export class GameApp {
  /** @type {GameApp} */
  static instance = null;
  static Mods = Mods;

  /** Loads the match/world modules; call once before constructing GameApp. */
  static async loadModules() {
    await Promise.all([
      optional("../characters/Kit.js", (m) => { if (m.Competition) Mods.Competition = m.Competition; }),
      optional("../match/MatchConfig.js", (m) => { Mods.MatchConfig = m.MatchConfig; Mods.PracticeMode = m.PracticeMode ?? Mods.PracticeMode; }),
      optional("../match/CameraDirector.js", (m) => { Mods.CameraDirector = m.CameraDirector; Mods.CamMode = m.CamMode; }),
      optional("../world/StadiumBuilder.js", (m) => { Mods.StadiumBuilder = m.StadiumBuilder; }),
      optional("../match/MatchController.js", (m) => { Mods.MatchController = m.MatchController; }),
    ]);
  }

  /**
   * @param {HTMLElement} uiRoot the #ui container for menus
   * @param {{ webgl: boolean }} opts
   */
  constructor(uiRoot, { webgl = true } = {}) {
    GameApp.instance = this;
    this.ui = uiRoot;
    this.webgl = webgl;
    this.settings = GameSettings.load();
    this.roster = RosterStore.load();
    /** @type {Tournament|null} */
    this.tournament = null;
    this.tournamentUserTeamId = null;
    this._current = AppScreen.MainMenu;
    this._match = null;
    this._backdrop = null;
    /** @type {Map<string, MatchSquad>} */
    this._selections = new Map();
    this._busy = null;
    this._initScreenState();
    this._loadSelections();
    this._loadTournament();

    if (GameSettings.loadError) Ui.notice("Saved settings couldn't be read, so the defaults are back.");
    if (RosterStore.loadError) Ui.notice(`Your edited roster couldn't be read (${RosterStore.loadError}). Using the default roster.`);

    this._director = null;
    if (webgl && Mods.CameraDirector) {
      try {
        this._director = new Mods.CameraDirector();
        this._director.attach();
      } catch (e) {
        console.error(e);
        this._director = null;
      }
    }
    this._audio = new AudioDirector();
    this._audio.settings = this.settings;
    this._voice = new CommentaryPlayer();
    this._voice.settings = this.settings;
    Ui.onClick = () => this._audio.click();
    this.showBackdrop();

    window.addEventListener("hashchange", () => this._applyHash());
  }

  /** Per-screen form state (the C# private fields), kept across visits like the IMGUI version. */
  _initScreenState() {
    this._qmFormat = 0; this._qmOvers = 1; this._qmKind = 0; this._qmHome = 0; this._qmAway = 1;
    this._qmControl = 0; this._qmStadium = -1; this._qmPitch = 0; this._qmTime = 0;
    this._prMode = 0; this._prKind = 0; this._prTeam = 0; this._prOppTeam = 1; this._prOpp = 0; this._prStadium = 0;
    this._tnKind = 0; this._tnTeam = 0; this._tnOpp = 1; this._tnTests = 2;
    this._hubStage = null;
    this._portalTeam = 0; this._portalPlayer = null; this._portalSquad = null; this._portalSquadTeam = null;
    this._portalPane = "squad";
    this._online = null; this._onCode = null; this._onName = null; this._onRooms = null; this._onRoomsKey = ""; this._onRoomsTimer = null; this._onPicking = false;
  }

  get current() { return this._current; }
  set current(v) {
    this._current = v;
    this._screenVisit = (this._screenVisit ?? 0) + 1;
    this._render(true);
  }

  get match() { return this._match; }
  get audio() { return this._audio; }
  get voice() { return this._voice; }
  get director() { return this._director; }

  /** Opens the screen named by location.hash (#quick, #portal, …). */
  start() {
    if (!this._applyHash(true)) this.current = AppScreen.MainMenu;
    this.resumeOnline();
  }

  _applyHash(force = false) {
    const key = location.hash.replace(/^#\/?/, "").split(/[?&]/)[0];
    const code = key.match(/^online\/([A-Za-z]{4})$/);
    if (code && this._current !== AppScreen.InMatch) { this.openOnline(code[1].toUpperCase()); return true; }
    if (this._current === AppScreen.InMatch || !(key in Routes)) return false;
    let screen = Routes[key];
    if (screen === AppScreen.TournamentHub && !this.tournament) screen = AppScreen.TournamentNew;
    if (force || screen !== this._current) this.current = screen;
    return true;
  }

  // ---- Rendering ------------------------------------------------------------------------------

  /** Re-renders the current screen after a state change, keeping focus and scroll positions. */
  refresh() { this._render(false); }

  _render(entering) {
    const inMatch = this._current === AppScreen.InMatch;
    document.body.classList.toggle("in-match", inMatch);
    document.body.classList.toggle("in-menu", !inMatch);
    Input.blocked = !inMatch;
    const route = routeOf(this._current);
    if (location.hash.slice(1) !== route) history.replaceState(null, "", `#${route}`);
    if (inMatch) {
      this.ui.hidden = true;
      this.ui.replaceChildren();
      return;
    }
    this.ui.hidden = false;
    const scroll = {};
    if (!entering) for (const n of this.ui.querySelectorAll("[data-scroll]")) scroll[n.dataset.scroll] = n.scrollTop;
    const winScroll = this.ui.scrollTop;
    const node = this._draw();
    this.ui.replaceChildren(node);
    if (this._busy) this.ui.append(el("div", { class: "busy", role: "status" }, el("div", { class: "busy-card" }, el("span", { class: "spinner" }), this._busy)));
    if (entering) {
      this.ui.scrollTop = 0;
      const first = this.ui.querySelector("[data-autofocus]") || this.ui.querySelector(".btn-primary") || this.ui.querySelector("button, select, input, a");
      // Don't pop the on-screen keyboard or a focus ring on touch screens.
      if (first && !matchMedia("(pointer: coarse)").matches) first.focus({ preventScroll: true });
    } else {
      this.ui.scrollTop = winScroll;
      for (const n of this.ui.querySelectorAll("[data-scroll]")) if (scroll[n.dataset.scroll] != null) n.scrollTop = scroll[n.dataset.scroll];
      if (!Ui.restoreFocus(this.ui) && this._focusKey) {
        this.ui.querySelector(`[data-focus-key="${CSS.escape(this._focusKey)}"]`)?.focus({ preventScroll: true });
      }
    }
    this._focusKey = null;
  }

  _draw() {
    try {
      switch (this._current) {
        case AppScreen.MainMenu: return this.drawMainMenu();
        case AppScreen.QuickMatch: return this.drawQuickMatch();
        case AppScreen.Practice: return this.drawPractice();
        case AppScreen.TournamentNew: return this.drawTournamentNew();
        case AppScreen.TournamentHub: return this.drawTournamentHub();
        case AppScreen.Portal: return this.drawPortal();
        case AppScreen.Settings: return this.drawSettings();
        case AppScreen.Controls: return this.drawControls();
        case AppScreen.Online: return this.drawOnline();
      }
    } catch (e) {
      console.error(e);
      return Ui.screen({
        title: "Something went wrong",
        body: el("p", { class: "muted", text: e.message }),
        footer: Ui.btn("Main menu", () => { this.current = AppScreen.MainMenu; }, { kind: "primary" }),
      });
    }
    return el("div");
  }

  /** Runs a slow job (simulating fixtures) behind a status card, yielding so the card paints. */
  async runBusy(label, job) {
    if (this._busy) return;
    this._busy = label;
    this.refresh();
    await new Promise((r) => setTimeout(r, 30));
    try {
      await job();
    } catch (e) {
      console.error(e);
      Ui.toast(`Simulation failed: ${e.message}`, true);
    } finally {
      this._busy = null;
      this.refresh();
    }
  }

  // ---- Backdrop -------------------------------------------------------------------------------

  showBackdrop() {
    if (this._backdrop) return;
    const stadium = this.roster.stadium("sabarmati") ?? this.roster.stadiums[0];
    if (this.webgl && Mods.StadiumBuilder && stadium) {
      try {
        this._backdrop = Mods.StadiumBuilder.build(stadium, 70, new PitchConditions(), false);
      } catch (e) {
        console.error("Stadium backdrop failed", e);
      }
    }
    document.body.classList.toggle("no-backdrop", !this._backdrop);
    if (this._director && Mods.CamMode) {
      this._director.boundaryRadius = 70;
      this._director.mode = Mods.CamMode.Orbit;
    }
    this._audio.crowdOn = true;
    this._audio.setTension(0.1);
  }

  hideBackdrop() {
    this._backdrop?.destroy();
    this._backdrop = null;
  }

  // ---- Matches --------------------------------------------------------------------------------

  get canPlayMatches() { return this.webgl && !!Mods.MatchController && !!this._director; }

  startMatch(cfg) {
    if (!this.canPlayMatches) {
      Ui.toast(this.webgl ? "The match engine didn't load, so matches can't start." : "Matches need WebGL, which this browser can't provide.", true);
      return;
    }
    this.hideBackdrop();
    const m = new Mods.MatchController();
    m.settings = this.settings;
    m.audio = this._audio;
    m.voice = this._voice;
    m.director = this._director;
    m.onExit = (mm) => this._endMatch(mm);
    this._match = m;
    try {
      m.begin(cfg);
    } catch (e) {
      console.error(e);
      this._match = null;
      try { m.dispose(); } catch { /* half-built */ }
      this._voice.clear();
      this.showBackdrop();
      Ui.notice(`The match couldn't start: ${e.message}`);
      this.refresh();
      return;
    }
    this.current = AppScreen.InMatch;
  }

  _endMatch(m) {
    const tournament = m.cfg?.tournament != null;
    const net = m.cfg?.online;
    if (net) {
      // Stepping out of a match that's still on keeps the seat, so coming back carries on from the same ball.
      if (m.abandoned || m.finished) { this._forgetOnline(); net.leave(); }
      else { net.detach(); Ui.toast(`Left for now. Rejoin ${net.code} from Play a Friend.`); }
      if (this._online === net) this._online = null;
    }
    try { m.dispose(); } catch (e) { console.error(e); }
    if (this._match === m) this._match = null;
    this._voice.clear();
    this.showBackdrop();
    this.current = tournament && this.tournament ? AppScreen.TournamentHub : AppScreen.MainMenu;
  }

  makeConfig(init) {
    return Mods.MatchConfig ? new Mods.MatchConfig(init) : init;
  }

  selectionFor(team, maxOverseas) {
    const s = this._selections.get(team.id);
    if (s && s.playingXI.length === 11 && s.playingXI.every((id) => this.roster.players.has(id))) return GameApp._clone(s);
    return DefaultContent.pickXI(team, this.roster.players, maxOverseas);
  }

  saveSelection(squad) {
    this._selections.set(squad.teamId, GameApp._clone(squad));
    this._saveSelections();
  }

  clearSelection(teamId) {
    this._selections.delete(teamId);
    this._saveSelections();
  }

  static _clone(s) {
    return new MatchSquad({
      teamId: s.teamId,
      playingXI: [...s.playingXI],
      bench: [...s.bench],
      captainId: s.captainId,
      wicketKeeperId: s.wicketKeeperId,
      impactSubstituteId: s.impactSubstituteId,
    });
  }

  /** Limited-overs rules scaled to a shorter match (powerplays and bowler quotas shrink proportionally). */
  static rulesFor(format, overs, franchise) {
    const rules = format === MatchFormat.T20 ? FormatRules.T20(franchise) : FormatRules.for(format);
    if (!rules.isLimitedOvers || overs === rules.oversPerInnings) return rules;
    const k = overs / rules.oversPerInnings;
    rules.maxOversPerBowler = Math.max(1, Mathf.ceilToInt(rules.maxOversPerBowler * k));
    for (const p of rules.powerplays) {
      p.fromOver = Mathf.roundToInt(p.fromOver * k);
      p.toOver = Math.max(p.fromOver, Mathf.roundToInt((p.toOver + 1) * k) - 1);
    }
    rules.oversPerInnings = overs;
    return rules;
  }

  static practiceRules() {
    return new FormatRules({
      format: MatchFormat.T20,
      oversPerInnings: 1000,
      ballsPerOver: 600,
      maxOversPerBowler: 0,
      freeHitOnNoBall: true,
      powerplays: [new PowerplayPhase(0, 1000, 5)],
    });
  }

  // ---- Simulating other fixtures --------------------------------------------------------------

  simulateFixture(f, t) {
    const home = this.roster.team(f.homeId);
    const away = this.roster.team(f.awayId);
    const rules = t.rules;
    const stadium = this.roster.stadium(f.stadiumId);
    const setup = new MatchSetup({
      rules,
      home,
      away,
      homeSquad: this.selectionFor(home, rules.maxOverseasInXI),
      awaySquad: this.selectionFor(away, rules.maxOverseasInXI),
      players: this.roster.players,
      pitch: new PitchConditions({ type: stadium?.defaultPitch ?? PitchType.Balanced }),
      boundaryRadius: Mathf.clamp(stadium?.averageBoundary ?? 68, 55, 80),
      seed: randomSeed(),
    });
    const session = new MatchSession(setup);
    session.autoToss();
    let guard = 0;
    while (session.state !== SessionState.Finished && guard++ < 8000) session.simulateBall();
    t.record(f, session.match);
  }

  configForFixture(f, t) {
    const home = this.roster.team(f.homeId);
    const away = this.roster.team(f.awayId);
    const rules = t.rules;
    const stadium = this.roster.stadium(f.stadiumId) ?? this.roster.stadiums[0];
    const C = Mods.Competition;
    return this.makeConfig({
      home,
      away,
      homeSquad: this.selectionFor(home, rules.maxOverseasInXI),
      awaySquad: this.selectionFor(away, rules.maxOverseasInXI),
      stadium,
      rules,
      pitch: stadium.defaultPitch,
      night: t.kind !== TournamentKind.TestSeries && stadium.floodlights && Math.random() < 0.6,
      competition: t.kind === TournamentKind.FranchiseLeague ? C.Franchise : t.kind === TournamentKind.TestSeries ? C.TestCricket : C.International,
      userTeamId: this.tournamentUserTeamId,
      tournament: t,
      fixture: f,
      seed: randomSeed(),
    });
  }

  // ---- Persistence ----------------------------------------------------------------------------

  _loadSelections() {
    let text = null;
    try { text = localStorage.getItem(SelectionsKey); } catch { return; }
    if (!text) return;
    try {
      const file = JSON.parse(text);
      for (const s of file.squads ?? []) {
        const squad = MatchSquad.fromJSON(s);
        if (squad.teamId) this._selections.set(squad.teamId, squad);
      }
    } catch (e) {
      console.warn(`Could not load selections: ${e.message}`);
      Ui.notice("Saved team selections couldn't be read; teams will use their default XI.");
    }
  }

  _saveSelections() {
    try {
      localStorage.setItem(SelectionsKey, JSON.stringify({ squads: [...this._selections.values()] }));
    } catch { /* storage full or blocked */ }
  }

  saveTournament() {
    try {
      if (!this.tournament) { localStorage.removeItem(TournamentKey); return; }
      const t = this.tournament;
      const data = typeof t.toJSON === "function" ? t.toJSON() : { ...t, homeGrounds: Object.fromEntries(t.homeGrounds ?? []) };
      localStorage.setItem(TournamentKey, JSON.stringify({ tournament: data, userTeamId: this.tournamentUserTeamId }));
    } catch (e) {
      console.warn(`Could not save tournament: ${e.message}`);
    }
  }

  _loadTournament() {
    let text = null;
    try { text = localStorage.getItem(TournamentKey); } catch { return; }
    if (!text) return;
    try {
      const file = JSON.parse(text);
      const t = Tournament.fromJSON(file.tournament);
      if (!t || !t.fixtures?.length) return;
      if (!t.championId) t.championId = null;
      for (const f of t.fixtures) if (!f.winnerId) f.winnerId = null;
      if (!t.teamIds.every((id) => this.roster.team(id))) throw new Error("it uses teams that aren't in the roster");
      this.tournament = t;
      this.tournamentUserTeamId = file.userTeamId ?? null;
    } catch (e) {
      console.warn(`Could not load tournament: ${e.message}`);
      Ui.notice("Your saved tournament couldn't be read, so it was set aside.");
    }
  }
}

Object.assign(GameApp.prototype, Menus, Portal, TournamentScreens, OnlineScreens);
