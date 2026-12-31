import { test } from "node:test";
import assert from "node:assert/strict";

import { nameOf } from "../site/cricket/sim/core/Enum.js";
import { LengthBand, LineBand } from "../site/cricket/sim/core/Geometry.js";
import { SimRandom } from "../site/cricket/sim/core/SimRandom.js";
import { Vec3 } from "../site/cricket/sim/core/Vec3.js";
import { ShotCatalog, ShotCommand, ShotIntent } from "../site/cricket/sim/batting/ShotCatalog.js";
import { ShotResolver } from "../site/cricket/sim/batting/ShotResolver.js";
import { CommentaryBank } from "../site/cricket/sim/commentary/CommentaryBank.js";
import { CommentaryEngine } from "../site/cricket/sim/commentary/CommentaryEngine.js";
import { DefaultContent } from "../site/cricket/sim/data/DefaultContent.js";
import { MatchEvent, MatchEventKind } from "../site/cricket/sim/events/MatchEvents.js";
import { FieldPresets, FieldValidator } from "../site/cricket/sim/fielding/FieldSetting.js";
import {
  ContactQuality, DismissalType, ExtraType, Footwork, Handedness, MatchFormat, TimingGrade,
} from "../site/cricket/sim/model/Enums.js";
import { TeamKind } from "../site/cricket/sim/model/Roster.js";
import { PitchConditions } from "../site/cricket/sim/physics/PitchConditions.js";
import { DeliverySimulator } from "../site/cricket/sim/play/DeliverySimulator.js";
import { MatchSession, MatchSetup, SessionState } from "../site/cricket/sim/play/MatchSession.js";
import { BallOutcome } from "../site/cricket/sim/rules/BallOutcome.js";
import { FormatRules } from "../site/cricket/sim/rules/FormatRules.js";
import { Innings, InningsEndReason } from "../site/cricket/sim/rules/Innings.js";
import { SquadValidator } from "../site/cricket/sim/rules/SquadValidator.js";
import { Tournament } from "../site/cricket/sim/tournaments/Tournament.js";

const World = DefaultContent.build();

const inRange = (v, lo, hi, msg) => assert.ok(v >= lo && v <= hi, `${msg ?? "value"} ${v} not in [${lo}, ${hi}]`);
const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const total = (xs, f) => xs.reduce((a, x) => a + f(x), 0);

function newSession(home, away, rules, seed, user = null) {
  const h = World.team(home);
  const a = World.team(away);
  const stadium = World.stadium(h.homeStadiumId);
  return new MatchSession(new MatchSetup({
    rules,
    home: h,
    away: a,
    homeSquad: DefaultContent.pickXI(h, World.players, rules.maxOverseasInXI),
    awaySquad: DefaultContent.pickXI(a, World.players, rules.maxOverseasInXI),
    players: World.players,
    pitch: new PitchConditions({ type: stadium.defaultPitch, humidity: stadium.humidity, altitudeM: stadium.altitudeM }),
    boundaryRadius: stadium.averageBoundary,
    userTeamId: user,
    seed,
  }));
}

function run(s, maxBalls = 5000) {
  s.autoToss();
  for (let i = 0; i < maxBalls && s.state !== SessionState.Finished; i++) s.simulateBall();
}

const scorecard = (s) => s.match.inningsList.map((i) => `${i.battingTeamId} ${i.runs}/${i.wickets} (${i.oversText})`).join(" | ");

test("sim: the default world is valid", () => {
  assert.equal(World.teams.length, 30);
  for (const team of World.teams) {
    const rules = team.kind === TeamKind.Franchise ? FormatRules.T20(true) : FormatRules.ODI();
    const squad = DefaultContent.pickXI(team, World.players, rules.maxOverseasInXI);
    const issues = SquadValidator.validate(squad, team, World.players, rules);
    assert.deepEqual(issues.filter((i) => i.isError).map(String), [], team.id);
  }
});

test("sim: field presets are legal", () => {
  for (const f of FieldPresets.all()) {
    assert.deepEqual(FieldValidator.validate(f, Handedness.Right, 5, true), [], f.name);
    assert.deepEqual(FieldValidator.validate(f, Handedness.Left, 5, true), [], f.name);
  }
});

