// Computer players for Codenames. The house's Gemini gives clues and makes
// guesses like a thoughtful family player. If it can't be reached (no model,
// too many calls), a built-in list of word groups stands in: clues name a
// group ("animal 3"), or a first letter ("letter-b 1") as a last resort.

// Clue words (first is preferred) and the board words they point at.
export const GROUPS = [
  [["animal", "creature", "beast"], "ant bat bear bee camel cat chicken cow crab dinosaur dog dolphin donkey duck eagle elephant fish fox frog giraffe goat horse kangaroo kitten lion lizard monkey mouse octopus owl panda parrot peacock penguin pig rabbit shark sheep snail snake spider squirrel swan tiger turtle whale wolf worm zebra"],
  [["bird", "feathers", "flying"], "chicken duck eagle owl parrot peacock penguin swan feather wing nest egg"],
  [["underwater", "seaside", "marine"], "beach boat crab dolphin fish island mermaid ocean octopus sail sand sea shark shell ship wave whale anchor pirate"],
  [["fruit", "juicy"], "apple avocado banana cherry coconut grape lemon mango orange pear strawberry tomato"],
  [["food", "snack", "lunch"], "apple butter cake candy carrot cheese chocolate cookie corn cupcake egg honey jam jelly milk mushroom nut pickle pie pizza popcorn potato salt sandwich soup sugar toast tomato"],
  [["sweet", "dessert", "yummy"], "cake candy chocolate cookie cupcake honey jam jelly pie sugar strawberry"],
  [["space", "galaxy", "cosmos"], "astronaut comet earth moon planet rocket star sun telescope"],
  [["sky", "flying", "up"], "bird cloud comet kite moon rainbow star sun helicopter jet parachute balloon eagle"],
  [["weather", "forecast"], "cloud fog rain rainbow snow storm sun"],
  [["melody", "band", "song"], "bell drum flute guitar music piano trumpet violin whistle"],
  [["vehicle", "ride", "transport"], "bicycle boat bus car helicopter jet rocket ship tractor train truck wagon skate"],
  [["fairytale", "magic", "fantasy"], "angel castle crown dragon fairy ghost giant king knight mermaid palace prince queen unicorn vampire witch wizard"],
  [["royal", "royalty"], "castle crown king palace prince queen diamond gold knight"],
  [["spooky", "halloween", "scary"], "bat ghost spider vampire witch mask night cave"],
  [["kitchen", "cooking"], "bowl cup fork glass pan plate spoon sink"],
  [["clothes", "wear", "outfit"], "boot cap coat glove hat helmet jacket mask shoe sock"],
  [["classroom", "homework"], "book crayon glue paper pen pencil ruler scissors teacher computer library"],
  [["tool", "toolbox", "workshop"], "hammer nail ladder rope scissors brush broom needle magnet"],
  [["body", "face"], "eye hand heart nose teeth tooth tail wing bone"],
  [["home", "house", "furniture"], "bed blanket carpet chair chimney curtain door lamp pillow roof sink table wall window"],
  [["plant", "nature", "outdoors"], "garden grass leaf mushroom rose root tree forest cactus jungle"],
  [["hot", "burning", "heat"], "candle fire sun volcano torch match chimney"],
  [["cold", "winter", "freezing"], "ice igloo snow penguin"],
  [["toy", "play", "fun"], "balloon doll kite puzzle robot swing slide toy yo-yo dice"],
  [["sport", "game", "team"], "chess dice football card skate medal"],
  [["safari", "wild"], "elephant giraffe jungle lion monkey parrot snake tiger zebra"],
  [["farm", "farmer", "barn"], "chicken cow donkey goat horse pig sheep tractor corn"],
  [["insect", "bug", "creepy"], "ant bee butterfly spider worm snail"],
  [["wet", "splash", "drip"], "rain river sea ocean pond fountain bucket bubble soap wave water sink"],
  [["treasure", "shiny", "rich"], "coin diamond gold medal ring treasure crown bank"],
  [["glow", "bright", "shine"], "candle lamp light moon star sun torch fire"],
  [["birthday", "celebration"], "balloon cake clown circus party present gift candle"],
  [["round", "circle"], "coin circle clock wheel ring plate moon orange"],
  [["building", "place", "town"], "bank castle hospital library palace school shop temple tower zoo"],
  [["sharp", "pointy", "spiky"], "arrow needle pencil sword nail cactus tooth"],
].map(([clues, words]) => ({ clues, words: new Set(words.split(" ")) }));

