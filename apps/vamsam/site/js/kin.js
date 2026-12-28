// What one person is to another: "grandmother", "second cousin once removed",
// "brother-in-law". Empty if there's no telling.

const say = (p, f, m, n) => (p.sex === "f" ? f : p.sex === "m" ? m : n);
const great = (n) => (n > 3 ? `${n}× great-` : "great-".repeat(n));

// up maps every ancestor of a person (and themselves) to how far up they are.
function up(g, id) {
  const out = new Map([[id, 0]]);
  let row = [id];
  for (let n = 1; row.length; n++) {
    const next = [];
    for (const x of row) for (const p of g.get(x).parents) if (!out.has(p)) { out.set(p, n); next.push(p); }
    row = next;
  }
  return out;
}

const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth"];
const TIMES = ["", "once", "twice", "three times", "four times"];

function blood(g, me, other) {
  const A = up(g, me.id), B = up(g, other.id);
  let best = null;
  for (const [x, a] of A) {
    const b = B.get(x);
    if (b !== undefined && (!best || a + b < best.a + best.b)) best = { a, b };
  }
  if (!best) return null;
  const { a, b } = best;
  if (a === 0 && b === 0) return "you";
  if (b === 0) return a === 1 ? say(other, "mother", "father", "parent") : great(a - 2) + say(other, "grandmother", "grandfather", "grandparent");
  if (a === 0) return b === 1 ? say(other, "daughter", "son", "child") : great(b - 2) + say(other, "granddaughter", "grandson", "grandchild");
  if (a === 1 && b === 1) {
    const shared = me.parents.filter((x) => other.parents.includes(x)).length;
    return (shared === 1 && me.parents.length > 1 && other.parents.length > 1 ? "half-" : "") + say(other, "sister", "brother", "sibling");
  }
  if (b === 1) return great(a - 2) + say(other, "aunt", "uncle", "aunt or uncle");
  if (a === 1) return great(b - 2) + say(other, "niece", "nephew", "niece or nephew");
  const degree = Math.min(a, b) - 1, removed = Math.abs(a - b);
  const nth = ORDINAL[degree] || `${degree}th`;
  return `${nth} cousin${removed ? ` ${TIMES[removed] || `${removed} times`} removed` : ""}`;
}

const spouse = (p) => say(p, "wife", "husband", "partner");

export function kin(g, from, to) {
  const me = g.get(from), other = g.get(to);
  if (!me || !other) return "";
  const direct = blood(g, me, other);
  if (direct) return direct;
  if (me.partners.includes(other.id)) return spouse(other);
  // Married to someone I'm related to.
  for (const x of other.partners) {
    const r = blood(g, me, g.get(x));
    if (!r) continue;
    if (/^(son|daughter|child)$/.test(r)) return say(other, "daughter-in-law", "son-in-law", "child-in-law");
    if (/(sister|brother|sibling)$/.test(r)) return say(other, "sister-in-law", "brother-in-law", "sibling-in-law");
    if (/(aunt|uncle)$/.test(r)) return `${r.replace(/(aunt or uncle|aunt|uncle)$/, "")}${say(other, "aunt", "uncle", "aunt or uncle")} by marriage`;
    if (/^(mother|father|parent)$/.test(r)) return say(other, "stepmother", "stepfather", "step-parent");
    return `${r}’s ${spouse(other)}`;
  }
  // Related to someone I'm married to.
  for (const x of me.partners) {
    const s = g.get(x), r = blood(g, s, other);
    if (!r) continue;
    if (/^(mother|father|parent)$/.test(r) || /(sister|brother|sibling)$/.test(r)) return `${r.replace("half-", "")}-in-law`;
    if (/^(son|daughter|child)$/.test(r)) return `step${r}`;
    return `${spouse(s)}’s ${r}`;
  }
  return "";
}
