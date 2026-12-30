// Convert a single audible melody to editable pitches, beats and rests.
import { detect, toMidi } from "./pitch.js";

export const DEFAULT_TEMPO = 120;
export const MIN_NOTE = 33, MAX_NOTE = 96;
export const MAX_BEATS = 512;

const PITCH = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const CARNATIC = ["S", "R₁", "R₂", "G₂", "G₃", "M₁", "M₂", "P", "D₁", "D₂", "N₂", "N₃"];
const WESTERN = [["S", 0], ["S", 1], ["R", 0], ["G", -1], ["G", 0], ["M", 0], ["M", 1], ["P", 0], ["D", -1], ["D", 0], ["N", -1], ["N", 0]];
const mod12 = (n) => ((n % 12) + 12) % 12;

export function westernName(midi) {
  return midi === null ? "Rest" : `${PITCH[mod12(midi)]}${Math.floor(midi / 12) - 1}`;
}

// undefined signifies invalid input; null is an intentional rest.
export function readPitch(text) {
  const value = text.trim();
  if (/^rest$|^[-—]$/i.test(value)) return null;
  const match = /^([a-g])([#♯b♭]?)([0-8])$/i.exec(value);
  if (!match) return undefined;
  const [, letter, sign, octave] = match;
  const offset = sign === "♯" || sign === "#" ? 1 : sign ? -1 : 0;
  const midi = (+octave + 1) * 12 + NATURAL[letter.toUpperCase()] + offset;
  return midi >= MIN_NOTE && midi <= MAX_NOTE ? midi : undefined;
}

export function swaraFor(midi, sa) {
  if (midi === null) return "—";
  const offset = midi - sa, octave = Math.floor(offset / 12);
  return CARNATIC[mod12(offset)] + (octave < 0 ? ".".repeat(-octave) : "′".repeat(octave));
}

// Engrave in C with written accidentals. Changing Sa only changes swara names.
export function writtenNotes(notes) {
  return notes.map(({ midi, beats }) => {
    if (midi === null) return { s: null, d: beats };
    const [s, a] = WESTERN[mod12(midi)];
    return { s, a, o: Math.floor(midi / 12) - 5, d: beats };
  });
}

export function transcribeFrames(frames, tempo = DEFAULT_TEMPO) {
  const hop = frames.length > 1 ? Math.min(0.04, Math.max(0.01, (frames.at(-1).t - frames[0].t) / (frames.length - 1))) : 0.02;
  const runs = [];
  for (const frame of frames) {
    const last = runs.at(-1);
    const pitch = Number.isFinite(frame.midi) && frame.midi >= MIN_NOTE && frame.midi <= MAX_NOTE ? frame.midi : null;
    const close = last?.midi != null && Math.abs(pitch - last.midi) < 0.63;
    const midi = pitch === null ? null : close ? last.midi : Math.round(pitch);
    const score = (frame.clarity ?? 1) - (midi === null ? 0 : Math.abs(midi - pitch) * 0.28);
    if (last && midi === last.midi) {
      last.count++;
      last.score += score;
    } else {
      runs.push({ midi, start: frame.t, count: 1, score });
    }
  }
  const end = (i) => runs[i + 1]?.start ?? (frames.at(-1)?.t ?? 0) + hop;
  const phrases = [];
  for (const [i, run] of runs.entries()) {
    const stop = end(i), brief = stop - run.start < 0.065;
    const previous = phrases.at(-1), next = runs[i + 1];
    // A window straddling two tones can briefly lose its pitch. Keep the
    // time, but reserve a rest for a sustained gap.
    if (brief && previous?.midi != null && next?.midi != null) {
      previous.end = stop;
      continue;
    }
    const midi = brief ? null : run.midi;
    if (previous && previous.midi === midi) {
      previous.end = stop;
      previous.score += run.score;
      previous.count += run.count;
    } else {
      phrases.push({ ...run, midi, end: stop });
    }
  }
  const first = phrases.findIndex((n) => n.midi !== null);
  if (first < 0) return [];
  const last = phrases.findLastIndex((n) => n.midi !== null);
  const origin = phrases[first].start;
  let ticks = 0;
  return phrases.slice(first, last + 1).flatMap((n) => {
    const boundary = Math.round((n.end - origin) * tempo / 15);
    const length = Math.max(1, boundary - ticks);
    ticks += length;
    const review = n.midi !== null && (n.score / n.count < 0.85 || n.end - n.start < 0.12);
    const parts = [];
    for (let beats = length / 4; beats > 0; beats -= MAX_BEATS) {
      parts.push({ midi: n.midi, beats: Math.min(beats, MAX_BEATS), review });
    }
    return parts;
  });
}

export function scanAudio(channels, rate, { offset = 0, seconds = Infinity } = {}) {
  // Downsample once so the pitch analysis can run quickly on a phone.
  const stride = Math.max(1, Math.floor(rate / 11025));
  const sampleRate = rate / stride;
  const pcm = new Float32Array(Math.floor(channels[0].length / stride));
  for (let i = 0; i < pcm.length; i++) {
    let sum = 0;
    for (const channel of channels) for (let j = 0; j < stride; j++) sum += channel[i * stride + j];
    pcm[i] = sum / (stride * channels.length);
  }
  const window = Math.round(sampleRate * 0.047), hop = Math.round(sampleRate * 0.02);
  const frames = [];
  for (let at = 0; at + window <= pcm.length && at < seconds * sampleRate; at += hop) {
    const pitch = detect(pcm.subarray(at, at + window), sampleRate);
    frames.push({ t: offset + (at + window / 2) / sampleRate, midi: pitch.hz ? toMidi(pitch.hz) : null, clarity: pitch.clarity });
  }
  return frames;
}
