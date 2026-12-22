// Map labels: famous places and neighbourhood names around the city, like
// the labels on a map app. Wikidata ranks places by how many Wikipedias
// write about them, so the best-known come first.

export const WIKIDATA = "https://query.wikidata.org/sparql";

export function placesQuery(lat, lng, radiusKm = 8) {
  return `SELECT ?item ?itemLabel ?itemDescription ?loc ?links WHERE {
  SERVICE wikibase:around { ?item wdt:P625 ?loc . bd:serviceParam wikibase:center "Point(${lng.toFixed(5)} ${lat.toFixed(5)})"^^geo:wktLiteral . bd:serviceParam wikibase:radius "${radiusKm}" . }
  ?item wikibase:sitelinks ?links . FILTER(?links >= 6)
  FILTER NOT EXISTS { ?item wdt:P585 [] } FILTER NOT EXISTS { ?item wdt:P582 [] }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
} ORDER BY DESC(?links) LIMIT 400`;
}

export function placesURL(lat, lng, radiusKm) {
  return `${WIKIDATA}?format=json&query=${encodeURIComponent(placesQuery(lat, lng, radiusKm))}`;
}

const AREA = /^((large |historic |affluent |residential |upscale |commercial )?(neighbou?rhood|district|quarter|arrondissement|borough|commune|suburb|ward|locality|census-designated place|unincorporated community|human settlement|barrio|bairro|area))\b/i;
const NOT_A_PLACE = /^(capital|city|town|village|municipality|metropolis|state|region|country|province|county|prefecture|administrative|human settlement)\b|most populous|\b(language|company|organi[sz]ation|agency|government|republic|empire|kingdom|dynasty|party|club|team|festival|tournament|award|newspaper|magazine|band|brand|fashion house|manufacturer|society|academy of|institute of|research|parliament|lower house|upper house|ministry|court|council|metro system|transit system|transport system|bus|railway line|line of|diocese|archdiocese|film|novel|painting|statue of a|sculpture by|artwork)\b/i;
const ICONS = [
  [/\b(museum|gallery)\b/i, "🏛️"],
  [/\b(cathedral|church|basilica|chapel|abbey)\b/i, "⛪"],
  [/\b(mosque|masjid)\b/i, "🕌"],
  [/\b(temple|shrine|pagoda|gurdwara|mandir)\b/i, "🛕"],
  [/\bbridge\b/i, "🌉"],
  [/\b(tower|skyscraper|lighthouse)\b/i, "🗼"],
  [/\b(stadium|arena|ballpark|racecourse)\b/i, "🏟️"],
  [/\b(palace|castle|fort|fortress|citadel)\b/i, "🏰"],
  [/\b(park|garden|gardens|forest|zoo)\b/i, "🌳"],
  [/\b(beach|bay|harbou?r|pier|marina|island|isle)\b/i, "🏖️"],
  [/\b(river|lake|canal|lagoon)\b/i, "🌊"],
  [/\b(hill|mountain|peak|volcano)\b/i, "⛰️"],
  [/\b(station|airport|terminal)\b/i, "🚉"],
  [/\b(university|college|school)\b/i, "🎓"],
  [/\b(opera|theat(er|re)|concert hall)\b/i, "🎭"],
  [/\b(square|plaza|piazza|place)\b/i, "⛲"],
  [/\b(monument|memorial|arch|obelisk|statue|mausoleum|tomb|pyramid|cemetery)\b/i, "🗿"],
  [/\b(street|avenue|boulevard|road)\b/i, "🛣️"],
  [/\b(market|mall|shopping)\b/i, "🛍️"],
];

// parsePlaces turns Wikidata results into landmarks and areas (most famous
// first), dropping organisations, events and the city itself.
export function parsePlaces(res, { maxLandmarks = 120, maxAreas = 60 } = {}) {
  const landmarks = [];
  const areas = [];
  const seen = new Set();
  for (const b of res?.results?.bindings || []) {
    const name = b.itemLabel?.value || "";
    const desc = b.itemDescription?.value || "";
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.loc?.value || "");
    if (!m || !name || /^Q\d+$/.test(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    const place = { name, lat: Number(m[2]), lng: Number(m[1]), fame: Number(b.links?.value || 0), about: desc };
    if (AREA.test(desc)) {
      seen.add(key);
      areas.push(place);
      continue;
    }
    if (NOT_A_PLACE.test(desc)) continue;
    const icon = ICONS.find(([re]) => re.test(desc));
    if (!icon) continue;
    seen.add(key);
    landmarks.push({ ...place, icon: icon[1] });
  }
  return { landmarks: landmarks.slice(0, maxLandmarks), areas: areas.slice(0, maxAreas) };
}

// overName picks the most local useful name from a Nominatim reverse result.
export function overName(res) {
  const a = res?.address || {};
  const near = a.neighbourhood || a.quarter || a.suburb || a.city_district || a.borough || a.park || a.water || a.bay;
  const town = a.city || a.town || a.village || a.municipality || a.county;
  return [near, town].filter(Boolean).filter((v, i, all) => all.indexOf(v) === i).join(", ");
}
