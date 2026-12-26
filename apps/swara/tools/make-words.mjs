// Makes site/assets/words/<song>.bin and .json, the syllables the guru sings
// in the bhajans. Not published; run when songs.js changes:
//   node tools/make-words.mjs <dir> [--again "raa gha"]
// <dir> keeps the recordings: the house's /_api/speech says a few syllables
// at a time with a silence after each, and they're cut apart there.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { detect } from "../site/js/pitch.js";
import { SONGS } from "../site/js/songs.js";
import { written, split } from "../site/js/script.js";
import { cycles } from "./cycles.mjs";

process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the house's own certificate
const dir = process.argv[2], again = process.argv[3] === "--again" ? process.argv[4].split(" ") : [];
mkdirSync(dir, { recursive: true });
const all = [...new Set(SONGS.flatMap((s) => s.lines.flatMap((l) => l.syl.map((y) => y.text))))];
const file = (s) => `${dir}/${s.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}.wav`;
const nagari = (s) => written({ syl: [{ text: s, first: true, last: true }] }, "nagari")[0];

function wav(b) {
  const d = b.indexOf("data") + 8;
  return { rate: b.readUInt32LE(24), x: Float32Array.from({ length: (b.length - d) >> 1 }, (_, i) => b.readInt16LE(d + i * 2) / 32768) };
}
function write(name, x, rate) {
  const out = Buffer.alloc(44 + x.length * 2);
  out.write("RIFF", 0); out.writeUInt32LE(36 + x.length * 2, 4); out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write("data", 36); out.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  writeFileSync(name, out);
}
const loud = (x, h) => Array.from({ length: Math.floor(x.length / h) }, (_, i) => { let s = 0; for (let k = 0; k < h; k++) s += x[i * h + k] ** 2; return Math.sqrt(s / h); });

function pieces(x, rate) {
  const h = rate / 200, e = loud(x, h), top = [...e].sort((a, b) => a - b)[Math.floor(e.length * 0.95)];
  const out = [];
  let from = null, last = 0;
  e.forEach((v, i) => {
    if (v > top * 0.04) { if (from === null) from = i; last = i; } else if (from !== null && i - last > 40) { out.push([from, last]); from = null; }
  });
  if (from !== null) out.push([from, last]);
  return out.filter(([a, b]) => b - a > 16).map(([a, b]) => x.slice(Math.max(0, (a - 2) * h), (b + 3) * h));
}

async function record(list, go = 0) {
  const ends = go % 2 ? ", " : "। ";
  const r = await fetch("https://swara.apps.home/_api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: list.map(nagari).join(ends) + "।", voice: "Aoede", style: "slowly and clearly, one syllable at a time with a short silence after each, all on one level note, like a teacher of Sanskrit chanting" }) });
  if (!r.ok) throw new Error(`speech: ${r.status} ${await r.text()}`);
  const { x, rate } = wav(Buffer.from(await r.arrayBuffer()));
  const got = pieces(x, rate), odd = got.length !== list.length || got.some((p) => p.length > rate * 2.6);
  console.log(odd ? "again" : "ok   ", list.join(" "), got.map((p) => (p.length / rate).toFixed(1)).join(" "));
  if (!odd) return list.forEach((s, i) => write(file(s), got[i], rate));
  if (go >= 5) throw new Error(`can't get ${list.join(" ")}`);
  return record(list, go + 1);
}
const need = all.filter((s) => !existsSync(file(s)) || again.includes(s));
const groups = [];
for (let i = 0; i < need.length; i += 8) groups.push(need.slice(i, i + 8));
await Promise.all([0, 1, 2, 3].map(async () => { for (let g; (g = groups.shift());) await record(g); }));

// The colour of each hundredth of a second: how loud it is in 18 bands.
function colours(x, rate) {
  const h = Math.round(rate / 100), n = 480, out = [];
  const hz = Array.from({ length: 18 }, (_, k) => 200 * 1.2 ** k * (1 + k * 0.01));
  for (let i = 0; i + n < x.length; i += h) out.push(hz.map((f) => {
    let re = 0, im = 0;
    for (let k = 0; k < n; k++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / n), a = (2 * Math.PI * f * k) / rate; re += x[i + k] * w * Math.cos(a); im += x[i + k] * w * Math.sin(a); }
    return Math.log(Math.hypot(re, im) + 0.02);
  }));
  return out;
}
const apart = (a, b) => Math.sqrt(a.reduce((t, v, i) => t + (v - b[i]) ** 2, 0) / a.length);