test("sim: T20 matches produce realistic scores", (t) => {
  const totals = [];
  const wickets = [];
  let fours = 0, sixes = 0, extras = 0, innings = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const s = newSession("ind", "aus", FormatRules.T20(), seed);
    run(s);
    assert.equal(s.state, SessionState.Finished);
    for (const inn of s.match.inningsList) {
      if (inn.endReason === InningsEndReason.TargetReached) continue;
      totals.push(inn.runs);
      wickets.push(inn.wickets);
      fours += total(inn.batters, (b) => b.fours);
      sixes += total(inn.batters, (b) => b.sixes);
      extras += inn.extras.total;
      innings++;
    }
  }
  const a = avg(totals);
  t.diagnostic(`T20 first-innings-style totals: avg ${a.toFixed(0)}, min ${Math.min(...totals)}, max ${Math.max(...totals)}, ` +
    `avg wkts ${avg(wickets).toFixed(1)}, 4s/inn ${(fours / innings).toFixed(1)}, 6s/inn ${(sixes / innings).toFixed(1)}, extras/inn ${(extras / innings).toFixed(1)}`);
  inRange(a, 120, 220, "average total");
  inRange(avg(wickets), 3, 10, "average wickets");
});

// Diagnostic only (as in C#). Seeds reduced from 10 per format to keep the suite fast.
for (const [format, seeds] of [[MatchFormat.T20, 4], [MatchFormat.Test, 1]]) {
  test(`sim: ball-by-ball distribution (${nameOf(MatchFormat, format)})`, (t) => {
    const outcome = new Map();
    const contact = new Map();
    const timing = new Map();
    let balls = 0;
    const inc = (d, k) => d.set(k, (d.get(k) ?? 0) + 1);
    for (let seed = 1; seed <= seeds; seed++) {
      const s = newSession("ind", "aus", FormatRules.for(format), seed);
      s.autoToss();
      for (let i = 0; i < 5000 && s.state !== SessionState.Finished; i++) {
        const r = s.simulateBall();
        if (r == null) continue;
        balls++;
        const o = r.outcome;
        inc(outcome, o.isWicket ? `W:${nameOf(DismissalType, o.dismissal.type)}`
          : o.boundary > 0 ? `${o.boundary}`
          : o.extra !== ExtraType.None ? `x:${nameOf(ExtraType, o.extra)}`
          : `${o.runsRun}`);
        inc(contact, nameOf(ContactQuality, r.shot.contact));
        inc(timing, nameOf(TimingGrade, r.shot.timing));
        if (r.fielding?.dropped) inc(outcome, "dropped");
        if (o.isWicket && o.dismissal.type === DismissalType.Caught && outcome.get("W:Caught") <= 6) {
          const f = r.fielding;
          const start = DeliverySimulator.buildFielders(r.incoming.context).find((x) => x.player.id === f.fielderId).position;
          t.diagnostic(`caught: ${r.shot.shot.name} ${nameOf(ContactQuality, r.shot.contact)} ${nameOf(TimingGrade, r.shot.timing)} ` +
            `elev ${r.shot.elevationDeg.toFixed(1)} speed ${r.shot.exitVelocity.length.toFixed(1)} at t=${f.collectTime.toFixed(2)} ` +
            `h=${f.collectPoint.y.toFixed(2)} dist ${Vec3.distance(f.collectPoint.horizontal, r.shot.contactPoint.horizontal).toFixed(1)} ` +
            `fielder moved ${Vec3.distance(start.horizontal, f.collectPoint.horizontal).toFixed(1)}`);
        }
      }
    }
    const fmt = (d) => [...d].sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${((100 * v) / balls).toFixed(1)}%`).join(", ");
    t.diagnostic(`balls ${balls}`);
    t.diagnostic(`outcomes: ${fmt(outcome)}`);
    t.diagnostic(`contact: ${fmt(contact)}`);
    t.diagnostic(`timing: ${fmt(timing)}`);
    assert.ok(balls > 0);
  });
}

// Diagnostic only (as in C#). Seeds reduced from 10/10/4 to keep the suite fast.
for (const [format, seeds] of [[MatchFormat.T20, 4], [MatchFormat.ODI, 2], [MatchFormat.Test, 1]]) {
  test(`sim: format averages (${nameOf(MatchFormat, format)})`, (t) => {
    const runs = [];
    const balls = [];
    const wkts = [];
    let fours = 0, sixes = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const s = newSession("eng", "rsa", FormatRules.for(format), seed * 31);
      run(s, 8000);
      for (const inn of s.match.inningsList) {
        if (inn.endReason === InningsEndReason.TargetReached || inn.endReason === InningsEndReason.MatchTimeUp) continue;
        runs.push(inn.runs);
        balls.push(inn.legalBalls);
        wkts.push(inn.wickets);
        fours += total(inn.batters, (b) => b.fours);
        sixes += total(inn.batters, (b) => b.sixes);
      }
    }
    if (runs.length === 0) return;
    t.diagnostic(`avg ${avg(runs).toFixed(0)} runs in ${(avg(balls) / 6).toFixed(1)} overs, ${avg(wkts).toFixed(1)} wkts, ` +
      `RR ${(total(runs, (x) => x) * 6 / total(balls, (x) => x)).toFixed(2)}, 4s ${(fours / runs.length).toFixed(1)}, ` +
      `6s ${(sixes / runs.length).toFixed(1)} per innings (${runs.length} innings)`);
  });
}

test("sim: ODI and Test matches complete", (t) => {
  const odi = newSession("eng", "pak", FormatRules.ODI(), 99);
  run(odi);
  assert.equal(odi.state, SessionState.Finished);
  t.diagnostic(`ODI: ${scorecard(odi)} — ${odi.match.result.summary}`);

  const testMatch = newSession("aus", "ind", FormatRules.Test(), 5);
  run(testMatch, 6000);
  assert.equal(testMatch.state, SessionState.Finished);
  t.diagnostic(`Test: ${scorecard(testMatch)} — ${testMatch.match.result.summary}`);
});

test("sim: the dismissal mix is plausible", (t) => {
  const counts = new Map();
  for (let seed = 100; seed < 115; seed++) {
    const s = newSession("mum", "che", FormatRules.T20(true), seed);
    run(s);
    for (const b of s.match.inningsList.flatMap((i) => i.batters).filter((b) => b.isOut)) {
      counts.set(b.dismissal.type, (counts.get(b.dismissal.type) ?? 0) + 1);
    }
  }
  t.diagnostic([...counts].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${nameOf(DismissalType, k)}: ${v}`).join(", "));
  assert.ok((counts.get(DismissalType.Caught) ?? 0) > (counts.get(DismissalType.Bowled) ?? 0));
  assert.ok((counts.get(DismissalType.Bowled) ?? 0) > 0);
});

