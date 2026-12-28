// The scene needs a graphics card to run, but one mistake can be caught
// without: an attribute named like a word of the shader languages ("from" in
// WGSL, "out" in GLSL) breaks the drawing on just one of the two backends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("attributes have names no shader language uses", () => {
  const text = readFileSync(new URL("../site/js/scene.js", import.meta.url), "utf8");
  const read = [...text.matchAll(/\battribute\("(\w+)"/g)].map((m) => m[1]), written = [...text.matchAll(/\bput\("(\w+)"/g)].map((m) => m[1]).filter((n) => n !== "position");
  assert.ok(read.length > 4);
  for (const n of [...read, ...written]) assert.match(n, /^thread[A-Z]/);
  assert.deepEqual([...new Set(read)].sort(), [...new Set(written)].sort(), "every attribute read is also written");
});
