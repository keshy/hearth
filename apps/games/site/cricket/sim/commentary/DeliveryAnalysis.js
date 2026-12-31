import { LengthBand, LineBand } from "../core/Geometry.js";
import { ShotCommand } from "../batting/ShotCatalog.js";
import { ContactQuality, ExtraType } from "../model/Enums.js";

const LENGTH = {
  [LengthBand.FullToss]: "full tosses",
  [LengthBand.Yorker]: "yorkers",
  [LengthBand.Full]: "full deliveries",
  [LengthBand.Good]: "good-length balls",
  [LengthBand.Short]: "short balls",
  [LengthBand.Bouncer]: "bouncers",
};
const LINE = {
  [LineBand.WideLeg]: "well down the leg side",
  [LineBand.Leg]: "on the leg side",
  [LineBand.Stumps]: "at the stumps",
  [LineBand.Off]: "just outside off stump",
  [LineBand.WideOff]: "wide of off stump",
};
const sum = (balls, field) => balls.reduce((total, ball) => total + ball[field], 0);

function scorelessResponse(report) {
  if (report.intent?.command === ShotCommand.Leave && !report.hitPad) return "leaving";
  if (report.shot?.contact !== ContactQuality.Middle) return null;
  if (report.intent?.command === ShotCommand.Defend) return "defence";
  if (report.fielding?.fielderId != null && !report.fielding.dropped) return "fielded";
  return null;
}

/** Finds repeatable patterns in the actual line, length and result of recent deliveries. */
export class DeliveryAnalysis {
  constructor() { this._startInnings(null); }

  _startInnings(innings) {
    this._innings = innings;
    this._recent = [];
    this._spoken = new Set();
    this._lastBall = null;
    this._legalBalls = null;
    this._ballNumber = 0;
    this._lastAnalysis = -Infinity;
  }

  observe({ ball, innings, report }) {
    const incoming = report?.incoming;
    if (!incoming || !ball?.outcome || ball === this._lastBall) return null;
    if (innings !== this._innings) this._startInnings(innings);
    this._lastBall = ball;

    const { outcome } = ball;
    const legalBalls = innings?.legalBalls ?? null;
    if (legalBalls !== null && this._legalBalls !== null && legalBalls - this._legalBalls > Number(outcome.isLegal)) {
      this._recent.length = 0; // A simulation shortcut can skip past the balls we heard.
    }
    this._legalBalls = legalBalls;
    const eligible = outcome.isLegal && !ball.wasFreeHit;
    const runs = eligible && outcome.offBat && outcome.extra === ExtraType.None ? outcome.completedRuns : 0;
    const dot = eligible && !ball.wicketFell && ball.teamRuns === 0;
    const sample = {
      batter: ball.strikerId, line: incoming.line, length: incoming.length, eligible, runs,
      teamRuns: ball.teamRuns,
      dot,
      response: dot ? scorelessResponse(report) : null,
      clean: runs > 0 && !ball.wicketFell && report.shot?.contact === ContactQuality.Middle,
      shot: report.shot?.shot?.name?.toLowerCase(),
      beaten: report.beaten && !report.hitPad,
    };
    this._recent.push(sample);
    if (this._recent.length > 24) this._recent.shift();
    this._ballNumber++;
    return ball.inningsEnded ? null : sample;
  }

  suggest(ball) {
    if (!ball?.eligible || this._ballNumber - this._lastAnalysis < 8) return null;
    const length = LENGTH[ball.length], line = LINE[ball.line];
    if (!length || !line) return null;

    const sameZone = (other) => other.eligible && other.line === ball.line && other.length === ball.length;
    const faced = this._recent.filter((other) => other.eligible && other.batter === ball.batter).slice(-8);
    const batterZone = faced.filter(sameZone);
    const angle = ball.clean ? this._scoring(ball, faced, batterZone) : ball.dot ? this._pressure(ball, sameZone, batterZone) : null;
    if (!angle) return null;

    const key = `${angle.subject}/${ball.line}/${ball.length}`;
    if (this._spoken.has(key)) return null;
    return { key, situation: angle.situation, tokens: { zone: `${length} ${line}`, ...angle.tokens } };
  }

  _scoring(ball, faced, zone) {
    const runs = sum(faced, "runs"), zoneRuns = sum(zone, "runs");
    const cleanShots = zone.filter((other) => other.clean);
    if (runs < Math.max(10, faced.length * 1.25) || zone.length < 3 || zoneRuns < zone.length * 1.5 || cleanShots.length < 2) return null;

    const repeatedShot = ball.shot && cleanShots.filter((other) => other.shot === ball.shot).length >= 2;
    return {
      subject: `scoring/${ball.batter}`,
      situation: repeatedShot ? "line_length_shot" : "line_length_scoring",
      tokens: { zoneRuns: String(zoneRuns), zoneBalls: String(zone.length), scoringShot: ball.shot },
    };
  }

  _pressure(ball, sameZone, batterZone) {
    const misses = batterZone.filter((other) => other.dot && other.beaten).length;
    if (ball.beaten && misses >= 2 && batterZone.length >= 3 && sum(batterZone, "runs") <= 2) {
      return { subject: `pressure/${ball.batter}`, situation: "line_length_beaten", tokens: { misses: String(misses) } };
    }

    const recent = this._recent.slice(-8);
    if (recent.length < 6 || sum(recent, "teamRuns") > 5 || recent.filter((other) => other.dot).length < 4) return null;

    const zone = recent.filter(sameZone);
    const dots = zone.filter((other) => other.dot).length;
    if (dots < 3 || dots < zone.length * 0.75) return null;

    if (ball.response) {
      const faced = zone.filter((other) => other.batter === ball.batter);
      const scoreless = faced.filter((other) => other.dot);
      const handledAlike = scoreless.filter((other) => other.response === ball.response).length;
      if (faced.length >= 3 && scoreless.length >= faced.length * 0.75 && handledAlike >= Math.max(2, scoreless.length / 2)) {
        return {
          subject: `pressure/${ball.batter}`,
          situation: `line_length_${ball.response}`,
          tokens: { batterDots: String(scoreless.length), batterZoneBalls: String(faced.length) },
        };
      }
    }

    return {
      subject: "bowling",
      situation: "line_length_control",
      tokens: { zoneDots: String(dots), zoneBalls: String(zone.length) },
    };
  }

  said(angle) {
    this._lastAnalysis = this._ballNumber;
    this._spoken.add(angle.key);
  }
}
