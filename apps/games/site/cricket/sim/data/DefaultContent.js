import { assignInit, idiv, pad2, toMap } from "../core/MathUtil.js";
import { SimRandom } from "../core/SimRandom.js";
import { DeliveryProfiles } from "../bowling/DeliveryProfiles.js";
import { BowlerType, DeliveryType, Handedness, PitchType, PlayerRole } from "../model/Enums.js";
import {
  Appearance, BattingSkills, BowlingSkills, FieldingSkills, KitColors, KitSet, MatchSquad, Player, Team, TeamKind,
} from "../model/Roster.js";
import { Stadium } from "../model/Stadium.js";

export class Roster {
  constructor(init = {}) {
    /** @type {Map<string, Player>} */
    this.players = new Map();
    /** @type {Team[]} */
    this.teams = [];
    /** @type {Stadium[]} */
    this.stadiums = [];
    assignInit(this, init);
    this.players = toMap(this.players);
  }

  team(id) { return this.teams.find((t) => t.id === id) ?? null; }
  stadium(id) { return this.stadiums.find((s) => s.id === id) ?? null; }
  get internationals() { return this.teams.filter((t) => t.kind === TeamKind.International); }
  get franchises() { return this.teams.filter((t) => t.kind === TeamKind.Franchise); }

  /** Plain data: { players: Player[], teams, stadiums }. */
  toJSON() {
    return { players: [...this.players.values()], teams: this.teams, stadiums: this.stadiums };
  }

  /** Accepts players as an array or an object keyed by id. */
  static fromJSON(o) {
    const list = Array.isArray(o.players) ? o.players : Object.values(o.players || {});
    const players = new Map();
    for (const p of list) players.set(p.id, Player.fromJSON(p));
    return new Roster({
      players,
      teams: (o.teams || []).map(Team.fromJSON),
      stadiums: (o.stadiums || []).map(Stadium.fromJSON),
    });
  }
}

