// The screens. Learning happens in lesson.js; this is everything around it:
// who's learning, the path, exploring ragas, questions, and settings.

import { load, save, remove } from "../lib/data.js";
import { RAGAS, ragaById, parse } from "./theory.js";
import { STEPS, stepById, TUNES } from "./path.js";
import { staff } from "./draw.js";
import { Sound, SOUNDS } from "./sound.js";
import { Ear } from "./ear.js";
import { Talk } from "./talk.js";
import { newProgress, ask } from "./guru.js";
import { startLesson } from "./lesson.js";
import { library, startSong } from "./bhajans.js";
import { explore, questions } from "./explore.js";
import { songList, startTune } from "./play.js";
import { transcribe } from "./transcribe.js";

const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const rich = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\*(.+?)\*/g, "<i>$1</i>").replace(/\n+/g, "<br><br>");
const today = () => new Date().toLocaleDateString("en-CA");
export const KEYS = ["C", "C♯/D♭", "D", "E♭", "E", "F", "F♯/G♭", "G", "A♭", "A", "B♭", "B"];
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
  app.about = null;
}

// ---------- places ----------

const PLACES = [["learn", "🎶", "Learn"], ["path", "🗺️", "Path"], ["songs", "🎼", "Songs"], ["bhajans", "🪔", "Bhajans"], ["explore", "🔭", "Explore"], ["transcribe", "🎙", "Transcribe"], ["ask", "💬", "Ask"]];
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
  const mine = p.kind === "little" ? PLACES.slice(0, 4) : PLACES;
  $("#places").innerHTML = mine.map(([k, i, n]) => `<a href="#/${k}" ${place === k ? 'aria-current="page"' : ""}><span aria-hidden="true">${i}</span>${n}</a>`).join("");
  window.scrollTo(0, 0);
  if (["path", "learn", "songs", "bhajans"].includes(place)) { await refresh(); if (my !== routes) return; }
  if (place === "path") return path();
  if (place === "songs") return id ? startTune(app, id) : songList(app);
  if (place === "bhajans") return id ? startSong(app, id) : library(app);
  if (place === "explore") return explore(app, id);
  if (place === "transcribe") return transcribe(app);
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

export function flash(n) { n.classList.add("now"); setTimeout(() => n.classList.remove("now"), 600); }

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
  // Set when they came from a raga's page, and kept for this conversation.
  const about = app.about;
  const draw = () => {
    main.innerHTML = `<div class="page ask"><section class="chat" aria-live="polite">
      ${about ? `<div class="row wrap"><a class="pill button ghost" href="#/explore/${about.raga.id}">‹ ${esc(about.raga.name)}</a><button type="button" class="quiet small" data-other>Ask about something else</button></div>` : ""}
      ${app.chat.length ? "" : `<div class="ask-top">${guruFace()}<h2>${about ? `Ask me about ${esc(about.raga.name)}` : "Ask me anything about music"}</h2><p class="muted">I'll answer with things you can hear and see.${about ? " I'm less sure of the rare ragas, so check anything important with a teacher." : ""}</p><div class="ideas">${(about ? questions(about.raga) : IDEAS).map((q) => `<button type="button" class="ghost" data-q="${esc(q)}">${esc(q)}</button>`).join("")}</div></div>`}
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
    try { Object.assign(wait, await ask({ player: app.player, question: q, chat: before, step: stepById(app.progress.step), about })); }
    catch (e) { wait.text = /429/.test(e.message) ? "That's a lot of questions at once. Give me a few minutes." : "I can't think just now, because the house's AI isn't answering. Try again in a little while. Lessons still work without it."; }
    wait.wait = false;
    if (location.hash.startsWith("#/ask") && app.chat === chat) draw();
  };
  draw();
  main.onclick = async (e) => {
    const q = e.target.closest("[data-q]");
    if (q) return send(q.dataset.q);
    if (e.target.closest("[data-other]")) { app.about = null; app.chat = []; return asking(); }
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
