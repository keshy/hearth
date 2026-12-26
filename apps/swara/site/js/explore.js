// Explore: every raga there's a scale for, and a page for each with its
// notes, how to play it, where it comes from, who made it, and its songs.

import { ladder, semis, SWARAS, staffNote, keySignature } from "./theory.js";
import { gather, find, search, shape, facts, phraseOf, origins, maker, kin, childrenOf, parentOf, called, CHAKRAS } from "./ragas.js";
import { staff, keyboard } from "./draw.js";
import { SOUNDS } from "./sound.js";
import { transcribe } from "./judge.js";
import { answer, reply } from "./guru.js";
import { esc, keyName, micTrouble, follow, flash, KEYS } from "./app.js";

const $ = (s, el = document) => el.querySelector(s);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

const told = (r) => !!(r.story.from && (r.story.feel || r.story.who));
const FILTERS = [
  ["loved", "Well loved", (r) => told(r) && !r.north],
  ["all", "All", () => true],
  ["parents", "The 72 parents", (r) => r.parent],
  ["made", "Maker known", (r) => r.by || (r.story.who && !/^(No |Nobody)/.test(r.story.who))],
  ["five", "Five notes or fewer", (r) => shape(r).count <= 5],
  ["zigzag", "Zigzag", (r) => shape(r).zig > 0],
  ["north", "From the north", (r) => r.north],
];
const view = { filter: "loved", text: "", shown: 60, top: 0 };
const ex = { id: "", sa: 60, mine: [], busy: false, say: "" };

// A little picture of a raga's way up and down.
function outline(r) {
  const line = [...r.upward, ...r.downward.slice(1)].map((n) => semis(r, n)), step = 72 / (line.length - 1);
  const low = Math.min(...line), y = (s) => (33 - ((s - low) / (Math.max(...line) - low)) * 30).toFixed(1);
  return `<svg class="outline" viewBox="0 0 76 36" aria-hidden="true"><polyline points="${line.map((s, i) => `${(2 + i * step).toFixed(1)},${y(s)}`).join(" ")}"/></svg>`;
}
const lineage = (r) => (r.parent ? `Parent, number ${r.mela}` : `From ${parentOf(r).name}`);
const scaleText = (r) => [...new Set([...r.upward, ...r.downward].map((n) => called(r, n)))].sort((a, b) => "SRGMPDN".indexOf(a[0]) - "SRGMPDN".indexOf(b[0]) || a.localeCompare(b)).join(" ");

export async function explore(app, id) {
  const { main } = app;
  try {
    const slow = setTimeout(() => { main.innerHTML = `<div class="page"><p class="empty">Fetching the ragas…</p></div>`; }, 250);
    await gather().finally(() => clearTimeout(slow));
  } catch (e) {
    console.warn(e);
    main.innerHTML = `<div class="page"><p class="notice warn">I couldn't fetch the list of ragas. <button type="button" class="ghost" data-again>Try again</button></p></div>`;
    main.onclick = (e) => e.target.closest("[data-again]") && explore(app, id);
    return;
  }
  if (!location.hash.startsWith("#/explore")) return;
  const raga = id && find(id);
  if (raga) page(app, raga); else list(app);
}

// ---------- the list ----------

