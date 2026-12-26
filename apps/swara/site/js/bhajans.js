// The bhajans: choosing one, singing it along with the guru while the words
// light up, and learning it a line at a time.

import { SONGS, songById } from "./songs.js";
import { written } from "./script.js";
import { Tala } from "./tala.js";
import { staff, Lane } from "./draw.js";
import { pitchLine } from "./line.js";
import { judge } from "./judge.js";
import { SWARAS } from "./theory.js";
import { esc, rich, guruFace, keyName, micTrouble } from "./app.js";

const $ = (s, el = document) => el.querySelector(s);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const LEVEL = ["", "Easy", "Some practice", "A challenge"];
const LEADS = [["voice", "Sings"], ["violin", "Violin"], ["flute", "Flute"], ["off", "Silent"]];
const SCRIPTS = [["latin", "abc"], ["nagari", "अ"], ["tamil", "அ"]];
const NOTES = [["both", "Both"], ["swaras", "Swaras"], ["sheet", "Sheet"], ["words", "None"]];
const SPEEDS = [[0.75, "Slow"], [1, "Normal"], [1.2, "Brisk"]];

// Where each syllable of a line falls, in beats.
const spans = new Map();
function spanOf(line) {
  if (spans.has(line)) return spans.get(line);
  const at = [];
  let t = 0;
  for (const n of line.notes) { at.push(t); t += n.d; }
  const s = line.syl.map((y) => { const last = y.at + y.n - 1; return { from: at[y.at], to: at[last] + line.notes[last].d }; });
  spans.set(line, s);
  return s;
}

// Where each note of a line starts.
const starts = (line) => line.starts ||= line.notes.map((_, i) => line.notes.slice(0, i).reduce((t, n) => t + n.d, 0));

let pen = null;
function wideness(text) {
  pen ||= document.createElement("canvas").getContext("2d");
  pen.font = `650 17px ${getComputedStyle(document.body).fontFamily}`;
  return pen.measureText(text).width;
}

export function library(app) {
  const mine = app.progress.songs || {}, little = app.player.kind === "little";
  app.main.innerHTML = `<div class="page"><section><h2 class="big-h">Bhajans</h2><p class="muted">${little ? "Pick one, and we'll sing it together." : "Old songs of devotion, with their words. Sing along, or learn one a line at a time. Easiest first."}</p></section>
    <ol class="steps songs">${SONGS.map((s) => {
      const m = mine[s.id] || {}, known = Object.values(m.lines || {}).filter((x) => x >= 0.6).length;
      return `<li class="${m.times ? "done" : ""}"><a href="#/bhajans/${s.id}"><span class="medal">${s.icon}</span><span class="grow"><b>${esc(s.name)}</b><small>To ${esc(s.to)}${little ? "" : ` · ${esc(s.raga.name)} · ${LEVEL[s.level]}`}</small>${m.times || known ? `<small class="mine">${m.times ? `Sung ${m.times === 1 ? "once" : `${m.times} times`}` : ""}${m.times && known ? " · " : ""}${known ? `${known} of ${s.lines.length} lines learnt` : ""}</small>` : ""}</span></a></li>`;
    }).join("")}</ol></div>`;
  app.main.onclick = null;
}

