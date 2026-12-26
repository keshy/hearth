// The maps, painted onto a grid of 2 m cells that starts as solid wall.
// Each paint is [x, y, width, height, cell]; x runs east, y runs south.
//
//   .  open ground          r  indoors (a ceiling over it)
//   #  tall wall            W  inside wall, ceiling height
//   =  low wall (1 m)       w  wall with a window
//   c  crate (1.1 m)        C  stacked crates or container (2.4 m)
//   o  barrel
//   1-6  raised floor, 0.4 m a step (so 1 2 3 is a staircase)
//   A B  bomb site          a b  bomb site, indoors
//   T  terrorist spawn      U  counter-terrorist spawn
//   H  hostage              h  hostage, indoors
//   R  hostage rescue zone
//   t  tree                 ,  shallow stream (you can wade through)
//   m  hospital bed         ~  open sea: nobody can go there, bullets can
// Crates, barrels and beds surrounded by indoor cells get the ceiling too.

//
// These are the small layouts, for a few a side. The full-size ones are in
// maps-big.js; mapById(id, "big") puts the two together.

import { BIG } from "./maps-big.js";

export const CELL = 2;

export const THEMES = {
  day: { name: "Day", sky: "kloofendal_48d_partly_cloudy_puresky", sun: [0.55, 0.75, 0.35], sunColor: "#fff3df", sunPower: 3.2, ambient: 0.95, exposure: 1.0, fog: "#c9d3dc", fogFar: 260 },
  dusk: { name: "Dusk", sky: "venice_sunset", sun: [-0.8, 0.22, 0.3], sunColor: "#ffb070", sunPower: 2.4, ambient: 0.75, exposure: 0.95, fog: "#c29a7e", fogFar: 220 },
  night: { name: "Night", sky: "dikhololo_night", sun: [0.3, 0.6, -0.5], sunColor: "#8fa6d6", sunPower: 0.7, ambient: 0.5, exposure: 1.6, fog: "#0d1320", fogFar: 150, lamps: true },
  snow: { name: "Snow", sky: "snowy_field", sun: [0.4, 0.55, 0.6], sunColor: "#eef4ff", sunPower: 2.2, ambient: 0.9, exposure: 0.95, fog: "#dfe6ee", fogFar: 140, snow: true },
  storm: { name: "Storm", sky: "kloofendal_overcast_puresky", sun: [0.35, 0.8, 0.25], sunColor: "#c9d6e2", sunPower: 1.3, ambient: 0.9, exposure: 0.9, fog: "#8b98a2", fogFar: 130, rain: true },
  blackout: { name: "Blackout", sky: "dikhololo_night", sun: [0.3, 0.6, -0.5], sunColor: "#8fa6d6", sunPower: 0.6, ambient: 0.6, exposure: 1.8, fog: "#0d1018", fogFar: 150, lamps: true, lampColor: "#ff5a3c" },
};

