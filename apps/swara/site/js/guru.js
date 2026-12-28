// The guru: remembers what each learner finds hard, makes the next phrase
// for them, and says what to fix. It works by itself; Gemini, when it's
// there, writes better phrases and kinder words from the same measurements.

import { ragaById, ladder, semis, parse, write, beats, SWARAS, sthana, nearest } from "./theory.js";
import { stepById, TUNES } from "./path.js";

export const newProgress = () => ({ step: "three", seen: {}, done: {}, marks: {}, level: {}, log: {}, songs: {}, turns: 0, stars: 0, days: [] });

const key = (n) => n.s + (n.a ? (n.a < 0 ? "b" : "#") : "") + (n.o > 0 ? "'" : n.o < 0 ? "." : "");
const name = (n) => (n.o > 0 ? "high " : n.o < 0 ? "low " : "") + SWARAS[n.s].name;

// ---------- remembering ----------

// note stores how a turn went: how well each swara, and each move from one
// swara to the next, is known (0 to 1, newer turns counting more).
export function note(p, step, raga, notes, j, today, little = false) {
  const worth = { good: 1, low: 0.45, high: 0.45, wrong: 0, missed: 0 };
  j.notes.forEach((r, i) => {
    const w = worth[r.result];
    const at = [`${raga.id}/${key(notes[i])}`];
    if (i) at.push(`${raga.id}/${key(notes[i - 1])}>${key(notes[i])}`);
    for (const k of at) p.marks[k] = +((p.marks[k] ?? 0.5) * 0.65 + w * 0.35).toFixed(3);
  });
  p.turns++;
  const log = (p.log[step.id] ||= []);
  log.push(+j.score.toFixed(2));
  if (log.length > 12) log.shift();
  if (j.score >= 0.85) p.stars++;
  if (today && !p.days.includes(today)) p.days = [...p.days, today].slice(-60);
  // Two good ones in a row and phrases grow (every other turn at most, so
  // there's time to enjoy it); two poor ones and they shrink.
  const [a, b] = log.slice(-2);
  let level = p.level[step.id] || 1;
  if (a >= 0.88 && b >= 0.88 && p.turns % 2 === 0) level++;
  if (a < 0.55 && b < 0.55) level--;
  p.level[step.id] = Math.max(1, Math.min(5, level));
  const need = little ? 4 : 6;
  if (!step.tune && log.length >= need && log.slice(-need).reduce((t, x) => t + x, 0) / need >= 0.78) p.done[step.id] = true;
  return p;
}

// weakest lists what needs work in a raga, worst first.
export function weakest(p, raga, max = 3) {
  return Object.entries(p.marks).filter(([k, v]) => k.startsWith(`${raga.id}/`) && v < 0.6)
    .sort((a, b) => a[1] - b[1]).slice(0, max).map(([k]) => k.split("/")[1]);
}

// ---------- making phrases ----------

const RHYTHMS = [
  [[1, 1, 2], [2, 2], [1, 1, 2]],
  [[1, 1, 1, 1], [1, 1, 2], [2, 1, 1]],
  [[1, 1, 1, 1, 2, 2], [1, 1, 2, 1, 1, 2], [1, 1, 1, 1, 1, 1, 2]],
  [[1, 1, 1, 1, 1, 1, 2], [2, 1, 1, 1, 1, 2], [1, 1, 1, 1, 1, 1, 1, 1]],
  [[1.5, 0.5, 1, 1, 1, 1, 2], [1, 1, 1, 1, 1.5, 0.5, 2], [1, 1, 0.5, 0.5, 1, 1, 1, 2]],
];
const QUICK = [
  [[0.5, 0.5, 1, 2], [1, 0.5, 0.5, 2]],
  [[0.5, 0.5, 0.5, 0.5, 2], [0.5, 0.5, 1, 0.5, 0.5, 1]],
  [[0.5, 0.5, 0.5, 0.5, 1, 1, 0.5, 0.5, 1, 2], [0.5, 0.5, 1, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 2]],
  [[0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1, 1, 2]],
  [[0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 2]],
];

