// C# enums become frozen objects of name → index, in declaration order, so values can index
// arrays and be stored in JSON exactly like the C# ints.

export function makeEnum(...names) {
  const e = {};
  names.forEach((n, i) => { e[n] = i; });
  Object.defineProperty(e, "names", { value: Object.freeze(names.slice()), enumerable: false });
  return Object.freeze(e);
}

/** Enum value → its name (C# ToString()). */
export function nameOf(e, value) {
  return e.names[value] ?? String(value);
}

/** "SquareCut" → "Square Cut", "LeftArmOrthodox" → "Left Arm Orthodox". */
export function pretty(e, value) {
  return nameOf(e, value).replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2");
}

/** All values of an enum, in order (C# Enum.GetValues). */
export function values(e) {
  return e.names.map((_, i) => i);
}
