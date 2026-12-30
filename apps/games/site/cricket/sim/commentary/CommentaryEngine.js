import { assignInit } from "../core/MathUtil.js";
import { SimRandom } from "../core/SimRandom.js";
import { ShotCommand } from "../batting/ShotCatalog.js";
import { MatchEventKind } from "../events/MatchEvents.js";
import { ContactQuality, DismissalType, TimingGrade } from "../model/Enums.js";
import { Voice } from "./CommentaryBank.js";
import { DeliveryAnalysis } from "./DeliveryAnalysis.js";
import { SledgeBy, SledgeResult } from "../play/Sledging.js";

/**
 * One spoken line. Segments alternate between fixed phrases (clip key "phrase:<templateId>:<n>")
 * and names ("name:<playerId>"); the audio layer plays clips in order and falls back to
 * on-device TTS for any segment without a clip.
 */
export class CommentaryLine {
  constructor(init = {}) {
    this.voice = Voice.PlayByPlay;
    this.templateId = null;
    this.text = "";
    /** @type {{ clipKey: string, text: string }[]} (C# tuple list) */
    this.segments = [];
    this.excitement = 0;
    assignInit(this, init);
  }
}

export class CommentaryEngine {
  /**
   * @param {Iterable<import("./CommentaryBank.js").CommentaryTemplate>} templates
   * @param {(id: string) => import("../model/Roster.js").Player|null} player
   * @param {(teamId: string) => string} teamName
   * @param {number|bigint} seed
   */
  constructor(templates, player, teamName, seed) {
    /** @type {Map<string, import("./CommentaryBank.js").CommentaryTemplate[]>} */
    this._bySituation = new Map();
    for (const t of templates) {
      if (!this._bySituation.has(t.situation)) this._bySituation.set(t.situation, []);
      this._bySituation.get(t.situation).push(t);
    }
    this._player = player;
    this._teamName = teamName;
    this._rng = new SimRandom(seed);
    this._recent = [];
    this._deliveryAnalysis = new DeliveryAnalysis();

    this._dotStreak = 0;
    this._boundariesThisOver = 0;
    this._partnershipRuns = 0;
    this._ballsSinceColour = 0;

    this.colourFrequency = 0.35;
  }

