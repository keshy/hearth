// Where people live, to the city and no closer. The list of cities comes with
// the app, so looking one up tells nobody anything.
import { countryName } from "./home.js";

const plain = (s) => String(s || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// Spellings differ mostly in doubled letters: Karaikudi, Karaikkudi.
const key = (s) => plain(s).replace(/(.)\1+/gu, "$1");

// Madurai's neighbour is written Kāraikkudi in the list, but nobody writes it so.
const everyday = (name, country) => (country === "VN" ? name : name.normalize("NFD").replace(/[\u0304\u0323\u0331]/g, "").normalize("NFC"));

let book;
export async function cities() {
  if (book) return book;
  const { CITIES, OLD_NAMES } = await import("../vendor/world/cities.js"), old = Object.fromEntries(Object.entries(OLD_NAMES).map(([a, b]) => [key(a), key(b)]));
  const list = CITIES.split("\n").map((l) => { const [name, country, lat, lng, region] = l.split("|"), city = everyday(name, country); return { city, country, lat: Number(lat), lng: Number(lng), region: region || "", key: key(city) }; });
  const lands = new Map([...new Set(list.map((c) => c.country))].map((c) => [c, [key(countryName(c)), c.toLowerCase(), ...({ US: ["usa", "america"], GB: ["uk", "england", "britain", "scotland", "wales"], AE: ["uae", "emirates"] }[c] || [])]]));
  return (book = { list, lands, old });
}

const fits = (b, c, rest) => !rest || b.lands.get(c.country).some((n) => n.startsWith(rest) || rest.startsWith(`${n} `)) || (c.region && key(c.region).startsWith(rest));

// search offers cities for what's typed so far, "madu" or "Fremont, Cal".
export function search(b, text, most = 6) {
  const [head, ...tail] = String(text).split(","), said = plain(head), q = key(head), rest = key(tail.join(" "));
  if (q.length < 2) return [];
  const was = b.old[q], hit = (c) => (c.key === was || (c.key === q && plain(c.city) === said) ? 0 : c.key.startsWith(q) ? 1 : c.key.includes(` ${q}`) ? 2 : 9);
  return b.list.map((c, i) => [hit(c), i, c]).filter(([h, , c]) => h < 9 && fits(b, c, rest)).sort((x, y) => x[0] - y[0] || x[1] - y[1]).slice(0, most).map(([, , c]) => c);
}

// guess reads a place someone wrote freely ("Karaikudi, Tamil Nadu"), or null.
export function guess(b, text) {
  const bits = String(text || "").split(/[,/;()]| near /i).map(key).filter(Boolean);
  for (const [i, bit] of bits.entries()) {
    const name = b.old[bit] || bit, same = b.list.filter((c) => c.key === name), rest = bits.filter((_, j) => j !== i);
    const found = same.find((c) => rest.some((r) => fits(b, c, r))) || (same.length && (rest.length === 0 || i === 0) ? same[0] : null);
    if (found) return found;
  }
  return null;
}
export const asHome = (c) => ({ city: c.city, country: c.country, lat: c.lat, lng: c.lng });

// whereIs is the city to show someone at: where they live or lived, else
// where they're from if that can be made out. from says it's the latter.
export function whereIs(b, p) {
  if (p.home?.city) {
    if (Number.isFinite(p.home.lat)) return { ...p.home, from: false };
    const c = guess(b, `${p.home.city}, ${countryName(p.home.country)}`);
    return c && c.country === p.home.country ? { ...asHome(c), from: false } : null;
  }
  const c = p.place && guess(b, p.place);
  return c ? { ...asHome(c), from: true } : null;
}