function list(app) {
  const { main } = app, tried = app.progress.ragas || {};
  let all;
  gather().then((x) => { all = x; draw(); });
  const row = ({ raga: r, why }) => `<li class="${tried[r.id] ? "done" : ""}"><a href="#/explore/${r.id}">${outline(r)}<span class="grow"><b>${esc(r.name)}</b> ${r.tamil ? `<span class="ta">${r.tamil}</span>` : ""}<small>${why ? esc(why) : `${esc(lineage(r))}${r.story.feel ? ` · ${esc(r.story.feel)}` : ""}`}</small><small class="swaras">${scaleText(r)}</small></span>${tried[r.id] ? '<span class="chip">Played</span>' : ""}</a></li>`;
  const rows = () => {
    const keep = view.text.trim() ? () => true : FILTERS.find(([k]) => k === view.filter)[2];
    const found = search(all.filter(keep), view.text);
    if (!view.text.trim() && view.filter !== "parents") found.sort((a, b) => a.raga.name.localeCompare(b.raga.name));
    const some = found.slice(0, view.shown);
    let out = `<p class="hint" role="status">${found.length ? `${found.length} raga${found.length > 1 ? "s" : ""}` : `Nothing sounds like “${esc(view.text)}”. Try part of the name, a composer, a song, or the notes, like S R2 G3 P D2.`}</p>`;
    if (view.filter === "parents" && !view.text.trim()) {
      out += CHAKRAS.map(([c, why], k) => `<h3 class="group">${k + 1}. ${c} <small>${esc(why)}</small></h3><ol class="steps ragas">${found.slice(k * 6, k * 6 + 6).map(row).join("")}</ol>`).join("");
      return out;
    }
    out += `<ol class="steps ragas">${some.map(row).join("")}</ol>`;
    if (found.length > some.length) out += `<button type="button" class="ghost more" data-more>Show ${Math.min(120, found.length - some.length)} more</button>`;
    return out;
  };
  function draw() {
    main.innerHTML = `<div class="page"><section><h2 class="big-h">Explore the ragas</h2><p class="muted">${all.length} of them, each with its notes and how to play it. The well-loved ones have their stories too.</p></section>
      <input type="search" id="rq" value="${esc(view.text)}" placeholder="Raga, composer, song or notes" aria-label="Search the ragas" autocomplete="off" spellcheck="false">
      <div class="row wrap chips">${FILTERS.map(([k, n]) => `<button type="button" class="pill" data-f="${k}" aria-pressed="${!view.text.trim() && k === view.filter}">${n}</button>`).join("")}<button type="button" class="pill" data-any>🎲 Surprise me</button></div>
      <section id="found">${rows()}</section></div>`;
    if (view.top) window.scrollTo(0, view.top);
  }
  main.oninput = (e) => {
    if (e.target.id !== "rq") return;
    view.text = e.target.value; view.shown = 60; view.top = 0;
    $("#found").innerHTML = rows();
    main.querySelectorAll("[data-f]").forEach((b) => b.setAttribute("aria-pressed", String(!view.text.trim() && b.dataset.f === view.filter)));
  };
  main.onclick = (e) => {
    if (e.target.closest(".ragas a")) { view.top = window.scrollY; return; }
    const f = e.target.closest("[data-f]");
    if (f) { Object.assign(view, { filter: f.dataset.f, text: "", shown: 60, top: 0 }); return draw(); }
    if (e.target.closest("[data-any]")) { const some = all.filter((r) => told(r)); view.top = 0; return app.go(`explore/${some[Math.floor(Math.random() * some.length)].id}`); }
    if (e.target.closest("[data-more]")) { view.shown += 120; $("#found").innerHTML = rows(); }
  };
  app.stop = () => { main.oninput = null; };
}

// ---------- one raga ----------

