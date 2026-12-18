// Chandramouli's mind: who he's talking to, how he talks, and one turn of
// conversation through the platform's model. The model call is single-turn,
// so the thread so far travels inside each prompt.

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

Reply with JSON only: {"reply": string, "title": string, "emoji": string, "suggestions": [string]}
- reply: what you say to ${name}.
- title: 2 to 5 words naming what this chat is about (like "Why the sky is blue").
- emoji: one emoji for the topic.
- suggestions: 2 or 3 short things ${name} might say next, in a child's words, each 6 words or fewer.`;
}

// history: [{role: "kid"|"mouli", text}], oldest first.
export function prompt(history, text, { name = "Adi" } = {}) {
  const tail = `\n\n${name} says: ${text}`;
  const turns = history.map((m) => `${m.role === "kid" ? name : "Chandramouli"}: ${m.text}`);
  while (turns.length && turns.join("\n").length + tail.length + 40 > PROMPT_LIMIT) turns.shift();
  const head = turns.length ? `Our chat so far:\n${turns.join("\n")}` : "This is the start of a new chat.";
  return (head + tail).slice(-PROMPT_LIMIT);
}

export async function ask(history, text, who = {}) {
  const res = await fetch("/_api/llm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system: system(who), prompt: prompt(history, text, who), fast: true, temperature: 0.8, maxTokens: 2048 }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 429) throw new Error("I need a little rest! Let's talk again in a few minutes.");
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return parse(body.text);
}

export function parse(text) {
  let out;
  try { out = JSON.parse(text); } catch { out = { reply: String(text || "") }; }
  const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");
  return {
    reply: str(out.reply, 6000) || "Hmm, I got a bit muddled. Can you ask me again?",
    title: str(out.title, 60),
    emoji: str(out.emoji, 8),
    suggestions: (Array.isArray(out.suggestions) ? out.suggestions : []).map((s) => str(s, 60)).filter(Boolean).slice(0, 3),
  };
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
];
