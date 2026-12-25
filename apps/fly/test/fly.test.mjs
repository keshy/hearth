import test from "node:test";
import assert from "node:assert/strict";
import { BIRD, newBird, offset, step, ahead } from "../site/js/flight.js";
import { sunElevation, grade, atLocalHour, localHour, clock, phase } from "../site/js/sky.js";
import { effects, describe, briefs, batchURL } from "../site/js/weather.js";
import { parsePhoton, photonURL, distanceKm } from "../site/js/search.js";
import { parsePlaces, overName, placesQuery } from "../site/js/places.js";
import { CITIES, REGIONS } from "../site/js/cities.js";
import { headPose, newNod, nodStep, gazeSteer, gazePitch } from "../site/js/headset.js";

const fly = (b, input, seconds, env = {}) => {
  const events = [];
  for (let t = 0; t < seconds; t += 1 / 60) events.push(step(b, input, 1 / 60, env));
  return events;
};

test("without flapping the bird glides down gently and moves forward", () => {
  const b = newBird({ lat: 37.8, lng: -122.4, height: 300, heading: 0 });
  fly(b, {}, 20, { ground: 0 });
  assert.ok(b.height < 275 && b.height > 230, `height ${b.height}`);
  assert.ok(Math.abs(b.speed - BIRD.cruise) < 1, "settles to cruise");
  assert.ok(b.lat > 37.8, "flew north");
  assert.ok(!b.perched);
});

test("flapping speeds up; stopping lets it slow back down", () => {
  const b = newBird({ lat: 0, lng: 0, height: 400 });
  fly(b, { flap: true }, 6, { ground: 0 });
  const fast = b.speed;
  assert.ok(fast > BIRD.cruise + 2, `flapping speed ${fast}`);
  fly(b, {}, 8, { ground: 0 });
  assert.ok(b.speed < fast - 2, `slowed to ${b.speed}`);
});

test("holding flap climbs; a dive trades height for speed", () => {
  const b = newBird({ lat: 0, lng: 0, height: 100 });
  const events = fly(b, { flap: true }, 10, { ground: 0 });
  assert.ok(b.height > 120, `climbed to ${b.height}`);
  const beats = events.filter((e) => e.flapped).length;
  assert.ok(beats >= 30 && beats <= 35, `wingbeats ${beats}`);
  const d = newBird({ lat: 0, lng: 0, height: 500 });
  fly(d, { pitch: -1 }, 5, { ground: 0 });
  assert.ok(d.speed > BIRD.cruise + 5, `dive speed ${d.speed}`);
});

test("steering banks and turns the right way", () => {
  const b = newBird({ lat: 0, lng: 0, height: 300, heading: 0 });
  fly(b, { steer: 1 }, 2, { ground: 0 });
  assert.ok(b.heading > 0.3 && b.heading < Math.PI, `heading ${b.heading}`);
  assert.ok(b.bank > 0.5);
  const l = newBird({ lat: 0, lng: 0, height: 300, heading: 0 });
  fly(l, { steer: -1 }, 2, { ground: 0 });
  assert.ok(l.heading > Math.PI, "turned left");
});

test("gliding into the ground perches; flapping takes off again", () => {
  const b = newBird({ lat: 0, lng: 0, height: 52 });
  const events = fly(b, {}, 60, { ground: 50 });
  assert.ok(events.some((e) => e.landed));
  assert.ok(b.perched);
  assert.equal(b.height, 50 + BIRD.clearance);
  fly(b, { steer: 1 }, 1, { ground: 50 });
  assert.ok(b.perched, "turning on a roof doesn't take off");
  fly(b, { flap: true }, 2, { ground: 50 });
  assert.ok(!b.perched && b.height > 52);
});