export function makePhrase(step, p, { little = false, rnd = Math.random, last = "" } = {}) {
  const raga = ragaById(step.raga);
  const scale = ladder(raga, step.low, step.high);
  const level = Math.min(p.level[step.id] || 1, little ? 3 : 5);
  const table = (step.quick ? QUICK : RHYTHMS)[level - 1];
  const known = (k) => p.marks[`${raga.id}/${k}`] ?? 0.5;
  let best = null;
  // Make a few and keep the one that works hardest on what's weak.
  for (let go = 0; go < 12; go++) {
    const rhythm = table[Math.floor(rnd() * table.length)];
    let i = rnd() < 0.6 ? 0 : Math.floor(rnd() * scale.length);
    const out = [];
    rhythm.forEach((d, k) => {
      if (k) {
        const left = rhythm.length - k;
        const moves = scale.map((n, to) => {
          const far = Math.abs(to - i);
          let w = far === 0 ? 0.12 : far === 1 ? 1 : far === 2 ? (step.jumps ? 1.6 : 0.12 + level * 0.07) : far <= 4 ? (step.jumps ? 0.8 : 0.03 * level) : 0.02;
          w *= 1.6 - known(`${key(scale[i])}>${key(n)}`);
          // Keep going the way it was going, and come to rest on Sa or Pa.
          if (out.length > 1 && far) w *= Math.sign(to - i) === Math.sign(semis(raga, out[k - 1]) - semis(raga, out[k - 2])) ? 1.6 : 0.8;
          if (left === 1) w *= n.s === "S" ? 3 : n.s === "P" ? 2 : 0.6;
          return w;
        });
        let r = rnd() * moves.reduce((t, w) => t + w, 0);
        i = moves.findIndex((w) => (r -= w) <= 0);
        if (i < 0) i = 0;
      }
      out.push({ s: scale[i].s, o: scale[i].o, d });
    });
    if (step.gamaka) {
      out.forEach((n, k) => { if (n.d >= 2 && n.s !== "S" && n.s !== "P") n.g = rnd() < 0.5 && semis(raga, n) > 0 ? "slide" : "shake"; });
      if (!out.some((n) => n.g)) { const k = out.findIndex((n, q) => q && n.s !== "S" && n.d >= 1); if (k > 0) out[k].g = "slide"; }
    }
    const text = write(out);
    const different = new Set(out.map(key)).size;
    const hard = out.reduce((t, n, k) => t + (1 - known(key(n))) + (k ? 1 - known(`${key(out[k - 1])}>${key(n)}`) : 0), 0) / out.length;
    const worth = hard + (different >= Math.min(3, out.length) ? 0.6 : 0) - (text === last ? 5 : 0) + rnd() * 0.3;
    if (!best || worth > best.worth) best = { worth, notes: out };
  }
  return best.notes;
}

// valid checks a phrase from Gemini: right raga, right range, sensible size.
export function valid(step, text, { little = false } = {}) {
  const notes = typeof text === "string" ? parse(text) : null;
  if (!notes || notes.length < 2 || notes.length > (little ? 6 : 14)) return null;
  const raga = ragaById(step.raga);
  for (const n of notes) {
    if (raga.notes[n.s] === undefined || (n.a && !raga.extra?.some((x) => x.s === n.s && x.a === n.a)) || ![0.5, 1, 1.5, 2, 3, 4].includes(n.d)) return null;
    const at = semis(raga, n);
    if (at < step.low || at > step.high) return null;
    if (n.g && !step.gamaka) delete n.g;
  }
  return beats(notes) <= 16 ? notes : null;
}

// answer replies to a phrase somebody made up: takes its last few notes, moves
// them down or up the raga a step at a time, and comes home.
export function answer(raga, theirs, rnd = Math.random) {
  const scale = ladder(raga, 0, 12);
  const at = (n) => scale.indexOf(scale.reduce((a, b) => (Math.abs(semis(raga, b) - semis(raga, n)) < Math.abs(semis(raga, a) - semis(raga, n)) ? b : a)));
  const tail = theirs.slice(-4).map((n) => ({ i: at(n), d: Math.min(2, Math.max(0.5, n.d)) }));
  const way = tail[0].i > 2 && rnd() < 0.7 ? -1 : 1;
  const pick = (i, d) => { const n = scale[Math.max(0, Math.min(scale.length - 1, i))]; return { s: n.s, o: n.o, d }; };
  const out = tail.map((x) => pick(x.i + way, x.d));
  let i = at(out.at(-1));
  while (i > 1 && out.length < 9) out.push(pick(--i, i % 2 ? 0.5 : 1));
  out.push(pick(0, 2));
  return out;
}

