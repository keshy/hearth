// Reading what the models send back, and cutting speech into pieces.
import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonIn, loopPrompt, lookUp, soFar } from "../site/js/ask.js";
import { build } from "../site/js/model.js";
import { pieces } from "../site/js/speak.js";

test("JSON is found in fenced and chatty replies", () => {
  assert.deepEqual(jsonIn('```json\n{"a": 1}\n```'), { a: 1 });
  assert.deepEqual(jsonIn('Here you go: {"a": {"b": 2}} Hope that helps'), { a: { b: 2 } });
  for (const bad of ["", "no", "[1]", '{"a":', null]) assert.equal(jsonIn(bad), null);
});

test("a reply can be read while it's still being written", () => {
  const whole = '{"heard": "", "reply": "She said \\"come in\\".\\nThen caf\\u00e9.", "ask": []}';
  let last = "";
  for (let i = 0; i <= whole.length; i++) { const now = soFar(whole.slice(0, i), "reply"); if (now) { assert.ok('She said "come in".\nThen café.'.startsWith(now), JSON.stringify(now)); last = now; } }
  assert.equal(last, 'She said "come in".\nThen café.');
});

test("speech is cut at sentences, and loses nothing", () => {
  const text = "Come, sit. I sang while I cooked, you know! நல்லா இருக்கியா? " + "word ".repeat(120) + "end.";
  const out = pieces(text);
  assert.equal(out[0], "Come, sit.", "the first piece is short, so it starts soon");
  assert.ok(out.every((p) => p.length <= 240));
  assert.equal(out.join(" ").replace(/\s+/g, " "), text.replace(/\s+/g, " ").trim());
  assert.deepEqual(pieces("  "), []);
});

test("children are never looked up", async () => {
  const year = new Date().getFullYear() - 8, g = build({ a: { id: "a", tree: "t", name: "Mira Sekar", born: String(year) } }, [{ id: "t", name: "T", at: 1 }]);
  await assert.rejects(lookUp(g, g.get("a"), "", () => {}), /Children/);
});

test("a loop is told how the person moves", () => {
  assert.match(loopPrompt({ manner: "Raises one eyebrow." }, "idle", "photo"), /Raises one eyebrow\..*returns to the opening pose/s);
  assert.match(loopPrompt({}, "talk", "oil"), /oil painting.*lips move/s);
});