test("a wall ahead stops the bird instead of passing through", () => {
  const b = newBird({ lat: 0, lng: 0, height: 40, heading: Math.PI / 2 });
  const before = b.lng;
  const [e] = fly(b, {}, 1 / 60, { ground: 0, aheadGround: 120 });
  assert.ok(e.bonk);
  assert.equal(b.lng, before);
  const p = ahead(newBird({ lat: 0, lng: 0, height: 10, heading: 0 }), 1);
  assert.ok(p.lat > 0 && Math.abs(p.lng) < 1e-9);
});

test("pace and wind scale how far the bird goes", () => {
  const slow = newBird({ lat: 0, lng: 0, height: 500 });
  const fast = newBird({ lat: 0, lng: 0, height: 500 });
  fly(slow, {}, 5, { ground: 0 });
  fly(fast, {}, 5, { ground: 0, pace: 3 });
  assert.ok(fast.lat / slow.lat > 2.9 && fast.lat / slow.lat < 3.1);
  const drift = newBird({ lat: 0, lng: 0, height: 500 });
  fly(drift, {}, 5, { ground: 0, wind: { e: 5, n: 0 } });
  assert.ok(drift.lng > 0);
  const o = offset(0, 0, 0, 111195);
  assert.ok(Math.abs(o.lat - 1) < 0.001);
});

test("sun is high at noon, below the horizon at midnight", () => {
  // San Francisco, 21 Dec 2026: local noon is 20:00 UTC.
  const noon = Date.UTC(2026, 11, 21, 20, 10);
  const e = sunElevation(noon, 37.77, -122.42);
  assert.ok(e > 26 && e < 32, `noon elevation ${e}`);
  assert.ok(sunElevation(Date.UTC(2026, 11, 22, 8), 37.77, -122.42) < -50);
  // Sydney midsummer noon is much higher.
  assert.ok(sunElevation(Date.UTC(2026, 11, 21, 1, 50), -33.86, 151.21) > 70);
});

test("the light grades from night to day", () => {
  const night = grade(-30);
  const day = grade(40);
  const golden = grade(3);
  assert.ok(night.bright < 0.4 && day.bright > 1);
  assert.ok(night.tint[2] > night.tint[0], "night is blue");
  assert.ok(golden.tint[0] > golden.tint[2], "golden hour is warm");
  assert.ok(grade(40, 1).bright < day.bright, "storms are darker");
  assert.equal(phase(-20).label, "Night");
  assert.equal(phase(30).label, "Daytime");
});

test("local hours convert to and from UTC", () => {
  const now = Date.UTC(2026, 11, 22, 0, 12); // 4:12 PM in San Francisco
  assert.ok(Math.abs(localHour(now, -28800) - 16.2) < 0.01);
  const sixPM = atLocalHour(now, -28800, 18);
  assert.equal(sixPM, Date.UTC(2026, 11, 22, 2, 0));
  assert.equal(clock(18.5), "6:30 PM");
  assert.equal(clock(0), "12:00 AM");
  assert.equal(clock(12.25), "12:15 PM");
});

test("weather becomes clouds, rain, haze and wind", () => {
  const fx = effects({ utc_offset_seconds: 3600, timezone: "Europe/Paris", current: { weather_code: 63, cloud_cover: 90, precipitation: 2, visibility: 6000, wind_speed_10m: 4, wind_direction_10m: 270, temperature_2m: 8 } });
  assert.equal(fx.label, "Rain");
  assert.ok(fx.rain >= 0.5 && fx.snow === 0);
  assert.ok(fx.clouds === 0.9 && fx.haze > 0.4);
  assert.ok(fx.wind.e > 3.9 && Math.abs(fx.wind.n) < 0.01, "a west wind blows east");
  assert.equal(fx.offset, 3600);
  const clear = effects({ current: { weather_code: 0, cloud_cover: 0, visibility: 40000 } });
  assert.equal(clear.rain + clear.snow + clear.haze, 0);
  assert.equal(describe(75).label, "Snow");
});