// ---------- a lesson ----------

// Lesson hands out turns: {kind, notes, slow, why}. Kinds: echo (hear and
// see, then do), read (from the page), ear (by ear only), free (they make
// something up and the guru answers), whole (a tune from start to end).
export class Lesson {
  constructor(step, progress, { little = false, rnd = Math.random, long } = {}) {
    Object.assign(this, { step, p: progress, little, rnd });
    this.tune = step.tune ? TUNES[step.tune] : null;
    this.raga = ragaById(this.tune ? this.tune.raga : step.raga);
    this.lines = this.tune ? (little && this.tune.easy ? this.tune.easy : this.tune.lines).map(parse) : null;
    this.long = long || (this.tune ? this.lines.length + 1 : little ? 6 : 10);
    this.i = 0; // turns finished
    this.tries = 0;
    this.last = null;
    this.offered = null;
    this.scores = [];
  }

  get over() { return this.i >= this.long; }

  next() {
    const l = this.last;
    // Didn't go well: the same again, slower, then only the hard half.
    if (l && l.score < 0.6 && this.tries < 3 && l.turn.kind !== "free") {
      if (this.tries === 1 || l.turn.notes.length < 5) return (this.turn = { ...l.turn, kind: "echo", slow: true, why: "again" });
      const bad = l.results.findIndex((r) => r.result !== "good");
      const from = Math.max(0, Math.min(bad - 1, l.turn.notes.length - 4));
      return (this.turn = { ...l.turn, kind: "echo", notes: l.turn.notes.slice(from, from + 4), slow: true, why: "part" });
    }
    this.tries = 0;
    if (this.tune) {
      if (this.i >= this.lines.length) return (this.turn = { kind: "whole", notes: this.lines.flat(), why: "whole" });
      // A line that's come round before can be read this time.
      const text = write(this.lines[this.i]);
      const met = this.lines.slice(0, this.i).some((x) => write(x) === text);
      return (this.turn = { kind: met && !this.little ? "read" : "echo", notes: this.lines[this.i], why: "line", line: this.i });
    }
    const round = this.little ? ["echo", "echo", "echo", "ear", "echo", "free"] : ["echo", "echo", "read", "echo", "ear", "read", "echo", "free", "read", "echo"];
    let kind = round[this.i % round.length];
    // Nobody should have to read notes they've only just met.
    if (kind === "read" && (this.p.log[this.step.id] || []).length < 2) kind = "echo";
    if (kind === "free") return (this.turn = { kind, notes: [], why: "free" });
    const notes = this.offered || makePhrase(this.step, this.p, { little: this.little, rnd: this.rnd, last: l && write(l.turn.notes) });
    const why = this.offered ? "ai" : "new";
    this.offered = null;
    return (this.turn = { kind, notes, why });
  }

  // offer takes a phrase from Gemini for the next new turn.
  offer(notes) { this.offered = notes; }

  finish(j, today) {
    const t = this.turn;
    this.tries++;
    this.last = { turn: t, score: j.score, results: j.notes };
    if (t.kind !== "free") {
      note(this.p, this.step, this.raga, t.notes, j, today, this.little);
      this.scores.push(j.score);
    }
    if (t.kind === "free" || j.score >= 0.6 || this.tries >= 3) this.i++;
    if (t.kind === "whole" && j.score >= 0.65) this.p.done[this.step.id] = true;
  }

  skip() { this.last = null; this.tries = 0; this.i++; }
}

// ---------- words ----------

