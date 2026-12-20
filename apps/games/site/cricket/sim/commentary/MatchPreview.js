import { clamp } from "../core/MathUtil.js";
import { SimRandom } from "../core/SimRandom.js";
import { DeliveryProfiles } from "../bowling/DeliveryProfiles.js";
import { BowlerType, Handedness, MatchFormat, PitchType, PlayerRole } from "../model/Enums.js";
import { Voice } from "./CommentaryBank.js";
import { CommentaryLine } from "./CommentaryEngine.js";

const BowlStyle = {
  [BowlerType.Fast]: "fast",
  [BowlerType.FastMedium]: "fast-medium",
  [BowlerType.Medium]: "medium",
  [BowlerType.OffSpin]: "off-spin",
  [BowlerType.LeftArmOrthodox]: "left-arm orthodox",
  [BowlerType.LegSpin]: "leg-spin",
  [BowlerType.LeftArmWrist]: "left-arm wrist spin",
};

const RoleTag = { [PlayerRole.Batter]: "BAT", [PlayerRole.WicketKeeper]: "WK", [PlayerRole.AllRounder]: "AR", [PlayerRole.Bowler]: "BOWL" };

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round5 = (v) => Math.round(v / 5) * 5;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One player in a preview line-up. */
export class PreviewPlayer {
  constructor(p, order, squad) {
    this.player = p;
    this.order = order;
    this.name = p.shortName;
    this.fullName = `${p.firstName} ${p.lastName}`.trim() || p.shortName;
    this.role = p.role;
    this.roleTag = RoleTag[p.role] ?? "";
    this.captain = p.id === squad.captainId;
    this.keeper = p.id === squad.wicketKeeperId;
    this.bat = (p.batting.technique + p.batting.timing + p.batting.power) / 3;
    const spin = DeliveryProfiles.isSpin(p.bowling.type);
    this.spin = p.canBowl && spin;
    this.pace = p.canBowl && !spin;
    this.bowl = p.canBowl && !this.keeper ? (p.bowling.accuracy + p.bowling.variation + (spin ? p.bowling.turn : p.bowling.seam)) / 3 : 0;
    this.bowlerRole = p.role === PlayerRole.Bowler || p.role === PlayerRole.AllRounder;
    this.kph = p.bowling.paceKph;
    const left = p.bowlingArm === Handedness.Left && !spin ? "left-arm " : "";
    this.style = p.canBowl ? `${left}${BowlStyle[p.bowling.type] ?? ""}` : "";
    this.hand = p.battingHand === Handedness.Left ? "LHB" : "RHB";
  }
}