const IndianFirst = ["Arjun", "Rohan", "Vikram", "Siddharth", "Karthik", "Aditya", "Rahul", "Varun", "Ishan", "Prithvi", "Shreyas", "Kunal", "Manish", "Deepak", "Harsh", "Yash", "Ravi", "Ajay", "Nikhil", "Akash", "Sanjay", "Mayank", "Tarun", "Ankit"];
const IndianLast = ["Sharma", "Verma", "Iyer", "Nair", "Patil", "Reddy", "Menon", "Rao", "Kulkarni", "Chauhan", "Joshi", "Desai", "Pandey", "Mishra", "Rathore", "Bhat", "Saini", "Gill", "Thakur", "Yadav", "Kumar", "Malhotra", "Pillai", "Shetty"];
const AnzFirst = ["Jack", "Mitchell", "Cameron", "Lachlan", "Riley", "Sam", "Tom", "Josh", "Nathan", "Liam", "Corey", "Brody", "Hamish", "Blake", "Ethan", "Kane", "Finn", "Angus"];
const AusLast = ["Harding", "Walsh", "McAllister", "Brennan", "Coulter", "Hastings", "Dawson", "Fletcher", "Gilmour", "Kirby", "Mason", "Pryor", "Stanton", "Tully", "Wheeler", "Lynch"];
const NzLast = ["Henare", "Rutherford", "McKay", "Sinclair", "Tane", "Blackwood", "Fairbairn", "Gallagher", "Paora", "Whitaker", "Lindsay", "Ormond", "Drummond", "Keane"];
const EngFirst = ["Oliver", "Harry", "George", "Alfie", "Charlie", "Ben", "Joe", "Will", "Ollie", "Freddie", "James", "Archie", "Toby", "Max", "Rory", "Dan"];
const EngLast = ["Ashworth", "Bellamy", "Carver", "Denholm", "Ellison", "Fairfax", "Gough", "Hollins", "Kendrick", "Langley", "Marsden", "Northcott", "Pemberton", "Radley", "Thorne", "Whitlock"];
const PakFirst = ["Imran", "Babar", "Shoaib", "Fahad", "Hassan", "Usman", "Zain", "Bilal", "Saad", "Hamza", "Faisal", "Asif", "Danish", "Kamran", "Talha", "Junaid"];
const PakLast = ["Qureshi", "Malik", "Butt", "Siddiqui", "Chaudhry", "Afridi", "Mirza", "Rana", "Sheikh", "Javed", "Abbasi", "Hussain", "Tariq", "Raza"];
const SaFirst = ["Pieter", "Thabo", "Kagiso", "Ruan", "Sipho", "Dean", "Heinrich", "Lungi", "Wiaan", "Jannes", "Sello", "Marco", "Tristan", "Kyle"];
const SaLast = ["van Wyk", "Botha", "Mokoena", "du Toit", "Nkosi", "Pretorius", "Ndlovu", "Steyn", "Coetzee", "Mahlangu", "Venter", "Dlamini", "Kruger", "Ferreira"];
const SlFirst = ["Kusal", "Dinesh", "Lahiru", "Chamika", "Pathum", "Dhananjaya", "Wanindu", "Charith", "Kasun", "Nuwan", "Dushmantha", "Avishka"];
const SlLast = ["Perera", "Fernando", "Silva", "Jayasuriya", "Bandara", "Rajapaksa", "Wickramasinghe", "Gunawardena", "Senanayake", "Dissanayake", "Herath", "Kumara"];
const WiFirst = ["Shai", "Kemar", "Jason", "Alzarri", "Nicholas", "Rovman", "Akeal", "Shimron", "Romario", "Brandon", "Keacy", "Obed"];
const WiLast = ["Joseph", "Charles", "Holder", "Greaves", "Benjamin", "Phillip", "Forde", "Blackman", "St. Clair", "Mayers", "Gooding", "Lashley"];
const BanFirst = ["Tamim", "Mushfiq", "Liton", "Mehedi", "Taskin", "Shoriful", "Najmul", "Afif", "Towhid", "Nasum", "Mahmud", "Rishad"];
const BanLast = ["Rahman", "Hossain", "Islam", "Ahmed", "Chowdhury", "Hasan", "Kabir", "Mia", "Sarkar", "Talukdar", "Uddin", "Alam"];
const AfgFirst = ["Rashid", "Mohammad", "Fazal", "Ibrahim", "Rahmat", "Najib", "Gulbadin", "Azmat", "Naveen", "Noor", "Qais", "Hashmat"];
const AfgLast = ["Khan", "Zadran", "Shah", "Nabi", "Naib", "Omarzai", "Farooqi", "Ahmad", "Shahidi", "Gurbaz", "Safi", "Zazai"];
const EuroFirst = ["Paul", "Andrew", "Mark", "Gareth", "Lorcan", "Bas", "Max", "Sean", "Craig", "Ross", "Tim", "Logan", "Aaron", "Steven"];
const EuroLast = ["O'Brien", "Murphy", "Campbell", "Brennan", "de Leede", "van Beek", "Fraser", "MacLeod", "Hughes", "Wallace", "Doyle", "Kerr", "Stewart", "Barry"];
const AfrFirst = ["Sikandar", "Blessing", "Tendai", "Ryan", "Craig", "Gerhard", "Bernard", "JJ", "Ruben", "Zane", "Wessly", "Richard"];
const AfrLast = ["Masakadza", "Muzarabani", "Chatara", "Burl", "Erasmus", "Scholtz", "Smit", "Trumpelmann", "Ngarava", "Madande", "Green", "Loftie"];
const AmFirst = ["Aaron", "Steven", "Monank", "Saurabh", "Nitish", "Ali", "Harmeet", "Dilpreet", "Nikhil", "Jeremy", "Kaleem", "Navneet"];
const AmLast = ["Jones", "Taylor", "Patel", "Kumar", "Singh", "Gordon", "Bajwa", "Dhaliwal", "Thomas", "Gauss", "Sana", "Kirton"];
const GulfFirst = ["Aqib", "Zeeshan", "Kashyap", "Rohit", "Sandeep", "Kushal", "Aasif", "Bilal", "Jatinder", "Ayaan", "Muhammad", "Basil"];
const GulfLast = ["Ilyas", "Maqsood", "Prajapati", "Paudel", "Lamichhane", "Bhurtel", "Sheikh", "Khan", "Singh", "Afzal", "Waseem", "Hameed"];

