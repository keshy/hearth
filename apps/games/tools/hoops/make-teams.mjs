// Makes the league Hardwood ships with, thirty made-up teams of made-up players:
//   node tools/hoops/make-teams.mjs site/hoops/data/made-up.json
//
// A house can use a league of its own instead: save one in this shape under the app's data key
// `hoops-league` (see the README). Keep it in private/, which git ignores.
import fs from "node:fs";

const out = process.argv[2];
if (!out) throw new Error("usage: make-teams.mjs <out.json>");
let s = 20261228;
const r = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
const bell = () => (r() + r() + r()) * 2 / 3 - 1, any = (l) => l[Math.floor(r() * l.length)], clamp = (v, a = 25, b = 99) => Math.round(Math.min(b, Math.max(a, v)));

// city, name, short, conference, main colour, second, trim
const TEAMS = `Albany Lanterns ALB E 7a1f2b f4f1ea d9a441|Asheville Ridge ASH E 24503a f3f1e8 c98a3a|Baltimore Anchors BLT E 1d3f72 f2f4f7 e0a030|Buffalo Drifts BUF E 2a6fb0 f3f6f9 d8433b|Burlington Maples BUR E a63a1e f5efe4 2f4a36|Charleston Tides CHS E 12707a f1f5f4 e98f5a
Hartford Foxes HFD E b4531c f6f1e9 1d1d20|Knoxville Pickers KNX E e07b1f f7f3ea 3a3f46|Louisville Barrels LOU E 6b3f1f f5eedf d6a84a|Newark Sparks NWK E 1b1c20 f1f1f1 f2c12e|Norfolk Gulls NFK E 3b5b80 f0f3f6 f0a63c|Pittsburgh Rivets PIT E 26282c f2efe6 e8b321
Providence Lights PRV E 5a2d82 f3f0f6 e5c04b|Richmond Rails RIC E 8c1c33 f3f0ee 8f989f|Savannah Herons SAV E 2f7d64 f2f5ef e88fa0|Albuquerque Kites ABQ W c43d2b f7f0e3 2aa0a4|Anchorage Bears ANC W 1f3a5c eef3f6 58b6c9|Austin Bats AUS W 3a2352 f3eff2 f08a3c
Boise Timber BOI W 1f5a3a f3f0e4 d47f2f|El Paso Comets ELP W 9b2242 f5f0ea f3a63a|Fresno Vines FRE W 5c2751 f4f0ea 8fb052|Honolulu Breakers HNL W 0f7f9c f2f7f7 f26d5b|Las Cruces Foxfire LCR W d1552a f6f0e6 33405c|Omaha Plains OMA W 98701c f6f1e2 243a5e
Reno Silver REN W 4a5560 f1f3f4 c7352f|San Diego Swells SDG W 1a5fa0 f3f6f7 f3c44c|Seattle Ferries SEA W 14574f f0f4f1 e6b84a|Spokane Falls SPO W 28669a f1f4f6 7fc4d6|Tacoma Rain TAC W 2d3f57 eff2f4 6fcf97|Tucson Saguaros TUC W 2f6b3b f6f0e2 e0672f`.split(/[|\n]/);
const JERSEYS = ["classic", "chevron", "band", "pinstripe", "side", "peaks", "ring", "rays", "slash"], COURTS = ["plain", "parquet", "rays", "herringbone", "hex", "stripes", "peaks", "waves", "stars", "slash"];
const FIRST = "Aaron Adrian Amari Andre Anton Ben Caleb Cedric Chris Cole Corey Damon Darnell Desmond Devon Dominic Eli Emeka Eric Felix Gabe Gavin Hugo Idris Isaac Ivan Jalen Jamal Jared Jerome Joel Jonah Jordan Julian Kareem Keith Kofi Lamar Leon Luca Malik Marcus Mateo Micah Miles Nate Nico Noah Omar Oscar Quincy Rashad Reggie Rohan Ruben Sam Silas Terrence Theo Trevor Tyrone Victor Wes Xavier Zane".split(" ");
const LAST = "Abara Adair Alston Ashby Banks Barlow Beckett Bellamy Boateng Bramwell Calloway Carver Chambers Cobb Corbin Dalton Danso Draper Easton Ellery Fairley Farrow Fenwick Gaines Garrick Goodwin Granger Hadley Halloran Hargrove Hollis Ibarra Ingles Jarvis Kellan Kendrick Kessington Langford Larkin Lattimore Maddox Marsh Mercer Moreau Nakamura Newsome Novak Okafor-Lane Oduya Osborne Parrish Pemberton Petrov Quarles Radley Ramsey Rourke Sallis Santoro Sterling Stokes Sutter Tatlock Thorne Tillman Underhill Vance Vukovic Wainwright Weller Whitlock Winslow Yarrow Zeller".split(" ");

