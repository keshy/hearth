// The eight places: what they're called, and the look of each that maps don't
// record (what the road is edged with, which trees grow there, the light).

const mix = (p, ...of) => ({ p, of });

// Tree entries: [sprite, share, shortest, tallest].
export const STYLE = {
  nordschleife: {
    spacing: 8.6, verge: 5.5, rails: "drops", kerbs: true, edge: "rail",
    trees: mix(0.86, ["spruce", 0.42, 13, 24], ["beech", 0.4, 11, 19], ["young", 0.18, 3, 8]), shrubs: mix(0.4, ["bush", 0.6, 1, 2.4], ["beech", 0.4, 5, 9]),
    meadow: mix(0.02, ["bush", 0.7, 1, 2.2], ["beech", 0.3, 8, 14]), town: mix(0.05, ["beech", 1, 6, 11]), bare: null,
    ground: { grass: "meadow", floor: "leaves", rock: "crag", bare: "dirt" }, tint: [0.92, 1.0, 0.8], line: { edge: "#e9e9e4", mid: null }, kerbCol: ["#c8262b", "#eeeeea"],
    grass: { tint: [0.42, 0.52, 0.2], dry: 0.15, amount: 1 }, facade: "hof",
  },
  monaco: {
    spacing: 9, verge: 3.6, rails: "all", kerbs: true, edge: "rail",
    trees: mix(0.8, ["olive", 0.6, 6, 11], ["palm", 0.4, 7, 12]), shrubs: mix(0.5, ["bush", 0.7, 1, 2.4], ["olive", 0.3, 4, 7]),
    meadow: mix(0.18, ["palm", 0.6, 7, 13], ["olive", 0.4, 5, 8]), town: mix(0.09, ["palm", 0.75, 7, 13], ["olive", 0.25, 5, 8]), bare: null,
    ground: { grass: "meadow", floor: "floor", rock: "rock", bare: "concrete" }, tint: [1, 0.98, 0.92], line: { edge: "#f2f0ea", mid: null }, kerbCol: ["#d0202a", "#f4f2ec"], paved: true,
    grass: { tint: [0.4, 0.5, 0.2], dry: 0.2, amount: 0.25 }, facade: "riviera",
  },
  stelvio: {
    spacing: 9, verge: 3, rails: "drops", kerbs: false, edge: "stone",
    trees: mix(0.4, ["spruce", 0.6, 7, 15], ["young", 0.4, 2, 6]), shrubs: mix(0.25, ["bush", 1, 0.5, 1.4]), meadow: mix(0.012, ["bush", 1, 0.4, 1]), town: null, bare: null,
    ground: { grass: "meadow", floor: "floor", rock: "crag", bare: "dirt" }, tint: [0.95, 0.98, 0.82], line: { edge: "#ece9e0", mid: "dash", midCol: "#ece9e0" },
    grass: { tint: [0.45, 0.47, 0.2], dry: 0.35, amount: 0.8 }, facade: "alpine", snowline: 2850,
  },
  bigsur: {
    spacing: 9.5, verge: 4.5, rails: "drops", kerbs: false, edge: "rail",
    trees: mix(0.75, ["olive", 0.65, 6, 13], ["spruce", 0.35, 12, 24]), shrubs: mix(0.45, ["bush", 0.65, 0.8, 2.2], ["scrub", 0.35, 0.8, 2]), meadow: mix(0.05, ["scrub", 0.6, 0.6, 1.6], ["bush", 0.4, 0.8, 2]), town: mix(0.05, ["olive", 1, 5, 9]), bare: null,
    ground: { grass: "grass", floor: "floor", rock: "rock", bare: "desert" }, tint: [1, 0.96, 0.8], line: { edge: "#eeece4", mid: "double", midCol: "#e0a526" },
    grass: { tint: [0.6, 0.52, 0.25], dry: 0.75, amount: 0.9 }, arch: true, facade: "cabin",
  },
  jais: {
    spacing: 13, verge: 4, rails: "drops", kerbs: false, edge: "rail", dry: true, steep: 0.8,
    trees: mix(0.2, ["olive", 1, 2.5, 4.5]), shrubs: mix(0.1, ["scrub", 1, 0.5, 1.3]), meadow: mix(0.06, ["scrub", 1, 0.4, 1.2]), town: null, bare: mix(0.018, ["scrub", 0.85, 0.4, 1.3], ["olive", 0.15, 2, 3.6]),
    ground: { grass: "desert", floor: "desert", rock: "cliff", bare: "desert" }, tint: [1.0, 0.93, 0.84], line: { edge: "#f0e9d8", mid: "dash", midCol: "#f0e9d8", edgeL: "#e6b02c" },
    grass: null, facade: "desert",
  },
  haruna: {
    spacing: 7.6, verge: 2.6, rails: "drops", kerbs: false, edge: "rail",
    trees: mix(0.88, ["spruce", 0.52, 13, 25], ["beech", 0.33, 8, 15], ["young", 0.15, 3, 8]), shrubs: mix(0.5, ["bush", 1, 1, 2.6]), meadow: mix(0.05, ["bush", 0.7, 1, 2.2], ["beech", 0.3, 6, 11]), town: mix(0.05, ["beech", 1, 5, 9]), bare: null,
    ground: { grass: "meadow", floor: "leaves", rock: "crag", bare: "dirt" }, tint: [0.9, 1, 0.82], line: { edge: "#e8e8e6", mid: "solid", midCol: "#e8912a" },
    grass: { tint: [0.36, 0.46, 0.2], dry: 0.2, amount: 1 }, facade: "cabin", night: true,
  },
  lofoten: {
    spacing: 11, verge: 4, rails: "drops", kerbs: false, edge: "rail", winter: true, steep: 0.9,
    trees: mix(0.22, ["snowfir", 1, 3, 8]), shrubs: mix(0.04, ["snowfir", 1, 2, 5]), meadow: mix(0.006, ["snowfir", 1, 2, 6]), town: mix(0.012, ["snowfir", 1, 3, 7]), bare: null,
    ground: { grass: "snow", floor: "snow", rock: "crag", bare: "snow" }, tint: [0.93, 0.97, 1.05], line: { edge: "#e8ecef", mid: "dash", midCol: "#d9a62b" },
    grass: null, facade: "rorbu",
  },
  kolli: {
    spacing: 7.8, verge: 2.4, rails: "drops", kerbs: false, edge: "stone",
    trees: mix(0.88, ["tropic", 0.42, 9, 18], ["beech", 0.3, 7, 14], ["olive", 0.28, 6, 11]), shrubs: mix(0.6, ["bush", 0.6, 1, 3], ["tropic", 0.4, 4, 8]), meadow: mix(0.12, ["palm", 0.3, 8, 14], ["bush", 0.7, 1, 2.4]), town: null, bare: mix(0.05, ["scrub", 1, 0.8, 2]),
    ground: { grass: "grass", floor: "floor", rock: "crag", bare: "laterite" }, tint: [0.9, 1, 0.74], line: { edge: "#e9e7dc", mid: "dash", midCol: "#e9e7dc" },
    grass: { tint: [0.36, 0.5, 0.16], dry: 0.15, amount: 1 }, facade: "desert",
  },
};