const SubcontinentSpin = [BowlerType.OffSpin, BowlerType.LeftArmOrthodox, BowlerType.LegSpin];
const StandardSpin = [BowlerType.OffSpin, BowlerType.LegSpin, BowlerType.LeftArmOrthodox];

function N(code, name, shortName, primary, secondary, trim, helmet, home, strength, first, last, skinMin, skinMax, spin) {
  return { code, name, short: shortName, primary, secondary, trim, helmet, home, strength, first, last, skinMin, skinMax, spinTypes: spin };
}

function nations() {
  return [
    N("IND", "India", "IND", "#1C5DB1", "#F58220", "#0B2F6B", "#0B2F6B", "harbour", 0.92, IndianFirst, IndianLast, 0.35, 0.6, SubcontinentSpin),
    N("AUS", "Australia", "AUS", "#FFCD00", "#00843D", "#00843D", "#00843D", "yarra", 0.93, AnzFirst, AusLast, 0.05, 0.25, StandardSpin),
    N("ENG", "England", "ENG", "#1C3F94", "#D2232A", "#0C1F4F", "#0C1F4F", "stjohns", 0.88, EngFirst, EngLast, 0.05, 0.3, StandardSpin),
    N("PAK", "Pakistan", "PAK", "#01411C", "#9ACD32", "#FFFFFF", "#01411C", "ravi", 0.84, PakFirst, PakLast, 0.3, 0.5, SubcontinentSpin),
    N("RSA", "South Africa", "RSA", "#006A4E", "#FFB81C", "#FFB81C", "#006A4E", "tablemountain", 0.87, SaFirst, SaLast, 0.05, 0.85, StandardSpin),
    N("NZ", "New Zealand", "NZ", "#111111", "#7A7A7A", "#FFFFFF", "#111111", "harbourside", 0.86, AnzFirst, NzLast, 0.05, 0.45, StandardSpin),
    N("SL", "Sri Lanka", "SL", "#0A2A66", "#FFC72C", "#FFC72C", "#0A2A66", "lanka", 0.78, SlFirst, SlLast, 0.45, 0.65, SubcontinentSpin),
    N("WI", "West Indies", "WI", "#7B0A2A", "#FDB913", "#FDB913", "#7B0A2A", "bridgetown", 0.76, WiFirst, WiLast, 0.7, 0.9, StandardSpin),
    N("BAN", "Bangladesh", "BAN", "#006A4E", "#F42A41", "#F42A41", "#006A4E", "lanka", 0.74, BanFirst, BanLast, 0.45, 0.65, SubcontinentSpin),
    N("AFG", "Afghanistan", "AFG", "#1D4E9E", "#D32011", "#00A651", "#1D4E9E", "desert", 0.76, AfgFirst, AfgLast, 0.3, 0.5, SubcontinentSpin),
    N("IRE", "Ireland", "IRE", "#169B62", "#1F3D7A", "#FFFFFF", "#169B62", "stjohns", 0.66, EuroFirst, EuroLast, 0.05, 0.2, StandardSpin),
    N("ZIM", "Zimbabwe", "ZIM", "#D40000", "#FCE300", "#006400", "#D40000", "highveld", 0.64, AfrFirst, AfrLast, 0.1, 0.85, StandardSpin),
    N("NED", "Netherlands", "NED", "#FF6F00", "#1E3A8A", "#FFFFFF", "#FF6F00", "stjohns", 0.63, EuroFirst, EuroLast, 0.05, 0.25, StandardSpin),
    N("SCO", "Scotland", "SCO", "#5B3E96", "#1C2A57", "#FFFFFF", "#1C2A57", "northern", 0.62, EuroFirst, EuroLast, 0.05, 0.2, StandardSpin),
    N("NEP", "Nepal", "NEP", "#003893", "#DC143C", "#DC143C", "#003893", "desert", 0.6, GulfFirst, GulfLast, 0.35, 0.55, SubcontinentSpin),
    N("USA", "USA", "USA", "#0A3161", "#B31942", "#FFFFFF", "#0A3161", "bridgetown", 0.6, AmFirst, AmLast, 0.1, 0.8, StandardSpin),
    N("NAM", "Namibia", "NAM", "#003580", "#009A44", "#D21034", "#003580", "highveld", 0.58, AfrFirst, AfrLast, 0.05, 0.85, StandardSpin),
    N("OMA", "Oman", "OMA", "#DB161B", "#008000", "#FFFFFF", "#DB161B", "desert", 0.56, GulfFirst, GulfLast, 0.3, 0.55, SubcontinentSpin),
    N("UAE", "UAE", "UAE", "#EF3340", "#00732F", "#000000", "#00732F", "desert", 0.56, GulfFirst, GulfLast, 0.3, 0.55, SubcontinentSpin),
    N("CAN", "Canada", "CAN", "#D80621", "#FFFFFF", "#000000", "#D80621", "bridgetown", 0.55, AmFirst, AmLast, 0.1, 0.8, StandardSpin),
  ];
}

