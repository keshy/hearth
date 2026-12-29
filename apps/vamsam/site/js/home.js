// Where someone lives or lived: {city, country, lat, lng}. country is its
// two-letter code, and lat and lng are the city's own, never an address. The
// server runs this file too (see api.js).

let names;
export function countryName(code) {
  try { return (names ||= new Intl.DisplayNames(["en"], { type: "region" })).of(code) || code; } catch { return code || ""; }
}
export const placeText = (h) => (h ? [h.city, countryName(h.country)].filter(Boolean).join(", ") : "");

// cleanHome checks a home from outside (the API, a model), or gives null.
export function cleanHome(h) {
  const city = String(h?.city || "").replace(/\s+/g, " ").trim().slice(0, 80), country = String(h?.country || "").trim().toUpperCase();
  if (!city || !/^[A-Z]{2}$/.test(country)) return null;
  const near = (v, most) => (typeof v === "number" && Math.abs(v) <= most ? Math.round(v * 100) / 100 : undefined), lat = near(h.lat, 90), lng = near(h.lng, 180);
  return { city, country, ...(lat !== undefined && lng !== undefined && { lat, lng }) };
}
