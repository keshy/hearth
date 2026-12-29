// The cars. Power, torque, weight, gears and top speed are the makers' figures
// for each model; grip and balance are chosen to suit.
//
// kw at rpmP, nm at rpmT, red: rev limit, kg with a driver aboard, wf: share of
// the weight on the front wheels, vmax km/h, v1: top of first gear km/h,
// mu: tyre grip, df: downforce (N per (m/s)²), snd: engine voice.

const C = (o) => ({ drive: "rwd", wf: 0.5, mu: 1.1, df: 0.3, gears: 6, h: 0.48, ...o });

export const CARS = [
  C({ id: "agera", maker: "Koenigsegg", name: "Agera RS", year: 2015, tier: "Hypercar", from: "Sweden", kw: 865, rpmP: 7800, nm: 1280, rpmT: 4100, red: 8250, kg: 1475, wf: 0.44, gears: 7, vmax: 447, v1: 92, mu: 1.36, df: 1.5, h: 0.4, engine: "5.0 V8 twin-turbo", snd: { cyl: 8, turbo: 1, deep: 0.5, rasp: 0.6 }, paint: null, by: "RongstadJ" }),
  C({ id: "one77", maker: "Aston Martin", name: "One-77", year: 2009, tier: "Hypercar", from: "Britain", kw: 559, rpmP: 7500, nm: 750, rpmT: 5000, red: 7600, kg: 1710, wf: 0.49, vmax: 354, v1: 88, mu: 1.24, df: 0.7, engine: "7.3 V12", snd: { cyl: 12, turbo: 0, deep: 0.35, rasp: 0.7 }, paint: "#0d3b3a", by: "tejou" }),
  C({ id: "aventador", maker: "Lamborghini", name: "Aventador SVJ", year: 2018, tier: "Hypercar", from: "Italy", kw: 566, rpmP: 8500, nm: 720, rpmT: 6750, red: 8700, kg: 1770, wf: 0.43, drive: "awd", gears: 7, vmax: 351, v1: 78, mu: 1.33, df: 1.5, h: 0.42, engine: "6.5 V12", snd: { cyl: 12, turbo: 0, deep: 0.2, rasp: 1 }, paint: "#16307c", by: "blackcube4" }),
  C({ id: "m720s", maker: "McLaren", name: "720S", year: 2017, tier: "Supercar", from: "Britain", kw: 530, rpmP: 7500, nm: 770, rpmT: 5500, red: 8100, kg: 1500, wf: 0.42, gears: 7, vmax: 341, v1: 80, mu: 1.28, df: 1.1, h: 0.41, engine: "4.0 V8 twin-turbo", snd: { cyl: 8, turbo: 0.8, deep: 0.35, rasp: 0.6, flat: 1 }, paint: "#f08a0c", by: "AndrewDeltoro" }),
  C({ id: "gt3", maker: "Porsche", name: "911 GT3 RS", year: 2015, tier: "Supercar", from: "Germany", kw: 368, rpmP: 8250, nm: 460, rpmT: 6250, red: 8800, kg: 1500, wf: 0.4, gears: 7, vmax: 310, v1: 78, mu: 1.33, df: 1.3, h: 0.43, engine: "4.0 flat-six", snd: { cyl: 6, turbo: 0, deep: 0.25, rasp: 0.9, boxer: 1 }, paint: "#ef5a12", by: "ChevroletSS" }),
  C({ id: "gtr", maker: "Nissan", name: "GT-R (R35)", year: 2017, tier: "Supercar", from: "Japan", kw: 419, rpmP: 6800, nm: 632, rpmT: 3600, red: 7100, kg: 1827, wf: 0.54, drive: "awd", vmax: 315, v1: 66, mu: 1.2, df: 0.6, engine: "3.8 V6 twin-turbo", snd: { cyl: 6, turbo: 1, deep: 0.6, rasp: 0.4 }, paint: "#c11218", by: "TGRRRR (from a model by PolyTigr)" }),
  C({ id: "r8", maker: "Audi", name: "R8 4.2", year: 2007, tier: "Supercar", from: "Germany", kw: 309, rpmP: 7800, nm: 430, rpmT: 4500, red: 8250, kg: 1635, wf: 0.44, drive: "awd", vmax: 301, v1: 72, mu: 1.17, df: 0.4, h: 0.44, engine: "4.2 V8", snd: { cyl: 8, turbo: 0, deep: 0.3, rasp: 0.75, flat: 0.6 }, paint: "#e9ecef", by: "IPfuentes" }),
  C({ id: "c7", maker: "Chevrolet", name: "Corvette Stingray (C7)", year: 2014, tier: "Supercar", from: "USA", kw: 343, rpmP: 6000, nm: 624, rpmT: 4600, red: 6600, kg: 1571, wf: 0.49, gears: 7, vmax: 290, v1: 88, mu: 1.17, df: 0.4, engine: "6.2 V8", snd: { cyl: 8, turbo: 0, deep: 1, rasp: 0.35 }, paint: "#17181b", by: "Martin Trafas" }),
  C({ id: "mustang", maker: "Ford", name: "Mustang Roush Stage 3", year: 2019, tier: "Sports", from: "USA", kw: 529, rpmP: 7000, nm: 827, rpmT: 4000, red: 7400, kg: 1880, wf: 0.55, vmax: 290, v1: 88, mu: 1.08, df: 0.3, h: 0.54, engine: "5.0 V8 supercharged", snd: { cyl: 8, turbo: 0.5, whine: 1, deep: 1, rasp: 0.5 }, paint: "#1420c8", by: "_the.render.box_" }),
  C({ id: "m3", maker: "BMW", name: "M3", year: 2016, tier: "Sports", from: "Germany", kw: 317, rpmP: 7000, nm: 550, rpmT: 3500, red: 7500, kg: 1595, wf: 0.52, gears: 7, vmax: 280, v1: 66, mu: 1.12, df: 0.25, h: 0.52, engine: "3.0 straight-six twin-turbo", snd: { cyl: 6, turbo: 0.7, deep: 0.45, rasp: 0.65 }, paint: "#0f3f98", by: "stefrolland" }),
  C({ id: "supra", maker: "Toyota", name: "GR Supra", year: 2020, tier: "Sports", from: "Japan", kw: 250, rpmP: 6000, nm: 500, rpmT: 3000, red: 6900, kg: 1570, wf: 0.5, gears: 8, vmax: 263, v1: 56, mu: 1.1, df: 0.2, engine: "3.0 straight-six turbo", snd: { cyl: 6, turbo: 0.7, deep: 0.5, rasp: 0.5 }, paint: "#d0101a", by: "thelightning" }),
  C({ id: "model3", maker: "Tesla", name: "Model 3 Performance", year: 2021, tier: "Sports", from: "USA", kw: 340, rpmP: 8000, nm: 639, rpmT: 3000, red: 18000, kg: 1920, wf: 0.48, drive: "awd", gears: 1, vmax: 261, v1: 261, mu: 1.07, df: 0.1, h: 0.44, engine: "Twin electric motors", ev: true, snd: { ev: 1 }, paint: "#eef0f2", by: "Ameer Studio" }),
  C({ id: "p930", maker: "Porsche", name: "911 Turbo (930)", year: 1975, tier: "Classic", from: "Germany", kw: 191, rpmP: 5500, nm: 343, rpmT: 4000, red: 6800, kg: 1215, wf: 0.39, gears: 4, vmax: 250, v1: 84, mu: 1.0, df: 0.15, engine: "3.0 flat-six turbo", snd: { cyl: 6, turbo: 1, deep: 0.5, rasp: 0.7, boxer: 1 }, paint: null, by: "Karol Miklas" }),
  C({ id: "ae86", maker: "Toyota", name: "Corolla Levin AE86", year: 1985, tier: "Classic", from: "Japan", kw: 96, rpmP: 6600, nm: 149, rpmT: 5200, red: 7700, kg: 1015, wf: 0.53, gears: 5, vmax: 195, v1: 54, mu: 0.98, df: 0.05, h: 0.5, engine: "1.6 twin-cam", snd: { cyl: 4, turbo: 0, deep: 0.25, rasp: 0.9 }, paint: "#eef0ee", by: "Martin Trafas" }),
  C({ id: "mx5", maker: "Mazda", name: "MX-5", year: 1990, tier: "Classic", from: "Japan", kw: 85, rpmP: 6500, nm: 136, rpmT: 5500, red: 7200, kg: 1030, wf: 0.51, gears: 5, vmax: 195, v1: 52, mu: 0.99, df: 0.05, h: 0.45, engine: "1.6 four", snd: { cyl: 4, turbo: 0, deep: 0.3, rasp: 0.7 }, paint: "#b3121d", by: "Lexyc16" }),
  C({ id: "punto", maker: "Fiat", name: "Punto GT", year: 1995, tier: "Classic", from: "Italy", kw: 98, rpmP: 5750, nm: 200, rpmT: 3000, red: 6500, kg: 1075, wf: 0.63, drive: "fwd", gears: 5, vmax: 200, v1: 50, mu: 0.95, df: 0.05, h: 0.53, engine: "1.4 turbo", snd: { cyl: 4, turbo: 0.9, deep: 0.4, rasp: 0.6 }, paint: null, by: "Karol Miklas" }),
  C({ id: "civicr", maker: "Honda", name: "Civic Type R", year: 2018, tier: "Everyday", from: "Japan", kw: 235, rpmP: 6500, nm: 400, rpmT: 2500, red: 7000, kg: 1455, wf: 0.62, drive: "fwd", vmax: 272, v1: 58, mu: 1.12, df: 0.35, h: 0.53, engine: "2.0 turbo", snd: { cyl: 4, turbo: 0.8, deep: 0.45, rasp: 0.6 }, paint: "#f3f4f4", by: "shindedhirendra780" }),
  C({ id: "golf", maker: "Volkswagen", name: "Golf 1.4 TSI", year: 2017, tier: "Everyday", from: "Germany", kw: 110, rpmP: 5000, nm: 250, rpmT: 1500, red: 6200, kg: 1345, wf: 0.6, drive: "fwd", gears: 7, vmax: 216, v1: 46, mu: 0.97, df: 0.05, h: 0.55, engine: "1.4 turbo", snd: { cyl: 4, turbo: 0.6, deep: 0.5, rasp: 0.25 }, paint: "#f2c811", by: "ArnaudGaidon" }),
  C({ id: "s90", maker: "Volvo", name: "S90 T6", year: 2017, tier: "Everyday", from: "Sweden", kw: 235, rpmP: 5700, nm: 400, rpmT: 2200, red: 6300, kg: 1955, wf: 0.57, drive: "awd", gears: 8, vmax: 250, v1: 48, mu: 1.0, df: 0.05, h: 0.55, engine: "2.0 turbo and supercharged", snd: { cyl: 4, turbo: 0.6, whine: 0.3, deep: 0.6, rasp: 0.2 }, paint: "#2a3440", by: "lazercar" }),
  C({ id: "swift", maker: "Suzuki", name: "Swift 1.2", year: 2018, tier: "Everyday", from: "India & Japan", kw: 66, rpmP: 6000, nm: 120, rpmT: 4400, red: 6500, kg: 985, wf: 0.62, drive: "fwd", gears: 5, vmax: 180, v1: 48, mu: 0.93, df: 0, h: 0.56, engine: "1.2 four", snd: { cyl: 4, turbo: 0, deep: 0.4, rasp: 0.4 }, paint: "#c9141e", by: "Casacade Models" }),
  C({ id: "nano", maker: "Tata", name: "Nano", year: 2009, tier: "Everyday", from: "India", kw: 28, rpmP: 5500, nm: 51, rpmT: 4000, red: 6000, kg: 710, wf: 0.42, gears: 4, vmax: 105, v1: 32, mu: 0.86, df: 0, h: 0.6, engine: "624 cc twin", snd: { cyl: 2, turbo: 0, deep: 0.5, rasp: 0.5 }, paint: "#f3c21b", by: "BumpkinCZ" }),
];
export const CAR = Object.fromEntries(CARS.map((c) => [c.id, c]));
export const TIERS = ["Hypercar", "Supercar", "Sports", "Classic", "Everyday"];

export const PAINTS = [
  ["Rosso", "#b80d16"], ["Tangerine", "#ef5a12"], ["Giallo", "#f2c40c"], ["Verde", "#2fa51d"], ["Racing green", "#0b3d2a"], ["Teal", "#0c6f77"],
  ["Riviera", "#1379c9"], ["Midnight", "#0f2358"], ["Violet", "#4b1c86"], ["Magenta", "#b5125f"], ["Bronze", "#7a4a22"], ["Champagne", "#c3ab82"],
  ["Silver", "#aeb4ba"], ["Graphite", "#3a3f45"], ["Black", "#0b0c0e"], ["Pearl", "#eef0f1"],
];

// A single number for comparing cars, from what decides lap times.
export function rating(c) {
  const pw = (c.kw / c.kg) * 1000;
  return Math.round(Math.min(999, 120 + Math.sqrt(pw) * 21 + (c.mu - 0.85) * 460 + c.df * 45));
}
