// Main menu, Quick Match, Practice Nets, Controls and Settings (GameApp.Menus.cs).

import { AppScreen } from "./AppScreen.js";
import { Ui, el, bowlerTypeName } from "../ui/Ui.js";
import { ControlsHelp } from "../ui/ControlsHelp.js";
import { CommentaryPlayer } from "../audio/CommentaryPlayer.js";
import { pretty } from "../../sim/core/Enum.js";
import { randomSeed } from "../../sim/core/SimRandom.js";
import { Handedness, MatchFormat, PitchType, PlayerRole } from "../../sim/model/Enums.js";

const T20Overs = [2, 5, 10, 20];
const OdiOvers = [5, 10, 20, 50];
const AssistNames = ["Beginner", "Pro", "Legend"];
const ControlNames = ["Classic keys", "Mouse", "Touch / swipe"];

/** Up/down arrows move between the big menu buttons. */
function arrowNav(list) {
  list.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items = [...list.querySelectorAll("button:not([disabled])")];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus();
  });
  return list;
}

function teamOpt(t) {
  return { label: t.name, chip: t.kits?.limited };
}

export const Menus = {
  teamsOfKind(kind) {
    return [...(kind === 0 ? this.roster.internationals : this.roster.franchises)];
  },

  // ---- Main menu ------------------------------------------------------------------------------

  drawMainMenu() {
    const t = this.tournament;
    const item = (title, sub, onClick, primary) => el("button", {
      type: "button", class: "menu-item" + (primary ? " primary" : ""),
      onclick: () => { Ui.click(); onClick(); },
    }, el("span", { class: "menu-item-title", text: title }), sub ? el("span", { class: "menu-item-sub", text: sub }) : null);

    const items = [
      item("Quick Match", "T20, ODI or Test · any teams, venue and conditions", () => { this.current = AppScreen.QuickMatch; }, true),
      item("Practice Nets", "Unlimited balls with timing feedback", () => { this.current = AppScreen.Practice; }),
      item("Play a Friend", "Online 1v1 on two devices · you bat, they bowl", () => { this.openOnline(); }),
    ];
    if (t && !t.isComplete) {
      const n = t.next;
      items.push(item(`Continue: ${t.name}`, n ? `Next: ${n.stage} · ${this.teamName(n.homeId)} v ${this.teamName(n.awayId)}` : "", () => { this.current = AppScreen.TournamentHub; }));
    }
    items.push(
      item("Tournaments", "Franchise league · ODI & T20 World Cups · Test series", () => { this.current = AppScreen.TournamentNew; }),
      item("Management Portal", "Playing XI, batting order and player editor", () => { this.current = AppScreen.Portal; }),
      item("Controls", "Batting, bowling and match keys", () => { this.current = AppScreen.Controls; }),
      item("Settings", "Controls, camera, commentary and sound", () => { this.current = AppScreen.Settings; }),
    );

    return el("div", { class: "screen screen-menu" },
      el("a", { class: "back-link", href: "../", onclick: () => Ui.click() }, "← Game Room"),
      el("div", { class: "menu-col" },
        el("div", { class: "brand" },
          el("div", { class: "brand-kicker" }, el("span", { class: "live-dot" }), "Live · Broadcast cricket"),
          el("h1", { class: "brand-title" }, "Cricket"),
          el("p", { class: "brand-sub", text: "T20 · One-Day · Test" })),
        arrowNav(el("nav", { class: "menu-list", "aria-label": "Main menu" }, items)),
        el("p", { class: "menu-foot" }, "Generic licence-safe roster · edit names in the Portal",
          window.hearth?.feedback ? el("button", { type: "button", class: "menu-feedback", onclick: () => { Ui.click(); window.hearth.feedback(); } }, "Send feedback") : null),
        !this.canPlayMatches ? el("p", { class: "menu-warn", text: this.webgl ? "The match engine didn't load — menus only." : "This browser can't run WebGL, so matches are unavailable." }) : null));
  },

  // ---- Quick match ----------------------------------------------------------------------------

  drawQuickMatch() {
    const set = (f) => (v) => { f(v); this.refresh(); };
    const format = this._qmFormat;
    const rows = [];
    rows.push(Ui.choice("Format", format, ["T20", "One-Day (ODI)", "Test match"], set((v) => { this._qmFormat = v; })));
    if (format !== MatchFormat.Test) {
      const opts = (format === MatchFormat.T20 ? T20Overs : OdiOvers).map((o) => `${o} overs`);
      rows.push(Ui.choice("Length", Math.min(this._qmOvers, opts.length - 1), opts, set((v) => { this._qmOvers = v; })));
    } else {
      rows.push(Ui.row("Length", el("p", { class: "row-note", text: "Five days, two innings each (simulate sessions from the pause menu)" })));
    }

    rows.push(Ui.choice("Teams", this._qmKind, ["International", "Franchise league"], set((v) => {
      if (v !== this._qmKind) { this._qmHome = 0; this._qmAway = 1; this._qmStadium = -1; }
      this._qmKind = v;
    })));
    const teams = this.teamsOfKind(this._qmKind);
    this._qmHome = Math.min(this._qmHome, teams.length - 1);
    this._qmAway = Math.min(this._qmAway, teams.length - 1);
    if (this._qmAway === this._qmHome) this._qmAway = (this._qmAway + 1) % teams.length;
    const home = teams[this._qmHome], away = teams[this._qmAway];
    rows.push(Ui.choice("Home", this._qmHome, teams.map(teamOpt), set((v) => {
      if (v !== this._qmHome) this._qmStadium = -1;
      this._qmHome = v;
      if (this._qmAway === v) this._qmAway = (v + 1) % teams.length;
    }), { forceSelect: true }));
    rows.push(Ui.choice("Away", this._qmAway, teams.map(teamOpt), set((v) => {
      if (v === this._qmHome) v = (v + 1) % teams.length;
      this._qmAway = v;
    }), { forceSelect: true }));
    rows.push(Ui.choice("You control", this._qmControl, [
      { label: home.name, chip: home.kits?.limited }, { label: away.name, chip: away.kits?.limited }, "Nobody (watch AI v AI)",
    ], set((v) => { this._qmControl = v; }), { forceSelect: true }));

    const stadiums = this.roster.stadiums;
    if (this._qmStadium < 0) this._qmStadium = Math.max(0, stadiums.findIndex((s) => s.id === home.homeStadiumId));
    this._qmStadium = Math.min(this._qmStadium, stadiums.length - 1);
    const stadium = stadiums[this._qmStadium];
    rows.push(Ui.choice("Venue", this._qmStadium, stadiums.map((s) => `${s.name}, ${s.city}`), set((v) => { this._qmStadium = v; }), { forceSelect: true }));
    rows.push(Ui.choice("Pitch", this._qmPitch, [`Venue default (${pretty(PitchType, stadium.defaultPitch)})`, "Balanced", "Green seamer", "Flat road", "Dusty turner", "Cracked"], set((v) => { this._qmPitch = v; }), { forceSelect: true }));
    rows.push(Ui.choice("Time", this._qmTime, ["Day", "Day/Night"], set((v) => { this._qmTime = v; }),
      { hint: format === MatchFormat.Test ? "Tests are played in daylight." : null }));
    rows.push(Ui.choice("Timing assist", this.settings.assist, AssistNames, set((v) => { this.settings.assist = v; this.settings.save(); })));

    const play = () => {
      const franchise = this._qmKind === 1;
      const overs = format === MatchFormat.T20 ? T20Overs[this._qmOvers] : format === MatchFormat.ODI ? OdiOvers[Math.min(this._qmOvers, OdiOvers.length - 1)] : 0;
      const rules = this.constructor.rulesFor(format, overs, franchise && format === MatchFormat.T20);
      const pitch = this._qmPitch === 0 ? stadium.defaultPitch : this._qmPitch - 1;
      const C = this.constructor.Mods.Competition;
      this.settings.save();
      this.startMatch(this.makeConfig({
        home,
        away,
        homeSquad: this.selectionFor(home, rules.maxOverseasInXI),
        awaySquad: this.selectionFor(away, rules.maxOverseasInXI),
        stadium,
        rules,
        pitch,
        night: this._qmTime === 1 && format !== MatchFormat.Test,
        competition: franchise ? C.Franchise : format === MatchFormat.Test ? C.TestCricket : C.International,
        userTeamId: this._qmControl === 0 ? home.id : this._qmControl === 1 ? away.id : null,
        seed: randomSeed(),
      }));
    };

    const formatLabel = format === MatchFormat.Test ? "Test match" : `${(format === MatchFormat.T20 ? T20Overs : OdiOvers)[Math.min(this._qmOvers, 3)]}-over ${format === MatchFormat.T20 ? "T20" : "ODI"}`;
    const back = () => { this.current = AppScreen.MainMenu; };
    return Ui.screen({
      title: "Quick Match",
      kicker: "Exhibition",
      onBack: back,
      body: [
        this.matchupCard(home, away, `${formatLabel} · ${stadium.name}${this._qmTime === 1 && format !== MatchFormat.Test ? " · Day/Night" : ""}`),
        el("div", { class: "form" }, rows),
      ],
      footer: [Ui.btn("Back", back, { kind: "ghost" }), Ui.btn("Play", play, { kind: "primary", wide: true })],
    });
  },

  matchupCard(home, away, line) {
    const side = (t, label) => el("div", { class: "mu-side" },
      el("span", { class: "mu-badge", style: { "--c1": t.kits?.limited?.primary || "#345", "--c2": t.kits?.limited?.secondary || "#123" } }, t.shortName || t.name.slice(0, 3)),
      el("span", { class: "mu-name", text: t.name }),
      el("span", { class: "mu-tag", text: label }));
    return el("div", { class: "matchup" }, side(home, "Home"), el("span", { class: "mu-v", text: "v" }), side(away, "Away"),
      line ? el("div", { class: "mu-line", text: line }) : null);
  },

  // ---- Practice nets --------------------------------------------------------------------------

  drawPractice() {
    const set = (f) => (v) => { f(v); this.refresh(); };
    const rows = [];
    rows.push(Ui.choice("Practise", this._prMode, ["Batting (AI bowls)", "Bowling (AI bats)"], set((v) => { this._prMode = v; this._prOpp = 0; })));
    rows.push(Ui.choice("Teams", this._prKind, ["International", "Franchise"], set((v) => {
      if (v !== this._prKind) { this._prTeam = 0; this._prOppTeam = 1; this._prOpp = 0; }
      this._prKind = v;
    })));
    const teams = this.teamsOfKind(this._prKind);
    this._prTeam = Math.min(this._prTeam, teams.length - 1);
    this._prOppTeam = Math.min(this._prOppTeam, teams.length - 1);
    if (this._prOppTeam === this._prTeam) this._prOppTeam = (this._prOppTeam + 1) % teams.length;
    rows.push(Ui.choice("Your team", this._prTeam, teams.map(teamOpt), set((v) => {
      this._prTeam = v;
      if (this._prOppTeam === v) { this._prOppTeam = (v + 1) % teams.length; this._prOpp = 0; }
    }), { forceSelect: true }));
    rows.push(Ui.choice("Opposition", this._prOppTeam, teams.map(teamOpt), set((v) => {
      if (v === this._prTeam) v = (v + 1) % teams.length;
      if (v !== this._prOppTeam) this._prOpp = 0;
      this._prOppTeam = v;
    }), { forceSelect: true }));
    const team = teams[this._prTeam], opp = teams[this._prOppTeam];
    const batting = this._prMode === 0;
    const players = this.roster.players;
    let candidates = opp.squadPlayerIds.filter((id) => players.has(id)).map((id) => players.get(id))
      .filter((p) => (batting ? p.canBowl && p.role !== PlayerRole.Batter : p.role !== PlayerRole.Bowler))
      .sort((a, b) => (batting ? b.bowling.paceKph - a.bowling.paceKph : b.batting.technique - a.batting.technique));
    if (candidates.length === 0) candidates = opp.squadPlayerIds.filter((id) => players.has(id)).map((id) => players.get(id));
    this._prOpp = Math.max(0, Math.min(this._prOpp, candidates.length - 1));
    rows.push(Ui.choice(batting ? "Bowler" : "Batter", this._prOpp, candidates.map((p) => batting
      ? `${p.shortName} — ${bowlerTypeName(p.bowling.type)} ${p.bowling.paceKph} km/h`
      : `${p.shortName} — ${p.battingHand === Handedness.Right ? "RHB" : "LHB"}`), set((v) => { this._prOpp = v; }), { forceSelect: true }));
    this._prStadium = Math.min(this._prStadium, this.roster.stadiums.length - 1);
    rows.push(Ui.choice("Venue", this._prStadium, this.roster.stadiums.map((s) => s.name), set((v) => { this._prStadium = v; }), { forceSelect: true }));
    rows.push(Ui.choice("Timing assist", this.settings.assist, AssistNames, set((v) => { this.settings.assist = v; this.settings.save(); })));

    const start = () => {
      const oppPlayer = candidates[this._prOpp];
      const rules = this.constructor.practiceRules();
      const mySquad = this.selectionFor(team, 0);
      const oppSquad = this.selectionFor(opp, 0);
      if (!oppSquad.playingXI.includes(oppPlayer.id)) {
        oppSquad.playingXI[oppSquad.playingXI.length - 1] = oppPlayer.id;
        if (oppSquad.wicketKeeperId === oppPlayer.id) oppSquad.wicketKeeperId = oppSquad.playingXI[0];
      }
      if (!batting) {
        oppSquad.playingXI.splice(oppSquad.playingXI.indexOf(oppPlayer.id), 1);
        oppSquad.playingXI.unshift(oppPlayer.id);
      }
      this.settings.save();
      const stadium = this.roster.stadiums[this._prStadium];
      const PM = this.constructor.Mods.PracticeMode;
      this.startMatch(this.makeConfig({
        home: team,
        away: opp,
        homeSquad: mySquad,
        awaySquad: oppSquad,
        stadium,
        rules,
        pitch: stadium.defaultPitch,
        userTeamId: team.id,
        practice: batting ? PM.Batting : PM.Bowling,
        practiceOpponentId: oppPlayer.id,
        seed: randomSeed(),
      }));
    };

    const back = () => { this.current = AppScreen.MainMenu; };
    const opPlayer = candidates[this._prOpp];
    return Ui.screen({
      title: "Practice Nets",
      kicker: "Training",
      onBack: back,
      body: [
        el("p", { class: "lede", text: "Unlimited balls. Timing feedback after every shot." }),
        el("div", { class: "nets-card" },
          Ui.teamChip(team), el("strong", { text: batting ? "You bat" : "You bowl" }),
          el("span", { class: "muted", text: batting ? `facing ${opPlayer?.shortName ?? "—"} (${opp.name})` : `to ${opPlayer?.shortName ?? "—"} (${opp.name})` })),
        el("div", { class: "form" }, rows),
      ],
      footer: [Ui.btn("Back", back, { kind: "ghost" }), Ui.btn("Start", start, { kind: "primary", wide: true })],
    });
  },

  // ---- Controls -------------------------------------------------------------------------------

  drawControls() {
    const s = this.settings;
    const done = () => { s.save(); this.current = AppScreen.MainMenu; };
    return Ui.screen({
      title: "Controls",
      kicker: "How to play",
      size: "wide",
      onBack: done,
      body: [
        el("div", { class: "form form-tight" },
          Ui.choice("Batting controls", s.controls, ControlNames, (v) => { s.controls = v; s.save(); this.refresh(); })),
        el("div", { class: "controls-grid" },
          el("section", { class: "controls-col" },
            el("h2", { class: "h2", text: "Batting" }),
            ControlsHelp.drawRows(ControlsHelp.batting(s.controls)),
            el("p", { class: "tip", text: ControlsHelp.battingTip })),
          el("section", { class: "controls-col" },
            el("h2", { class: "h2", text: "Bowling" }),
            ControlsHelp.drawRows(ControlsHelp.bowling),
            el("p", { class: "tip", text: ControlsHelp.bowlingTip })),
          el("section", { class: "controls-col" },
            el("h2", { class: "h2", text: "During a match" }),
            ControlsHelp.drawRows(ControlsHelp.match))),
      ],
      footer: [Ui.btn("Done", done, { kind: "primary", wide: true })],
    });
  },

  // ---- Settings -------------------------------------------------------------------------------

  drawSettings() {
    const s = this.settings;
    const set = (f, rerender = true) => (v) => { f(v); s.save(); if (rerender) this.refresh(); };
    const done = () => { s.save(); this.current = AppScreen.MainMenu; };
    const voices = CommentaryPlayer.voiceNames();
    const speech = CommentaryPlayer.speechAvailable;
    const voiceIndex = s.voiceName ? Math.max(0, voices.indexOf(s.voiceName) + 1) : 0;
    const pct = (v) => `${Math.round(v * 100)}%`;

    return Ui.screen({
      title: "Settings",
      kicker: "Options",
      onBack: done,
      body: [
        el("h2", { class: "h2 section", text: "Gameplay" }),
        el("div", { class: "form" },
          Ui.choice("Controls", s.controls, ControlNames, set((v) => { s.controls = v; })),
          Ui.choice("Timing assist", s.assist, AssistNames, set((v) => { s.assist = v; })),
          Ui.choice("Delivery camera", s.camera, ["Broadcast (behind bowler)", "Low broadcast", "Batter's eye", "Bowler's eye", "Side-on"], set((v) => { s.camera = v; }), { forceSelect: true }),
          Ui.slider("Ball speed", s.deliverySpeed, 0.4, 1, set((v) => { s.deliverySpeed = v; }, false), { step: 0.05, format: (v) => `${v.toFixed(2)}×` }),
          Ui.slider("Input latency", s.inputLatency, 0, 0.12, set((v) => { s.inputLatency = v; }, false), { step: 0.005, format: (v) => `${Math.round(v * 1000)} ms`, hint: "Raise this if your shots feel late on a laggy screen or Bluetooth keyboard." }),
          Ui.toggle("Bounce marker when batting", s.showPitchMarkerWhenBatting, set((v) => { s.showPitchMarkerWhenBatting = v; })),
          Ui.toggle("Controls card every ball", s.controlsCard, set((v) => { s.controlsCard = v; }), "Press H in a match to show or hide it."),
          Ui.toggle("Pre-match show", s.matchPreview, set((v) => { s.matchPreview = v; }), "Line-ups, team balance and the commentators' preview after the toss. Space skips it."),
          Ui.toggle("Sledging", s.sledging, set((v) => { s.sledging = v; }), "A word with the opposition (G or the Sledge button), once an over. Computer sides chirp too."),
          Ui.toggle("Call your own runs", s.manualRunning, set((v) => { s.manualRunning = v; }), "After a shot, press R or the RUN button for each run. Off, the batters judge it for you."),
          Ui.toggle("Replays", s.replays, set((v) => { s.replays = v; }), "Wickets and boundaries again in slow motion. Tap or press Space to skip one.")),
        el("h2", { class: "h2 section", text: "Commentary" }),
        el("div", { class: "form" },
          Ui.toggle("Commentary captions", s.commentary, set((v) => { s.commentary = v; })),
          Ui.toggle("Commentary voice", s.commentaryVoice, set((v) => { s.commentaryVoice = v; if (!v) this.voice.clear(); }),
            speech ? "Uses your device's built-in voices — works offline on Apple devices." : "This browser has no speech voices; captions still work."),
          speech && voices.length ? Ui.choice("Lead voice", voiceIndex, ["Automatic (best English voices)", ...voices], set((v) => {
            s.voiceName = v === 0 ? "" : voices[v - 1];
            this.voice.refreshVoices();
          }), { forceSelect: true }) : null,
          speech ? Ui.row("", Ui.btn("▶ Test voice", () => this.voice.preview(), { kind: "ghost" })) : null),
        el("h2", { class: "h2 section", text: "Sound" }),
        el("div", { class: "form" },
          Ui.slider("Master volume", s.masterVolume, 0, 1, set((v) => { s.masterVolume = v; }, false), { step: 0.05, format: pct }),
          Ui.slider("Crowd volume", s.crowdVolume, 0, 1, set((v) => { s.crowdVolume = v; }, false), { step: 0.05, format: pct }),
          Ui.slider("Commentary volume", s.commentaryVolume, 0, 1, set((v) => { s.commentaryVolume = v; }, false), { step: 0.05, format: pct })),
      ],
      footer: [Ui.btn("Done", done, { kind: "primary", wide: true })],
    });
  },

  teamName(id) { return this.roster.team(id)?.name ?? id; },
  shortTeam(id) { return this.roster.team(id)?.shortName ?? id; },
};
