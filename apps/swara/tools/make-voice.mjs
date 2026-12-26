// Makes site/assets/voice.wav and voice.json, the guru's singing voice, from
// recordings of the seven swaras (24 kHz WAVs from the house's /_api/speech,
// each a sung "Sah", "Ree"… of two seconds or so). Not published; run once:
//   node tools/make-voice.mjs <dir>
import { readFileSync, writeFileSync } from "node:fs";
import { detect } from "../site/js/pitch.js";

const dir = process.argv[2];
// The take used for each, where to cut it, and where its vowel opens: read
// off its loudness and brightness by hand.
const takes = {
  S: { file: "Aoede_S_1", from: 0.33, open: 0.45, to: 1.6 },
  R: { file: "Aoede_R_0", from: 0.38, open: 0.45, to: 1.7 },
  G: { file: "Aoede_G_1", from: 0.36, open: 0.42, to: 1.6 },
  M: { file: "Aoede_M_0", from: 0.52, open: 0.61, to: 1.9 },
  P: { file: "Aoede_P_9", from: 0.44, open: 0.52, to: 1.7 },
  D: { file: "Aoede_D_1", from: 0.35, open: 0.44, to: 1.6 },
  N: { file: "Aoede_N_0", from: 0.42, open: 0.51, to: 1.8 },
};
const clips = {}, parts = [];
let rate = 0, at = 0;
for (const s of "SRGMPDN") {
  const b = readFileSync(`${dir}/${takes[s].file}.wav`);
  rate = b.readUInt32LE(24);
  const d = b.indexOf("data") + 8;
  const all = Float32Array.from({ length: (b.length - d) >> 1 }, (_, i) => b.readInt16LE(d + i * 2) / 32768);
  const x = all.slice(Math.round(takes[s].from * rate), Math.round(takes[s].to * rate));
  const open = Math.round((takes[s].open - takes[s].from) * rate);
  // Every vowel equally loud, all the way through.
  const env = new Float32Array(x.length);
  const half = Math.round(rate * 0.03);
  let sum = 0;
  for (let i = -half; i < x.length; i++) {
    if (i + half < x.length) sum += x[i + half] ** 2;
    if (i - half - 1 >= 0) sum -= x[i - half - 1] ** 2;
    if (i >= 0) env[i] = Math.sqrt(Math.max(0, sum) / (half * 2));
  }
  const usual = env[open + Math.round(rate * 0.15)];
  for (let i = 0; i < x.length; i++) {
    const k = Math.min(1, Math.max(0, (i - open - rate * 0.04) / (rate * 0.1)));
    x[i] *= (0.16 / usual) * (1 - k + (k * usual) / Math.max(env[i], usual * 0.3));
    x[i] = Math.max(-1, Math.min(1, x[i]));
  }
  let voice = 0;
  for (let i = 0; i + 1024 < x.length; i += 120) {
    const f = detect(x.subarray(i, i + 1024), rate);
    if (f.hz && f.clarity > 0.9) { voice = i; break; }
  }
  // One mark per cycle: from each, the next is where the sound best repeats.
  const period = (i) => { const f = detect(x.subarray(Math.max(0, Math.min(i, x.length - 1200)), Math.max(0, Math.min(i, x.length - 1200)) + 1200), rate); return f.hz ? rate / f.hz : null; };
  let p = period(voice + 2400);
  let m = voice;
  for (let i = voice; i < voice + p; i++) if (Math.abs(x[i]) > Math.abs(x[m])) m = i;
  const marks = [m];
  while (m + p * 2.2 < x.length) {
    const now = period(m);
    if (now && Math.abs(now / p - 1) < 0.2) p = p * 0.7 + now * 0.3;
    let best = -Infinity, to = 0;
    const half = Math.round(p * 0.6);
    for (let c = Math.round(m + p * 0.85); c <= m + p * 1.15; c++) {
      let dot = 0, e = 1e-9;
      for (let k = -half; k < half; k++) { const y = x[c + k] || 0; dot += (x[m + k] || 0) * y; e += y * y; }
      const q = dot / Math.sqrt(e);
      if (q > best) { best = q; to = c; }
    }
    marks.push(to);
    m = to;
  }
  clips[s] = { at, len: x.length, voice: marks[0], marks };
  console.log(s, "voice after", (marks[0] / rate).toFixed(3), "cycles", marks.length, "hz", (rate / ((marks.at(-1) - marks[10]) / (marks.length - 11))).toFixed(1));
  parts.push(x);
  at += x.length;
}
const out = Buffer.alloc(44 + at * 2);
out.write("RIFF", 0); out.writeUInt32LE(36 + at * 2, 4); out.write("WAVEfmt ", 8);
out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
out.write("data", 36); out.writeUInt32LE(at * 2, 40);
let i = 44;
for (const x of parts) for (const v of x) { out.writeInt16LE(Math.round(v * 32767), i); i += 2; }
writeFileSync(new URL("../site/assets/voice.wav", import.meta.url), out);
writeFileSync(new URL("../site/assets/voice.json", import.meta.url), JSON.stringify({ rate, clips }));
