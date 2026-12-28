// Songs: sing or play any song from its sheet music and swaras, with the guru
// listening. Step by step waits for each note; with the beat keeps time. The
// list also finds songs that aren't here yet (seek.js).

import { TUNEBOOK } from "./tunes.js";
import { SONGS } from "./songs.js";
import { here, which, fetchTune, ready, fix } from "./seek.js";
import { written } from "./script.js";
import { Tala } from "./tala.js";
import { staff, keyboard } from "./draw.js";
import { SWARAS, semis, staffNote, nearest } from "./theory.js";
import { SOUNDS } from "./sound.js";
import { FRAME } from "./judge.js";
import { coach } from "./guru.js";
import { load, save } from "../lib/data.js";
import { esc, rich, guruFace, keyName, micTrouble, KEYS } from "./app.js";

const $ = (s, el = document) => el.querySelector(s);
const HOWS = [["sing", "🎤 Sing"], ["play", "🎻 Instrument"], ["keys", "👆 Screen keys"]];
// What each sounds when it reads a C, in semitones from middle C. The octave
// doesn't matter, since any is heard as right.
const INSTRUMENTS = [["piano", "Piano or keyboard", 0], ["violin", "Violin", 0], ["veena", "Veena", 0], ["flute", "Flute", 0], ["bansuri", "Bansuri or venu", 0], ["guitar", "Guitar", 0], ["recorder", "Recorder", 0], ["clarinet", "Clarinet or trumpet (B♭)", -2], ["tenor", "Tenor or soprano sax (B♭)", -2], ["alto", "Alto sax (E♭)", 3], ["other", "Something else", 0]];
const SPEEDS = [[0.6, "Slow"], [0.8, "Easy"], [1, "Normal"]];
const LEVEL = ["", "Easy", "Some practice", "A challenge"];

// ---------- songs that were found ----------

let found = null; // as saved
const kept = async () => { found = await load("found", []); return found; };
async function change(edit) {
  // Read again first: somebody else may have added one.
  const list = await load("found", []);
  found = edit(list);
  await save("found", found);
}
const songOf = (id) => TUNEBOOK.find((s) => s.id === id) || SONGS.find((s) => s.id === id) || (found?.some((s) => s.id === id) ? ready(found.find((s) => s.id === id)) : null);

// Finding one goes on while they look at something else.
const seek = { talk: [], choices: [], song: null, near: [], busy: "", error: "", given: "", paste: false };
const fresh = () => Object.assign(seek, { talk: [], choices: [], song: null, near: [], busy: "", error: "", given: "", paste: false });

const TROUBLE = (e) => (/429/.test(e.message) ? "That's a lot of songs at once. Give me a few minutes." : e.name === "TimeoutError" ? "That took too long, so I stopped. Try once more." : "I can't look songs up just now, because the house's AI isn't answering. The songs below still work.");

// ---------- the list ----------

