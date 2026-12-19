import { InningsEndReason } from "../../sim/rules/Innings.js";
import { PracticeMode } from "./MatchConfig.js";

/**
 * The scoreboard as of the last completed ball. Taken between deliveries so the HUD never gives
 * away what happened before the ball has visibly finished.
 */
export class ScoreSnapshot {
  constructor() {
    this.battingShort = "";
    this.bowlingShort = "";
    this.score = "";
    this.overs = "";
    this.striker = "";
    this.nonStriker = "";
    this.bowler = "";
    this.situation = "";
    this.phase = "";
    this.result = "";
    this.inningsSummaries = [];
    /** Structured copies of the batter/bowler lines for the broadcast bug. */
    this.strikerName = "";
    this.strikerFigures = "";
    this.nonStrikerName = "";
    this.nonStrikerFigures = "";
    this.bowlerName = "";
    this.bowlerFigures = "";
    this.target = null;
  }

  static from(s, cfg) {
    const snap = new ScoreSnapshot();
    const m = s.match;
    const inn = s.innings;
    for (const i of m.inningsList)
      snap.inningsSummaries.push(`${s.teamById(i.battingTeamId).shortName}  ${i.runs}/${i.wickets}  (${i.oversText} ov)${i.endReason === InningsEndReason.Declared ? " dec" : ""}`);
    if (m.isOver) snap.result = m.result.summary;
    if (inn == null) return snap;

    snap.battingShort = s.teamById(inn.battingTeamId).shortName;
    snap.bowlingShort = s.teamById(inn.bowlingTeamId).shortName;
    snap.score = `${inn.runs}/${inn.wickets}`;
    snap.overs = inn.oversText;
    snap.target = inn.target ?? null;
    const card = (c, onStrike) => {
      const p = s.p(c.playerId);
      return `${onStrike ? "▶ " : "   "}${p?.shortName}  ${c.runs} (${c.balls})`;
    };
    if (!inn.isComplete) {
      snap.striker = card(inn.striker, true);
      snap.nonStriker = card(inn.nonStriker, false);
      snap.strikerName = s.p(inn.striker.playerId)?.shortName ?? "";
      snap.strikerFigures = `${inn.striker.runs} (${inn.striker.balls})`;
      snap.nonStrikerName = s.p(inn.nonStriker.playerId)?.shortName ?? "";
      snap.nonStrikerFigures = `${inn.nonStriker.runs} (${inn.nonStriker.balls})`;
    }
    if (inn.currentBowlerId != null) {
      const b = inn.bowlerCard(inn.currentBowlerId);
      snap.bowlerName = s.p(inn.currentBowlerId)?.shortName ?? "";
      snap.bowlerFigures = `${b.wickets}-${b.runs} (${b.oversText})`;
      snap.bowler = `${snap.bowlerName}  ${snap.bowlerFigures}`;
    }

    let sb = "";
    if (cfg.practice !== PracticeMode.None) sb += "Practice nets";
    else if (inn.target != null && inn.ballsRemaining != null) {
      const need = inn.runsRequired ?? 0;
      const balls = inn.ballsRemaining;
      const rrr = balls > 0 ? need * 6 / balls : 0;
      sb += `Need ${need} from ${balls} balls · RRR ${rrr.toFixed(2)} · CRR ${inn.runRate.toFixed(2)}`;
    } else if (inn.target != null) {
      sb += `Need ${inn.runsRequired} to win · CRR ${inn.runRate.toFixed(2)}`;
    } else if (!s.setup.rules.isLimitedOvers) {
      const innNo = m.inningsList.length;
      const lead = ScoreSnapshot.leadText(s, inn);
      sb += `Day ${m.day} · Innings ${innNo}${lead} · RR ${inn.runRate.toFixed(2)}`;
    } else {
      sb += `CRR ${inn.runRate.toFixed(2)}`;
      if (inn.ballsRemaining != null && inn.legalBalls > 0)
        sb += ` · Projected ${inn.runs + Math.trunc(inn.runRate * inn.ballsRemaining / 6)}`;
    }
    snap.situation = sb;

    const over = inn.currentOver;
    const pp = s.setup.rules.powerplays.find((p) => over >= p.fromOver && over <= p.toOver);
    if (s.setup.rules.isLimitedOvers && pp != null && pp.maxFieldersOutsideCircle <= 2) snap.phase = "POWERPLAY";
    if (inn.freeHitNext) snap.phase = "FREE HIT";
    return snap;
  }

  static leadText(s, inn) {
    const bat = s.match.totalRuns(inn.battingTeamId);
    const bowl = s.match.totalRuns(inn.bowlingTeamId);
    if (s.match.inningsList.length === 1) return "";
    const diff = bat - bowl;
    return diff >= 0 ? ` · Lead by ${diff}` : ` · Trail by ${-diff}`;
  }
}
