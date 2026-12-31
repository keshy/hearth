// Hardwood: the menus, and everything around a game while it's being played.
import { Game, STEP } from "./sim/game.js";
import { Stage, PLAYER_MARK_COLORS } from "./render/stage.js";
import { ink, TONES, HAIR, BEARDS, HAIR_COLORS, lookOf } from "./render/look.js";
import { Input } from "./ui/input.js";
import { KEYBOARD_ACTIONS, keyboardCode } from "./ui/keyboard.js";
import { Menu, feedbackOwnsFocus } from "./ui/menu.js";
import { Sound } from "./ui/sound.js";
import { Commentary } from "./ui/commentary.js";
import { newSeason, today, finishDay, standings, isOut, seasonMatchesLeague, ROUNDS } from "./season.js";

const $ = (s, root = document) => root.querySelector(s), ui = $("#ui"), hud = $("#hud");
const feedbackDock = $("#feedback-dock");
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem(`hoops.${k}`)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(`hoops.${k}`, JSON.stringify(v)); } catch { /* storage is full or blocked; play on */ } }, drop(k) { try { localStorage.removeItem(`hoops.${k}`); } catch { /* as above */ } } };
const setup = { home: "bos", away: "lal", minutes: 3, level: 0.5, people: 1, side: 0, ...store.get("setup", {}) };
const prefs = { volume: 0.8, voice: false, view: "auto", quality: "auto", replays: true, ...store.get("prefs", {}) };
const sound = new Sound(), input = new Input($(".touch"), store.get("keyboard", null)), menus = new Menu(ui, input);
sound.volume = prefs.volume; sound.voice = prefs.voice;

let teams = [], listed = "", original, assets, stage, game, talk, paused = false, attract = false, mode = null, season = null, seasonKey;
const team = (id) => teams.find((t) => t.id === id);

/** Builds elements without ever treating a name as HTML. */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k.startsWith("on")) n.addEventListener(k.slice(2), v); else if (k === "style") for (const [a, b] of Object.entries(v)) n.style.setProperty(a, b); else if (k in n && k !== "list") n[k] = v; else n.setAttribute(k, v); }
  n.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false)); return n;
}
const colors = (t) => ({ "--main": t.colors.main, "--ink": ink(t.colors.main) });
const button = (text, run, cls) => el("button", { class: cls, onclick: () => { sound.start(); sound.click(); run(); } }, text);
function show(...nodes) { ui.replaceChildren(...nodes); ui.scrollTop = 0; (ui.querySelector("button.main") ?? ui.querySelector("button"))?.focus({ preventScroll: true }); }
const feedbackButton = () => window.hearth?.feedback && button("Send feedback", openFeedback, "menu-feedback");
const head = (title, back, ...extra) => el("header", { class: "top" }, back && button("← Back", back, "back"), el("h1", {}, title), el("span", { class: "grow" }), ...extra, feedbackButton());

function openFeedback() {
  feedbackDock.hidden = false;
  try { window.hearth.feedback(); }
  catch (error) { feedbackDock.hidden = true; throw error; }
  const dialog = $("[data-hearth-feedback]", feedbackDock)?.shadowRoot?.querySelector("dialog[open]");
  if (!dialog) { feedbackDock.hidden = true; return; }
  // Keep the shared launcher out of the tab order whenever its dialog is closed.
  const watch = new MutationObserver(() => {
    if (dialog.hasAttribute("open")) return;
    watch.disconnect();
    feedbackDock.hidden = true;
  });
  watch.observe(dialog, { attributes: true, attributeFilter: ["open"] });
}
function chips(value, options, pick) {
  const buttons = options.map(([key, label], index) => el("button", {
    "aria-pressed": String(key === value),
    onclick: () => {
      sound.click();
      pick(key);
      buttons.forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
    },
  }, label));
  return el("div", { class: "chips" }, buttons);
}

// ---- Starting up ---------------------------------------------------------------------------------------

const MIN_ROSTER = 8;

function lineupRating(players) {
  const average = (group) => group.reduce((sum, player) => sum + player.overall, 0) / (group.length || 1);
  return Math.round(0.78 * average(players.slice(0, 5)) + 0.22 * average(players.slice(5, 9)));
}

function buildRoster(edits) {
  const next = structuredClone(original);
  const identity = (player) => player.was ?? player.name;
  for (const [name, e] of Object.entries(edits)) {
    const from = next.find((t) => t.players.some((p) => identity(p) === name));
    if (!from) continue;
    const player = from.players.find((p) => identity(p) === name);
    player.was = name;
    Object.assign(player, e.set);
    const to = next.find((t) => t.id === e.team);
    if (to && to !== from && from.players.length > MIN_ROSTER) {
      from.players.splice(from.players.indexOf(player), 1);
      const index = to.players.findIndex((p) => p.overall < player.overall);
      to.players.splice(index < 0 ? to.players.length : index, 0, player);
    }
  }
  // Preserve any rating supplied for the house league, plus the change in lineup strength.
  next.forEach((t, i) => { t.rating += lineupRating(t.players) - lineupRating(original[i].players); });
  return next;
}

function applyRoster() { teams = buildRoster(store.get("roster", {})); }

/** The house's own league if one is stored on the server, and otherwise the made-up one. */
async function league() {
  const own = await fetch("/_api/data/hoops-league").then((r) => (r.ok ? r.json() : null)).catch(() => null); if (own?.teams?.length === 30) return own;
  const r = await fetch("data/made-up.json"); if (!r.ok) throw new Error("The team list didn't load."); return r.json();
}