// The light, for each sky: sun (colour × strength), exposure, and how thick
// the air is (metres for things to half fade).
export const LIGHT = {
  nordschleife: { sun: [1, 0.95, 0.86], power: 4.2, sky: 1.0, exposure: 0.62, haze: 5200 },
  monaco: { sun: [1, 0.95, 0.85], power: 4.6, sky: 1.6, exposure: 0.6, haze: 9000 },
  stelvio: { sun: [1, 0.84, 0.62], power: 4.4, sky: 1.7, exposure: 0.72, haze: 12000 },
  bigsur: { sun: [1, 0.6, 0.34], power: 4.6, sky: 0.8, exposure: 0.62, haze: 6500, el: 8 },
  jais: { sun: [1, 0.85, 0.66], power: 5.2, sky: 1.15, exposure: 0.66, haze: 9000 },
  haruna: { sun: [0.62, 0.55, 0.85], power: 0.35, sky: 0.17, exposure: 0.95, haze: 2600, el: 24, dark: true },
  lofoten: { sun: [1, 0.66, 0.42], power: 3.2, sky: 0.7, exposure: 0.62, haze: 7000, el: 7 },
  kolli: { sun: [1, 0.97, 0.9], power: 0.9, sky: 0.85, exposure: 0.62, haze: 900 },
};

export const PLACES = [
  { id: "nordschleife", name: "Nürburgring Nordschleife", place: "Eifel, Germany", flag: "🇩🇪", when: "Summer morning", laps: 1, blurb: "The Green Hell: 20.8 km of forest, crests and blind bends, with every section where it really is.", surface: "Race asphalt" },
  { id: "monaco", name: "Circuit de Monaco", place: "Monte Carlo", flag: "🇲🇨", when: "Clear afternoon", laps: 3, blurb: "Sainte Dévote, Casino Square, the hairpin and the tunnel, barriers a hand's width away.", surface: "Street circuit" },
  { id: "stelvio", name: "Passo dello Stelvio", place: "South Tyrol, Italy", flag: "🇮🇹", when: "Early evening", blurb: "Up the highest paved pass in the Eastern Alps, one stacked hairpin after another.", surface: "Alpine road" },
  { id: "bigsur", name: "Big Sur", place: "California, USA", flag: "🇺🇸", when: "Sunset", blurb: "Highway 1 on the cliffs above the Pacific, over Rocky Creek and Bixby bridges.", surface: "Coastal highway" },
  { id: "jais", name: "Jebel Jais", place: "Ras Al Khaimah, UAE", flag: "🇦🇪", when: "Low desert sun", blurb: "Perfect wide tarmac climbing the UAE's highest mountain through bare rock.", surface: "Mountain highway" },
  { id: "haruna", name: "Mount Haruna", place: "Gunma, Japan", flag: "🇯🇵", when: "Nightfall", blurb: "The downhill touge from the crater lake through the cedars. Headlights on.", surface: "Touge" },
  { id: "lofoten", name: "Lofoten", place: "Reine, Norway", flag: "🇳🇴", when: "Arctic winter sun", blurb: "Island to island under the peaks in deep winter, past red cabins and over arched bridges.", surface: "Cold, snow beside the road" },
  { id: "kolli", name: "Kolli Hills", place: "Tamil Nadu, India", flag: "🇮🇳", when: "Misty morning", blurb: "The ghat road of hairpins up through dripping forest and cloud.", surface: "Damp ghat road" },
];
export const PLACE = Object.fromEntries(PLACES.map((p) => [p.id, p]));
