// The music itself: swaras, ragas, phrases, and how each looks as sheet
// music. A phrase is a list of notes {s, o, d, g}: s is the swara's letter
// (S R G M P D N), o the octave (0 is yours, 1 above, -1 below), d how many
// beats it lasts, and g an ornament ("slide" into it from the note before,
// or "shake"). Written down it's text: "S R G:2 P' N. G~ /P".

export const LETTERS = ["S", "R", "G", "M", "P", "D", "N"];

// The animal whose cry each swara was said to be, in the Naradiya Shiksha
// and later books. (Ma is a heron there; there's no heron to draw with.)
export const SWARAS = {
  S: { name: "Sa", tamil: "ஸ", full: "Shadjam", animal: "🦚", creature: "peacock", color: "#d6455d" },
  R: { name: "Ri", tamil: "ரி", full: "Rishabham", animal: "🐂", creature: "bull", color: "#e07b28" },
  G: { name: "Ga", tamil: "க", full: "Gandharam", animal: "🐐", creature: "goat", color: "#c79a10" },
  M: { name: "Ma", tamil: "ம", full: "Madhyamam", animal: "🦢", creature: "heron", color: "#3f9b57" },
  P: { name: "Pa", tamil: "ப", full: "Panchamam", animal: "🐦", creature: "cuckoo", color: "#2191a8" },
  D: { name: "Da", tamil: "த", full: "Dhaivatam", animal: "🐴", creature: "horse", color: "#4a6fd0" },
  N: { name: "Ni", tamil: "நி", full: "Nishadam", animal: "🐘", creature: "elephant", color: "#8a56c2" },
};

// Semitones above Sa for each swara a raga uses. All of these go straight up
// and straight down, which is where a beginner starts.
const raga = (id, name, tamil, notes, west, mood) => ({ id, name, tamil, notes, west, mood });
export const RAGAS = [
  raga("shankarabharanam", "Shankarabharanam", "சங்கராபரணம்", { S: 0, R: 2, G: 4, M: 5, P: 7, D: 9, N: 11 }, "The same notes as the major scale: all the white keys from C.", "bright and settled"),
  raga("mayamalavagowla", "Mayamalavagowla", "மாயாமாளவகௌளை", { S: 0, R: 1, G: 4, M: 5, P: 7, D: 8, N: 11 }, "A major scale with its 2nd and 6th notes lowered (D flat and A flat). Western music calls it the double harmonic scale.", "calm, like early morning"),
  raga("mohanam", "Mohanam", "மோகனம்", { S: 0, R: 2, G: 4, P: 7, D: 9 }, "The major pentatonic scale, found in folk songs all over the world.", "happy and open"),
  raga("hamsadhwani", "Hamsadhwani", "ஹம்சத்வனி", { S: 0, R: 2, G: 4, P: 7, N: 11 }, "A major scale without its 4th and 6th. Its name means the call of the swan.", "a joyful beginning"),
  raga("kalyani", "Kalyani", "கல்யாணி", { S: 0, R: 2, G: 4, M: 6, P: 7, D: 9, N: 11 }, "A major scale with the 4th raised (F sharp). Western music calls it Lydian.", "grand and glowing"),
  raga("kharaharapriya", "Kharaharapriya", "கரகரப்ரியா", { S: 0, R: 2, G: 3, M: 5, P: 7, D: 9, N: 10 }, "The Dorian scale: a minor sound with a bright 6th.", "tender and a little sad"),
  raga("hindolam", "Hindolam", "ஹிந்தோளம்", { S: 0, G: 3, M: 5, D: 8, N: 10 }, "Five notes with no 2nd and no 5th: C, E flat, F, A flat, B flat.", "deep and quiet, like night"),
];
// The rest of them (ragas.js) join in here once Explore has fetched them.
const more = new Map();
export const learn = (r) => more.set(r.id, r);
export const ragaById = (id) => RAGAS.find((r) => r.id === id) || more.get(id) || RAGAS[0];

// Which of the twelve notes a swara is in this raga, as it's named: R1, G3…
const STHANA = { S: { 0: "S" }, R: { 1: "R1", 2: "R2", 3: "R3" }, G: { 2: "G1", 3: "G2", 4: "G3" }, M: { 5: "M1", 6: "M2" }, P: { 7: "P" }, D: { 8: "D1", 9: "D2", 10: "D3" }, N: { 9: "N1", 10: "N2", 11: "N3" } };
export const sthana = (r, s, a = 0) => STHANA[s][r.notes[s] + a];

