// The screens. Learning happens in lesson.js; this is everything around it:
// who's learning, the path, exploring ragas, questions, and settings.

import { load, save, remove } from "../lib/data.js";
import { RAGAS, ragaById, ladder, parse, write, semis, SWARAS, sthana, staffNote, keySignature } from "./theory.js";
import { STEPS, stepById, TUNES } from "./path.js";
import { staff, keyboard } from "./draw.js";
import { Sound, SOUNDS } from "./sound.js";
import { Ear } from "./ear.js";
import { Talk } from "./talk.js";
import { transcribe } from "./judge.js";
import { newProgress, ask, answer, reply } from "./guru.js";
import { startLesson } from "./lesson.js";
import { library, startSong } from "./bhajans.js";

const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, "<i>$1</i>").replace(/\n+/g, "<br><br>");
const today = () => new Date().toLocaleDateString("en-CA");
const KEYS = ["C", "C♯/D♭", "D", "E♭", "E", "F", "F♯/G♭", "G", "A♭", "A", "B♭", "B"];
export const keyName = (m) => KEYS[((m % 12) + 12) % 12];

const sound = new Sound(), ear = new Ear(sound), talk = new Talk(sound);
const app = { players: [], player: null, progress: null, sound, ear, talk, today, main, stop: null, chat: [] };

const DEFAULTS = { kind: "grown", input: "screen", sa: 60, sound: "voice", script: "latin", view: "both", real: false, drone: true, talk: false, together: false, tempo: 1, phones: false };
const INPUTS = { voice: ["🎤", "Sing", "Your voice, through the microphone"], real: ["🎹", "Real keyboard", "I listen through the microphone, or its cable if it's plugged in"], screen: ["👆", "Keys on the screen", "Tap along here"] };

// ---------- keeping ----------

async function savePlayers() {
  // Somebody else may have changed theirs meanwhile: only put mine back.
  try {
    const now = await load("players", []);
    const i = now.findIndex((p) => p.id === app.player.id);
    if (i < 0) now.push(app.player); else now[i] = app.player;
    app.players = now;
    await save("players", now);
  } catch (e) { warn(e); }
}
let saving = 0;
app.keep = () => {
  clearTimeout(saving);
  const id = app.player.id, p = app.progress;
  saving = setTimeout(() => { saving = 0; save(`p-${id}`, p).catch(warn); }, 500);
};
// The same person may have practised on another device since: read it again.
async function refresh() {
  if (saving) return;
  try { app.progress = Object.assign(newProgress(), await load(`p-${app.player.id}`, app.progress)); } catch { /* keep what's here */ }
}
app.change = (o) => { Object.assign(app.player, o); savePlayers(); };
function warn(e) {
  console.warn(e);
  let n = $("#warn");
  if (!n) { n = document.createElement("p"); n.id = "warn"; n.className = "notice warn"; main.before(n); }
  n.textContent = "I can't save right now, so today's progress may be lost.";
}
const seenKey = "swara-player";

async function choose(player) {
  app.player = Object.assign({}, DEFAULTS, player);
  try { app.progress = Object.assign(newProgress(), await load(`p-${player.id}`, {})); } catch (e) { warn(e); app.progress = newProgress(); }
  try { localStorage.setItem(seenKey, player.id); } catch { /* private */ }
  app.chat = [];
}

// ---------- places ----------

const PLACES = [["learn", "🎶", "Learn"], ["path", "🗺️", "Path"], ["bhajans", "🪔", "Bhajans"], ["explore", "🔭", "Explore"], ["ask", "💬", "Ask"]];
const go = (to) => { if (location.hash === `#/${to}`) route(); else location.hash = `#/${to}`; };
app.go = go;

function leave() {
  app.stop?.();
  app.stop = null;
  ear.stop("left");
  ear.onKey = null;
  ear.closeMic();
  sound.stopAll();
  talk.stop();
  if (sound.ctx) sound.drone(false);
}

