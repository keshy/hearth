import test from "node:test";
import assert from "node:assert/strict";
import { nearest } from "../site/hoops/ui/menu.js";

const box = (left, top, w = 100, h = 40) => ({ left, top, right: left + w, bottom: top + h });

test("arrows go to the nearest control that way", () => {
  const a = box(0, 0), b = box(120, 0), c = box(0, 60), d = box(120, 60), all = [a, b, c, d];
  assert.equal(nearest(a, all, 1, 0), b);
  assert.equal(nearest(a, all, 0, 1), c);
  assert.equal(nearest(d, all, 0, -1), b);
  assert.equal(nearest(d, all, -1, 0), c);
  assert.equal(nearest(a, all, -1, 0), null);
});

test("up from a button in the corner reaches the row above, however far across", () => {
  const go = box(900, 300), chips = [box(20, 200), box(140, 200)];
  assert.equal(nearest(go, [go, ...chips], 0, -1), chips[1]);
});