// remark says how a turn went. clip names a ready-made spoken line for it.
export function remark(j, notes, raga, { little = false, keys = false, turn = 0 } = {}) {
  const bad = j.notes.map((r, i) => ({ ...r, i, n: notes[i] })).filter((r) => r.result !== "good");
  if (little) {
    if (!bad.length) return { say: ["Beautiful!", "Wonderful!", "Yes! Just like that."][turn % 3], clip: `great${(turn % 3) + 1}`, mood: "happy" };
    if (j.score >= 0.7) return { say: "Lovely! Nearly perfect.", clip: "nearly", mood: "happy" };
    const off = bad.filter((b) => b.cents).reduce((t, b) => t + Math.sign(b.cents), 0);
    if (keys) return { say: "So close! Let's do it together once more.", clip: "again", mood: "kind" };
    if (off < 0) return { say: "Reach a little higher, like a bird flying up.", clip: "higher", mood: "kind" };
    if (off > 0) return { say: "Come down a little lower, like a leaf falling.", clip: "lower", mood: "kind" };
    return { say: "So close! Let's do it together once more.", clip: "again", mood: "kind" };
  }
  if (!bad.length) {
    if (j.extra) return { say: "Every note was right, with a little extra in between. Go straight from one to the next.", mood: "happy" };
    if (j.pace?.held.length) return { say: `All in tune. You held ${name(notes[j.pace.held[0]])} longer than it's written, so keep the beat moving.`, mood: "happy" };
    if (j.pace?.rushed.length) return { say: `All in tune. ${cap(name(notes[j.pace.rushed[0]]))} went by a little quickly. Give it its full time.`, mood: "happy" };
    return { say: [keys ? "Every note right, and steady." : "Every note in tune.", "Just so.", "That's it exactly."][turn % 3], clip: `great${(turn % 3) + 1}`, mood: "happy" };
  }
  const b = bad.find((x) => x.result === "wrong") || bad.find((x) => x.result === "missed") || bad.reduce((a, x) => (Math.abs(x.cents) > Math.abs(a.cents) ? x : a));
  const what = cap(name(b.n));
  const rest = bad.length === 1 ? "The rest was right. " : "";
  if (b.result === "missed") return { say: `${rest}I didn't hear ${what}${b.i ? `, after ${name(notes[b.i - 1])}` : " at the start"}.`, mood: "kind" };
  if (b.result === "wrong") {
    const up = b.cents < 0;
    const heard = b.heard && key(b.heard) !== key(b.n) ? `I heard ${name(b.heard)} where it should be ${what}. ` : `${what} was well ${up ? "below" : "above"} the note. `;
    return { say: `${rest}${heard}Go ${up ? "higher" : "lower"}.`, mood: "kind" };
  }
  if (keys) return { say: `${rest}${what} sounded a little ${b.result}. Is the keyboard's tuning or transpose set to normal?`, mood: "kind" };
  return { say: `${rest}${what} was a little ${b.result} (${Math.abs(b.cents)} cents${Math.abs(b.cents) > 45 ? ", about half a semitone" : ""}). ${b.result === "low" ? "Lift it slightly." : "Let it settle down."}`, mood: "kind" };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);

// ---------- Gemini ----------

async function llm(body, ms) {
  const res = await fetch("/_api/llm", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(ms), body: JSON.stringify({ fast: true, temperature: 0.8, maxTokens: 900, ...body }) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = (await res.json()).text;
  return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ""));
}

const HOW = `Phrases are written with the letters S R G M P D N (Sa Ri Ga Ma Pa Da Ni), separated by spaces. ' after a letter is the higher octave, . the lower. ":2" holds a note two beats, ":0.5" is half a beat, plain is one beat. "/G" slides into Ga, "G~" shakes it. Example: S R G:2 P G R S:2`;

export function describe(turn, j, keys = false) {
  if (keys) return `${turn.kind}: asked "${write(turn.notes)}" → ${j.notes.map((r, i) => { const off = Math.round((r.cents || 0) / 100); return `${key(turn.notes[i])} ${r.result === "missed" ? "not played" : !off ? "right" : `wrong key, ${Math.abs(off)} semitone${Math.abs(off) > 1 ? "s" : ""} too ${off < 0 ? "low" : "high"}${r.heard && key(r.heard) !== key(turn.notes[i]) && Math.abs(off) > 1 ? ` (pressed ${key(r.heard)})` : ""}`}`; }).join(", ")}${rhythm(j)}`;
  return `${turn.kind}: asked "${write(turn.notes)}" → ${j.notes.map((r, i) => `${key(turn.notes[i])} ${r.result}${r.result === "low" || r.result === "high" ? ` ${Math.abs(r.cents)}c` : r.heard && key(r.heard) !== key(turn.notes[i]) ? ` (${r.cents < 0 ? "too low" : "too high"}, near ${key(r.heard)})` : ""}`).join(", ")}${rhythm(j)}`;
}
const rhythm = (j) => `${j.pace?.held.length ? `; held too long: note ${j.pace.held.map((x) => x + 1)}` : ""}${j.pace?.rushed.length ? `; rushed: note ${j.pace.rushed.map((x) => x + 1)}` : ""}; score ${Math.round(j.score * 100)}%`;