const FranchiseDefs = [
  { id: "mum", name: "Mumbai Mariners", shortName: "MUM", primary: "#004BA0", secondary: "#D1AB3E", home: "harbour" },
  { id: "che", name: "Chennai Cyclones", shortName: "CHE", primary: "#FDB913", secondary: "#0081E9", home: "marina" },
  { id: "ben", name: "Bengaluru Blazers", shortName: "BEN", primary: "#D1171B", secondary: "#1B1B1B", home: "gardencity" },
  { id: "kol", name: "Kolkata Tigers", shortName: "KOL", primary: "#3A225D", secondary: "#B3A123", home: "hooghly" },
  { id: "del", name: "Delhi Falcons", shortName: "DEL", primary: "#17479E", secondary: "#EF1B23", home: "capital" },
  { id: "hyd", name: "Hyderabad Hawks", shortName: "HYD", primary: "#F26522", secondary: "#000000", home: "deccan" },
  { id: "jai", name: "Jaipur Jaguars", shortName: "JAI", primary: "#EA1A85", secondary: "#254AA5", home: "pinkcity" },
  { id: "pun", name: "Punjab Panthers", shortName: "PUN", primary: "#DD1F2D", secondary: "#A7A9AC", home: "mohali" },
  { id: "luc", name: "Lucknow Lions", shortName: "LUC", primary: "#A2D9F7", secondary: "#F28B00", home: "awadh" },
  { id: "ahm", name: "Ahmedabad Arrows", shortName: "AHM", primary: "#1B2133", secondary: "#B9975B", home: "sabarmati" },
];

function St(id, name, city, country, capacity, straight, square, pitch, humidity, primary, seats, { altitude = 0, tiers = 2 } = {}) {
  return new Stadium({
    id, name, city, country, capacity, boundaryStraight: straight, boundarySquare: square, defaultPitch: pitch,
    humidity, primaryColor: primary, seatColor: seats, altitudeM: altitude, tiers,
  });
}

const clamp599 = (v) => (v < 5 ? 5 : v > 99 ? 99 : v);

