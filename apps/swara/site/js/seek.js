// Any song at all: works out which one somebody means, asking if it has to,
// and writes down its tune. The tune comes from Gemini, which can be wrong
// and sound sure of itself, so it's written twice, separately, and any line
// the two don't agree on is marked for them to check by ear.

import { dress, SONGS } from "./songs.js";
import { TUNEBOOK } from "./tunes.js";
import { sounds } from "./ragas.js";
import { parse, semis } from "./theory.js";

async function llm(body, ms) {
  const res = await fetch("/_api/llm", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(ms), body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // With search on, the JSON can have words around it.
  const text = (await res.json()).text, a = text.indexOf("{"), z = text.lastIndexOf("}");
  return JSON.parse(text.slice(a, z + 1));
}

// here looks among the songs the app already has: by name, or by some words.
export function here(text, found = []) {
  const q = sounds(text);
  if (q.length < 3) return [];
  const words = q.split(" ").filter((w) => w.length > 2);
  return [...TUNEBOOK, ...SONGS, ...found].map((s) => {
    const n = sounds(s.name), all = `${n} ${s.lines.map((l) => sounds(l.syl.map((y) => (y.first ? " " : "") + y.text).join(""))).join(" ")}`;
    const hits = words.filter((w) => n.includes(w)).length / (words.length || 1);
    return { s, rank: n === q ? 3 : n.includes(q) || (q.includes(n) && n.length > 4) ? 2 : hits >= 0.6 ? 1 + hits / 2 : q.length > 7 && all.includes(q) ? 1 : 0 };
  }).filter((x) => x.rank).sort((a, b) => b.rank - a.rank).slice(0, 4).map((x) => x.s);
}

// which finds out what song they mean. talk is what's been said so far:
// [{me, text}]. It returns {status: "found", song}, {status: "ask", question,
// choices} or {status: "none", question}.
export async function which(talk) {
  const out = await llm({
    system: `You help somebody find the exact song whose tune they want to learn to sing or play. They may give a title, a line of the words, a film, a singer, a mood or a bad spelling, in any language. You know Indian film songs, bhajans, Carnatic and Hindustani pieces, nursery rhymes, folk, hymns, classical themes and pop. Search if you aren't certain it exists.
Reply with JSON only: {"status": "found" | "ask" | "none", "question": "...", "choices": ["..."], "song": {"title": "...", "by": "composer, and the singer or film if that's how people know it", "year": "...", "language": "...", "starts": "its first two or three words", "free": true or false, "about": "one plain sentence"}}
"found": one song fits clearly. "ask": several different songs or tunes fit, or it's too vague: put one short question in "question" and 2 to 4 short answers in "choices", most likely first. "none": you can't find it: say so in "question" and ask for something that would help, like the first line, the film or the singer. Never invent a song. Don't ask when one is by far the best known. "free" is whether both the words and the tune are out of copyright.`,
    prompt: `${talk.slice(-8).map((m) => `${m.me ? "Them" : "You"}: ${m.text}`).join("\n")}`,
    search: true, fast: true, temperature: 0.2, maxTokens: 2000,
  }, 45000);
  const str = (x, n = 160) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  if (out.status === "found" && str(out.song?.title)) {
    const s = out.song;
    return { status: "found", song: { title: str(s.title, 80), by: str(s.by), year: str(String(s.year || ""), 20), language: str(s.language, 30), starts: str(s.starts, 60), free: s.free === true, about: str(s.about, 240) } };
  }
  return { status: out.status === "ask" ? "ask" : "none", question: str(out.question, 240) || "I couldn't find that one. What's its first line, or who sings it?", choices: (Array.isArray(out.choices) ? out.choices : []).map((c) => str(c, 80)).filter(Boolean).slice(0, 4) };
}

// ---------- writing the tune ----------

const WRITE = (free, given) => `You write down the melodies of songs, exactly, for somebody learning to sing and play them. Getting the notes and their lengths right matters more than anything.
Reply with JSON only: {"bar": 4, "lead": 0, "tempo": 90, "raga": "its raga, if it's known to have one, or empty", "from": "where your notes come from, in a few words", "sure": 0 to 100, "lines": [{"words": "Hap-py birth-day to you", "notes": "G3:0.5 G3:0.5 A3:1 G3:1 C4:1 B3:2"}]}
- Move the song so its home note (Sa, the tonic) is C4. In a minor song C4 is still home: use Eb, Ab and Bb.
- A note is a letter, # or b if needed, its octave (C4 is middle C), a colon, and its length in beats. Use only multiples of 0.5, choosing a beat that lets you: count a fast song in half-time.
- "bar" is the beats in a bar (3, 4, 6 or 7) and "lead" the beats sung before the first bar line. Each line, held to its end, should fill whole bars. Put a rest's time on the note before it.
- One entry for each sung line, 4 to 12 lines: the part everybody knows (the refrain, or the pallavi) first, then a verse if you know it as surely. Stop where you stop being sure.
- "words": the line in Latin letters, syllables joined by hyphens, and exactly one note for each syllable. Where a syllable has several notes, join those with +, like C4:0.5+D4:0.5.
${given ? '- They pasted something. Use the words in it, if there are any, and no others: la for any syllable it gives no word for.\n' : free ? "" : '- This song\'s words are in copyright. In "words" give only the line\'s first two or three words, then la for every other syllable.\n'}- Only the tune as it's usually sung, plain, with no ornaments, chords or harmony.`;

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function west(w) {
  const m = /^([A-G])([#b♯♭]?)(-?\d):(\d+(?:\.\d+)?)$/.exec(w);
  if (!m) return null;
  return { at: PC[m[1]] + (/[#♯]/.test(m[2]) ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) - 4), d: Math.max(0.5, Math.min(12, Math.round(Number(m[4]) * 2) / 2)) };
}

// swaras names notes given as semitones above Sa. Where a swara comes in two
// forms, the commoner is the song's own and the other gets a sharp or flat.
const FORMS = { S: [0], R: [1, 2], G: [3, 4], M: [5, 6], P: [7], D: [8, 9], N: [10, 11] };
export function swaras(all) {
  const count = new Array(12).fill(0);
  for (const n of all) count[((n.at % 12) + 12) % 12] += n.d;
  const notes = {};
  for (const [s, [a, b]] of Object.entries(FORMS)) notes[s] = b !== undefined && count[b] > count[a] ? b : a;
  // Swaras it never uses are left out of its scale, except Sa and Pa.
  for (const [s, f] of Object.entries(FORMS)) if (s !== "S" && s !== "P" && f.every((x) => !count[x])) delete notes[s];
  const name = (n) => {
    const pc = ((n.at % 12) + 12) % 12, s = Object.keys(FORMS).find((k) => FORMS[k].includes(pc)), a = pc - notes[s], o = Math.floor(n.at / 12);
    return `${s}${a < 0 ? "b" : a > 0 ? "#" : ""}${o > 0 ? "'" : o < 0 ? "." : ""}${n.d === 1 ? "" : `:${n.d}`}`;
  };
  return { notes, name };
}

// tidy turns a reply into lines of semitones and syllables that match.
export function tidy(out) {
  let lines = (Array.isArray(out.lines) ? out.lines : []).slice(0, 14).map((l) => {
    const groups = String(l.notes || "").trim().split(/\s+/).map((g) => g.split("+").map(west));
    if (!groups.length || groups.some((g) => g.some((n) => !n))) return null;
    // Letters, marks and apostrophes; anything else would upset the page.
    const words = String(l.words || "la").replace(/[^\p{L}\p{M}'’ -]/gu, " ").replace(/\s*-\s*/g, "-").replace(/\s+/g, " ").trim().split(" ").map((w) => w.split("-").filter(Boolean)).filter((w) => w.length);
    const syl = words.flatMap((w) => w.map((t, i) => ({ t, end: i === w.length - 1 })));
    if (!syl.length) syl.push({ t: "la", end: true });
    // One group each: notes left over belong to the last syllable, and
    // syllables left over share the last note.
    while (groups.length > syl.length) { const g = groups.pop(); groups.at(-1).push(...g); }
    while (syl.length > groups.length) { const y = syl.pop(), p = syl.at(-1); p.t += (p.end ? "\u00a0" : "") + y.t; p.end = y.end; }
    return { words: syl.map((y) => y.t + (y.end ? " " : "-")).join("").trim(), groups };
  }).filter(Boolean);
  if (!lines.length) return null;
  // Brought within reach: an octave either side of the middle one.
  const all = lines.flatMap((l) => l.groups.flat()), mid = all.map((n) => n.at).sort((a, b) => a - b)[all.length >> 1], move = mid > 14 ? -12 * Math.ceil((mid - 14) / 12) : mid < -7 ? 12 * Math.ceil((-7 - mid) / 12) : 0;
  for (const n of all) { n.at += move; while (n.at > 23) n.at -= 12; while (n.at < -12) n.at += 12; }
  const bar = [3, 4, 6, 7].includes(Number(out.bar)) ? Number(out.bar) : 4, lead = Math.max(0, Math.min(bar - 1, Math.round(Number(out.lead || 0) * 2) / 2));
  return { lines, bar, lead, tempo: Math.max(50, Math.min(160, Number(out.tempo) || 90)), raga: typeof out.raga === "string" ? out.raga.slice(0, 40) : "", from: typeof out.from === "string" ? out.from.slice(0, 120) : "" };
}

// alike says how much of one line is somewhere in another tune, from 0 to 1,
// by the steps between its notes, so it doesn't matter what key either is in
// or where the lines were broken.
export function alike(a, b) {
  const steps = (l) => l.slice(1).map((v, i) => v - l[i]), x = steps(a), y = steps(b);
  if (!x.length) return 1;
  let best = 0;
  for (let from = 0; from === 0 || from < y.length; from++) {
    const part = y.slice(from, from + x.length + 1);
    let row = new Array(part.length + 1).fill(0);
    for (const s of x) { const next = [0]; part.forEach((t, j) => next.push(s === t ? row[j] + 1 : Math.max(row[j + 1], next[j]))); row = next; }
    best = Math.max(best, row[part.length]);
  }
  return best / x.length;
}
const pitches = (l) => l.groups.flat().map((n) => n.at);

// song makes one the app can play out of a tidied reply. check, if there is
// one, is the second try: each line is trusted as far as the two agree.
export function song(t, about, check = null) {
  const { notes, name } = swaras(t.lines.flatMap((l) => l.groups.flat()));
  const out = {
    id: `f-${Date.now().toString(36)}`, name: about.title, by: [about.by, /\d/.test(about.year) && !about.by.includes(about.year) && about.year].filter(Boolean).join(", "), about: about.about || "", icon: "🎼", from: t.from, ragaName: t.raga,
    notes, bar: t.bar, beat: +(60 / t.tempo).toFixed(2), lead: t.lead,
    lines: t.lines.map((l) => ({ words: l.words, tune: l.groups.map((g) => g.map(name).join("-")).join(" "), ...(check && { sure: +alike(pitches(l), check.lines.flatMap(pitches)).toFixed(2) }) })),
  };
  return out;
}

// ready is a kept song (as saved) made into one that can be played.
export function ready(s) {
  const raga = { id: s.id, name: s.ragaName || "", tamil: "", notes: s.notes, mood: "" };
  let at = (s.bar - (s.lead || 0)) % s.bar;
  const out = dress({ ...s, raga, plain: true, found: true, kind: "Found", level: 0, order: undefined, lines: s.lines.map((l) => ({ ...l })) });
  // A line's bar lines go wherever the one before it left off.
  for (const l of out.lines) { l.lead = (s.bar - at) % s.bar; at = (at + l.beats) % s.bar; }
  return out;
}

const said = (about) => `${about.title}${about.by ? `, by ${about.by}` : ""}${about.year ? ` (${about.year})` : ""}${about.language ? `, in ${about.language}` : ""}${about.starts ? `. It starts "${about.starts}"` : ""}`;

// typed reads notes somebody pasted, if they're nothing but notes: swaras (S R
// G, Sa Ri Ga) or letters (C D E, Sa being C), one line each. Bar lines,
// commas for a longer note, and lengths like :2 are understood.
export function typed(text) {
  const SAY = { sa: "S", ri: "R", re: "R", ga: "G", ma: "M", pa: "P", da: "D", dha: "D", ni: "N" };
  const rows = text.split(/\n+/).map((r) => r.replace(/\|+/g, " ").replace(/,/g, " , ").replace(/[-–]/g, " ").trim().split(/\s+/).filter(Boolean)).filter((r) => r.length);
  const all = rows.flat().filter((w) => w !== ",");
  if (all.length < 3) return null;
  const swara = (w) => { const m = /^(sa|ri|re|ga|ma|pa|dha|da|ni|[SRGMPDN])([1-3]?)([b#]?)(['.]?)(?::(\d+(?:\.\d+)?))?$/i.exec(w); if (!m) return null; const s = SAY[m[1].toLowerCase()] || m[1].toUpperCase(), f = FORMS[s]; const at = m[2] ? { R: [1, 2, 3], G: [2, 3, 4], M: [5, 6], D: [8, 9, 10], N: [9, 10, 11] }[s]?.[m[2] - 1] ?? f[0] : { S: 0, R: 2, G: 4, M: 5, P: 7, D: 9, N: 11 }[s] + (m[3] === "#" ? 1 : m[3] ? -1 : 0); return { at: at + (m[4] === "'" ? 12 : m[4] ? -12 : 0), d: Number(m[5] || 1) }; };
  const letter = (w) => { const m = /^([A-G])([#b♯♭]?)(\d?)(?::(\d+(?:\.\d+)?))?$/.exec(w); return m && west(`${m[1]}${m[2]}${m[3] || 4}:${m[4] || 1}`); };
  // G and D are in both, so every one of them has to fit.
  const read = all.every(letter) ? letter : all.every(swara) ? swara : null;
  if (!read) return null;
  const lines = rows.map((r) => { const g = []; for (const w of r) if (w === ",") { if (g.length) g.at(-1)[0].d++; } else g.push([read(w)]); return { words: g.map(() => "la").join(" "), groups: g }; }).filter((l) => l.groups.length);
  for (const l of lines) for (const [n] of l.groups) n.d = Math.max(0.5, Math.min(12, Math.round(n.d * 2) / 2));
  return { lines, bar: 4, lead: 0, tempo: 90, raga: "", from: "the notes you gave me" };
}

// fetchTune writes a song down, twice, and keeps the try with more in it that
// the other bears out. given is notation or words they pasted, which beats
// anything remembered.
export async function fetchTune(about, { given = "", hint = "" } = {}) {
  const own = given && typed(given);
  if (own) return song(own, about);
  const ask = () => llm({
    system: WRITE(about.free, !!given),
    prompt: `The song: ${said(about)}.${hint ? `\nThey said the last try was wrong: ${hint}` : ""}${given ? `\nThey gave this. If it has notes in it (swaras, letters or sheet music in text), copy those exactly, one line for each of theirs, even if they aren't the tune you know: theirs is right. Sa is home. If it only has words, set those words to the song's tune:\n${given.slice(0, 6000)}` : ""}`,
    search: !given, temperature: 0.2, maxTokens: 24000,
  }, 170000).then(tidy);
  const tries = (await Promise.allSettled([ask(), ask()])).map((r) => (r.status === "fulfilled" ? r.value : null));
  const [a, b] = tries;
  if (!a && !b) throw new Error("no tune");
  if (!a || !b) return song(a || b, about);
  const borne = (x, y) => song(x, about, y).lines.reduce((t, l) => t + l.sure * l.sure, 0) / Math.sqrt(x.lines.length);
  return borne(a, b) >= borne(b, a) ? song(a, about, b) : song(b, about, a);
}

// fix takes a line of swaras somebody corrected. It keeps the words, sharing
// the notes out again if there aren't as many as before. Null if it can't be
// read.
export function fix(line, text, notes) {
  const got = parse(text.replace(/-/g, " "));
  if (!got?.length || got.some((n) => notes[n.s] === undefined || !Number.isFinite(semis({ notes }, n)) || !(n.d >= 0.5))) return null;
  const groups = text.trim().split(/\s+/), many = line.words.split(/[ -]+/).length;
  while (groups.length > many) { const g = groups.pop(); groups[groups.length - 1] += `-${g}`; }
  const words = groups.length < many ? shrink(line.words, groups.length) : line.words;
  return { words, tune: groups.join(" ") };
}
function shrink(words, n) {
  const parts = words.split(/([ -])/);
  while ((parts.length + 1) / 2 > n) { const last = parts.pop(), by = parts.pop(); parts[parts.length - 1] += by === " " ? `\u00a0${last}` : last; }
  return parts.join("");
}