// think asks for a comment on the last turn and the phrase to do next.
export async function think({ player, step, raga, progress, history, nextIsNew, ms = 5000 }) {
  const little = player.kind === "little";
  const out = await llm({
    system: `You are a warm, exact South Indian music guru teaching by call and response. You also know Western theory well. You never see or hear the learner: you get exact pitch measurements, so trust them and never invent others. Praise only what was right. ${little ? "The learner is about 4 to 7. Use at most 9 very simple words, no numbers, no theory." : `The learner is a beginner adult or older child. At most 24 words, plain and calm: no "flawless", "perfect" or exclamation marks, and don't use their name every time. If something was off, name the swara and one practical way to fix it. If all was right, say so in a few words${nextIsNew ? " and what the next phrase adds, true to the phrase you give" : ""}.`}${player.input === "voice" ? "" : " They play keys: a wrong note means they pressed the wrong key, so say which way the right one is. You can't see their hands. Never talk about fingers, touch, tuning or pitch being flat."} ${HOW} Reply as JSON: {"say": "...", "phrase": "..."}`,
    prompt: `Learner: ${player.name}, ${player.input === "voice" ? "singing" : "playing a keyboard"}.
Lesson: ${step.name}, raga ${raga.name}: ${Object.keys(raga.notes).map((s) => sthana(raga, s)).join(" ")}. Allowed notes: ${step.raga ? ladder(raga, step.low, step.high).map(key).join(" ") : "a set tune"}.
${step.gamaka ? "This lesson is about slides and shakes: use one or two." : "No slides or shakes."}${step.quick ? " Use pairs of half beats." : ""}${step.jumps ? " Use skips." : ""}
Weak spots so far: ${weakest(progress, raga).join(", ") || "none known"}.
Last turns, oldest first:
${history.slice(-5).join("\n")}
"say": your comment on the LAST turn${nextIsNew ? "" : " only. Say nothing about what comes next"}.
"phrase": ${nextIsNew ? `the next phrase for them, ${little ? "3 to 5 notes" : `about ${2 + (progress.level[step.id] || 1) * 2} notes`}, whole beats adding up to 4 or 8, musical, true to the raga, working on what was weak or a small step up if nothing was, ending on S or P, not the same as before` : 'use ""'}.`,
  }, ms);
  const say = typeof out.say === "string" && out.say.length < 260 ? out.say.trim() : null;
  const notes = nextIsNew && step.raga ? valid(step, out.phrase, { little }) : null;
  // Words about a phrase that can't be used would be wrong.
  return { say: nextIsNew && !notes ? null : say, notes };
}

// reply asks for an answer to a phrase the learner made up.
export async function reply({ player, raga, theirs, ms = 6000 }) {
  const little = player.kind === "little";
  const out = await llm({
    system: `You are a South Indian music guru improvising with a learner in raga ${raga.name}: they play a phrase, you answer it. ${HOW} Reply as JSON: {"say": "...", "phrase": "..."}`,
    prompt: `${player.name} made up: ${write(theirs)}
Answer with a phrase of ${little ? "4 to 6" : "6 to 10"} notes, using only ${ladder(raga, 0, 12, true).map(key).join(" ")}.${raga.up ? ` This raga goes up ${raga.up} and down ${raga.down}.` : ""} Pick up something they did (a turn, a rhythm, their last notes), change it, and come home to S or P. No slides or shakes.
"say": ${little ? "at most 8 simple words" : "at most 22 words"}: what you noticed in theirs and what you did with it.`,
  }, ms);
  const notes = valid({ raga: raga.id, low: 0, high: 12 }, out.phrase);
  if (!notes) throw new Error("no phrase");
  return { say: typeof out.say === "string" ? out.say : "", notes };
}

