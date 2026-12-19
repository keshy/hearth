// New tournament and the tournament hub: next fixture, points tables with NRR, fixtures and
// results, play or simulate (GameApp.Tournament.cs).

import { AppScreen } from "./AppScreen.js";
import { Ui, el } from "../ui/Ui.js";
import { DefaultContent } from "../../sim/data/DefaultContent.js";
import { MatchFormat } from "../../sim/model/Enums.js";
import { Tournament, TournamentKind } from "../../sim/tournaments/Tournament.js";

const KindNames = ["Franchise T20 League (IPL-style)", "ODI World Cup", "T20 World Cup", "Test Series"];

const fmtNrr = (v) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(3);
const fmtOvers = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;

export const TournamentScreens = {
  teamStrength(t) {
    const ratings = t.squadPlayerIds.filter((id) => this.roster.players.has(id))
      .map((id) => DefaultContent.rating(this.roster.players.get(id))).sort((a, b) => b - a).slice(0, 11);
    return ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : 0;
  },

  _byStrength(teams) {
    return teams.map((t) => [t, this.teamStrength(t)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
  },

  drawTournamentNew() {
    const set = (f) => (v) => { f(v); this.refresh(); };
    const kind = this._tnKind;
    let teams = [...(kind === TournamentKind.FranchiseLeague ? this.roster.franchises : this.roster.internationals)];
    if (kind === TournamentKind.OdiWorldCup) teams = this._byStrength(teams).slice(0, 10);
    this._tnTeam = Math.max(0, Math.min(this._tnTeam, teams.length - 1));
    const rows = [
      Ui.choice("Competition", kind, KindNames, set((v) => { if (v !== this._tnKind) { this._tnTeam = 0; this._tnOpp = 1; } this._tnKind = v; }), { forceSelect: true }),
      Ui.choice("Your team", this._tnTeam, teams.map((t) => ({ label: t.name, chip: t.kits?.limited })), set((v) => {
        this._tnTeam = v;
        if (this._tnOpp === v) this._tnOpp = (v + 1) % teams.length;
      }), { forceSelect: true }),
    ];
    const info = {
      [TournamentKind.FranchiseLeague]: "10 teams · 14 league games each · Qualifier 1, Eliminator, Qualifier 2, Final",
      [TournamentKind.OdiWorldCup]: "Top 10 nations · round robin · semi-finals · final",
      [TournamentKind.T20WorldCup]: "20 nations · 4 groups of 5 · Super 8 · semi-finals · final",
      [TournamentKind.TestSeries]: "Home series of 2–5 Tests",
    }[kind];
    if (kind === TournamentKind.TestSeries) {
      this._tnOpp = Math.min(this._tnOpp, teams.length - 1);
      if (this._tnOpp === this._tnTeam) this._tnOpp = (this._tnOpp + 1) % teams.length;
      rows.push(Ui.choice("Opposition", this._tnOpp, teams.map((t) => ({ label: t.name, chip: t.kits?.limited })), set((v) => {
        if (v === this._tnTeam) v = (v + 1) % teams.length;
        this._tnOpp = v;
      }), { forceSelect: true }));
      rows.push(Ui.choice("Tests", this._tnTests, ["2", "3", "4", "5"], set((v) => { this._tnTests = v; })));
    }
    const replacing = this.tournament && !this.tournament.isComplete;

    const create = () => {
      const mine = teams[this._tnTeam];
      const neutral = this.roster.stadiums.map((s) => s.id);
      try {
        let t;
        switch (kind) {
          case TournamentKind.FranchiseLeague: t = Tournament.franchiseLeague("Franchise Premier League", teams); break;
          case TournamentKind.OdiWorldCup: t = Tournament.odiWorldCup("ODI World Cup", teams, neutral); break;
          case TournamentKind.T20WorldCup: {
            const field = this._byStrength(teams).slice(0, 20);
            if (!field.includes(mine)) field[field.length - 1] = mine;
            t = Tournament.t20WorldCup("T20 World Cup", field, neutral);
            break;
          }
          default: t = Tournament.testSeries(`${mine.name} v ${teams[this._tnOpp].name} Test Series`, mine, teams[this._tnOpp], this._tnTests + 2);
        }
        this.tournament = t;
        this.tournamentUserTeamId = mine.id;
        this._hubStage = null;
        this.saveTournament();
        this.current = AppScreen.TournamentHub;
      } catch (e) {
        console.error(e);
        Ui.toast(`Couldn't create the tournament: ${e.message}`, true);
      }
    };

    const back = () => { this.current = AppScreen.MainMenu; };
    return Ui.screen({
      title: "New Tournament",
      kicker: "Competitions",
      onBack: back,
      body: [
        el("div", { class: "kind-cards", role: "radiogroup", "aria-label": "Competition" }, KindNames.map((n, i) => el("button", {
          type: "button", role: "radio", "aria-checked": i === kind ? "true" : "false", class: "kind-card" + (i === kind ? " on" : ""),
          onclick: () => { Ui.click(); if (i !== this._tnKind) { this._tnTeam = 0; this._tnOpp = 1; } this._tnKind = i; this.refresh(); },
        }, el("span", { class: "kind-icon", "aria-hidden": "true", text: ["T20", "ODI", "T20", "Test"][i] }),
        el("span", { class: "kind-name", text: ["Franchise League", "ODI World Cup", "T20 World Cup", "Test Series"][i] })))),
        el("p", { class: "lede", text: info }),
        el("div", { class: "form" }, rows.slice(1)),
        replacing ? el("p", { class: "warn", text: `Starting a new tournament replaces “${this.tournament.name}”.` }) : null,
      ],
      footer: [Ui.btn("Back", back, { kind: "ghost" }), Ui.btn("Create", create, { kind: "primary", wide: true })],
    });
  },

  drawTournamentHub() {
    const t = this.tournament;
    if (!t) { queueMicrotask(() => { this.current = AppScreen.TournamentNew; }); return el("div"); }
    const me = this.tournamentUserTeamId;
    const myTeam = this.roster.team(me);
    const next = t.next;

    // Next fixture or champion.
    let card;
    if (t.isComplete) {
      let champ = t.championId === "drawn" ? "Series drawn" : `Champions: ${this.teamName(t.championId)}`;
      if (t.kind === TournamentKind.TestSeries && t.championId !== "drawn") champ = `${this.teamName(t.championId)} win the series`;
      const winner = this.roster.team(t.championId);
      card = el("div", { class: "hub-card champion" },
        el("div", { class: "kicker", text: "Tournament complete" }),
        el("div", { class: "champ" }, winner ? Ui.teamChip(winner) : null, el("span", { text: champ })),
        el("div", { class: "hub-actions" }, Ui.btn("New tournament", () => { this.current = AppScreen.TournamentNew; }, { kind: "primary" })));
    } else if (next) {
      const mine = next.homeId === me || next.awayId === me;
      const home = this.roster.team(next.homeId), away = this.roster.team(next.awayId);
      const actions = mine
        ? [
          Ui.btn("Play", () => this.startMatch(this.configForFixture(next, t)), { kind: "primary", wide: true }),
          Ui.btn("Simulate", () => this.runBusy("Simulating your match…", async () => { this.simulateFixture(next, t); this.saveTournament(); })),
        ]
        : [
          Ui.btn("Simulate to my next match", () => this.runBusy("Simulating fixtures…", async () => {
            let guard = 0;
            while (t.next && !t.isComplete && t.next.homeId !== me && t.next.awayId !== me && guard++ < 200) {
              this.simulateFixture(t.next, t);
              this._busy = `Simulating fixtures… ${t.fixtures.filter((f) => f.played).length}/${t.fixtures.length}`;
              const label = this.ui.querySelector(".busy-card");
              if (label) label.lastChild.textContent = this._busy;
              await new Promise((r) => setTimeout(r, 0));
            }
            this.saveTournament();
          }), { kind: "primary", wide: true }),
          Ui.btn("Sim one", () => this.runBusy("Simulating…", async () => { this.simulateFixture(next, t); this.saveTournament(); })),
        ];
      card = el("div", { class: "hub-card next" + (mine ? " mine" : "") },
        el("div", { class: "kicker", text: `Next · ${next.stage}${next.group ? ` · Group ${next.group}` : ""}${mine ? " · Your match" : ""}` }),
        this.matchupCard(home, away, this.roster.stadium(next.stadiumId)?.name ?? ""),
        el("div", { class: "hub-actions" }, actions));
    }

    // Points tables.
    let tables;
    if (t.kind !== TournamentKind.TestSeries) {
      const stages = t.kind === TournamentKind.T20WorldCup ? ["Group", "Super 8"].filter((s) => t.fixtures.some((f) => f.stage === s)) : ["League"];
      const defaultStage = stages[stages.length - 1];
      const stage = stages.includes(this._hubStage) ? this._hubStage : defaultStage;
      const groups = [...new Set(t.fixtures.filter((f) => f.stage === stage).map((f) => f.group))];
      tables = el("section", { class: "hub-tables" },
        el("div", { class: "hub-sec-head" }, el("h2", { class: "h2", text: "Points table" }),
          stages.length > 1 ? el("div", { class: "seg seg-sm", role: "tablist" }, stages.map((s) => el("button", {
            type: "button", role: "tab", "aria-selected": s === stage ? "true" : "false", class: "seg-btn" + (s === stage ? " on" : ""),
            onclick: () => { Ui.click(); this._hubStage = s; this.refresh(); },
          }, s))) : null),
        el("div", { class: "tables-grid" }, groups.map((g) => this._standingsTable(t, stage, g, me))));
    } else {
      const sc = t.seriesScore();
      const [h, a, d] = Array.isArray(sc) ? sc : [sc.home, sc.away, sc.drawn];
      const th = this.roster.team(t.teamIds[0]), ta = this.roster.team(t.teamIds[1]);
      tables = el("section", { class: "hub-tables" },
        el("h2", { class: "h2", text: "Series" }),
        el("div", { class: "series-score" },
          el("span", { class: "ss-team" }, Ui.teamChip(th), th.name),
          el("span", { class: "ss-num", text: `${h} – ${a}` }),
          el("span", { class: "ss-team" }, ta.name, Ui.teamChip(ta)),
          el("div", { class: "ss-drawn", text: `${d} drawn · ${t.seriesLength || t.fixtures.length} Tests` })));
    }

    // Fixtures and results, grouped by stage.
    const fixtures = [];
    let lastStage = null;
    const limited = t.format !== MatchFormat.Test;
    for (const f of t.fixtures) {
      const stageLabel = f.stage.startsWith("Test ") ? "Tests" : f.stage;
      if (stageLabel !== lastStage) { fixtures.push(el("li", { class: "fx-stage", text: stageLabel })); lastStage = stageLabel; }
      const mine = f.homeId === me || f.awayId === me;
      const side = (id, runs, balls, won) => el("span", { class: "fx-side" + (won ? " won" : "") },
        Ui.teamChip(this.roster.team(id)), el("span", { class: "fx-team", text: this.shortTeam(id) }),
        f.played ? el("span", { class: "fx-runs", text: limited ? `${runs} (${fmtOvers(balls)})` : String(runs) }) : null);
      fixtures.push(el("li", { class: "fx" + (mine ? " mine" : "") + (f.played ? " played" : "") + (f === next ? " next" : "") },
        el("div", { class: "fx-teams" },
          side(f.homeId, f.homeRuns, f.homeBalls, f.played && f.winnerId === f.homeId),
          el("span", { class: "fx-v", text: "v" }),
          side(f.awayId, f.awayRuns, f.awayBalls, f.played && f.winnerId === f.awayId)),
        el("div", { class: "fx-meta", text: f.played ? f.summary : `${f.group ? `Group ${f.group} · ` : ""}${this.roster.stadium(f.stadiumId)?.name ?? ""}` })));
    }
    const played = t.fixtures.filter((f) => f.played).length;

    const toMenu = () => { this.current = AppScreen.MainMenu; };
    return Ui.screen({
      title: t.name,
      kicker: `${played}/${t.fixtures.length} played`,
      size: "full",
      cls: "panel-hub",
      onBack: toMenu,
      body: el("div", { class: "hub" },
        el("div", { class: "hub-main" },
          el("div", { class: "hub-you" }, "You: ", myTeam ? Ui.teamChip(myTeam) : null, el("strong", { text: this.teamName(me) })),
          card, tables),
        el("section", { class: "hub-fixtures" },
          el("h2", { class: "h2", text: "Fixtures & results" }),
          el("ol", { class: "fx-list", "data-scroll": "fixtures" }, fixtures))),
      footer: [
        Ui.btn("Main menu", toMenu, { kind: "ghost" }),
        Ui.btn("Squad (Portal)", () => {
          this._portalTeam = Math.max(0, this.roster.teams.findIndex((x) => x.id === me));
          this._portalSquad = null;
          this.current = AppScreen.Portal;
        }),
      ],
    });
  },

  _standingsTable(t, stage, group, me) {
    const rows = t.table(stage, group ? group : null);
    return el("table", { class: "standings" },
      el("caption", { text: `${stage}${group ? ` ${group}` : ""}` }),
      el("thead", {}, el("tr", {}, ["#", "Team", "P", "W", "L", "T", "Pts", "NRR"].map((h, i) => el("th", { scope: "col", class: i > 1 ? "num" : "", text: h })))),
      el("tbody", {}, rows.map((s, i) => el("tr", { class: s.teamId === me ? "me" : "" },
        el("td", { class: "pos", text: String(i + 1) }),
        el("td", { class: "team" }, Ui.teamChip(this.roster.team(s.teamId)), el("span", { class: "full", text: this.teamName(s.teamId) }), el("span", { class: "short", text: this.shortTeam(s.teamId) })),
        [s.played, s.won, s.lost, s.tied].map((v) => el("td", { class: "num", text: String(v) })),
        el("td", { class: "num pts", text: String(s.points) }),
        el("td", { class: "num nrr", text: fmtNrr(s.netRunRate) })))));
  },
};