  /** @returns {CommentaryLine[]} */
  onEvent(e) {
    const lines = [];
    const tokens = this._tokens(e);
    const delivery = this._deliveryAnalysis.observe(e);

    switch (e.kind) {
      case MatchEventKind.InningsStart:
        this._dotStreak = this._boundariesThisOver = this._partnershipRuns = this._ballsSinceColour = 0;
        break;
      case MatchEventKind.Four: {
        this._boundariesThisOver++;
        this._dotStreak = 0;
        this._partnershipRuns += 4;
        const c = e.report?.shot?.contact;
        const edged = c === ContactQuality.OutsideEdge || c === ContactQuality.InsideEdge;
        this._say(lines, edged ? "four_edge" : "four", tokens, 0.8);
        break;
      }
      case MatchEventKind.Six:
        this._boundariesThisOver++;
        this._dotStreak = 0;
        this._partnershipRuns += 6;
        this._say(lines, "six", tokens, 1);
        break;
      case MatchEventKind.Dot: {
        this._dotStreak++;
        const intent = e.report?.intent;
        const dot = intent?.command === ShotCommand.Leave ? "dot_left"
          : e.report?.fielding != null ? "dot_fielded"
          : "dot_defended";
        if (this._rng.chance(0.6)) this._say(lines, dot, tokens, 0.1);
        break;
      }
      case MatchEventKind.Beaten:
        this._say(lines, "beaten", tokens, 0.5);
        break;
      case MatchEventKind.NearMiss:
        this._say(lines, "near_miss", tokens, 0.6);
        break;
      case MatchEventKind.Runs:
        this._dotStreak = 0;
        this._partnershipRuns += e.value;
        this._say(lines, e.value === 1 ? "single" : "runs", tokens, 0.2);
        break;
      case MatchEventKind.Wicket:
        this._partnershipRuns = 0;
        this._dotStreak = 0;
        this._say(lines, wicketSituation(e), tokens, 1);
        break;
      case MatchEventKind.Wide: this._say(lines, "wide", tokens, 0.2); break;
      case MatchEventKind.NoBall: this._say(lines, "noball", tokens, 0.3); break;
      case MatchEventKind.FreeHit: this._say(lines, "freehit", tokens, 0.4); break;
      case MatchEventKind.Dropped: this._say(lines, "dropped", tokens, 0.9); break;
      case MatchEventKind.EdgeSafe: this._say(lines, "edge_safe", tokens, 0.6); break;
      case MatchEventKind.Maiden: this._say(lines, "maiden", tokens, 0.3); break;
      case MatchEventKind.OverComplete:
        this._boundariesThisOver = 0;
        if (this._rng.chance(0.5)) this._say(lines, "over_complete", tokens, 0.1);
        break;
      case MatchEventKind.Milestone: this._say(lines, e.value >= 100 ? "milestone_100" : "milestone_50", tokens, 1); break;
      case MatchEventKind.BowlerMilestone: this._say(lines, "bowler_5", tokens, 1); break;
      case MatchEventKind.NewBatter: this._say(lines, "new_batter", tokens, 0.2); break;
      case MatchEventKind.InningsEnd: this._say(lines, "innings_end", tokens, 0.6); break;
      case MatchEventKind.MatchEnd: this._say(lines, "match_end", tokens, 1); break;
      case MatchEventKind.Sledge: {
        const s = e.sledge;
        const prefix = s.by === SledgeBy.Bowler ? "sledge" : "chirp";
        const kind = s.result === SledgeResult.Rattled ? "rattled" : s.result === SledgeResult.FiredUp ? "fired"
          : s.result === SledgeResult.Stopped ? "stopped" : s.result === SledgeResult.Penalty ? null : "shrug";
        if (kind) this._say(lines, `${prefix}_${kind}`, tokens, 0.5);
        break;
      }
      case MatchEventKind.UmpireWarning: this._say(lines, "umpire_warning", tokens, 0.5); break;
      case MatchEventKind.PenaltyRuns: this._say(lines, "penalty_runs", tokens, 0.7); break;
    }

    const regularColour = e.kind === MatchEventKind.Four || e.kind === MatchEventKind.Six ||
      e.kind === MatchEventKind.Dot || e.kind === MatchEventKind.Runs;
    if (regularColour || (delivery?.dot && (e.kind === MatchEventKind.Beaten || e.kind === MatchEventKind.NearMiss))) {
      this._ballsSinceColour++;
      this._addColour(lines, e, tokens, delivery, regularColour);
    }
    return lines;
  }

  _addColour(lines, e, tokens, delivery, regularColour) {
    if (this._ballsSinceColour < 3 || !this._rng.chance(this.colourFrequency)) return;

    const angle = this._deliveryAnalysis.suggest(delivery);
    if (angle && this._rng.chance(0.65)) {
      const analysisTokens = new Map(tokens);
      for (const [key, value] of Object.entries(angle.tokens)) analysisTokens.set(key, value);
      if (this._say(lines, angle.situation, analysisTokens, 0.1)) {
        this._deliveryAnalysis.said(angle);
        this._ballsSinceColour = 0;
        return;
      }
    }
    if (!regularColour) return;

    let situation;
    if (this._boundariesThisOver >= 2 && (e.kind === MatchEventKind.Four || e.kind === MatchEventKind.Six)) {
      tokens.set("count", String(this._boundariesThisOver));
      situation = "boundaries_over";
    } else if (this._dotStreak >= 5) {
      tokens.set("count", String(this._dotStreak));
      situation = "pressure_dots";
    } else if (e.innings?.target != null && e.innings.ballsRemaining != null && this._rng.chance(0.6)) {
      situation = "chase";
    } else if (this._partnershipRuns >= 30 && this._rng.chance(0.4)) {
      tokens.set("partnership", String(this._partnershipRuns));
      situation = "partnership";
    } else {
      situation = this._rng.chance(0.6) ? "stats_batter" : this._rng.chance(0.5) ? "stats_bowler" : "run_rate";
    }

    if (this._say(lines, situation, tokens, 0.1)) this._ballsSinceColour = 0;
  }

  _say(lines, situation, tokens, excitement) {
    const options = this._bySituation.get(situation);
    if (!options || options.length === 0) return false;

    let fresh = options.filter((o) => !this._recent.includes(o.id) && canFill(o.text, tokens));
    if (fresh.length === 0) fresh = options.filter((o) => canFill(o.text, tokens));
    if (fresh.length === 0) return false;

    const template = fresh[this._rng.rangeInt(0, fresh.length)];
    this._recent.push(template.id);
    while (this._recent.length > 12) this._recent.shift();

    lines.push(CommentaryEngine.render(template, tokens, excitement));
    return true;
  }