/**
 * Generates the licence-safe default world: fictional players with realistic skill spreads,
 * 20 international sides, 10 franchises and 19 stadiums. Users replace this with roster packs.
 */
export class DefaultContent {
  static stadiums() {
    const P = PitchType;
    return [
      St("harbour", "Harbour Lights Stadium", "Mumbai", "India", 33000, 66, 62, P.Flat, 0.75, "#1E3A5F", "#2E6DB4"),
      St("marina", "Marina Stadium", "Chennai", "India", 38000, 70, 66, P.Dusty, 0.8, "#F2C200", "#E6A700"),
      St("gardencity", "Garden City Ground", "Bengaluru", "India", 40000, 64, 60, P.Flat, 0.5, "#8A1C1C", "#C62828", { altitude: 920 }),
      St("hooghly", "Hooghly Gardens", "Kolkata", "India", 66000, 70, 67, P.Balanced, 0.8, "#4A2C6F", "#6A3F9E", { tiers: 3 }),
      St("capital", "Capital Oval", "Delhi", "India", 41000, 68, 63, P.Balanced, 0.45, "#1A3C8C", "#3366CC"),
      St("deccan", "Deccan Park", "Hyderabad", "India", 55000, 72, 68, P.Flat, 0.5, "#E65100", "#FB8C00"),
      St("pinkcity", "Pink City Stadium", "Jaipur", "India", 30000, 72, 68, P.Dusty, 0.3, "#C2185B", "#EC407A"),
      St("mohali", "Five Rivers Ground", "Mohali", "India", 27000, 72, 68, P.Green, 0.5, "#B71C1C", "#9E9E9E"),
      St("awadh", "Awadh Arena", "Lucknow", "India", 50000, 74, 70, P.Dusty, 0.5, "#0277BD", "#4FC3F7"),
      St("sabarmati", "Sabarmati Arena", "Ahmedabad", "India", 132000, 75, 72, P.Balanced, 0.4, "#263238", "#455A64", { tiers: 3 }),
      St("yarra", "Yarra Park Arena", "Melbourne", "Australia", 100000, 82, 78, P.Balanced, 0.5, "#0D47A1", "#1976D2", { tiers: 3 }),
      St("harbourcity", "Harbour City Ground", "Sydney", "Australia", 48000, 76, 70, P.Dusty, 0.6, "#33691E", "#558B2F"),
      St("swanriver", "Swan River Stadium", "Perth", "Australia", 60000, 80, 76, P.Green, 0.35, "#1A237E", "#283593", { tiers: 3 }),
      St("stjohns", "St John's Ground", "London", "England", 31000, 70, 64, P.Green, 0.65, "#1B5E20", "#2E7D32"),
      St("northern", "Northern Heights", "Leeds", "England", 18000, 68, 64, P.Green, 0.8, "#4E342E", "#6D4C41", { tiers: 1 }),
      St("tablemountain", "Table Mountain Oval", "Cape Town", "South Africa", 25000, 72, 66, P.Green, 0.55, "#004D40", "#00796B", { tiers: 1 }),
      St("highveld", "Highveld Arena", "Johannesburg", "South Africa", 34000, 70, 65, P.Green, 0.35, "#006A4E", "#2E8B57", { altitude: 1750 }),
      St("harbourside", "Harbourside Park", "Auckland", "New Zealand", 42000, 68, 55, P.Flat, 0.7, "#212121", "#424242"),
      St("ravi", "Ravi Stadium", "Lahore", "Pakistan", 27000, 70, 66, P.Flat, 0.45, "#01411C", "#2E7D32"),
      St("desert", "Desert Bowl", "Dubai", "UAE", 25000, 72, 68, P.Dusty, 0.4, "#5D4037", "#A1887F"),
      St("bridgetown", "Bridgetown Oval", "Bridgetown", "West Indies", 28000, 68, 64, P.Balanced, 0.75, "#7B1FA2", "#AB47BC", { tiers: 1 }),
      St("lanka", "Lanka Oval", "Colombo", "Sri Lanka", 35000, 70, 66, P.Dusty, 0.85, "#0A2A66", "#1565C0"),
    ];
  }