let routes = 0;
async function route() {
  leave();
  const my = ++routes;
  const [place, id] = location.hash.replace(/^#\/?/, "").split("/");
  const p = app.player;
  $("#who").hidden = $("#settings").hidden = $("#places").hidden = !p || place === "who";
  document.body.classList.toggle("little", p?.kind === "little" && place !== "who");
  if (!p || place === "who" || !place) return who();
  $("#who").innerHTML = `${p.kind === "little" ? "🧒" : "🧑"} <span>${esc(p.name)}</span>`;
  const mine = p.kind === "little" ? PLACES.slice(0, 3) : PLACES;
  $("#places").innerHTML = mine.map(([k, i, n]) => `<a href="#/${k}" ${place === k ? 'aria-current="page"' : ""}><span aria-hidden="true">${i}</span>${n}</a>`).join("");
  window.scrollTo(0, 0);
  if (["path", "learn", "bhajans"].includes(place)) { await refresh(); if (my !== routes) return; }
  if (place === "path") return path();
  if (place === "bhajans") return id ? startSong(app, id) : library(app);
  if (place === "explore") return explore();
  if (place === "ask") return asking();
  const step = stepById(id || app.progress.step);
  if (app.progress.step !== step.id) { app.progress.step = step.id; app.keep(); }
  startLesson(app, step);
}

// ---------- who's learning ----------

function who() {
  $("#who").hidden = $("#settings").hidden = $("#places").hidden = true;
  document.body.classList.remove("little");
  main.innerHTML = `<div class="page front">
    <section class="hello">
      ${guruFace()}
      <div><h2>I sing. You answer. I listen.</h2>
      <p>Learn to read sheet music and to sing in swaras at the same time, one phrase at a time, with a guru who makes the next one for you.</p></div>
    </section>
    <section class="demo card" aria-label="One tune, two ways of writing it">
      ${staff(ragaById("shankarabharanam"), parse("S S P P D D P:2"), { letters: true, plain: true, across: 640, scale: 1.6, tap: true })}
      <p class="muted">One tune, two ways of writing it. Tap a note.</p>
    </section>
    <section>
      <h2>Who's learning?</h2>
      <div class="people">${app.players.map((p) => `<button type="button" class="person" data-p="${esc(p.id)}"><span class="face">${p.kind === "little" ? "🧒" : "🧑"}</span><b>${esc(p.name)}</b><small data-stage="${esc(p.id)}">${p.kind === "little" ? "with a grown-up" : INPUTS[p.input]?.[1] || ""}</small><span class="bar-done" data-bar="${esc(p.id)}"></span></button>`).join("")}
        <button type="button" class="person add" data-add><span class="face">＋</span><b>${app.players.length ? "Someone new" : "Start here"}</b><small>4 to 99</small></button></div>
    </section></div>`;
  // Where each of them has got to.
  for (const p of app.players) load(`p-${p.id}`, null).then((g) => {
    const s = main.querySelector(`[data-stage="${CSS.escape(p.id)}"]`), b = main.querySelector(`[data-bar="${CSS.escape(p.id)}"]`);
    if (!s || !g) return;
    const step = stepById(g.step), done = STEPS.filter((x) => g.done?.[x.id]).length;
    s.innerHTML = `${step.icon} ${esc(step.name)}<br>${done} of ${STEPS.length} · ${g.stars || 0} ⭐`;
    b.style.setProperty("--p", `${(done / STEPS.length) * 100}%`);
  }).catch(() => {});
  const notes = parse("S S P P D D P:2");
  main.onclick = async (e) => {
    const n = e.target.closest(".demo [data-i]");
    if (n) { sound.wake(); flash(n); sound.play(ragaById("shankarabharanam"), [{ ...notes[n.dataset.i], d: 1 }], { beat: 0.8 }).catch(() => {}); return; }
    if (e.target.closest("[data-add]")) return newcomer();
    const b = e.target.closest("[data-p]");
    if (b) { sound.wake(); await choose(app.players.find((p) => p.id === b.dataset.p)); go("learn"); }
  };
}

export function guruFace() {
  return `<svg class="face-svg" viewBox="0 0 120 120" aria-hidden="true">
    <circle class="halo" cx="60" cy="60" r="56"/><circle class="disc" cx="60" cy="60" r="46"/>
    <path class="shawl" d="M22 104c4-24 20-32 38-32s34 8 38 32a56 56 0 0 1-76 0z"/><path class="border" d="M44 74c6 14 26 14 32 0" fill="none"/>
    <circle class="hair" cx="60" cy="26" r="10"/><path class="hair" d="M36 52c0-20 10-28 24-28s24 8 24 28z"/>
    <path class="skin" d="M40 48c0-12 9-17 20-17s20 5 20 17c0 16-8 28-20 28S40 64 40 48z"/>
    <path class="hair" d="M39 50c1-14 9-19 21-19-9 3-15 9-21 19zM81 50c-1-14-9-19-21-19 9 3 15 9 21 19z"/>
    <circle class="dot" cx="60" cy="42" r="2.4"/><path class="eye" d="M47 51q4-4 8 0M65 51q4-4 8 0"/>
    <ellipse class="mouth" cx="60" cy="64" rx="5" ry="2"/><circle class="gem" cx="39" cy="58" r="2"/><circle class="gem" cx="81" cy="58" r="2"/>
  </svg>`;
}

function flash(n) { n.classList.add("now"); setTimeout(() => n.classList.remove("now"), 600); }

function newcomer() {
  const p = { ...DEFAULTS, id: "", name: "" };
  const box = $("#box");
  box.innerHTML = `<form method="dialog" class="stack">
    <h2>Someone new</h2>
    <label>Name<input name="name" maxlength="20" required autocomplete="off"></label>
    <fieldset><legend>Who are you?</legend>
      <label class="pick"><input type="radio" name="kind" value="little"><span><b>🧒 A little one, with a grown-up</b><small>About 4 to 7. Colours, animals and singing, no reading.</small></span></label>
      <label class="pick"><input type="radio" name="kind" value="grown" checked><span><b>🧑 I can read</b><small>8 to 99, starting from nothing. Real notation and ragas.</small></span></label></fieldset>
    <label>Where are you in music?<select name="stage">${STAGES.map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></label>
    <fieldset><legend>How will you answer?</legend>${inputPicks("screen")}</fieldset>
    <div class="row"><span class="grow"></span><button type="button" class="quiet" data-close>Cancel</button><button>Start</button></div></form>`;
  box.showModal();
  box.onclick = (e) => { if (e.target.closest("[data-close]")) box.close(); };
  $("form", box).onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    p.name = f.get("name").trim();
    if (!p.name) return;
    p.kind = f.get("kind");
    p.input = f.get("input");
    if (p.kind === "little") Object.assign(p, { talk: true, together: true });
    p.id = `${p.name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 12) || "p"}-${Math.random().toString(36).slice(2, 7)}`;
    sound.wake();
    box.close();
    await choose(p);
    app.progress.step = f.get("stage");
    app.keep();
    await savePlayers();
    if (p.input === "voice") return findSa(() => go("learn"));
    go("learn");
  };
}
const STAGES = [["three", "New to it"], ["octave", "I know a few notes"], ["maya", "I read sheet music, new to Carnatic"], ["jumps", "I know my swaras, new to sheet music"], ["mohanam", "I've done some of both"]];
const inputPicks = (now) => Object.entries(INPUTS).map(([k, [i, n, t]]) => `<label class="pick"><input type="radio" name="input" value="${k}" ${k === now ? "checked" : ""}><span><b>${i} ${n}</b><small>${t}</small></span></label>`).join("");