async function begin() {
  show(el("div", { class: "load" }, el("i"), el("p", {}, "Lacing up…")));
  try {
    const canvas = document.createElement("canvas"); if (!(canvas.getContext("webgl2"))) throw new Error("This browser can't show 3D graphics (WebGL 2), which Hardwood needs.");
    const [data, loaded] = await Promise.all([league(), Stage.assets()]);
    original = data.teams; listed = data.updated; assets = loaded; applyRoster();
    if (!team(setup.home)) setup.home = teams[0].id;
    if (!team(setup.away) || setup.away === setup.home) setup.away = teams.find((t) => t.id !== setup.home).id;
    // Playing the fallback league during an outage should leave the house season intact.
    seasonKey = `season.${JSON.stringify(teams.map((t) => t.id).sort())}`;
    season = [store.get(seasonKey, null), store.get("season", null)]
      .find((saved) => saved && seasonMatchesLeague(saved, teams)) ?? null;
    stage = new Stage($("#court"), prefs.quality); stage.view = prefs.view; stage.onReplay = (on) => { hud.classList.toggle("replaying", on); };
    window.hoops = { get game() { return game; }, get stage() { return stage; }, input, STEP };
    home(); requestAnimationFrame(loop);
  } catch (e) { console.error(e); show(el("div", { class: "load" }, el("p", { class: "note bad" }, e.message), button("Try again", begin, "main"), el("a", { class: "btn", href: "../" }, "← Game Room"))); }
}

// ---- Menus -----------------------------------------------------------------------------------------------

function home() {
  mode = null; if (!attract) demo();
  const next = season && !season.champion && !isOut(season) ? today(season) : null, foe = next && team(next.home === season.mine ? next.away : next.home);
  show(el("header", { class: "top" }, el("a", { class: "back", href: "../" }, "← Game Room"), el("span", { class: "grow" }), feedbackButton()), el("section", { class: "hero" },
    el("h1", {}, "HARD", el("span", {}, "WOOD")), el("p", {}, "Five on five, every team in the league. Play a quick game, take a team through a season, or just get some shots up."),
    el("nav", { class: "menu" }, menu("Quick game", "Pick two teams and tip off", versus, "main"), menu("Season", season ? (season.champion ? `${team(season.champion).name} are champions` : foe ? `Next: ${foe.city} ${foe.name}` : "See how it's going") : "Take a team all the way", seasonScreen), menu("Practice", "Find your release", practice), menu("Teams", "Rosters, ratings and trades", () => rosters()), menu("How to play", "Controls for every device", help), menu("Settings", "Controls, camera, sound and picture", () => settings(home)))));
}
const menu = (title, text, run, cls) => el("button", { class: cls, onclick: () => { sound.start(); sound.click(); run(); } }, el("b", {}, title), el("small", {}, text));

/** Two computer teams play behind the menus. */
function demo() {
  const a = teams[Math.floor(Math.random() * teams.length)], b = teams[Math.floor(Math.random() * teams.length)];
  attract = true; load(new Game({ teams: [a, a === b ? teams[(teams.indexOf(a) + 1) % teams.length] : b], seed: Math.random() * 1e9, minutes: 12 })); hud.hidden = true; document.body.classList.remove("playing"); sound.hush(true);
}
function load(g) { game = g; paused = false; stage.pending = null; stage.replay = null; stage.open(assets, g); stage.cut = true; hud.classList.remove("replaying"); }

function versus() {
  const card = (key, label) => {
    const note = el("small"), name = el("h2"), players = el("ol");
    const order = teams.map((t) => t.id);
    const set = (id) => { setup[key] = id; store.set("setup", setup); draw(); };
    const step = (direction) => set(order[(order.indexOf(setup[key]) + direction + order.length) % order.length]);
    const select = el("select", { "aria-label": `${label} team`, onchange: (e) => set(e.target.value) },
      teams.map((t) => el("option", { value: t.id }, `${t.city} ${t.name}`)));
    const box = el("div", { class: "club" }, note, name, el("div", { class: "pick" },
      el("button", { "aria-label": "Previous team", onclick: () => step(-1) }, "‹"), select,
      el("button", { "aria-label": "Next team", onclick: () => step(1) }, "›")), players);
    function draw() {
      const t = team(setup[key]);
      for (const [k, v] of Object.entries(colors(t))) box.style.setProperty(k, v);
      note.textContent = `${label} · rated ${t.rating}`;
      name.textContent = `${t.city} ${t.name}`;
      select.value = t.id;
      players.replaceChildren(...t.players.slice(0, 5).map((p) => el("li", {}, el("span", {}, p.number), el("span", {}, p.name), el("b", {}, p.overall))));
    }
    draw(); return box;
  };
  const save = (k) => (v) => { setup[k] = v; store.set("setup", setup); };
  show(head("Quick game", home), el("div", { class: "versus" }, card("home", "Home"), el("b", { class: "cond" }, "VS"), card("away", "Away")), gameOptions(save), el("div", { class: "row end" }, button("Surprise me", () => { const pick = () => teams[Math.floor(Math.random() * 30)].id; setup.home = pick(); do setup.away = pick(); while (setup.away === setup.home); versus(); }), button("Tip off", () => { if (setup.home === setup.away) setup.away = teams.find((t) => t.id !== setup.home).id; start("quick", team(setup.home), team(setup.away), setup.people === 2 ? [0, 1] : setup.people === 0 ? [] : [setup.side]); }, "main")));
}
function gameOptions(save, seasonal) {
  return el("div", { class: "options panel" },
    el("div", { class: "field" }, "Quarters", chips(setup.minutes, [[1, "1 min"], [2, "2 min"], [3, "3 min"], [5, "5 min"], [8, "8 min"], [12, "12 min"]], save("minutes"))),
    el("div", { class: "field" }, "Difficulty", chips(setup.level, [[0.1, "Rookie"], [0.5, "Pro"], [0.8, "All-Star"], [1, "Legend"]], save("level"))),
    !seasonal && el("div", { class: "field" }, "Who's playing", chips(setup.people, [[1, "Just me"], [2, "Two of us"], [0, "Watch"]], save("people"))),
    !seasonal && el("div", { class: "field" }, "You play for", chips(setup.side, [[0, "Home"], [1, "Away"]], save("side"))));
}

