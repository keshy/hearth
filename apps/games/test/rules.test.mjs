import { test } from "node:test";
import assert from "node:assert/strict";

import * as C from "../site/js/games/chess-rules.js";
import * as L from "../site/js/games/ludo.js";
import * as S from "../site/js/games/snakes.js";
import * as B from "../site/js/games/battleship.js";
import * as N from "../site/js/games/codenames.js";
import * as T from "../site/js/games/tictactoe.js";
import * as I from "../site/js/games/imposter.js";
import * as AI from "../site/js/games/codenames-ai.js";
import { ARMIES, look } from "../site/js/games/chess-armies.js";
import chessGame from "../site/js/games/chess.js";

const sq = (n) => (8 - Number(n[1])) * 8 + C.FILES.indexOf(n[0]);
function playSan(pos, ...moves) {
  for (const s of moves) {
    const m = C.legalMoves(pos).find((x) => C.san(pos, x).replace(/[+#]/, "") === s);
    assert.ok(m, `no move ${s}`);
    pos = C.apply(pos, m);
  }
  return pos;
}
function board(rows, turn = "w", castle = "") {
  const b = rows.join("").split("").map((c) => (c === "." ? "" : c));
  return { b, turn, castle, ep: -1, half: 0, full: 1 };
}

test("chess: openings, mate and draws", () => {
  const start = C.initial();
  assert.equal(C.legalMoves(start).length, 20);
  const mated = playSan(start, "f3", "e5", "g4", "Qh4");
  assert.deepEqual(C.result(mated), { winner: "b", why: "checkmate" });

  const stale = board(["k.......", "..Q.....", ".K......", "........", "........", "........", "........", "........"], "b");
  assert.equal(C.result(stale).why, "stalemate");
  assert.equal(C.result(board(["k.......", "........", ".K......", "........", "........", "........", "........", ".....N.."], "b")).why, "not enough pieces to checkmate");
});

test("chess: castling, en passant, promotion and notation", () => {
  let pos = board(["r...k..r", "pppppppp", "........", "........", "........", "........", "PPPPPPPP", "R...K..R"], "w", "KQkq");
  const castles = C.legalMoves(pos).filter((m) => m.castle).map((m) => C.san(pos, m)).sort();
  assert.deepEqual(castles, ["O-O", "O-O-O"]);
  pos = C.apply(pos, C.legalMoves(pos).find((m) => m.castle === "k"));
  assert.equal(pos.b[sq("g1")], "K");
  assert.equal(pos.b[sq("f1")], "R");
  assert.equal(pos.castle, "kq");

  // A rook under attack on f1 forbids castling through it.
  const blocked = board(["....kr..", "........", "........", "........", "........", "........", "........", "....K..R"], "w", "K");
  assert.equal(C.legalMoves(blocked).some((m) => m.castle), false);

  let ep = playSan(C.initial(), "e4", "a6", "e5", "d5");
  const take = C.legalMoves(ep).find((m) => m.enPassant);
  assert.equal(C.san(ep, take), "exd6");
  ep = C.apply(ep, take);
  assert.equal(ep.b[sq("d5")], "");
  assert.equal(ep.captured, "p");

  const promo = board([".......k", "P.......", "........", "........", "........", "........", "........", "K......."]);
  const options = C.legalMoves(promo).filter((m) => m.from === sq("a7"));
  assert.deepEqual(options.map((m) => m.promo).sort(), ["b", "n", "q", "r"]);
  assert.equal(C.san(promo, options.find((m) => m.promo === "q")), "a8=Q+");

  const knights = board(["k.......", "........", "........", "........", "........", "........", "........", "KN...N.."]);
  assert.ok(C.legalMoves(knights).map((m) => C.san(knights, m)).includes("Nbd2"));
});

test("chess: the computer takes a free queen", () => {
  const pos = board(["k.......", "........", "........", "...q....", "........", "........", "........", "K..R...."]);
  const m = C.botMove(pos);
  assert.equal(C.name(m.to), "d5");
});

test("ludo: the track and its rules", () => {
  assert.equal(L.TRACK.length, 52);
  assert.equal(new Set(L.TRACK.map((c) => c.join())).size, 52);
  const base = { seats: ["a", "b"], colors: [0, 2], tokens: [[-1, -1, -1, -1], [-1, -1, -1, -1]], turn: 0, phase: "roll", die: 0, sixes: 0, last: null, winner: null };

  let s = L.rollDie(base, 3);
  assert.equal(s.turn, 1, "no six, no move: turn passes");
  s = L.rollDie(base, 6);
  assert.equal(s.tokens[0][0], 0, "a single choice moves itself");
  assert.equal(s.turn, 0, "a six rolls again");
  assert.equal(s.phase, "roll");

  // Red lands on yellow's token (not a safe square) and sends it home.
  const hunt = { ...base, tokens: [[3, -1, -1, -1], [L.HOME - 1, L.HOME - 1, L.HOME - 1, 31]], phase: "roll" };
  assert.equal(L.square(0, 5), L.square(2, 31));
  const cap = L.rollDie(hunt, 2);
  assert.equal(cap.tokens[1][3], -1);
  assert.equal(cap.last.captured, 1);
  assert.equal(cap.turn, 0, "a capture earns another roll");

  // Safe squares protect.
  const safe = { ...base, tokens: [[5, -1, -1, -1], [L.HOME - 1, L.HOME - 1, L.HOME - 1, (8 - 26 + 52) % 52]] };
  assert.equal(L.square(2, safe.tokens[1][3]), 8);
  assert.equal(L.rollDie(safe, 3).tokens[1][3], safe.tokens[1][3]);

  // Home needs the exact roll; the last token home wins.
  const near = { ...base, tokens: [[L.HOME, L.HOME, L.HOME, 54], [-1, -1, -1, -1]] };
  assert.equal(L.rollDie(near, 3).turn, 1);
  const won = L.rollDie(near, 2);
  assert.equal(won.winner, 0);

  const third = L.rollDie({ ...base, sixes: 2, tokens: [[10, -1, -1, -1], [-1, -1, -1, -1]] }, 6);
  assert.equal(third.turn, 1);
  assert.match(third.last.note, /three sixes/);
});

test("snakes and ladders", () => {
  assert.deepEqual(S.cell(1), { row: 9, col: 0 });
  assert.deepEqual(S.cell(11), { row: 8, col: 9 });
  assert.deepEqual(S.cell(100), { row: 0, col: 0 });
  const s = { seats: ["a", "b"], pos: [0, 0], turn: 0, last: null, winner: null };
  let n = S.roll(s, 1);
  assert.equal(n.pos[0], 38);
  assert.equal(n.last.via, "ladder");
  assert.equal(n.turn, 1);
  assert.equal(S.roll({ ...s, pos: [97, 0] }, 6).pos[0], 97, "three over 100 bounces back three");
  assert.equal(S.roll({ ...s, pos: [97, 0] }, 5).pos[0], 78, "bounce to 98, then the snake");
  assert.equal(S.roll({ ...s, pos: [94, 0] }, 6).winner, 0);
  assert.equal(S.roll(s, 6).turn, 0);
});

test("battleship: shots are answered by the defender", () => {
  const fleet = [{ name: "Destroyer", size: 2, cells: [0, 1] }];
  let s = { seats: ["a", "b"], phase: "firing", ready: {}, turn: 0, shots: { a: [], b: [] }, pending: null, winner: null, reveal: {} };
  assert.equal(B.fire(s, "b", 5), null, "not b's turn");
  s = B.fire(s, "a", 0);
  assert.deepEqual(s.pending, { by: "a", at: 0 });
  assert.equal(B.answer(s, "a", fleet), null, "the shooter can't answer");
  s = B.answer(s, "b", fleet);
  assert.equal(s.shots.a[0].hit, true);
  assert.equal(s.turn, 1);
  s = B.answer(B.fire({ ...s, turn: 0 }, "a", 1), "b", fleet);
  assert.equal(s.shots.a[1].sunk.name, "Destroyer");
  assert.equal(s.winner, "a");
  assert.deepEqual(s.reveal.b, fleet);

  assert.equal(B.randomFleet().flatMap((x) => x.cells).length, 17);
  const next = B.botTarget([{ at: 44, hit: true }, { at: 45, hit: true }]);
  assert.ok([43, 46].includes(next), `follows the line, got ${next}`);
});

test("codenames: deal, clues and reveals", () => {
  const people = (n) => Array.from({ length: n }, (_, i) => ({ id: "p" + i }));
  const { state, key } = N.deal(people(4));
  assert.equal(state.mode, "teams");
  assert.equal(key.filter((c) => c === state.turn).length, 9);
  assert.equal(key.filter((c) => c === "assassin").length, 1);
  const spy = state.spymasters[state.turn];
  assert.equal(N.giveClue(state, spy, state.words[0], 2), null, "a board word isn't a clue");
  assert.equal(N.giveClue(state, spy, "two words", 2), null);
  let s = N.giveClue(state, spy, "zzzz", 1);
  assert.equal(s.guessesLeft, 2);
  const guesser = s.teams[s.turn].find((p) => p !== spy);
  assert.equal(N.guess(s, spy, 0), null, "spymasters don't guess");
  const own = key.indexOf(s.turn);
  s = N.reveal(N.guess(s, guesser, own), key);
  assert.equal(s.revealed[own], state.turn);
  assert.equal(s.guessesLeft, 1);
  const neutral = key.indexOf("neutral");
  s = N.reveal(N.guess(s, guesser, neutral), key);
  assert.notEqual(s.turn, state.turn, "a wrong card ends the turn");

  const coop = N.deal(people(2));
  assert.equal(coop.state.mode, "coop");
  let c = N.giveClue(coop.state, coop.state.spymasters.green, "zzzz", 1);
  const other = coop.state.teams.green[1];
  c = N.reveal(N.guess(c, other, coop.key.indexOf("assassin")), coop.key);
  assert.equal(c.winner, "nobody");
});

test("tic-tac-toe", () => {
  assert.deepEqual(T.winner([0, 0, 0, null, 1, 1, null, null, null]).line, [0, 1, 2]);
  assert.equal(T.winner([0, 1, 0, 0, 1, 1, 1, 0, 0]).seat, null);
  // The computer usually blocks an open line (it plays randomly a quarter of the time).
  let blocks = 0;
  for (let i = 0; i < 40; i++) if (T.botMove({ board: [0, 0, null, null, 1, null, null, null, null], turn: 1 }) === 2) blocks++;
  assert.ok(blocks > 20);
});

test("imposter: deal hides the imposter, clues, votes and the last guess", () => {
  const players = ["a", "b", "c", "d"].map((id) => ({ id }));
  for (let i = 0; i < 30; i++) {
    const { state, priv, answer } = I.deal(players, { category: "animals" });
    assert.notEqual(state.order[0], answer.imposter, "imposter never goes first");
    assert.equal(priv[answer.imposter].role, "imposter");
    assert.equal(priv[answer.imposter].word, undefined);
    assert.ok(!JSON.stringify(state).includes(answer.word), "the word isn't in the shared state");
    assert.ok(!JSON.stringify(state).includes("imposter\":\"" + answer.imposter));
  }
  const host = I.default.start(players, { category: "tamil" }, "c");
  assert.ok(host.private.c.answer, "the host keeps the answer");
  assert.equal(Object.values(host.private).filter((p) => p.answer).length, 1);
  assert.equal(host.state.category, "South Indian food");

  // Fix the deal: imposter d, word elephant, order a b c d.
  const answer = { imposter: "d", word: "elephant" };
  let s = { ...I.deal(players).state, order: ["a", "b", "c", "d"] };
  for (const p of ["a", "b", "c"]) s = I.seeCard(s, p);
  assert.equal(s.phase, "look");
  assert.equal(I.seeCard(s, "a"), null);
  s = I.seeCard(s, "d");
  assert.equal(s.phase, "clues");
  assert.equal(I.giveClue(s, "b", "trunk"), null, "not b's turn");
  for (const [p, c] of [["a", "trunk"], ["b", "grey"], ["c", "big"], ["d", ""]]) s = I.giveClue(s, p, c);
  assert.equal(s.phase, "decide");
  assert.equal(s.clues[3].text, "🗣️ said it out loud");
  s = I.decide(s, true);
  assert.equal(s.round, 2);
  for (const p of s.order) s = I.giveClue(s, p, "x");
  s = I.decide(s, false);
  assert.equal(s.phase, "vote");
  assert.equal(I.vote(s, "a", "a"), null, "no voting for yourself");
  s = I.vote(s, "a", "d");
  assert.equal(I.close(s, answer), null, "waits for every vote");
  assert.equal(I.close(s, answer, true), null, "closing early needs half the votes");
  s = I.vote(s, "b", "d");
  const early = I.close(s, answer, true);
  assert.equal(early.phase, "guess");
  s = I.vote(I.vote(s, "c", "a"), "d", "a");
  const tie = I.close(s, answer);
  assert.equal(tie.winner, "imposter", "a tie lets the imposter go");
  assert.equal(tie.word, "elephant");
  s = I.vote(s, "c", "d");
  s = I.close(s, answer);
  assert.equal(s.phase, "guess");
  assert.equal(s.imposter, "d");
  assert.equal(s.word, null, "word stays hidden while the imposter guesses");
  assert.equal(I.guessWord(s, "a", "x"), null);
  const right = I.judge(I.guessWord(s, "d", " Elephants "), answer);
  assert.equal(right.winner, "imposter");
  const wrong = I.judge(I.guessWord(s, "d", "hippo"), answer);
  assert.equal(wrong.winner, "crew");
  assert.equal(I.default.status(wrong), "over");
});

test("imposter: three rounds then a vote, and two-word names stay whole", () => {
  let s = { ...I.deal([{ id: "a" }, { id: "b" }, { id: "c" }]).state, order: ["a", "b", "c"], phase: "clues" };
  for (let r = 0; r < 3; r++) {
    for (const p of s.order) s = I.giveClue(s, p, "hm");
    if (s.phase === "decide") s = I.decide(s, true);
  }
  assert.equal(s.phase, "vote");
  assert.ok(I.CATEGORIES.tamil[1].includes("curd rice"));
  const words = new Set();
  for (let i = 0; i < 400; i++) words.add(I.deal([{ id: "a" }, { id: "b" }, { id: "c" }], { category: "vehicles" }).answer.word);
  assert.ok(words.has("hot air balloon") && words.has("truck") && !words.has("air"));
  assert.equal(I.tally({ a: "b", c: "b", b: "a" }).accused, "b");
});

test("chess: armies for each side, classic by default", () => {
  const players = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(chessGame.start(players).state.armies, { w: "classic", b: "classic" });
  assert.deepEqual(chessGame.start(players, { white: "english", black: "indian" }).state.armies, { w: "english", b: "indian" });
  assert.deepEqual(chessGame.start(players, { white: "nope" }).state.armies, { w: "classic", b: "classic" });
  for (const a of Object.values(ARMIES)) assert.deepEqual(Object.keys(a.pieces).sort(), ["b", "k", "n", "p", "q", "r"]);
  assert.deepEqual(look("indian", "R"), { glyph: "🐘", name: "Hathi", emoji: true });
  assert.equal(look("classic", "q").emoji, false);
});

test("codenames: computers take roles and play a whole game without a model", async () => {
  const people = [{ id: "kid" }, { id: "mum" }];
  const bots = [{ id: "r1", bot: true }, { id: "r2", bot: true }];
  for (let i = 0; i < 10; i++) {
    const { state } = N.deal([...people, ...bots], { spy: "computer" });
    assert.ok(bots.some((b) => b.id === state.spymasters.red) && bots.some((b) => b.id === state.spymasters.blue));
    assert.ok(state.teams.red.includes("kid") !== state.teams.red.includes("mum"), "one person per team");
    assert.equal(N.guesser({ ...state, turn: "red" }), state.teams.red.find((p) => !p.startsWith("r")));
    const coop = N.deal([{ id: "kid" }, { id: "r1", bot: true }], { spy: "people" }).state;
    assert.equal(coop.spymasters.green, "kid");
  }

  // Everyone a computer: play to the end with the built-in word groups.
  const all = [1, 2, 3, 4].map((n) => ({ id: "b" + n, bot: true }));
  const game = N.default;
  const { state, private: priv } = game.start(all, { spy: "any" });
  let s = state;
  let steps = 0;
  while (!s.winner && steps++ < 400) {
    const pid = game.turn(s);
    const upd = s.pending ? game.auto(s, pid, priv[pid]) : await game.bot(s, pid, priv[pid]);
    assert.ok(upd, `stuck at ${s.phase}`);
    s = upd.state;
  }
  assert.ok(s.winner, "the game ended");
  for (const l of s.log) assert.match(l.word, /^[a-z][a-z'-]*$/);
});

test("codenames: fallback clues are legal and avoid the assassin", () => {
  const words = ["cat", "dog", "cow", "pig", "sun", "moon", "star", "comet", "pizza", "cake", "ship", "train", "bus", "car", "drum", "piano", "king", "queen", "ghost", "witch", "rose", "tree", "ice", "snow", "coin"];
  const key = ["red", "red", "red", "assassin", "blue", "blue", "blue", "blue", ...Array(17).fill("neutral")];
  const s = { mode: "teams", words, revealed: Array(25).fill(null), turn: "red", log: [] };
  const clue = AI.fallbackClue(s, key);
  assert.ok(clue.count >= 1 && !words.some((w) => w.includes(clue.word) || clue.word.includes(w)), JSON.stringify(clue));
  const g = AI.GROUPS.find((x) => x.clues.includes(clue.word));
  assert.ok(!g || !g.words.has("pig"), "never points at the assassin");
  assert.match(clue.word, /^letter-[cd]$/, "cat, dog and cow share no safe group (pig is the assassin)");
  assert.deepEqual(AI.fallbackGuesses(s, { word: "letter-c", count: 1 }), ["cat", "cow", "comet", "cake", "car", "coin"]);
  assert.equal(AI.fallbackClue({ ...s, words: s.words.map((w) => (w === "pig" ? "rock" : w)) }, key).word, "animal");
  assert.ok(AI.fallbackGuesses(s, { word: "space", count: 3 }).includes("comet"));
});

test("codenames: computers ask the model, and retry a clue that breaks the rules", async () => {
  const words = ["cat", "dog", "cow", "pig", "sun", "moon", "star", "comet", "pizza", "cake", "ship", "train", "bus", "car", "drum", "piano", "king", "queen", "ghost", "witch", "rose", "tree", "ice", "snow", "coin"];
  const key = ["red", "red", "red", "assassin", "blue", "blue", "blue", "blue", ...Array(17).fill("neutral")];
  const calls = [];
  const replies = [{ clue: "stars", count: 2 }, { clue: "pets", count: 2, targets: ["cat", "dog"] }, { guesses: ["dog", "Cat", "unicorn"] }];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, o) => {
    calls.push(JSON.parse(o.body));
    return new Response(JSON.stringify({ text: "```json\n" + JSON.stringify(replies[calls.length - 1]) + "\n```" }));
  };
  try {
    const game = N.default;
    let s = { mode: "teams", bots: ["r1", "r2"], words, revealed: Array(25).fill(null), teams: { red: ["r1", "r2"], blue: ["b1", "b2"] },
      spymasters: { red: "r1", blue: "b1" }, turn: "red", phase: "clue", clue: null, guessesLeft: 0, pending: null, log: [], winner: null, why: "" };
    s = (await game.bot(s, "r1", key)).state;
    assert.deepEqual(s.clue, { word: "pets", count: 2 }, "\"stars\" contains \"star\", so it asks again");
    assert.match(calls[1].prompt, /wasn't allowed/);
    assert.match(calls[0].prompt, /The assassin: pig/);
    s = (await game.bot(s, "r2")).state;
    assert.equal(s.words[s.pending.i], "dog");
    s = game.auto(s, "r1", key).state;
    s = (await game.bot(s, "r2")).state;
    assert.equal(s.words[s.pending.i], "cat", "the plan is asked for once and followed");
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = real;
  }
});