test("sim: a user-controlled delivery and shot", (t) => {
  const s = newSession("ind", "aus", FormatRules.T20(), 3, "ind");
  s.toss("ind", true);
  s.startOver();
  const incoming = s.bowl();
  const spec = ShotCatalog.select(new ShotIntent({ directionDeg: 45 }), incoming.length, incoming.line, incoming.isSpinner);
  const contactTime = incoming.atZ(ShotResolver.contactZ(spec, Footwork.Auto)).time;
  const report = s.playShot(new ShotIntent({ directionDeg: 45, power: 0.8, swingTime: contactTime - spec.swingDuration }));
  t.diagnostic(`${incoming.speedKph.toFixed(0)}kph -> ${report.shot.shot.name} ${nameOf(TimingGrade, report.shot.timing)} ` +
    `${nameOf(ContactQuality, report.shot.contact)} => runs ${report.outcome.completedRuns}`);
  assert.equal(report.shot.timing, TimingGrade.Perfect);
});

test("sim: well-timed shots go where aimed all round the ground", (t) => {
  const misses = [];
  for (let aim = -170; aim <= 170; aim += 20) {
    const errors = [];
    for (let seed = 0; seed < 12; seed++) {
      const s = newSession("ind", "aus", FormatRules.T20(), 1000 + seed * 37 + aim, "ind");
      s.toss("ind", true);
      s.startOver();
      const incoming = s.bowl();
      const spec = ShotCatalog.select(new ShotIntent({ directionDeg: aim }), incoming.length, incoming.line, incoming.isSpinner);
      const contactTime = incoming.atZ(ShotResolver.contactZ(spec, Footwork.Auto)).time;
      const report = s.playShot(new ShotIntent({ directionDeg: aim, power: 0.6, swingTime: contactTime - spec.swingDuration }));
      if (report.shot.contact === ContactQuality.Middle) {
        let d = (report.shot.directionDeg - aim) % 360;
        if (d > 180) d -= 360;
        else if (d < -180) d += 360;
        errors.push(Math.abs(d));
      }
    }
    if (errors.length === 0) continue;
    errors.sort((a, b) => a - b);
    const median = errors[Math.trunc(errors.length / 2)];
    t.diagnostic(`aim ${String(aim).padStart(4)}: median error ${median.toFixed(1)}° over ${errors.length}`);
    if (median > 25) misses.push(`${aim}: ${median.toFixed(1)}`);
  }
  assert.deepEqual(misses, []);
});