function start(kind, home_, away, humans, extra = {}) {
  mode = kind; attract = false; sound.start(); sound.hush(false);
  show(el("div", { class: "load" }, el("i"), el("p", {}, `${away.name} at ${home_.name}`)));
  // Let the screen show that before the arena is built.
  setTimeout(() => {
    load(new Game({ teams: [home_, away], seed: Math.random() * 1e9, minutes: setup.minutes, level: setup.level, humans, ...extra }));
    talk = new Commentary(game, (text, keen) => { ticker(text); sound.say(text, keen); });
    ui.replaceChildren(); hud.hidden = false; document.body.classList.add("playing"); input.playing = true; input.once.clear(); dressHud();
    if (matchMedia("(pointer: coarse)").matches && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
    navigator.wakeLock?.request("screen").then((l) => { wake = l; }).catch(() => {});
  }, 60);
}
let wake = null;

function practice() {
  const t = team(season?.mine ?? setup.home), pick = el("select", { onchange: () => draw() }, teams.map((x) => el("option", { value: x.id, selected: x === t }, `${x.city} ${x.name}`))), list = el("div", { class: "chips" });
  const draw = () => { const x = team(pick.value); list.replaceChildren(...x.players.map((p) => el("button", { onclick: () => { sound.start(); const alone = { ...x, players: [p, ...x.players.filter((q) => q !== p)] }; start("practice", alone, teams.find((o) => o !== x), [0], { practice: true }); } }, `${p.name} · ${p.three}`))); };
  draw(); show(head("Practice", home), el("div", { class: "panel" }, el("p", { class: "note" }, "Hold shoot and let go when the bar reaches the green. Better shooters get a wider green. The number is each player's three-point rating."), el("div", { class: "row" }, pick), el("br"), list));
}

const DEFENSE_CONTROLS = {
  pad: "B or ○ steal · A or ✕ block · Y or △ switch",
  remote: "Tap OK to steal or switch · Hold OK to block",
};
const defenseControls = (device) => device === "keys"
  ? `${input.keyLabel("pass")} steal · ${input.keyLabel("shoot")} block · ${input.keyLabel("cross")} switch`
  : DEFENSE_CONTROLS[device];

function keyboardSettings(back) {
  const choices = new Map();
  const status = el("p", { class: "note key-status", role: "status" });
  let waiting = null;

  function refresh() {
    for (const [action, label] of KEYBOARD_ACTIONS) {
      const pick = choices.get(action), listening = waiting === action;
      text(pick, listening ? "Press a key…" : input.keyLabel(action));
      pick.toggleAttribute("data-listening", listening);
      pick.setAttribute("aria-label", listening ? `Press a key for ${label}` : `${label}, ${input.keyLabel(action)}. Change key`);
    }
  }

  function finish(message) {
    waiting = null;
    refresh();
    text(status, message);
  }

  const rows = KEYBOARD_ACTIONS.map(([action, label]) => {
    const pick = button(input.keyLabel(action), () => {
      if (waiting === action) return finish("Key change canceled.");
      waiting = action;
      pick.focus();
      refresh();
      text(status, `Press a key for ${label}. Esc cancels.`);
    });
    choices.set(action, pick);
    return el("div", { class: "key-row" }, el("span", {}, label), pick);
  });

  const grid = el("div", { class: "key-map",
    onkeydown: (e) => {
      if (!waiting || e.altKey || e.ctrlKey || e.metaKey || e.key === "Tab") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.key === "Escape") return finish("Key change canceled.");
      const action = waiting;
      const problem = input.rebind(action, keyboardCode(e));
      if (problem) return text(status, problem);
      store.set("keyboard", input.bindings);
      finish(`Saved ${input.keyLabel(action)} for ${KEYBOARD_ACTIONS.find(([id]) => id === action)[1]}.`);
    },
    onfocusout: (e) => {
      if (waiting && e.target === choices.get(waiting)) finish("Key change canceled.");
    },
  }, rows);
  refresh();
  show(head("Keyboard controls", back), el("section", { class: "panel keyboard-panel" },
    el("p", { class: "note" }, "Choose an action, then press its new key. Keys save on this device. Arrow keys, Esc and TV OK keep their shortcuts."),
    grid, status, button("Reset defaults", () => {
      input.setKeyboard();
      store.drop("keyboard");
      finish("Default keys restored.");
    })));
}

