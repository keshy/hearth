// Every raga: the lists in assets/ragas.json (see tools/ragas.py), with what
// can be worked out from a scale, and the stories written for some of them.

import { RAGAS, LETTERS, SWARAS, learn, parse, semis, sthana } from "./theory.js";
import { STORIES } from "./stories.js";

let all = null, byId = null;

// gather fetches the catalogue once.
export async function gather(get = () => fetch("assets/ragas.json").then((r) => { if (!r.ok) throw new Error(`ragas: ${r.status}`); return r.json(); })) {
  if (all) return all;
  const list = await get();
  all = list.map(make);
  byId = new Map(all.map((r) => [r.id, r]));
  for (const r of all) learn(r);
  return all;
}
export const find = (id) => byId?.get(id);

function make(x) {
  const own = RAGAS.find((r) => r.id === x.id), story = STORIES[x.id] || {};
  const r = { ...x, tamil: own?.tamil || story.ta || "", mood: own?.mood || story.feel?.replace(/, .*$/, "") || "", story, upward: parse(x.up), downward: parse(x.down) };
  if (x.north) r.north = true;
  // The second form of any swara it uses two of.
  const seen = new Map();
  for (const n of [...r.upward, ...r.downward]) if (n.a) seen.set(n.s + n.a, { s: n.s, a: n.a });
  r.extra = [...seen.values()];
  r.west = own?.west || western(r);
  return r;
}

// ---------- what it's like next to Western scales ----------

const WEST = {
  "0 2 4 5 7 9 11": "The same notes as the major scale.", "0 2 3 5 7 8 10": "The same notes as the natural minor scale.", "0 2 3 5 7 8 11": "The same notes as the harmonic minor scale.",
  "0 2 3 5 7 9 11": "The same notes as the melodic minor scale going up.", "0 2 3 5 7 9 10": "The same notes as the Dorian scale.", "0 1 3 5 7 8 10": "The same notes as the Phrygian scale.",
  "0 2 4 6 7 9 11": "The same notes as the Lydian scale.", "0 2 4 5 7 9 10": "The same notes as the Mixolydian scale: major, with the 7th lowered.", "0 1 4 5 7 8 11": "The same notes as the double harmonic scale.",
  "0 2 3 6 7 8 11": "The same notes as the Hungarian minor scale.", "0 2 4 5 7 8 11": "The same notes as the harmonic major scale.", "0 1 4 5 7 8 10": "The same notes as the Phrygian dominant scale.",
  "0 2 4 6 7 9 10": "The same notes as the Lydian dominant scale, which jazz players use.", "0 2 4 5 7 8 10": "The same notes as the Aeolian dominant scale: major, with the 6th and 7th lowered.", "0 1 3 5 7 8 11": "The same notes as the Neapolitan minor scale.",
  "0 1 3 5 7 9 11": "The same notes as the Neapolitan major scale.", "0 2 4 7 9": "The same notes as the major pentatonic scale.", "0 3 5 7 10": "The same notes as the minor pentatonic scale, which blues players know.",
};
export const pitches = (r) => [...new Set([...r.upward, ...r.downward].map((n) => ((semis(r, n) % 12) + 12) % 12))].sort((a, b) => a - b).join(" ");
const western = (r) => WEST[pitches(r)] || "";

// ---------- how to play it, from its shape ----------

const and = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const name = (s) => SWARAS[s].name;
export const called = (r, n) => sthana(r, n.s, n.a);

// turns finds where a way up steps back down, or a way down climbs again.
export function turns(r, notes, dir) {
  const out = [];
  for (let i = 1; i < notes.length; i++) if ((semis(r, notes[i]) - semis(r, notes[i - 1])) * dir < 0 && (i < 2 || (semis(r, notes[i - 1]) - semis(r, notes[i - 2])) * dir > 0)) out.push(i);
  return out;
}

export function shape(r) {
  const has = (notes) => new Set(notes.map((n) => n.s)), up = has(r.upward), down = has(r.downward);
  const zig = turns(r, r.upward, 1).length + turns(r, r.downward, -1).length;
  return { up, down, zig, straight: !zig, same: [...up].sort().join() === [...down].sort().join(), count: Math.max(up.size, down.size) };
}