  /** @param {number|bigint} seed */
  static build(seed = 2026) {
    const rng = new SimRandom(seed);
    const roster = new Roster({ stadiums: DefaultContent.stadiums() });
    const used = new Set();
    const all = nations();
    const nationalSquads = new Map();

    for (const n of all) {
      const squad = generateSquad(n, n.strength, 16, rng, used, roster.players, n.code.toLowerCase());
      nationalSquads.set(n.code, squad);
      roster.teams.push(new Team({
        id: n.code.toLowerCase(),
        name: n.name,
        shortName: n.short,
        kind: TeamKind.International,
        country: n.code,
        homeStadiumId: n.home,
        kits: new KitSet({
          test: new KitColors({ primary: "#F5F5F0", secondary: "#F5F5F0", trim: n.primary, helmet: n.helmet, pads: "#FFFFFF" }),
          limited: new KitColors({ primary: n.primary, secondary: n.secondary, trim: n.trim, helmet: n.helmet, pads: n.primary }),
        }),
        squadPlayerIds: squad.map((p) => p.id),
      }));
    }

    const india = all.find((n) => n.code === "IND");
    const byRatingDesc = (a, b) => DefaultContent.rating(b) - DefaultContent.rating(a);
    const overseasPool = [...nationalSquads.entries()]
      .filter(([code]) => code !== "IND" && all.find((n) => n.code === code).strength >= 0.74)
      .flatMap(([, squad]) => squad)
      .sort(byRatingDesc);
    const indianInternationals = [...nationalSquads.get("IND")].sort(byRatingDesc);

    for (let i = 0; i < FranchiseDefs.length; i++) {
      const f = FranchiseDefs[i];
      const squad = [];
      // Snake-draft internationals so franchises are roughly balanced.
      for (let round = 0; round < 6; round++) {
        const pick = round % 2 === 0 ? i + round * FranchiseDefs.length : (round + 1) * FranchiseDefs.length - 1 - i;
        if (pick < overseasPool.length) squad.push(overseasPool[pick]);
      }
      if (i < indianInternationals.length) squad.push(indianInternationals[i]);
      if (i + 10 < indianInternationals.length) squad.push(indianInternationals[i + 10]);

      const domestic = generateSquad(india, 0.7, 12, rng, used, roster.players, f.id);
      squad.push(...domestic);

      roster.teams.push(new Team({
        id: f.id,
        name: f.name,
        shortName: f.shortName,
        kind: TeamKind.Franchise,
        country: "IND",
        homeStadiumId: f.home,
        kits: new KitSet({
          limited: new KitColors({ primary: f.primary, secondary: f.secondary, trim: f.secondary, helmet: f.primary, pads: f.primary }),
          test: new KitColors({ primary: f.primary, secondary: f.secondary, trim: f.secondary, helmet: f.primary }),
        }),
        squadPlayerIds: squad.map((p) => p.id),
      }));
    }
    return roster;
  }

  static rating(p) {
    const bat = (p.batting.technique + p.batting.timing + p.batting.power) / 3;
    const bowl = p.canBowl
      ? (p.bowling.accuracy + p.bowling.variation + (DeliveryProfiles.isSpin(p.bowling.type) ? p.bowling.turn : p.bowling.seam)) / 3
      : 0;
    switch (p.role) {
      case PlayerRole.Bowler: return bowl;
      case PlayerRole.AllRounder: return (bat + bowl) / 2 + 5;
      default: return bat;
    }
  }