function help(back = home) {
  const section = (title, entries, more) => el("div", { class: "panel" }, el("h3", {}, title),
    el("ul", {}, entries.map(([label, detail]) => el("li", {}, el("b", {}, label), " ", detail))), more);
  const key = (action) => input.keyLabel(action);
  const shoot = key("shoot") !== "Space" && input.keyAction("Space") === "shoot" ? `${key("shoot")} or Space` : key("shoot");
  show(head("How to play", back),
    el("div", { class: "two controls-guide" },
      section("Defense", [
        ["Guard the ball.", "Get between the ball handler and the basket. Stay within arm's reach."],
        ["Steal.", "Tap as the ball is exposed during a dribble. Reaching can draw a foul."],
        ["Block.", "When the shooter rises, jump from nearby with a hand between the ball and the rim."],
        ["Switch.", "Take over a teammate near the ball. The labeled P1 or P2 ring follows the player you control."],
      ]),
      section("Offense", [
        ["Shoot.", "Hold Shoot and release in the green. A quick tap fakes a jump shot. Drive to the rim for a layup or dunk."],
        ["Pass.", "Aim with your movement control. The dashed white ring marks the receiver."],
        ["Two players.", "Use two controllers, or use a controller with the keyboard or touch controls."],
      ]),
      section("Keyboard", [
        ["Move and sprint.", `${["up", "left", "down", "right"].map(key).join(" / ")} or arrows, ${key("sprint")} to sprint.`],
        ["With the ball.", `Hold ${shoot} to shoot, ${key("pass")} to pass, ${key("cross")} to cross over.`],
        ["On defense.", defenseControls("keys") + "."],
        ["Pause.", `${key("pause")} or Esc.`],
      ], button("Remap keyboard", () => keyboardSettings(() => help(back)))),
      section("Controller", [
        ["Move and sprint.", "Left stick or D-pad, right trigger to sprint."],
        ["With the ball.", "Hold A or ✕ to shoot, B or ○ to pass, Y or △ to cross over."],
        ["On defense.", defenseControls("pad") + "."],
        ["Pause.", "Start."],
      ]),
      section("Touch", [
        ["Move and sprint.", "Drag on the left. Push the stick past its edge to sprint."],
        ["With the ball.", "Use Shoot, Pass and Cross."],
        ["On defense.", "Tap Steal when the ball is exposed, Block when the shooter rises, or Switch player to take over a teammate near the ball."],
        ["Pause.", "Tap the pause button."],
      ]),
      section("TV remote", [
        ["Move.", "Use the arrows."],
        ["With the ball.", "Tap OK to pass. Hold to shoot and release in the green."],
        ["On defense.", "Tap OK to steal when close and switch players when farther away. Hold OK to jump for a block."],
        ["Pause.", "Use Back."],
      ])));
}

function settings(back) {
  const save = (k, run) => (v) => { prefs[k] = v; store.set("prefs", prefs); run?.(v); };
  show(head("Settings", back), el("div", { class: "options panel" },
    el("div", { class: "row" }, button("Keyboard controls", () => keyboardSettings(() => settings(back)))),
    el("label", {}, "Volume", el("input", { type: "range", min: 0, max: 1, step: 0.05, value: prefs.volume, oninput: (e) => save("volume", (v) => { sound.level = v; })(+e.target.value) })),
    el("div", { class: "field" }, "Spoken commentary", chips(prefs.voice, [[false, "Off"], [true, "On"]], save("voice", (v) => { sound.voice = v; if (!v) window.speechSynthesis?.cancel(); }))),
    el("div", { class: "field" }, "Camera", chips(prefs.view, [["auto", "Auto"], ["broadcast", "Sideline"], ["behind", "Behind the play"]], save("view", (v) => { stage.view = v; }))),
    el("div", { class: "field" }, "Replays", chips(prefs.replays, [[true, "On"], [false, "Off"]], save("replays"))),
    el("div", { class: "field" }, "Picture", chips(prefs.quality, [["auto", "Auto"], ["low", "Fast"], ["medium", "Balanced"], ["high", "Best"]], save("quality")), el("span", { class: "note" }, "A change here applies when you reopen Hardwood."))),
  el("p", { class: "note" }, `${listed ? `Rosters as listed on ${listed}.` : "Teams and players are made up."} Player movement uses motion capture from mocap.cs.cmu.edu, created with funding from NSF EIA-0196217. Ratings, looks, kits and courts are our own. This is a private game for home, not connected with the NBA.`));
}

// ---- Teams ----------------------------------------------------------------------------------------------------

function rosters(id = season?.mine ?? setup.home, focusTeam = false) {
  const t = team(id), pick = el("select", { "aria-label": "Team", onchange: (e) => rosters(e.target.value, true) }, teams.map((x) => el("option", { value: x.id, selected: x === t }, `${x.city} ${x.name}`)));
  const cols = [["overall", "OVR"], ["three", "3PT"], ["mid", "MID"], ["finish", "FIN"], ["dunk", "DNK"], ["handle", "HND"], ["pass", "PAS"], ["speed", "SPD"], ["defence", "DEF"], ["block", "BLK"], ["rebound", "REB"]];
  show(head("Teams", home, Object.keys(store.get("roster", {})).length > 0 && button("Undo all changes", () => { store.drop("roster"); applyRoster(); rosters(id); })), el("div", { class: "panel" }, el("div", { class: "row" }, pick, el("span", { class: "note" }, "Choose a player to change him.")), el("br"), el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, el("th", {}, "Player"), el("th", {}, "#"), el("th", {}, "Height"), cols.map(([, n]) => el("th", {}, n)))), el("tbody", {}, t.players.map((p) => { const go = () => editPlayer(t, p); return el("tr", { role: "button", tabIndex: 0, onclick: go, onkeydown: (e) => { if (e.key === "Enter") go(); } }, el("td", {}, p.name), el("td", {}, p.number), el("td", {}, feet(p.height)), cols.map(([k]) => el("td", {}, p[k]))); }))))));
  if (focusTeam) pick.focus({ preventScroll: true });
}
const feet = (m) => { const i = Math.round(m / 0.0254); return `${Math.floor(i / 12)}'${i % 12}"`; };

