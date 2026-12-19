import { el } from "../dom.js";
import * as R from "./chess-rules.js";
import { ARMY_CHOICES, armyOf, look } from "./chess-armies.js";

const armies = (s) => s.armies || { w: "classic", b: "classic" };

// One piece in its side's army.
function piece(s, p, cls = "") {
  const c = R.colorOf(p);
  const { glyph, name, emoji } = look(armies(s)[c], p);
  const side = c === "w" ? "White" : "Black";
  return el("span", { class: `pc ${c}${emoji ? " army" : ""} ${cls}`.trim(), title: `${side} ${name}` }, glyph);
}

function move(state, m) {
  const pos = state.pos;
  const legal = R.legalMoves(pos).find((x) => x.from === m.from && x.to === m.to && (x.promo || "") === (m.promo || ""));
  if (!legal || state.result) return null;
  const next = R.apply(pos, legal);
  const seen = { ...state.seen };
  const k = R.key(next);
  seen[k] = (seen[k] || 0) + 1;
  const taken = { ...state.taken };
  if (next.captured) taken[pos.turn] = (taken[pos.turn] || "") + next.captured;
  delete next.captured;
  return {
    ...state,
    pos: next,
    seen,
    taken,
    moves: [...state.moves, R.san(pos, legal)],
    last: [legal.from, legal.to],
    result: R.result(next, seen),
  };
}

// Selection lives outside the room state: it's one player's own tapping.
let picked = null;
let promoting = null;

export default {
  id: "chess",
  name: "Chess",
  emoji: "♞",
  blurb: "The royal game, with every rule. Tap a piece, then tap where it goes.",
  min: 2,
  max: 2,
  bots: true,
  settings: [
    { id: "white", label: "♔ White army", choices: ARMY_CHOICES },
    { id: "black", label: "♚ Black army", choices: ARMY_CHOICES },
  ],
  start(players, settings = {}) {
    const pos = R.initial();
    const army = (v) => (armyOf(v) === armyOf("classic") ? "classic" : v);
    return { state: { white: players[0].id, black: players[1].id, armies: { w: army(settings.white), b: army(settings.black) }, pos, seen: { [R.key(pos)]: 1 }, taken: {}, moves: [], last: null, result: null } };
  },
  status: (s) => (s.result ? "over" : "playing"),
  turn: (s) => (s.result ? null : s.pos.turn === "w" ? s.white : s.black),
  outcome(s, players) {
    if (!s.result) return "";
    if (!s.result.winner) return `Draw: ${s.result.why}.`;
    const who = players[s.result.winner === "w" ? s.white : s.black]?.name || "?";
    return s.result.why === "resigned" ? `${who} wins: the other side resigned.` : `Checkmate! ${who} wins.`;
  },
  badge: (s, pid) => (pid === s.white ? "♔" : pid === s.black ? "♚" : ""),
  bot(state) {
    const m = R.botMove(state.pos);
    const next = m && move(state, m);
    return next ? { state: next } : null;
  },
  view({ state, me, act, rerender }) {
    const color = me === state.white ? "w" : me === state.black ? "b" : null;
    const myTurn = color && !state.result && state.pos.turn === color;
    const flip = color === "b";
    const legal = myTurn ? R.legalMoves(state.pos) : [];
    if (picked != null && (!myTurn || state.pos.b[picked] === "" || R.colorOf(state.pos.b[picked]) !== color)) picked = null;
    const targets = new Set(picked == null ? [] : legal.filter((m) => m.from === picked).map((m) => m.to));
    const checkSq = R.inCheck(state.pos) ? R.kingSquare(state.pos.b, state.pos.turn) : -1;

    const send = (m) => {
      picked = null;
      promoting = null;
      act((s) => { const n = move(s, m); return n && { state: n }; });
    };
    const tap = (sq) => {
      if (!myTurn) return;
      if (picked != null && targets.has(sq)) {
        const options = legal.filter((m) => m.from === picked && m.to === sq);
        if (options[0].promo) { promoting = { from: picked, to: sq }; rerender(); return; }
        send(options[0]);
        return;
      }
      picked = R.colorOf(state.pos.b[sq]) === color && legal.some((m) => m.from === sq) ? sq : null;
      rerender();
    };

    const squares = [];
    for (let i = 0; i < 64; i++) {
      const sq = flip ? 63 - i : i;
      const p = state.pos.b[sq];
      const r = Math.floor(sq / 8), f = sq % 8;
      const cls = ["sq", (r + f) % 2 ? "dark" : "light"];
      if (state.last?.includes(sq)) cls.push("last");
      if (sq === picked) cls.push("picked");
      if (targets.has(sq)) cls.push(p ? "target capture" : "target");
      if (sq === checkSq) cls.push("check");
      const label = p ? `${R.name(sq)} ${R.colorOf(p) === "w" ? "white" : "black"} ${look(armies(state)[R.colorOf(p)], p).name}` : R.name(sq);
      squares.push(el("button", { type: "button", class: cls.join(" "), "aria-label": label, onclick: () => tap(sq) },
        p ? piece(state, p) : "",
        (flip ? r === 0 : r === 7) ? el("i", { class: "file" }, R.FILES[f]) : "",
        (flip ? f === 7 : f === 0) ? el("i", { class: "rank" }, 8 - r) : ""));
    }
    const tray = (c) => el("div", { class: "tray" }, [...(state.taken[c] || "")].map((p) => piece(state, p)));

    const moves = [];
    for (let i = 0; i < state.moves.length; i += 2) moves.push(el("li", {}, `${state.moves[i]} ${state.moves[i + 1] || ""}`));

    const side = state.pos.turn === "w" ? "White" : "Black";
    const news = state.result ? "" : myTurn ? `Your move (${side})${checkSq >= 0 ? ": you're in check!" : ""}` : `${side} to move${checkSq >= 0 ? ": check!" : ""}`;
    return el("div", { class: "chess" },
      news && el("p", { class: "news" }, news),
      tray(flip ? "w" : "b"),
      el("div", { class: "chess-board" + (myTurn ? " live" : "") }, squares),
      tray(flip ? "b" : "w"),
      promoting && el("div", { class: "promo", role: "dialog", "aria-label": "Promote to" },
        el("span", {}, "Promote to"),
        [..."qrbn"].map((q) => el("button", { type: "button", class: "promo-pick", onclick: () => send({ ...promoting, promo: q }) }, piece(state, color === "w" ? q.toUpperCase() : q))),
        el("button", { type: "button", class: "ghost small", onclick: () => { promoting = null; rerender(); } }, "Cancel")),
      el("ol", { class: "movelist" }, moves),
      color && el("label", { class: "army-pick" }, `Your army (${color === "w" ? "white" : "black"}) `,
        el("select", {
          onchange: (e) => { const v = e.target.value; act((s) => ({ state: { ...s, armies: { ...armies(s), [color]: v } } })); },
        }, ARMY_CHOICES.map(([v, label]) => el("option", { value: v, selected: armies(state)[color] === v }, label)))),
      color && !state.result && el("button", {
        type: "button", class: "ghost small",
        onclick: () => confirm("Resign this game?") && act((s) => ({ state: { ...s, result: { winner: color === "w" ? "b" : "w", why: "resigned" } } })),
      }, "Resign"),
    );
  },
};