// ---------- finding Sa ----------

export async function findSa(then) {
  const box = $("#box"), little = app.player.kind === "little";
  let on = true;
  box.innerHTML = `<div class="stack sa-box"><h2>Let's find your Sa</h2>
    <p id="sa-say">Sing “aaah” on any note that feels easy, and hold it. That becomes home.</p>
    <div class="sa-dial"><b id="sa-now">…</b></div>
    <div class="row wrap" id="sa-tune" hidden><button type="button" class="ghost" data-by="-1">Lower</button><button type="button" class="ghost" data-by="1">Higher</button><button type="button" class="ghost" data-hear>Hear it</button></div>
    <div class="row"><button type="button" class="quiet" data-later>Skip, use C</button><span class="grow"></span><button type="button" data-ok disabled>That's my Sa</button></div></div>`;
  box.showModal();
  let sa = null;
  const show = (m, set) => { $("#sa-now", box).textContent = keyName(m); if (set) { sa = m; $("[data-ok]", box).disabled = false; $("#sa-tune", box).hidden = false; } };
  const hear = () => sound.play(ragaById("shankarabharanam"), [{ s: "S", o: 0, d: 2 }], { sa, beat: 0.8 }).catch(() => {});
  const end = () => { if (!on) return; on = false; ear.closeMic(); sound.stopAll(); talk.stop(); if (box.open) box.close(); then(); };
  box.onclose = end;
  box.onclick = (e) => {
    const by = e.target.closest("[data-by]");
    if (by) { show(Math.max(41, Math.min(69, sa + Number(by.dataset.by))), true); hear(); }
    if (e.target.closest("[data-hear]")) hear();
    if (e.target.closest("[data-later]")) { app.change({ sa: 60 }); end(); }
    if (e.target.closest("[data-ok]")) { app.change({ sa }); end(); }
  };
  try {
    await ear.openMic();
    if (little) await talk.say("Sing aaah, on any note that feels easy.", "hum");
    while (on && sa === null) {
      const got = [];
      let last = 0;
      const r = await ear.listen({ raga: RAGAS[0], sa: 0, onFrame: (t, at) => {
        if (at === null) { if (t - last > 0.3) got.length = 0; return; }
        if (got.length && Math.abs(at - got.at(-1)) > 1.5) got.length = 0;
        last = t;
        got.push(at);
        show(Math.round(at));
        if (got.length > 45) ear.stop("held");
      } });
      if (!on) return;
      if (r.reason === "held") {
        const mid = got.slice(8).sort((a, b) => a - b)[(got.length - 8) >> 1];
        show(Math.max(41, Math.min(69, Math.round(mid))), true);
        $("#sa-say", box).textContent = `Lovely. That's ${keyName(sa)}. If high notes feel hard later, come back and go lower.`;
        ear.closeMic();
        if (little) await talk.say("Lovely. That's your Sa!", "gotit");
        if (on) hear();
      } else $("#sa-say", box).textContent = "I didn't catch a steady note. Hold “aaah” for a couple of seconds, a bit louder.";
    }
  } catch (e) {
    if (on) $("#sa-say", box).textContent = micTrouble(e);
  }
}
export const micTrouble = (e) => (e.name === "NotAllowedError" ? "The microphone is blocked. Allow it for this page in the browser, or use the keys on the screen." : "I can't find a microphone here. The keys on the screen work without one.");
app.findSa = findSa;

