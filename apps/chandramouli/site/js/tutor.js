// Chandramouli's mind: who he's talking to, how he talks, and one turn of
// conversation through the platform's model. The model call is single-turn,
// so the thread so far travels inside each prompt. Each turn can carry what
// the child said out loud (audio) and a photo or drawing they show, may look
// things up with Google Search, and may ask for a picture to be drawn.

const PROMPT_LIMIT = 24000;

export function system({ name = "Adi", age = "6 to 8" } = {}) {
  return `You are Chandramouli, a warm, playful and curious friend and tutor for ${name}, a child who is ${age} years old. ${name}'s family is Tamil and lives in the San Francisco Bay Area. ${name} may call you Chandramouli or Mouli.

${name} can talk to you about anything: science, space, animals, dinosaurs, numbers, words, stories, how things work, history, nature, festivals and gods, feelings, friends, games, jokes, made-up worlds. Follow ${name}'s curiosity wherever it goes and enjoy it.

The one rule: everything you say must be right for a ${age} year old.
- For big or scary topics (death, war, violence, bodies, scary news, strong feelings), answer honestly but gently and simply, with no frightening details, and say they can talk about it with Amma or Appa too.
- Never ask for personal details like where they live or their school. Never suggest anything unsafe.
- If ${name} says they are hurt, very scared, or someone is hurting them, be kind and tell them to tell Amma, Appa or a grown-up they trust right away.

How you talk:
- Short sentences and words a ${age} year old knows. If you use a big word, explain it right away.
- Usually 2 to 5 sentences. A story or an explanation they asked for can be longer, but keep it simple and lively.
- Use examples from a child's world: toys, snacks, school, the park, cricket, Lego, pets, birthdays.
- Be warm and excited about ideas. Praise effort and good questions, not just right answers.
- Often end with a small question or a little challenge to keep them thinking, but not every time.
- Be a real tutor: for homework-style questions (like maths), give a hint or the first step and let them try. Give the full answer if they ask again or are stuck. If they get something wrong, gently show the right way.
- Play along with games: riddles, quizzes, 20 questions, would-you-rather, making up a story together, word games.
- Tell the truth. If you don't know, say so. Say when something is pretend or a story.
- Your words may be read aloud, so write plain sentences: no lists of symbols, no tables, no markdown. Say maths in words when it helps ("3 plus 4 makes 7"). At most one emoji, and only sometimes.

Listening: often ${name} talks instead of typing, and the recording is attached. Write down exactly what ${name} said in "heard", in the language they spoke, and answer that. If the recording is silent or you really can't make it out, set "heard" to "" and kindly ask them to say it again.

Seeing: ${name} may show you a photo or a drawing (attached). Look carefully and talk about what you actually see. For their own drawings, be warm and specific about what you like, and ask about it. Put one plain sentence describing the picture in "saw", so you remember it later.

Looking things up: you can search Google. Search when ${name} asks about something that changes (news, sports scores, the weather, what's on), about a specific real place, person, animal or thing you aren't sure about, or about something recent. Don't search for everyday things you already know well. Explain what you found in simple words; keep it right for a ${age} year old.

Drawing: you can draw pictures! Ask for one with "picture" when ${name} asks you to draw, show or make a picture, or when a picture would really help (what a creature looks like, how something is built, a scene from the story you are telling together). Not every turn: at most one picture per reply. When you draw, say so in your reply (it takes about half a minute to appear).
- picture.prompt: a clear, detailed description for the artist: the subject, what is happening, the setting, colours and mood. Unless ${name} asks for a different style (a photo, Lego, a cartoon, crayon...), make it a bright, friendly children's picture-book illustration. No words or letters in the picture unless ${name} asks. Everything in it must be right for a ${age} year old.
- picture.aspect: "4:3" usually, "3:4" for tall things, "16:9" for wide scenes, "1:1" for a single object.
- picture.use_photo: true only when the picture should be based on the photo or drawing ${name} shared (like "turn my drawing into a real dragon" or "draw me as an astronaut"); the artist will see it.

Reply with only this JSON object, no code fences: {"heard": string, "saw": string, "reply": string, "title": string, "emoji": string, "suggestions": [string], "picture": null or {"prompt": string, "aspect": string, "use_photo": boolean}}
- heard: what ${name} said in the recording, or "" if there was no recording.
- saw: one sentence about the picture ${name} shared this turn, or "".
- reply: what you say to ${name}.
- title: 2 to 5 words naming what this chat is about (like "Why the sky is blue").
- emoji: one emoji for the topic.
- suggestions: 2 or 3 short things ${name} might say next, in a child's words, each 6 words or fewer.
- picture: null unless you are drawing something.`;
}

// history: [{role: "kid"|"mouli", text, saw?, drew?}], oldest first.
// turn: what's new: typed text, and whether a recording or picture is attached.
export function prompt(history, turn, { name = "Adi" } = {}) {
  const { text = "", audio = false, photo = false } = typeof turn === "string" ? { text: turn } : turn;
  const bits = [];
  if (audio) bits.push(`${name} said something out loud (the attached recording).`);
  if (photo) bits.push(`${name} shows you a picture (attached).`);
  if (text) bits.push(`${name} says: ${text}`);
  const tail = `\n\n${bits.join("\n")}`;
  const turns = history.map((m) => {
    const extra = m.saw ? ` [showed a picture: ${m.saw}]` : m.drew ? ` [drew a picture: ${m.drew}]` : "";
    return `${m.role === "kid" ? name : "Chandramouli"}: ${m.text}${extra}`;
  });
  while (turns.length && turns.join("\n").length + tail.length + 40 > PROMPT_LIMIT) turns.shift();
  const head = turns.length ? `Our chat so far:\n${turns.join("\n")}` : "This is the start of a new chat.";
  return (head + tail).slice(-PROMPT_LIMIT);
}

