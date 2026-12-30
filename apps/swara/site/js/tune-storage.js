import { load, remove, save } from "../lib/data.js";

// Store big scores in sections so they can exceed the per-value limit on Hearth.
// A new index only becomes visible once all of its sections have been written.
const PER_PART = 3000;
const partPrefix = (key) => `score-part-${key.slice(-18)}-`;
const partNames = (key, tune) => Array.isArray(tune?.parts) ? tune.parts.filter((part) => typeof part === "string" && part.startsWith(partPrefix(key))) : [];

export async function loadTune(key) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const tune = await load(key);
    if (!tune?.parts) return tune;
    const names = partNames(key, tune);
    if (!names.length || names.length !== tune.parts.length) throw new Error("Invalid tune sections.");
    const parts = await Promise.all(names.map((part) => load(part)));
    if (parts.every(Array.isArray)) return { ...tune, notes: parts.flat() };
    // A save from another tab may have replaced the sections we were reading.
  }
  throw new Error("Part of this tune is unavailable.");
}

export async function saveTune(key, { notes, ...info }) {
  const previous = await load(key);
  const parts = [];
  try {
    if (notes.length > PER_PART) {
      const batch = crypto.randomUUID().slice(0, 18);
      for (let start = 0; start < notes.length; start += PER_PART) {
        const part = `${partPrefix(key)}${batch}-${parts.length}`;
        await save(part, notes.slice(start, start + PER_PART));
        parts.push(part);
      }
    }
  } catch (error) {
    await Promise.allSettled(parts.map(remove));
    throw error;
  }
  await save(key, parts.length ? { ...info, parts } : { ...info, notes });
  await Promise.allSettled(partNames(key, previous).map(remove));
}