test("sim: commentary fills every token", (t) => {
  const s = newSession("ind", "aus", FormatRules.T20(), 11);
  const engine = new CommentaryEngine(CommentaryBank.default(), (id) => World.players.get(id) ?? null,
    (id) => World.team(id)?.name ?? id, 1);
  const lines = [];
  s.events.subscribe((e) => lines.push(...engine.onEvent(e)));
  run(s);
  assert.ok(lines.length > 0);
  assert.equal(lines.filter((l) => l.text.includes("{")).length, 0);
  for (const l of lines.slice(0, 10)) t.diagnostic(l.text);
});

function commentaryInnings(frequency = 1) {
  const innings = new Innings("India", "Australia", ["Sharma", "Iyer", "Rao"], FormatRules.T20());
  const engine = new CommentaryEngine(CommentaryBank.default(), (id) => ({ id, shortName: id }), (team) => team, 6);
  engine.colourFrequency = frequency;
  engine.onEvent(new MatchEvent(MatchEventKind.InningsStart, { innings }));
  const analyse = (kind, outcome, fields = {}) => {
    if (!innings.currentBowlerId) innings.startOver(innings.previousOverBowlerId === "Lynch" ? "Clarke" : "Lynch");
    const ball = innings.apply(outcome);
    const event = { ball, innings, batterId: ball.strikerId, bowlerId: ball.bowlerId, report: fields };
    const lines = engine.onEvent(new MatchEvent(kind, event));
    if (fields.edgeSafe) lines.push(...engine.onEvent(new MatchEvent(MatchEventKind.EdgeSafe, event)));
    return lines.filter((line) => line.templateId.startsWith("line_length_"));
  };
  return analyse;
}

test("sim: line-and-length commentary recognises a batter's repeat scoring shot", () => {
  const analyse = commentaryInnings();
  const drive = {
    incoming: { line: LineBand.Off, length: LengthBand.Full },
    shot: { contact: ContactQuality.Middle, shot: { name: "Cover drive" } },
  };
  assert.deepEqual(analyse(MatchEventKind.Four, BallOutcome.four(), drive), []);
  assert.deepEqual(analyse(MatchEventKind.Four, BallOutcome.four(), drive), []);
  const [line] = analyse(MatchEventKind.Four, BallOutcome.four(), drive);
  assert.match(line.text, /Sharma/);
  assert.match(line.text, /cover drive/);
  assert.match(line.text, /full deliveries just outside off stump/);

  const later = Array.from({ length: 18 }, () => analyse(MatchEventKind.Four, BallOutcome.four(), drive)).flat();
  assert.equal(later.some((entry) => entry.text.includes("Sharma")), false, "a scoring pattern is mentioned once per innings");

  const quiet = commentaryInnings(0);
  for (let ball = 0; ball < 6; ball++) assert.deepEqual(quiet(MatchEventKind.Four, BallOutcome.four(), drive), []);
});