// coach says how a whole song went, from what was heard. lines is [{n, words,
// notes, r}], r being each note's {result, cents, heard}. It returns {say,
// line}: line is the one to work on, or 0.
export async function coach({ player, song, how, mode, tempo, late, lines }) {
  const one = (l) => {
    const slips = l.r.map((x, i) => (x.result === "good" ? "" : `${name(l.notes[i])}${i ? ` after ${name(l.notes[i - 1])}` : " at the start"}: ${x.result === "missed" ? "not heard" : Math.abs(x.cents) < 95 ? `too ${x.cents < 0 ? "low" : "high"} by ${Math.abs(x.cents)} cents` : `heard ${x.heard ? name(x.heard) : "another note"} instead`}`)).filter(Boolean);
    return `Line ${l.n} ("${l.words}"): ${l.r.filter((x) => x.result === "good").length} of ${l.r.length} right${slips.length ? `; ${slips.slice(0, 6).join("; ")}` : ""}`;
  };
  const out = await llm({
    system: `You are a warm, exact music teacher who has just listened to somebody ${how} the song "${song.name}". You get exact measurements, so trust them and never invent anything else. Say what went well, then the one thing that would help most, and how to practise it (a move between two notes, one line, breath, slower). If most notes are off the same way, say so: their Sa may be set too high or low. If hardly anything was heard, say to come closer to the microphone. ${player.kind === "little" ? "They are about 4 to 7: at most 14 very simple words." : "At most 30 words, two short sentences, plain. No scores or percentages, and no gushing."} Reply as JSON: {"say": "...", "line": the number of the line to practise next, or 0}`,
    prompt: `${player.name}, ${mode === "wait" ? "step by step, where each note waits until it's right, so a slip means it wasn't right first time" : `in time with a beat, at ${Math.round(tempo * 100)}% speed${late > 0.2 ? `, usually ${late.toFixed(1)} seconds behind it` : ""}`}.\n${lines.map(one).join("\n")}`,
    temperature: 0.5, maxTokens: 500,
  }, 12000);
  if (typeof out.say !== "string" || !out.say.trim()) throw new Error("nothing said");
  return { say: out.say.trim().slice(0, 420), line: Number.isInteger(out.line) ? out.line : 0 };
}

// ask answers any question about music, with things to hear and see.
// about is a raga they came from reading about, with what its page says.
export async function ask({ player, question, chat, step, about = null }) {
  const ids = "shankarabharanam (major scale), mayamalavagowla, mohanam, hamsadhwani, kalyani, kharaharapriya, hindolam" + (about ? `, ${about.raga.id} (going up ${about.raga.up}, down ${about.raga.down}; # and b after a letter mark its second form)` : "");
  const out = await llm({
    system: `You are a warm, precise music teacher at home in both Carnatic and Western music. Explain each in terms of the other. The learner is a beginner${player.kind === "little" ? ", a small child with a grown-up reading" : ""}. Be correct; if you aren't sure, say so. Short paragraphs, plain words, at most 130 words, **bold** for key words. When hearing it would help, add examples. ${HOW} Example ragas available: ${ids}. Only use swaras the raga has. If a question needs another raga or a chord, explain in words. Reply as JSON: {"answer": "...", "examples": [{"label": "...", "raga": "id", "phrase": "..."}]} with 0 to 3 examples.`,
    prompt: `${player.name} is ${about ? `reading about the raga ${about.raga.name}. The page says: ${about.says}\nDon't contradict it, and don't guess at names, dates or songs you aren't sure of.` : `on the lesson "${step.name}".`}\n${chat.slice(-6).map((m) => `${m.me ? "Learner" : "You"}: ${m.text}`).join("\n")}\nLearner: ${question}`,
    maxTokens: 2000, temperature: 0.4,
  }, 30000);
  const examples = (Array.isArray(out.examples) ? out.examples : []).slice(0, 3).map((e) => {
    const raga = ragaById(e.raga), notes = parse(e.phrase || "");
    if (raga.id !== e.raga || !notes?.length || notes.length > 24 || notes.some((n) => raga.notes[n.s] === undefined)) return null;
    return { label: String(e.label || raga.name).slice(0, 90), raga: raga.id, phrase: write(notes) };
  }).filter(Boolean);
  if (typeof out.answer !== "string" || !out.answer) throw new Error("no answer");
  return { text: out.answer, examples };
}