export function startSong(app, id) {
  const song = songById(id);
  if (!song) return library(app);
  const { player, sound, ear, talk, main } = app, kid = player.kind === "little";
  const tala = new Tala(sound), raga = song.raga;
  const set = Object.assign({ script: player.script, lead: "voice", tempo: 1, drum: true }, player.bhajan);
  // Which notes to show; people who had turned the swaras off keep them off.
  set.notes ||= !(player.bhajan?.swaras ?? !kid) ? "words" : kid ? "swaras" : "both";
  const sheet = () => set.notes === "both" || set.notes === "sheet";
  let mode = "along", run = 0, playing = false, at = 0, li = 0, stage = "ready", results = null, marks = null, lane = null, awake = null, opened = false, note = "";
  let bubble = "", mood = "";

  const mic = player.input !== "screen";
  const sa = () => player.sa || 60;
  const beat = () => song.beat / set.tempo;
  const kept = () => ((app.progress.songs ||= {})[song.id] ||= { times: 0, lines: {} });
  const keepSet = () => app.change({ bhajan: { ...set } });

  // ---------- drawing ----------

  const swara = (n) => `${player.script === "tamil" ? SWARAS[n.s].tamil : SWARAS[n.s].name}${n.a ? (n.a < 0 ? "♭" : "♯") : ""}`;
  function lineHTML(line, res = null, swaras = set.notes === "swaras") {
    const text = written(line, set.script, song);
    let out = "";
    line.syl.forEach((y, i) => {
      if (y.first || i === 0) out += `${i ? "</span>" : ""}<span class="wd">${i === 0 && !y.first ? "<i>‑</i>" : ""}`;
      const under = swaras ? `<small>${line.notes.slice(y.at, y.at + y.n).map((n) => `<i class="${n.o > 0 ? "up" : n.o < 0 ? "dn" : ""}">${swara(n)}</i>`).join(" ")}</small>` : "";
      out += `<span class="sy ${res ? `r-${res[i]}` : ""}" data-s="${i}"><b>${text[i]}${i === line.syl.length - 1 && !y.last ? "‑" : ""}</b>${under}</span>`;
    });
    return `<span class="bw" lang="${{ latin: "sa-Latn", nagari: "sa", tamil: "ta" }[set.script]}">${out}</span></span>`;
  }

  // The line as sheet music: the staff, the swaras under it if they're
  // wanted, and the words under those.
  function scoreHTML(line, res = null) {
    const text = written(line, set.script, song), inner = main.clientWidth - (mode === "along" ? 34 : 38), scale = inner > 600 ? 1.4 : 1;
    const words = line.syl.map((y, i) => { const t = text[i] + (y.last ? "" : "‑"); return { text: t, at: y.at, wide: wideness(t), res: res?.[i] }; });
    return `<span class="score-line">${staff(raga, line.notes, { script: set.notes === "both" ? player.script : "none", bar: song.bar, lead: song.lead, ties: true, words, results: res ? marks : null, letters: mode === "lines", across: Math.min(960, inner) / scale, scale })}</span>`;
  }

  const tabs = (name, list) => `<div class="tabs">${list.map(([k, n]) => `<button type="button" class="tab" data-set="${name}" data-v="${k}" aria-selected="${String(set[name]) === String(k)}">${n}</button>`).join("")}</div>`;
  const tick = (name, text, on = set[name]) => `<label class="tick"><input type="checkbox" data-tick="${name}" ${on ? "checked" : ""}> ${text}</label>`;
  const options = () => `<details class="card opts" ${opened ? "open" : ""}><summary>Words, notes, voice, speed and pitch</summary><div class="stack">
      <div class="set"><b>Words in</b>${tabs("script", SCRIPTS)}</div>
      <div class="set"><b>Notes</b>${tabs("notes", NOTES)}</div>
      ${sheet() ? '<p class="hint">The sheet music is written with Sa on C, whichever key you sing in.</p>' : ""}
      <div class="set"><b>The guru</b>${tabs("lead", mode === "along" ? LEADS : LEADS.slice(0, 3))}</div>
      ${set.lead === "off" && mode === "along" ? '<p class="hint">Just the drum and tanpura: you carry the tune.</p>' : ""}
      <div class="set"><b>Speed</b>${tabs("tempo", SPEEDS)}</div>
      <div class="set"><b>Sa is ${keyName(sa())}</b><span class="row"><button type="button" class="ghost" data-sa="-1">Lower</button><button type="button" class="ghost" data-sa="1">Higher</button></span></div>
      <p class="hint">Too high or too low to sing? Move it until the whole song sits comfortably.</p>
      <div class="ticks">${tick("drum", "Drum and cymbals")}${tick("drone", "Tanpura", player.drone)}</div></div></details>`;
  const about = () => (kid ? "" : `<section class="card stack about"><h3>About this song</h3><p>${esc(song.about)}</p><p class="muted">${esc(song.by)}. Raga ${esc(raga.name)}, ${esc(raga.mood)}.</p><p class="hint">Notes checked against ${esc(song.from)}. Families sing these differently; go with yours.</p></section>`);

  function frame() {
    const m = `<div class="tabs modes">${[["along", "Sing along"], ["lines", "Line by line"]].map(([k, n]) => `<button type="button" class="tab" data-mode="${k}" aria-selected="${mode === k}">${n}</button>`).join("")}</div>`;
    const top = `<header class="song-top"><a class="up" href="#/bhajans" aria-label="All bhajans">‹</a><div class="grow"><h2>${esc(song.name)}</h2><small class="muted">To ${esc(song.to)}</small></div>${m}</header>`;
    let inside;
    if (mode === "along") inside = `<section class="card lyrics ${sheet() ? "scored" : ""}" id="lyrics">${song.order.map((l, k) => `<button type="button" class="bl" data-k="${k}">${lineHTML(song.lines[l])}${sheet() ? scoreHTML(song.lines[l]) : ""}<em>${esc(song.lines[l].means)}</em></button>`).join("")}</section>`;
    else {
      const l = song.lines[li], k = kept();
      inside = `<section class="guru ${mood}" id="guru">${guruFace()}<div class="bubble" role="status" aria-live="polite" id="bubble">${rich(bubble)}</div></section>
        <section class="card one"><div class="score-top"><span class="chip">${li + 1} of ${song.lines.length}</span><span class="dots-row">${song.lines.map((_, i) => `<i class="${(k.lines[i] || 0) >= 0.6 ? "on" : ""} ${i === li ? "at" : ""}"></i>`).join("")}</span></div>
        <div class="bl now ${playing && stage !== "review" ? "turn" : ""}" id="one">${sheet() ? scoreHTML(l, results) : lineHTML(l, results)}<em>${esc(l.means)}</em></div>
        ${mic ? `<canvas class="lane" id="lane" role="img" aria-label="The melody as a line, with your voice over it"></canvas>` : ""}</section>`;
    }
    main.innerHTML = `<div class="page song ${mode}">${top}${inside}<div class="do song-do" id="do"></div>${options()}${about()}</div>`;
    lane = null;
    row = "0";
    if ($("#lane")) { lane = new Lane($("#lane")); const l = song.lines[li]; lane.set(raga, l.notes, pitchLine(raga, l.notes, beat()), { script: player.script }); }
    $(".opts").ontoggle = (e) => { opened = e.target.open; };
    buttons();
    if (mode === "along") light(at, -1, true);
  }

  function buttons() {
    document.body.classList.toggle("playing", playing);
    const el = $("#do"), b = (act, text, cls = "ghost") => `<button type="button" class="${cls}" data-do="${act}">${text}</button>`;
    if (!el) return;
    if (mode === "along") el.innerHTML = playing ? b("pause", "❚❚ Pause", "big") : `${at ? b("top", "↺ From the top") : ""}${b("play", at ? "▶ Carry on" : "▶ Sing along", "big")}`;
    else if (stage === "over") el.innerHTML = b("first", "↺ Again", "ghost big") + b("along", "Sing it all", "big");
    else el.innerHTML = playing
      ? `${stage === "listen" ? `<span class="ring live" id="ring"><i></i>${player.input === "voice" ? "🎤" : "🎹"}</span>` : ""}${b("again", "Hear it again")}${b("next", li + 1 < song.lines.length ? "Next" : "Finish", stage === "review" ? "" : "ghost")}${b("pause", "❚❚", "quiet")}`
      : `${li ? b("back", "‹ Back") : ""}${b("play", stage === "ready" && !li ? "▶ Begin" : "▶ Carry on", "big")}${li + 1 < song.lines.length ? b("next", "Skip ›") : ""}`;
    if (note) el.insertAdjacentHTML("afterbegin", `<p class="notice warn">${esc(note)}</p>`);
  }

  // light shows which line and syllable we're at, t beats into the line.
  let lit = null, row = "0";
  function light(k, t, jump = false) {
    const box = mode === "along" ? $(`.bl[data-k="${k}"]`) : $("#one");
    if (!box) return;
    if (mode === "along" && (lit !== box || jump)) {
      main.querySelectorAll(".bl.now").forEach((x) => x.classList.remove("now"));
      if (lit && lit !== box) lit.querySelectorAll(".sy, .n").forEach((x) => x.classList.remove("on", "past", "now"));
      box.classList.add("now");
      const list = $("#lyrics");
      list.scrollTo({ top: box.offsetTop - list.offsetTop - list.clientHeight * 0.22, behavior: jump || matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      lit = box;
      row = "0";
    }
    const line = mode === "along" ? song.lines[song.order[k]] : song.lines[li];
    spanOf(line).forEach((s, i) => {
      const on = t >= s.from && t < s.to;
      box.querySelectorAll(`[data-s="${i}"]`).forEach((y) => {
        y.classList.toggle("past", t >= s.to);
        y.classList.toggle("on", on);
        if (on) y.style.setProperty("--p", Math.min(1, (t - s.from) / (s.to - s.from)).toFixed(2));
      });
    });
    if (sheet()) lightNote(box, t < 0 || t >= line.beats ? -1 : starts(line).findLastIndex((x) => x <= t + 1e-6));
  }

  function lightNote(box, i) {
    let g = null;
    box.querySelectorAll(".staff .n").forEach((x) => { const on = Number(x.dataset.i) === i; x.classList.toggle("now", on); if (on) g ||= x; });
    if (!g || g.dataset.r === row) return;
    // On to the next staff of a line that's taller than its box.
    row = g.dataset.r;
    const list = mode === "along" ? $("#lyrics") : box.querySelector(".score-line"), at = g.getBoundingClientRect(), page = list.getBoundingClientRect();
    if (at.bottom > page.bottom - 12 || at.top < page.top) list.scrollBy({ top: at.top - page.top - 12, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }

  function say(text, how = "") {
    bubble = text; mood = how;
    if ($("#bubble")) $("#bubble").innerHTML = rich(text);
    if ($("#guru")) $("#guru").className = `guru ${how}`;
  }

  // ---------- playing ----------

  // perform goes through lines in time, with the drum: list is [{line, sing}],
  // and on(i, beats into it) is called as it goes. Resolves true at the end.
  async function perform(list, my, { count = true, on }) {
    sound.wake();
    const lead = set.lead === "voice" ? `words/${song.id}` : set.lead;
    if (list.some((x) => x.sing)) await sound.load(lead);
    if (my !== run) return false;
    if (player.drone) sound.drone(true, sa(), raga, 0.32);
    const b = beat(), key = sa(), t0 = sound.now + 0.2 + (count ? song.bar * b : 0);
    let t = 0;
    const plan = list.map((x) => { const p = { ...x, from: t }; t += x.line.beats; return p; });
    const all = t;
    let half = count ? -song.bar * 2 : 0, next = 0;
    // The sound is lined up a little ahead of time, and only ever a line of
    // it, so changing anything takes effect at once.
    const ahead = () => {
      if (my !== run) return clearInterval(timer);
      while (half < all * 2 && t0 + (half * b) / 2 < sound.now + 0.45) {
        const when = t0 + (half * b) / 2;
        if (when > sound.now) {
          if (half < 0) { if (half % 2 === 0) { tala.strike("x", when, key, 0.3); if (set.drum) tala.strike("T", when, key, 0.3); } } else if (set.drum) tala.half(song.bar, half - (song.lead || 0) * 2, when, key, 0.34);
        }
        half++;
      }
      const p = plan[next];
      if (p && t0 + p.from * b < sound.now + 2.2) {
        next++;
        if (p.sing) sound.play(raga, p.line.notes, { sa: key, beat: b, sound: set.lead, loud: set.lead === "voice" ? 1 : 0.85, at: t0 + p.from * b, words: { song: song.id, line: p.line } }).then((x) => { if (my !== run) x.stop(); }).catch(console.warn);
      }
    };
    const timer = setInterval(ahead, 80);
    ahead();
    return new Promise((ok) => {
      const step = () => {
        if (my !== run) { clearInterval(timer); return ok(false); }
        const now = (sound.now - t0) / b;
        let i = plan.length - 1;
        while (i > 0 && plan[i].from > now) i--;
        on(i, now - plan[i].from);
        if (now >= all) { clearInterval(timer); return ok(true); }
        requestAnimationFrame(step);
      };
      step();
    });
  }

  async function stayAwake(on) {
    try { if (on) awake ||= await navigator.wakeLock?.request("screen"); else { const a = awake; awake = null; await a?.release(); } } catch { /* it may dim, that's all */ }
  }

  function halt() {
    run++;
    playing = false;
    tala.stop();
    ear.stop("paused");
    ear.closeMic();
    sound.stopAll();
    talk.stop();
    if (sound.ctx) sound.drone(false);
    stayAwake(false);
  }

  function practised() {
    const day = app.today();
    if (!app.progress.days.includes(day)) app.progress.days.push(day);
    app.keep();
  }

  async function along(from) {
    halt();
    const my = run;
    at = from; playing = true; note = "";
    stayAwake(true);
    buttons();
    try {
      const list = song.order.slice(from).map((l) => ({ line: song.lines[l], sing: set.lead !== "off" }));
      if (!(await perform(list, my, { on: (i, t) => { at = from + i; light(at, t); } }))) return;
      await sleep(700);
      if (my !== run) return;
      halt();
      at = 0;
      // Most of it, not just the last line.
      if (from <= song.order.length / 2) { kept().times++; app.progress.stars = (app.progress.stars || 0) + 1; practised(); }
      note = "";
      buttons();
      light(0, -1);
    } catch (e) { console.error(e); if (my === run) { halt(); note = "The sound didn't load. Check the connection and try again."; buttons(); } }
  }

  // Taking turns, a line at a time. With a microphone it waits, listens and
  // says how it went; without one the drum keeps going and it's their turn.
  async function lines() {
    halt();
    const my = run;
    playing = true; note = ""; stage = "sing"; results = null;
    stayAwake(true);
    let keys = false;
    if (mic) try {
      sound.wake();
      if (player.input === "real" && (await ear.openMidi())) keys = true; else await ear.openMic();
    } catch (e) { if (my !== run) return; halt(); stage = "ready"; say(micTrouble(e), "kind"); return buttons(); }
    if (my !== run) return;
    let quiet = 0, tries = 0;
    try {
      while (my === run && li < song.lines.length) {
        const line = song.lines[li];
        stage = "sing"; results = null;
        say(tries ? "Once more. Listen." : kid ? "Listen!" : "Listen.", "singing");
        frame();
        if (!mic) {
          let turn = 0;
          const ok = await perform([{ line, sing: true }, { line, sing: false }], my, { count: true, on: (i, t) => {
            if (i !== turn) { turn = i; say("Now you.", "listening"); }
            light(0, t);
          } });
          if (!ok) return;
          kept().lines[li] = Math.max(kept().lines[li] || 0, 0.6);
          practised();
          li++;
          continue;
        }
        if (!(await perform([{ line, sing: true }], my, { count: false, on: (_, t) => { light(0, t); if (lane) { lane.at = t * beat(); lane.draw(); } } }))) return;
        if (lane) { lane.at = null; lane.draw(); }
        light(0, -1);
        if (!keys && !player.phones) { sound.drone(false); await sleep(420); }
        if (my !== run) return;
        if (kid) await talk.say("", "you");
        if (my !== run) return;
        stage = "listen";
        say(player.input === "voice" ? "Now you sing." : "Now you play.", "listening");
        buttons();
        if (lane) { lane.trace = []; lane.from = null; lane.live = true; }
        const want = (n) => { const s = line.syl.findIndex((y) => n >= y.at && n < y.at + y.n); main.querySelectorAll("#one .sy").forEach((y, i) => { y.classList.toggle("on", i === s); y.classList.toggle("past", i < s); y.style.setProperty("--p", 1); }); if (sheet()) lightNote($("#one"), n); };
        want(0);
        const got = await ear.listen({ raga, notes: line.notes, sa: player.input === "voice" ? sa() : 60, beat: beat(), easy: true, keys, onStep: want,
          onFrame: (t, a) => { $("#ring")?.style.setProperty("--on", a === null ? 0 : 1); if (lane) { lane.hear(t, a, keys); lane.draw(); } } });
        if (my !== run) return;
        if (got.reason === "again") { tries = 1; continue; }
        if (got.reason === "quiet") {
          if (++quiet >= 2) { halt(); stage = "ready"; say("I'll wait here. Press play when you're ready.", ""); return buttons(); }
          say("I couldn't hear you. A little louder, or closer to the microphone.", "kind");
          await sleep(1700);
          continue;
        }
        quiet = 0;
        const j = judge(raga, line.notes, got.frames, { easy: true });
        const how = bySyllable(line, j);
        results = how.each;
        marks = j?.notes || null;
        kept().lines[li] = Math.max(kept().lines[li] || 0, how.score);
        practised();
        stage = "review";
        say(how.say, how.score >= 0.6 ? "happy" : "kind");
        const trace = lane?.trace;
        frame();
        if (lane && trace) { lane.trace = trace; lane.octave = (j?.octave || 0) * 12; lane.draw(); }
        await sleep(how.score >= 0.6 ? 2400 : 3000);
        if (my !== run) return;
        if (how.score >= 0.6 || tries >= 1) { li++; tries = 0; } else tries++;
      }
      if (my !== run) return;
      over();
    } catch (e) { console.error(e); if (my === run) { halt(); stage = "ready"; say("Something went wrong with the sound. Press play to try again."); buttons(); } }
  }

  // bySyllable turns marks for notes into marks for syllables: a syllable is
  // right when most of its notes are.
  function bySyllable(line, j) {
    const worth = { good: 1, low: 0.6, high: 0.6, wrong: 0, missed: 0 };
    const text = written(line, set.script, song);
    const each = line.syl.map((y) => {
      const r = j ? j.notes.slice(y.at, y.at + y.n).map((n) => n.result) : ["missed"];
      return r.filter((x) => x === "good").length * 2 >= r.length ? "good" : [...r].sort((a, b) => worth[b] - worth[a]).find((x) => x !== "good");
    });
    const score = each.reduce((t, r) => t + worth[r], 0) / each.length;
    const pick = (r) => { const l = each.map((x, i) => (x === r ? `**${text[i]}**` : "")).filter(Boolean); return l.length > 2 ? "" : l.join(" and "); };
    const low = pick("low"), high = pick("high"), wrong = pick("wrong");
    const most = (r) => each.filter((x) => x === r).length > each.length / 2;
    const said = most("low") ? "The words are there. The whole line sat a little low: lift it." : most("high") ? "The words are there. The whole line sat a little high: let it down." : score > 0.95 ? "Beautiful. Every note where it belongs." : score >= 0.6
      ? `Good. ${wrong ? `Listen again to ${wrong}.` : low ? `Reach a little higher on ${low}.` : high ? `A little lower on ${high}.` : "It's coming."}`
      : `${wrong ? `Listen for ${wrong}. ` : ""}Let's hear it once more.`;
    return { each, score, say: said };
  }

  function over() {
    halt();
    stage = "over"; li = 0; results = null;
    say(kid ? "You know every line!" : "That's every line. Now try it all the way through.", "happy");
    frame();
  }

  // ---------- hands ----------

  const replay = () => { const was = playing; halt(); frame(); if (was) (mode === "along" ? along(at) : lines()); };
  main.onclick = (e) => {
    const t = e.target, act = t.closest("[data-do]")?.dataset.do;
    const m = t.closest("[data-mode]")?.dataset.mode;
    if (m && m !== mode) { halt(); mode = m; at = 0; li = 0; stage = "ready"; results = null; note = ""; greet(); return frame(); }
    const s = t.closest("[data-set]");
    if (s) { set[s.dataset.set] = s.dataset.set === "tempo" ? Number(s.dataset.v) : s.dataset.v; keepSet(); return replay(); }
    const by = t.closest("[data-sa]");
    if (by) {
      app.change({ sa: Math.max(41, Math.min(69, sa() + Number(by.dataset.sa))) });
      const was = playing;
      replay();
      if (!was) { sound.wake(); sound.play(raga, [{ s: "S", o: 0, d: 2 }], { sa: sa(), beat: 0.6 }).catch(() => {}); }
      return;
    }
    const line = t.closest(".bl[data-k]");
    if (line) return void along(Number(line.dataset.k));
    if (!act) return;
    if (act === "pause") { halt(); if (mode === "lines") { stage = "ready"; say("Paused."); } buttons(); }
    if (act === "play") mode === "along" ? along(at) : lines();
    if (act === "top") along(0);
    if (act === "again") lines();
    if (act === "back") { li--; frame(); }
    if (act === "next") { if (li + 1 >= song.lines.length) return over(); li++; if (playing) lines(); else frame(); }
    if (act === "first") lines();
    if (act === "along") { halt(); mode = "along"; at = 0; stage = "ready"; frame(); along(0); }
  };
  main.onchange = (e) => {
    const k = e.target.dataset.tick;
    if (!k) return;
    if (k === "drone") app.change({ drone: e.target.checked }); else { set[k] = e.target.checked; keepSet(); }
    replay();
  };
  const greet = () => say(mic ? "I sing a line, then you sing it back. I'll tell you how it went." : "I sing a line, then it's your turn while the drum keeps time.");
  app.pause = () => { if (!playing) return; halt(); if (mode === "lines") { stage = "ready"; say("Paused."); } buttons(); };
  app.resize = () => { if (!playing) frame(); };
  app.stop = () => { halt(); document.body.classList.remove("playing"); main.onclick = main.onchange = null; app.pause = app.resize = null; };
  app.song = { song, set, get at() { return at; }, get li() { return li; }, get stage() { return stage; }, get playing() { return playing; }, get results() { return results; } }; // for tests
  greet();
  frame();
}