// facts are plain sentences about a raga's shape, most useful first.
export function facts(r) {
  const s = shape(r), out = [], names = (set) => and(LETTERS.filter((l) => set.has(l)).map(name));
  const never = LETTERS.filter((l) => !s.up.has(l) && !s.down.has(l)), way = (set, other) => LETTERS.filter((l) => set.has(l) && !other.has(l));
  if (never.length) out.push(`It leaves out ${and(never.map(name))}.`);
  const upOnly = way(s.up, s.down), downOnly = way(s.down, s.up);
  if (downOnly.length) out.push(`${and(downOnly.map(name))} ${downOnly.length > 1 ? "come" : "comes"} only on the way down.`);
  if (upOnly.length) out.push(`${and(upOnly.map(name))} ${upOnly.length > 1 ? "come" : "comes"} only on the way up.`);
  if (!never.length && s.same && s.straight) out.push("It uses all seven swaras, straight up and straight down.");
  else if (s.straight && s.same) out.push(`The same ${s.count - 0} swaras both ways, with no turns: ${names(s.up)}.`);
  const say = (notes, i) => `${name(notes[i - 1].s)} back to ${name(notes[i].s)}`;
  const a = turns(r, r.upward, 1), b = turns(r, r.downward, -1);
  if (a.length) out.push(`Going up it steps back: ${and(a.slice(0, 3).map((i) => say(r.upward, i)))}. Don't straighten that out, because it's how people know the raga.`);
  if (b.length) out.push(`Coming down it turns up again: ${and(b.slice(0, 3).map((i) => say(r.downward, i)))}.`);
  for (const x of r.extra) out.push(`${name(x.s)} has two forms here, ${and([sthana(r, x.s), sthana(r, x.s, x.a)].sort())}. The staff shows which goes where.`);
  const guests = (r.visit || []).filter((v) => ![...r.upward, ...r.downward].some((n) => called(r, n) === v));
  if (guests.length) out.push(`${and(guests)} may visit now and then, from outside its parent's notes.`);
  if (!never.includes("P") || r.notes.M === 5) { /* it has a firm place to rest */ } else out.push("With no Pa and no plain Ma to rest on, keep coming home to Sa.");
  return out;
}

// phraseOf is a short passage in the raga's manner: written by hand for the
// ones with a story, or else its scale with a few shakes put in.
export function phraseOf(r) {
  if (r.story.phrase) return parse(r.story.phrase);
  const loose = (n) => "RGDN".includes(n.s);
  const line = [...r.upward, ...r.downward.slice(r.upward.at(-1).s === r.downward[0].s && r.upward.at(-1).o === r.downward[0].o ? 1 : 0)].map((n) => ({ ...n }));
  const top = r.upward.length - 1;
  line.forEach((n, i) => {
    const next = line[i + 1];
    if (i === top || i === line.length - 1) n.d = i === top ? 2 : 3;
    else if (loose(n) && next && i % 3 === 2) { n.d = 2; n.g = "shake"; }
  });
  return line;
}

// ---------- where it sits ----------

export const CHAKRAS = [["Indu", "the moon, of which there is one"], ["Netra", "the eyes, two"], ["Agni", "the sacred fires, three"], ["Veda", "the Vedas, four"], ["Bana", "the arrows of Manmatha, five"], ["Rutu", "the seasons, six"], ["Rishi", "the sages, seven"], ["Vasu", "the Vasus, eight"], ["Brahma", "the Brahmas, nine"], ["Disi", "the directions, ten"], ["Rudra", "the Rudras, eleven"], ["Aditya", "the Adityas, twelve"]];
export const chakra = (mela) => CHAKRAS[Math.floor((mela - 1) / 6)];
export const parentOf = (r) => all.find((x) => x.parent && x.mela === r.mela);
export const childrenOf = (r) => all.filter((x) => !x.parent && x.mela === r.mela);

// kin are the ragas to compare a raga with: twins have just the same notes,
// near ones differ in a single swara.
export function kin(r) {
  const mine = pitches(r).split(" "), twins = [], near = [];
  for (const x of all) if (x !== r) {
    const its = pitches(x).split(" ");
    if (its.length !== mine.length) continue;
    const off = its.filter((p) => !mine.includes(p)).length;
    if (off === 0) twins.push(x); else if (off === 1) near.push(x);
  }
  const known = (a, b) => (b.story.feel ? 1 : 0) - (a.story.feel ? 1 : 0) || (b.songs?.length || 0) - (a.songs?.length || 0);
  return { twins: twins.sort(known), near: near.sort(known) };
}

// ---------- who and where from ----------

// maker says who made a raga, as far as anybody knows.
export function maker(r) {
  if (r.story.who) return r.story.who;
  if (r.by) return `${r.by} made it, in recent times.`;
  if (r.parent) return "Nobody in particular. Venkatamakhin worked out the scheme of 72 parents in the 1600s, by taking every way of combining the swaras, and it was given its present names later.";
  return r.songs?.length ? "No maker is recorded. The composers below are the ones who gave it its songs." : "I don't know of a recorded maker. That's usual: most ragas grew out of songs and singing, and only a few have an inventor's name.";
}

