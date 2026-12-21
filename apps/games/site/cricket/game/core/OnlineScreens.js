// Play a friend: create or join a Game Room code, pick your team, and the host starts the match.

import { AppScreen } from "./AppScreen.js";
import { Mathf } from "./Unity.js";
import { Ui, el } from "../ui/Ui.js";
import { OnlineMatch } from "../net/OnlineMatch.js";
import { randomSeed } from "../../sim/core/SimRandom.js";
import { MatchFormat } from "../../sim/model/Enums.js";
import { MatchSquad, Player, Team } from "../../sim/model/Roster.js";

const T20Overs = [2, 5, 10, 20];
const OdiOvers = [5, 10, 20, 50];
const AssistNames = ["Beginner", "Pro", "Legend"];

const ResumeKey = "cricket.online";

const defaultOpts = () => ({ format: MatchFormat.T20, overs: 1, kind: 0, stadiumId: "", night: false, assist: 1 });

function teamOpt(t) {
  return { label: t.name, chip: t.kits?.limited };
}

export const OnlineScreens = {
  /** Opens the online screen, joining a room straight away when a code came in the link. */
  openOnline(code = null) {
    if (code) this._onCode = code;
    this.current = AppScreen.Online;
    if (code && OnlineMatch.hasProfile && !this._online?.room) this.joinOnline(code);
  },

  /** A reload mid-match lands on the menu: go straight back into the match if it's still on. */
  async resumeOnline() {
    let code = null;
    try { code = localStorage.getItem(ResumeKey); } catch { return; }
    if (!code || !OnlineMatch.hasProfile || this._match) return;
    const net = this._newOnline();
    try {
      await net.join(code);
      if (net.state?.stage !== "play" || !net.state.match) throw new Error("not playing");
      this.startOnlineMatch(net);
    } catch {
      this._online = null;
      net.detach();
      try { localStorage.removeItem(ResumeKey); } catch { /* blocked */ }
    }
  },

  _forgetOnline() {
    try { localStorage.removeItem(ResumeKey); } catch { /* blocked */ }
    this._onResume = null;
  },

  /** The match I stepped out of, if it's still on: { code, opponent }. Clears it once it's over. */
  async _probeResume(attempt = 0) {
    let code = null;
    try { code = localStorage.getItem(ResumeKey); } catch { /* blocked */ }
    if (!code) { this._onResume = null; return; }
    try {
      const { api } = await import("../../../js/rooms.js");
      const room = await api.get(code);
      const mine = room.players.some((p) => p.id === room.me) || OnlineMatch.vacantSeat(room);
      if (room.state?.stage !== "play" || !mine) throw new Error("over");
      const opp = room.players.find((p) => p.id !== room.me);
      this._onResume = { code, opponent: opp?.name ?? "your opponent" };
    } catch (e) {
      if (e.status === 404 || e.message === "over") this._forgetOnline();
      // A network blip: ask again while the screen is up.
      else if (attempt < 20 && this._current === AppScreen.Online) { setTimeout(() => this._probeResume(attempt + 1), 1500); return; }
    }
    if (this._current === AppScreen.Online) this.refresh();
  },

  _onlineRules(o) {
    const overs = (o.format === MatchFormat.T20 ? T20Overs : OdiOvers)[o.overs] ?? 5;
    return this.constructor.rulesFor(o.format, overs, o.kind === 1 && o.format === MatchFormat.T20);
  },

  _newOnline() {
    const net = new OnlineMatch();
    net.onChange = () => this._onlineChanged();
    this._online = net;
    return net;
  },

  async createOnline() {
    const net = this._newOnline();
    try {
      await net.create(defaultOpts());
      this._onlineChanged();
    } catch (e) {
      this._online = null;
      Ui.toast(e.message, true);
      this.refresh();
    }
  },

  async joinOnline(code) {
    if (!/^[a-z]{4}$/i.test(code ?? "")) { Ui.toast("Room codes are four letters.", true); return; }
    code = code.toUpperCase();
    // Typing the code of the room I'm already in mustn't leave it (that would give up my seat).
    if (this._online?.room && this._online.code !== code) await this._online.leave();
    else this._online?.detach();
    const net = this._newOnline();
    try {
      await net.join(code);
      if (net.state?.stage === "play") try { localStorage.setItem(ResumeKey, code); } catch { /* blocked */ }
      this._onlineChanged();
    } catch (e) {
      this._online = null;
      Ui.toast(e.status === 404 ? `There's no room ${code}.` : e.status === 409 ? (e.body?.error ?? e.message) : e.message, true);
      this.refresh();
    }
  },

  async leaveOnline() {
    this._forgetOnline();
    const net = this._online;
    this._online = null;
    await net?.leave();
    if (this._current === AppScreen.Online) this.refresh();
  },

  _onlineChanged() {
    const net = this._online;
    if (!net) return;
    const st = net.state;
    if (st?.stage === "play" && st.match) {
      if (!this._match && this._current === AppScreen.Online) this.startOnlineMatch(net);
      return;
    }
    // Everyone needs a team: start with one the other player hasn't taken.
    if (st?.stage === "lobby" && net.me && !st.sides[net.me] && !this._onPicking) {
      const taken = Object.values(st.sides).map((s) => s.teamId);
      const team = this.teamsOfKind(st.opts.kind).find((t) => !taken.includes(t.id));
      if (team) this._pickOnlineTeam(team);
    }
    if (this._current === AppScreen.Online) this.refresh();
  },

  _onlineSide(team, opts) {
    const squad = this.selectionFor(team, this._onlineRules(opts).maxOverseasInXI);
    const ids = new Set([...squad.playingXI, ...squad.bench, squad.impactSubstituteId].filter(Boolean));
    const players = [...ids].map((id) => this.roster.players.get(id)).filter(Boolean);
    return { name: OnlineMatch.myName, teamId: team.id, team, squad, players };
  },

  _pickOnlineTeam(team) {
    const net = this._online;
    this._onPicking = true;
    net.mutate((st) => {
      if (st.stage !== "lobby") return null;
      if (Object.entries(st.sides).some(([pid, s]) => pid !== net.me && s.teamId === team.id)) return null;
      st.sides[net.me] = this._onlineSide(team, st.opts);
      return st;
    }).finally(() => { this._onPicking = false; });
  },

  _setOnlineOpts(change) {
    const net = this._online;
    net.mutate((st) => {
      if (st.stage !== "lobby") return null;
      const kindChanged = change.kind != null && change.kind !== st.opts.kind;
      Object.assign(st.opts, change);
      // A new competition means new teams for both sides.
      if (kindChanged) st.sides = {};
      // Overseas limits differ by format, so refresh my own XI.
      else if (st.sides[net.me]) st.sides[net.me] = this._onlineSide(Team.fromJSON(st.sides[net.me].team), st.opts);
      return st;
    });
  },

  startOnline() {
    const net = this._online;
    const guest = net.opponent;
    if (!guest) return;
    net.mutate((st) => {
      if (st.stage !== "lobby") return null;
      const a = st.sides[net.me], b = st.sides[guest.id];
      if (!a || !b || a.teamId === b.teamId) return null;
      const o = st.opts;
      const stadium = this.roster.stadium(o.stadiumId) ?? this.roster.stadium(a.team.homeStadiumId) ?? this.roster.stadiums[0];
      const night = o.night && stadium.floodlights;
      st.match = {
        seed: randomSeed(),
        format: o.format,
        overs: (o.format === MatchFormat.T20 ? T20Overs : OdiOvers)[o.overs] ?? 5,
        franchise: o.kind === 1,
        stadiumId: stadium.id,
        night,
        assist: o.assist,
        pitch: { type: stadium.defaultPitch, humidity: stadium.humidity, altitudeM: stadium.altitudeM, overcast: night ? 0.2 : 0.3 },
        boundaryRadius: Mathf.clamp(stadium.averageBoundary, 55, 80),
        home: a.team,
        away: b.team,
        homeSquad: a.squad,
        awaySquad: b.squad,
        players: [...a.players, ...b.players],
        teams: { [net.me]: a.teamId, [guest.id]: b.teamId },
        tossWinner: Math.random() < 0.5 ? a.teamId : b.teamId,
      };
      st.sides = { [net.me]: { name: a.name, teamId: a.teamId }, [guest.id]: { name: b.name, teamId: b.teamId } };
      st.stage = "play";
      st.log = [];
      return st;
    }, "playing");
  },

  startOnlineMatch(net) {
    const m = net.state.match;
    try { localStorage.setItem(ResumeKey, net.code); } catch { /* blocked */ }
    const players = new Map();
    for (const p of m.players) if (!players.has(p.id)) players.set(p.id, Player.fromJSON(p));
    const C = this.constructor.Mods.Competition;
    this.startMatch(this.makeConfig({
      home: Team.fromJSON(m.home),
      away: Team.fromJSON(m.away),
      homeSquad: MatchSquad.fromJSON(m.homeSquad),
      awaySquad: MatchSquad.fromJSON(m.awaySquad),
      stadium: this.roster.stadium(m.stadiumId) ?? this.roster.stadiums[0],
      rules: this.constructor.rulesFor(m.format, m.overs, m.franchise && m.format === MatchFormat.T20),
      pitch: m.pitch.type,
      night: m.night,
      competition: m.franchise ? C.Franchise : C.International,
      userTeamId: m.teams[net.me],
      seed: m.seed,
      online: net,
      players,
      assist: m.assist,
      pitchConditions: m.pitch,
      boundaryRadius: m.boundaryRadius,
    }));
  },

  // ---- Screen ---------------------------------------------------------------------------------

  drawOnline() {
    const back = () => { this.leaveOnline(); this.current = AppScreen.MainMenu; };
    const screen = (body, footer) => Ui.screen({ title: "Play a Friend", kicker: "Online 1v1", onBack: back, body, footer });

    if (!this.canPlayMatches) {
      return screen([el("p", { class: "lede", text: "Matches need WebGL, which this browser can't provide." })], [Ui.btn("Back", back, { kind: "ghost" })]);
    }

    if (!OnlineMatch.hasProfile) {
      this._onName ??= "";
      const save = () => {
        if (!this._onName.trim()) { Ui.toast("Type a name first.", true); return; }
        OnlineMatch.setName(this._onName);
        if (this._onCode) this.joinOnline(this._onCode);
        this.refresh();
      };
      return screen([
        el("p", { class: "lede", text: "What should your opponent call you?" }),
        el("div", { class: "form" }, Ui.text("Your name", this._onName, (v) => { this._onName = v; }, { maxLength: 16, placeholder: "Name" })),
      ], [Ui.btn("Back", back, { kind: "ghost" }), Ui.btn("Continue", save, { kind: "primary", wide: true })]);
    }

    const net = this._online;
    if (!net?.room) return this._drawOnlineStart(screen, back);
    if (net.gone) {
      return screen([el("p", { class: "lede", text: "That room has closed." })],
        [Ui.btn("Back", () => { this._online = null; this.refresh(); }, { kind: "primary", wide: true })]);
    }
    return this._drawOnlineRoom(screen, back, net);
  },

  _drawOnlineStart(screen, back) {
    this._onCode ??= "";
    if (!this._onRoomsTimer) {
      const poll = async () => {
        if (this._current !== AppScreen.Online || this._online?.room) { clearInterval(this._onRoomsTimer); this._onRoomsTimer = null; return; }
        try {
          const rooms = (await OnlineMatch.openRooms()).filter((r) => r.status === "waiting" && r.players.length < 2);
          const key = rooms.map((r) => r.id + r.players.length).join();
          if (key !== this._onRoomsKey) { this._onRooms = rooms; this._onRoomsKey = key; this.refresh(); }
        } catch { /* rooms API unreachable; joining by code still shows the error */ }
      };
      this._onRoomsTimer = setInterval(poll, 4000);
      poll();
    }
    const open = this._onRooms ?? [];
    if (this._onResumeProbed !== this._screenVisit) { this._onResumeProbed = this._screenVisit; this._probeResume(); }
    const resume = this._onResume;
    return screen([
      resume ? el("div", { class: "online-resume" },
        el("p", { class: "lede", text: `Your match with ${resume.opponent} (${resume.code}) is still on.` }),
        el("div", { class: "online-actions" },
          Ui.btn("Rejoin the match", () => this.joinOnline(resume.code), { kind: "primary", wide: true }),
          Ui.btn("Abandon it", async () => {
            this._forgetOnline();
            const net = new OnlineMatch();
            try { await net.join(resume.code); await net.leave(); } catch { /* already gone */ }
            this.refresh();
          }, { kind: "ghost" }))) : null,
      el("p", { class: "lede", text: "A one-on-one match with someone on another phone, tablet or computer at home. You bat while they bowl, then swap at the innings break." }),
      el("div", { class: "online-actions" },
        Ui.btn("Create a match", () => this.createOnline(), { kind: "primary", wide: true }),
        el("form", { class: "online-join", onsubmit: (e) => { e.preventDefault(); this.joinOnline(this._onCode); } },
          Ui.text("Room code", this._onCode, (v) => { this._onCode = v.toUpperCase(); }, { maxLength: 4, placeholder: "ABCD" }),
          Ui.btn("Join", () => this.joinOnline(this._onCode), { kind: "ghost" }))),
      el("h2", { class: "h2 section", text: "Waiting for an opponent" }),
      open.length
        ? el("div", { class: "online-rooms" }, open.map((r) => Ui.btn(`${r.players[0]?.name ?? "Someone"} · ${r.id}`, () => this.joinOnline(r.id), { kind: "ghost", wide: true })))
        : el("p", { class: "muted", text: "No open matches right now. Create one and share the code." }),
    ], [Ui.btn("Back", back, { kind: "ghost" })]);
  },

  _drawOnlineRoom(screen, back, net) {
    const st = net.state;
    const o = st.opts;
    const host = net.isHost;
    const opp = net.opponent;
    const mine = st.sides[net.me];
    const theirs = opp ? st.sides[opp.id] : null;
    const teams = this.teamsOfKind(o.kind);
    const myTeam = mine ? teams.find((t) => t.id === mine.teamId) : null;
    const theirTeam = theirs ? teams.find((t) => t.id === theirs.teamId) ?? Team.fromJSON(theirs.team) : null;
    const link = `${location.origin}${location.pathname}#online/${net.code}`;
    const rows = [];

    const myIndex = Math.max(0, teams.findIndex((t) => t.id === mine?.teamId));
    rows.push(Ui.choice("Your team", myIndex, teams.map((t) => ({ ...teamOpt(t), label: theirs?.teamId === t.id ? `${t.name} (taken)` : t.name })), (v) => {
      if (teams[v].id === theirs?.teamId) { Ui.toast(`${net.opponentName} has ${teams[v].name}.`, true); this.refresh(); return; }
      this._pickOnlineTeam(teams[v]);
    }, { forceSelect: true }));

    const overList = o.format === MatchFormat.T20 ? T20Overs : OdiOvers;
    const stadiums = this.roster.stadiums;
    const stadiumIndex = Math.max(0, stadiums.findIndex((s) => s.id === o.stadiumId));
    if (host) {
      rows.push(Ui.choice("Format", o.format, ["T20", "One-Day (ODI)"], (v) => this._setOnlineOpts({ format: v })));
      rows.push(Ui.choice("Length", Math.min(o.overs, overList.length - 1), overList.map((n) => `${n} overs`), (v) => this._setOnlineOpts({ overs: v })));
      rows.push(Ui.choice("Teams", o.kind, ["International", "Franchise league"], (v) => this._setOnlineOpts({ kind: v })));
      rows.push(Ui.choice("Venue", o.stadiumId ? stadiumIndex + 1 : 0, ["Your home ground", ...stadiums.map((s) => `${s.name}, ${s.city}`)],
        (v) => this._setOnlineOpts({ stadiumId: v === 0 ? "" : stadiums[v - 1].id }), { forceSelect: true }));
      rows.push(Ui.choice("Time", o.night ? 1 : 0, ["Day", "Day/Night"], (v) => this._setOnlineOpts({ night: v === 1 })));
      rows.push(Ui.choice("Timing assist", o.assist, AssistNames, (v) => this._setOnlineOpts({ assist: v }), { hint: "The same for both players." }));
    }

    const overs = overList[Math.min(o.overs, overList.length - 1)];
    const venue = o.stadiumId ? this.roster.stadium(o.stadiumId)?.name : host ? "your home ground" : `${net.opponentName}'s home ground`;
    const summary = `${overs}-over ${o.format === MatchFormat.T20 ? "T20" : "ODI"} · ${venue}${o.night ? " · Day/Night" : ""} · ${AssistNames[o.assist]} timing`;
    const ready = !!(opp && mine && theirs && mine.teamId !== theirs.teamId);
    const status = !opp ? "Waiting for a friend to join…" : !theirs ? `${net.opponentName} is picking a team…` : host ? "Ready when you are." : "Waiting for the host to start…";

    return screen([
      el("div", { class: "online-code" },
        el("span", { class: "muted", text: "Room code" }),
        el("strong", { class: "online-code-big", text: net.code }),
        Ui.btn("Copy link", () => navigator.clipboard?.writeText(link).then(() => Ui.toast("Link copied: send it to your opponent")), { kind: "ghost" })),
      el("p", { class: "muted", text: "Your friend opens Cricket → Play a Friend and types the code, or picks this match from Game Room." }),
      myTeam && theirTeam ? this.matchupCard(host ? myTeam : theirTeam, host ? theirTeam : myTeam, summary) : el("p", { class: "lede", text: summary }),
      el("p", { class: "online-status", text: net.error || status }),
      el("div", { class: "form" }, rows),
    ], [
      Ui.btn("Leave", back, { kind: "ghost" }),
      host ? Ui.btn("Start match", () => this.startOnline(), { kind: "primary", wide: true, disabled: !ready }) : null,
    ]);
  },
};
