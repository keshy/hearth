// Reading what the models send back, and cutting speech into pieces.
import assert from "node:assert/strict";
import { test } from "node:test";
import { actPrompt, aloneIn, jsonIn, loopPrompt, lookUp, soFar, whyNot } from "../site/js/ask.js";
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
  assert.match(loopPrompt({ manner: "Raises one eyebrow." }, "photo"), /Raises one eyebrow\..*returns to the opening pose/s);
  assert.match(loopPrompt({}, "oil"), /oil painting.*mouth stays closed/s);
});

test("a child in the notes never reaches the video model", () => {
  assert.equal(aloneIn("Walks slowly, carrying a child on his back. Glances over his shoulder with an easy smile."), "Glances over his shoulder with an easy smile.");
  for (const s of ["Holds the baby close.", "Laughs with her grandchildren", "Winks at the little one!", "Has a boyish grin."]) assert.equal(aloneIn(s), "", s);
  assert.equal(aloneIn("Smiles at the person beside her. Reasons with her hands."), "Smiles at the person beside her. Reasons with her hands.");
  const all = loopPrompt({ manner: "Sways, holding a baby. Looks at the child and smiles." }, "photo");
  assert.doesNotMatch(all, /baby|child/i);
  assert.match(all, /Breathes gently/);
});

test("a refusal is put in plain words", () => {
  assert.match(whyNot("the video model declined: 1 videos were filtered out. Support codes: 17301594"), /thought there was a child/);
  assert.match(whyNot("the video model declined: Support codes: 15236754"), /famous/);
  assert.match(whyNot("the video model declined: Support codes: 64151117"), /turned it down/);
  assert.equal(whyNot("no video came back"), "no video came back");
});

test("the speaking clip has expressions, and leaves the lips and any children out", () => {
  const all = actPrompt({ manner: "Raises one eyebrow. Holds the baby close." }, "photo");
  assert.match(all, /nod.*eyebrows.*lips stay gently together.*Raises one eyebrow\..*returns to the opening pose/s);
  assert.doesNotMatch(all, /baby/);
});
