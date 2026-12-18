// Prompt, replies, speech chunks and the chats index. Run: node --test apps/chandramouli/test/tutor.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

import { chunks, parse, prompt, system } from "../site/js/tutor.js";
import { cleanIndex, upsertIndex } from "../site/js/threads.js";
import { speakable } from "../site/js/voice.js";

test("system prompt is about the child and the one rule", () => {
  const s = system({ name: "Adi" });
  assert.match(s, /Adi/);
  assert.match(s, /right for a 6 to 8 year old/);
  assert.match(s, /Amma or Appa/);
  assert.ok(s.length < 24000);
});

test("prompt carries the chat and keeps the newest turns", () => {
  assert.match(prompt([], "Why is the sky blue?"), /start of a new chat[\s\S]*Adi says: Why is the sky blue\?$/);
  const history = Array.from({ length: 400 }, (_, i) => ({ role: i % 2 ? "mouli" : "kid", text: `turn ${i} ${"blah ".repeat(30)}` }));
  const p = prompt(history, "and then?");
  assert.ok(p.length <= 24000);
  assert.ok(p.includes("turn 399") && !p.includes("turn 0 "));
  assert.ok(p.endsWith("Adi says: and then?"));
  assert.match(prompt([{ role: "mouli", text: "Hi!" }], "hello", { name: "Mira" }), /Chandramouli: Hi!\n\nMira says: hello/);
});

test("replies are parsed defensively", () => {
  const r = parse('{"reply":"Because of sunlight!","title":"Blue sky","emoji":"🌤️","suggestions":["Why red sunsets?","More!",3,"x","y"]}');
  assert.equal(r.reply, "Because of sunlight!");
  assert.deepEqual(r.suggestions, ["Why red sunsets?", "More!", "x"]);
  assert.equal(parse("not json").reply, "not json");
  assert.match(parse('{"reply":""}').reply, /muddled/);
});

test("speech chunks are whole sentences and start short", () => {
  const text = "The sky looks blue. Sunlight has all the colours in it! When it hits the air, the blue light bounces around the most. That's why we see blue everywhere. Isn't that cool? At sunset the light travels farther, so the reds and oranges win.";
  const c = chunks(text, 120);
  assert.equal(c.join(" "), text);
  assert.ok(c[0].length <= 120 && c.every((x) => x.length <= 120 + 60));
  assert.ok(c.every((x) => /[.!?]$/.test(x)), "every piece ends a sentence");
  assert.deepEqual(chunks("One word"), ["One word"]);
  assert.ok(chunks("a".repeat(700), 200).every((x) => x.length <= 200));
  assert.equal(speakable("Rockets go up! 🚀✨ Whoosh"), "Rockets go up! Whoosh");
});

test("chats index is cleaned, sorted and updated in place", () => {
  const list = cleanIndex([{ id: "b", title: "Bees", updated: 2 }, { id: "a", title: "Apes", updated: 5 }, { id: "BAD id" }, null]);
  assert.deepEqual(list.map((t) => t.id), ["a", "b"]);
  const next = upsertIndex(list, { id: "b", title: "Bees and honey", emoji: "🐝", updated: 9 });
  assert.deepEqual(next.map((t) => [t.id, t.title]), [["b", "Bees and honey"], ["a", "Apes"]]);
});