  /**
   * Default XI: openers, middle order, keeper, all-rounders, then the four best bowlers.
   * @param {Map<string, Player>} players (a plain object keyed by id also works)
   * @returns {MatchSquad}
   */
  static pickXI(team, players, maxOverseas = 0) {
    players = toMap(players);
    const pool = team.squadPlayerIds.map((id) => players.get(id));
    let overseas = 0;
    const allowed = (p) => maxOverseas === 0 || p.nationality === team.country || overseas < maxOverseas;
    const xi = [];
    const take = (candidates, count) => {
      const sorted = candidates.filter((c) => !xi.includes(c))
        .sort((a, b) => DefaultContent.rating(b) - DefaultContent.rating(a));
      for (const p of sorted) {
        if (count === 0) break;
        if (!allowed(p)) continue;
        if (maxOverseas > 0 && p.nationality !== team.country) overseas++;
        xi.push(p);
        count--;
      }
    };

    take(pool.filter((p) => p.role === PlayerRole.WicketKeeper), 1);
    take(pool.filter((p) => p.role === PlayerRole.Batter), 4);
    take(pool.filter((p) => p.role === PlayerRole.AllRounder), 2);
    take(pool.filter((p) => p.role === PlayerRole.Bowler && !DeliveryProfiles.isSpin(p.bowling.type)), 3);
    take(pool.filter((p) => p.role === PlayerRole.Bowler && DeliveryProfiles.isSpin(p.bowling.type)), 1);
    take(pool, 11 - xi.length);

    const keeper = xi.find((p) => p.role === PlayerRole.WicketKeeper) ?? xi[0];
    const battingOrder = [...xi].sort((a, b) => battingSlot(a) - battingSlot(b) || b.batting.technique - a.batting.technique);

    return new MatchSquad({
      teamId: team.id,
      playingXI: battingOrder.map((p) => p.id),
      bench: pool.filter((p) => !xi.includes(p)).map((p) => p.id),
      captainId: [...battingOrder].sort((a, b) => DefaultContent.rating(b) - DefaultContent.rating(a))[0].id,
      wicketKeeperId: keeper.id,
    });
  }

  static PickXI(team, players, maxOverseas = 0) { return DefaultContent.pickXI(team, players, maxOverseas); }
}

function battingSlot(p) {
  switch (p.role) {
    case PlayerRole.Batter: return 0;
    case PlayerRole.WicketKeeper: return 1;
    case PlayerRole.AllRounder: return 2;
    default: return 3 + idiv(100 - p.batting.technique, 10);
  }
}

function generateSquad(n, strength, size, rng, used, all, idPrefix) {
  const R = PlayerRole;
  const B = BowlerType;
  const roles = [
    [R.Batter, B.None], [R.Batter, B.None], [R.Batter, B.None],
    [R.Batter, B.None], [R.Batter, B.Medium], [R.WicketKeeper, B.None],
    [R.AllRounder, B.FastMedium], [R.AllRounder, n.spinTypes[0]], [R.AllRounder, n.spinTypes[1]],
    [R.Bowler, B.Fast], [R.Bowler, B.Fast], [R.Bowler, B.FastMedium],
    [R.Bowler, B.Medium], [R.Bowler, n.spinTypes[2]], [R.Bowler, n.spinTypes[0]],
    [R.WicketKeeper, B.None], [R.Batter, B.None], [R.AllRounder, B.Medium],
  ];

  const squad = [];
  for (let i = 0; i < size; i++) {
    const [role, bowl] = roles[i % roles.length];
    const p = generatePlayer(n, strength, role, bowl, rng, used);
    p.id = `${idPrefix}_${pad2(i + 1)}_${p.lastName.toLowerCase().replaceAll(" ", "").replaceAll("'", "").replaceAll(".", "")}`;
    p.shirtNumber = 1 + rng.rangeInt(0, 98);
    all.set(p.id, p);
    squad.push(p);
  }
  return squad;
}

