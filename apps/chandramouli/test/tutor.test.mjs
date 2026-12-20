// Prompt, replies, speech chunks and the chats index. Run: node --test apps/chandramouli/test/tutor.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";

import { ask, chunks, parse, partial, prompt, sources, system } from "../site/js/tutor.js";
import { cleanIndex, upsertIndex } from "../site/js/threads.js";
import { speakable, toBase64, wav } from "../site/js/voice.js";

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

test("turns with a recording or picture say so, and history remembers pictures", () => {
  const p = prompt([{ role: "kid", text: "look!", saw: "A crayon drawing of a cat." }, { role: "mouli", text: "Here it is!", drew: "a cat in space" }],
    { text: "", audio: true, photo: true });
  assert.match(p, /Adi: look! \[showed a picture: A crayon drawing of a cat\.\]/);
  assert.match(p, /Chandramouli: Here it is! \[drew a picture: a cat in space\]/);
  assert.match(p, /said something out loud \(the attached recording\)\.\nAdi shows you a picture \(attached\)\.$/);
  const s = system({ name: "Adi" });
  assert.match(s, /"heard"/);
  assert.match(s, /use_photo/);
  assert.match(s, /search Google/);
});

test("replies with search are found inside text, and pictures are checked", () => {
  const r = parse('Sure!\n```json\n{"heard":"draw a whale","reply":"Here comes a whale!","picture":{"prompt":"a happy blue whale","aspect":"2:1","use_photo":"yes"}}\n```');
  assert.equal(r.heard, "draw a whale");
  assert.deepEqual(r.picture, { prompt: "a happy blue whale", aspect: "4:3", usePhoto: false });
  assert.equal(parse('{"reply":"hi","picture":{"prompt":""}}').picture, null);
  assert.equal(parse('{"reply":"hi","picture":null}').picture, null);
  assert.deepEqual(sources([{ title: "nasa.gov", url: "https://vertexaisearch.cloud.google.com/x" }, { title: "nasa.gov", url: "https://b" }, { url: "javascript:alert(1)" }, { url: "https://kids.example.org/a" }]),
    [{ title: "nasa.gov", url: "https://vertexaisearch.cloud.google.com/x" }, { title: "kids.example.org", url: "https://kids.example.org/a" }]);
});

test("recordings become 16 kHz mono WAV", () => {
  const w = wav([new Float32Array(24000).fill(0.5), new Float32Array(24000).fill(-0.5)], 48000);
  const v = new DataView(w.buffer);
  assert.equal(new TextDecoder().decode(w.slice(0, 4)), "RIFF");
  assert.equal(v.getUint32(24, true), 16000);
  assert.equal(v.getUint16(22, true), 1);
  assert.equal(v.getUint32(40, true), 16000 * 2);
  assert.equal(v.getInt16(44, true), 16383);
  assert.equal(v.getInt16(w.length - 2, true), -16384);
  assert.equal(toBase64(new TextEncoder().encode("RIFF")), "UklGRg==");
});

test("half-written replies are read as they stream", () => {
  const raw = '{"heard": "why is the sky", "saw": "", "reply": "Great question! Sunlight is a \\"mix\\" of colours\\nand the air sca';
  assert.equal(partial(raw, "heard"), "why is the sky");
  assert.equal(partial(raw, "reply"), 'Great question! Sunlight is a "mix" of colours\nand the air sca');
  assert.equal(partial('{"reply": "Hi \\u00e9', "reply"), "Hi \u00e9");
  assert.equal(partial('{"reply": "Hi \\u00', "reply"), "Hi ");
  assert.equal(partial('{"heard": "x"', "reply"), "");
});

test("ask streams the reply and finishes with sources", async () => {
  const answer = JSON.stringify({ heard: "", saw: "", reply: "The sky is blue because of the air.", title: "Blue sky", emoji: "🌤", suggestions: ["Why?"], picture: null });
  const pieces = [answer.slice(0, 30), answer.slice(30, 55), answer.slice(55)];
  const body = pieces.map((t) => JSON.stringify({ text: t })).join("\n") + "\n" +
    JSON.stringify({ done: true, sources: [{ title: "nasa.gov", url: "https://nasa.gov/sky" }] }) + "\n";
  const seen = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    assert.equal(JSON.parse(init.body).stream, true);
    return new Response(body, { headers: { "Content-Type": "application/x-ndjson" } });
  };
  try {
    const out = await ask([], { text: "why is the sky blue?" }, { name: "Adi" }, (p) => seen.push(p.reply));
    assert.equal(out.reply, "The sky is blue because of the air.");
    assert.equal(out.title, "Blue sky");
    assert.deepEqual(out.sources, [{ title: "nasa.gov", url: "https://nasa.gov/sky" }]);
    assert.ok(seen.length === 3 && seen[1].length > 0 && seen[1].length < out.reply.length);
  } finally {
    globalThis.fetch = realFetch;
  }
});