function editPlayer(t, p) {
  const key = p.was ?? p.name, set = { ...store.get("roster", {})[key]?.set }, look = { ...lookOf(p) };
  const atMinimum = t.players.length <= MIN_ROSTER;
  const notice = el("p", { class: "note bad", role: "alert", hidden: true });
  let to = t.id;
  const save = () => {
    const edits = store.get("roster", {});
    edits[key] = { set, team: to };
    const next = buildRoster(edits);
    const destination = next.find((club) => club.players.some((player) => player.was === key));
    if (destination?.id !== to) {
      notice.textContent = `This move would leave a team with fewer than ${MIN_ROSTER} players.`;
      notice.hidden = false;
      return;
    }
    store.set("roster", edits);
    teams = next;
    rosters(to);
  };
  const range = (k, label) => el("label", {}, el("span", {}, `${label}: `, el("b", {}, p[k])), el("input", { type: "range", min: 25, max: 99, value: p[k], oninput: (e) => { set[k] = +e.target.value; e.target.previousSibling.lastChild.textContent = e.target.value; } }));
  const swatch = (list, k) => chips(look[k], list.map((c, i) => [i, el("span", { style: { display: "inline-block", width: "1.6em", height: "1.6em", "border-radius": "50%", background: c } })]), (v) => { look[k] = v; set.look = look; });
  show(head(p.name, () => rosters(t.id)), el("div", { class: "two" }, el("div", { class: "panel options" },
    el("label", {}, "Name", el("input", { type: "text", maxLength: 32, value: p.name, oninput: (e) => { set.name = e.target.value.trim() || key; } })), el("label", {}, "Number", el("input", { type: "text", inputMode: "numeric", maxLength: 2, value: p.number, oninput: (e) => { set.number = e.target.value.replace(/\D/g, ""); } })),
    el("label", {}, "Team", el("select", { disabled: atMinimum, onchange: (e) => { to = e.target.value; notice.hidden = true; } }, teams.map((x) => el("option", { value: x.id, selected: x === t }, `${x.city} ${x.name}`)))),
    atMinimum && el("p", { class: "note" }, `Each team needs at least ${MIN_ROSTER} players. Move someone here before moving this player out.`),
    el("div", { class: "field" }, "Skin", swatch(TONES, "tone")), el("div", { class: "field" }, "Hair colour", swatch(HAIR_COLORS, "hairColor")),
    el("div", { class: "field" }, "Hair", chips(look.hair, HAIR.map((x, i) => [i, x]), (v) => { look.hair = v; set.look = look; })), el("div", { class: "field" }, "Beard", chips(look.beard, BEARDS.map((x, i) => [i, x]), (v) => { look.beard = v; set.look = look; })), el("div", { class: "field" }, "Headband", chips(look.band, [[false, "No"], [true, "Yes"]], (v) => { look.band = v; set.look = look; }))),
  el("div", { class: "panel options" }, range("overall", "Overall"), range("three", "Three-pointers"), range("mid", "Mid-range"), range("finish", "Finishing"), range("dunk", "Dunking"), range("handle", "Ball handling"), range("pass", "Passing"), range("speed", "Speed"), range("jump", "Jumping"), range("strength", "Strength"), range("defence", "Defence"), range("steal", "Stealing"), range("block", "Blocking"), range("rebound", "Rebounding"), range("stamina", "Stamina"))),
  notice,
  el("div", { class: "row end" }, button("Put him back as he was", () => { const all = store.get("roster", {}); delete all[key]; store.set("roster", all); applyRoster(); rosters(t.id); }), button("Save", save, "main")));
}

// ---- Season -----------------------------------------------------------------------------------------------------

function clearSeason() {
  store.drop(seasonKey);
  const legacy = store.get("season", null);
  if (legacy && seasonMatchesLeague(legacy, teams)) store.drop("season");
  season = null;
  seasonScreen();
}

function seasonScreen() {
  if (!season) {
    let mine = setup.home, games = 29; const pick = el("select", { onchange: (e) => { mine = e.target.value; } }, teams.map((x) => el("option", { value: x.id, selected: x.id === mine }, `${x.city} ${x.name} · ${x.rating}`)));
    return show(head("New season", home), el("div", { class: "options panel" }, el("label", {}, "Your team", pick), el("div", { class: "field" }, "Length", chips(games, [[14, "14 games"], [29, "29 games"], [58, "58 games"]], (v) => { games = v; })), el("p", { class: "note" }, "The best eight in each conference make the playoffs. You can simulate any game you'd rather not play.")), el("div", { class: "row end" }, button("Start the season", () => { season = newSeason(teams, mine, games); store.set(seasonKey, season); seasonScreen(); }, "main")));
  }
  const me = team(season.mine), next = today(season), out = isOut(season), all = standings(season, teams), mine = all.find((x) => x.id === season.mine), round = season.playoffs?.length;
  const table = (c) => el("div", { class: "panel" }, el("h3", {}, c === "E" ? "East" : "West"), el("table", {}, el("thead", {}, el("tr", {}, ["Team", "W", "L", "+/−"].map((x) => el("th", {}, x)))), el("tbody", {}, standings(season, teams, c).map((x, i) => el("tr", { class: x.id === season.mine ? "me" : null, style: i === 7 ? { "border-bottom": "2px solid var(--hot)" } : {} }, el("td", {}, `${i + 1}. ${x.team.city} ${x.team.name}`), el("td", {}, x.w), el("td", {}, x.l), el("td", {}, (x.diff > 0 ? "+" : "") + x.diff))))));
  const go = (n) => { for (let i = 0; i < n && !season.champion; i++) finishDay(season, teams); store.set(seasonKey, season); seasonScreen(); };
  const foe = next && team(next.home === season.mine ? next.away : next.home);
  const bracket = season.playoffs?.length ? el("div", { class: "two" }, season.playoffs.map((r, i) => el("div", { class: "panel" }, el("h3", {}, ROUNDS[i]), r.map((g) => el("div", { class: "game" + ([g.home, g.away].includes(season.mine) ? " me" : "") }, `${team(g.away).name} at ${team(g.home).name}`, el("b", {}, g.score ? `${g.score[1]}–${g.score[0]}` : "")))))) : null;
  show(head(`${me.city} ${me.name}`, home, button("End this season", () => { if (confirm("End this season and lose its results?")) clearSeason(); })),
    el("div", { class: "club", style: colors(me) }, el("small", {}, round ? ROUNDS[round - 1] : `Game ${Math.min(season.day + 1, season.days.length)} of ${season.days.length} · ${mine.w}–${mine.l}`), el("h2", {}, season.champion ? (season.champion === season.mine ? "Champions!" : `${team(season.champion).city} ${team(season.champion).name} win the title`) : out ? "Your season is over" : `${next.home === season.mine ? "Home to" : "Away at"} the ${foe.city} ${foe.name}`)), el("br"),
    el("div", { class: "row" }, next && button("Play", () => start("season", team(next.home), team(next.away), [next.home === season.mine ? 0 : 1]), "main"), !season.champion && button(next ? "Simulate this game" : "Simulate", () => go(1)), !season.playoffs && button("Simulate five", () => go(5)), out && !season.champion && button("Play it out", () => go(4)), season.champion && button("Start another", clearSeason, "main")), el("br"),
    next && gameOptions((k) => (v) => { setup[k] = v; store.set("setup", setup); }, true), bracket, bracket && el("br"), el("div", { class: "two" }, table("E"), table("W")));
}