  /**
   * Fills a template. tokens: Map<string, string> (a plain object also works); a "<key>#clip"
   * entry overrides the clip key for that token.
   * @returns {CommentaryLine}
   */
  static render(template, tokens, excitement) {
    const tk = tokens instanceof Map ? tokens : new Map(Object.entries(tokens));
    const line = new CommentaryLine({ voice: template.voice, templateId: template.id, excitement });
    let text = "";
    const src = template.text;
    let pos = 0;
    let phrase = 0;

    while (pos < src.length) {
      let open = src.indexOf("{", pos);
      if (open < 0) open = src.length;
      if (open > pos) {
        const literal = src.substring(pos, open);
        line.segments.push({ clipKey: `phrase:${template.id}:${phrase++}`, text: literal });
        text += literal;
      }
      if (open >= src.length) break;

      const close = src.indexOf("}", open);
      const key = src.substring(open + 1, close);
      const value = tk.get(key);
      if (value === undefined) throw new Error(`Missing commentary token '${key}'.`);
      const clip = tk.has(key + "#clip") ? tk.get(key + "#clip") : `tts:${key}`;
      line.segments.push({ clipKey: clip, text: value });
      text += value;
      pos = close + 1;
    }

    line.text = text;
    return line;
  }

  /** @returns {Map<string, string>} */
  _tokens(e) {
    const t = new Map();
    const name = (key, id) => {
      if (!id) return;
      const p = this._player(id);
      if (p == null) return;
      t.set(key, p.shortName);
      t.set(key + "#clip", `name:${p.id}`);
    };

    name("batter", e.batterId);
    name("bowler", e.bowlerId);
    name("fielder", e.fielderId);

    const inn = e.innings;
    if (inn != null) {
      t.set("team", this._teamName(inn.battingTeamId));
      if (inn.bowlingTeamId != null) t.set("bowlingTeam", this._teamName(inn.bowlingTeamId));
      t.set("score", `${inn.runs} for ${inn.wickets}`);
      t.set("overs", inn.oversText);
      t.set("runRate", inn.runRate.toFixed(1));
      if (inn.runsRequired != null) t.set("required", String(inn.runsRequired));
      if (inn.ballsRemaining != null) t.set("ballsLeft", String(inn.ballsRemaining));

      const batterCard = inn.batters.find((b) => b.playerId === e.batterId);
      if (batterCard) {
        t.set("batterRuns", String(batterCard.runs));
        t.set("batterBalls", String(batterCard.balls));
      }
      const bowlerCard = inn.bowlers.find((b) => b.playerId === e.bowlerId);
      if (bowlerCard) t.set("figures", `${bowlerCard.wickets} for ${bowlerCard.runs}`);
    }

    if (e.value > 0) t.set("runs", String(e.value));
    if (e.teamId) t.set("side", this._teamName(e.teamId));
    if (e.text) t.set("result", e.text);

    const shot = e.report?.shot;
    if (shot?.shot != null && shot.madeContact) {
      t.set("shot", shot.shot.name.toLowerCase());
      t.set("quality", shot.timing === TimingGrade.Perfect ? "Glorious" : shot.timing === TimingGrade.Good ? "Lovely" : "Powerful");
    }
    return t;
  }
}

function canFill(text, tokens) {
  let i = 0;
  while ((i = text.indexOf("{", i)) >= 0) {
    const end = text.indexOf("}", i);
    if (end < 0) return false;
    if (!tokens.has(text.substring(i + 1, end))) return false;
    i = end + 1;
  }
  return true;
}

function wicketSituation(e) {
  const r = e.report;
  switch (e.dismissal) {
    case DismissalType.Bowled: return r != null && r.playedOn ? "wicket_played_on" : "wicket_bowled";
    case DismissalType.Caught:
      if (r != null && r.caughtBehind) return "wicket_caught_behind";
      if (r != null && r.caughtAtSlip) return "wicket_caught_slip";
      return r?.fielding != null && r.fielding.catchWasDifficult ? "wicket_caught_hard" : "wicket_caught";
    case DismissalType.Lbw: return "wicket_lbw";
    case DismissalType.RunOut: return "wicket_runout";
    case DismissalType.Stumped: return "wicket_stumped";
    default: return "wicket_bowled";
  }
}