test("map labels keep famous places and neighbourhoods, not organisations", () => {
  const row = (name, desc, lng, lat, links) => ({ itemLabel: { value: name }, itemDescription: { value: desc }, loc: { value: `Point(${lng} ${lat})` }, links: { value: String(links) } });
  const res = { results: { bindings: [
    row("Paris", "capital and most populous city in France", 2.35, 48.85, 367),
    row("UNESCO", "specialised agency of the United Nations", 2.30, 48.84, 225),
    row("Eiffel Tower", "tower located on the Champ de Mars in Paris, France", 2.2945, 48.8584, 193),
    row("Louvre", "art and archeology museum in Paris, France", 2.3376, 48.8606, 171),
    row("Montmartre", "large hill in Paris's northern 18th arrondissement", 2.34, 48.886, 65),
    row("place de la Concorde", "square in the 8th arrondissement of Paris, France", 2.321, 48.865, 62),
    row("Le Marais", "historic district in Paris", 2.36, 48.859, 40),
    row("Alum Rock", "census-designated place in Santa Clara County, California", -121.83, 37.37, 20),
    row("Q12345", "tower", 2.3, 48.8, 10),
    row("Eiffel Tower", "tower", 2.29, 48.85, 5),
  ] } };
  const { landmarks, areas } = parsePlaces(res);
  assert.deepEqual(landmarks.map((l) => l.icon + l.name), ["🗼Eiffel Tower", "🏛️Louvre", "⛰️Montmartre", "⛲place de la Concorde"]);
  assert.deepEqual(areas.map((a) => a.name), ["Le Marais", "Alum Rock"]);
  assert.equal(landmarks[0].lat, 48.8584);
  assert.equal(overName({ address: { suburb: "Mission District", city: "San Francisco" } }), "Mission District, San Francisco");
  assert.match(placesQuery(1, 2), /Point\(2\.00000 1\.00000\)/);
});

test("cities where Google is flat get OpenStreetMap buildings", () => {
  const flat = CITIES.filter((c) => c.extrude).map((c) => c.id).sort();
  assert.deepEqual(flat, ["bengaluru", "cairo", "chennai", "delhi", "istanbul", "mumbai"]);
});

test("search suggestions come back named, placed and without repeats", () => {
  const res = { features: [
    { geometry: { coordinates: [-122.4808, 37.8322] }, properties: { name: "Golden Gate Bridge", country: "United States", osm_key: "highway" } },
    { geometry: { coordinates: [-122.4760, 37.8074] }, properties: { name: "Golden Gate Bridge", city: "San Francisco", state: "California", country: "United States", osm_key: "highway" } },
    { geometry: { coordinates: [-122.4760, 37.8074] }, properties: { name: "Golden Gate Bridge", city: "San Francisco", state: "California", country: "United States", osm_key: "highway" } },
    { geometry: { coordinates: [2.35, 48.85] }, properties: { name: "Paris", state: "Ile-de-France", country: "France", osm_key: "place" } },
    { geometry: { coordinates: [] }, properties: { name: "Nowhere" } },
  ] };
  const s = parsePhoton(res);
  assert.deepEqual(s.map((p) => [p.icon, p.name, p.detail]), [
    ["🛣️", "Golden Gate Bridge", "United States"],
    ["🛣️", "Golden Gate Bridge", "San Francisco, California, United States"],
    ["🏙️", "Paris", "Ile-de-France, France"],
  ]);
  assert.match(photonURL("eiffel", { lat: 48.85, lng: 2.29 }), /q=eiffel.*lat=48\.8500&lon=2\.2900/);
  const km = distanceKm({ lat: 37.7749, lng: -122.4194 }, { lat: 34.0522, lng: -118.2437 });
  assert.ok(km > 550 && km < 565, `SF to LA ${km}`);
});