// ---- During a game -------------------------------------------------------------------------------------------------

const bug = { sides: [$('.bug [data-team="0"]'), $('.bug [data-team="1"]')], period: $(".bug .period"), clock: $(".bug .clock"), shot: $(".bug .shotclock") }, meter = $(".meter"), verdict = $(".verdict"), banner = $(".banner"), tick = $(".ticker");
const controlled = $(".controlled"), courtMarkers = $(".court-markers");
const stealCue = $(".steal-cue"), blockCue = $(".block-cue");
const text = (n, v) => { if (n.textContent !== String(v)) n.textContent = v; };
let tickerOff = 0, controllers = [];
function ticker(t) { tick.textContent = t; tick.classList.add("on"); clearTimeout(tickerOff); tickerOff = setTimeout(() => tick.classList.remove("on"), 2900); }
function shout(t, node = banner) { node.textContent = t; node.classList.remove("on"); void node.offsetWidth; node.classList.add("on"); }

function controllerCard(t, slot) {
  const club = game.teams[t], tag = `P${slot + 1}`, accent = PLAYER_MARK_COLORS[slot];
  const name = el("b", { class: "who-name" }), number = el("span", { class: "who-number" }), role = el("small", { class: "who-role" });
  const energy = el("em"), binds = el("small", { class: "who-binds", hidden: true }), coach = el("small", { class: "who-coach", hidden: true });
  const card = el("div", { class: "who", style: { ...colors(club), "--player-mark": accent } },
    el("div", { class: "who-id" }, el("span", { class: "player-tag" }, tag),
      el("span", { class: "who-team", title: `${club.city} ${club.name}` }, club.short), number, name, role),
    el("i", { class: "who-energy", "aria-hidden": "true" }, energy), binds, coach);
  const marker = el("div", { class: "player-tag court-marker", style: { "--player-mark": accent }, hidden: true }, tag);
  return { t, card, marker, name, number, role, energy, binds, coach, notice: "", until: 0, nextHint: 0, result: false };
}

function dressHud() {
  game.teams.forEach((t, i) => { for (const [k, v] of Object.entries(colors(t))) bug.sides[i].style.setProperty(k, v); text($(".short", bug.sides[i]), t.short); });
  controllers = game.humans.map(controllerCard);
  controlled.replaceChildren(...controllers.map((c) => c.card));
  courtMarkers.replaceChildren(...controllers.map((c) => c.marker));
  hud.classList.toggle("two-controllers", controllers.length === 2);
  hud.classList.toggle("touching", controllers.length > 0 && input.kindFor(0, controllers.length) === "touch");
  $(".bug").hidden = !!game.practice;
  for (const node of [tick, banner, meter, verdict]) node.classList.remove("on");
  made = tried = row = 0;
}
let made = 0, tried = 0, row = 0;

const DEFENSE_HINTS = {
  busy: "Finish your move first",
  "no-target": "Get to the ball",
  "steal-far": "Out of reach. Move closer or switch.",
  "steal-missed": "Missed the steal. Reach as the ball bounces.",
  "block-late": "Shot released. Go for the rebound.",
  "block-far": "Get closer to the shooter before jumping",
  "block-early": "Wait for the shooter to rise",
  contesting: "Contesting the shot",
};

function defenseNotice(e) {
  const slot = controllers.find((c) => c.t === e.player?.team);
  if (!slot || (e.type !== "defenseHint" && !game.isHuman(e.player))) return;
  const result = e.type !== "defenseHint";
  if (!result && game.time < slot.nextHint) return;
  let message;
  if (e.type === "defenseHint") message = DEFENSE_HINTS[e.reason];
  if (e.type === "block") message = "Shot blocked";
  if (e.type === "steal") message = game.holder === e.player ? "Steal" : "Ball knocked loose";
  if (e.type === "foul") message = e.shooting ? "Shooting foul" : "Reaching foul";
  if (!message) return;
  slot.notice = message;
  slot.until = game.time + (result ? 2.1 : 1.5);
  slot.nextHint = result ? slot.until : game.time + 1.1;
  slot.result = result;
}

function defenseCue(g, player) {
  const h = g.holder;
  if (g.ball.state === "shot") return "Shot up. Get the rebound.";
  if (!h || h.team === player.team) return "Move toward the ball or switch";
  if (h.act?.type === "shot") return g.nearShooter(player) ? "Jump as the shooter rises" : "Close in on the shooter";
  if (!g.canReachBall(player)) return "Close the gap or switch";
  if (!player.act && player.stun <= 0 && g.stealWindow()) return "Steal now · ball exposed";
  return h.dribble ? "In reach. Time the bounce." : "In reach. Watch for the dribble.";
}

