// Every weapon and piece of gear, with the numbers that make it play like it
// does in Counter-Strike. Distances are meters, times seconds, angles
// degrees, speeds meters per second, money dollars.
//
// dmg: damage per bullet before range and armor; pen: armor penetration
// (CS's armor ratio: with armor you take dmg * pen / 2); range: damage kept
// per 12.7 m (500 game units); rate: seconds between shots; spread: degrees
// of inaccuracy standing still, crouched, moving at full speed and in the
// air; kick: degrees each shot climbs and sways.

const U = 0.0254; // one Counter-Strike unit in meters

export const SLOTS = { primary: 1, secondary: 2, knife: 3, grenade: 4, c4: 5 };

// The reload times below are Counter-Strike's; here everyone's twice as quick.
const QUICK = 0.5;

const gun = (o) => ({ auto: false, pellets: 1, scope: null, side: "both", reserve: o.mag * 3, kick: { v: 0.6, h: 0.3 }, ...o, speed: o.speed * U, reload: o.reload * QUICK });

export const WEAPONS = {
  // Pistols
  glock: gun({ name: "Glock-18", kind: "pistol", slot: 2, side: "t", price: 200, dmg: 30, pen: 0.94, range: 0.85, rate: 0.15, mag: 20, reserve: 120, reload: 2.27, speed: 240, spread: { stand: 1.1, crouch: 0.9, move: 2.4, air: 6 }, kick: { v: 0.9, h: 0.25 }, kill: 300, model: "pistol" }),
  usp: gun({ name: "USP-S", kind: "pistol", slot: 2, side: "ct", price: 200, dmg: 35, pen: 1.01, range: 0.91, rate: 0.17, mag: 12, reserve: 24, reload: 2.2, speed: 240, spread: { stand: 0.6, crouch: 0.45, move: 2.2, air: 6 }, kick: { v: 1.0, h: 0.2 }, kill: 300, model: "pistol", silenced: true }),
  p250: gun({ name: "P250", kind: "pistol", slot: 2, price: 300, dmg: 38, pen: 1.28, range: 0.85, rate: 0.15, mag: 13, reserve: 26, reload: 2.2, speed: 240, spread: { stand: 0.9, crouch: 0.7, move: 2.5, air: 6 }, kick: { v: 1.2, h: 0.3 }, kill: 300, model: "pistol" }),
  tec9: gun({ name: "Tec-9", kind: "pistol", slot: 2, side: "t", price: 500, dmg: 33, pen: 1.81, range: 0.79, rate: 0.12, mag: 18, reserve: 90, reload: 2.5, speed: 240, spread: { stand: 1.3, crouch: 1.0, move: 2.0, air: 6 }, kick: { v: 1.0, h: 0.35 }, kill: 300, model: "smgpistol" }),
  fiveseven: gun({ name: "Five-SeveN", kind: "pistol", slot: 2, side: "ct", price: 500, dmg: 32, pen: 1.82, range: 0.81, rate: 0.15, mag: 20, reserve: 100, reload: 2.2, speed: 240, spread: { stand: 0.9, crouch: 0.7, move: 2.2, air: 6 }, kick: { v: 1.0, h: 0.3 }, kill: 300, model: "pistol" }),
  deagle: gun({ name: "Desert Eagle", kind: "pistol", slot: 2, price: 700, dmg: 63, pen: 1.86, range: 0.81, rate: 0.225, mag: 7, reserve: 35, reload: 2.2, speed: 230, spread: { stand: 0.8, crouch: 0.6, move: 4.0, air: 8 }, kick: { v: 3.5, h: 0.6 }, kill: 300, model: "deagle" }),
  // SMGs
  mac10: gun({ name: "MAC-10", kind: "smg", slot: 1, side: "t", price: 1050, dmg: 29, pen: 1.15, range: 0.8, rate: 0.075, auto: true, mag: 30, reserve: 100, reload: 2.6, speed: 240, spread: { stand: 1.6, crouch: 1.3, move: 2.2, air: 5 }, kick: { v: 0.55, h: 0.4 }, kill: 600, model: "mac10" }),
  mp9: gun({ name: "MP9", kind: "smg", slot: 1, side: "ct", price: 1250, dmg: 26, pen: 1.2, range: 0.87, rate: 0.07, auto: true, mag: 30, reserve: 120, reload: 2.1, speed: 240, spread: { stand: 1.4, crouch: 1.1, move: 2.0, air: 5 }, kick: { v: 0.5, h: 0.35 }, kill: 600, model: "smg" }),
  mp5: gun({ name: "MP5-SD", kind: "smg", slot: 1, price: 1500, dmg: 27, pen: 1.25, range: 0.81, rate: 0.08, auto: true, mag: 30, reserve: 120, reload: 2.6, speed: 235, spread: { stand: 1.2, crouch: 0.95, move: 1.8, air: 5 }, kick: { v: 0.45, h: 0.3 }, kill: 600, model: "mp5", silenced: true }),
  ump: gun({ name: "UMP-45", kind: "smg", slot: 1, price: 1200, dmg: 35, pen: 1.3, range: 0.75, rate: 0.09, auto: true, mag: 25, reserve: 100, reload: 3.5, speed: 230, spread: { stand: 1.4, crouch: 1.1, move: 2.2, air: 5 }, kick: { v: 0.7, h: 0.4 }, kill: 600, model: "smg" }),
  p90: gun({ name: "P90", kind: "smg", slot: 1, price: 2350, dmg: 26, pen: 1.38, range: 0.86, rate: 0.07, auto: true, mag: 50, reserve: 100, reload: 3.3, speed: 230, spread: { stand: 1.5, crouch: 1.2, move: 2.0, air: 5 }, kick: { v: 0.4, h: 0.35 }, kill: 300, model: "p90" }),
  // Shotguns
  nova: gun({ name: "Nova", kind: "shotgun", slot: 1, price: 1050, dmg: 26, pellets: 9, pen: 1.0, range: 0.7, rate: 0.88, mag: 8, reserve: 32, reload: 0.5, shellReload: true, speed: 220, spread: { stand: 4.5, crouch: 4.2, move: 5.5, air: 9 }, kick: { v: 4, h: 0.8 }, kill: 900, model: "shotgun" }),
  xm1014: gun({ name: "XM1014", kind: "shotgun", slot: 1, price: 2000, dmg: 20, pellets: 6, pen: 1.6, range: 0.7, rate: 0.35, mag: 7, reserve: 32, reload: 0.45, shellReload: true, speed: 215, spread: { stand: 4.2, crouch: 4.0, move: 5.5, air: 9 }, kick: { v: 2.6, h: 0.8 }, kill: 900, model: "shotgun" }),
  // Rifles
  galil: gun({ name: "Galil AR", kind: "rifle", slot: 1, side: "t", price: 1800, dmg: 30, pen: 1.55, range: 0.98, rate: 0.09, auto: true, mag: 35, reserve: 90, reload: 3.0, speed: 215, spread: { stand: 0.6, crouch: 0.45, move: 5, air: 9 }, kick: { v: 0.75, h: 0.45 }, kill: 300, model: "ak" }),
  famas: gun({ name: "FAMAS", kind: "rifle", slot: 1, side: "ct", price: 2050, dmg: 30, pen: 1.4, range: 0.96, rate: 0.09, auto: true, mag: 25, reserve: 90, reload: 3.3, speed: 220, spread: { stand: 0.55, crouch: 0.4, move: 5, air: 9 }, kick: { v: 0.7, h: 0.4 }, kill: 300, model: "famas" }),
  ak47: gun({ name: "AK-47", kind: "rifle", slot: 1, side: "t", price: 2700, dmg: 36, pen: 1.55, range: 0.98, rate: 0.1, auto: true, mag: 30, reserve: 90, reload: 2.5, speed: 215, spread: { stand: 0.45, crouch: 0.3, move: 6, air: 10 }, kick: { v: 1.0, h: 0.6 }, kill: 300, model: "ak" }),
  m4a4: gun({ name: "M4A4", kind: "rifle", slot: 1, side: "ct", price: 3100, dmg: 33, pen: 1.4, range: 0.97, rate: 0.09, auto: true, mag: 30, reserve: 90, reload: 3.1, speed: 225, spread: { stand: 0.4, crouch: 0.28, move: 5.5, air: 10 }, kick: { v: 0.85, h: 0.5 }, kill: 300, model: "m4" }),
  m4a1s: gun({ name: "M4A1-S", kind: "rifle", slot: 1, side: "ct", price: 2900, dmg: 38, pen: 1.4, range: 0.99, rate: 0.1, auto: true, mag: 20, reserve: 80, reload: 3.1, speed: 225, spread: { stand: 0.35, crouch: 0.25, move: 5.5, air: 10 }, kick: { v: 0.75, h: 0.4 }, kill: 300, model: "m4", silenced: true }),
  sg553: gun({ name: "SG 553", kind: "rifle", slot: 1, side: "t", price: 3000, dmg: 30, pen: 2.0, range: 0.98, rate: 0.09, auto: true, mag: 30, reserve: 90, reload: 2.8, speed: 210, spread: { stand: 0.4, crouch: 0.3, move: 5.5, air: 10 }, kick: { v: 0.9, h: 0.5 }, kill: 300, model: "sg", scope: [45] }),
  aug: gun({ name: "AUG", kind: "rifle", slot: 1, side: "ct", price: 3300, dmg: 28, pen: 1.8, range: 0.98, rate: 0.09, auto: true, mag: 30, reserve: 90, reload: 3.8, speed: 220, spread: { stand: 0.35, crouch: 0.25, move: 5.5, air: 10 }, kick: { v: 0.8, h: 0.45 }, kill: 300, model: "aug", scope: [45] }),
  // Snipers
  ssg08: gun({ name: "SSG 08", kind: "sniper", slot: 1, price: 1700, dmg: 88, pen: 1.7, range: 0.98, rate: 1.25, mag: 10, reserve: 90, reload: 3.7, speed: 230, spread: { stand: 3.5, crouch: 3.0, move: 6, air: 1.2, scoped: 0.06 }, kick: { v: 2.5, h: 0.3 }, kill: 300, model: "sniper", scope: [30, 12] }),
  awp: gun({ name: "AWP", kind: "sniper", slot: 1, price: 4750, dmg: 115, pen: 1.95, range: 0.99, rate: 1.46, mag: 5, reserve: 30, reload: 3.7, speed: 200, spread: { stand: 8, crouch: 7, move: 12, air: 14, scoped: 0.03 }, kick: { v: 4, h: 0.4 }, kill: 100, model: "awp", scope: [40, 10] }),
  // Melee
  knife: { name: "Knife", kind: "knife", slot: 3, side: "both", price: 0, dmg: 40, heavy: 65, rate: 0.4, heavyRate: 1.0, reach: 1.6, speed: 250 * U, kill: 1500, model: "knife" },
  // Grenades
  he: { name: "HE Grenade", kind: "grenade", slot: 4, price: 300, max: 1, dmg: 98, radius: 9, fuse: 1.6, speed: 245 * U, kill: 300, model: "frag" },
  flash: { name: "Flashbang", kind: "grenade", slot: 4, price: 200, max: 2, radius: 25, fuse: 1.6, speed: 245 * U, kill: 300, model: "flash" },
  smoke: { name: "Smoke Grenade", kind: "grenade", slot: 4, price: 300, max: 1, radius: 4.2, fuse: 1.8, last: 18, speed: 245 * U, kill: 300, model: "smoke" },
  // The bomb
  c4: { name: "C4 Explosive", kind: "c4", slot: 5, side: "t", price: 0, speed: 250 * U, model: "c4" },
};