/** A side's XI and what it adds up to, all 0–100. */
export class TeamProfile {
  /**
   * @param {import("../model/Roster.js").Team} team
   * @param {import("../model/Roster.js").MatchSquad} squad
   * @param {(id: string) => import("../model/Roster.js").Player|null} player
   * @param {import("../physics/PitchConditions.js").PitchConditions} pitch
   */
  constructor(team, squad, player, pitch) {
    this.team = team;
    this.xi = squad.playingXI.map((id, i) => player(id)).filter((p) => p != null).map((p, i) => new PreviewPlayer(p, i + 1, squad));
    const xi = this.xi;
    // Initials where two of the XI share a name.
    const seen = new Map();
    for (const p of xi) seen.set(p.name, (seen.get(p.name) ?? 0) + 1);
    for (const p of xi) if (seen.get(p.name) > 1 && p.player.firstName) p.name = `${p.player.firstName[0]} ${p.player.lastName}`;
    this.captain = xi.find((p) => p.captain) ?? null;
    this.keeper = xi.find((p) => p.keeper) ?? null;
    this.batters = xi.filter((p) => p.role === PlayerRole.Batter || p.role === PlayerRole.WicketKeeper).length;
    this.allRounders = xi.filter((p) => p.role === PlayerRole.AllRounder).length;
    this.bowlers = xi.filter((p) => p.role === PlayerRole.Bowler).length;

    this.batting = avg(xi.slice(0, 7).map((p) => p.bat));
    /** Batting order position of the last player who can really bat. */
    this.depthTo = xi.reduce((d, p) => (p.bat >= 52 ? p.order : d), 0);
    const paceBowlers = xi.filter((p) => p.pace && p.bowl > 0).sort((a, b) => b.bowl - a.bowl);
    const spinBowlers = xi.filter((p) => p.spin && p.bowl > 0).sort((a, b) => b.bowl - a.bowl);
    const top = (list, n) => avg([...list.slice(0, n).map((p) => p.bowl), ...Array(Math.max(0, n - list.length)).fill(30)]);
    this.paceAttack = top(paceBowlers, 3);
    this.spinAttack = top(spinBowlers, 2);
    this.paceBowlers = paceBowlers;
    this.spinBowlers = spinBowlers;
    this.bowlingOptions = paceBowlers.length + spinBowlers.length;
    // What the surface rewards.
    const spinWeight = pitch.type === PitchType.Dusty || pitch.type === PitchType.Cracked ? 0.55 : pitch.type === PitchType.Green ? 0.2 : 0.35;
    this.attack = this.paceAttack * (1 - spinWeight) + this.spinAttack * spinWeight;
    this.fielding = avg(xi.map((p) => (p.player.fielding.catching + p.player.fielding.groundFielding + p.player.fielding.throwing) / 3));
    this.allRound = clamp(40 + 6 * this.allRounders + 3 * Math.max(0, this.depthTo - 7) + 2 * Math.max(0, this.bowlingOptions - 5), 0, 100);
    this.overall = 0.5 * this.batting + 0.4 * this.attack + 0.1 * this.fielding;
    this.bestBatter = [...xi].sort((a, b) => b.bat - a.bat)[0] ?? null;
    this.bestBowler = [...paceBowlers, ...spinBowlers].sort((a, b) => b.bowl - a.bowl)[0] ?? null;
  }

  /** "pace-heavy", "spin-heavy" or "balanced". */
  get attackKind() {
    if (this.spinBowlers.length >= 3 || this.spinAttack > this.paceAttack + 8) return "spin-heavy";
    if (this.spinBowlers.length <= 1 && this.paceAttack > this.spinAttack + 8) return "pace-heavy";
    return "balanced";
  }
}

/**
 * The pre-match show: both line-ups, what they add up to, the conditions, and the commentators
 * setting it all up. Presentation only; it never touches the match's random stream.
 */
