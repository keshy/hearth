import { el, shuffle } from "../dom.js";

// Everyone gets the secret word except the imposter, who only knows the
// category. Players take turns giving a clue, then vote. Each player's card
// is their private value; the host's private value also carries the answer
// so the host's device can count the votes and check the imposter's guess.
// Nothing in the shared state says who the imposter is until the reveal.
export const CATEGORIES = {
  animals: ["Animals", "elephant giraffe penguin kangaroo dolphin octopus tiger panda monkey zebra crocodile owl camel peacock shark butterfly snake rabbit squirrel turtle"],
  food: ["Food", "pizza ice cream pancake sandwich spaghetti popcorn cookie banana watermelon cheese chocolate burger noodles strawberry carrot apple cake soup mango corn"],
  tamil: ["South Indian food", "idli dosa vada pongal sambar rasam biryani payasam murukku laddu chapati upma appam kesari bonda curd rice uttapam halwa pani puri jalebi"],
  places: ["Places", "beach school hospital zoo library airport park museum castle jungle desert farm space station swimming pool temple playground supermarket volcano island cinema"],
  home: ["Things at home", "fridge bed toothbrush sofa television lamp pillow mirror clock umbrella washing machine blanket spoon bathtub door window broom kettle shoe candle"],
  sports: ["Sports and games", "cricket football tennis swimming basketball chess hide and seek badminton cycling skating hopscotch kabaddi karate running volleyball golf hockey bowling yoga carrom"],
  jobs: ["Jobs", "doctor teacher firefighter pilot chef farmer astronaut police officer dentist artist scientist builder singer nurse vet postman magician driver baker zookeeper"],
  vehicles: ["Things that move", "car bus train airplane bicycle boat rocket helicopter tractor submarine scooter ambulance fire truck auto rickshaw skateboard hot air balloon ship taxi truck horse"],
  nature: ["Nature", "rainbow volcano river mountain cloud thunder snow moon sun star forest waterfall ocean desert cave flower tree rain wind earthquake"],
  fun: ["Fun things", "birthday party balloon kite slide swing magic trick puppet robot dinosaur superhero pirate treasure dragon unicorn circus fireworks sandcastle bubbles teddy bear"],
};

const WORDS = Object.fromEntries(Object.entries(CATEGORIES).map(([k, [name, words]]) => [k, { name, words: splitWords(words) }]));

// Two-word names ("ice cream", "hide and seek") are written as one string
// above; this list keeps them whole.
function splitWords(s) {
  const multi = ["ice cream", "curd rice", "pani puri", "space station", "swimming pool", "washing machine", "hide and seek", "police officer",
    "fire truck", "auto rickshaw", "hot air balloon", "birthday party", "magic trick", "teddy bear"];
  let rest = ` ${s} `;
  const out = [];
  for (const m of multi) if (rest.includes(` ${m} `)) { out.push(m); rest = rest.replace(` ${m} `, " "); }
  return [...out, ...rest.trim().split(/\s+/).filter(Boolean)];
}

export const MAX_ROUNDS = 3;
export const norm = (w) => String(w || "").toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim().replace(/(es|s)$/, "");

export function deal(players, { category = "any" } = {}, pick = (n) => Math.floor(Math.random() * n)) {
  const keys = Object.keys(WORDS);
  const cat = WORDS[category] ? category : keys[pick(keys.length)];
  const word = WORDS[cat].words[pick(WORDS[cat].words.length)];
  const ids = players.map((p) => p.id);
  const imposter = ids[pick(ids.length)];
  // The imposter never goes first: they'd have nothing to go on.
  let order = shuffle(ids);
  if (order[0] === imposter) order = [...order.slice(1), imposter];
  const state = {
    category: WORDS[cat].name, order, phase: "look", seen: [], round: 1, turn: 0, clues: [],
    votes: {}, accused: null, imposter: null, word: null, guess: null, winner: null, why: "",
  };
  const priv = Object.fromEntries(ids.map((id) => [id, id === imposter ? { role: "imposter" } : { role: "crew", word }]));
  return { state, priv, answer: { imposter, word } };
}