export const GEAR = {
  kevlar: { name: "Kevlar Vest", price: 650 },
  helmet: { name: "Kevlar + Helmet", price: 1000 },
  defuser: { name: "Defuse Kit", price: 400, side: "ct" },
};

// Spare ammo, a magazine at a time, for the gun in that slot. You can carry
// up to twice what the gun comes with.
export const AMMO = {
  ammo1: { name: "Main gun ammo", slot: 1 },
  ammo2: { name: "Pistol ammo", slot: 2 },
};
export const ammoPrice = (w) => ({ pistol: 40, smg: 50, shotgun: 65, rifle: 80, sniper: 125 })[w?.kind] ?? 0;
export const maxReserve = (w) => (w?.reserve || 0) * 2;

// The buy menu, as Counter-Strike lays it out.
export const BUY_MENU = [
  { name: "Pistols", items: ["glock", "usp", "p250", "tec9", "fiveseven", "deagle"] },
  { name: "SMGs", items: ["mac10", "mp9", "mp5", "ump", "p90"] },
  { name: "Heavy", items: ["nova", "xm1014"] },
  { name: "Rifles", items: ["galil", "famas", "ak47", "m4a4", "m4a1s", "sg553", "aug", "ssg08", "awp"] },
  { name: "Gear", items: ["kevlar", "helmet", "defuser", "ammo1", "ammo2"] },
  { name: "Grenades", items: ["he", "flash", "smoke"] },
];

export const HITGROUP = { head: 4, chest: 1, stomach: 1.25, legs: 0.75 };
export const MAX_GRENADES = 4;
export const RUN_SPEED = 250 * U; // with the knife out
export const WALK_FRACTION = 0.52;
export const CROUCH_FRACTION = 0.34;

export const usableBy = (id, side) => {
  const w = WEAPONS[id] || GEAR[id] || AMMO[id];
  return w && (!w.side || w.side === "both" || w.side === side);
};
