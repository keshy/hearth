// One lesson on the screen: a few cards, then call and response. The guru
// plays, the learner answers, the guru says what it heard, and on it goes
// without anyone having to press anything.

import { ragaById, write } from "./theory.js";
import { staff, keyboard, Lane } from "./draw.js";
import { STEPS, TUNES } from "./path.js";
import { judge, transcribe } from "./judge.js";
import { pitchLine } from "./line.js";
import { parse } from "./theory.js";
import { Lesson, remark, think, reply, answer, describe } from "./guru.js";
import { follow, guruFace, esc, rich, micTrouble } from "./app.js";

const $ = (s, el = document) => el.querySelector(s);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const LABEL = { echo: "Listen, then answer", read: "Read it from the page", ear: "By ear", free: "Make something up", whole: "The whole tune" };

export function startLesson(app, step) {
  const { player, sound, ear, talk, main } = app;
  const little = player.kind === "little";
  const raga = ragaById(step.raga || TUNES[step.tune].raga);
  const kid = little;
  const sa = player.input === "voice" ? player.sa : 60;
  // What's written: from C, unless they've asked for their own pitch.
  const page = player.real && player.input === "voice" ? sa : 60;
  const lesson = new Lesson(step, app.progress, { little });
  const history = [];
  let run = 0; // goes up whenever what's happening is cancelled
  let phase = "cards", card = 0, turn = null, results = null, reveal = false, mood = "", bubble = "", aiMisses = 0;
  let lane = null, resume = null;

  if (app.progress.seen[step.id]) phase = "ready";

  // ---------- drawing ----------

  function view(o = {}) {
    return { sa: page, kid, script: kid ? player.script : player.view === "staff" && !o.reveal ? "none" : player.script, across: Math.min(900, main.clientWidth - 64), scale: kid ? 1.9 : 1.75, plain: step.id === "three", ...o };
  }

  function score() {
    if (!turn) return "";
    if (turn.kind === "free" && !turn.notes.length) return `<p class="empty big">${kid ? "🎶" : "Whatever you play, I'll write down here."}</p>`;
    const secret = !reveal && !results;
    if (!kid && player.view === "swaras" && !(secret && turn.kind !== "echo")) return swaras(turn.notes);
    const hide = secret && turn.kind === "ear" ? "staff" : null;
    if (hide) return `<p class="empty big">${kid ? "👂" : "Just listen. I'll show it afterwards."}</p>`;
    // Reading turns show the staff alone: the swaras are the answer.
    if (secret && turn.kind === "read" && !kid) return staff(raga, turn.notes, view({ script: player.script, hide: "swaras", tap: true }));
    return staff(raga, turn.notes, view({ results: results?.notes, letters: !kid && !!results, tap: true, reveal: !!results }));
  }

  const swaras = (notes) => `<div class="words">${notes.map((n, i) => `<span class="n w ${results ? `r-${results.notes[i].result}` : ""} ${n.o > 0 ? "up" : n.o < 0 ? "dn" : ""} ${n.d < 1 ? "half" : ""} ${n.g || ""}" data-i="${i}" style="--d:${n.d}">${esc(player.script === "tamil" ? { S: "ஸ", R: "ரி", G: "க", M: "ம", P: "ப", D: "த", N: "நி" }[n.s] : { S: "Sa", R: "Ri", G: "Ga", M: "Ma", P: "Pa", D: "Da", N: "Ni" }[n.s])}${n.d > 1 ? `<i>${" ,".repeat(Math.ceil(n.d) - 1)}</i>` : ""}</span>`).join("")}</div>`;

  function frame() {
    const dots = Array.from({ length: lesson.long }, (_, i) => `<i class="${i < lesson.i ? "on" : i === lesson.i ? "at" : ""}"></i>`).join("");
    const next = STEPS[STEPS.indexOf(step) + 1];
    let inside = "";
    if (phase === "cards") {
      const c = step.cards[card], notes = parse(c.notes);
      inside = `<section class="card score teach"><div class="score-top"><span class="chip accent">${esc(step.name)}</span><span class="dots-row">${step.cards.map((_, i) => `<i class="${i <= card ? "on" : ""}"></i>`).join("")}</span></div>
        ${kid ? "" : `<p class="teach-text">${rich(c.text)}</p>`}
        <div class="sheet" id="sheet">${staff(raga, notes, view({ letters: !kid, tap: true, reveal: true, script: player.script, full: step.id === "maya" || step.id === "khara" }))}</div>
        ${step.gamaka ? '<canvas class="lane" id="lane"></canvas>' : ""}
        ${kid ? `<p class="grown-tip"><b>For the grown-up:</b> ${esc(step.tip)}</p>` : ""}</section>
        <div class="do"><button type="button" class="ghost big" data-do="hear">▶ Hear it</button><button type="button" class="big" data-do="card">${card + 1 < step.cards.length && !kid ? "Next" : "Let's begin"}</button></div>`;
    } else if (phase === "over") {
      const s = lesson.scores, avg = s.length ? s.reduce((t, x) => t + x, 0) / s.length : 0;
      const stars = avg >= 0.85 ? 3 : avg >= 0.65 ? 2 : 1;
      inside = `<section class="card score end"><p class="stars" aria-label="${stars} of 3 stars">${"⭐".repeat(stars)}<span>${"⭐".repeat(3 - stars)}</span></p>
        <h2>${app.progress.done[step.id] ? (kid ? "You did it!" : `${esc(step.name)} is yours`) : kid ? "Lovely music!" : "A good practice"}</h2>
        ${kid ? "" : `<p class="muted">${sumUp()}</p>`}</section>
        <div class="do"><button type="button" class="ghost big" data-do="more">↻ Once more</button>${next ? `<button type="button" class="big" data-do="next">${next.icon} ${esc(next.name)}</button>` : ""}</div>`;
    } else {
      inside = `<section class="card score"><div class="score-top"><span class="chip accent" id="kind"></span>${kid ? "" : `<span class="chip">${raga.name}</span>`}<span class="dots-row" role="img" aria-label="${lesson.i} of ${lesson.long} done">${dots}</span></div>
        <div class="sheet" id="sheet">${score()}</div>
        ${player.input === "screen" ? "" : `<canvas class="lane${kid ? " kid" : ""}" id="lane" role="img" aria-label="The melody as a line, with your voice over it"></canvas>`}</section>
        <div class="do" id="do"></div>
        ${player.input === "screen" ? keyboard(raga, 60, { kid, script: player.script, from: step.low === 0 && step.high <= 7 ? 60 : 59, to: step.high <= 7 ? 72 : 74 }) : ""}
        ${kid ? `<p class="grown-tip"><b>For the grown-up:</b> ${esc(step.tip)}</p>` : ""}`;
    }
    main.innerHTML = `<div class="page wide lesson ${phase} ${player.input === "screen" && phase !== "cards" && phase !== "over" ? "with-keys" : ""}"><section class="guru ${mood}" id="guru">${guruFace()}<div class="bubble" role="status" aria-live="polite" id="bubble">${rich(bubble)}</div></section>${inside}</div>`;
    const canvas = $("#lane");
    lane = null;
    if (canvas) {
      lane = new Lane(canvas);
      if (phase === "cards") { const notes = parse(step.cards[card].notes); lane.set(raga, notes, pitchLine(raga, notes, beat()), { script: player.script }); }
      else if (turn?.notes.length) lane.set(raga, turn.notes, pitchLine(raga, turn.notes, beat()), { kid, script: player.script, hide: !reveal && !results && (turn.kind === "ear" || turn.kind === "read") });
    }
    buttons();
  }

  const place = (k) => "SRGMPDN".indexOf(k.split("/")[1][0]) + (k.endsWith("'") ? 7 : 0);
  function sumUp() {
    const by = Object.entries(app.progress.marks).filter(([k]) => k.startsWith(`${raga.id}/`) && !k.includes(">")).sort(([a], [b]) => place(a) - place(b));
    const NAME = { S: "Sa", R: "Ri", G: "Ga", M: "Ma", P: "Pa", D: "Da", N: "Ni" };
    const say = (k) => `${k.includes("'") ? "high " : k.includes(".") ? "low " : ""}${NAME[k.split("/")[1][0]]}`;
    const strong = by.filter(([, v]) => v >= 0.8).map(([k]) => say(k)), weak = by.filter(([, v]) => v < 0.6).map(([k]) => say(k));
    return `${strong.length ? `Steady: ${strong.join(", ")}. ` : ""}${weak.length ? `Still settling: ${weak.join(", ")}. I'll bring ${weak.length > 1 ? "those" : "that"} back more often.` : strong.length ? "Nothing is giving you trouble." : ""}`;
  }

  function say(text, how = "") {
    bubble = text;
    mood = how;
    const b = $("#bubble"), g = $("#guru");
    if (b) b.innerHTML = rich(text);
    if (g) g.className = `guru ${how}`;
  }

  // buttons shows what can be done right now.
  let doing = "";
  function buttons(now = doing) {
    doing = now;
    document.body.classList.toggle("playing", ["sing", "listen", "review", "wait"].includes(now) && phase !== "cards" && phase !== "over");
    const el = $("#do");
    if (!el) return;
    const b = (act, text, cls = "ghost") => `<button type="button" class="${cls}" data-do="${act}">${text}</button>`;
    const ring = `<span class="ring ${now === "listen" ? "live" : ""}" id="ring"><i></i>${player.input === "voice" ? "🎤" : "🎹"}</span>`;
    el.innerHTML = {
      ready: b("start", kid ? "▶ Play" : "▶ Start", "big"),
      paused: b("start", kid ? "▶ Play" : "▶ Carry on", "big"),
      sing: `${b("pause", "❚❚ Pause")}`,
      listen: `${ring}<b class="turn-word">${turn?.who === "grown" ? "Grown-up's turn" : kid ? `${esc(player.name)}'s turn` : "Your turn"}</b>${b("again", kid ? "🔁" : "Hear it again")}${turn?.kind === "ear" || turn?.kind === "read" ? b("show", kid ? "👀" : "Show me") : ""}${turn?.kind === "free" ? b("finish", kid ? "✓" : "That's it") : b("skip", kid ? "⏭" : "Skip")}${b("pause", "❚❚", "quiet")}`,
      review: `${b("on", kid ? "▶ Next" : "Next", "")}${kid ? "" : b("once", "Do that one again")}${b("pause", "❚❚", "quiet")}`,
      wait: `<span class="dots" aria-label="Thinking"><i></i><i></i><i></i></span>`,
    }[now] || "";
    const kind = $("#kind");
    if (kind) kind.textContent = turn ? (kid ? { ear: "👂", free: "✨", whole: "🎉" }[turn.kind] || "🎵" : turn.why === "again" ? "Again, slower" : turn.why === "part" ? "Just this bit" : LABEL[turn.kind]) : step.name;
  }

  function redraw() { const s = $("#sheet"); if (s) s.innerHTML = score(); }

  // ---------- playing ----------

  const beat = () => ((kid ? 0.78 : 0.68) * (turn?.slow ? 1.35 : 1)) / (player.tempo || 1);
  const alive = (my) => my === run;

  async function sing(notes, my) {
    const p = await sound.play(raga, notes, { sa, beat: beat(), sound: player.sound });
    if (!alive(my)) { p.stop(); return; }
    follow(sound, p, $("#sheet"), (t) => { if (lane) { lane.at = lane.hide ? null : t; lane.draw(); } });
    await p.done;
    if (lane) { lane.at = null; lane.draw(); }
  }

  async function speak(text, clip) { if (player.talk && (clip || !kid)) await talk.say(text, clip); }

  async function go() {
    const my = ++run;
    sound.wake();
    sound.load(player.sound).catch(() => {});
    if (player.input === "screen") sound.load("piano").catch(() => {});
    let keys = player.input === "screen";
    if (!keys) {
      try {
        if (player.input === "real" && (await ear.openMidi())) keys = true;
        else await ear.openMic();
      } catch (e) { say(micTrouble(e), "kind"); buttons("ready"); return; }
      if (!alive(my)) return;
    }
    const quiet = !keys && !player.phones; // the tanpura would drown them out
    const tanpura = (on) => { if (player.drone) sound.drone(on, sa, raga, kid ? 0.3 : 0.4); };
    tanpura(true);

    try {
      while (alive(my)) {
        if (!turn || !resume) {
          if (lesson.over) return finish();
          turn = lesson.next();
          results = null;
          reveal = false;
          if (kid && player.together && lesson.i % 3 === 1 && turn.kind === "echo" && !turn.slow) turn.after = "grown";
        }
        resume = turn;
        phase = "turn";
        frame();
        // ---- the guru's part
        let replay = turn.kind !== "read" && turn.kind !== "free" && !(turn.kind === "whole" && !kid);
        let got;
        for (;;) {
          tanpura(true);
          buttons("sing");
          if (replay) {
            const words = turn.why === "again" ? "Again, a little slower. Listen." : turn.why === "part" ? "Just this much. Listen." : turn.kind === "ear" ? "Only listen this time." : "Listen.";
            say(words, "singing");
            if (kid) await speak(words, turn.kind === "ear" ? "ear" : turn.kind === "whole" ? "whole" : lesson.i % 2 === 0 || turn.slow ? "listen" : "");
            if (!alive(my)) return;
            await sing(turn.notes, my);
          } else {
            say(turn.kind === "free" ? (kid ? "Now you make a tune, and I'll answer you!" : `Make up a short phrase in ${raga.name}. I'll write it down and answer it.`) : turn.kind === "whole" ? "All of it now, from the page. Here's Sa." : "This one I won't play. Read it, then sound it. Here's Sa.", "singing");
            if (kid && turn.kind === "free") await speak("", "free");
            if (!alive(my)) return;
            await sing([{ s: "S", o: 0, d: 1.5 }], my);
          }
          if (!alive(my)) return;
          // ---- theirs
          if (quiet) { tanpura(false); await sleep(380); } else await sleep(80);
          if (!alive(my)) return;
          say(turn.who === "grown" ? "Grown-up, your turn!" : turn.kind === "free" ? "I'm listening." : player.input === "voice" ? "Now you sing." : "Now you play.", "listening");
          if (kid && turn.kind !== "free") { await speak("", turn.who === "grown" ? "grown" : "you"); await sleep(120); }
          if (!alive(my)) return;
          buttons("listen");
          if (lane && turn.notes.length) { lane.trace = []; lane.from = null; lane.live = true; }
          mark(turn.kind === "ear" && !reveal ? -1 : 0);
          got = await ear.listen({
            raga, notes: turn.notes.length ? turn.notes : null, sa, beat: beat(), easy: kid, keys,
            onStep: (i) => { if (reveal || turn.kind !== "ear") mark(i); },
            onFrame: (t, at) => { level(at); if (lane?.notes && turn.notes.length) { lane.hear(t, at, keys); lane.draw(); } },
          });
          if (!alive(my)) return;
          mark(-1);
          if (lane) lane.live = false;
          if (got.reason === "again") { replay = turn.kind !== "free"; continue; }
          if (got.reason === "quiet") {
            say(keys ? "Take your time. Here it is again." : "I couldn't hear you. A little louder, or closer to the microphone.", "kind");
            if (kid) await speak("", "quiet"); else await sleep(1600);
            if (!alive(my)) return;
            if ((turn.quiet = (turn.quiet || 0) + 1) >= 3) return pause("I'll wait here. Press play when you're ready.");
            continue;
          }
          break;
        }
        if (got.reason === "skip") { lesson.skip(); resume = null; continue; }
        if (turn.kind === "free") await respond(got, my);
        else await review(got, my, keys);
        if (!alive(my)) return;
        resume = null;
      }
    } catch (e) {
      console.error(e);
      if (alive(my)) pause("Something went wrong with the sound. Press play to try again.");
    }
  }

  function mark(i) {
    const s = $("#sheet");
    s?.querySelectorAll(".want").forEach((x) => x.classList.remove("want"));
    if (i >= 0) s?.querySelector(`[data-i="${i}"]`)?.classList.add("want");
  }

  let glow = 0;
  function level(at) {
    glow += ((at === null ? 0 : 1) - glow) * 0.3;
    $("#ring")?.style.setProperty("--on", glow.toFixed(2));
  }

  // review says what was heard, and lets the AI think about what's next.
  let onward = null;
  async function review(got, my, keys) {
    const j = judge(raga, turn.notes, got.frames, { easy: kid }) || { score: 0, notes: turn.notes.map(() => ({ result: "missed", cents: null, secs: 0 })), extra: 0, pace: { held: [], rushed: [] } };
    results = j;
    const mine = turn.who === "grown";
    if (!mine) { lesson.finish(j, app.today()); app.keep(); history.push(describe(turn, j, player.input !== "voice")); }
    if (lane) lane.octave = j.octave * 12;
    phase = "review";
    const first = got.frames.find((f) => f.at !== null)?.t;
    const trace = got.frames.filter((f) => f.t >= first).flatMap((f) => (keys && f.fresh ? [[f.t - first, null], [f.t - first, f.at]] : [[f.t - first, f.at]]));
    frame();
    if (lane) { lane.trace = trace; lane.octave = (j.octave || 0) * 12; lane.draw(); }
    const own = remark(j, turn.notes, raga, { little: kid, keys: keys || player.input === "real", turn: lesson.i });
    say(own.say, own.mood);
    buttons("review");
    if (mine) { await speak("", own.clip); await sleep(500); return; }

    const good = j.score >= 0.6;
    const nextIsNew = !lesson.tune && good && !lesson.over;
    let skip;
    const hurry = new Promise((ok) => (skip = ok));
    onward = skip;
    const read = (t) => (kid ? 700 : 900 + t.split(" ").length * 210);
    const thinking = aiMisses < 2 && (nextIsNew || !kid)
      ? think({ player, step, raga, progress: app.progress, history, nextIsNew }).then((r) => {
        aiMisses = 0;
        if (r.notes && write(r.notes) !== write(turn.notes)) lesson.offer(r.notes);
        return r;
      }, () => { aiMisses++; return null; })
      : Promise.resolve(null);
    if (kid) {
      await Promise.race([Promise.all([speak(own.say, own.clip), Promise.race([thinking, sleep(1800)])]), hurry]);
      talk.stop();
      if (!alive(my)) return;
      await Promise.race([sleep(500), hurry]);
      if (alive(my) && turn.after === "grown" && good) { const t = { ...turn, who: "grown", after: null, kind: "echo" }; return grownUp(t, my, keys); }
      return;
    }
    const began = performance.now();
    const r = await Promise.race([thinking, sleep(3200), hurry]);
    if (!alive(my)) return;
    let text = own.say;
    if (r?.say) { text = r.say; say(text, own.mood); }
    if (player.talk) await Promise.race([talk.say(text), hurry]);
    talk.stop();
    await Promise.race([sleep(Math.max(700, read(text) - (r?.say ? 0 : performance.now() - began))), hurry]);
    onward = null;
  }

  // grownUp gives the same phrase to the adult sitting alongside.
  async function grownUp(t, my, keys) {
    turn = t;
    results = null;
    phase = "turn";
    frame();
    say("Grown-up, your turn!", "listening");
    await speak("", "grown");
    if (!alive(my)) return;
    buttons("listen");
    if (lane) lane.live = true;
    const got = await ear.listen({ raga, notes: t.notes, sa, beat: beat(), easy: true, keys, onStep: mark, onFrame: (x, at) => { level(at); lane?.hear(x, at); lane?.draw(); } });
    if (!alive(my) || got.reason === "quiet" || got.reason === "skip" || got.reason === "again") return;
    return review(got, my, keys);
  }

  // respond answers something they made up.
  async function respond(got, my) {
    const theirs = transcribe(raga, got.frames, kid ? 10 : 20);
    if (!theirs.length) { say("I didn't catch any notes that time. Let's carry on.", "kind"); lesson.finish({ score: 1, notes: [] }); await sleep(1400); return; }
    turn = { ...turn, notes: theirs };
    results = null;
    reveal = true;
    phase = "turn";
    frame();
    say(kid ? "Ooh, I like that! Here's my answer." : `You made: **${theirs.length} notes**. Let me think about that…`, "thinking");
    buttons("wait");
    const [a] = await Promise.all([
      reply({ player, raga, theirs }).catch(() => ({ say: kid ? "Here's my answer." : "I took your last few notes, moved them a step, and walked home to Sa.", notes: answer(raga, theirs) })),
      kid ? speak("", "answer") : sleep(1500),
    ]);
    if (!alive(my)) return;
    turn = { ...turn, notes: a.notes };
    frame();
    buttons("sing");
    say(a.say, "singing");
    if (player.drone) sound.drone(true, sa, raga, 0.4);
    if (player.talk && !kid) await talk.say(a.say);
    if (!alive(my)) return;
    await sing(a.notes, my);
    lesson.finish({ score: 1, notes: [] });
    if (!alive(my)) return;
    buttons("review");
    await Promise.race([sleep(kid ? 600 : 2600), new Promise((ok) => (onward = ok))]);
  }

  function halt() {
    run++;
    ear.stop("paused");
    sound.stopAll();
    talk.stop();
    if (sound.ctx) sound.drone(false);
  }

  function pause(text = "Paused.") {
    halt();
    ear.closeMic();
    // A turn already marked is over; one cut short starts again.
    if (results) { resume = null; turn = null; results = null; phase = "ready"; frame(); }
    say(text, "");
    buttons("paused");
  }

  function finish() {
    halt();
    ear.closeMic();
    phase = "over";
    doing = "";
    turn = null;
    app.progress.seen[step.id] = true;
    app.keep();
    bubble = kid ? "You did it! What a lovely lesson." : app.progress.done[step.id] ? "Well done. The next one is ready whenever you are." : "Little and often is the whole secret. Once more, or tomorrow.";
    mood = "happy";
    frame();
    if (kid) speak("", "done");
  }

  // ---------- hands ----------

  main.onclick = async (e) => {
    const act = e.target.closest("[data-do]")?.dataset.do;
    const n = e.target.closest("#sheet [data-i]");
    if (n && !act && (phase === "cards" || doing === "ready" || doing === "paused" || doing === "review")) {
      const notes = phase === "cards" ? parse(step.cards[card].notes) : turn?.notes;
      if (!notes) return;
      n.classList.add("now");
      setTimeout(() => n.classList.remove("now"), 600);
      if (kid && phase === "cards") { sound.wake(); talk.say("", notes[n.dataset.i].s); }
      return void sound.play(raga, [{ ...notes[n.dataset.i], d: 1 }], { sa, beat: 0.8, sound: player.sound }).catch(() => {});
    }
    if (!act) return;
    sound.wake();
    if (act === "hear") { sound.stopAll(); const my = run; sing(parse(step.cards[card].notes), my).catch(console.warn); }
    if (act === "card") {
      sound.stopAll();
      if (++card < step.cards.length && !kid) { frame(); const my = run; return void sing(parse(step.cards[card].notes), my).catch(console.warn); }
      app.progress.seen[step.id] = true;
      app.keep();
      phase = "ready";
      if (kid && step.id === "three") { bubble = "Hello! I'm your music guru."; frame(); buttons("wait"); const my = ++run; await speak("", player.input === "voice" ? "hello" : "hellokeys"); if (!alive(my)) return; }
      go();
    }
    if (act === "start") go();
    if (act === "pause") pause();
    if (["again", "skip"].includes(act)) ear.stop(act);
    if (act === "finish") ear.stop("done");
    if (act === "show") { reveal = true; const l = lane; redraw(); if (l) { l.hide = false; l.draw(); } if (turn.kind === "ear") mark(0); }
    if (act === "on") onward?.();
    if (act === "once") { const t = lesson.last?.turn; if (t) { halt(); resume = turn = { ...t, kind: "echo", why: "once" }; results = null; go(); } }
    if (act === "more") app.go(`learn/${step.id}`);
    if (act === "next") app.go(`learn/${STEPS[STEPS.indexOf(step) + 1].id}`);
  };

  const down = new Map();
  main.onpointerdown = (e) => {
    const k = e.target.closest(".key");
    if (!k) return;
    e.preventDefault();
    const m = Number(k.dataset.midi);
    down.set(e.pointerId, m);
    k.classList.add("down");
    sound.key(m).catch(() => {});
    ear.down(m);
  };
  const lift = (e) => { const m = down.get(e.pointerId); if (m === undefined) return; down.delete(e.pointerId); $(`.key[data-midi="${m}"]`)?.classList.remove("down"); ear.up(m); };
  addEventListener("pointerup", lift);
  addEventListener("pointercancel", lift);

  app.pause = () => { if (["sing", "listen", "review", "wait"].includes(doing) && phase !== "over") pause("Paused."); };
  app.resize = () => { if (phase === "cards" || phase === "over" || doing === "ready") frame(); else { redraw(); lane?.draw(); } };
  app.stop = () => {
    halt();
    document.body.classList.remove("playing");
    removeEventListener("pointerup", lift);
    removeEventListener("pointercancel", lift);
    main.onpointerdown = main.onclick = null;
    app.pause = app.resize = null;
  };
  app.lesson = { lesson, get turn() { return turn; }, get doing() { return doing; }, get results() { return results; } };

  bubble = phase === "cards" ? (kid ? "Tap the animals! Then we'll sing." : step.about) : kid ? "Ready to make music?" : `${step.about} ${step.tune ? "We'll go line by line, then the whole tune." : "Ready when you are."}`;
  mood = "";
  doing = "ready";
  frame();
}
