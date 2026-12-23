// Place search with suggestions as you type, from Photon (OpenStreetMap
// data, free, and built for type-ahead).

export const PHOTON = "https://photon.komoot.io/api/";

export function photonURL(q, near) {
  const params = new URLSearchParams({ q, limit: "7", lang: "en" });
  if (near) {
    params.set("lat", near.lat.toFixed(4));
    params.set("lon", near.lng.toFixed(4));
    params.set("location_bias_scale", "0.4");
  }
  return `${PHOTON}?${params}`;
}

function icon(p) {
  if (p.osm_key === "place") return "🏙️";
  if (p.osm_key === "tourism" || p.osm_key === "historic") return "🏛️";
  if (p.osm_key === "leisure" || p.osm_key === "natural") return "🌳";
  if (p.osm_key === "highway") return "🛣️";
  if (p.osm_key === "aeroway") return "✈️";
  if (p.osm_key === "railway") return "🚉";
  if (p.osm_key === "amenity" || p.osm_key === "shop") return "📍";
  return "📍";
}

// parsePhoton turns a Photon response into suggestions: a name, the place
// around it ("San Francisco, California, United States") and coordinates.
export function parsePhoton(res) {
  const out = [];
  const seen = new Set();
  for (const f of res?.features || []) {
    const p = f.properties || {};
    const [lng, lat] = f.geometry?.coordinates || [];
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || p.city;
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const detail = [p.city !== name ? p.city : null, p.state !== name ? p.state : null, p.country !== name ? p.country : null].filter(Boolean).join(", ");
    const key = `${name}|${detail}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, detail, lat, lng, country: p.country || "", icon: icon(p) });
  }
  return out;
}

// distanceKm is the great-circle distance between two points.
export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(h));
}