const cut = {};
for (const s of all) {
  let { x, rate } = wav(readFileSync(file(s)));
  const { on, vowel, off } = split(s), glides = vowel === "ai" || vowel === "au";
  // Where the voice begins.
  let voice = 0;
  for (let i = 0; i + 1024 < x.length; i += 120) { const f = detect(x.subarray(i, i + 1024), rate); if (f.hz > 100 && f.hz < 400 && f.clarity > 0.85) { voice = i; break; } }
  // Where its vowel opens, and where a closing consonant (or the i of ai)
  // begins: wherever the colour leaves the vowel's own.
  const col = colours(x, rate), n = col.length, v0 = Math.round((voice / rate) * 100);
  const mid = v0 + Math.round((n - v0) * (off.length || glides ? 0.3 : 0.4)), wide = 4;
  const own = col[0].map((_, k) => { const l = col.slice(mid - wide, mid + wide + 1).map((c) => c[k]).sort((a, b) => a - b); return l[l.length >> 1]; });
  const d = col.map((c) => apart(c, own));
  const usual = [...d.slice(mid - 6, mid + 7)].sort((a, b) => a - b)[9];
  const far = (from, to) => Math.max(...d.slice(from, to));
  let open = mid;
  const lim = Math.max(usual * 1.8, far(Math.max(0, v0 - 1), mid) * 0.45);
  while (open > v0 && d[open - 1] < lim) open--;
  // It may be as good as open well before it settles: as soon as it's loud.
  const e10 = loud(x, Math.round(rate / 100)), full = e10.slice(mid - 5, mid + 6).reduce((a, b) => a + b) / 11;
  for (let i = v0; i < open; i++) if (e10[i] > full * 0.7) open = i;
  // Later on it turns breathy, so only its first four tenths are kept.
  let close = Math.min(n - 8, open + 40);
  if (off.length || glides) {
    const l2 = Math.max(usual * 1.8, far(mid, n - 3) * 0.45);
    close = mid;
    while (close < n - 4 && d[close + 1] < l2) close++;
  }
  let end = off.length || glides ? x.length : Math.min(x.length, Math.round(((close + 6) / 100) * rate));
  x = x.slice(0, end);
  const at = (f) => Math.round((f / 100) * rate + 240);
  // Every vowel equally loud, all the way through.
  const h = Math.round(rate * 0.03), env = new Float32Array(x.length);
  let sum = 0;
  for (let i = -h; i < x.length; i++) { if (i + h < x.length) sum += x[i + h] ** 2; if (i - h - 1 >= 0) sum -= x[i - h - 1] ** 2; if (i >= 0) env[i] = Math.sqrt(Math.max(0, sum) / (h * 2)); }
  const o = at(open), usualLoud = env[at(Math.min(mid, close - 6))], shut = off.length || glides ? at(close) : Infinity;
  for (let i = 0; i < x.length; i++) {
    const k = i > shut ? 1 : Math.min(1, Math.max(0, (i - o - rate * 0.02) / (rate * 0.08)));
    const e = env[Math.min(i, shut)];
    x[i] = Math.max(-1, Math.min(1, x[i] * (0.16 / usualLoud) * (1 - k + (k * usualLoud) / Math.max(e, usualLoud * 0.3))));
  }
  const marks = cycles(x, rate, voice);
  const nth = (t) => { let j = 0; while (j + 1 < marks.length && marks[j + 1] <= t) j++; return j; };
  const c = { rate, x, voice: marks[0], marks, open: on.length ? nth(o) : 0, close: off.length || glides ? nth(shut) : marks.length - 3, ends: !!(off.length || glides) };
  if (c.x.some((v) => !Number.isFinite(v))) throw new Error(`${s} came out as silence`);
  if (c.close - c.open < 14) console.log("short vowel:", s, c.open, c.close, marks.length);
  cut[s] = c;
}

const bend = (v) => { const a = Math.min(1, Math.abs(v)), k = Math.round((Math.log1p(255 * a) / Math.log(256)) * 127); return v < 0 ? 255 - k : k; };
mkdirSync(new URL("../site/assets/words/", import.meta.url), { recursive: true });
for (const song of SONGS) {
  const clips = {}, parts = [];
  let at = 0, rate = 0;
  for (const s of new Set(song.lines.flatMap((l) => l.syl.map((y) => y.text)))) {
    const c = cut[s];
    rate = c.rate;
    // Marks are kept as steps, which are small numbers.
    clips[s] = { at, len: c.x.length, open: c.open, close: c.close, ends: c.ends, marks: c.marks.map((m, i) => m - (i ? c.marks[i - 1] : 0)) };
    parts.push(Buffer.from(Array.from(c.x, bend)));
    at += c.x.length;
  }
  writeFileSync(new URL(`../site/assets/words/${song.id}.bin`, import.meta.url), Buffer.concat(parts));
  writeFileSync(new URL(`../site/assets/words/${song.id}.json`, import.meta.url), JSON.stringify({ rate, clips }));
  console.log(song.id, Object.keys(clips).length, `${Math.round(at / 1024)} KB`);
}
if (process.argv.includes("--show")) for (const s of all) { const c = cut[s], ms = (i) => Math.round((c.marks[i] / c.rate) * 1000); console.log(s.padEnd(7), "voice", ms(0), "open", ms(c.open), "close", ms(c.close), "end", Math.round((c.x.length / c.rate) * 1000)); }