const used = new Set(), named = () => { for (;;) { const n = `${any(FIRST)} ${any(LAST)}`; if (!used.has(n)) { used.add(n); return n; } } };
const SHAPES = [[1.88, 86, "G"], [1.95, 93, "G"], [2.01, 100, "F"], [2.06, 107, "F"], [2.12, 115, "C"]];

function player(slot, overall, numbers) {
  const [h, w, pos] = SHAPES[slot], height = +(h + bell() * 0.05).toFixed(3), weight = Math.round(w + bell() * 8), tall = (height - 1.994) / 0.1, heavy = (weight - 97) / 11, o = overall - 75, n = (k = 7) => bell() * k;
  let number; do number = String(Math.floor(r() * 56)); while (numbers.has(number)); numbers.add(number);
  // Two things he's known for.
  const plus = (k) => (gifts.includes(k) ? 6 + Math.max(0, o) * 0.35 : 0), gifts = [any(["three", "mid", "finish", "defence"]), any(tall > 0.5 ? ["block", "rebound", "dunk"] : ["handle", "pass", "speed", "steal"])];
  const rate = (k, base, share = 0.5) => clamp(base + o * share + n() + plus(k));
  return { name: named(), number, pos, age: 20 + Math.floor(r() * 14), height, weight, overall,
    three: rate("three", 74 - tall * 8, 0.35), mid: rate("mid", 74 - tall * 4, 0.35), finish: rate("finish", 75 + tall * 3), dunk: rate("dunk", 60 + tall * 9), handle: rate("handle", 73 - tall * 11), pass: rate("pass", 71 - tall * 7), speed: rate("speed", 76 - tall * 7 - heavy * 2),
    jump: rate("jump", 75 - heavy * 2), strength: rate("strength", 67 + heavy * 9), steal: rate("steal", 68 - tall * 5), block: rate("block", 53 + tall * 14), rebound: rate("rebound", 61 + tall * 12), defence: rate("defence", 72), stamina: rate("stamina", 80, 0.2) };
}

const teams = TEAMS.map((line, i) => {
  const [, city, name, short, conference, main, second, trim] = line.trim().match(/^(.+) (\S+) ([A-Z]{3}) ([EW]) (\w{6}) (\w{6}) (\w{6})$/), numbers = new Set(), good = bell() * 4;
  const five = [0, 1, 2, 3, 4].map((slot) => ({ slot, o: 80 + good + bell() * 5 })); five[Math.floor(r() * 5)].o += 5 + r() * 6;      // everyone has a star
  const players = [...five.map(({ slot, o }) => player(slot, clamp(o, 72, 96), numbers)), ...Array.from({ length: 9 }, (_, k) => player([2, 0, 4, 1, 3, 0, 1, 2, 4][k], clamp(78 - k * 1.3 + good * 0.5 + bell() * 2, 62, 80), numbers))];
  const mean = (l) => l.reduce((a, p) => a + p.overall, 0) / l.length;
  return { id: short.toLowerCase(), short, city, name, conference, rating: Math.round(mean(players.slice(0, 5)) * 0.78 + mean(players.slice(5, 9)) * 0.22), colors: { main: "#" + main, second: "#" + second, trim: "#" + trim }, court: { paint: "#" + main, wood: +(0.15 + r() * 0.4).toFixed(2), pattern: COURTS[i % COURTS.length] }, jersey: JERSEYS[i % JERSEYS.length], players };
});
fs.writeFileSync(out, JSON.stringify({ updated: "", teams }).replace(/\{"name"/g, '\n{"name"').replace(/\{"id"/g, '\n\n{"id"') + "\n");
console.log(teams.length, "teams,", used.size, "players");