test("city cards get the weather for every city in one request", () => {
  assert.match(batchURL([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }]), /latitude=1\.000%2C3\.000&longitude=2\.000%2C4\.000/);
  const [denver, oslo, singapore] = briefs([
    { current: { temperature_2m: -5.7, weather_code: 3, snow_depth: 0.12 } },
    { current: { temperature_2m: -1, weather_code: 73, snowfall: 0.4 } },
    { current: { temperature_2m: 30, weather_code: 0 } },
  ]);
  assert.deepEqual([denver.label, denver.snowOnGround, denver.snowing], ["Overcast", true, false]);
  assert.ok(oslo.snowing);
  assert.ok(!singapore.snowing && !singapore.snowOnGround);
  assert.equal(briefs({ current: { weather_code: 0 } }).length, 1, "a single place comes back as one object");
});

test("there are snowy cities for winter flights", () => {
  const snowy = CITIES.filter((c) => c.snowy);
  assert.ok(snowy.length >= 12);
  assert.ok(snowy.some((c) => c.region === "Americas") && snowy.some((c) => c.region === "Europe") && snowy.some((c) => c.region === "Asia"));
});

test("every city is placed and grouped", () => {
  const ids = new Set();
  for (const c of CITIES) {
    assert.ok(REGIONS.includes(c.region), c.id);
    assert.ok(Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180 && c.heading >= 0 && c.heading < 360, c.id);
    assert.ok(new Intl.DateTimeFormat("en", { timeZone: c.tz }), c.id);
    assert.ok(!ids.has(c.id), `duplicate ${c.id}`);
    ids.add(c.id);
  }
  assert.ok(CITIES.length >= 50);
});

const deg = (r) => Math.round((r * 180) / Math.PI) + 0;

test("a phone held level in a headset faces the horizon, and tilts read as pitch and roll", () => {
  const level = headPose(30, 0, -90, 90);
  assert.equal(deg(level.pitch), 0);
  assert.equal(deg(level.roll), 0);
  const down = headPose(30, 0, -70, 90);
  assert.equal(deg(down.pitch), -20);
  assert.equal(deg(down.yaw), deg(level.yaw));
  const tilted = headPose(30, 15, -90, 90);
  assert.equal(deg(tilted.roll), 15);
  assert.equal(deg(tilted.pitch), 0);
  // Turning on the spot turns the view by the same amount.
  assert.equal(deg(headPose(60, 0, -90, 90).yaw) - deg(level.yaw), -30);
  // The other landscape way round reads the same.
  const flipped = headPose(30, 0, 90, 270);
  assert.equal(deg(flipped.pitch), 0);
  assert.equal(deg(flipped.roll), 0);
});

test("a quick nod flaps once; a slow look down doesn't", () => {
  const nod = newNod();
  const flaps = [];
  // Head level, dips 20 degrees in 0.15 s, comes back up, then rests.
  const path = (t) => (t < 0.2 ? 0 : t < 0.35 ? -((t - 0.2) / 0.15) * 0.35 : t < 0.5 ? -0.35 + ((t - 0.35) / 0.15) * 0.35 : 0);
  for (let t = 0; t < 1.2; t += 1 / 60) if (nodStep(nod, path(t), t)) flaps.push(t);
  assert.equal(flaps.length, 1);
  // Two nods in a row are two wingbeats.
  for (let t = 1.2; t < 2.4; t += 1 / 60) if (nodStep(nod, path(t - 1.2), t)) flaps.push(t);
  assert.equal(flaps.length, 2);

  const slow = newNod();
  let any = false;
  for (let t = 0; t < 3; t += 1 / 60) any ||= nodStep(slow, -t * 0.3, t);
  assert.equal(any, false);
});

test("the bird turns toward where you look, but glances and gentle looks down don't steer", () => {
  assert.equal(gazeSteer(0.1, 0), 0);
  assert.ok(gazeSteer(0.6, 0) > 0);
  assert.ok(gazeSteer(-0.6, 0) < 0);
  assert.equal(gazeSteer(2, 0), 1);
  assert.equal(gazeSteer(-3, 0.5), 1, "wraps the short way round");
  assert.equal(gazePitch(-0.5), 0);
  assert.ok(gazePitch(-1.2) < 0);
  assert.equal(gazePitch(0.4), 0);
});
