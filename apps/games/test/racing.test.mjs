// The racing game's tracks, cars and computer drivers, without a browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import zlib from "node:zlib";
import { Track } from "../site/racing/js/core/track.js";
import { PLACES } from "../site/racing/js/core/places.js";
import { CARS, CAR } from "../site/racing/js/core/cars.js";
import { Car, carSpec, collide, H, ASSISTS, PANEL } from "../site/racing/js/core/physics.js";
import { Driver } from "../site/racing/js/core/driver.js";
import { pack, Race, Remote, DRAG_STRIP } from "../site/racing/js/core/race.js";
import { Input } from "../site/racing/js/input.js";

const site = new URL("../site/racing/", import.meta.url);
const open = (p) => fs.readFileSync(new URL(p, site));
const unzip = (p) => { const b = zlib.gunzipSync(open(p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const tracks = {};
function track(id, strip = null) {
  const p = `tracks/${id}/`;
  return tracks[strip ? `${id}-drag` : id] ||= new Track(JSON.parse(open(`${p}track.json`)), unzip(`${p}road.bin`), unzip(`${p}near.bin`), unzip(`${p}wide.bin`), JSON.parse(zlib.gunzipSync(open(`${p}extras.bin`))), strip);
}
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

test("keyboard and touch throttle let powerful cars creep before building speed", () => {
  for (const kind of ["keys", "touch"]) {
    const car = new Car(spec("gt3"), flat);
    const input = Object.assign(Object.create(Input.prototype), { set: { assist: "easy" }, pad: {}, touch: {}, kind });
    input.show(true);
    car.place(100);
    input.k.gas = input.touch.gas = 1;
    for (let frame = 1; frame <= 180; frame++) {
      input.read(1 / 60, car, null);
      for (let i = 0; i < 4; i++) car.step();
      if (frame === 30) assert.ok(car.speed > 0.25 && car.speed < 1.1, `${kind} makes a half-second press a small movement`);
    }
    assert.ok(car.speed > 6 && car.speed < 10, `${kind} builds speed when held`);
    assert.equal(car.in.gas, 1);
  }
});

test("Full help keeps acceleration progressive through the Agera's gears", () => {
  const car = new Car(spec("agera"), flat);
  const input = Object.assign(Object.create(Input.prototype), { set: { assist: "easy" }, pad: {}, touch: {}, kind: "keys" });
  input.show(true);
  car.place(100);
  input.k.gas = 1;
  const reached = new Map();
  const speeds = [75, 85, 135, 145];
  for (let frame = 1; frame <= 1200 && reached.size < speeds.length; frame++) {
    input.read(1 / 60, car, null);
    for (let i = 0; i < 4; i++) car.step();
    for (const speed of speeds) {
      if (car.speed * 3.6 >= speed && !reached.has(speed)) reached.set(speed, frame / 60);
    }
  }
  assert.equal(reached.size, speeds.length, "still accelerates past 145 km/h");
  const accelAt80 = (10 / 3.6) / (reached.get(85) - reached.get(75));
  const accelAt140 = (10 / 3.6) / (reached.get(145) - reached.get(135));
  assert.ok(accelAt80 > 3 && accelAt80 < 5, "pulls steadily in the middle gears");
  assert.ok(Math.abs(accelAt140 - accelAt80) < 1, "the accelerator delivers steady thrust as speed rises");
});

test("the car holds on a hill in drive and stops when reverse throttle is released", () => {
  const T = track("stelvio"), car = new Car(spec("gt3"), T);
  const advance = (seconds) => { for (let i = 0; i < seconds / H; i++) car.step(); };
  car.place(T.startAt + 6, -1.4);
  const start = car.p[2];
  const x = car.p[0];
  advance(10);
  assert.ok(Math.hypot(car.p[0] - x, car.p[2] - start) < 0.02);
  assert.ok(car.speed < 0.05);
  assert.equal(car.selectReverse(true), true);
  advance(2);
  assert.ok(Math.hypot(car.p[0] - x, car.p[2] - start) < 0.02, "selecting reverse does not move the car");
  car.in.gas = 0.5;
  advance(1.5);
  assert.ok(car.vf < -1, "pressing the accelerator backs up");
  car.in.gas = 0;
  advance(1);
  assert.ok(car.speed < 0.05, "releasing the accelerator stops reverse travel");
  const [stoppedX, , stoppedZ] = car.p;
  advance(5);
  assert.ok(Math.hypot(car.p[0] - stoppedX, car.p[2] - stoppedZ) < 0.02);
  assert.equal(car.gear, -1);
});

test("engine braking opposes motion when a car is rolling against its selected gear", () => {
  const car = new Car(spec("gt3"), flat);
  car.place(100, 0, -12);
  for (let i = 0; i < 240; i++) car.step();
  assert.ok(car.vf > -11.7 && car.vf < -2, "coasting backwards in drive loses speed");
});

test("Some and None retain their quicker steering response", () => {
  for (const assist of ["sport", "pro"]) {
    const input = Object.assign(Object.create(Input.prototype), { set: { assist, sens: 0.85 }, pad: {}, touch: {}, kind: "keys" });
    const steer = (request, speed, frames, digital = true) => {
      for (let i = 0; i < frames; i++) input.steerTo(request, speed, 1 / 60, digital);
      return input.steer;
    };
    input.show(true);
    assert.ok(steer(1, 16, 4) < 0.18, "a brief tap is a nudge");
    steer(0, 16, 3);
    assert.ok(steer(-1, 16, 18) < -0.95, "holding the key reaches full lock around town speeds");
    assert.ok(steer(1, 16, 18) > 0.45, "the steering can switch sides on a series of bends");
    input.show(true);
    assert.ok(steer(1, 50, 60) <= 0.5, "a held key at 180 km/h remains limited");
    input.show(true);
    assert.ok(steer(1, 20, 10, false) > 0.9, "a full analog turn gets a quick response");
  }
});

function easyTurn(kind, speed, press, frames, travel = 1) {
  const car = new Car(spec("gt3"), flat);
  const input = Object.assign(Object.create(Input.prototype), { set: { assist: "easy", sens: 0.85 }, pad: {}, touch: {}, kind });
  input.show(true);
  car.place(1000, 0, speed / 3.6);
  let peakYaw = 0;
  for (let frame = 0; frame < frames; frame++) {
    input.k.right = frame < press;
    input.touch.steer = frame < press ? travel ** 1.35 : 0;
    input.read(1 / 60, car, null);
    for (let i = 0; i < 4; i++) {
      car.step();
      peakYaw = Math.max(peakYaw, Math.abs(car.w[1]) * 180 / Math.PI);
    }
  }
  return { lateral: Math.abs(car.p[0]), heading: Math.abs(Math.atan2(car.m[2], car.m[8])) * 180 / Math.PI, peakYaw };
}

test("Full assist turns a short key hold into a correction at road speed", () => {
  for (const speed of [60, 90]) {
    const { lateral, heading, peakYaw } = easyTurn("keys", speed, 18, 72);
    assert.ok(lateral > 0.45 && lateral < 1.55, `${speed} km/h: stays within the lane after a 0.3 second correction`);
    assert.ok(heading > 2 && heading < 6 && peakYaw < 24, `${speed} km/h: avoids a sudden swing`);
  }
});

test("Full assist ignores thumb jitter and preserves a slow hairpin on keyboard and touch", () => {
  assert.ok(easyTurn("touch", 60, 15, 72, 0.08).lateral < 0.02);
  const smallDrag = easyTurn("touch", 60, 15, 72, 0.35);
  assert.ok(smallDrag.lateral > 0.1 && smallDrag.lateral < 0.4 && smallDrag.heading < 1.5);
  for (const kind of ["keys", "touch"]) {
    assert.ok(easyTurn(kind, 25, 84, 84).heading > 65, `${kind}: holding the turn still reaches low-speed lock`);
  }
});

function keyboard() {
  const input = Object.assign(Object.create(Input.prototype), { set: { assist: "easy", sens: 0.85 }, pad: {}, touch: {}, kind: "keys" });
  input.show(true);
  return input;
}

function driveFrame(input, car) {
  input.read(1 / 60, car, null);
  for (let i = 0; i < 4; i++) car.step();
}

test("Full help catches the next bend promptly while the accelerator is held", () => {
  for (const id of ["gt3", "civicr", "mx5", "gtr"]) {
    const car = new Car(spec(id), flat), input = keyboard();
    car.place(1000, 0, 90 / 3.6);
    input.k.gas = 1;
    let previous = 0, entered, reversed;
    for (let frame = 0; frame < 70; frame++) {
      input.k.right = frame < 36;
      input.k.left = frame >= 36;
      driveFrame(input, car);
      const heading = Math.atan2(-car.v[0], car.v[2]);
      const angle = heading - previous;
      const turnRate = Math.atan2(Math.sin(angle), Math.cos(angle)) * 60 * 180 / Math.PI;
      previous = heading;
      if (frame < 36 && turnRate > 10) entered ??= frame / 60;
      if (frame >= 36 && turnRate < -10) reversed ??= (frame - 36) / 60;
    }
    assert.ok(entered <= 0.31, `${id} turns in promptly`);
    assert.ok(reversed <= 0.32, `${id} changes the path within a third of a second`);
  }
});

test("the handbrake initiates a slide the player can catch under throttle", () => {
  for (const [id, minimumSlide] of [["gt3", 11], ["civicr", 10.5]]) {
    const car = new Car(spec(id), flat), input = keyboard();
    car.place(1000, 0, 16);
    input.k.gas = 1;
    let peak = 0, releaseSpeed;
    for (let frame = 0; frame < 150; frame++) {
      input.k.left = frame < 43;
      input.k.right = frame >= 43 && Math.atan2(car.vl, car.vf) < -0.08;
      input.k.hand = frame >= 18 && frame < 39;
      driveFrame(input, car);
      if (frame === 38) releaseSpeed = car.speed;
      peak = Math.max(peak, Math.abs(Math.atan2(car.vl, car.vf)) * 180 / Math.PI);
    }
    assert.ok(peak > minimumSlide && peak < 35, `${id} breaks rear grip for a controlled slide`);
    assert.ok(Math.abs(car.vl) < car.vf * 0.06, `${id} straightens out as the player countersteers`);
    assert.ok(car.vf > releaseSpeed + 2, `${id} can accelerate away from the slide`);
  }
});

test("a front-wheel-drive car can turn back off the verge with the accelerator held", () => {
  const verge = Object.create(flat);
  verge.contact = (x, z, y, loc, o) => {
    flat.contact(x, z, y, loc, o);
    if (Math.abs(x) > 4.5) o.surf = { mu: 0.63, drag: 0.03, bump: 0 };
    return o;
  };
  const car = new Car(spec("civicr"), verge), input = keyboard();
  car.place(1000, 5.6, 17);
  car.v[0] = -3.2;
  input.k.left = input.k.gas = 1;
  for (let frame = 0; frame < 83; frame++) driveFrame(input, car);
  assert.ok(car.p[0] > -4.5 && car.v[0] > 0, "the car is moving back onto the road within 1.4 seconds");
  assert.ok(car.vf > 13 && car.in.gas === 1, "the driver can stay on the throttle through recovery");
});

test("every car can time a quarter-mile launch in the drag lane", () => {
  const T = track(DRAG_STRIP.track, DRAG_STRIP);
  assert.equal(T.at(DRAG_STRIP.start).y, T.at(DRAG_STRIP.start + DRAG_STRIP.distance).y);
  for (const { id } of CARS) {
    const race = new Race(T, { mode: "drag" }, [{ id: "me", car: id, kind: "me" }], { [id]: JSON.parse(open(`cars/${id}.json`)) });
    const me = race.me, input = keyboard();
    race.countdown(0.5);
    input.k.gas = 1;
    if (id === "gt3") {
      for (let frame = 0; frame < 120; frame++) { input.read(1 / 60, me.c, null); race.update(1 / 60); }
      assert.ok(me.prog > 0 && me.c.speed > 0);
      race.reset(me);
      assert.equal(race.phase, "count");
      assert.equal(me.prog, 0);
      assert.equal(me.c.speed, 0, "restarting restages the timing run from a standstill");
    }
    for (let frame = 0; frame < 2100 && !me.done; frame++) {
      input.read(1 / 60, me.c, null);
      race.update(1 / 60);
      assert.ok(me.c.loc.d + me.c.S.halfW < me.c.loc.half, `${id} holds the lane with the steering centred`);
    }
    assert.equal(race.total, 402.336);
    assert.ok(me.done > 8 && me.done < 30 && me.trapSpeed > 25, `${id} times out at the finish line with a trap speed`);
  }
});

test("a held arrow has enough steering for a Nordschleife bend at road speed", () => {
  const T = track("nordschleife");
  for (const { id } of CARS) {
    const car = new Car(spec(id), T);
    const input = Object.assign(Object.create(Input.prototype), { set: { assist: "easy", sens: 0.85 }, pad: {}, touch: {}, kind: "keys" });
    input.show(true);
    car.place(3241, 0, 90 / 3.6);
    input.k.left = 1;
    let turnStart, roadTurn = 0;
    for (let frame = 0; frame < 45; frame++) {
      input.read(1 / 60, car, null);
      for (let i = 0; i < 4; i++) car.step();
      if (frame === 23) turnStart = Math.atan2(car.v[0], car.v[2]);
      if (frame > 23) roadTurn += Math.abs(T.k[car.loc.i]) * Math.hypot(car.v[0], car.v[2]) / 60;
    }
    const headingChange = Math.atan2(car.v[0], car.v[2]) - turnStart;
    const pathTurn = Math.atan2(Math.sin(headingChange), Math.cos(headingChange));
    assert.ok(pathTurn >= roadTurn * 0.93, `${id} can bend at nearly the road's turn rate within 0.75 seconds`);
    assert.ok(Math.abs(car.loc.lat) < car.loc.half - car.S.halfW, `${id} stays on the road during the turn`);
  }
});

test("Easy arcade can brake and follow real bends with the accelerator held", () => {
  for (const [course, start, speed, distance, kind] of [
    ["monaco", 635, 100 / 3.6, 140, "keys"],
    ["haruna", 1850, 100 / 3.6, 185, "touch"],
    ["kolli", 48, 0, 455, "keys"],
  ]) {
    const T = course === "kolli" ? Object.assign(Object.create(track(course)), { wet: { ...Track.SURF.road, mu: 0.86, wet: 1 } }) : track(course);
    const race = new Race(T, { mode: "free" }, [{ id: "me", car: "gt3", kind: "me" }], { gt3: JSON.parse(open("cars/gt3.json")) });
    const e = race.me, c = e.c, input = keyboard();
    input.use(kind);
    c.place(start, 0, speed);
    T.locate(c.p[0], c.p[2], c.loc.i, c.loc);
    e.last = c.loc.s;
    e.prog = 0;
    input.k.gas = input.touch.gas = 1;
    let peakBrake = 0, bendSpeed;
    const apex = start + T.bendAhead(start, Math.min(distance, 150)).distance;
    for (let frame = 0; frame < 2280 && e.prog < distance; frame++) {
      // Correct six times a second with the same controls a player uses.
      // Keep the accelerator down and leave braking to Easy.
      if (frame % 10 === 0) {
        const point = T.at(c.loc.s + Math.min(19, Math.max(6, 5 + c.speed * 0.4)));
        const delta = Math.atan2(point.x - c.p[0], point.z - c.p[2]) - Math.atan2(c.m[2], c.m[8]);
        const error = Math.atan2(Math.sin(delta), Math.cos(delta));
        input.k.right = error < -0.035;
        input.k.left = error > 0.035;
        input.touch.steer = -Math.sign(error) * Math.min(1, Math.abs(error) * 4) ** 1.35;
      }
      input.read(1 / 60, c, null);
      race.update(1 / 60);
      peakBrake = Math.max(peakBrake, race.assistBrake);
      if (c.loc.s >= apex) bendSpeed ??= c.speed * 3.6;
      assert.ok(c.loc.d + c.S.halfW < c.loc.half, `${course} stays on the road`);
    }
    assert.ok(e.prog >= distance && peakBrake > 0.2, `${course} reaches the exit with automated braking`);
    assert.ok(c.hits.every(([strength]) => strength < 0.25), `${course} has no hard impacts`);
    assert.equal(c.in.gas, 1, "the accelerator is still held");
    assert.equal(c.in.brake, 0, "the player never pressed the brake");
    if (course === "monaco") assert.ok(bendSpeed > 53 && bendSpeed < 66, "Monaco: approaches the apex at a manageable speed");
  }
});

test("corner braking stays off during a deliberate slide and in Sport or Pro", () => {
  const T = track("monaco");
  const race = new Race(T, { mode: "free" }, [{ id: "me", car: "gt3", kind: "me" }], { gt3: JSON.parse(open("cars/gt3.json")) });
  const c = race.me.c, input = keyboard();
  for (const [assist, hand] of [["sport", 0], ["pro", 0], ["easy", 1]]) {
    c.place(690, 0, 95 / 3.6);
    T.locate(c.p[0], c.p[2], c.loc.i, c.loc);
    input.set.assist = assist;
    c.A = ASSISTS[assist];
    input.k.gas = input.k.right = 1;
    input.k.hand = hand;
    input.read(1 / 60, c, null);
    race.update(1 / 60);
    assert.equal(race.assistBrake, 0);
  }
});

test("reset rolls in a usable gear at recent on-road pace", () => {
  const T = track("nordschleife"), s = 5000;
  const race = new Race(T, { mode: "free", manual: true }, [{ id: "me", car: "nano", kind: "me" }], { nano: JSON.parse(open("cars/nano.json")) });
  const e = race.me, car = e.c;
  race.reset(e, s);
  assert.equal(car.vf, 14, "a fresh drive has a rolling fallback speed");
  e.ghost = 0;
  const observe = (speed) => {
    car.place(s, 0, speed);
    T.locate(car.p[0], car.p[2], car.loc.i, car.loc);
    e.last = car.loc.s;
    race.follow(e, 1);
  };
  observe(11);
  observe(17);
  const average = 11 + (17 - 11) * (1 - Math.exp(-1 / 3));
  observe(0);
  car.fuelCut = 0.04;
  race.reset(e, s);
  assert.ok(Math.abs(car.vf - average) < 0.01, "uses recent moving speed after a stop");
  assert.ok(car.gear > 1 && car.rpm < car.S.red * 0.8, "engages a gear for that speed even in manual mode");
  assert.equal(car.fuelCut, 0);

  const tightBend = T.k.findIndex((curvature) => Math.abs(curvature) > 0.065) * T.ds;
  assert.ok(tightBend > 0, "test track has a tighter bend");
  race.reset(e, tightBend);
  assert.ok(car.vf > 0 && car.vf < average, "slows the rolling reset when the road bends sharply");
});

test("light scrapes and hard crashes damage only the panels involved", () => {
  const car = new Car(spec("gt3"), flat), other = new Car(car.S, flat);
  car.place(100);
  for (let i = 0; i < 40; i++) {
    car.v[0] = 2;
    car.hitAt(-1, 0, 0.05, car.S.halfW, 0, 0.18, "rail");
  }
  assert.ok(car.damage[PANEL.left] > 0.03 && car.damage[PANEL.left] < 0.2, "consecutive contacts in one scrape leave light marks");
  assert.equal(car.damage[PANEL.right], 0);
  car.place(100, 0, 12);
  other.place(100 + car.S.lenF + car.S.lenR - 0.2);
  assert.ok(collide(car, other, true) > 10);
  assert.ok(car.damage[PANEL.front] > 0.8);
  assert.ok(other.damage[PANEL.rear] > 0.8);
  assert.equal(other.damage[PANEL.front], 0);
});

test("a hard landing damages the car and recovery preserves it for the rest of the run", () => {
  const car = new Car(spec("gt3"), flat);
  car.place(100);
  for (let i = 0; i < 240; i++) car.step();
  assert.ok(car.damage.every((value) => value === 0), "settling on the road causes no damage");
  car.p[1] += 5;
  for (let i = 0; i < 480; i++) car.step();
  assert.ok(car.hits.some(([strength, , , , kind]) => kind === "land" && strength > 0.8));
  assert.ok(car.damage[PANEL.front] > 0.5 && car.damage[PANEL.rear] > 0.5);

  const newRun = () => new Race(track("stelvio"), { mode: "free" }, [{ id: "me", car: "gt3", kind: "me" }], { gt3: JSON.parse(open("cars/gt3.json")) });
  const race = newRun(), recovered = race.me.c;
  recovered.damage[PANEL.front] = car.damage[PANEL.front];
  recovered.upside = 2;
  race.reset(race.me);
  assert.equal(recovered.damage[PANEL.front], car.damage[PANEL.front]);
  assert.ok(recovered.damage[PANEL.roof] >= 0.6);
  assert.ok(newRun().me.c.damage.every((value) => value === 0));
});

test("network snapshots carry damage across recovery and support older clients", () => {
  const car = new Car(spec("gt3"), flat), remote = new Remote(car.S, flat);
  car.place(100);
  car.damagePanel(PANEL.rear, 0.6);
  const snapshot = pack(car);
  remote.hear(snapshot.slice(0, 20), 1);
  assert.equal(remote.damage[PANEL.rear], 0);
  remote.hear(snapshot, 2);
  assert.equal(remote.damage[PANEL.rear], 0.6);
  remote.hear(snapshot.slice(0, 20), 3);
  assert.equal(remote.damage[PANEL.rear], 0.6);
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
