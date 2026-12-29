// Cities, the map's projection, lips, and knowing when someone has finished.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHome, placeText } from "../site/js/home.js";
import { follow, loudness, shapes, spread } from "../site/js/lips.js";
import { project } from "../site/js/map.js";
import { listenFor } from "../site/js/media.js";
import { WORLD } from "../site/vendor/world/world.js";
import { cities, guess, search, whereIs } from "../site/js/places.js";

const book = await cities();

test("cities are found as people type and spell them", () => {
  const first = (q) => placeText(search(book, q)[0]);
  assert.equal(first("madur"), "Madurai, India");
  assert.equal(first("Madras"), "Chennai, India");
  assert.equal(first("karaikudi"), "Karaikkudi, India");
  assert.equal(first("fremont, cal"), "Fremont, United States");
  assert.equal(first("London"), "London, United Kingdom");
  assert.equal(first("london, canada"), "London, Canada");
  assert.deepEqual(search(book, "x"), []);
});

test("a place written freely is made out, or left alone", () => {
  assert.equal(guess(book, "Karaikudi, Tamil Nadu")?.country, "IN");
  assert.equal(guess(book, "a village by the river"), null);
  assert.equal(whereIs(book, { place: "Madurai" }).from, true);
  const lives = whereIs(book, { place: "Madurai", home: { city: "Sydney", country: "AU" } });
  assert.ok(!lives.from && lives.lat < -30, "a home without a position is looked up in its own country");
  assert.equal(whereIs(book, {}), null);
});

test("a home is a city and a country, and nothing closer", () => {
  assert.deepEqual(cleanHome({ city: " Madurai ", country: "in", lat: 9.923456, lng: 78.1, street: "12 North St" }), { city: "Madurai", country: "IN", lat: 9.92, lng: 78.1 });
  for (const bad of [null, {}, { city: "Madurai" }, { city: "Madurai", country: "India" }, "Madurai"]) assert.equal(cleanHome(bad), null);
});

test("the map puts places where they belong", () => {
  const [x, y] = project(0, 0), [ix, iy] = project(78, 10), [ax, ay] = project(151, -34);
  assert.ok(Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9);
  assert.ok(ix > 0 && iy < 0 && ax > ix && ay > 0, "north is up, east is right");
});

test("lips close for m, open for a, round for o, in Tamil too", () => {
  const [m, a, o] = shapes([..."mao"]).map((s) => s[0]);
  assert.ok(m[0] === 0 && a[0] > 0.6 && o[1] < 0);
  const [ma, , pa] = shapes([..."மா ப"]);
  assert.deepEqual(ma, [[0, 0]], "the vowel sign says the rest");
  assert.equal(pa.length, 0);
  const at = follow({ chars: [..."ma"], starts: [0, 0.2], ends: [0.2, 0.5] });
  assert.equal(at(0.05).open, 0);
  assert.ok(at(0.3).open > 0.5);
  assert.equal(at(3).open, 0, "and rest when it's over");
});

test("without timings, letters are spread over the sound", () => {
  const rate = 8000, sound = Float32Array.from({ length: rate * 2 }, (_, i) => (i > rate / 2 && i < rate * 1.5 ? Math.sin(i / 5) * 0.4 : 0));
  const t = spread("hello there", loudness(sound, rate), 2);
  assert.ok(t.starts[0] >= 0.4 && t.ends.at(-1) <= 1.65, `${t.starts[0]} to ${t.ends.at(-1)}`);
  assert.ok(t.starts.every((s, i) => !i || s >= t.starts[i - 1]));
});

test("it knows when someone has finished, in a quiet room or a noisy one", () => {
  const run = (level) => { const judge = listenFor({ pause: 1300 }); for (let t = 1; t < 20000; t += 60) { const r = judge(level(t), t); if (r.done) return { t, ...r }; } return null; };
  for (const [room, voice] of [[0.0005, 0.05], [0.002, 0.012], [0.012, 0.09]]) {
    const r = run((t) => (t > 1000 && t < 4000 && t % 600 < 450 ? voice : room));
    assert.ok(r?.spoke && r.t > 4000 && r.t < 6200, `room ${room}: ${JSON.stringify(r)}`);
  }
  const silent = run(() => 0.0008);
  assert.ok(silent && !silent.spoke && silent.t > 9000);
});

test("India is drawn as India publishes it", () => {
  const arcs = WORLD.arcs.map((a) => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * WORLD.scale[0] + WORLD.translate[0], (y += dy) * WORLD.scale[1] + WORLD.translate[1]]); });
  const inside = (ring, lng, lat) => { const p = ring.flatMap((i) => (i < 0 ? [...arcs[~i]].reverse() : arcs[i])); let odd = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > lat) !== (p[j][1] > lat) && lng < ((p[j][0] - p[i][0]) * (lat - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd; return odd; };
  const country = (lng, lat) => WORLD.countries.filter(([, ps]) => ps.some((rings) => rings.filter((r) => inside(r, lng, lat)).length % 2)).map(([c]) => c).join();
  const india = { Muzaffarabad: [73.47, 34.37], Mirpur: [73.75, 33.15], Gilgit: [74.31, 35.92], Skardu: [75.63, 35.3], Hunza: [74.66, 36.33], Siachen: [77.1, 35.5], Shaksgam: [76.5, 36.1], "Aksai Chin": [79.5, 35.2], Demchok: [79.44, 32.7], Tawang: [91.87, 27.59], Walong: [97, 28.1], Srinagar: [74.81, 34.09], Leh: [77.58, 34.17], "Port Blair": [92.73, 11.67] };
  for (const [name, at] of Object.entries(india)) assert.equal(country(...at), "IN", name);
  for (const [c, at] of Object.entries({ PK: [73.05, 33.69], CN: [91.1, 29.65], NP: [85.3, 27.7], BT: [89.64, 27.47], BD: [90.4, 23.8] })) assert.equal(country(...at), c);
  for (const town of ["Muzaffarabad", "Gilgit", "Skardu", "Rawalakot"]) assert.equal(search(book, town)[0].country, "IN", town);
});