export const MAPS = [
  {
    id: "sandstorm",
    name: "Sandstorm",
    mode: "bomb",
    blurb: "A sun-baked desert town. Terrorists push long, mid or the tunnels to plant at A or B.",
    themes: ["day", "dusk", "night"],
    look: { wall: "sandstone_blocks_08", ground: "coast_sand_01", floor: "cobblestone_floor_001", inside: "worn_planks", crate: "wood_planks_grey", trim: "plastered_wall_04", snowGround: "snow_02" },
    w: 40, h: 36,
    paint: [
      // CT spawn and the ways to the sites
      [15, 1, 10, 5, "U"], [10, 2, 5, 3, "."], [25, 2, 4, 3, "."],
      // B site
      [2, 1, 9, 9, "B"], [4, 3, 1, 1, "C"], [5, 3, 1, 1, "c"], [8, 6, 2, 1, "c"], [3, 7, 1, 1, "o"], [9, 2, 1, 1, "o"],
      // A site, with the catwalk dropping in from short
      [29, 1, 9, 9, "A"], [31, 3, 2, 1, "C"], [35, 6, 1, 1, "c"], [30, 7, 1, 1, "c"], [33, 8, 2, 1, "="],
      [29, 10, 3, 2, "."], [28, 10, 1, 1, "2"], [28, 11, 1, 1, "1"],
      // Mid, from CT spawn down to the terrorists, with the mid doors
      [18, 6, 4, 21, "."], [18, 13, 1, 1, "#"], [21, 13, 1, 1, "#"], [20, 21, 1, 1, "c"], [18, 8, 1, 1, "o"],
      // Short A: stairs up from mid onto the catwalk
      [22, 15, 1, 2, "1"], [23, 15, 1, 2, "2"], [24, 15, 1, 2, "3"], [25, 10, 3, 7, "3"], [26, 9, 2, 1, "3"],
      // Long A, with the long doors
      [34, 10, 4, 17, "."], [34, 20, 4, 1, "#"], [35, 20, 2, 1, "."], [36, 14, 1, 1, "C"], [34, 24, 1, 1, "c"],
      [24, 25, 10, 3, "."], [28, 26, 1, 1, "c"], [31, 25, 1, 1, "o"],
      // T spawn
      [13, 28, 14, 6, "T"], [18, 27, 4, 1, "."], [24, 27, 3, 1, "."], [16, 30, 1, 1, "c"], [22, 31, 2, 1, "C"], [14, 33, 1, 1, "o"],
      // The B tunnels: lower, the long climb and upper, out into B
      [4, 29, 9, 3, "r"], [3, 14, 3, 16, "r"], [3, 12, 3, 2, "r"], [3, 10, 3, 2, "."], [4, 22, 1, 1, "o"],
      // Lower mid to the tunnels
      [6, 17, 12, 2, "."], [10, 17, 1, 1, "c"],
    ],
  },
  {
    id: "embassy",
    name: "Embassy",
    mode: "hostage",
    blurb: "Terrorists hold four hostages in an embassy. Counter-terrorists storm in and lead them out to the rescue zones.",
    people: ["office_woman", "office_man", "casual_woman", "casual_man"],
    themes: ["night", "day", "dusk"],
    look: { wall: "red_brick_03", ground: "asphalt_02", floor: "concrete_floor_worn_001", inside: "worn_planks", crate: "wood_planks_grey", trim: "beige_wall_001", snowGround: "snow_02" },
    w: 40, h: 32,
    paint: [
      // The terrorists' back garden
      [2, 1, 12, 3, "."], [14, 1, 12, 3, "T"], [26, 1, 12, 3, "."], [8, 2, 1, 1, "c"], [31, 2, 1, 1, "C"],
      // Side alleys round the building
      [1, 4, 1, 14, "."], [38, 4, 1, 14, "."], [2, 4, 36, 1, "."],
      // The embassy: offices either side, the great hall in the middle
      [3, 6, 34, 11, "r"],
      [13, 6, 1, 11, "W"], [13, 11, 1, 1, "r"], [26, 6, 1, 11, "W"], [26, 11, 1, 1, "r"],
      [3, 10, 10, 1, "W"], [7, 10, 1, 1, "r"], [27, 10, 10, 1, "W"], [32, 10, 1, 1, "r"],
      [16, 8, 1, 1, "W"], [23, 8, 1, 1, "W"], [16, 14, 1, 1, "W"], [23, 14, 1, 1, "W"],
      [5, 13, 2, 1, "c"], [9, 7, 1, 1, "c"], [30, 13, 1, 2, "c"], [34, 7, 1, 1, "c"], [19, 11, 2, 1, "c"],
      // Doors: back, front, sides; windows on the front
      [7, 5, 1, 1, "r"], [32, 5, 1, 1, "r"], [19, 5, 2, 1, "r"],
      [19, 17, 2, 1, "r"], [8, 17, 2, 1, "w"], [30, 17, 2, 1, "w"], [2, 12, 1, 1, "r"], [37, 12, 1, 1, "r"],
      // Hostages
      [5, 7, 1, 1, "h"], [10, 12, 1, 1, "h"], [34, 12, 1, 1, "h"], [29, 7, 1, 1, "h"],
      // The courtyard: parked cars, a fountain
      [1, 18, 38, 8, "."], [6, 21, 2, 1, "C"], [30, 22, 2, 1, "C"], [19, 20, 2, 2, "="], [12, 24, 1, 1, "o"], [26, 19, 1, 1, "c"],
      // CT staging and the rescue zones
      [1, 26, 38, 5, "."], [14, 27, 12, 4, "U"], [2, 27, 5, 3, "R"], [33, 27, 5, 3, "R"], [10, 26, 1, 1, "="], [29, 26, 1, 1, "="],
    ],
  },
  {
    id: "harbor",
    name: "Harbor",
    mode: "both",
    blurb: "A container port at the water. Plant at the dock or in the warehouse, or rescue the hostages held inside.",
    people: ["worker_man", "worker_woman", "office_man", "casual_man"],
    themes: ["dusk", "day", "night", "snow"],
    look: { wall: "corrugated_iron_02", ground: "asphalt_02", floor: "concrete_floor_worn_001", inside: "concrete_floor_worn_001", crate: "painted_metal_shutter", trim: "rusty_metal_02", snowGround: "snow_02" },
    w: 44, h: 36,
    paint: [
      [1, 1, 42, 34, "."],
      // CT spawn, north, with the rescue zone beside it
      [18, 1, 8, 4, "U"], [27, 1, 5, 3, "R"], [12, 1, 5, 3, "R"],
      // T spawn, south
      [17, 31, 10, 4, "T"], [15, 30, 1, 1, "c"], [28, 32, 1, 1, "C"],
      // The warehouse, west, with bomb site B and the hostages inside
      [2, 10, 16, 14, "#"], [3, 11, 14, 12, "r"], [4, 12, 6, 5, "b"],
      [17, 14, 1, 2, "r"], [8, 23, 2, 1, "r"], [8, 10, 1, 1, "r"], [11, 10, 2, 1, "w"],
      [12, 14, 1, 4, "W"], [12, 16, 1, 1, "r"], [5, 19, 3, 1, "c"], [7, 14, 1, 1, "c"], [14, 12, 1, 1, "C"],
      [14, 20, 1, 1, "h"], [11, 21, 1, 1, "h"],
      // Bomb site A on the east dock
      [30, 8, 10, 8, "A"], [32, 10, 2, 1, "C"], [36, 13, 1, 2, "C"], [34, 9, 1, 1, "c"],
      // The ship's deck, up the gangway
      [41, 5, 2, 16, "3"], [39, 12, 1, 2, "1"], [40, 12, 1, 2, "2"],
      // The container yard
      [20, 9, 2, 4, "#"], [24, 12, 3, 1, "C"], [20, 18, 4, 1, "C"], [26, 20, 2, 3, "#"], [22, 24, 1, 3, "C"],
      [30, 22, 3, 1, "C"], [34, 26, 2, 2, "#"], [12, 27, 3, 1, "C"], [5, 27, 2, 2, "#"], [38, 30, 2, 1, "C"],
      [29, 4, 2, 1, "C"], [8, 5, 3, 1, "C"], [36, 19, 1, 1, "o"], [24, 28, 1, 1, "o"], [16, 6, 1, 1, "c"],
    ],
  },
  {
    id: "jungle",
    name: "Jungle",
    mode: "both",
    blurb: "A lost temple in the rainforest. Plant at the ruins or in the radio hut, or free the prisoners from the bamboo huts across the stream.",
    people: ["casual_man", "doctor_woman", "casual_woman", "doctor_man"],
    themes: ["day", "storm", "dusk", "night"],
    look: {
      wall: "mossy_rock", ground: "forrest_ground_01", floor: "forest_ground_04", inside: "worn_planks", crate: "wood_planks_grey", trim: "bamboo_wall", snowGround: "snow_02",
      stack: "mossy_stone_wall", low: "mossy_stone_wall", step: "mossy_stone_wall", roof: "thatch_roof_angled", ceiling: "bamboo_wall", far: "#3c4a2a", tint: { ground: "#9fb574" }, jungle: true, lamp: "#ffb060",
    },
    w: 44, h: 36,
    paint: [
      // The landing zone in the north: CT spawn between two rescue zones
      [17, 1, 10, 4, "U"], [12, 1, 5, 4, "R"], [27, 1, 5, 4, "R"],
      // The river valley down the middle
      [20, 5, 5, 25, "."],
      // The temple ruins, west: bomb site A under a stone terrace
      [3, 5, 12, 10, "."], [4, 8, 8, 6, "A"], [6, 5, 1, 2, "1"], [5, 5, 1, 2, "2"], [3, 5, 2, 2, "3"],
      [5, 9, 1, 1, "C"], [10, 9, 1, 1, "C"], [7, 11, 2, 1, "="], [5, 13, 1, 1, "W"], [10, 13, 1, 1, "W"], [8, 8, 1, 1, "c"],
      // The radio camp, east: bomb site B in the hut
      [29, 5, 12, 10, "."], [31, 6, 8, 7, "W"], [32, 7, 6, 5, "b"], [34, 12, 2, 1, "r"], [31, 9, 1, 1, "r"], [38, 8, 1, 2, "w"], [34, 6, 2, 1, "w"],
      [33, 8, 1, 1, "c"], [36, 10, 1, 1, "c"], [30, 13, 1, 1, "o"], [40, 10, 1, 1, "c"],
      // Ways from the valley to both sites
      [15, 9, 5, 2, "."], [25, 9, 4, 2, "."], [17, 9, 1, 1, "c"],
      // Rock banks with gaps, then the stream across the map
      [6, 15, 2, 1, "."], [12, 15, 2, 1, "."], [31, 15, 2, 1, "."], [37, 15, 2, 1, "."],
      [2, 16, 40, 3, ","], [15, 17, 1, 1, "C"], [28, 16, 1, 1, "C"], [22, 17, 1, 1, "="],
      // Trails south of the stream
      [4, 19, 5, 11, "."], [35, 19, 5, 11, "."], [9, 22, 11, 2, "."], [25, 22, 10, 2, "."], [5, 28, 15, 2, "."], [25, 28, 14, 2, "."],
      // Prison huts, a hostage in each corner
      [11, 24, 7, 4, "W"], [12, 25, 5, 2, "r"], [14, 24, 1, 1, "r"], [15, 27, 1, 1, "r"], [12, 25, 1, 1, "h"], [16, 26, 1, 1, "h"],
      [27, 24, 7, 4, "W"], [28, 25, 5, 2, "r"], [30, 24, 1, 1, "r"], [29, 27, 1, 1, "r"], [32, 25, 1, 1, "h"], [28, 26, 1, 1, "h"],
      // T camp
      [17, 30, 10, 5, "T"], [18, 33, 1, 1, "c"], [25, 32, 1, 1, "C"], [22, 31, 1, 1, "o"],
      // Trees
      ...[[21, 7], [24, 12], [20, 14], [23, 20], [20, 26], [24, 25], [13, 7], [3, 11], [13, 13], [29, 7], [40, 6], [40, 13], [36, 14], [4, 21], [8, 25], [6, 19],
        [36, 21], [39, 25], [35, 27], [18, 16], [26, 18], [34, 18], [9, 17], [40, 17], [13, 22], [32, 23], [17, 31], [26, 34], [18, 4], [26, 3]].map(([x, y]) => [x, y, 1, 1, "t"]),
      [9, 29, 1, 1, "C"], [33, 28, 1, 1, "C"], [7, 22, 1, 1, "c"], [37, 23, 1, 1, "c"],
    ],
  },
  {
    id: "hospital",
    name: "Hospital",
    mode: "both",
    blurb: "Close-quarters fighting through wards and corridors. Plant in the generator room or the pharmacy, or get the patients out to the ambulances.",
    people: ["doctor_woman", "casual_man", "doctor_man", "casual_woman"],
    themes: ["day", "blackout", "night", "snow"],
    look: {
      wall: "white_plaster_02", ground: "asphalt_02", floor: "concrete_floor_worn_001", inside: "floor_tiles_06", crate: "wood_planks_grey", trim: "long_white_tiles", snowGround: "snow_02",
      stack: "metal_plate", roof: "concrete_floor_worn_001", stackTints: ["#c9d6da", "#b7c7bd", "#d8d4c8"], tint: { wall: "#f4f1ea" }, gain: { wall: 1.5 }, far: "#6d6f70", bright: true,
    },
    signs: [
      { text: "EMERGENCY", at: [44, 4.4, 11.97], face: "n", w: 7, h: 1.1, bg: "#b3261e", fg: "#ffffff" },
      { text: "H", at: [30, 4.4, 11.97], face: "n", w: 1.5, h: 1.5, bg: "#1d5fa8", fg: "#ffffff" },
      { text: "H", at: [58, 4.4, 11.97], face: "n", w: 1.5, h: 1.5, bg: "#1d5fa8", fg: "#ffffff" },
      { text: "GENERATORS", at: [30.02, 2.75, 22], face: "e", w: 2.6, h: 0.42, bg: "#d8a51d", fg: "#111111" },
      { text: "PHARMACY", at: [57.98, 2.75, 22], face: "w", w: 2.6, h: 0.42, bg: "#1f7a4a", fg: "#ffffff" },
      { text: "WARD 1", at: [20, 2.75, 35.98], face: "n", w: 2, h: 0.42, bg: "#1d5fa8", fg: "#ffffff" },
      { text: "WARD 2", at: [68, 2.75, 35.98], face: "n", w: 2, h: 0.42, bg: "#1d5fa8", fg: "#ffffff" },
      { text: "OPERATING THEATRE", at: [44, 2.75, 37.98], face: "n", w: 4, h: 0.42, bg: "#2b3a42", fg: "#ffffff" },
    ],
    w: 44, h: 34,
    paint: [
      // The ambulance bay: CT spawn between two rescue zones
      [1, 1, 42, 5, "."], [17, 1, 10, 4, "U"], [2, 1, 6, 4, "R"], [36, 1, 6, 4, "R"], [11, 3, 2, 1, "C"], [31, 3, 2, 1, "C"], [15, 5, 1, 1, "c"], [28, 5, 1, 1, "c"],
      // The building, with doors front and back
      [2, 7, 40, 20, "r"], [20, 6, 4, 1, "r"], [6, 6, 2, 1, "r"], [36, 6, 2, 1, "r"], [16, 6, 2, 1, "w"], [26, 6, 2, 1, "w"], [10, 6, 2, 1, "w"], [32, 6, 2, 1, "w"],
      [8, 27, 2, 1, "r"], [21, 27, 2, 1, "r"], [34, 27, 2, 1, "r"],
      // Two wings off the main hall, split by a corridor
      [14, 7, 1, 20, "W"], [29, 7, 1, 20, "W"], [2, 15, 12, 1, "W"], [2, 18, 12, 1, "W"], [30, 15, 12, 1, "W"], [30, 18, 12, 1, "W"],
      [14, 16, 1, 2, "r"], [29, 16, 1, 2, "r"], [14, 10, 1, 2, "r"], [29, 10, 1, 2, "r"], [14, 22, 1, 2, "r"], [29, 22, 1, 2, "r"],
      [5, 15, 2, 1, "r"], [11, 15, 1, 1, "r"], [37, 15, 2, 1, "r"], [32, 15, 1, 1, "r"], [9, 18, 2, 1, "r"], [33, 18, 2, 1, "r"],
      // Generator room: bomb site A
      [4, 8, 8, 6, "a"], [3, 9, 1, 3, "C"], [8, 10, 1, 2, "C"], [11, 8, 1, 1, "o"], [12, 13, 1, 1, "o"], [6, 13, 1, 1, "c"],
      // Pharmacy, with shelves: bomb site B
      [32, 8, 8, 6, "b"], [34, 9, 1, 3, "C"], [38, 10, 1, 3, "C"], [40, 8, 1, 2, "C"], [36, 13, 1, 1, "c"],
      // Reception
      [19, 11, 6, 1, "="], [16, 9, 1, 1, "c"], [27, 13, 1, 1, "c"],
      // The operating theatre
      [18, 19, 8, 6, "W"], [19, 20, 6, 4, "r"], [18, 21, 1, 1, "r"], [25, 22, 1, 1, "r"], [21, 19, 2, 1, "w"], [22, 24, 1, 1, "r"], [21, 21, 1, 1, "m"], [23, 22, 1, 1, "c"],
      // The wards
      ...[[3, 20], [5, 20], [7, 20], [3, 25], [5, 25], [12, 20], [40, 20], [38, 20], [36, 20], [40, 25], [38, 25], [31, 20], [16, 15], [27, 17]].map(([x, y]) => [x, y, 1, 1, "m"]),
      [4, 23, 1, 1, "h"], [12, 25, 1, 1, "h"], [39, 23, 1, 1, "h"], [31, 25, 1, 1, "h"],
      // The service yard: T spawn
      [1, 28, 42, 5, "."], [17, 29, 10, 4, "T"], [12, 29, 2, 1, "C"], [30, 30, 2, 1, "C"], [5, 30, 1, 1, "o"], [38, 29, 1, 1, "c"],
    ],
  },
  {
    id: "ship",
    name: "Cargo Ship",
    mode: "both",
    blurb: "A hijacked container ship at sea. Land on the helipad, fight through the containers, and stop the bomb or bring the crew back to the lifeboats.",
    people: ["worker_man", "worker_woman", "casual_man", "office_woman"],
    themes: ["storm", "day", "dusk", "night"],
    sea: true,
    look: {
      wall: "white_plaster_02", ground: "green_metal_rust", floor: "metal_plate", inside: "concrete_floor_worn_001", crate: "wood_planks_grey", trim: "blue_metal_plate", snowGround: "snow_02",
      stack: "painted_metal_shutter", hull: "blue_metal_plate", roof: "green_metal_rust", gain: { wall: 1.7, ground: 1.9 }, helipad: true, ship: true,
      sky: { dusk: "belfast_sunset_puresky", night: "qwantani_night_puresky" }, // nothing but sea on the horizon
    },
    signs: [
      { text: "MONSOON STAR", at: [44.03, 4.7, 24], face: "e", w: 9, h: 1.2, bg: "#e9eceb", fg: "#17324d" },
      { text: "NO SMOKING", at: [44.03, 2.65, 25], face: "e", w: 1.7, h: 0.35, bg: "#b3261e", fg: "#ffffff" },
    ],
    w: 60, h: 24,
    paint: [
      [0, 0, 60, 24, "~"],
      // The deck, narrowing to the bow in the east
      [3, 3, 46, 18, "."], [49, 4, 2, 16, "."], [51, 5, 2, 14, "."], [53, 6, 2, 12, "."], [55, 8, 1, 8, "."], [56, 10, 1, 4, "."],
      // T spawn on the stern
      [4, 7, 5, 10, "T"], [7, 4, 1, 1, "o"], [6, 19, 2, 1, "c"],
      // The bridge house, with the crew held inside
      [10, 5, 12, 14, "#"], [11, 6, 10, 12, "r"], [10, 9, 1, 2, "r"], [10, 15, 1, 1, "r"], [21, 8, 1, 2, "r"], [21, 15, 1, 2, "r"], [17, 5, 2, 1, "r"], [13, 18, 2, 1, "r"], [21, 11, 1, 2, "w"],
      [11, 12, 10, 1, "W"], [15, 12, 2, 1, "r"], [16, 13, 1, 5, "W"], [16, 15, 1, 1, "r"], [14, 6, 1, 4, "W"], [13, 10, 1, 1, "c"], [19, 10, 1, 1, "C"], [18, 14, 1, 1, "c"],
      [12, 7, 1, 1, "h"], [12, 16, 1, 1, "h"], [19, 13, 1, 1, "h"], [18, 7, 1, 1, "h"],
      // Containers and the raised cargo hatch
      [24, 5, 3, 1, "C"], [26, 8, 3, 1, "C"], [24, 14, 3, 1, "C"], [27, 17, 3, 1, "C"], [30, 13, 2, 1, "C"], [31, 16, 1, 2, "C"], [23, 18, 1, 1, "C"],
      [24, 10, 1, 2, "1"], [25, 10, 2, 2, "2"], [27, 10, 1, 2, "1"], [29, 3, 1, 1, "c"], [25, 20, 1, 1, "c"],
      // Bomb site A on the port side
      [30, 5, 8, 5, "A"], [31, 6, 2, 1, "C"], [35, 8, 2, 1, "C"], [33, 9, 1, 1, "c"], [37, 5, 1, 1, "o"], [35, 3, 1, 1, "C"],
      // Bomb site B in the starboard deckhouse
      [34, 13, 8, 6, "W"], [35, 14, 6, 4, "b"], [34, 15, 1, 2, "r"], [37, 13, 2, 1, "r"], [41, 16, 1, 1, "r"], [38, 18, 2, 1, "w"], [36, 16, 1, 1, "c"], [39, 14, 1, 1, "c"], [33, 20, 1, 1, "C"],
      // Between the sites and the helipad
      [40, 6, 1, 3, "C"], [41, 10, 2, 1, "C"], [44, 9, 1, 2, "C"], [44, 14, 1, 2, "C"], [39, 11, 1, 1, "o"], [42, 20, 1, 1, "c"],
      // The helipad and the lifeboat stations
      [47, 8, 6, 8, "U"], [44, 4, 4, 3, "R"], [44, 17, 4, 3, "R"],
    ],
  },
];

// Rounds are longer on a big map: there's more ground to cover.
const LONG = { roundTime: 150 };

export function mapById(id, size) {
  const m = MAPS.find((x) => x.id === id) || MAPS[0];
  return size === "big" ? { ...m, signs: [], ...BIG[m.id], big: true, rules: LONG } : m;
}