export class MatchPreview {
  /**
   * @param {object} o
   * @param {import("../play/MatchSession.js").MatchSession} o.session after the toss
   * @param {{ name: string, city: string }} o.stadium
   * @param {string} o.formatName e.g. "20-over T20"
   * @param {boolean} [o.night]
   * @param {number|bigint} [o.seed]
   */
  static build({ session, stadium, formatName, night = false, seed = 1 }) {
    const s = session;
    const inn = s.innings;
    const pitch = s.setup.pitch;
    const rules = s.setup.rules;
    const first = s.teamById(inn.battingTeamId), second = s.teamById(inn.bowlingTeamId);
    const a = new TeamProfile(first, s.squadOf(first.id), (id) => s.p(id), pitch);
    const b = new TeamProfile(second, s.squadOf(second.id), (id) => s.p(id), pitch);
    const rng = new SimRandom(BigInt.asUintN(64, BigInt(seed) ^ 0x9E3779B97F4A7C15n));
    const pick = (...xs) => xs[rng.rangeInt(0, xs.length)];

    const toss = s.match.tossWinnerId ?? null;
    const tossWinner = toss != null ? s.teamById(toss) : null;
    const choseBat = !!s.match.electedToBat;

    const diff = a.overall - b.overall;
    const pA = 1 / (1 + Math.exp(-diff / 6));
    const favourite = Math.abs(pA - 0.5) < 0.06 ? null : pA > 0.5 ? { team: first, pct: Math.round(pA * 100) } : { team: second, pct: Math.round((1 - pA) * 100) };
    const par = MatchPreview.par(rules, pitch);

    const comparison = [
      { label: "Batting", a: a.batting, b: b.batting },
      { label: "Pace attack", a: a.paceAttack, b: b.paceAttack },
      { label: "Spin attack", a: a.spinAttack, b: b.spinAttack },
      { label: "All-round depth", a: a.allRound, b: b.allRound },
      { label: "Fielding", a: a.fielding, b: b.fielding },
    ];

    const P = (text, excitement = 0.3) => new CommentaryLine({ voice: Voice.PlayByPlay, text, segments: [{ clipKey: "tts:preview", text }], excitement });
    const C = (text, excitement = 0.3) => new CommentaryLine({ voice: Voice.Colour, text, segments: [{ clipKey: "tts:preview", text }], excitement });

    const intro = [
      P(`${night ? "Good evening" : pick("Good afternoon", "Hello")}, and welcome to ${stadium.name}${stadium.city ? ` in ${stadium.city}` : ""} for this ${formatName} between ${first.name} and ${second.name}.`, 0.5),
      tossWinner ? P(`${tossWinner.name} won the toss and chose to ${choseBat ? "bat" : "bowl"} first.`) : null,
      C(MatchPreview.conditionsLine(pitch, night, stadium)),
    ].filter(Boolean);

    const teamLines = (t, batting) => {
      const lines = [];
      const lead = [t.captain && `${t.captain.name} captains`, t.keeper && `${t.keeper.name} has the gloves`].filter(Boolean).join(", ");
      lines.push(P(`${t.team.name} go in with ${plural(t.batters, "specialist batter")}, ${plural(t.allRounders, "all-rounder")} and ${plural(t.bowlers, "frontline bowler")}.${lead ? ` ${lead}.` : ""}`));
      const [o1, o2] = t.xi;
      if (o1 && o2) {
        const star = t.bestBatter === o1 || t.bestBatter === o2 ? `${t.bestBatter.name} in particular` : t.bestBatter.name;
        lines.push(C(t.batting >= 72 ? `A strong top order. ${o1.name} and ${o2.name} open${batting ? " the batting" : " the reply"}, and ${star} is the wicket everyone wants.`
          : t.batting >= 62 ? `${o1.name} and ${o2.name} open up, with ${star} the key man in this line-up.`
            : `The batting looks a little thin on paper. A lot rests on ${t.bestBatter.name}.`));
      }
      lines.push(C(t.depthTo >= 9 ? `They bat deep, too, right down to number ${t.depthTo}.`
        : t.depthTo <= 6 ? `The tail starts early at number ${t.depthTo + 1}, so early wickets would really hurt.`
          : t.depthTo === 7 ? `${t.xi[6]?.name ?? "The number seven"} at seven is the last of the batting; after that it's the bowlers.`
            : `The batting goes down to number ${t.depthTo}, with ${t.xi[t.depthTo - 1]?.name} a useful hitter down there.`));
      const pace = t.paceBowlers[0], spin = t.spinBowlers[0];
      const kind = t.attackKind;
      lines.push(P(kind === "spin-heavy" && spin ? `With the ball, it's a spin-heavy attack: ${spin.name}'s ${spin.style} will be key${pace ? `, with ${pace.name} taking the new ball` : ""}.`
        : pace ? `With the ball, ${kind === "pace-heavy" ? "it's pace all the way" : "a balanced attack"}: ${pace.name} leads the way at around ${pace.kph} clicks${spin ? `, and ${spin.name} brings the ${spin.style}` : ""}.`
          : `${t.bowlingOptions} bowling options for the captain to juggle.`));
      return lines;
    };

    const balance = [];
    if (favourite) balance.push(P(`On paper, ${favourite.team.name} have the edge. We make it ${favourite.pct} percent to ${100 - favourite.pct}.`, 0.4));
    else balance.push(P(pick("Honestly, there's very little to choose between these two.", "On paper, this is too close to call."), 0.4));
    const batEdge = a.batting - b.batting, bowlEdge = a.attack - b.attack;
    if (Math.sign(batEdge) !== Math.sign(bowlEdge) && Math.abs(batEdge) > 2 && Math.abs(bowlEdge) > 2) {
      const bats = batEdge > 0 ? first : second, bowls = batEdge > 0 ? second : first;
      balance.push(C(`${bats.name} have the stronger batting, but ${bowls.name} have the better attack for this surface. Bat against ball.`));
    } else if (Math.abs(a.allRound - b.allRound) > 8) {
      const deep = a.allRound > b.allRound ? a : b;
      balance.push(C(`The all-rounders could decide it. ${deep.team.name} have more balance, more options.`));
    }
    if (a.bestBatter && b.bestBowler) balance.push(C(`The battle to watch: ${a.bestBatter.name} against ${b.bestBowler.name}.`));
    balance.push(P(`${rules.format === MatchFormat.Test ? `A first-innings total of around ${par} would be a good effort here` : `Par on this surface looks around ${par}`}. Let's get under way!`, 0.5));

    return {
      first: a,
      second: b,
      tossWinner,
      choseBat,
      favourite,
      par,
      comparison,
      conditions: MatchPreview.conditionTags(pitch, night, stadium),
      slides: [
        { kind: "intro", lines: intro },
        { kind: "team", team: a, lines: teamLines(a, true) },
        { kind: "team", team: b, lines: teamLines(b, false) },
        { kind: "balance", lines: balance },
      ],
    };
  }

