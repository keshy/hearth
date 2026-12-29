// What a mouth does while something is said. ElevenLabs says when each letter
// is spoken; for other voices the letters are spread over the sound. How far
// the mouth opens also follows how loud it is. No page here: the tests run it.

// Letters as [open, wide]: open 0 to 1, wide from -1 ("oo") to 1 ("ee").
const LATIN = {
  a: [0.85, 0.15], e: [0.5, 0.45], i: [0.4, 0.6], y: [0.3, 0.6], o: [0.65, -0.6], u: [0.35, -0.7], w: [0.2, -0.95], q: [0.2, -0.6],
  m: [0, 0], b: [0, 0], p: [0, 0], f: [0.08, 0.1], v: [0.08, 0.1], r: [0.25, -0.25], l: [0.32, 0.1], h: [0.4, 0], j: [0.2, -0.3], c: [0.22, 0.05], k: [0.28, 0.05], g: [0.28, 0.05], x: [0.2, 0.2],
  s: [0.14, 0.4], z: [0.14, 0.4], t: [0.18, 0.15], d: [0.2, 0.15], n: [0.2, 0.1],
};
const A = LATIN.a, I = LATIN.i, U = LATIN.u, E = LATIN.e, O = LATIN.o;
// Tamil, Devanagari and the other Indian scripts share one layout.
const SIGNS = { 0x3e: A, 0x3f: I, 0x40: I, 0x41: U, 0x42: U, 0x45: E, 0x46: E, 0x47: E, 0x48: E, 0x49: O, 0x4a: O, 0x4b: O, 0x4c: O };
const VOWELS = { 5: A, 6: A, 7: I, 8: I, 9: U, 10: U, 13: E, 14: E, 15: E, 16: E, 17: O, 18: O, 19: O, 20: O };
const indic = (c) => { const n = c?.codePointAt(0); return n >= 0x900 && n < 0xd80 ? n & 0x7f : -1; };

// shapes gives each letter the shapes it goes through, first to last. An
// Indian consonant has an "a" after it unless a vowel sign or a dot follows.
export function shapes(chars) {
  return chars.map((c, i) => {
    const at = indic(c);
    if (at >= 0) {
      if (SIGNS[at]) return [SIGNS[at]];
      if (VOWELS[at]) return [VOWELS[at]];
      if (at < 0x15 || at > 0x39) return at === 0x4d ? [] : [[0.2, 0]];
      const next = indic(chars[i + 1]), start = at >= 0x2a && at <= 0x2e ? [0, 0] : at === 0x35 ? LATIN.v : [0.24, 0.08];
      return SIGNS[next] || next === 0x4d ? [start] : [start, A];
    }
    const l = c.normalize("NFD")[0].toLowerCase();
    if (LATIN[l]) return [LATIN[l]];
    return /\p{L}/u.test(c) ? [[0.5, 0]] : /\s/.test(c) ? [] : [[0, 0]];
  });
}

// loudness is how loud a sound is every 20 ms, from 0 to about 1.
export const STEP = 0.02;
export function loudness(data, rate) {
  const n = Math.max(1, Math.floor(rate * STEP)), out = new Float32Array(Math.ceil(data.length / n));
  for (let i = 0; i < out.length; i++) { let s = 0; const end = Math.min(data.length, (i + 1) * n); for (let j = i * n; j < end; j++) s += data[j] * data[j]; out[i] = Math.sqrt(s / Math.max(1, end - i * n)); }
  const top = [...out].sort((a, b) => a - b)[Math.floor(out.length * 0.92)] || 0;
  return top > 1e-4 ? out.map((v) => Math.min(1.2, v / top)) : out;
}

// spread guesses when each letter is said: evenly over the parts with sound.
export function spread(text, loud, seconds) {
  const chars = [...text], cost = chars.map((c) => (/[aeiou]/i.test(c) ? 1.4 : /[.!?,;:…।]/.test(c) ? 0.2 : /\s/.test(c) ? 0.5 : 1)), all = cost.reduce((a, b) => a + b, 0) || 1;
  const steps = loud?.length || Math.max(1, Math.round(seconds / STEP)), voiced = Array.from({ length: steps }, (_, i) => (!loud || loud[i] > 0.08 ? 1 : 0)), sum = voiced.reduce((a, b) => a + b, 0) || 1;
  const starts = [], ends = [];
  let said = 0, i = Math.max(0, voiced.indexOf(1)), heard = 0;
  const when = (share) => { while (i < steps - 1 && heard + voiced[i] < share * sum) heard += voiced[i++]; return i * STEP; };
  chars.forEach((_, k) => { starts.push(when(said / all)); said += cost[k]; ends.push(when(said / all)); });
  return { chars, starts, ends };
}

// follow returns at(seconds) → {open, wide, shut, energy} for a spoken piece.
export function follow({ chars, starts, ends }, loud) {
  const keys = [];
  shapes(chars).forEach((list, i) => list.forEach((s, j) => keys.push([starts[i] + ((ends[i] - starts[i]) * j) / list.length, ...s])));
  const last = (ends.at(-1) || 0) + 0.08;
  let k = 0;
  return (t) => {
    // Lips move a moment before the sound they make.
    const at = t + 0.05;
    if (!keys.length || at < keys[0][0] || at > last) return { open: 0, wide: 0, shut: 0.6, energy: 0 };
    if (keys[k] && keys[k][0] > at) k = 0;
    while (k + 1 < keys.length && keys[k + 1][0] <= at) k++;
    const v = loud ? loud[Math.min(loud.length - 1, Math.max(0, Math.round(at / STEP)))] ?? 0 : 0.8;
    const open = v < 0.05 ? 0 : keys[k][1] * (0.4 + 0.6 * Math.min(1, v)), closed = keys[k][1] === 0 || v < 0.05;
    return { open, wide: v < 0.05 ? 0 : keys[k][2], shut: closed ? 1 : 0.55 * (1 - keys[k][1]), energy: Math.min(1, v) };
  };
}
export const REST = { open: 0, wide: 0, shut: 0, energy: 0 };