test("sim: line-and-length pressure needs real dots and distinguishes a beat from a leave", () => {
  const incoming = { line: LineBand.Off, length: LengthBand.Good };
  const control = commentaryInnings();
  for (let ball = 0; ball < 5; ball++) {
    const fields = ball === 1 ? { incoming, edgeSafe: true } : { incoming, intent: { command: ShotCommand.Leave } };
    assert.deepEqual(control(MatchEventKind.Dot, BallOutcome.dot(), fields), []);
  }
  const [teamLine] = control(MatchEventKind.Dot, BallOutcome.dot(), { incoming });
  assert.match(teamLine.templateId, /^line_length_control/);
  assert.match(teamLine.text, /6 (?:dots|dot balls) from 6/);

  const testing = commentaryInnings();
  for (let ball = 0; ball < 3; ball++) testing(MatchEventKind.Dot, BallOutcome.dot(), { incoming });
  for (let ball = 0; ball < 2; ball++) testing(MatchEventKind.Beaten, BallOutcome.dot(), { incoming, beaten: true });
  const [batterLine] = testing(MatchEventKind.Beaten, BallOutcome.dot(), { incoming, beaten: true });
  assert.match(batterLine.templateId, /^line_length_beaten/);
  assert.match(batterLine.text, /played and missed 3 times|3 times Sharma has been beaten/);

  const expensive = commentaryInnings();
  for (let ball = 0; ball < 4; ball++) expensive(MatchEventKind.Dot, BallOutcome.dot(), { incoming });
  const calls = [expensive(MatchEventKind.Wide, BallOutcome.wide(4), { incoming }),
    expensive(MatchEventKind.NoBall, BallOutcome.noBall(), { incoming }),
    expensive(MatchEventKind.Dot, BallOutcome.dot(), { incoming }),
    expensive(MatchEventKind.Dot, BallOutcome.dot(), { incoming })];
  assert.deepEqual(calls.flat(), [], "extras and a free hit cannot be counted as evidence of control");
});

test("sim: line-and-length commentary explains how the batter responds under pressure", () => {
  const incoming = { line: LineBand.Off, length: LengthBand.Good };
  const middle = { contact: ContactQuality.Middle };
  const responses = [
    ["defence", { intent: ShotIntent.defend(0.5), shot: middle }],
    ["fielded", { intent: new ShotIntent(), shot: middle, fielding: { fielderId: "Clarke" } }],
    ["leaving", { intent: ShotIntent.leave() }],
  ];
  for (const [response, fields] of responses) {
    const analyse = commentaryInnings();
    for (let ball = 0; ball < 5; ball++) {
      assert.deepEqual(analyse(MatchEventKind.Dot, BallOutcome.dot(), { incoming, ...fields }), []);
    }
    const [line] = analyse(MatchEventKind.Dot, BallOutcome.dot(), { incoming, ...fields });
    assert.ok(line.templateId.startsWith(`line_length_${response}_`));
    assert.match(line.text, /Sharma/);
    assert.match(line.text, /good-length balls just outside off stump/);
  }

  const attemptedDefence = commentaryInnings();
  const fields = { incoming, intent: ShotIntent.defend(0.5), shot: { contact: ContactQuality.Pad }, hitPad: true };
  for (let ball = 0; ball < 5; ball++) attemptedDefence(MatchEventKind.Dot, BallOutcome.dot(), fields);
  const [line] = attemptedDefence(MatchEventKind.Dot, BallOutcome.dot(), fields);
  assert.match(line.templateId, /^line_length_control/, "an attempted block that hit the pad is only a dot");
});

function playOut(t) {
  const rng = new SimRandom(4);
  let f;
  let guard = 0;
  while ((f = t.next) != null && guard++ < 500) {
    const h = rng.rangeInt(120, 220);
    let a = rng.rangeInt(120, 220);
    if (h === a) a++;
    t.record(f, h > a ? f.homeId : f.awayId, false, h, 120, a, 120, "");
  }
}

test("sim: the franchise league runs to a champion", () => {
  const teams = World.franchises;
  const t = Tournament.franchiseLeague("Premier League", teams);
  assert.equal(t.fixtures.length, 70);
  for (const team of teams) {
    assert.equal(t.fixtures.filter((f) => f.homeId === team.id || f.awayId === team.id).length, 14);
  }
  playOut(t);
  assert.notEqual(t.championId, null);
  assert.equal(t.fixtures.length, 74);
});

test("sim: the T20 World Cup runs to a champion", () => {
  const t = Tournament.t20WorldCup("T20 World Cup", World.internationals, World.stadiums.map((x) => x.id));
  playOut(t);
  assert.notEqual(t.championId, null);
  assert.equal(t.fixtures.length, 40 + 12 + 2 + 1);
});