function page(app, r) {
  const { main, sound, ear, player } = app;
  if (ex.id !== r.id) Object.assign(ex, { id: r.id, mine: [], say: "" });
  ex.busy = false;
  const s = r.story, phrase = phraseOf(r), family = kin(r), kids = r.parent ? childrenOf(r).sort((a, b) => told(b) - told(a) || (b.songs?.length || 0) - (a.songs?.length || 0)) : [];
  // Up and back down, without playing the top note twice.
  const top = r.upward.at(-1), again = semis(r, top) === semis(r, r.downward[0]) ? 1 : 0;
  const walk = [...r.upward, ...r.downward.slice(again)];
  const reach = [...walk, ...phrase].map((n) => semis(r, n));
  const mySa = () => (player.input === "voice" ? player.sa : ex.sa);
  let with_ = null; // {i, wrong} while playing it with me

  const across = () => main.clientWidth - 70;
  const written = (notes, o = {}) => staff(r, notes, { sa: ex.sa, script: player.script, letters: true, full: true, plain: true, bar: 0, across: Math.max(350, across()), tap: true, scale: 1.6, ...o });
  const link = (x) => `<a class="pill" href="#/explore/${x.id}">${esc(x.name)}</a>`;
  const links = (list, max = 8) => `<div class="row wrap chips">${list.slice(0, max).map(link).join("")}${list.length > max ? `<details class="rest"><summary class="pill">${list.length - max} more</summary><div class="row wrap chips">${list.slice(max).map(link).join("")}</div></details>` : ""}</div>`;
  const hear = (song, by) => `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song} ${r.name} ${by}`)}`;
  const songRow = ([song, by, tala]) => `<li><a href="${esc(hear(song, by))}" target="_blank" rel="noopener">${esc(song)}</a> <small>${esc(by)}${tala ? `, ${esc(tala)} tala` : ""}</small></li>`;

  function songsHTML() {
    const know = s.know || [], rest = r.songs || [];
    if (!know.length && !rest.length) return `<p class="muted">I don't have any songs listed for this one. Many ragas in the old lists have few or none.</p>`;
    const composers = Map.groupBy ? [...Map.groupBy(rest, (x) => x[1])] : [...rest.reduce((m, x) => m.set(x[1], [...(m.get(x[1]) || []), x]), new Map())];
    const full = composers.map(([by, list]) => `<h4>${esc(by)}</h4><ul class="works">${list.map(([a, , t]) => songRow([a, by, t]).replace(`${esc(by)}, `, "").replace(`<small>${esc(by)}</small>`, "")).join("")}</ul>`).join("");
    return `${know.length ? `<ul class="works first">${know.map(songRow).join("")}</ul>` : ""}
      ${rest.length > 6 || (know.length && rest.length) ? `<details class="opts"><summary>${know.length ? "A longer list" : "Songs in it"}: ${rest.length}, by ${composers.length > 1 ? `${composers.length} composers` : esc(composers[0][0])}</summary>${full}</details>` : full}
      <p class="hint">Tap a song to look for it on YouTube. The spellings vary a lot.</p>`;
  }

  function draw() {
    const names = [...new Set(walk.map((n) => staffNote(r, n, ex.sa).name))].join(" "), key = keySignature(ex.sa);
    main.innerHTML = `<div class="page wide raga">
      <header class="song-top"><a class="up" href="#/explore" aria-label="All the ragas">‹</a><h2>${esc(r.name)} ${r.tamil ? `<span class="ta">${r.tamil}</span>` : ""}</h2><p class="muted full-line">${esc(lineage(r))}${s.feel ? `. It feels ${esc(s.feel)}.` : r.mood ? `. It feels ${esc(r.mood)}.` : "."}${s.when ? ` Traditionally for: ${esc(s.when[0].toLowerCase() + s.when.slice(1))}.` : ""}</p></header>
      <section class="card stack"><h3>Its notes</h3>
        <div class="ways"><div><h4>Going up</h4><div class="sheet" id="r-up">${written(r.upward)}</div></div><div><h4>Coming down</h4><div class="sheet" id="r-down">${written(r.downward)}</div></div></div>
        <div class="row wrap"><button type="button" data-run="walk">▶ Up and down</button><button type="button" class="ghost" data-run="phrase">▶ As a raga</button>
          <label class="inline">Sound <select id="ex-sound">${SOUNDS.map(([k, n]) => `<option value="${k}" ${k === player.sound ? "selected" : ""}>${n}</option>`).join("")}</select></label>
          <label class="inline">Sa is <select id="ex-sa">${KEYS.map((k, i) => `<option value="${60 + i}" ${ex.sa === 60 + i ? "selected" : ""}>${k}</option>`).join("")}</select></label></div>
        <p class="hint">With Sa on ${keyName(ex.sa)} you'll need <b>${names}</b>${key.letters.length ? `, with ${key.letters.length} ${key.sign > 0 ? "sharp" : "flat"}${key.letters.length > 1 ? "s" : ""} at the start of each line` : ""}. ${esc(r.west)}</p>
        <div id="r-keys">${keys()}</div>
      </section>
      <section class="card stack" id="how"><h3>How to play it</h3>
        ${s.play ? `<p>${esc(s.play)}</p>` : ""}
        <ul class="facts">${facts(r).map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
        <div class="with" id="with">${withHTML()}</div>
        <h4>${s.phrase ? "A phrase in its manner" : "Its scale, with a few shakes"}</h4>
        <div class="sheet" id="r-phrase">${staff(r, phrase, { sa: ex.sa, script: player.script, letters: true, bar: 0, across: across(), tap: true, scale: 1.5 })}</div>
        <div class="row wrap"><button type="button" class="ghost" data-run="phrase">▶ Play the phrase</button><button type="button" class="ghost" data-run="slow">▶ Slowly</button></div>
        <p class="hint">${s.phrase ? "I wrote this one for you to copy. It isn't from a song." : "Nobody has written a phrase for this one yet, so these shakes are placed by rule. Trust a recording over it."} A wavy line means shake the note, and a curve means slide into it.</p>
      </section>
      <section class="card stack"><h3>Where it comes from</h3>
        ${origins(r).map((t) => `<p>${esc(t)}</p>`).join("")}
        <h4>Who made it</h4><p>${esc(maker(r))}</p>
        ${r.also ? `<h4>${r.also.length > 1 ? "Other ragas" : "Another raga"} by this name</h4><ul class="facts">${r.also.map((x) => `<li>From ${esc(parentOf(x).name)}: up <b>${pretty(x, x.up)}</b>, down <b>${pretty(x, x.down)}</b></li>`).join("")}</ul>` : ""}
        ${told(r) ? "" : `<p class="notice">Its story hasn't been written here yet. What's above comes from the lists and from its scale.</p>`}
        <div class="row wrap"><button type="button" class="ghost" data-ask>💬 Ask the guru about it</button>${r.link ? `<a class="button ghost" href="https://en.wikipedia.org/wiki/${encodeURIComponent(r.link.replace(/ /g, "_"))}" target="_blank" rel="noopener">Read more on Wikipedia</a>` : ""}</div>
      </section>
      <section class="card stack"><h3>Songs in it</h3>${songsHTML()}</section>
      <section class="card stack"><h3>Its relatives</h3>
        ${r.parent ? `<h4>Ragas that come from it</h4>${kids.length ? links(kids, 10) : `<p class="muted">None in the list.</p>`}` : `<h4>Its parent</h4>${links([parentOf(r)])}`}
        ${family.twins.length ? `<h4>The very same notes, used differently</h4>${links(family.twins)}` : ""}
        ${family.near.length ? `<h4>One note away</h4>${links(family.near.slice(0, 24))}` : ""}
      </section>
      <section class="card stack"><h3>Make something up in ${esc(r.name)}</h3>
        <p class="muted">${player.input === "screen" ? "Play on the keys above." : player.input === "voice" ? "Sing, from your own Sa." : `Play on your keyboard, with Sa on ${keyName(ex.sa)}.`} I'll write it down for you.</p>
        <div class="sheet" id="mine">${ex.mine.length ? staff(r, ex.mine, { sa: ex.sa, script: player.script, letters: true, across: across(), scale: 1.5 }) : `<p class="empty">${ex.busy ? "Listening…" : "Nothing yet."}</p>`}</div>
        <div class="row wrap"><button type="button" data-free>${ex.busy ? "◼ That's it" : "● Start"}</button><button type="button" class="ghost" data-mine="play" ${ex.mine.length ? "" : "disabled"}>▶ Play it back</button><button type="button" class="ghost" data-mine="answer" ${ex.mine.length ? "" : "disabled"}>Guru, answer me</button></div>
        <p class="status" id="ex-say" role="status">${esc(ex.say)}</p></section>
      <p class="hint">Scales and song lists come from <a href="https://en.wikipedia.org/wiki/List_of_Janya_ragas" target="_blank" rel="noopener">Wikipedia</a>, and schools of music differ on some of them. If your teacher says otherwise, go with your teacher.</p></div>`;
  }
  // The keys reach as far as this raga does.
  const keys = (sa = ex.sa) => keyboard(r, sa, { script: player.script, from: sa + Math.min(-1, ...reach), to: sa + Math.max(13, ...reach) });
  const pretty = (x, text) => esc(text.split(" ").map((w) => { const a = /#/.test(w) ? 1 : /b/.test(w) ? -1 : 0; return `${called(x, { s: w[0], a })}${/'/.test(w) ? "̇" : /\./.test(w) ? "̣" : ""}`; }).join(" "));

  // ---------- playing it with me ----------

  const HOW = { voice: "Sing each note and hold it until I move on.", real: "Play each note on your keyboard.", screen: "Press each key as it lights up." };
  const target = () => walk[with_.i];
  function withHTML() {
    if (!with_) return `<div class="row wrap"><button type="button" class="big" data-with>${player.input === "voice" ? "🎤 Sing it with me" : "🎹 Play it with me"}</button><span class="muted">One note at a time, up and down. I wait for you.</span></div>${ex.did ? `<p class="status">${esc(ex.did)}</p>` : ""}`;
    const n = target(), key = staffNote(r, n, ex.sa);
    // A few notes at a time on a phone, so the keys fit below them.
    const per = main.clientWidth < 560 ? 4 : walk.length, from = with_.i - (with_.i % per), some = walk.slice(from, from + per);
    return `<div class="sheet" id="r-with" data-from="${from}">${written(some, { results: some.map((_, i) => (from + i < with_.i ? { result: "good" } : null)) })}</div>
      <p class="turn-now" role="status">${with_.wrong ? `${esc(with_.wrong)} ` : ""}Now <b>${SWARAS[n.s].name}</b> <small>${called(r, n)}${n.o > 0 ? ", the high one" : n.o < 0 ? ", the low one" : ""}</small>, ${player.input === "voice" ? "written" : "which is"} <b>${key.name}</b>.${walk.length > per ? ` <small>${with_.i + 1} of ${walk.length}</small>` : ""}</p>
      ${player.input === "voice" ? "" : keys(mySa())}
      <div class="row wrap"><button type="button" class="ghost" data-hint>▶ Let me hear it</button><button type="button" class="ghost" data-skip>Skip it</button><button type="button" class="ghost" data-enough>◼ Stop</button><span class="muted">${HOW[player.input]}</span></div>`;
  }
  function showWith() {
    const box = $("#with");
    if (!box) return;
    box.innerHTML = withHTML();
    main.querySelectorAll(".key.next").forEach((k) => k.classList.remove("next"));
    if (with_) {
      box.querySelector(`#r-with [data-i="${with_.i - $("#r-with").dataset.from}"]`)?.classList.add("now");
      if (player.input !== "voice") box.querySelector(`.key[data-midi="${mySa() + semis(r, target())}"]`)?.classList.add("next");
    }
  }
  const next = () => {
    with_.i++; with_.wrong = ""; with_.held = with_.off = 0; with_.until = sound.now + 0.12;
    if (with_.i < walk.length) return showWith();
    ex.did = "That's the whole raga, up and down. Now try the phrase below by ear.";
    (app.progress.ragas ||= {})[r.id] = (app.progress.ragas[r.id] || 0) + 1;
    app.keep();
    finish();
  };
  const finish = () => { if (!with_) return; with_ = null; ear.stop("left"); ear.closeMic(); sound.drone(false); showWith(); };
  async function withMe() {
    ex.did = "";
    sound.wake(); sound.stopAll(); sound.drone(false);
    const keyed = player.input === "screen" || (player.input === "real" && (await ear.openMidi()));
    if (!keyed) try { await ear.openMic(); } catch (e) { ex.did = micTrouble(e); return showWith(); }
    const me = (with_ = { i: 0, held: 0, off: 0, wrong: "", until: 0 });
    showWith();
    $("#with").scrollIntoView({ block: innerWidth < 560 ? "start" : "center", behavior: "smooth" });
    const heard = (t, at) => {
      if (with_ !== me || sound.now < me.until || at === null) return;
      const n = target(), far = at - semis(r, n), near = far - 12 * Math.round(far / 12);
      // On the screen the octave matters; a voice or a real keyboard may be
      // in any.
      const right = player.input === "screen" ? far === 0 : Math.abs(near) < 0.5;
      if (right) { me.off = 0; if (++me.held >= (keyed ? 1 : 8)) next(); return; }
      me.held = 0;
      if (++me.off < (keyed ? 1 : 14)) return;
      me.off = 0;
      const said = near > 0 ? "A little lower." : near < 0 ? "A little higher." : far > 0 ? "Right note, but an octave lower." : "Right note, but an octave higher.";
      if (said !== me.wrong) { me.wrong = said; showWith(); }
    };
    // Each listen ends at a silence, so keep asking until it's all played.
    let quiet = 0;
    while (with_ === me) {
      const got = await ear.listen({ raga: r, sa: mySa(), keys: keyed, onFrame: heard });
      if (with_ !== me) return;
      if (got.reason === "left" || got.reason === "replaced") break;
      quiet = got.reason === "quiet" ? quiet + 1 : 0;
      if (quiet >= 3) { ex.did = "I stopped listening, since it had gone quiet. Start again whenever you like."; break; }
    }
    if (with_ === me) finish();
  }

  // ---------- hearing it ----------

  const play = async (notes, el, { sa = ex.sa, beat = 0.6 } = {}) => {
    sound.stopAll();
    sound.wake();
    if (player.drone) sound.drone(true, sa, r, 0.35);
    const p = await sound.play(r, notes, { sa, beat, sound: player.sound });
    follow(sound, p, typeof el === "string" ? $(el) : null);
    if (typeof el === "function") el(p);
    await p.done;
    setTimeout(() => { if (!sound.playing.size) sound.drone(false); }, 1500);
  };
  // Up is drawn apart from down, so the light has to cross over.
  const both = (p) => {
    const up = [...$("#r-up").querySelectorAll("[data-i]")], down = [...$("#r-down").querySelectorAll("[data-i]")].slice(again), spots = [...up, ...down];
    let was = null;
    const tick = () => {
      const on = sound.playing.has(p) ? spots[p.line.starts.findLastIndex((t) => t <= sound.now - p.start)] : null;
      if (on !== was) { was?.classList.remove("now"); on?.classList.add("now"); was = on; }
      if (sound.playing.has(p)) requestAnimationFrame(tick);
    };
    tick();
  };

  ear.onKey = (m, from, down) => {
    if (from === "midi" && down) sound.key(m);
    main.querySelectorAll(`.key[data-midi="${m}"]`).forEach((k) => k.classList.toggle("down", down));
  };
  draw();
  window.scrollTo(0, 0);
  main.onchange = (e) => {
    if (e.target.id === "ex-sound") app.change({ sound: e.target.value });
    if (e.target.id === "ex-sa") { finish(); ex.sa = Number(e.target.value); draw(); }
  };
  main.onpointerdown = (e) => {
    const k = e.target.closest(".key");
    if (!k) return;
    const m = Number(k.dataset.midi);
    sound.key(m, player.sound).catch(() => {});
    ear.down(m);
    const up = () => { ear.up(m); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
  };
  main.onclick = async (e) => {
    const t = e.target;
    const n = t.closest("#r-up [data-i], #r-down [data-i], #r-phrase [data-i], #r-with [data-i]");
    if (n) {
      const from = { "r-up": r.upward, "r-down": r.downward, "r-phrase": phrase, "r-with": walk }[n.closest(".sheet").id];
      flash(n);
      if (with_) with_.until = Infinity;
      const me = with_;
      setTimeout(() => { if (me) me.until = 0; }, 1300);
      return sound.play(r, [{ ...from[Number(n.dataset.i) + Number(n.closest(".sheet").dataset.from || 0)], g: undefined, d: 1 }], { sa: ex.sa, beat: 0.8, sound: player.sound }).catch(() => {});
    }
    const run = t.closest("[data-run]")?.dataset.run;
    if (run) { finish(); ear.stop("left"); }
    if (run === "walk") return play(walk, both);
    if (run === "phrase" || run === "slow") { $("#r-phrase").scrollIntoView({ block: "nearest", behavior: "smooth" }); return play(phrase, "#r-phrase", { beat: run === "slow" ? 1 : 0.6 }); }
    if (t.closest("[data-with]")) return withMe();
    if (t.closest("[data-enough]")) return finish();
    if (t.closest("[data-skip]")) return next();
    if (t.closest("[data-hint]")) {
      // Don't take the guru's own voice for theirs.
      if (with_) with_.until = Infinity;
      const me = with_, p = await sound.play(r, [{ ...target(), d: 2 }], { sa: mySa(), beat: 0.6, sound: player.sound });
      await p.done; await wait(250);
      if (me) me.until = 0;
      return;
    }
    if (t.closest("[data-ask]")) {
      if (app.about?.raga !== r) app.chat = [];
      app.about = { raga: r, says: [...origins(r), maker(r), s.play || "", ...facts(r), s.know ? `Songs: ${s.know.map(([a, b]) => `${a} (${b})`).join(", ")}.` : ""].join(" ") };
      return app.go("ask");
    }
    if (t.closest("[data-free]")) {
      if (ex.busy) return ear.stop("done");
      finish();
      ex.busy = true; ex.mine = []; ex.say = "";
      mine();
      sound.wake(); sound.stopAll(); sound.drone(false);
      const keyed = player.input === "screen" || (player.input === "real" && (await ear.openMidi()));
      if (!keyed) try { await ear.openMic(); } catch (err) { ex.busy = false; ex.say = micTrouble(err); return mine(); }
      if (player.input === "screen") $("#r-keys").scrollIntoView({ block: "center", behavior: "smooth" });
      const got = await ear.listen({ raga: r, sa: mySa(), keys: keyed });
      if (got.reason === "left") return;
      ear.closeMic();
      ex.busy = false;
      ex.mine = transcribe(r, got.frames);
      ex.say = ex.mine.length ? "" : "I didn't hear any notes. Try again, a little louder.";
      mine();
      $("#mine")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const m = t.closest("[data-mine]")?.dataset.mine;
    if (m === "play") return play(ex.mine, "#mine", { sa: mySa() });
    if (m === "answer") {
      t.closest("button").disabled = true;
      $("#ex-say").textContent = "Thinking…";
      let a;
      try { a = await reply({ player, raga: r, theirs: ex.mine }); } catch { a = { say: "I took your last notes a step down, and came home to Sa.", notes: answer(r, ex.mine) }; }
      if (!$("#ex-say") || ex.id !== r.id) return;
      ex.mine = a.notes;
      ex.say = a.say;
      mine();
      return play(a.notes, "#mine", { sa: mySa() });
    }
  };
  // Redraws only the last card, so the page doesn't jump.
  function mine() {
    const box = $("#mine");
    if (!box) return;
    box.innerHTML = ex.mine.length ? staff(r, ex.mine, { sa: ex.sa, script: player.script, letters: true, across: across(), scale: 1.5 }) : `<p class="empty">${ex.busy ? "Listening…" : "Nothing yet."}</p>`;
    $("[data-free]").textContent = ex.busy ? "◼ That's it" : "● Start";
    main.querySelectorAll("[data-mine]").forEach((b) => (b.disabled = !ex.mine.length));
    $("#ex-say").textContent = ex.say;
  }
  app.stop = () => { with_ = null; ex.did = ""; ex.busy = false; main.onpointerdown = main.onchange = app.resize = null; ear.stop("left"); ear.closeMic(); };
  app.resize = () => { if (!with_ && !ex.busy && location.hash === `#/explore/${r.id}`) draw(); };
}

// What to ask about a raga, for the guru's page.
export function questions(r) {
  const like = kin(r), other = [...like.twins, ...like.near].find((x) => told(x) && !x.north);
  return [`What should I listen for in ${r.name}?`, `How do I practise ${r.name} as a beginner?`, ...(other ? [`How is ${r.name} different from ${other.name}?`] : []), `What makes ${r.name} more than its scale?`];
}