export async function songList(app) {
  const { main } = app;
  try { await kept(); } catch (e) { console.warn(e); found ||= []; }
  if (location.hash !== "#/songs") return;
  const mine = app.progress.tunes || {};
  const row = (s) => { const m = mine[s.id]; return `<li class="${m?.best >= 0.9 ? "done" : ""}"><a href="#/songs/${esc(s.id)}"><span class="medal">${s.icon}</span><span class="grow"><b>${esc(s.name)}</b><small>${esc(s.found ? s.by || "Found for you" : s.level ? `${s.by} · ${LEVEL[s.level]}` : s.by)}</small>${m ? `<small class="mine">Best so far: ${Math.round(m.best * 100)}%</small>` : ""}</span></a></li>`; };
  const group = (name, list) => (list.length ? `<section><h3 class="group">${name}</h3><ol class="steps songs">${list.map(row).join("")}</ol></section>` : "");

  function finder() {
    const s = seek, last = s.talk.at(-1);
    return `<section class="card stack finder"><h3>Which song would you like?</h3>
      ${s.talk.map((m) => `<p class="said ${m.me ? "me" : ""}">${esc(m.text)}</p>`).join("")}
      ${s.near.length ? `<div class="stack"><p>Already here:</p><ol class="steps songs">${s.near.map(row).join("")}</ol><div><button type="button" class="ghost" data-look>None of these. Look for it</button></div></div>` : ""}
      ${s.song ? `<div class="notice stack"><p><b>${esc(s.song.title)}</b>${s.song.by ? `, ${esc(s.song.by)}` : ""}${s.song.year ? ` (${esc(s.song.year)})` : ""}. ${esc(s.song.about)}${s.song.starts ? ` It starts “${esc(s.song.starts)}…”` : ""}</p>
        ${s.paste ? `<label>Paste its notes or words, in swaras or letters <textarea id="given" rows="5" maxlength="6000" placeholder="S R G G G   or   C D E E E">${esc(s.given)}</textarea></label>` : ""}
        <div class="row wrap"><button type="button" data-yes ${s.busy ? "disabled" : ""}>${s.paste ? "Use these" : "Yes, get its notes"}</button><button type="button" class="ghost" data-no ${s.busy ? "disabled" : ""}>No, another one</button>${s.paste ? "" : `<button type="button" class="quiet" data-paste ${s.busy ? "disabled" : ""}>I have the notes</button>`}</div></div>` : ""}
      ${s.busy ? `<p class="busy" role="status"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span> ${esc(s.busy)}</p>` : ""}
      ${s.choices.length && !s.busy ? `<div class="row wrap chips">${s.choices.map((c) => `<button type="button" class="pill" data-choice="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
      ${s.error ? `<p class="notice warn">${esc(s.error)}</p>` : ""}
      <form class="row"><input name="q" class="grow" maxlength="200" autocomplete="off" aria-label="${last && !last.me ? "Your answer" : "A song's name"}" placeholder="${last && !last.me ? "Your answer" : "Name, a line, or film"}" ${s.busy ? "disabled" : ""}><button ${s.busy ? "disabled" : ""}>${last && !last.me ? "Answer" : "Find it"}</button></form>
      ${s.talk.length && !s.busy ? '<div><button type="button" class="quiet small" data-over>Start over</button></div>' : '<p class="hint">Any song, in any language. If more than one fits, I\'ll ask.</p>'}</section>`;
  }
  const at = () => location.hash === "#/songs" && $(".finder");
  const paint = () => { if (at()) $(".finder").outerHTML = finder(); };
  main.innerHTML = `<div class="page"><section><h2 class="big-h">Songs</h2><p class="muted">Sing or play along from the sheet music and the swaras. I'll listen and tell you how it's going.</p></section>${finder()}
    ${group("Found for this house", found.map((s) => ({ ...s, found: true })).reverse())}
    ${["First songs", "Old favourites", "Celebrations"].map((k) => group(k, TUNEBOOK.filter((s) => s.kind === k))).join("")}
    ${group("Bhajans", SONGS)}</div>`;

  async function look() {
    Object.assign(seek, { near: [], choices: [], song: null, error: "", busy: "Looking for it…" });
    paint();
    const talk = seek.talk;
    try {
      const r = await which(talk);
      if (talk !== seek.talk) return;
      if (r.status === "found") { seek.song = r.song; talk.push({ text: "Is it this one?" }); } else { talk.push({ text: r.question }); seek.choices = r.choices; }
    } catch (e) { console.warn(e); if (talk === seek.talk) seek.error = TROUBLE(e); }
    if (talk === seek.talk) { seek.busy = ""; paint(); }
  }
  async function write() {
    seek.given = seek.paste ? ($("#given")?.value || "").trim() : "";
    const { song, talk, given } = seek;
    Object.assign(seek, { error: "", busy: `Writing down ${song.title}, twice, to check one against the other. This can take a minute or two.` });
    paint();
    try {
      const s = await fetchTune(song, { given });
      s.about = song.about; s.asked = song;
      await change((l) => [...l, s].slice(-80));
      if (talk !== seek.talk) return;
      fresh();
      if (at()) app.go(`songs/${s.id}`);
    } catch (e) { console.warn(e); if (talk === seek.talk) { seek.busy = ""; seek.error = /no tune/.test(e.message) ? "I couldn't write that one down. If you can find its notes anywhere, paste them in and I'll use those." : TROUBLE(e); paint(); } }
  }
  const say = (q) => {
    q = String(q || "").trim();
    if (!q || seek.busy) return;
    const first = !seek.talk.length;
    seek.talk.push({ me: true, text: q });
    Object.assign(seek, { choices: [], song: null, error: "", paste: false });
    seek.near = first ? here(q, found.map(ready)) : [];
    if (seek.near.length) return paint();
    look();
  };
  main.onsubmit = (e) => { e.preventDefault(); if (at()) say(new FormData(e.target).get("q")); };
  main.onclick = (e) => {
    const t = e.target, c = t.closest("[data-choice]");
    if (c) return say(c.dataset.choice);
    if (t.closest("[data-look]")) return void look();
    if (t.closest("[data-yes]")) return void write();
    if (t.closest("[data-paste]")) { seek.paste = true; paint(); return $("#given")?.focus(); }
    if (t.closest("[data-no]")) { seek.song = null; seek.paste = false; seek.talk.push({ me: true, text: "No, not that one." }, { text: "Tell me more: its first line, who sings it, or the film." }); paint(); return $(".finder input")?.focus(); }
    if (t.closest("[data-over]")) { fresh(); paint(); $(".finder input")?.focus(); }
  };
  app.stop = () => { main.onsubmit = null; };
}

// ---------- one song ----------

export async function startTune(app, id) {
  const { player, sound, ear, talk, main } = app, kid = player.kind === "little";
  if (id.startsWith("f-") && !found) try { await kept(); } catch (e) { console.warn(e); }
  if (location.hash !== `#/songs/${id}`) return;
  let song = songOf(id);
  if (!song) { main.innerHTML = `<div class="page"><p class="notice warn">That song isn't here any more. <a href="#/songs">See all the songs</a></p></div>`; main.onclick = null; return; }
  const tala = new Tala(sound);
  const set = Object.assign({ how: { voice: "sing", real: "play", screen: "keys" }[player.input], inst: "piano", key: 60, home: 60, tempo: 0.8, mode: "wait", guide: false, swaras: true, letters: true, script: player.script, lead: player.sound }, player.tunes);
  const keepSet = () => app.change({ tunes: { ...set } });

  let run = 0, doing = "", li = 0, ni = 0, results = [], bubble = "", mood = "", opened = false, fixing = false, review = null, trouble = "", hint = null;

  const inst = () => INSTRUMENTS.find(([k]) => k === set.inst) || INSTRUMENTS[0];
  const own = () => set.how === "play" && ["veena", "bansuri"].includes(set.inst); // tuned to a Sa of their own, and read from C
  // Where Sa is written, and where it sounds.
  const page = () => (set.how === "sing" || own() ? 60 : set.key);
  const sa = () => (set.how === "sing" ? player.sa || 60 : own() ? set.home : set.key + (set.how === "play" ? inst()[2] : 0));
  const beat = () => song.beat / set.tempo;
  const said = (n) => `${player.script === "tamil" ? SWARAS[n.s].tamil : SWARAS[n.s].name}${n.a ? (n.a < 0 ? "♭" : "♯") : ""}`;
  const text = (line) => (song.plain ? line.syl.map((y) => y.text) : written(line, set.script, song));
  const showsKeys = () => set.how === "keys" || (set.how === "play" && set.inst === "piano");

  // ---------- drawing ----------

  let pen = null;
  const wide = (t) => { pen ||= document.createElement("canvas").getContext("2d"); pen.font = `650 17px ${getComputedStyle(document.body).fontFamily}`; return pen.measureText(t).width; };
  function lineHTML(k) {
    const l = song.lines[k], inner = main.clientWidth - 34, scale = inner > 600 ? 1.4 : 1, words = text(l);
    const drawn = staff(song.raga, l.notes, { sa: page(), script: set.swaras ? player.script : "none", letters: set.letters, bar: song.bar, lead: l.lead ?? song.lead, ties: true, results: results[k], across: Math.min(960, inner) / scale, scale, tap: true,
      words: l.syl.map((y, i) => { const t = words[i] + (y.last ? "" : "‑"); return { text: t, at: y.at, wide: wide(t) }; }) });
    return `<span class="score-line">${drawn}</span>${l.means ? `<em>${esc(l.means)}</em>` : ""}${l.sure !== undefined && l.sure < 0.85 ? '<em class="unsure">I\'m less sure of this line. Check it by ear.</em>' : ""}`;
  }
  const redraw = (k) => { const b = $(`.bl[data-k="${k}"]`); if (b) b.innerHTML = lineHTML(k); };
  const range = () => { const all = song.lines.flatMap((l) => l.notes.map((n) => semis(song.raga, n))); return [Math.min(...all), Math.max(...all)]; };
  const keys = () => { const [a, b] = range(); return keyboard(song.raga, sa(), { script: player.script, from: sa() + a - 1, to: sa() + b + 1 }); };

  const tabs = (name, list) => `<div class="tabs">${list.map(([k, n]) => `<button type="button" class="tab" data-set="${name}" data-v="${k}" aria-selected="${String(set[name]) === String(k)}">${n}</button>`).join("")}</div>`;
  const tick = (name, label, on = set[name]) => `<label class="tick"><input type="checkbox" data-tick="${name}" ${on ? "checked" : ""}> ${label}</label>`;
  const pick = (name, list, now) => `<select data-pick="${name}">${list.map(([k, n]) => `<option value="${k}" ${String(k) === String(now) ? "selected" : ""}>${n}</option>`).join("")}</select>`;
  function options() {
    const spoken = song.plain ? [] : [["latin", "abc"], ["nagari", "अ"], ["tamil", "அ"]];
    return `<details class="card opts" ${opened ? "open" : ""}><summary>Speed, key, sound and what's shown</summary><div class="stack">
      <div class="set"><b>Speed</b>${tabs("tempo", SPEEDS)}</div>
      ${set.how === "sing" ? `<div class="set"><b>Sa is ${keyName(sa())}</b><span class="row"><button type="button" class="ghost" data-sa="-1">Lower</button><button type="button" class="ghost" data-sa="1">Higher</button></span></div><p class="hint">Move it until the whole song sits comfortably. It's always written with Sa on C.</p>`
        : own() ? `<div class="set"><b>Your instrument's Sa</b>${pick("home", KEYS.map((k, i) => [60 + i, k]), set.home)}</div><p class="hint">It's written with Sa on C, and I listen for it at your Sa.</p>`
        : `<div class="set"><b>Written with Sa on</b>${pick("key", KEYS.map((k, i) => [60 + i, k]), set.key)}</div>${inst()[2] && set.how === "play" ? `<p class="hint">The page shows what you finger. I listen for what comes out, which is ${keyName(sa())} when you play your ${keyName(page())}.</p>` : ""}`}
      <div class="set"><b>The guru plays</b>${pick("lead", SOUNDS.map(([k, n]) => [k, k === "voice" ? "Singing" : n]), set.lead)}</div>
      ${spoken.length ? `<div class="set"><b>Words in</b>${tabs("script", spoken)}</div>` : ""}
      <div class="ticks">${tick("swaras", "Swaras")}${tick("letters", "Letter names")}${tick("guide", "Play the tune with me, on the beat")}${set.how === "keys" ? "" : tick("phones", "I'm wearing headphones", player.phones)}</div>
      ${set.guide && !hears() ? '<p class="hint">Without headphones I\'d hear myself instead of you, so I won\'t mark you while I play along.</p>' : ""}</div></details>`;
  }

  function frame() {
    const m = (k, n) => `<button type="button" class="tab" data-set="mode" data-v="${k}" aria-selected="${set.mode === k}">${n}</button>`;
    main.innerHTML = `<div class="page song tune"><header class="song-top"><a class="up" href="#/songs" aria-label="All the songs">‹</a><div class="grow"><h2>${esc(song.name)}</h2><small class="muted">${esc(song.by || "")}</small></div><div class="tabs modes">${m("wait", "Step by step")}${m("time", "With the beat")}</div></header>
      <div class="row wrap hows">${tabs("how", HOWS)}${set.how === "play" ? pick("inst", INSTRUMENTS, set.inst) : ""}</div>
      <section class="guru ${mood}" id="guru">${guruFace()}<div class="bubble" role="status" aria-live="polite" id="bubble">${rich(bubble)}</div></section>
      <section class="card lyrics scored" id="lyrics">${song.lines.map((_, k) => `<div class="bl" data-k="${k}">${lineHTML(k)}</div>`).join("")}</section>
      ${showsKeys() ? `<div id="t-keys">${keys()}</div>` : ""}
      <div class="do song-do" id="do"></div>${options()}${song.found ? fixer() : ""}
      ${song.about || song.found ? `<section class="card stack about"><h3>About this song</h3>${song.about ? `<p>${esc(song.about)}</p>` : ""}${song.found ? `<p class="hint">${/you gave me/.test(song.from) ? "These are the notes you gave me." : `I wrote this down from what I know${song.from ? ` (${esc(song.from)})` : ""}, not from its printed score. Trust your ear over it.`}</p>` : ""}</section>` : ""}</div>`;
    $(".opts").ontoggle = (e) => { opened = e.target.open; };
    buttons();
    light(li, doing ? ni : -1, true);
  }

  function buttons() {
    document.body.classList.toggle("playing", !!doing);
    const el = $("#do"), b = (act, label, cls = "ghost") => `<button type="button" class="${cls}" data-do="${act}">${label}</button>`;
    if (!el) return;
    if (doing === "listen") el.innerHTML = b("stop", "◼ Stop", "big");
    else if (doing) el.innerHTML = `<span class="ring live" id="ring"><i></i>${set.how === "sing" ? "🎤" : set.how === "play" ? "🎻" : "👆"}</span>${doing === "wait" ? b("hint", "▶ This note") + b("skip", "Skip") : ""}${b("stop", "◼ Stop")}`;
    else if (review?.line !== undefined) el.innerHTML = `${b("practise", `Practise line ${review.line + 1}`, "big")}${b("start", "↺ All of it")}`;
    else el.innerHTML = `${b("listen", "▶ Listen first")}${b("start", li ? `Start from line ${li + 1}` : set.how === "sing" ? "🎤 I'll sing" : "I'll play", "big")}${li ? b("top", "↺ From the top", "quiet") : ""}`;
    if (trouble) el.insertAdjacentHTML("afterbegin", `<p class="notice warn">${esc(trouble)}</p>`);
  }

  function say(t, how = "") {
    bubble = t; mood = how;
    if ($("#bubble")) $("#bubble").innerHTML = rich(t);
    if ($("#guru")) $("#guru").className = `guru ${how}`;
  }

  // light points at note n of line k, and keeps it in view.
  let row = "";
  function light(k, n, jump = false) {
    const box = $(`.bl[data-k="${k}"]`), list = $("#lyrics");
    if (!box) return;
    main.querySelectorAll(".bl.now").forEach((x) => x !== box && x.classList.remove("now"));
    box.classList.add("now");
    main.querySelectorAll(".staff .n.now").forEach((x) => x.classList.remove("now"));
    const at = [...box.querySelectorAll(`.n[data-i="${n}"]`)];
    at.forEach((x) => x.classList.add("now"));
    const id = `${k}/${at[0]?.dataset.r ?? ""}`;
    if (id !== row || jump) {
      row = id;
      const to = (at[0] || box).getBoundingClientRect().top - list.getBoundingClientRect().top;
      list.scrollTo({ top: list.scrollTop + to - Math.min(40, list.clientHeight * 0.12), behavior: jump || matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    }
    main.querySelectorAll(".key.next").forEach((x) => x.classList.remove("next"));
    const note = song.lines[k].notes[n];
    if (note) $(`#t-keys .key[data-midi="${sa() + semis(song.raga, note)}"]`)?.classList.add("next");
  }

  // ---------- listening ----------

  let keyed = false;
  const hears = () => set.how === "keys" || keyed || player.phones || !set.guide;
  async function openEars(my) {
    sound.wake();
    keyed = set.how === "keys" || (set.how === "play" && (await ear.openMidi()));
    if (!keyed) await ear.openMic();
    return my === run;
  }
  // Each listen ends at a silence, so it's begun again until this run is over.
  async function listening(my, heard) {
    let quiet = 0;
    while (my === run) {
      const got = await ear.listen({ raga: song.raga, sa: sa(), keys: keyed, onFrame: (t, at, struck) => { if (my !== run) return; $("#ring")?.style.setProperty("--on", at === null ? 0 : 1); heard(t, at, struck); } });
      if (my !== run) return;
      quiet = got.reason === "quiet" ? quiet + 1 : 0;
      if (quiet >= 4 && doing === "wait") { halt(); say("It went quiet, so I stopped listening. Start again whenever you like."); return buttons(); }
    }
  }
  // How far what was heard is from a note, in semitones; the octave only
  // matters on the screen's keys.
  const off = (at, n) => { const far = at - semis(song.raga, n); return set.how === "keys" ? far : far - 12 * Math.round(far / 12); };
  const near = () => (set.how === "sing" ? 0.62 : 0.5);

  let awake = null;
  async function stayAwake(on) { try { if (on) awake ||= await navigator.wakeLock?.request("screen"); else { const a = awake; awake = null; await a?.release(); } } catch { /* it may dim, that's all */ } }
  function halt() {
    run++;
    doing = "";
    tala.stop(); ear.stop("paused"); ear.closeMic(); sound.stopAll(); talk.stop();
    if (sound.ctx) sound.drone(false);
    stayAwake(false);
  }
  async function begin(what) {
    halt();
    const my = run;
    doing = what; review = null; trouble = "";
    stayAwake(true);
    if (what === "listen") { sound.wake(); return my; }
    try { if (!(await openEars(my))) return -1; } catch (e) { if (my === run) { halt(); say(micTrouble(e), "kind"); buttons(); } return -1; }
    return my;
  }

  // ---------- step by step ----------

  async function wait(only = null) {
    const my = await begin("wait");
    if (my !== run) return;
    const from = only ?? li, to = only ?? song.lines.length - 1;
    for (let k = from; k <= to; k++) { results[k] = null; redraw(k); }
    li = from; ni = 0;
    say(set.how === "sing" ? "Sing each note as it lights up, and hold it till I move on." : "Play each note as it lights up. I'll wait for you.", "listening");
    buttons();
    light(li, 0, true);
    let held = 0, wrong = 0, last = null, gap = true, since = 0, miss = null;
    const target = () => song.lines[li].notes[ni];
    const next = () => {
      const n = target(), at = semis(song.raga, n);
      (results[li] ||= [])[ni] = miss || { result: "good", cents: 0 };
      const g = main.querySelectorAll(`.bl[data-k="${li}"] .n[data-i="${ni}"]`);
      g.forEach((x) => x.classList.add(`r-${results[li][ni].result}`));
      held = wrong = 0; miss = null; gap = false; since = sound.now; hint = null;
      last = at;
      if (bubble && mood === "kind") say(" ", "listening");
      if (++ni < song.lines[li].notes.length) return light(li, ni);
      const r = results[li], good = r.filter((x) => x.result === "good").length;
      say(good === r.length ? `Line ${li + 1}: every note right.` : `Line ${li + 1}: ${good} of ${r.length} right first time.`, "happy");
      if (li >= to) { li = from; ni = 0; return over("wait", from, to); }
      li++; ni = 0;
      light(li, 0);
    };
    step = { next: () => { miss = { result: "missed", cents: null }; next(); } };
    listening(my, (t, at, struck) => {
      if (hint !== null) { if (sound.now < hint) return; hint = null; gap = true; }
      if (at === null) { gap = true; held = 0; return; }
      if (struck) gap = true;
      const n = target(), d = off(at, n), same = last !== null && semis(song.raga, n) === last;
      // The same note again needs a new breath, tongue or press; sung on
      // without a break, its own length has to pass.
      if (same && !gap && sound.now - since < n.d * beat() * 0.8) return;
      if (Math.abs(d) <= near()) { wrong = 0; if (++held >= (keyed ? 1 : set.how === "sing" ? 6 : 4)) next(); return; }
      held = 0;
      // The last note may still be ringing.
      if (last !== null && !struck && Math.abs(at - last - 12 * Math.round((at - last) / 12)) < 0.6) return;
      if (++wrong < (keyed ? 1 : 12)) return;
      wrong = 0;
      const h = nearest(song.raga, semis(song.raga, n) + d);
      miss = { result: d < 0 ? "low" : "high", cents: Math.round(d * 100), heard: h };
      const name = Math.abs(d) < 0.95 || !h || semis(song.raga, h) === semis(song.raga, n) ? "Nearly" : `I heard ${said(h)}`;
      say(`${name}. Go **${d < 0 ? "higher" : "lower"}**, to ${said(n)}${set.how === "sing" ? "" : ` (${staffNote(song.raga, n, page()).name})`}.`, "kind");
    });
  }
  let step = null;

  // ---------- with the beat ----------

  async function time(only = null) {
    const my = await begin("time");
    if (my !== run) return;
    const from = only ?? li, to = only ?? song.lines.length - 1, marks = hears(), b = beat(), key = sa();
    for (let k = from; k <= to; k++) { results[k] = null; redraw(k); }
    li = from; ni = 0;
    // Everything at once would drown them out of the microphone.
    const loud = keyed || player.phones || !marks;
    try { if (set.guide) await sound.load(set.lead); } catch (e) { console.warn(e); halt(); trouble = "The sound didn't load. Check the connection and try again."; return buttons(); }
    if (my !== run) return;
    if (loud && player.drone) sound.drone(true, key, song.raga, 0.28);
    say(marks ? "Here's the beat. Come in after I count." : "Play along with me.", "listening");
    buttons();
    light(li, 0, true);
    const lead = song.lines[from].lead ?? song.lead ?? 0, t0 = sound.now + 0.3 + (song.bar + (lead ? song.bar - lead : 0)) * b;
    const plan = [];
    let t = 0;
    for (let k = from; k <= to; k++) { const line = song.lines[k]; plan.push({ line, from: t }); line.notes.forEach((n, i) => { (plan.at(-1).notes ||= []).push({ n, k, i, a: t, z: t + n.d }); t += n.d; }); }
    const notes = plan.flatMap((p) => p.notes), all = t, heard = [];
    const count = -(song.bar + (lead ? song.bar - lead : 0)) * 2;
    let half = count, nextLine = 0, marked = 0;
    const timer = setInterval(() => {
      if (my !== run) return clearInterval(timer);
      while (half < all * 2 && t0 + (half * b) / 2 < sound.now + 0.45) {
        const when = t0 + (half * b) / 2;
        if (when > sound.now) {
          if (half < 0 ? half % 2 === 0 : !loud && half % 2 === 0) tala.strike("k", when, key, half < 0 ? 0.6 : 0.22);
          else if (half >= 0 && loud) tala.half(song.bar, half - lead * 2, when, key, 0.26);
        }
        half++;
      }
      const p = plan[nextLine];
      if (p && set.guide && t0 + p.from * b < sound.now + 2) {
        nextLine++;
        const bhajan = !song.plain && set.lead === "voice";
        sound.play(song.raga, p.line.notes, { sa: key, beat: b, sound: set.lead, loud: 0.7, at: t0 + p.from * b, words: bhajan ? { song: song.id, line: p.line } : null }).then((x) => { if (my !== run) x.stop(); }).catch(console.warn);
      }
    }, 80);
    if (marks) listening(my, (at, pitch, struck) => { if (pitch !== null) heard.push({ t: at, at: pitch, struck }); });
    const draw = () => {
      if (my !== run) return;
      const now = (sound.now - t0) / b;
      if (now >= 0) {
        const i = notes.findLastIndex((x) => x.a <= now + 1e-6);
        if (notes[i].k !== li || notes[i].i !== ni || now < 0.1) { li = notes[i].k; ni = notes[i].i; light(li, ni); }
      } else {
        const left = Math.ceil(-now);
        if (left <= song.bar && bubble !== `${left}`) say(`${left}`, "listening");
      }
      if (now >= 0 && /^\d+$/.test(bubble)) say(marks ? "I'm listening." : "Play along with me.", "listening");
      while (marks && marked < notes.length && now * b > notes[marked].z * b + 0.18) {
        const x = notes[marked++], r = mark(x, heard, t0, b, notes[marked - 2]);
        (results[x.k] ||= [])[x.i] = r;
        main.querySelectorAll(`.bl[data-k="${x.k}"] .n[data-i="${x.i}"]`).forEach((g) => g.classList.add(`r-${r.result}`));
      }
      if (now * b > all * b + 0.3) { clearInterval(timer); li = from; ni = 0; if (marks) return over("time", from, to); halt(); say("That's all of it. Turn the tune off, or put headphones on, and I'll listen to you.", "happy"); return buttons(); }
      requestAnimationFrame(draw);
    };
    draw();
  }

  // mark looks at what was heard while a note was due. A microphone hears
  // things a little late.
  function mark({ n, a, z }, heard, t0, b, before) {
    const late = keyed ? 0.02 : 0.07, from = t0 + a * b + late, to = t0 + z * b + late;
    if (keyed) {
      const mine = heard.filter((h) => h.t > from - 0.22 && h.t < to - Math.min(0.12, (to - from) * 0.4)), hit = mine.find((h) => Math.abs(off(h.at, n)) < 0.5);
      if (hit) return { result: "good", cents: 0, late: hit.t - from };
      // An early press belongs to the note before, if it was right for that.
      const w = mine.filter((h) => !(before && Math.abs(off(h.at, before.n)) < 0.5)).at(-1);
      return w ? { result: "wrong", cents: Math.round(off(w.at, n) * 100), heard: nearest(song.raga, semis(song.raga, n) + off(w.at, n)) } : { result: "missed", cents: null };
    }
    const mine = heard.filter((h) => h.t > from - 0.12 && h.t < to + 0.1), want = Math.max(3, ((to - from) / FRAME) * 0.3);
    const right = mine.filter((h) => Math.abs(off(h.at, n)) <= near());
    if (right.length >= Math.min(want, 14)) return { result: "good", cents: 0, late: right[0].t - from };
    const inside = mine.filter((h) => h.t >= from + (to - from) * 0.2 && h.t <= to);
    if (inside.length < 3) return { result: "missed", cents: null };
    const d = inside.map((h) => off(h.at, n)).sort((x, y) => x - y)[inside.length >> 1];
    return { result: Math.abs(d) < 1.1 ? (d < 0 ? "low" : "high") : "wrong", cents: Math.round(d * 100), heard: nearest(song.raga, semis(song.raga, n) + d) };
  }

  // ---------- how it went ----------

  const WORTH = { good: 1, low: 0.5, high: 0.5, wrong: 0, missed: 0 };
  async function over(mode, from, to) {
    halt();
    const my = run, lines = [];
    for (let k = from; k <= to; k++) { const r = results[k] || []; lines.push({ k, score: r.reduce((t, x) => t + WORTH[x.result], 0) / (r.length || 1), r }); }
    const all = lines.flatMap((l) => l.r), score = all.reduce((t, x) => t + WORTH[x.result], 0) / all.length;
    const lates = all.map((x) => x.late).filter((x) => x !== undefined).sort((a, b) => a - b), late = lates.length > 4 ? lates[lates.length >> 1] : 0;
    const worst = [...lines].sort((a, b) => a.score - b.score)[0];
    review = { score, ...(worst.score < 0.9 && { line: worst.k }) };
    const tunes = (app.progress.tunes ||= {}), was = tunes[song.id] || { best: 0, times: 0 };
    // Only the whole song counts as its best.
    if (from === 0 && to === song.lines.length - 1) { tunes[song.id] = { best: +Math.max(was.best, score).toFixed(2), times: was.times + 1 }; if (score >= 0.85) app.progress.stars = (app.progress.stars || 0) + 1; }
    const day = app.today();
    if (!app.progress.days.includes(day)) app.progress.days.push(day);
    app.keep();
    for (const l of lines) redraw(l.k);
    const good = all.filter((x) => x.result === "good").length, slips = {};
    for (const l of lines) l.r.forEach((x, i) => { if (x.result !== "good") { const s = said(song.lines[l.k].notes[i]); slips[s] = (slips[s] || 0) + 1; } });
    const hard = Object.entries(slips).sort((a, b) => b[1] - a[1])[0];
    const count = kid ? "" : `**${good} of ${all.length}** notes right${mode === "wait" ? " first time" : ""}. `;
    const flat = all.filter((x) => x.result === "low").length, sharp = all.filter((x) => x.result === "high").length, all1 = mode === "time" && Math.max(flat, sharp) > all.length * 0.5;
    const plain = all1 ? `${count}Nearly every note was a little too ${flat > sharp ? "low" : "high"}, all the same way.${set.how === "sing" ? ` Listen for Sa first, or move Sa ${flat > sharp ? "lower" : "higher"} below.` : " Check your tuning."}` : `${count}${score > 0.97 ? "Beautiful." : score > 0.8 ? "That's going well." : score > 0.5 ? "It's coming along." : "This one takes time. Go slower, one line at a time."}${hard && hard[1] > 1 ? ` ${hard[0]} slipped most often.` : ""}${review.line !== undefined && lines.length > 1 ? ` Line ${review.line + 1} needs the most work.` : ""}${late > 0.2 ? " You're coming in a little behind the beat." : ""}`;
    say(plain, score >= 0.6 ? "happy" : "kind");
    buttons();
    light(review.line ?? from, -1, true);
    try {
      const c = await coach({ player, song, how: set.how === "sing" ? "singing" : set.how === "keys" ? "on the screen's keys" : `playing: ${inst()[1]}`, mode, tempo: set.tempo, late,
        lines: lines.map((l) => ({ n: l.k + 1, words: text(song.lines[l.k]).join(" "), notes: song.lines[l.k].notes, r: l.r })) });
      if (my !== run || doing) return;
      if (c.line && lines.some((l) => l.k === c.line - 1 && l.score < 0.95)) review.line = c.line - 1;
      say(count + c.say, score >= 0.6 ? "happy" : "kind");
      buttons();
      if (player.talk || kid) talk.say(c.say);
    } catch (e) { console.warn(e); if (my === run && (player.talk || kid)) talk.say(plain.replace(/\*/g, "")); }
  }

  // ---------- listening to the guru ----------

  async function listen(k0 = li) {
    const my = await begin("listen");
    say("Listen, and follow the light.", "singing");
    buttons();
    try {
      for (let k = k0; k < song.lines.length && my === run; k++) {
        li = k;
        const l = song.lines[k], p = await sound.play(song.raga, l.notes, { sa: sa(), beat: beat(), sound: set.lead, words: !song.plain && set.lead === "voice" ? { song: song.id, line: l } : null });
        if (my !== run) return p.stop();
        const draw = () => { if (my !== run || !sound.playing.has(p)) return; const i = p.line.starts.findLastIndex((x) => x <= sound.now - p.start); if (i !== ni || !main.querySelector(".n.now")) light(k, (ni = Math.max(0, i))); requestAnimationFrame(draw); };
        light(k, (ni = 0));
        draw();
        await p.done;
      }
      if (my !== run) return;
      halt();
      li = k0; ni = 0;
      say("Now you.", "");
      buttons();
      light(li, -1);
    } catch (e) { console.warn(e); if (my === run) { halt(); trouble = "The sound didn't load. Check the connection and try again."; buttons(); } }
  }

  // ---------- putting a found song right ----------

  function fixer() {
    return `<details class="card opts fixer" ${fixing ? "open" : ""}><summary>Something doesn't sound right?</summary><div class="stack">
      <p class="hint">Change the swaras of a line: a dot after is the lower octave, ' the higher, and :2 holds a note for two beats. Capital letters: S R G M P D N.</p>
      ${song.lines.map((l, k) => `<div class="fix"><label>${k + 1}. ${esc(l.words.replace(/-/g, ""))}<input data-fix="${k}" value="${esc(l.tune)}" autocomplete="off" autocapitalize="off" spellcheck="false"></label><button type="button" class="ghost small" data-try="${k}">▶</button></div>`).join("")}
      <div class="row wrap"><button type="button" data-savefix>Save my changes</button></div>
      <label>Or tell me what's wrong, and I'll write it again<input id="wrong" maxlength="300" placeholder="The second line should go higher"></label>
      <div class="row wrap"><button type="button" class="ghost" data-rewrite>Write it again</button><button type="button" class="quiet" data-remove>Remove this song</button></div><p id="fix-say" role="status"></p></div></details>`;
  }
  const fixSay = (t, bad = false) => { const p = $("#fix-say"); if (p) { p.className = `notice ${bad ? "warn" : ""}`; p.textContent = t; } };
  const readFix = (k) => { const i = $(`[data-fix="${k}"]`), l = found.find((s) => s.id === song.id).lines[k]; return i.value.trim() === l.tune ? l : fix(l, i.value, song.notes); };
  async function store(edit) { await change((list) => list.map((s) => (s.id === song.id ? edit(s) : s))); song = songOf(song.id); results = []; review = null; li = ni = 0; }

  // ---------- hands ----------

  const start = (only = null) => (set.mode === "wait" ? wait(only) : time(only));
  main.onclick = async (e) => {
    const t = e.target, act = t.closest("[data-do]")?.dataset.do, s = t.closest("[data-set]"), by = t.closest("[data-sa]");
    if (s) {
      halt(); trouble = "";
      set[s.dataset.set] = s.dataset.set === "tempo" ? Number(s.dataset.v) : s.dataset.v;
      if (["mode", "how"].includes(s.dataset.set)) { review = null; results = []; ni = 0; greet(); }
      keepSet();
      return frame();
    }
    if (by) { halt(); app.change({ sa: Math.max(41, Math.min(69, sa() + Number(by.dataset.sa))) }); frame(); sound.wake(); return void sound.play(song.raga, [{ s: "S", o: 0, d: 2 }], { sa: sa(), beat: 0.6 }).catch(() => {}); }
    if (act === "stop") { halt(); ni = 0; say("Stopped. Tap a line to start from there."); return buttons(); }
    if (act === "listen") return void listen();
    if (act === "start") { if (review) li = 0; return void start(); }
    if (act === "practise") return void start(review.line);
    if (act === "top") { li = 0; buttons(); return light(0, -1, true); }
    if (act === "skip") return step?.next();
    if (act === "hint") {
      // Don't take my own note for theirs.
      hint = Infinity;
      const my = run, p = await sound.play(song.raga, [{ ...song.lines[li].notes[ni], d: 2 }], { sa: sa(), beat: 0.5, sound: set.lead }).catch(() => null);
      await p?.done;
      if (my === run) hint = sound.now + 0.3;
      return;
    }
    const n = t.closest(".bl .n"), line = t.closest(".bl");
    if (line && !doing) {
      li = Number(line.dataset.k); ni = 0; review = null;
      buttons(); light(li, n ? Number(n.dataset.i) : -1);
      if (n) { const x = song.lines[li].notes[n.dataset.i]; sound.play(song.raga, [{ ...x, d: Math.max(1, x.d) }], { sa: sa(), beat: 0.6, sound: set.lead }).catch(() => {}); }
      return;
    }
    const tr = t.closest("[data-try]");
    if (tr) { const l = readFix(tr.dataset.try); if (!l) return fixSay(`I can't read line ${Number(tr.dataset.try) + 1}. It should look like S R G:2 P'.`, true); halt(); buttons(); const notes = ready({ ...found.find((x) => x.id === song.id), lines: [l] }).lines[0].notes; return void sound.play(song.raga, notes, { sa: sa(), beat: beat(), sound: set.lead }).catch(() => {}); }
    if (t.closest("[data-savefix]")) {
      const lines = song.lines.map((_, k) => readFix(k)), bad = lines.findIndex((l) => !l);
      if (bad >= 0) return fixSay(`I can't read line ${bad + 1}. It should look like S R G:2 P', with swaras this song uses.`, true);
      halt();
      try { fixing = true; await store((x) => ({ ...x, lines })); frame(); fixSay("Saved."); } catch (err) { console.warn(err); fixSay("I couldn't save that. Try again in a moment.", true); }
      return;
    }
    const again = t.closest("[data-rewrite]");
    if (again) {
      const s0 = found.find((x) => x.id === song.id), wrong = $("#wrong").value.trim(), here = song.id;
      halt(); buttons();
      again.disabled = true;
      fixSay("Writing it again. This can take a minute or two.");
      try {
        const x = await fetchTune(s0.asked || { title: s0.name, by: s0.by, free: false }, { hint: `${wrong || "it didn't sound right"}. The last try was: ${s0.lines.map((l) => l.tune).join(" | ")}` });
        if (song.id !== here || location.hash !== `#/songs/${here}`) return change((list) => list.map((y) => (y.id === here ? { ...x, id: here, about: y.about, asked: y.asked } : y)));
        halt(); fixing = true;
        await store((y) => ({ ...x, id: y.id, about: y.about, asked: y.asked }));
        frame(); fixSay("Here's another try. Listen to it.");
      } catch (err) { console.warn(err); again.disabled = false; fixSay(TROUBLE(err), true); }
      return;
    }
    const gone = t.closest("[data-remove]");
    if (gone) {
      if (!gone.dataset.sure) { gone.dataset.sure = 1; gone.textContent = "Really remove it, for everybody?"; return; }
      halt();
      try { await change((l) => l.filter((x) => x.id !== song.id)); app.go("songs"); } catch (err) { console.warn(err); fixSay("I couldn't remove it. Try again in a moment.", true); }
    }
  };
  main.onchange = (e) => {
    const k = e.target.dataset.tick, p = e.target.dataset.pick;
    if (!k && !p) return;
    halt();
    if (k === "phones") app.change({ phones: e.target.checked });
    else if (k) set[k] = e.target.checked;
    else set[p] = ["key", "home"].includes(p) ? Number(e.target.value) : e.target.value;
    keepSet();
    frame();
  };
  main.onpointerdown = (e) => {
    const k = e.target.closest("#t-keys .key");
    if (!k) return;
    const m = Number(k.dataset.midi);
    sound.key(m, set.lead).catch(() => {});
    if (set.how === "keys") ear.down(m);
    const up = () => { ear.up(m); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  ear.onKey = (m, from, down) => {
    if (from === "midi" && down) sound.key(m);
    main.querySelectorAll(`.key[data-midi="${m}"]`).forEach((x) => x.classList.toggle("down", down));
  };
  const greet = () => say(song.found && song.lines.some((l) => l.sure < 0.85) && !(app.progress.tunes || {})[song.id] ? "I wrote this down for you, and I'm not certain of every line. **Listen first**, and tell me below if something's off."
    : song.found && !(app.progress.tunes || {})[song.id] ? "I wrote this down for you. **Listen first**, to check it's the tune you know."
    : set.mode === "wait" ? "Step by step: I wait for each note until it's right." : "With the beat: I count you in and keep time, then tell you how it went.");
  app.pause = () => { if (!doing) return; halt(); say("Paused."); buttons(); };
  app.resize = () => { if (!doing) frame(); };
  app.stop = () => { halt(); document.body.classList.remove("playing"); main.onclick = main.onchange = main.onpointerdown = null; app.pause = app.resize = null; };
  app.tune = { get song() { return song; }, set, get li() { return li; }, get ni() { return ni; }, get doing() { return doing; }, get results() { return results; }, get review() { return review; }, get bubble() { return bubble; }, sa }; // for tests
  greet();
  frame();
}