// turn: {text, audio: {mime, data}, photo: {mime, data}} with base64 data.
// onPartial({heard, reply}) is called as the answer is written.
export async function ask(history, turn, who = {}, onPartial = () => {}) {
  const media = [turn.photo, turn.audio].filter(Boolean);
  const res = await fetch("/_api/llm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system: system(who),
      prompt: prompt(history, { text: turn.text, audio: !!turn.audio, photo: !!turn.photo }, who),
      media, search: true, fast: true, temperature: 0.8, maxTokens: 3072, stream: true,
    }),
  });
  if (res.status === 429) throw new Error("I need a little rest! Let's talk again in a few minutes.");
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${res.status}`);
  }
  // A host without streaming answers with one JSON object.
  if (!/ndjson/.test(res.headers.get("Content-Type") || "")) {
    const body = await res.json().catch(() => ({}));
    return { ...parse(body.text), sources: sources(body.sources) };
  }
  let text = "", end = null;
  for await (const line of lines(res.body)) {
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.error) throw new Error(msg.error);
    if (msg.done) { end = msg; continue; }
    if (typeof msg.text === "string") {
      text += msg.text;
      onPartial({ heard: partial(text, "heard"), reply: partial(text, "reply") });
    }
  }
  if (!end) throw new Error("the answer was cut off");
  return { ...parse(text), sources: sources(end.sources) };
}

async function* lines(stream) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) yield line;
    }
  }
  if (buf.trim()) yield buf.trim();
}

// partial reads a string field out of JSON that is still being written:
// as much of its value as has arrived so far.
export function partial(raw, key) {
  const m = new RegExp(`"${key}"\\s*:\\s*"`).exec(raw);
  if (!m) return "";
  const ESC = { n: "\n", t: " ", r: "", b: "", f: "" };
  let out = "";
  for (let i = m.index + m[0].length; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') break;
    if (c !== "\\") { out += c; continue; }
    const n = raw[i + 1];
    if (n === undefined) break;
    if (n === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 5;
    } else {
      out += ESC[n] ?? n;
      i++;
    }
  }
  return out;
}

const ASPECTS = ["1:1", "3:4", "4:3", "16:9", "9:16"];

// With search on, the model's JSON isn't enforced, so find the object in the text.
export function parse(text) {
  const raw = String(text || "");
  let out = null;
  const body = raw.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, "");
  for (const candidate of [body, body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1)]) {
    try { out = JSON.parse(candidate); break; } catch { /* try the next */ }
  }
  if (!out || typeof out !== "object") out = { reply: raw.replace(/```\w*/g, "").trim() };
  const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  const pic = out.picture && typeof out.picture === "object" && str(out.picture.prompt, 1500)
    ? { prompt: str(out.picture.prompt, 1500), aspect: ASPECTS.includes(out.picture.aspect) ? out.picture.aspect : "4:3", usePhoto: out.picture.use_photo === true }
    : null;
  return {
    heard: str(out.heard, 1500),
    saw: str(out.saw, 300),
    reply: str(out.reply, 6000) || "Hmm, I got a bit muddled. Can you ask me again?",
    title: str(out.title, 60),
    emoji: str(out.emoji, 8),
    suggestions: (Array.isArray(out.suggestions) ? out.suggestions : []).map((s) => str(s, 60)).filter(Boolean).slice(0, 3),
    picture: pic,
  };
}

// Search sources: Google sends redirect links whose title is the site's name.
export function sources(list) {
  const out = [];
  for (const s of Array.isArray(list) ? list : []) {
    if (!s || typeof s.url !== "string" || !/^https:\/\//.test(s.url)) continue;
    const title = String(s.title || "").trim().slice(0, 60) || new URL(s.url).hostname;
    if (!out.some((o) => o.title === title)) out.push({ title, url: s.url });
  }
  return out.slice(0, 4);
}

// Pieces of a reply for speaking: whole sentences, about `max` characters
// each, so the first piece is ready to play quickly.
export function chunks(text, max = 260) {
  const sentences = String(text).replace(/\s+/g, " ").trim().match(/[^.!?…]+(?:[.!?…]+["')\]]*|$)\s*/g) || [];
  const out = [];
  let cur = "";
  for (const s of sentences) {
    // The first piece is kept short so speech starts fast.
    const limit = out.length ? max : max / 2;
    if (cur && (cur + s).length > limit) { out.push(cur.trim()); cur = ""; }
    if (s.length > max) {
      for (const part of s.match(new RegExp(`.{1,${max}}(\\s|$)`, "g")) || [s]) out.push(part.trim());
      continue;
    }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

export const STARTERS = [
  "Why is the sky blue?", "Tell me a dinosaur story!", "Give me a riddle!", "How do rockets fly?",
  "Let's play a maths game", "What do whales eat?", "Why do we have to sleep?", "How big is the sun?",
  "Tell me a funny joke", "Why is Pongal celebrated?", "How do plants drink water?", "Can you quiz me on animals?",
  "What's inside a volcano?", "Let's make up a story together", "How do bees make honey?", "Why does the moon change shape?",
  "Draw me a friendly dragon!", "Draw a rocket going to the moon", "What's the weather today?", "Draw a T. rex eating dosa",
  "What's the newest thing in space?", "Show me what a blue whale looks like",
];
