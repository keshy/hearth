// Management Portal: playing XI and batting order, captain/keeper/impact sub, the player editor,
// and roster import/export/reset (GameApp.Portal.cs).

import { AppScreen } from "./AppScreen.js";
import { RosterStore } from "./RosterStore.js";
import { Ui, el, bowlerTypeName, download, pickFile } from "../ui/Ui.js";
import { DefaultContent } from "../../sim/data/DefaultContent.js";
import { BowlerType, Handedness, PlayerRole } from "../../sim/model/Enums.js";
import { TeamKind } from "../../sim/model/Roster.js";
import { DeliveryProfiles } from "../../sim/bowling/DeliveryProfiles.js";
import { FormatRules } from "../../sim/rules/FormatRules.js";
import { SquadValidator } from "../../sim/rules/SquadValidator.js";

const RoleShort = ["Bat", "WK", "AR", "Bowl"];
const DefaultPace = [0, 143, 134, 124, 86, 85, 84, 83];

function swap(list, a, b) {
  [list[a], list[b]] = [list[b], list[a]];
}

let saveTimer = 0;

export const Portal = {
  _portalRules(team) {
    return FormatRules.T20(team.kind === TeamKind.Franchise);
  },

  _portalMaxOverseas(team) {
    return team.kind === TeamKind.Franchise ? 4 : 0;
  },

  /** The C# portal checks plus SquadValidator (overseas limit, duplicates, impact sub). */
  squadIssues(team, squad) {
    const players = this.roster.players;
    const errors = [], warnings = [];
    if (squad.playingXI.length !== 11) errors.push(`The XI has ${squad.playingXI.length} players — pick exactly 11.`);
    if (!squad.playingXI.includes(squad.wicketKeeperId)) errors.push("Choose a wicket-keeper from the XI.");
    if (!squad.playingXI.includes(squad.captainId)) errors.push("Choose a captain from the XI.");
    const bowlers = squad.playingXI.filter((id) => players.get(id)?.canBowl).length;
    if (bowlers < 5) errors.push(`Only ${bowlers} bowling options — need at least 5.`);
    for (const issue of SquadValidator.validate(squad, team, players, this._portalRules(team))) {
      if (/wicketkeeper|captain|Playing XI has/i.test(issue.message)) continue;
      if (!issue.isError && bowlers < 5) continue;
      (issue.isError ? errors : warnings).push(issue.message);
    }
    return { errors, warnings };
  },

  _portalSaveRoster() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!RosterStore.save(this.roster)) Ui.toast("Couldn't save the roster (storage is full or blocked).", true);
    }, 400);
  },

  drawPortal() {
    const roster = this.roster;
    this._portalTeam = Math.max(0, Math.min(this._portalTeam, roster.teams.length - 1));
    const team = roster.teams[this._portalTeam];
    if (!this._portalSquad || this._portalSquadTeam !== team.id) {
      this._portalSquad = this.selectionFor(team, this._portalMaxOverseas(team));
      this._portalSquadTeam = team.id;
      this._portalPlayer = null;
    }
    const squad = this._portalSquad;
    const players = team.squadPlayerIds.filter((id) => roster.players.has(id)).map((id) => roster.players.get(id));
    squad.playingXI = squad.playingXI.filter((id) => roster.players.has(id));
    squad.bench = players.map((p) => p.id).filter((id) => !squad.playingXI.includes(id));
    const rules = this._portalRules(team);
    if (squad.impactSubstituteId && !squad.bench.includes(squad.impactSubstituteId)) squad.impactSubstituteId = "";

    const back = () => {
      this._portalSquad = null;
      this.current = this.tournament && this.tournamentUserTeamId && !this.tournament.isComplete ? AppScreen.TournamentHub : AppScreen.MainMenu;
    };

    // Team list (a select on narrow screens).
    const teamList = el("div", { class: "pt-teams", "data-scroll": "teams", role: "listbox", "aria-label": "Teams" },
      roster.teams.map((t, i) => el("button", {
        type: "button", class: "pt-team" + (i === this._portalTeam ? " on" : ""), role: "option", "aria-selected": i === this._portalTeam ? "true" : "false",
        "data-focus-key": `team-${t.id}`,
        onclick: () => { Ui.click(); this._portalTeam = i; this._portalPane = "squad"; this._focusKey = `team-${t.id}`; this.refresh(); },
      }, Ui.teamChip(t), el("span", { class: "pt-team-name", text: t.name }), t.kind === TeamKind.Franchise ? el("span", { class: "tag", text: "league" }) : null)));
    const teamSelect = el("div", { class: "pt-team-select" },
      Ui.choice("Team", this._portalTeam, roster.teams.map((t) => ({ label: t.name + (t.kind === TeamKind.Franchise ? " · league" : ""), chip: t.kits?.limited })),
        (v) => { this._portalTeam = v; this._portalPane = "squad"; this.refresh(); }, { forceSelect: true }));

    const issues = this.squadIssues(team, squad);
    const body = el("div", { class: `portal pane-${this._portalPane}` },
      teamSelect,
      el("aside", { class: "pt-col pt-col-teams" }, el("h2", { class: "h2", text: "Teams" }), teamList),
      el("section", { class: "pt-col pt-col-squad" }, this._drawSquad(team, squad, players, rules)),
      el("section", { class: "pt-col pt-col-player" }, this._drawPlayerPane(team, squad)));

    const status = el("div", { class: "pt-status", "aria-live": "polite" },
      issues.errors.length ? el("p", { class: "bad", text: issues.errors[0] }) : el("p", { class: "good", text: "✓ Selection is valid" }),
      issues.warnings.map((w) => el("p", { class: "warn", text: w })));

    const footer = [
      Ui.btn("Back", back, { kind: "ghost" }),
      Ui.btn("Auto-pick XI", () => {
        this.clearSelection(team.id);
        this._portalSquad = DefaultContent.pickXI(team, roster.players, this._portalMaxOverseas(team));
        Ui.toast("Picked strongest balanced XI");
        this.refresh();
      }),
      Ui.btn("Save selection", () => {
        squad.bench = players.map((p) => p.id).filter((id) => !squad.playingXI.includes(id));
        if (issues.errors.length === 0) {
          this.saveSelection(squad);
          RosterStore.save(roster);
          Ui.toast("Saved");
        } else Ui.toast("Fix the XI first", true);
      }, { kind: "primary" }),
      el("span", { class: "foot-gap" }),
      Ui.btn("Export roster", () => {
        download("roster.json", RosterStore.serialize(roster));
        Ui.toast("Roster exported as roster.json");
      }, { kind: "ghost" }),
      Ui.btn("Import roster", async () => {
        const f = await pickFile();
        if (!f) return;
        try {
          this.roster = RosterStore.parse(f.text);
          RosterStore.save(this.roster);
          this._portalSquad = null;
          this._portalTeam = 0;
          Ui.toast(`Imported ${this.roster.teams.length} teams and ${this.roster.players.size} players`);
          this.refresh();
        } catch (e) {
          Ui.toast(`Couldn't import ${f.name}: ${e.message}`, true);
        }
      }, { kind: "ghost" }),
      Ui.confirmButton("Reset roster", "Reset every team and player to the defaults?", () => {
        this.roster = RosterStore.resetToDefaults();
        this._portalSquad = null;
        Ui.toast("Roster reset");
        this.refresh();
      }, { kind: "ghost" }),
    ];

    return Ui.screen({ title: "Management Portal", kicker: team.name, size: "full", cls: "panel-portal", onBack: back, body: [body, status], footer });
  },

  _drawSquad(team, squad, players, rules) {
    const roster = this.roster;
    const order = [...squad.playingXI, ...squad.bench];
    const franchise = team.kind === TeamKind.Franchise;
    const overseasCount = squad.playingXI.filter((id) => roster.players.get(id)?.nationality !== team.country).length;
    let dragId = null;

    const moveTo = (id, targetIndex, toBench) => {
      const xi = squad.playingXI;
      const from = xi.indexOf(id);
      if (toBench) {
        if (from >= 0) xi.splice(from, 1);
      } else if (from >= 0) {
        xi.splice(from, 1);
        xi.splice(Math.min(targetIndex, xi.length), 0, id);
      } else if (xi.length < 11) {
        xi.splice(Math.min(targetIndex, xi.length), 0, id);
      } else {
        // Full XI: the dropped bench player takes the target's place.
        xi[Math.min(targetIndex, 10)] = id;
      }
      this.refresh();
    };

    const rows = [];
    order.forEach((id, i) => {
      const p = roster.players.get(id);
      const inXI = i < squad.playingXI.length;
      if (i === squad.playingXI.length) {
        rows.push(el("li", {
          class: "pt-bench-head",
          ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add("drop"); },
          ondragleave: (e) => e.currentTarget.classList.remove("drop"),
          ondrop: (e) => { e.preventDefault(); if (dragId) moveTo(dragId, 0, true); },
        }, `Bench · ${squad.bench.length}`));
      }
      const idx = inXI ? i : -1;
      const marks = [squad.captainId === id ? "c" : null, squad.wicketKeeperId === id ? "wk" : null, squad.impactSubstituteId === id ? "IP" : null].filter(Boolean);
      const overseas = franchise && p.nationality !== team.country;
      const ctl = [];
      if (inXI) {
        ctl.push(el("button", { type: "button", class: "icon-btn", "aria-label": `Move ${p.shortName} up`, disabled: idx === 0, "data-focus-key": `up-${id}`,
          onclick: () => { Ui.click(); swap(squad.playingXI, idx, idx - 1); this._focusKey = idx - 1 > 0 ? `up-${id}` : `down-${id}`; this.refresh(); } }, "▲"));
        ctl.push(el("button", { type: "button", class: "icon-btn", "aria-label": `Move ${p.shortName} down`, disabled: idx === squad.playingXI.length - 1, "data-focus-key": `down-${id}`,
          onclick: () => { Ui.click(); swap(squad.playingXI, idx, idx + 1); this._focusKey = idx + 1 < squad.playingXI.length - 1 ? `down-${id}` : `up-${id}`; this.refresh(); } }, "▼"));
        ctl.push(el("button", { type: "button", class: "icon-btn out", "aria-label": `Drop ${p.shortName} to the bench`,
          onclick: () => { Ui.click(); squad.playingXI.splice(idx, 1); this.refresh(); } }, "Out"));
      } else {
        ctl.push(el("button", { type: "button", class: "icon-btn in", "aria-label": `Pick ${p.shortName} in the XI`, disabled: squad.playingXI.length >= 11,
          onclick: () => { Ui.click(); squad.playingXI.push(id); this.refresh(); } }, "In"));
      }
      rows.push(el("li", {
        class: ["pt-row", inXI ? "xi" : "bench", this._portalPlayer === id ? "sel" : ""].join(" "),
        draggable: "true",
        ondragstart: (e) => { dragId = id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); e.currentTarget.classList.add("dragging"); },
        ondragend: (e) => e.currentTarget.classList.remove("dragging"),
        ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add("drop"); },
        ondragleave: (e) => e.currentTarget.classList.remove("drop"),
        ondrop: (e) => { e.preventDefault(); if (dragId && dragId !== id) moveTo(dragId, inXI ? idx : squad.playingXI.length, !inXI); },
      },
      el("span", { class: "grip", "aria-hidden": "true" }, "⋮⋮"),
      el("span", { class: "pt-num", text: inXI ? String(i + 1) : "" }),
      el("button", { type: "button", class: "pt-name", "data-pid": id, "data-focus-key": `p-${id}`,
        onclick: () => { Ui.click(); this._portalPlayer = id; this._portalPane = "player"; this._focusKey = `p-${id}`; this.refresh(); } },
      el("span", { class: "pt-name-text", text: `${p.firstName} ${p.lastName}` }),
      marks.map((m) => el("span", { class: `mark mark-${m.toLowerCase()}`, text: m })),
      overseas ? el("span", { class: "mark mark-os", title: "Overseas player", text: "✈" }) : null),
      el("span", { class: "pt-role", text: RoleShort[p.role] ?? "" }),
      el("span", { class: "pt-rating", text: DefaultContent.rating(p).toFixed(0) }),
      el("span", { class: "pt-ctl" }, ctl)));
    });

    const benchOpts = squad.bench.map((id) => roster.players.get(id)?.shortName ?? id);
    return [
      el("div", { class: "pt-squad-head" },
        el("h2", { class: "h2", text: "Playing XI & bench" }),
        el("span", { class: "pill" + (squad.playingXI.length === 11 ? " ok" : " bad"), text: `${squad.playingXI.length}/11` }),
        franchise ? el("span", { class: "pill" + (overseasCount > 4 ? " bad" : ""), title: "Overseas players in the XI", text: `✈ ${overseasCount}/4` }) : null),
      el("p", { class: "hint", text: "Batting order is top to bottom. Drag rows or use ▲ ▼; tap a name to edit the player." }),
      el("ol", { class: "pt-list", "data-scroll": "squad" }, rows),
      rules.impactPlayer ? el("div", { class: "form form-tight" },
        Ui.choice("Impact substitute", squad.impactSubstituteId ? squad.bench.indexOf(squad.impactSubstituteId) + 1 : 0, ["None", ...benchOpts],
          (v) => { squad.impactSubstituteId = v === 0 ? "" : squad.bench[v - 1]; this.refresh(); }, { forceSelect: true })) : null,
    ];
  },

  _drawPlayerPane(team, squad) {
    const p = this._portalPlayer ? this.roster.players.get(this._portalPlayer) : null;
    if (!p) {
      return el("div", { class: "pt-empty" }, el("p", { class: "muted", text: "Select a player to edit their name, role and skills." }));
    }
    const edited = (rerender) => { this._portalSaveRoster(); if (rerender) this.refresh(); };
    const syncName = () => {
      for (const n of this.ui.querySelectorAll(`[data-pid="${CSS.escape(p.id)}"] .pt-name-text`)) n.textContent = `${p.firstName} ${p.lastName}`;
      const h = this.ui.querySelector(".pe-name");
      if (h) h.textContent = `${p.firstName} ${p.lastName}`;
    };
    const skill = (label, obj, key) => Ui.slider(label, obj[key], 1, 99, (v) => { obj[key] = Math.round(v); edited(false); }, { step: 1, format: (v) => String(Math.round(v)) });
    const inXI = squad.playingXI.includes(p.id);

    const rows = [
      Ui.text("First name", p.firstName, (v) => { p.firstName = v; syncName(); edited(false); }),
      Ui.text("Last name", p.lastName, (v) => { p.lastName = v; syncName(); edited(false); }),
      Ui.text("Display name", p.displayName, (v) => { p.displayName = v; edited(false); }, { placeholder: p.lastName }),
      Ui.choice("Role", p.role, ["Batter", "Keeper", "All-rounder", "Bowler"], (v) => {
        p.role = v;
        if (v === PlayerRole.WicketKeeper) p.fielding.keeping = Math.max(p.fielding.keeping, 60);
        edited(true);
      }),
      Ui.choice("Bats", p.battingHand, ["Right", "Left"], (v) => { p.battingHand = v; edited(true); }),
      Ui.choice("Bowling", p.bowling.type, ["Doesn't bowl", "Fast", "Fast-medium", "Medium", "Off-spin", "Left-arm orthodox", "Leg-spin", "Left-arm wrist spin"], (v) => {
        const wasSpin = p.bowling.type >= BowlerType.OffSpin;
        p.bowling.type = v;
        if (v !== BowlerType.None) {
          if (p.bowling.paceKph <= 0 || wasSpin !== v >= BowlerType.OffSpin) p.bowling.paceKph = DefaultPace[v];
          if (v === BowlerType.LeftArmOrthodox || v === BowlerType.LeftArmWrist) p.bowlingArm = Handedness.Left;
          const stock = DeliveryProfiles.stock(v);
          p.bowling.repertoire = [stock, ...[...DeliveryProfiles.for(v)].map((d) => d.type).filter((d) => d !== stock)];
        }
        edited(true);
      }, { forceSelect: true }),
    ];
    if (p.canBowl) {
      rows.push(Ui.choice("Bowling arm", p.bowlingArm, ["Right", "Left"], (v) => { p.bowlingArm = v; edited(true); }));
      rows.push(Ui.slider("Pace", p.bowling.paceKph, p.isSpinner ? 60 : 100, p.isSpinner ? 110 : 160, (v) => { p.bowling.paceKph = Math.round(v); edited(false); },
        { step: 1, format: (v) => `${Math.round(v)} km/h` }));
    }
    rows.push(el("h3", { class: "h3", text: "Batting" }), skill("Technique", p.batting, "technique"), skill("Power", p.batting, "power"), skill("Timing", p.batting, "timing"));
    if (p.canBowl) {
      rows.push(el("h3", { class: "h3", text: `Bowling · ${bowlerTypeName(p.bowling.type)}` }), skill("Accuracy", p.bowling, "accuracy"));
      rows.push(p.isSpinner ? skill("Turn", p.bowling, "turn") : skill("Swing", p.bowling, "swing"));
    }
    rows.push(el("h3", { class: "h3", text: "Fielding" }), skill("Catching", p.fielding, "catching"));

    return [
      el("div", { class: "pe-head" },
        el("button", { type: "button", class: "btn btn-ghost pe-back", onclick: () => { Ui.click(); this._portalPane = "squad"; this.refresh(); } }, "← Squad"),
        el("div", {},
          el("h2", { class: "h2 pe-name", text: `${p.firstName} ${p.lastName}` }),
          el("div", { class: "muted", text: `#${p.shirtNumber} · ${p.nationality || team.country} · rating ${DefaultContent.rating(p).toFixed(0)}` }))),
      inXI ? el("div", { class: "pe-armband" },
        Ui.btn(squad.captainId === p.id ? "Captain ✓" : "Make captain", () => { squad.captainId = p.id; this.refresh(); }, { kind: squad.captainId === p.id ? "on" : null }),
        Ui.btn(squad.wicketKeeperId === p.id ? "Keeper ✓" : "Make keeper", () => { squad.wicketKeeperId = p.id; this.refresh(); }, { kind: squad.wicketKeeperId === p.id ? "on" : null }))
        : el("p", { class: "hint", text: "Pick this player in the XI to make them captain or keeper." }),
      el("div", { class: "form form-tight pe-form", "data-scroll": "editor" }, rows),
    ];
  },
};
