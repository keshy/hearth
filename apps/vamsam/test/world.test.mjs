// Cities, the map's projection, lips, and knowing when someone has finished.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanHome, placeText } from "../site/js/home.js";
import { follow, loudness, shapes, spread } from "../site/js/lips.js";
import { project } from "../site/js/map.js";
import { listenFor } from "../site/js/media.js";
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