export function seeCard(s, pid) {
  if (s.phase !== "look" || !s.order.includes(pid) || s.seen.includes(pid)) return null;
  const seen = [...s.seen, pid];
  return { ...s, seen, phase: seen.length === s.order.length ? "clues" : "look" };
}

// The host can move on if someone wandered off without looking.
export function startClues(s) {
  return s.phase === "look" ? { ...s, phase: "clues" } : null;
}

export function giveClue(s, pid, text) {
  const t = String(text || "").trim().replace(/\s+/g, " ");
  if (s.phase !== "clues" || s.order[s.turn] !== pid || t.length > 40) return null;
  const clues = [...s.clues, { pid, text: t || "🗣️ said it out loud", round: s.round }];
  const turn = s.turn + 1;
  if (turn < s.order.length) return { ...s, clues, turn };
  return { ...s, clues, turn: 0, phase: s.round >= MAX_ROUNDS ? "vote" : "decide" };
}

// After a round, anyone can call the vote or ask for one more round.
export function decide(s, more) {
  if (s.phase !== "decide") return null;
  return more ? { ...s, phase: "clues", round: s.round + 1 } : { ...s, phase: "vote" };
}

export function vote(s, pid, target) {
  if (s.phase !== "vote" || !s.order.includes(pid) || !s.order.includes(target) || pid === target) return null;
  return { ...s, votes: { ...s.votes, [pid]: target } };
}

// The most votes is accused; a tie means nobody is, and the imposter slips away.
export function tally(votes) {
  const n = {};
  for (const t of Object.values(votes)) n[t] = (n[t] || 0) + 1;
  const top = Math.max(0, ...Object.values(n));
  const leaders = Object.keys(n).filter((t) => n[t] === top);
  return { counts: n, accused: leaders.length === 1 ? leaders[0] : null };
}

// Host's device: once the votes are in (or the host closes voting), reveal.
export function close(s, answer, force = false) {
  if (s.phase !== "vote" || !answer) return null;
  const n = Object.keys(s.votes).length;
  if (!force && n < s.order.length) return null;
  if (force && n < Math.ceil(s.order.length / 2)) return null;
  const { accused } = tally(s.votes);
  if (accused === answer.imposter) return { ...s, accused, imposter: answer.imposter, phase: "guess" };
  return {
    ...s, accused, imposter: answer.imposter, word: answer.word, phase: "over", winner: "imposter",
    why: accused ? "The group voted out the wrong person!" : "The vote was a tie, so nobody was caught.",
  };
}

export function guessWord(s, pid, text) {
  if (s.phase !== "guess" || pid !== s.imposter || s.guess !== null) return null;
  return { ...s, guess: String(text || "").trim().slice(0, 40) };
}

export function judge(s, answer) {
  if (s.phase !== "guess" || s.guess === null || !answer) return null;
  const right = s.guess && norm(s.guess) === norm(answer.word);
  return {
    ...s, word: answer.word, phase: "over", winner: right ? "imposter" : "crew",
    why: right ? `Caught, but they guessed the word “${answer.word}”!` : s.guess ? `Their guess was “${s.guess}”.` : "They couldn't guess the word.",
  };
}

const PHASE_TURN = { look: null, decide: null, vote: null, over: null };