function drawController(slot, index) {
  const g = game, p = g.players[g.control[slot.t]], f = stage.figures[p.id];
  const defending = !g.practice && g.possession !== slot.t, liveDefense = defending && g.phase === "live";
  const device = input.kindFor(index, controllers.length);
  text(slot.name, p.data.name);
  text(slot.number, `#${p.data.number}`);
  text(slot.role, g.practice ? "Practice" : g.phase === "tip" ? "Jump ball" : defending ? "Defense" : "Offense");
  slot.energy.style.width = `${Math.round(p.member.energy * 100)}%`;
  slot.binds.hidden = !liveDefense || device === "touch";
  if (!slot.binds.hidden) text(slot.binds, defenseControls(device));
  const recent = g.time < slot.until;
  slot.coach.hidden = !recent && !liveDefense;
  if (!slot.coach.hidden) text(slot.coach, recent ? slot.notice : defenseCue(g, p));
  slot.coach.classList.toggle("result", recent && slot.result);

  const point = stage.toScreen(f.at.x, p.data.height + p.h + 0.24, f.at.z);
  slot.marker.hidden = !point.seen || stage.replay || ["break", "final"].includes(g.phase) ||
    point.x < 16 || point.x > innerWidth - 16 || point.y < 14 || point.y > innerHeight - 8;
  if (!slot.marker.hidden) slot.marker.style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, -100%)`;

  if (index === 0) {
    hud.classList.toggle("defending", defending);
    hud.classList.toggle("touching", device === "touch");
    const inReach = liveDefense && g.canReachBall(p), ready = !p.act && p.stun <= 0;
    const stealReady = inReach && ready && g.stealWindow();
    const blockReady = liveDefense && ready && g.holder?.act?.type === "shot" && g.nearShooter(p);
    hud.classList.toggle("steal-ready", stealReady);
    hud.classList.toggle("block-ready", blockReady);
    if (device === "touch" && defending) {
      text(stealCue, stealReady ? "Steal now" : inReach ? "On the bounce" : g.holder ? "Get close" : "Watch the ball");
      text(blockCue, blockReady ? "Jump now" : "Time your jump");
    }
  }
}

function heard(e) {
  if (attract) return;
  sound.on(e, game);
  if (game.practice) {
    if (e.type === "score") { made++; tried++; row++; ticker(`${made} of ${tried} · ${row} in a row`); } else if (e.type === "miss") { tried++; row = 0; ticker(`${made} of ${tried}`); }
  } else {
    talk.on(e);
    if (["defenseHint", "steal", "block", "foul"].includes(e.type)) defenseNotice(e);
  }
  if (e.type === "release" && game.humans.includes(e.player.team) && game.isHuman(e.player) && ["jumper", "free"].includes(e.shot.kind)) {
    const a = e.player.act, off = (a.let ?? a.t) - a.ideal, perfect = e.shot.timing === 1; verdict.style.color = perfect ? "var(--good)" : e.shot.timing > 0.6 ? "#ffd54a" : "var(--bad)";
    shout(perfect ? "Perfect" : off < 0 ? (e.shot.timing > 0.6 ? "Slightly early" : "Early") : e.shot.timing > 0.6 ? "Slightly late" : "Late", verdict); meter.classList.toggle("hit", perfect); if (perfect) navigator.vibrate?.(18);
  }
  if (e.type === "score" && !game.practice) { const ours = game.humans.includes(e.team) || !game.humans.length; if (e.kind === "dunk") { shout("SLAM!"); if (ours) navigator.vibrate?.([30, 40, 60]); } else if (e.late) shout("BUZZER BEATER!"); else if (e.points === 3 && e.contest > 0.5) shout("FROM DEEP!"); }
  if (e.type === "block") shout("BLOCKED!"); if (e.type === "ankles") shout("ANKLES!");
  if (e.type === "horn" && !e.final) shout(e.period >= game.quarters ? "OVERTIME" : e.period === game.quarters / 2 ? "HALF TIME" : `END OF Q${e.period}`);
  if (e.type === "period" && game.score[0] >= 0) sound.organ();
  if (e.type === "horn" && e.final) setTimeout(() => { if (game.phase === "final" && !attract) over(); }, 2800);
}

function drawHud() {
  const g = game; text($(".pts", bug.sides[0]), g.score[0]); text($(".pts", bug.sides[1]), g.score[1]); bug.sides.forEach((s, i) => s.classList.toggle("has", g.possession === i && g.phase !== "tip"));
  text(bug.period, g.period > g.quarters ? `OT${g.period - g.quarters > 1 ? g.period - g.quarters : ""}` : `Q${g.period}`); text(bug.clock, g.clock < 60 ? g.clock.toFixed(1) : `${Math.floor(g.clock / 60)}:${String(Math.floor(g.clock % 60)).padStart(2, "0")}`); text(bug.shot, Math.ceil(Math.min(g.shotClock, 24))); bug.shot.classList.toggle("low", g.shotClock < 5 && g.phase === "live"); bug.shot.style.visibility = g.clock < g.shotClock ? "hidden" : "";
  if (!g.humans.length) return;
  controllers.forEach(drawController);
  // The meter sits beside whoever is shooting.
  const shooter = g.humans.map((x) => g.players[g.control[x]]).find((x) => x.act?.type === "shot" && ["jumper", "free"].includes(x.act.kind) && x.act.t < x.act.ideal + 0.45), a = shooter?.act; meter.classList.toggle("on", !!a && !stage.replay);
  if (a) {
    const top = a.ideal + 0.24, f = stage.figures[shooter.id], at = stage.toScreen(f.at.x, shooter.data.height * 0.75 + shooter.h, f.at.z), wide = innerWidth, x = Math.min(wide - 40, Math.max(10, at.x + Math.max(26, wide * 0.03)));
    let half = 0; while (half < 0.2 && g.timing(shooter, half + 0.002) === 1) half += 0.002;
    meter.style.transform = `translate(${x}px, ${at.y - meter.offsetHeight / 2}px)`; verdict.style.transform = `translate(${Math.min(wide - 130, x + 20)}px, ${at.y - meter.offsetHeight * 0.6}px)`;
    const zone = $(".zone", meter); zone.style.bottom = `${((a.ideal - half) / top) * 100}%`; zone.style.height = `${((half * 2) / top) * 100}%`; $(".fill", meter).style.height = `${Math.min(1, (a.released ? a.let ?? a.releasedAt : a.t) / top) * 100}%`; if (!a.released) meter.classList.remove("hit");
  }
}

let then = performance.now();
function loop(now) {
  requestAnimationFrame(loop); const dt = Math.min(0.25, (now - then) / 1000); then = now; menus.poll(now); if (!stage || !game) return;
  if (input.pressedStart(game.humans.length) && !feedbackOwnsFocus()) input.onPause();
  let read = false;
  stage.frame(dt, {
    paused: paused || document.hidden,
    inputs: () => { if (attract) return [{}, {}]; const all = [{}, {}]; game.humans.forEach((t, n) => { all[t] = input.read(n, game.humans.length, (x, y) => stage.toCourt(x, y)); }); if (read === false) { read = true; input.spent(); } return all; },
    on: heard,
  });
  if (stage.pending && (!prefs.replays || attract)) stage.pending = null;
  stage.thumbs = !attract && hud.classList.contains("touching");
  if (!hud.hidden && !attract) drawHud(); else if (attract && game.phase === "final") demo();
  sound.mood = game.period >= game.quarters && Math.abs(game.score[0] - game.score[1]) < 6 ? 0.9 : 0.3; sound.tick(dt);
}

function box(t) {
  const list = game.squads[t].filter((m) => m.stats.sec > 0).sort((a, b) => b.stats.sec - a.stats.sec);
  return el("div", { class: "panel" }, el("h3", {}, `${game.teams[t].city} ${game.teams[t].name}`), el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, ["Player", "PTS", "REB", "AST", "FG", "3PT", "FT", "STL", "BLK", "TO", "PF"].map((x) => el("th", {}, x)))), el("tbody", {}, list.map(({ data, stats: s }) => el("tr", {}, [data.name, s.pts, s.reb, s.ast, `${s.fgm}-${s.fga}`, `${s.tpm}-${s.tpa}`, `${s.ftm}-${s.fta}`, s.stl, s.blk, s.to, s.pf].map((x) => el("td", {}, x))))))));
}
const scoreline = () => el("div", { class: "final" }, el("div", { class: "club", style: colors(game.teams[1]) }, el("small", {}, game.teams[1].name), el("span", { class: "big cond" }, game.score[1])), el("b", { class: "cond" }, game.phase === "final" ? "FINAL" : "at"), el("div", { class: "club", style: colors(game.teams[0]) }, el("small", {}, game.teams[0].name), el("span", { class: "big cond" }, game.score[0])));

function pause() {
  if (attract || paused || !game || hud.hidden || game.phase === "final") return; if (stage.replay) return stage.skipReplay();
  paused = true; input.playing = false; sound.hush(true); window.speechSynthesis?.cancel(); document.body.classList.remove("playing");
  const carryOn = button("Carry on", resume, "main");
  carryOn.dataset.menuBack = "";
  const back = () => { paused = false; pause(); };
  show(head("Paused", null), game.practice ? el("p", { class: "note" }, `${made} of ${tried} made`) : scoreline(), el("div", { class: "row" }, carryOn, button("How to play", () => help(back)), button("Settings", () => settings(back)), button(mode === "season" ? "Leave (the game won't count)" : "Leave the game", quit)), el("br"), game.practice ? el("span") : el("div", { class: "two" }, box(1), box(0)));
}
function resume() { paused = false; input.playing = true; input.keys.clear(); sound.hush(false); document.body.classList.add("playing"); ui.replaceChildren(); document.activeElement?.blur(); }
function quit() { input.playing = false; paused = false; wake?.release?.(); wake = null; if (document.fullscreenElement) document.exitFullscreen?.(); const back = mode === "season" ? seasonScreen : home; attract = false; demo(); back(); }
input.onPause = () => (paused ? resume() : pause()); $(".pause").addEventListener("click", pause); hud.addEventListener("pointerdown", () => stage?.replay && stage.skipReplay()); addEventListener("pointerdown", () => stage?.replay && stage.skipReplay()); addEventListener("keydown", () => stage?.replay && stage.skipReplay()); document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

function over() {
  input.playing = false; hud.hidden = true; document.body.classList.remove("playing"); wake?.release?.(); wake = null;
  const kind = mode, [h, a] = game.teams, side = game.humans[0]; if (kind === "season") { finishDay(season, teams, [...game.score]); store.set(seasonKey, season); }
  const best = game.squads.flat().sort((x, y) => value(y) - value(x))[0], won = side !== undefined && game.score[side] > game.score[1 - side];
  show(head(game.humans.length === 1 ? (won ? "You win!" : "You lost this one") : "Full time", null), scoreline(), el("p", {}, "Player of the game: ", el("b", {}, best.data.name), ` · ${many(best.stats.pts, "point")}, ${many(best.stats.reb, "rebound")}, ${many(best.stats.ast, "assist")}`), el("div", { class: "row" }, kind === "season" ? button("Back to the season", quit, "main") : button("Play again", () => start("quick", h, a, game.humans), "main"), kind !== "season" && button("Other teams", () => { quit(); versus(); }), kind !== "season" && button("Main menu", quit)), el("br"), el("div", { class: "two" }, box(1), box(0)));
}
const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const value = ({ stats: s, team: t }) => s.pts + s.reb * 0.8 + s.ast * 1.2 + s.stl * 2 + s.blk * 2 - s.to * 1.5 - (s.fga - s.fgm) * 0.6 + (game.score[t] > game.score[1 - t] ? 4 : 0);

begin();