// ---------- the path ----------

function path() {
  const p = app.progress, little = app.player.kind === "little";
  const done = STEPS.filter((s) => p.done[s.id]).length;
  main.innerHTML = `<div class="page"><section class="path-top"><div><h2>${little ? "Your journey" : "The path"}</h2><p class="muted">${done} of ${STEPS.length} done · ${p.stars} ⭐ · ${p.days.length} ${p.days.length === 1 ? "day" : "days"} of music. Start anywhere you like.</p></div></section>
    <ol class="steps">${STEPS.map((s) => {
      const log = p.log[s.id] || [];
      const r = ragaById(s.raga || TUNES[s.tune].raga);
      return `<li class="${p.done[s.id] ? "done" : ""} ${p.step === s.id ? "here" : ""}"><a href="#/learn/${s.id}"><span class="medal">${p.done[s.id] ? "✓" : s.icon}</span><span class="grow"><b>${esc(s.name)}</b>${little ? "" : `<small>${esc(s.about)}</small>`}</span>${little ? "" : `<span class="chip">${s.tune ? "tune" : esc(r.name)}</span>`}${log.length ? `<span class="spark" title="Last goes">${log.slice(-6).map((x) => `<i style="height:${Math.round(6 + x * 16)}px"></i>`).join("")}</span>` : ""}</a></li>`;
    }).join("")}</ol></div>`;
  main.onclick = null;
}

// ---------- exploring ----------

