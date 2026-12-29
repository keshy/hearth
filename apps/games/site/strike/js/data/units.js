// Who fights. The counter-terrorist side is a real special forces unit from
// the country you pick; the other side is one of a few made-up insurgent
// groups. uniform/gear are the colours the soldier model is dressed in.

export const COUNTRIES = [
  { id: "us", name: "United States", flag: "🇺🇸", units: [
    { id: "seals", name: "Navy SEALs", short: "SEAL", uniform: "#7d7a5c", gear: "#4b4a36", voice: "en-US" },
    { id: "delta", name: "Delta Force", short: "Delta", uniform: "#6b6450", gear: "#3a3a30", voice: "en-US" },
    { id: "fbi", name: "FBI Hostage Rescue Team", short: "FBI HRT", uniform: "#2c3442", gear: "#1d2330", voice: "en-US" },
  ] },
  { id: "uk", name: "United Kingdom", flag: "🇬🇧", units: [
    { id: "sas", name: "Special Air Service", short: "SAS", uniform: "#23262a", gear: "#15171a", voice: "en-GB" },
    { id: "sbs", name: "Special Boat Service", short: "SBS", uniform: "#3c4a3e", gear: "#262f28", voice: "en-GB" },
  ] },
  { id: "in", name: "India", flag: "🇮🇳", units: [
    { id: "nsg", name: "NSG Black Cats", short: "NSG", uniform: "#1c1c1e", gear: "#0f0f10", voice: "en-IN" },
    { id: "marcos", name: "MARCOS", short: "MARCOS", uniform: "#4a5240", gear: "#30352a", voice: "en-IN" },
    { id: "parasf", name: "Para Special Forces", short: "Para SF", uniform: "#5a5a3c", gear: "#3a3a26", voice: "en-IN" },
  ] },
  { id: "fr", name: "France", flag: "🇫🇷", units: [
    { id: "gign", name: "GIGN", short: "GIGN", uniform: "#1f2a3d", gear: "#141c2a", voice: "fr-FR" },
    { id: "raid", name: "RAID", short: "RAID", uniform: "#262a33", gear: "#181b21", voice: "fr-FR" },
  ] },
  { id: "de", name: "Germany", flag: "🇩🇪", units: [
    { id: "gsg9", name: "GSG 9", short: "GSG 9", uniform: "#3b4636", gear: "#252c22", voice: "de-DE" },
    { id: "ksk", name: "KSK", short: "KSK", uniform: "#5c5e44", gear: "#3b3c2c", voice: "de-DE" },
  ] },
  { id: "ru", name: "Russia", flag: "🇷🇺", units: [
    { id: "alpha", name: "Spetsnaz Alpha Group", short: "Alpha", uniform: "#4d5543", gear: "#2f3429", voice: "ru-RU" },
  ] },
  { id: "il", name: "Israel", flag: "🇮🇱", units: [
    { id: "matkal", name: "Sayeret Matkal", short: "Matkal", uniform: "#5b5d42", gear: "#3a3b2a", voice: "he-IL" },
  ] },
  { id: "au", name: "Australia", flag: "🇦🇺", units: [
    { id: "sasr", name: "Special Air Service Regiment", short: "SASR", uniform: "#80745a", gear: "#4f4838", voice: "en-AU" },
  ] },
  { id: "ca", name: "Canada", flag: "🇨🇦", units: [
    { id: "jtf2", name: "JTF2", short: "JTF2", uniform: "#4c5741", gear: "#30382a", voice: "en-CA" },
  ] },
  { id: "jp", name: "Japan", flag: "🇯🇵", units: [
    { id: "sat", name: "Special Assault Team", short: "SAT", uniform: "#252d3d", gear: "#161c28", voice: "ja-JP" },
  ] },
  { id: "kr", name: "South Korea", flag: "🇰🇷", units: [
    { id: "707", name: "707th Special Mission Group", short: "707th", uniform: "#232323", gear: "#141414", voice: "ko-KR" },
  ] },
  { id: "br", name: "Brazil", flag: "🇧🇷", units: [
    { id: "bope", name: "BOPE", short: "BOPE", uniform: "#1e1e1e", gear: "#111111", voice: "pt-BR" },
  ] },
  { id: "pl", name: "Poland", flag: "🇵🇱", units: [
    { id: "grom", name: "JW GROM", short: "GROM", uniform: "#6d6a50", gear: "#45432f", voice: "pl-PL" },
  ] },
  { id: "it", name: "Italy", flag: "🇮🇹", units: [
    { id: "gis", name: "GIS", short: "GIS", uniform: "#232b3a", gear: "#151a24", voice: "it-IT" },
  ] },
  { id: "es", name: "Spain", flag: "🇪🇸", units: [
    { id: "geo", name: "GEO", short: "GEO", uniform: "#22252c", gear: "#15171c", voice: "es-ES" },
  ] },
];

export const FACTIONS = [
  { id: "vipers", name: "Red Viper Cell", short: "Vipers", uniform: "#8a7a5c", gear: "#5a3a2a", scarf: "#8b1e1e" },
  { id: "tide", name: "Black Tide Militia", short: "Black Tide", uniform: "#2a2a2a", gear: "#1a1a1a", scarf: "#3a3a3a" },
  { id: "wolves", name: "Desert Wolves", short: "Wolves", uniform: "#a08f6a", gear: "#6b5a3e", scarf: "#c2b280" },
  { id: "front", name: "Northern Front", short: "Front", uniform: "#7a7d80", gear: "#4a4c4e", scarf: "#d8d8d8" },
];

export function unitById(id) {
  for (const c of COUNTRIES) for (const u of c.units) if (u.id === id) return { ...u, country: c };
  return { ...COUNTRIES[0].units[0], country: COUNTRIES[0] };
}

export const factionById = (id) => FACTIONS.find((f) => f.id === id) || FACTIONS[0];
