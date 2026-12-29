// Standing in front of a portrait and talking with it. Speak or type; it
// answers aloud, and what it says appears underneath. The conversation stays
// on this device.
import { $, button, el, icon, toast } from "./dom.js";
import { talk } from "./ask.js";
import { base64, canRecord, noMic, recorder, speechOf } from "./media.js";
import { createSpeaker } from "./speak.js";
import { speakingPortrait } from "./portrait.js";
import { isDead } from "./model.js";

let close = () => {}, speaker = null;
export const closeTalk = () => close();

export function openTalk(app, p) {
  const box = $("talk"), KEY = `vamsam.talk.${p.id}`, first = p.name.split(/\s+/)[0], rel = app.kin(p.id);
  let past = [], mic = null, busy = false, loop = false, gone = false;
  const stop = new AbortController();
  try { past = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* a fresh start */ }

  const says = el("p", { class: "says", "aria-live": "polite" }), heard = el("p", { class: "heard" }), ideas = el("div", { class: "chips ideas" });
  const input = el("input", { maxlength: 1000, placeholder: `Say something to ${first}…`, "aria-label": `Say something to ${first}`, autocomplete: "off", enterkeyhint: "send" });
  const send = el("button", { class: "round", "aria-label": "Send" }, icon("send"));
  const micB = button(icon("mic"), () => (canRecord ? listen() : toast(noMic, 8000)), "mic", { "aria-label": `Talk to ${first}` });
  speaker ||= createSpeaker({ onLevel: (l) => $("talk").style.setProperty("--voice", l.toFixed(3)), onState: (on) => $("talk").classList.toggle("speaking", on) });
  const { frame, controls, stop: stopPortrait } = speakingPortrait(app, p, speaker);

  const idea = (list) => ideas.replaceChildren(...list.map((q) => button(q, () => say({ text: q }), "chip pick")));
  const starters = isDead(p) || app.kin(p.id).includes("grand") ? ["What was your childhood like?", "What did you do for work?", "Tell me about our family"] : ["Tell me about yourself", "What do you remember about home?", "Who's in our family?"];

  async function say({ text = "", audio = null }) {
    if (busy || gone || (!text && !audio)) return;
    busy = true;
    speaker.unlock();
    speaker.stop();
    box.classList.add("thinking");
    heard.textContent = audio ? "" : text;
    says.textContent = "";
    ideas.replaceChildren();
    input.value = "";
    try {
      const r = await talk({ g: app.g, p: app.g.get(p.id), me: app.mine, past, text, audio, signal: stop.signal, onPartial: (v) => { if (gone) return; if (v.heard) heard.textContent = v.heard; if (v.reply) { box.classList.remove("thinking"); says.textContent = v.reply; } } });
      if (gone) return;
      if (r.heard) heard.textContent = r.heard;
      says.textContent = r.reply;
      past = [...past, { by: "me", text: r.heard || text }, { by: "them", text: r.reply }].slice(-40);
      localStorage.setItem(KEY, JSON.stringify(past));
      busy = false;
      box.classList.remove("thinking");
      idea(r.ask);
      await speaker.speak(app.g.get(p.id), app.voice.ready && app.voiceOf(app.g.get(p.id)), r.reply);
      if (loop && !gone && !busy) listen();
    } catch (e) {
      if (gone) return;
      loop = false;
      says.textContent = "";
      toast(e.message, 7000);
    } finally {
      busy = false;
      box.classList.remove("thinking");
    }
  }

  // One tap starts a conversation: it listens again after each answer, until
  // nothing is said or the button is tapped.
  let starting = false;
  async function listen() {
    speaker.unlock();
    if (mic) { loop = false; finish(); return; }
    if (box.classList.contains("speaking")) { loop = false; speaker.stop(); return; }
    if (busy || starting) return;
    starting = loop = true;
    micB.classList.add("live");
    heard.textContent = "One moment…";
    try {
      const m = await recorder({ pause: 1400, most: 60000, onLevel: (l) => micB.style.setProperty("--level", l), onQuiet: (r) => finish(r) });
      if (gone) { m.cancel(); return; }
      mic = m;
      heard.textContent = "Listening… tap when you've finished";
    } catch (e) {
      loop = false;
      micB.classList.remove("live");
      heard.textContent = e.message;
      toast(e.message, 9000);
    } finally { starting = false; }
  }
  // quiet is what the recorder made of it, or missing when the button was
  // tapped. Whatever it thinks, a recording with sound in it is sent.
  async function finish(quiet) {
    const m = mic;
    if (!m) return;
    mic = null;
    micB.classList.remove("live");
    heard.textContent = "";
    const clip = await m.stop(), s = clip && (!quiet || quiet.spoke || !quiet.any) && await speechOf(clip, 60, 16000);
    if (gone) return;
    if (s) { say({ audio: await base64(s.blob) }); return; }
    const again = !!past.length && loop && quiet;
    loop = false;
    // After an answer, silence just means the talk is over.
    if (!again) heard.textContent = "I didn't hear anything. Tap the microphone and speak, or type below.";
  }

  close = () => {
    if (gone) return;
    gone = true;
    stop.abort();
    stopPortrait();
    speaker.stop();
    mic?.cancel();
    mic = null;
    box.hidden = true;
    box.className = "talk";
    box.replaceChildren();
    document.body.classList.remove("talking");
    app.scene?.pause(false);
    close = () => {};
  };

  box.replaceChildren(
    el("div", { class: "talk-top" }, el("div", {}, el("h2", { text: p.name }), el("small", { text: `${rel && rel !== "you" ? `Your ${rel}, as a portrait` : "A portrait"} · made from what the family remembers` }), controls), button(icon("close"), () => app.go(`p/${p.id}`), "round", { "aria-label": "Leave" })),
    el("div", { class: "stage" }, el("div", { class: "aura", "aria-hidden": "true" }), frame),
    el("div", { class: "words" }, heard, says, ideas),
    el("form", { class: "say", onsubmit: (e) => { e.preventDefault(); loop = false; mic?.cancel(); mic = null; micB.classList.remove("live"); say({ text: input.value.trim() }); } }, micB, input, send),
    past.length ? button("Start over", (e) => { past = []; localStorage.removeItem(KEY); heard.textContent = says.textContent = ""; idea(starters); e.currentTarget.remove(); }, "text over") : "");
  const lastWord = past.at(-1);
  if (lastWord) says.textContent = lastWord.text;
  idea(starters);
  box.hidden = false;
  document.body.classList.add("talking");
  app.scene?.pause(true);
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("talk").hidden && !$("sheet").open) $("talk").querySelector(".talk-top button")?.click(); });