export default {
  id: "imposter",
  name: "Imposter",
  emoji: "🤫",
  blurb: "Everyone knows the secret word but one. Give clues, spot the imposter, and vote!",
  min: 3,
  max: 8,
  bots: false,
  settings: [{ id: "category", label: "Words", choices: [["any", "Any category"], ...Object.entries(WORDS).map(([k, v]) => [k, v.name])] }],
  start(players, settings = {}, host = players[0]?.id) {
    const { state, priv, answer } = deal(players, settings);
    return { state, private: { ...priv, [host]: { ...priv[host], answer } } };
  },
  status: (s) => (s.phase === "over" ? "over" : "playing"),
  turn(s) {
    if (s.phase in PHASE_TURN) return PHASE_TURN[s.phase];
    if (s.phase === "clues") return s.order[s.turn];
    if (s.phase === "guess") return s.guess === null ? s.imposter : null;
    return null;
  },
  outcome(s, players) {
    const who = players[s.imposter]?.name || "?";
    return s.winner === "imposter" ? `${who} was the imposter and wins! ${s.why} The word was “${s.word}”.` : `The crew caught ${who}! ${s.why} The word was “${s.word}”.`;
  },
  badge(s, pid) {
    if (s.phase === "over" && pid === s.imposter) return "🤫";
    if (s.phase === "vote" && s.votes[pid]) return "🗳️";
    if (s.phase === "look" && s.seen.includes(pid)) return "👀";
    return "";
  },
  auto(s, pid, priv) {
    if (!priv?.answer) return null;
    const n = close(s, priv.answer) || judge(s, priv.answer);
    return n && { state: n };
  },
  view: (ctx) => view(ctx),
};

function view({ state: s, me, priv, act, players, room }) {
  const name = (pid) => players[pid]?.name || "?";
  const playing = s.order.includes(me);
  const host = room.me === room.host;
  const kids = [];

  // Your card: hidden until you tap, so neighbours can't peek.
  if (playing && s.phase !== "over") kids.push(card(s, me, priv, act));

  if (s.phase === "look") {
    kids.push(el("p", { class: "im-banner" }, `Look at your card, then tap “Got it”. ${s.seen.length} of ${s.order.length} ready.`));
    if (host && s.seen.length < s.order.length) kids.push(el("button", { type: "button", class: "ghost small", onclick: () => act((st) => { const n = startClues(st); return n && { state: n }; }) }, "Start clues anyway"));
  }

  if (s.phase === "clues") {
    const who = s.order[s.turn];
    kids.push(el("p", { class: "im-banner" }, `Round ${s.round} of up to ${MAX_ROUNDS} · ${who === me ? "Your turn: give a clue!" : `${name(who)} is giving a clue…`}`));
    if (who === me) kids.push(clueForm(s, me, priv, act));
  }

  if (s.phase === "decide") {
    kids.push(el("p", { class: "im-banner" }, `Round ${s.round} done. Ready to vote, or one more round of clues?`),
      playing && el("div", { class: "row-btns" },
        el("button", { type: "button", class: "primary big", onclick: () => act((st) => { const n = decide(st, false); return n && { state: n }; }) }, "🗳️ Vote now"),
        el("button", { type: "button", class: "ghost", onclick: () => act((st) => { const n = decide(st, true); return n && { state: n }; }) }, "🔁 One more round")));
  }

  if (s.phase === "vote") {
    const mine = s.votes[me];
    const n = Object.keys(s.votes).length;
    kids.push(el("p", { class: "im-banner" }, mine ? `You voted for ${name(mine)}. Waiting for the others (${n} of ${s.order.length})…` : "Who is the imposter? Tap a player to vote."));
    if (playing) {
      kids.push(el("div", { class: "im-vote" }, s.order.filter((p) => p !== me).map((p) => el("button", {
        type: "button", class: `im-player${mine === p ? " on" : ""}`,
        onclick: () => act((st) => { const v = vote(st, me, p); return v && { state: v }; }),
      }, name(p)))));
    }
    if (host && priv?.answer && n < s.order.length && n >= Math.ceil(s.order.length / 2)) {
      kids.push(el("button", { type: "button", class: "ghost small", onclick: () => act((st) => { const c = close(st, priv.answer, true); return c && { state: c }; }) }, "Count the votes now"));
    }
  }

  if (s.phase === "guess") {
    kids.push(el("p", { class: "im-banner" }, `The crew caught ${name(s.imposter)}! ${s.imposter === me ? "One last chance: guess the secret word to steal the win." : `${name(s.imposter)} gets one guess at the word…`}`));
    if (s.imposter === me && s.guess === null) kids.push(guessForm(s, me, act));
    if (s.guess !== null) kids.push(el("p", { class: "muted" }, `They guessed “${s.guess || "…nothing"}”. Checking…`));
  }

  if (s.phase === "over") {
    kids.push(el("div", { class: `im-reveal ${s.winner}` },
      el("p", {}, "The secret word was"), el("strong", {}, s.word),
      el("p", {}, `${name(s.imposter)} was the imposter 🤫`)));
    if (Object.keys(s.votes).length) {
      const { counts } = tally(s.votes);
      kids.push(el("details", { class: "im-log", open: true }, el("summary", {}, "Votes"),
        el("ul", {}, Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([p, c]) => el("li", {}, `${name(p)}: ${c} vote${c > 1 ? "s" : ""}${p === s.imposter ? " 🤫" : ""}`)))));
    }
  }

  kids.push(el("p", { class: "im-cat" }, "Category: ", el("b", {}, s.category)));
  if (s.clues.length) {
    kids.push(el("div", { class: "im-clues" }, el("h3", {}, "Clues"), el("ol", {}, s.clues.map((c) => el("li", { class: s.phase === "over" && c.pid === s.imposter ? "imp" : "" },
      el("span", { class: "im-who" }, name(c.pid)), el("span", { class: "im-clue" }, c.text))))));
  }
  return el("div", { class: "imposter" }, kids);
}

