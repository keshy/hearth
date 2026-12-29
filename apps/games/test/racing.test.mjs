// The racing game's tracks, cars and computer drivers, without a browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { Track } from "../site/racing/js/core/track.js";
import { PLACES } from "../site/racing/js/core/places.js";
import { CARS, CAR } from "../site/racing/js/core/cars.js";
import { Car, carSpec, H, ASSISTS } from "../site/racing/js/core/physics.js";
import { Driver } from "../site/racing/js/core/driver.js";

const site = new URL("../site/racing/", import.meta.url);
const open = (p) => fs.readFileSync(new URL(p, site));
const unzip = (p) => { const b = zlib.gunzipSync(open(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const tracks = {};
const track = (id) => tracks[id] ||= new Track(JSON.parse(open(`tracks/${id}/track.json`)), unzip(`tracks/${id}/road.bin`), unzip(`tracks/${id}/near.bin`), unzip(`tracks/${id}/wide.bin`), JSON.parse(zlib.gunzipSync(open(`tracks/${id}/extras.bin`))));
const spec = (id) => carSpec(CAR[id], JSON.parse(open(`cars/${id}.json`)));

// Miles of dead straight, flat road.
const flat = (() => {
  const T = Object.create(Track.prototype);
  T.style = {}; T.meta = { cell: 4 }; T.ground = () => 0; T.surfAt = () => 0; T.coverAt = () => 60; T.onSide = () => false; T.railOff = 1; T.hit = new Map(); T.loop = false; T.length = 60000; T.n = 20001; T.ds = 3;
  T.rail = [new Uint8Array(T.n), new Uint8Array(T.n)];
  T.locate = (x, z, h, o = {}) => Object.assign(o, { i: Math.max(0, Math.min(T.n - 1, Math.floor(z / 3))), s: z, lat: -x, d: Math.abs(x), half: 500, y: 0, tx: 0, tz: 1, bank: 0, flag: 0 });
  T.at = (s, lat = 0, o = {}) => Object.assign(o, { x: -lat, y: 0, z: s, tx: 0, tz: 1, bank: 0, i: Math.floor(s / 3), half: 500 });
  T.contact = (x, z, y, l, o) => { T.locate(x, z, 0, l); o.h = 0; o.surf = { mu: 1, drag: 0, bump: 0 }; return o; };
  return T;
})();

test("every track loads and its road sits on the ground", () => {
  for (const { id } of PLACES) {
    const T = track(id), o = {};
    assert.ok(T.length > 3000, id);
    let bad = 0;
    for (let s = 20; s < T.length - 20; s += 25) {
      T.at(s, 0, o);
      const l = T.locate(o.x, o.z);
      assert.ok(Math.abs(l.lat) < 0.3 && Math.abs(l.s - s) < 4, `${id} at ${s}: found ${l.s}, ${l.lat}`);
      if (!(T.flag[o.i] & 1) && Math.abs(T.ground(o.x, o.z) - o.y) > 0.9) bad++;
    }
    assert.ok(bad < 6, `${id}: ${bad} places where the ground isn't under the road`);
  }
});

test("cars match their real performance", () => {
  const out = [];
  for (const c of CARS) {
    const S = spec(c.id), car = new Car(S, flat, ASSISTS.easy);
    car.place(100); car.in.gas = 1;
    let t = 0, t100 = 0, top = 0;
    while (t < 150) { car.step(); t += H; if (!t100 && car.speed > 100 / 3.6) t100 = t; top = Math.max(top, car.speed); }
    car.place(100, 0, 100 / 3.6); car.in.gas = 0; car.in.brake = 1;
    const z0 = car.p[2]; for (let i = 0; i < 2400 && car.speed > 0.3; i++) car.step();
    out.push(`${c.id.padEnd(10)} 0-100 ${t100.toFixed(1)} s  top ${(top * 3.6).toFixed(0)}/${c.vmax}  100-0 ${(car.p[2] - z0).toFixed(1)} m`);
    if (!process.env.LOOSE) assert.ok(Math.abs(top * 3.6 - c.vmax) < c.vmax * 0.06, `${c.id} reaches ${(top * 3.6).toFixed(0)}, not ${c.vmax}`);
    assert.ok(Math.abs(car.p[0]) < 1, `${c.id} brakes straight`);
  }
  if (process.env.SHOW) console.log(out.join("\n"));
});

test("the brake stops in both directions, and only a deliberate shift selects reverse", () => {
  for (const id of ["gt3", "model3"]) {
    const car = new Car(spec(id), flat);
    const step = (seconds) => { for (let i = 0; i < seconds / H; i++) car.step(); };
    car.place(100, 0, 12);
    assert.equal(car.selectReverse(true), false);
    car.in.brake = 1;
    step(3);
    const stopped = car.p[2];
    step(2);
    assert.equal(car.gear, 1);
    assert.ok(Math.abs(car.p[2] - stopped) < 0.1, `${id} stays stopped in drive`);
    car.auto = false;
    car.changeGear(-1);
    assert.equal(car.gear, 1);
    assert.equal(car.selectReverse(true), true);
    car.in.brake = 0;
    car.in.gas = 1;
    step(3);
    assert.ok(car.vf < -1 && car.vf > -6, `${id} reverses at a controlled speed`);
    assert.equal(car.selectReverse(false), false);
    car.in.brake = 1;
    step(3);
    assert.equal(car.gear, -1);
    assert.ok(car.speed < 0.2, `${id} brakes even with the accelerator held in reverse`);
    assert.equal(car.selectReverse(false), true);
    car.in.brake = 0;
    step(2);
    assert.ok(car.vf > 1, `${id} drives forward again`);
  }
});

test("a parked car stays put", () => {
  const T = track("stelvio"), car = new Car(spec("golf"), T);
  car.place(2000); car.frozen = true;
  const p = [...car.p];
  for (let i = 0; i < 240 * 5; i++) car.step();
  assert.ok(Math.hypot(car.p[0] - p[0], car.p[1] - p[1], car.p[2] - p[2]) < 0.5);
});

for (const [id, cid] of [["nordschleife", "gt3"], ["monaco", "m720s"], ["stelvio", "mx5"], ["bigsur", "mustang"], ["jais", "aventador"], ["haruna", "ae86"], ["lofoten", "s90"], ["kolli", "swift"]]) {
  test(`a computer driver gets a ${CAR[cid].name} round ${id}`, () => {
    const T = track(id), car = new Car(spec(cid), T), D = new Driver(car, T, 1, 7);
    car.place(12);
    let t = 0, went = 0, last = car.loc.s ?? 0, off = 0, hits = 0, top = 0;
    const L = T.length - (T.loop ? 0 : 40);
    car.walls();
    last = car.loc.s;
    while (went < L - 30 && t < 900) {
      D.update(1 / 60, [car]);
      for (let k = 0; k < 4; k++) car.step();
      t += 1 / 60;
      let d = car.loc.s - last; if (T.loop) { if (d < -T.length / 2) d += T.length; if (d > T.length / 2) d -= T.length; }
      went += d; last = car.loc.s;
      if (Math.abs(car.loc.lat) > car.loc.half) off++;
      hits += car.hits.filter((h) => h[0] > 0.25).length; car.hits.length = 0; top = Math.max(top, car.speed);
      assert.ok(!car.broken && !car.lost, `lost at ${car.loc.s | 0} m, t ${t | 0}`);
    }
    if (process.env.SHOW) console.log(`${id} ${cid}: ${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}  avg ${((went / t) * 3.6).toFixed(0)} km/h  top ${(top * 3.6).toFixed(0)}  off ${(off / 60).toFixed(1)} s  hard hits ${hits}`);
    assert.ok(went > L - 40, `only got ${went | 0} of ${L | 0} m`);
    assert.ok(off / 60 < t * 0.05, `off the road for ${(off / 60).toFixed(1)} s`);
  });
}