// The game's rule: one word, not on the board, not part of a board word.
function okClue(word, board) {
  return /^[a-z][a-z'-]{0,23}$/.test(word) && !board.some((w) => w === word || w.includes(word) || word.includes(w));
}

const unrevealed = (s) => s.words.map((w, i) => ({ w, i })).filter((x) => !s.revealed[x.i]);

// fallbackClue picks the safest group for the team, or a first letter.
export function fallbackClue(s, key) {
  const board = unrevealed(s).map((x) => x.w);
  const colorOf = (w) => key[s.words.indexOf(w)];
  const mine = board.filter((w) => colorOf(w) === s.turn);
  let best = null;
  for (const g of GROUPS) {
    const hits = board.filter((w) => g.words.has(w));
    if (hits.some((w) => colorOf(w) === "assassin")) continue;
    const own = hits.filter((w) => colorOf(w) === s.turn);
    if (!own.length) continue;
    const others = hits.length - own.length;
    const score = own.length * 2 - others * 3;
    const used = new Set(s.log.map((l) => l.word));
    const word = g.clues.find((c) => okClue(c, board) && !used.has(c));
    // Count only as many as can be found before an innocent word risks it.
    const count = others ? Math.min(own.length, 2) : own.length;
    if (word && (!best || score > best.score)) best = { score, word, count: Math.min(count, 4) };
  }
  if (best && best.score > 0) return { word: best.word, count: best.count };
  const target = mine[Math.floor(Math.random() * mine.length)] || board[0];
  const word = [`letter-${target[0]}`, `first-letter-${target[0]}`, `begins-${target[0]}`].find((c) => okClue(c, board)) || `letter-${target[0]}`;
  return { word, count: 1 };
}

// fallbackGuesses ranks board words for a clue: group members, then first letters.
export function fallbackGuesses(s, clue) {
  const board = unrevealed(s).map((x) => x.w);
  const letter = /^(?:letter|first-letter|begins)-([a-z])$/.exec(clue.word)?.[1];
  if (letter) return board.filter((w) => w[0] === letter);
  const groups = GROUPS.filter((g) => g.clues.includes(clue.word));
  const hits = board.filter((w) => groups.some((g) => g.words.has(w)));
  return hits.length ? hits : board.filter((w) => w[0] === clue.word[0]).slice(0, 1);
}

async function llm(system, prompt) {
  const res = await fetch("/_api/llm", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ system, prompt, fast: true, temperature: 0.5, maxTokens: 1024 }),
  });
  if (!res.ok) throw new Error(`llm ${res.status}`);
  const { text } = await res.json();
  return JSON.parse(String(text).replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ""));
}

const SPY = `You are the spymaster in a family game of Codenames played by children aged about 6 to 10 with their parents.
Give a one-word clue that links as many of your team's words as you safely can (usually 2, sometimes 3, 1 if nothing links well).
Rules: the clue is one ordinary English word a 7 year old knows, in lowercase; it must not be any word on the board, contain one, or be part of one; no proper names, no rhymes or spelling tricks.
Stay far away from the assassin word, and avoid clues that also fit the other team's words or the neutral words.
Reply with JSON only: {"clue": string, "count": number, "targets": [string]}`;

const GUESS = `You are a guesser in a family game of Codenames played by children aged about 6 to 10 with their parents.
Your spymaster gave a clue: one word and a number, the number of board words it points to.
List the board words you think the clue points to, most likely first. List exactly the number given (or fewer if you really can't see more). Only use words from the board list.
Reply with JSON only: {"guesses": [string]}`;

export async function makeClue(s, key, valid) {
  const board = unrevealed(s);
  const byColor = (c) => board.filter((x) => key[x.i] === c).map((x) => x.w);
  const other = s.turn === "red" ? "blue" : "red";
  let feedback = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await llm(SPY, `Your team's words: ${byColor(s.turn).join(", ")}
${s.mode === "teams" ? `The other team's words: ${byColor(other).join(", ")}\n` : ""}Neutral words: ${byColor("neutral").join(", ")}
The assassin: ${byColor("assassin").join(", ")}
Clues already given: ${s.log.map((l) => `${l.word} ${l.count}`).join(", ") || "none"}${feedback}`);
      const word = String(out.clue || "").trim().toLowerCase();
      const count = Math.max(1, Math.min(4, Math.round(Number(out.count) || 1)));
      if (valid(word, count)) return { word, count };
      feedback = `\nYour last clue "${word}" wasn't allowed (it must be one word, not on the board and not part of a board word). Pick another.`;
    } catch {
      break;
    }
  }
  return fallbackClue(s, key);
}

// The guesser's plan for the current clue, asked for once.
const plans = new Map();
export async function planGuesses(s) {
  const id = `${s.words.join(",")}|${s.log.length}`;
  if (!plans.has(id)) {
    plans.set(id, (async () => {
      const board = unrevealed(s).map((x) => x.w);
      try {
        const mine = s.log.filter((l) => l.team === s.turn).slice(0, -1);
        const out = await llm(GUESS, `Clue: "${s.clue.word}" for ${s.clue.count === 0 ? "any number" : s.clue.count}
Board words: ${board.join(", ")}
${mine.length ? `Earlier clues for your team: ${mine.map((l) => `${l.word} ${l.count} (found: ${l.picks.filter((p) => p.color === l.team).map((p) => p.word).join(", ") || "nothing"})`).join("; ")}` : ""}`);
        const list = (Array.isArray(out.guesses) ? out.guesses : []).map((w) => String(w).trim().toLowerCase()).filter((w) => board.includes(w));
        if (list.length) return list;
      } catch { /* use the built-in groups */ }
      return fallbackGuesses(s, s.clue);
    })());
  }
  return plans.get(id);
}