  /** A sensible first-innings score for the conditions. */
  static par(rules, pitch) {
    const t = pitch.type;
    if (rules.format === MatchFormat.Test) {
      return round5(t === PitchType.Flat ? 420 : t === PitchType.Green ? 290 : t === PitchType.Cracked ? 280 : t === PitchType.Dusty ? 320 : 350);
    }
    const perOver = rules.format === MatchFormat.T20
      ? (t === PitchType.Flat ? 9.0 : t === PitchType.Green ? 7.4 : t === PitchType.Dusty ? 7.6 : t === PitchType.Cracked ? 7.2 : 8.2)
      : (t === PitchType.Flat ? 6.0 : t === PitchType.Green ? 4.9 : t === PitchType.Dusty ? 5.0 : t === PitchType.Cracked ? 4.8 : 5.4);
    const overs = rules.oversPerInnings;
    return overs <= 10 ? Math.round(perOver * overs * 1.1) : round5(perOver * overs);
  }

  static conditionsLine(pitch, night, stadium) {
    const surface = {
      [PitchType.Balanced]: "The pitch looks a good, even surface: something in it for batters and bowlers alike.",
      [PitchType.Green]: "There's a real green tinge to this pitch. The seamers will be licking their lips.",
      [PitchType.Flat]: "It's a belter of a pitch. Flat, hard, and full of runs.",
      [PitchType.Dusty]: "The surface is dry and dusty. This should turn, and more as the match goes on.",
      [PitchType.Cracked]: "There are cracks on a length. Variable bounce could play tricks.",
    }[pitch.type] ?? "";
    const air = pitch.overcast > 0.5 ? " With cloud cover overhead, look for swing early on."
      : pitch.humidity > 0.7 ? ` It's humid${night ? ", and dew could come into it later under the lights" : ", which could help the swing bowlers"}.`
        : night ? " Under the lights, the new ball could do a bit." : "";
    const alt = (stadium.altitudeM ?? pitch.altitudeM) > 1000 ? " And at this altitude, the ball flies." : "";
    return `${surface}${air}${alt}`;
  }

  static conditionTags(pitch, night, stadium) {
    const tags = [{ [PitchType.Balanced]: "Even pitch", [PitchType.Green]: "Green top", [PitchType.Flat]: "Flat deck", [PitchType.Dusty]: "Dusty turner", [PitchType.Cracked]: "Cracked surface" }[pitch.type]];
    if (pitch.overcast > 0.5) tags.push("Overcast");
    if (pitch.humidity > 0.7) tags.push("Humid");
    if (night) tags.push("Under lights");
    if ((stadium.altitudeM ?? pitch.altitudeM) > 1000) tags.push("Altitude");
    return tags.filter(Boolean);
  }
}