// A note can step outside its raga: a is -1 for its flat, 1 for its sharp.
export const semis = (r, n) => r.notes[n.s] + (n.a || 0) + 12 * (n.o || 0);
export const beats = (notes) => notes.reduce((t, n) => t + n.d, 0);

// ladder is a raga's notes from low to high, in the octaves asked for. Some
// ragas use two forms of a swara: all brings in the second (r.extra) too.
export function ladder(r, from = 0, to = 12, all = false) {
  const out = [];
  for (let o = -2; o <= 3; o++) for (const s of LETTERS) if (r.notes[s] !== undefined) {
    const n = { s, o, d: 1 };
    const at = semis(r, n);
    if (at >= from && at <= to) out.push(n);
    if (all) for (const x of r.extra || []) if (x.s === s) {
      const m = { ...n, a: x.a }, k = semis(r, m);
      if (k >= from && k <= to) out.push(m);
    }
  }
  return all ? out.sort((a, b) => semis(r, a) - semis(r, b)) : out;
}

// nearest is the raga's note closest to so many semitones above Sa.
export function nearest(r, at) {
  let best = null;
  for (const n of ladder(r, at - 7, at + 7, true)) if (!best || Math.abs(semis(r, n) - at) < Math.abs(semis(r, best) - at)) best = n;
  return best;
}

export function parse(text) {
  const out = [];
  for (const w of String(text).trim().split(/[\s,|]+/).filter(Boolean)) {
    const m = w.match(/^(\/?)([SRGMPDN])([b#]?)(['.]?)(~?)(?::(\d+(?:\.\d+)?))?$/);
    if (!m) return null;
    const n = { s: m[2], o: m[4] === "'" ? 1 : m[4] === "." ? -1 : 0, d: m[6] ? Number(m[6]) : 1 };
    if (m[3]) n.a = m[3] === "b" ? -1 : 1;
    if (m[1]) n.g = "slide";
    if (m[5]) n.g = "shake";
    out.push(n);
  }
  return out;
}

export const write = (notes) => notes.map((n) => `${n.g === "slide" ? "/" : ""}${n.s}${n.a ? (n.a < 0 ? "b" : "#") : ""}${n.o > 0 ? "'" : n.o < 0 ? "." : ""}${n.g === "shake" ? "~" : ""}${n.d === 1 ? "" : `:${n.d}`}`).join(" ");

export const swaraName = (n, script = "latin") => (script === "tamil" ? SWARAS[n.s].tamil : SWARAS[n.s].name);

// ---------- sheet music ----------

const LETTER = ["C", "D", "E", "F", "G", "A", "B"];
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
// For Sa on each of the twelve keys: its letter, whether that's flat or
// sharp, and how many flats (-) or sharps (+) its major scale has.
const HOME = [[0, 0, 0], [1, -1, -5], [1, 0, 2], [2, -1, -3], [2, 0, 4], [3, 0, -1], [4, -1, -6], [4, 0, 1], [5, -1, -4], [5, 0, 3], [6, -1, -2], [6, 0, 5]];
const SHARPS = [3, 0, 4, 1, 5, 2, 6], FLATS = [6, 2, 5, 1, 4, 0, 3];

export function keySignature(sa) {
  const k = HOME[((Math.round(sa) % 12) + 12) % 12][2];
  return k >= 0 ? { sign: 1, letters: SHARPS.slice(0, k) } : { sign: -1, letters: FLATS.slice(0, -k) };
}

// staffNote says where a note goes on the staff when Sa is the key sa (60 is
// middle C): step counts lines and spaces up from middle C, alter is -1 for
// flat, 1 for sharp, and sign is what to draw in front of it, if anything.
export function staffNote(r, n, sa = 60) {
  const pc = ((Math.round(sa) % 12) + 12) % 12;
  const [home, homeAlter] = HOME[pc];
  const degree = LETTERS.indexOf(n.s);
  const step = home + degree + 7 * (n.o || 0);
  const letter = ((step % 7) + 7) % 7;
  const plain = NATURAL[letter] + 12 * Math.floor(step / 7);
  const alter = pc + semis(r, n) - plain;
  const key = keySignature(sa);
  const usual = key.letters.includes(letter) ? key.sign : 0;
  return { step, alter, sign: alter === usual ? null : alter, name: LETTER[letter] + ({ "-2": "𝄫", "-1": "♭", 0: "", 1: "♯", 2: "𝄪" }[alter] ?? ""), homeAlter };
}
