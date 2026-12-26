// Writes a song's syllables (songs.js) in Latin letters, Devanagari or Tamil.
// The spelling: aa ee oo ai au are long, and so are e and o (E and O are
// Kannada's short ones); T D N L are said with the tongue curled back; Sh is
// the sh of Krishna and R its ri; jn is yajna's; M only sends a closing vowel
// through the nose.

const VOWELS = { aa: ["आ", "ा", "ஆ", "ா"], ai: ["ऐ", "ै", "ஐ", "ை"], au: ["औ", "ौ", "ஔ", "ௌ"], a: ["अ", "", "அ", ""], i: ["इ", "ि", "இ", "ி"], ee: ["ई", "ी", "ஈ", "ீ"], u: ["उ", "ु", "உ", "ு"], oo: ["ऊ", "ू", "ஊ", "ூ"], e: ["ए", "े", "ஏ", "ே"], o: ["ओ", "ो", "ஓ", "ோ"], R: ["ऋ", "ृ", "ரு", "்ரு"], E: ["ए", "े", "எ", "ெ"], O: ["ओ", "ो", "ஒ", "ொ"] };
const CONS = { kh: "खக", gh: "घக", chh: "छச", ch: "चச", jh: "झஜ", Th: "ठட", Dh: "ढட", th: "थத", dh: "धத", ph: "फப", bh: "भப", sh: "शஷ", Sh: "षஷ", k: "कக", g: "गக", j: "जஜ", T: "टட", D: "डட", N: "णண", t: "तத", d: "दத", n: "नன", p: "पப", b: "बப", m: "मம", y: "यய", r: "रர", l: "लல", L: "ळள", v: "वவ", w: "वவ", s: "सஸ", h: "हஹ", jn: ["ज्ञ", "க்ஞ"], M: ["ं", "ன்"] };
const read = (table) => new RegExp(`^(?:${Object.keys(table).sort((a, b) => b.length - a.length).join("|")})`);
const V = read(VOWELS), C = read(CONS);

// split takes a syllable apart: {on, vowel, off}.
export function split(text) {
  const out = { on: [], vowel: "", off: [] };
  for (let s = text; s;) {
    const v = s.match(V)?.[0], c = v ? null : s.match(C)?.[0];
    if (!v && !c) throw new Error(`can't read ${text}`);
    if (v) { if (out.vowel) throw new Error(`two vowels in ${text}`); out.vowel = v; } else (out.vowel ? out.off : out.on).push(c);
    s = s.slice((v || c).length);
  }
  if (!out.vowel) throw new Error(`no vowel in ${text}`);
  return out;
}

const NASAL = { k: "ங", g: "ங", c: "ஞ", j: "ஞ", T: "ண", D: "ண", t: "ந", d: "ந" };

// written returns every syllable of a line in a script: latin, nagari, tamil.
export function written(line, script, { hindi = false } = {}) {
  if (script === "latin") return line.syl.map((y, i) => { const t = y.text.replace(/kSh/g, "ksh").replace(/R/g, "ri").replace(/M/g, "n").replace(/[TDNLEO]|Sh/g, (c) => c.toLowerCase()); return i || !y.first ? t : t[0].toUpperCase() + t.slice(1); });
  const parts = line.syl.map((y) => split(y.text)), nagari = script === "nagari";
  return parts.map(({ on, vowel, off }, i) => {
    const y = line.syl[i], next = y.last ? null : parts[i + 1]?.on[0];
    if (!nagari && on.join("") === "shr" && vowel === "ee") return "ஸ்ரீ";
    let out = "";
    on.forEach((c, k) => {
      const mark = k < on.length - 1;
      let l = CONS[c][nagari ? 0 : 1];
      // Tamil has two letters for n: one begins words (and naayaka, naatha) and goes with t and d.
      if (!nagari && c === "n" && k === 0 && (y.first || (vowel === "aa" && /^(vi|Na|ma|ga)$/.test(line.syl[i - 1].text)))) l = "ந";
      out += l + (mark ? (nagari ? "्" : "்") : "");
    });
    const [alone, sign, talone, tsign] = VOWELS[vowel];
    out += on.length ? (nagari ? sign : tsign) : nagari ? alone : talone;
    off.forEach((c) => {
      if (c === "M") { out += CONS.M[nagari ? 0 : 1]; return; }
      if (nagari) out += (c === "n" || c === "m") && ((next && !/^[nm]/.test(next)) || (!next && !hindi && i < parts.length - 1)) ? "ं" : CONS[c][0] + (hindi && !next ? "" : "्");
      else out += (c === "n" && next && NASAL[next[0]] ? NASAL[next[0]] : CONS[c][1]) + "்";
    });
    return out;
  });
}

// spaced joins them up into words.
export const spaced = (line, script, o) => written(line, script, o).map((t, i) => (i && line.syl[i].first ? " " : "") + t).join("");