function generatePlayer(n, strength, role, bowl, rng, used) {
  let first;
  let last;
  let guard = 0;
  const addUsed = (k) => {
    if (used.has(k)) return false;
    used.add(k);
    return true;
  };
  do {
    first = n.first[rng.rangeInt(0, n.first.length)];
    last = n.last[rng.rangeInt(0, n.last.length)];
  } while (!addUsed(`${n.code}:${first} ${last}`) && ++guard < 50);

  const R = (centre, spread = 9) => clamp599(Math.trunc(centre * strength + rng.nextGaussian() * spread));

  const batsman = role === PlayerRole.Batter || role === PlayerRole.WicketKeeper;
  const batCentre = batsman ? 88 : role === PlayerRole.AllRounder ? 74 : 42;
  const bowlCentre = role === PlayerRole.Bowler ? 88 : role === PlayerRole.AllRounder ? 76 : 45;

  // Property order matches the C# initializer so RNG calls happen in the same sequence.
  const battingHand = rng.chance(0.25) ? Handedness.Left : Handedness.Right;
  const leftArm = bowl === BowlerType.LeftArmOrthodox || bowl === BowlerType.LeftArmWrist ||
    (rng.chance(0.15) && !DeliveryProfiles.isSpin(bowl));
  const batting = new BattingSkills({
    technique: R(batCentre), power: R(batCentre - 4, 12), timing: R(batCentre), footwork: R(batCentre - 3),
    vsPace: R(batCentre), vsSpin: R(batCentre), temperament: R(batCentre - 5, 12), aggression: clamp599(40 + rng.rangeInt(0, 55)),
  });
  const fielding = new FieldingSkills({
    catching: R(80), groundFielding: R(78), throwing: R(78), speed: R(76, 12),
    keeping: role === PlayerRole.WicketKeeper ? R(90, 5) : 10,
  });
  const appearance = new Appearance({
    bodyType: rng.rangeInt(0, 4),
    head: rng.rangeInt(0, 12),
    skinTone: n.skinMin + (n.skinMax - n.skinMin) * rng.nextFloat(),
    hair: rng.rangeInt(0, 8),
    facialHair: rng.rangeInt(0, 5),
  });

  const p = new Player({
    firstName: first,
    lastName: last,
    displayName: last,
    nationality: n.code,
    role,
    battingHand,
    bowlingArm: leftArm ? Handedness.Left : Handedness.Right,
    batting,
    fielding,
    appearance,
  });

  if (bowl !== BowlerType.None) {
    const spin = DeliveryProfiles.isSpin(bowl);
    let pace;
    switch (bowl) {
      case BowlerType.Fast: pace = 140 + rng.rangeInt(0, 12); break;
      case BowlerType.FastMedium: pace = 130 + rng.rangeInt(0, 10); break;
      case BowlerType.Medium: pace = 118 + rng.rangeInt(0, 12); break;
      default: pace = 82 + rng.rangeInt(0, 14);
    }
    p.bowling = new BowlingSkills({
      type: bowl,
      paceKph: pace,
      accuracy: R(bowlCentre),
      swing: spin ? 20 : R(bowlCentre - (bowl === BowlerType.Fast ? 8 : 0), 12),
      seam: spin ? 20 : R(bowlCentre, 10),
      turn: spin ? R(bowlCentre, 10) : 5,
      drift: spin ? R(bowlCentre - 5, 12) : 5,
      variation: R(bowlCentre - 6, 12),
      stamina: R(82),
      repertoire: repertoire(bowl, rng),
    });
  }
  return p;
}

function repertoire(type, rng) {
  const all = DeliveryProfiles.for(type).map((p) => p.type);
  const stock = DeliveryProfiles.stock(type);
  const list = [stock];
  for (const d of all) {
    if (d === stock) continue;
    const D = DeliveryType;
    const chance = d === D.Doosra || d === D.Flipper || d === D.KnuckleBall || d === D.CarromBall ? 0.35 : 0.8;
    if (rng.chance(chance)) list.push(d);
  }
  return list;
}