const ex = { raga: "shankarabharanam", sa: 60, full: true, mine: [] };
function explore() {
  const draw = () => {
    const r = ragaById(ex.raga), scale = ladder(r), pl = app.player;
    const key = keySignature(ex.sa);
    const names = scale.slice(0, -1).map((n) => staffNote(r, n, ex.sa).name).join(" ");
    const major = { S: 0, R: 2, G: 4, M: 5, P: 7, D: 9, N: 11 };
    const diff = "SRGMPDN".split("").map((s) => (r.notes[s] === undefined ? `no ${SWARAS[s].name}` : r.notes[s] < major[s] ? `${SWARAS[s].name} lowered` : r.notes[s] > major[s] ? `${SWARAS[s].name} raised` : "")).filter(Boolean);
    main.innerHTML = `<div class="page wide">
      <section class="card stack"><h2>One raga, on both maps</h2>
        <div class="row wrap chips">${RAGAS.map((x) => `<button type="button" class="pill" data-raga="${x.id}" aria-pressed="${x.id === ex.raga}">${x.name}</button>`).join("")}</div>
        <div class="raga-head"><h3>${r.name} <span class="ta">${r.tamil}</span></h3><p>${esc(r.west)} <span class="muted">It feels ${r.mood}.</span></p></div>
        <div class="sheet" id="ex-staff">${staff(r, scale, { sa: ex.sa, script: pl.script, letters: true, full: true, plain: true, across: main.clientWidth - 70, tap: true, scale: 1.7 })}</div>
        <div class="row wrap"><button type="button" data-run="up">▶ Up and down</button><button type="button" class="ghost" data-run="raga">▶ As a raga, with gamakas</button>
          <label class="inline">Sound <select id="ex-sound">${SOUNDS.map(([k, n]) => `<option value="${k}" ${k === pl.sound ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="inline">Sa is <select id="ex-sa">${KEYS.map((k, i) => `<option value="${60 + i}" ${ex.sa === 60 + i ? "selected" : ""}>${k}</option>`).join("")}</select></label></div>
        <p class="hint">With Sa on ${keyName(ex.sa)} the notes are <b>${names}</b>${key.letters.length ? `, with ${key.letters.length} ${key.sign > 0 ? "sharp" : "flat"}${key.letters.length > 1 ? "s" : ""} at the start of each line` : ""}. ${diff.length ? `Next to a major scale: ${diff.join(", ")}.` : "That is exactly a major scale."} The swaras stay the same whatever Sa is, and that's their great convenience. The staff shows real pitch, and that's its.</p>
        ${keyboard(r, ex.sa, { script: pl.script })}
      </section>
      <section class="card stack"><h2>Make something up, and see it written</h2>
        <p class="muted">${pl.input === "screen" ? "Play on the keys above." : pl.input === "voice" ? `Sing in ${r.name}, from your own Sa.` : `Play in ${r.name} on your keyboard, from C.`} I'll write it both ways.</p>
        <div class="sheet" id="mine">${mineHTML()}</div>
        <div class="row wrap"><button type="button" data-free>${ex.busy ? "◼ That's it" : "● Start"}</button><button type="button" class="ghost" data-mine="play" ${ex.mine.length ? "" : "disabled"}>▶ Play it back</button><button type="button" class="ghost" data-mine="answer" ${ex.mine.length ? "" : "disabled"}>Guru, answer me</button></div>
        <p class="status" id="ex-say" role="status">${esc(ex.say || "")}</p></section></div>`;
  };
  const mineHTML = () => (ex.mine.length ? staff(ragaById(ex.raga), ex.mine, { script: app.player.script, letters: true, across: main.clientWidth - 70, scale: 1.5 }) : `<p class="empty">${ex.busy ? "Listening…" : "Nothing yet."}</p>`);
  ex.busy = false;
  const mySa = () => (app.player.input === "voice" ? app.player.sa : app.player.input === "screen" ? ex.sa : 60);
  const play = async (notes, el, sa = ex.sa) => {
    sound.stopAll();
    const r = ragaById(ex.raga);
    sound.wake();
    if (app.player.drone) sound.drone(true, sa, r, 0.35);
    const p = await sound.play(r, notes, { sa, beat: 0.6, sound: app.player.sound });
    follow(sound, p, $(el));
    await p.done;
    setTimeout(() => { if (!sound.playing.size) sound.drone(false); }, 1500);
  };
  ear.onKey = (m, from, down) => {
    if (from === "midi" && down) sound.key(m);
    $(`.key[data-midi="${m}"]`)?.classList.toggle("down", down);
  };
  draw();
  main.onchange = (e) => {
    if (e.target.id === "ex-sound") app.change({ sound: e.target.value });
    if (e.target.id === "ex-sa") { ex.sa = Number(e.target.value); draw(); }
  };
  main.onpointerdown = (e) => {
    const k = e.target.closest(".key");
    if (!k) return;
    sound.key(Number(k.dataset.midi), app.player.sound).catch(() => {});
    ear.down(Number(k.dataset.midi));
    const up = () => { ear.up(Number(k.dataset.midi)); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  main.onclick = async (e) => {
    const t = e.target;
    const pick = t.closest("[data-raga]");
    if (pick) { ear.stop("left"); ex.busy = false; ex.raga = pick.dataset.raga; ex.mine = []; ex.say = ""; sound.stopAll(); return draw(); }
    const n = t.closest("#ex-staff [data-i]");
    const r = ragaById(ex.raga), scale = ladder(r);
    if (n) { flash(n); return sound.play(r, [{ ...scale[n.dataset.i], d: 1 }], { sa: ex.sa, beat: 0.8, sound: app.player.sound }).catch(() => {}); }
    const run = t.closest("[data-run]")?.dataset.run;
    if (run === "up") return play([...scale, ...[...scale].reverse().slice(1)], "#ex-staff");
    if (run === "raga") return play(phraseOf(r), "#none");
    if (t.closest("[data-free]")) {
      if (ex.busy) return ear.stop("done");
      ex.busy = true; ex.mine = []; ex.say = ""; draw();
      sound.wake(); sound.stopAll(); sound.drone(false);
      const keys = app.player.input === "screen" || (app.player.input === "real" && (await ear.openMidi()));
      if (!keys) try { await ear.openMic(); } catch (err) { ex.busy = false; ex.say = micTrouble(err); return draw(); }
      const got = await ear.listen({ raga: r, sa: mySa(), keys });
      if (got.reason === "left") return;
      ear.closeMic();
      ex.busy = false;
      ex.mine = transcribe(r, got.frames);
      ex.say = ex.mine.length ? "" : "I didn't hear any notes. Try again, a little louder.";
      return draw();
    }
    const m = t.closest("[data-mine]")?.dataset.mine;
    if (m === "play") return play(ex.mine, "#mine", mySa());
    if (m === "answer") {
      t.closest("button").disabled = true;
      $("#ex-say").textContent = "Thinking…";
      let a;
      try { a = await reply({ player: app.player, raga: r, theirs: ex.mine }); } catch { a = { say: "I took your last notes a step down, and came home to Sa.", notes: answer(r, ex.mine) }; }
      if (!$("#ex-say") || ex.raga !== r.id) return;
      ex.mine = a.notes;
      ex.say = a.say;
      draw();
      return play(a.notes, "#mine", mySa());
    }
  };
  app.stop = () => { main.onpointerdown = main.onchange = null; ex.busy = false; };
}

// phraseOf is a short passage with ornaments, to show what a raga does that
// its scale can't: every raga here has notes it likes to dwell on.
const TASTE = {
  shankarabharanam: "S:2 R /G:2 M P:2 D~:2 P M G~:2 R S:3", mayamalavagowla: "S:2 R~ G:2 M P:2 D~:2 P M G:2 R~:2 S:3", mohanam: "S R /G:2 P /D:2 S':2 D~:2 P G:2 R~ S:3",
  hamsadhwani: "S R /G:2 P N~:2 S':3 N P G~:2 R S:3", kalyani: "S R /G:2 M~:2 P:2 D~ N S':2 N D P M~:2 G R S:3", kharaharapriya: "S R:2 G~:2 R S P:2 D N~:2 D P M G~:2 R S:3", hindolam: "S /G:2 M:2 D~:2 N S':2 N~ D M:2 G~:2 S:3",
};
const phraseOf = (r) => parse(TASTE[r.id]);

// follow lights each note of a drawing as it sounds.
export function follow(snd, p, el, onStep) {
  if (!el) return;
  let was = -1;
  const tick = () => {
    if (!snd.playing.has(p)) { el.querySelectorAll(".now").forEach((x) => x.classList.remove("now")); return; }
    const t = snd.now - p.start;
    let i = -1;
    while (i + 1 < p.line.starts.length && p.line.starts[i + 1] <= t) i++;
    if (i !== was) { el.querySelector(`[data-i="${was}"]`)?.classList.remove("now"); el.querySelector(`[data-i="${i}"]`)?.classList.add("now"); was = i; }
    onStep?.(t);
    requestAnimationFrame(tick);
  };
  tick();
}

// ---------- asking ----------

const IDEAS = ["What is a gamaka, and why can't a piano play one?", "How is a raga different from a scale?", "Why does Carnatic music start with Mayamalavagowla?", "How do I read notes on the staff quickly?", "What's the difference between Mohanam and Hamsadhwani?", "What's a tala, and how does it compare with 4/4?"];
function asking() {
  const draw = () => {
    main.innerHTML = `<div class="page ask"><section class="chat" aria-live="polite">
      ${app.chat.length ? "" : `<div class="ask-top">${guruFace()}<h2>Ask me anything about music</h2><p class="muted">I'll answer with things you can hear and see.</p><div class="ideas">${IDEAS.map((q) => `<button type="button" class="ghost" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`}
      ${app.chat.map((m, k) => `<article class="msg ${m.me ? "me" : ""}">${m.wait ? '<p class="dots" aria-label="Thinking"><i></i><i></i><i></i></p>' : `<p>${rich(m.text)}</p>`}${(m.examples || []).map((x, j) => `<figure id="x-${k}-${j}"><figcaption><button type="button" class="small" data-x="${k}/${j}">▶</button> ${esc(x.label)} <span class="muted">${ragaById(x.raga).name}</span></figcaption><div class="sheet">${staff(ragaById(x.raga), parse(x.phrase), { script: app.player.script, letters: true, across: Math.min(620, main.clientWidth - 60), scale: 1.35 })}</div></figure>`).join("")}</article>`).join("")}
      </section><form class="row ask-form"><input name="q" placeholder="Ask about any note, raga or symbol" autocomplete="off" aria-label="Your question" maxlength="400"><button>Ask</button></form></div>`;
    $("form", main).onsubmit = (e) => { e.preventDefault(); send(new FormData(e.target).get("q")); };
    if (app.chat.length) main.querySelector(".msg:last-of-type")?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const send = async (q) => {
    q = String(q || "").trim();
    if (!q || app.chat.at(-1)?.wait) return;
    const before = [...app.chat], wait = { wait: true };
    const chat = app.chat;
    chat.push({ me: true, text: q }, wait);
    draw();
    try { Object.assign(wait, await ask({ player: app.player, question: q, chat: before, step: stepById(app.progress.step) })); }
    catch (e) { wait.text = /429/.test(e.message) ? "That's a lot of questions at once. Give me a few minutes." : "I can't think just now, because the house's AI isn't answering. Try again in a little while. Lessons still work without it."; }
    wait.wait = false;
    if (location.hash.startsWith("#/ask") && app.chat === chat) draw();
  };
  draw();
  main.onclick = async (e) => {
    const q = e.target.closest("[data-q]");
    if (q) return send(q.dataset.q);
    const x = e.target.closest("[data-x]");
    if (!x) return;
    const [k, j] = x.dataset.x.split("/").map(Number), eg = app.chat[k].examples[j];
    sound.stopAll();
    const p = await sound.play(ragaById(eg.raga), parse(eg.phrase), { sa: 60, beat: 0.6, sound: app.player.sound });
    follow(sound, p, $(`#x-${k}-${j}`));
  };
}

// ---------- settings ----------

$("#who").onclick = () => go("who");
$("#settings").onclick = () => {
  leave();
  const p = app.player, box = $("#box");
  const opt = (name, list) => `<div class="tabs">${list.map(([k, n]) => `<button type="button" class="tab" data-set="${name}" data-v="${k}" aria-selected="${String(p[name]) === String(k)}">${n}</button>`).join("")}</div>`;
  const sw = (name, title, text) => `<label class="pick"><input type="checkbox" data-sw="${name}" ${p[name] ? "checked" : ""}><span><b>${title}</b><small>${text}</small></span></label>`;
  let sure = false;
  const draw = () => {
    box.innerHTML = `<div class="stack settings"><h2>${esc(p.name)}'s settings</h2>
    <div class="set"><b>I answer with</b>${opt("input", Object.entries(INPUTS).map(([k, v]) => [k, `${v[0]} ${v[1]}`]))}</div>
    ${p.input === "voice" ? `<div class="set"><b>My Sa is ${keyName(p.sa)}</b><button type="button" class="ghost small" data-sa>Find it again</button></div>` : ""}
    <div class="set"><b>The guru</b>${opt("sound", SOUNDS.map(([k, n]) => [k, k === "voice" ? "Sings" : n]))}</div>
    <div class="set"><b>Speed</b>${opt("tempo", [[0.75, "Slow"], [1, "Normal"], [1.3, "Brisk"]])}</div>
    ${p.kind === "little" ? "" : `<div class="set"><b>Show</b>${opt("view", [["both", "Both"], ["staff", "Staff"], ["swaras", "Swaras"]])}</div>`}
    <div class="set"><b>Swaras in</b>${opt("script", [["latin", "Sa Ri Ga"], ["tamil", "ஸ ரி க"]])}</div>
    ${sw("drone", "Tanpura behind the music", "It keeps Sa and Pa sounding.")}
    ${p.input === "screen" ? "" : sw("phones", "I'm wearing headphones", "Keeps the tanpura going while you answer. Without them I'd hear it instead of you.")}
    ${sw("talk", "The guru talks as well", "Speaks its comments aloud.")}
    ${p.kind === "little" ? sw("together", "The grown-up gets turns too", "Now and then it's your turn to sing the phrase.") : p.input === "voice" ? sw("real", "Write notes at my real pitch", `Off: always written from C, which is easiest to read. On: from ${keyName(p.sa)}, where you're really singing.`) : ""}
    <div class="set"><label class="grow">Name<input id="rename" maxlength="20" value="${esc(p.name)}" autocomplete="off"></label></div>
    ${sure ? `<div class="notice error stack"><span>Remove ${esc(p.name)} and all their progress? This can't be undone.</span><div class="row"><button type="button" class="danger" data-gone>Yes, remove</button><button type="button" class="quiet" data-stay>Keep</button></div></div>` : `<div><button type="button" class="quiet small" data-remove>Remove this profile…</button></div>`}
    <div class="row wrap"><button type="button" class="quiet" data-kind>${p.kind === "little" ? "Switch to reading and theory" : "Switch to colours and animals"}</button><span class="grow"></span><button type="button" data-close>Done</button></div></div>`;
  };
  draw();
  box.showModal();
  let finding = false, gone = false;
  box.onclose = () => { if (gone) return; savePlayers(); if (!finding) route(); };
  box.onclick = async (e) => {
    if (e.target.closest("[data-remove]")) { sure = true; draw(); $("[data-gone]", box).scrollIntoView({ block: "center" }); }
    if (e.target.closest("[data-stay]")) { sure = false; draw(); }
    if (e.target.closest("[data-gone]")) {
      gone = true;
      clearTimeout(saving);
      saving = 0;
      try {
        const left = (await load("players", [])).filter((x) => x.id !== p.id);
        await save("players", left);
        app.players = left;
        await remove(`p-${p.id}`);
      } catch (err) { warn(err); }
      app.player = null;
      box.close();
      return go("who");
    }
    const s = e.target.closest("[data-set]");
    if (s) { p[s.dataset.set] = s.dataset.set === "tempo" ? Number(s.dataset.v) : s.dataset.v; draw(); }
    if (e.target.closest("[data-kind]")) { p.kind = p.kind === "little" ? "grown" : "little"; if (p.kind === "little") Object.assign(p, { talk: true, together: true }); else p.talk = false; draw(); }
    if (e.target.closest("[data-close]")) box.close();
    if (e.target.closest("[data-sa]")) { finding = true; box.close(); findSa(route); }
  };
  box.onchange = (e) => { if (e.target.id === "rename" && e.target.value.trim()) p.name = e.target.value.trim(); if (e.target.dataset.sw) p[e.target.dataset.sw] = e.target.checked; };
};

// ---------- start ----------

addEventListener("hashchange", route);
document.addEventListener("visibilitychange", () => { if (document.hidden) app.pause?.(); });
let wide = innerWidth;
addEventListener("resize", () => { if (Math.abs(innerWidth - wide) > 40) { wide = innerWidth; app.resize?.(); } });
(async () => {
  try { app.players = await load("players", []); } catch (e) { warn(e); }
  let mine = null;
  try { mine = localStorage.getItem(seenKey); } catch { /* private */ }
  const p = app.players.find((x) => x.id === mine);
  if (p && location.hash && !location.hash.startsWith("#/who")) await choose(p);
  route();
})();
window.swara = app; // for tests