export function origins(r) {
  const out = [];
  if (r.story.from) out.push(r.story.from);
  if (r.means && !/name (means|can be read)/.test(r.story.from || "")) out.push(`Its name means ${/^(the|a) /i.test(r.means) ? r.means[0].toLowerCase() + r.means.slice(1) : r.means === "ocean" ? "ocean" : `the ${r.means}`}.`.replace(" (Shiva", ", who is Shiva"));
  if (r.parent) {
    const [c, why] = chakra(r.mela), twin = all.find((x) => x.parent && x.mela === (r.mela > 36 ? r.mela - 36 : r.mela + 36));
    out.push(`It's number ${r.mela} of the 72 parent ragas, the ones with all seven swaras in order both ways. It belongs to the ${c} group, named for ${why}. Its other half is ${twin.name}, number ${twin.mela}, which has every note the same but Ma.`);
    if (r.school && !/school/.test(r.story.from || "")) out.push(`Muthuswami Dikshitar's school calls it ${r.school}.`);
  } else out.push(`${r.north ? "It's a raga of the north, Hindustani music. In the southern scheme it would come" : "It comes"} from ${parentOf(r).name}, number ${r.mela} of the 72 parents${r.story.from || r.story.who ? "" : ". That means it's made from that parent's notes, with its own way up and down"}.`);
  return out;
}

// ---------- finding one ----------

// How a name sounds, so Sahana, Shahana and Sahaana are all found.
export function sounds(s) {
  s = s.normalize("NFD").toLowerCase().replace(/[^a-z ]/g, "");
  for (const [a, b] of [["sh", "s"], ["zh", "l"], ["th", "t"], ["dh", "d"], ["bh", "b"], ["kh", "k"], ["gh", "g"], ["ch", "c"], ["jh", "j"], ["ph", "p"], ["ee", "i"], ["oo", "u"], ["ou", "o"], ["ow", "o"], ["au", "o"], ["aa", "a"], ["w", "v"], ["y", "i"]]) s = s.replaceAll(a, b);
  return s.replace(/(.)\1+/g, "$1").trim();
}

const PLAIN = /^[srgmpdn][1-3]?(?:[ ,]+[srgmpdn][1-3]?)+$/i;
const SAID = /^(?:sa|ri|re|ga|ma|pa|da|dha|ni)(?:[ ,]+(?:sa|ri|re|ga|ma|pa|da|dha|ni))+$/i;
const loved = (r) => (r.story.from ? 1000 : 0) + (r.songs?.length || 0);

// search looks for a name first, then notes ("S R2 G3 P D2"), then composers
// and songs. It returns [{raga, why}].
export function search(list, text) {
  const q = sounds(text);
  if (!text.trim()) return list.map((raga) => ({ raga }));
  text = text.trim();
  if (/^\d+$/.test(text)) return list.filter((r) => r.mela === Number(text)).sort((a, b) => !!b.parent - !!a.parent || loved(b) - loved(a)).map((raga) => ({ raga, why: raga.parent ? `parent number ${text}` : `from parent number ${text}` }));
  if (SAID.test(text)) text = text.split(/[ ,]+/).map((w) => w[0]).join(" ");
  if (PLAIN.test(text)) {
    const want = [...new Set(text.toUpperCase().split(/[ ,]+/).filter(Boolean))].sort();
    return list.filter((r) => {
      const its = [...new Set([...r.upward, ...r.downward].map((n) => called(r, n)))];
      const letters = new Set(its.map((x) => x[0]));
      return letters.size === new Set(want.map((w) => w[0])).size && want.every((w) => its.some((x) => (w.length > 1 ? x === w : x[0] === w)));
    }).sort((a, b) => loved(b) - loved(a)).map((raga) => ({ raga, why: "has those notes" }));
  }
  if (!q) return [];
  const out = [];
  for (const r of list) {
    const n = (r.sound ||= sounds(r.name));
    const at = n.indexOf(q);
    if (at >= 0) { out.push({ raga: r, rank: n === q ? 0 : at === 0 ? 1 : 2 }); continue; }
    if (r.school && sounds(r.school).includes(q)) { out.push({ raga: r, rank: 3, why: `called ${r.school} in Dikshitar's school` }); continue; }
    const mood = [r.story.feel, r.story.when].find((x) => x && ` ${x.toLowerCase()}`.includes(` ${text.toLowerCase()}`));
    if (mood && text.length > 2) { out.push({ raga: r, rank: 0.5, why: mood }); continue; }
    if (q.length < 4) continue;
    const s = [...(r.story.know || []), ...(r.songs || [])], song = s.find((x) => sounds(x[0]).includes(q)), by = s.filter((x) => sounds(x[1]).includes(q));
    if (song) out.push({ raga: r, rank: 4, why: `${song[0]}, by ${song[1]}` });
    else if (by.length) out.push({ raga: r, rank: 5, why: `${by.length} ${by.length > 1 ? "songs" : "song"} by ${by[0][1]}` });
  }
  return out.sort((a, b) => a.rank - b.rank || loved(b.raga) - loved(a.raga));
}
