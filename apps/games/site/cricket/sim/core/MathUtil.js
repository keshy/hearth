// Small numeric and object helpers shared by the sim (C# Math.Clamp, LINQ-ish bits, init objects).

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function clamp01(v) {
  return clamp(v, 0, 1);
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** C# (int)x: truncates toward zero. */
export function toInt(x) {
  return Math.trunc(x);
}

/** C# int / int. */
export function idiv(a, b) {
  return Math.trunc(a / b);
}

export function sum(list, f = (x) => x) {
  let s = 0;
  for (const x of list) s += f(x);
  return s;
}

/** Copies the defined keys of an init object onto target (C# object initializer semantics). */
export function assignInit(target, init) {
  if (!init) return target;
  for (const k of Object.keys(init)) {
    if (init[k] !== undefined) target[k] = init[k];
  }
  return target;
}

/** Accepts a Map or a plain object keyed by id and returns a Map. */
export function toMap(m) {
  if (m instanceof Map) return m;
  if (!m) return new Map();
  if (Array.isArray(m)) return new Map(m.map((x) => [x.id, x]));
  return new Map(Object.entries(m));
}

/** "{i:00}" formatting. */
export function pad2(n) {
  return String(n).padStart(2, "0");
}