function card(s, me, priv, act) {
  const imp = priv?.role === "imposter";
  const face = el("div", { class: "im-face", hidden: true },
    imp ? [el("span", { class: "im-big" }, "🤫"), el("strong", {}, "You are the imposter!"), el("p", {}, `You don't know the word. It's in “${s.category}”. Listen to the clues and blend in!`)]
      : [el("span", { class: "im-small" }, "The secret word is"), el("strong", {}, priv?.word || "?"), el("p", {}, "One player doesn't know it. Give clues that show you do, without giving it away!")]);
  const peek = el("button", { type: "button", class: "im-peek" }, "👀 Tap to see your card");
  peek.addEventListener("click", () => {
    const show = face.hidden;
    face.hidden = !show;
    peek.textContent = show ? "🙈 Hide" : "👀 Tap to see your card";
  });
  const box = el("div", { class: `im-card${imp ? " imp" : ""}` }, peek, face);
  if (s.phase === "look" && !s.seen.includes(me)) {
    box.append(el("button", { type: "button", class: "primary", onclick: () => act((st) => { const n = seeCard(st, me); return n && { state: n }; }) }, "✓ Got it"));
  }
  return box;
}

function clueForm(s, me, priv, act) {
  const input = el("input", { type: "text", maxlength: 40, placeholder: "Your clue (a word or two)", autocomplete: "off", autocapitalize: "off" });
  const send = (text) => act((st) => { const n = giveClue(st, me, text); return n && { state: n }; });
  const form = el("form", {
    class: "im-form", onsubmit: (e) => {
      e.preventDefault();
      const t = input.value.trim();
      if (!t) { input.setCustomValidity("Type a clue, or tap “Said it out loud”."); input.reportValidity(); return; }
      if (priv?.word && norm(t).split(" ").some((w) => w && norm(priv.word).split(" ").includes(w))) {
        input.setCustomValidity("That gives the word away! Try another clue.");
        input.reportValidity();
        return;
      }
      send(t);
    },
  }, input, el("button", { type: "submit", class: "primary" }, "Give clue"),
  el("button", { type: "button", class: "ghost", onclick: () => send("") }, "🗣️ Said it out loud"));
  input.addEventListener("input", () => input.setCustomValidity(""));
  setTimeout(() => input.focus(), 0);
  return form;
}

function guessForm(s, me, act) {
  const input = el("input", { type: "text", maxlength: 40, placeholder: "The secret word is…", autocomplete: "off", autocapitalize: "off" });
  setTimeout(() => input.focus(), 0);
  return el("form", {
    class: "im-form", onsubmit: (e) => {
      e.preventDefault();
      act((st) => { const n = guessWord(st, me, input.value); return n && { state: n }; });
    },
  }, input, el("button", { type: "submit", class: "primary" }, "Guess"),
  el("button", { type: "button", class: "ghost", onclick: () => act((st) => { const n = guessWord(st, me, ""); return n && { state: n }; }) }, "I don't know"));
}
