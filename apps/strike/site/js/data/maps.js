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

export const CELL = 2;

export const THEMES = {
  day: { name: "Day", sky: "kloofendal_48d_partly_cloudy_puresky", sun: [0.55, 0.75, 0.35], sunColor: "#fff3df", sunPower: 3.2, ambient: 0.95, exposure: 1.0, fog: "#c9d3dc", fogFar: 260 },
  dusk: { name: "Dusk", sky: "venice_sunset", sun: [-0.8, 0.22, 0.3], sunColor: "#ffb070", sunPower: 2.4, ambient: 0.75, exposure: 0.95, fog: "#c29a7e", fogFar: 220 },
  night: { name: "Night", sky: "dikhololo_night", sun: [0.3, 0.6, -0.5], sunColor: "#8fa6d6", sunPower: 0.7, ambient: 0.5, exposure: 1.6, fog: "#0d1320", fogFar: 150, lamps: true },
  snow: { name: "Snow", sky: "snowy_field", sun: [0.4, 0.55, 0.6], sunColor: "#eef4ff", sunPower: 2.2, ambient: 0.9, exposure: 0.95, fog: "#dfe6ee", fogFar: 140, snow: true },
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
];

export const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
