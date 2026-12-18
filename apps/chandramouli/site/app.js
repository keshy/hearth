import { ask, STARTERS } from "./js/tutor.js";
import { newId, store } from "./js/threads.js";
import { canListen, createSpeaker, GEMINI_VOICES, listen } from "./js/voice.js";

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
};

// ---------- settings (this device) ----------
const SETTINGS = "chandramouli.settings";
const DEFAULTS = { name: "Adi", speak: true, engine: "gemini", voice: "Puck", deviceVoice: "", lang: "en-US" };
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS)) }; } catch { /* first visit */ }
const saveSettings = () => localStorage.setItem(SETTINGS, JSON.stringify(settings));

// ---------- state ----------
const state = {
  threads: [],
  thread: null, // {id|null, meta: {title, emoji, created}, messages}
  thinking: false,
  listening: false,
  speaking: false,
  interim: "",
  error: "",
};
let stopListening = null;
let talkLoop = false; // talking back and forth: listen again after each spoken reply

const speaker = createSpeaker({
  settings: () => settings,
  onState: (s) => { state.speaking = s === "speaking"; renderMic(); },
});

const freshThread = () => ({ id: null, meta: { title: "New chat", emoji: "🌙", created: Date.now() }, messages: [] });

// ---------- threads list ----------
function renderThreads() {
  const nav = $("threads");
  nav.replaceChildren();
  if (!state.threads.length) {
    nav.append(el("p", { class: "empty", text: "Your chats will show up here." }));
    return;
  }
  for (const t of state.threads) {
    nav.append(el("div", { class: `thread${state.thread?.id === t.id ? " on" : ""}` },
      el("a", { href: `#/t/${t.id}`, onclick: closeDrawer },
        el("span", { class: "t-emoji", text: t.emoji }),
        el("span", { class: "t-text" }, el("b", { text: t.title }), el("small", { text: when(t.updated) }))),
      el("button", { type: "button", class: "t-del", title: "Delete this chat", "aria-label": `Delete ${t.title}`, onclick: () => removeThread(t) }, "🗑")));
  }
}

function when(ms) {
  const d = new Date(ms), now = new Date();
  const days = Math.floor((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return `Today ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  if (days === 1) return "Yesterday";
  if (days < 7) return d.toLocaleDateString([], { weekday: "long" });
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

async function removeThread(t) {
  if (!confirm(`Delete the chat “${t.title}”?`)) return;
  try {
    state.threads = await store.remove(t.id);
    if (state.thread?.id === t.id) location.hash = "#/";
    renderThreads();
  } catch (e) {
    toast(e.message);
  }
}

// ---------- the chat ----------
function paragraphs(text) {
  return String(text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
    .map((p) => el("p", {}, p.split("\n").flatMap((line, i) => (i ? [el("br"), line] : [line]))));
}

function renderChat() {
  const chat = $("chat");
  const t = state.thread;
  chat.replaceChildren();
  if (!t.messages.length) {
    const picks = STARTERS.slice().sort(() => Math.random() - 0.5).slice(0, 4);
    chat.append(el("div", { class: "welcome" },
      el("img", { src: "icon.svg", alt: "", class: "mascot" }),
      el("h1", { text: `Hi ${settings.name}!` }),
      el("p", { text: canListen ? "I'm Chandramouli. Ask me anything! Type it, or tap Talk and say it." : "I'm Chandramouli. Ask me anything!" }),
      el("div", { class: "chips" }, picks.map((q) => el("button", { type: "button", class: "chip", onclick: () => send(q) }, q)))));
  }
  t.messages.forEach((m, i) => {
    const last = i === t.messages.length - 1;
    if (m.role === "kid") {
      chat.append(el("div", { class: "msg kid" }, el("div", { class: "bubble" }, paragraphs(m.text))));
      return;
    }
    chat.append(el("div", { class: `msg mouli${m.error ? " error" : ""}` },
      el("img", { src: "icon.svg", alt: "", class: "avatar" }),
      el("div", { class: "bubble" }, paragraphs(m.text),
        !m.error && el("button", { type: "button", class: "replay", title: "Read it again", "aria-label": "Read it again", onclick: () => { speaker.unlock(); speaker.speak(m.text); } }, "🔊"))));
    if (last && !state.thinking && m.suggestions?.length) {
      chat.append(el("div", { class: "chips follow" }, m.suggestions.map((q) => el("button", { type: "button", class: "chip", onclick: () => send(q) }, q))));
    }
  });
  if (state.listening && state.interim) chat.append(el("div", { class: "msg kid live" }, el("div", { class: "bubble" }, state.interim)));
  if (state.thinking) {
    chat.append(el("div", { class: "msg mouli" }, el("img", { src: "icon.svg", alt: "", class: "avatar" }),
      el("div", { class: "bubble thinking", "aria-label": "Thinking" }, el("i"), el("i"), el("i"))));
  }
  chat.scrollTop = chat.scrollHeight;
  document.title = t.id ? `${t.meta.title} · Chandramouli` : "Chandramouli";
}

function renderMic() {
  const mic = $("mic");
  mic.hidden = !canListen;
  mic.classList.toggle("listening", state.listening);
  mic.classList.toggle("speaking", state.speaking && !state.listening);
  const [icon, label] = state.listening ? ["👂", "Listening"] : state.speaking ? ["⏹", "Stop"] : state.thinking ? ["💭", "Thinking"] : ["🎤", "Talk"];
  mic.querySelector(".mic-icon").textContent = icon;
  mic.querySelector(".mic-label").textContent = label;
  mic.disabled = state.thinking && !state.listening;
  $("send").disabled = state.thinking;
  $("speak-toggle").textContent = settings.speak ? "🔊" : "🔈";
  $("speak-toggle").setAttribute("aria-pressed", String(settings.speak));
  $("speak-toggle").title = settings.speak ? "Reading answers aloud (tap to stop)" : "Not reading aloud (tap to turn on)";
}

async function send(text, { spoken = false } = {}) {
  const q = String(text || "").trim();
  if (!q || state.thinking) return;
  speaker.unlock();
  speaker.stop();
  const t = state.thread;
  const past = t.messages.filter((m) => !m.error).map(({ role, text }) => ({ role, text }));
  t.messages.push({ role: "kid", text: q, at: Date.now() });
  $("input").value = "";
  grow();
  state.thinking = true;
  renderChat();
  renderMic();
  let reply;
  try {
    const out = await ask(past, q, { name: settings.name });
    reply = { role: "mouli", text: out.reply, at: Date.now(), suggestions: out.suggestions };
    if (!t.id) {
      t.id = newId();
      t.meta = { title: out.title || q.slice(0, 40), emoji: out.emoji || "💬", created: Date.now() };
      history.replaceState(null, "", `#/t/${t.id}`);
    }
  } catch (e) {
    reply = { role: "mouli", text: e.message.startsWith("I need") ? e.message : `Oops, I couldn't think of an answer just now. (${e.message})`, error: true, at: Date.now() };
  }
  t.messages.push(reply);
  state.thinking = false;
  if (state.thread === t) { renderChat(); renderMic(); }
  if (!reply.error) {
    store.save({ id: t.id, messages: t.messages.filter((m) => !m.error) }, t.meta)
      .then((list) => { state.threads = list; renderThreads(); })
      .catch((e) => toast(`Couldn't save this chat: ${e.message}`));
  }
  if (state.thread !== t) return;
  if (spoken || settings.speak) {
    await speaker.speak(reply.text);
    if (spoken && talkLoop && state.thread === t && !reply.error) startListening();
  }
}

// ---------- listening ----------
function startListening() {
  if (!canListen || state.listening || state.thinking) return;
  speaker.unlock();
  speaker.stop();
  state.listening = true;
  state.interim = "";
  renderMic();
  stopListening = listen({
    lang: settings.lang,
    onInterim: (t) => { state.interim = t; renderChat(); },
    onFinal: (t) => { state.interim = ""; state.listening = false; renderMic(); send(t, { spoken: true }); },
    onEnd: (heard) => {
      stopListening = null;
      if (!heard) talkLoop = false; // silence ends the back-and-forth
      if (state.listening) { state.listening = false; state.interim = ""; renderMic(); renderChat(); }
    },
    onError: (msg) => { talkLoop = false; toast(msg); },
  });
}

$("mic").addEventListener("click", () => {
  if (state.listening) { talkLoop = false; stopListening?.(); return; }
  if (state.speaking) { talkLoop = false; speaker.stop(); return; }
  talkLoop = true;
  startListening();
});

// ---------- composer ----------
function grow() {
  const i = $("input");
  i.style.height = "auto";
  i.style.height = `${Math.min(i.scrollHeight, 160)}px`;
}
$("input").addEventListener("input", grow);
$("input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send($("input").value); }
});
$("composer").addEventListener("submit", (e) => { e.preventDefault(); talkLoop = false; send($("input").value); });
$("speak-toggle").addEventListener("click", () => {
  settings.speak = !settings.speak;
  saveSettings();
  if (!settings.speak) speaker.stop();
  renderMic();
});

// ---------- drawer ----------
function openDrawer() { document.body.classList.add("drawer-open"); $("scrim").hidden = false; }
function closeDrawer() { document.body.classList.remove("drawer-open"); $("scrim").hidden = true; }
$("open-drawer").addEventListener("click", openDrawer);
$("close-drawer").addEventListener("click", closeDrawer);
$("scrim").addEventListener("click", closeDrawer);
$("new-chat").addEventListener("click", () => { closeDrawer(); if (location.hash === "#/" || !location.hash) openThread(null); else location.hash = "#/"; });

// ---------- settings ----------
function fillDeviceVoices() {
  if (!globalThis.speechSynthesis) return;
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en") || v.lang.startsWith("ta"));
  $("s-device").replaceChildren(el("option", { value: "" }, "Automatic"),
    ...voices.map((v) => el("option", { value: v.name, selected: v.name === settings.deviceVoice }, `${v.name} (${v.lang})`)));
}
function syncSettingsForm() {
  $("s-name").value = settings.name;
  $("s-engine").value = settings.engine;
  $("s-voice").replaceChildren(...GEMINI_VOICES.map(([v, label]) => el("option", { value: v, selected: v === settings.voice }, label)));
  $("s-lang").value = settings.lang;
  fillDeviceVoices();
  $("s-voice-row").hidden = settings.engine !== "gemini";
  $("s-device-row").hidden = settings.engine !== "device";
}
$("open-settings").addEventListener("click", () => { syncSettingsForm(); $("settings").showModal(); });
$("settings").addEventListener("change", () => {
  settings.name = $("s-name").value.trim() || "Adi";
  settings.engine = $("s-engine").value;
  settings.voice = $("s-voice").value;
  settings.deviceVoice = $("s-device").value;
  settings.lang = $("s-lang").value;
  saveSettings();
  $("s-voice-row").hidden = settings.engine !== "gemini";
  $("s-device-row").hidden = settings.engine !== "device";
});
$("settings").addEventListener("close", () => { if (!state.thread.messages.length) renderChat(); });
$("s-try").addEventListener("click", () => { speaker.unlock(); speaker.speak(`Hi ${settings.name}! I'm Chandramouli. What shall we talk about today?`); });
globalThis.speechSynthesis?.addEventListener?.("voiceschanged", fillDeviceVoices);

// ---------- routing ----------
async function openThread(id) {
  talkLoop = false;
  stopListening?.();
  speaker.stop();
  if (!id) {
    state.thread = freshThread();
    renderChat();
    renderThreads();
    renderMic();
    $("input").focus({ preventScroll: true });
    return;
  }
  if (state.thread?.id === id) return;
  const meta = state.threads.find((t) => t.id === id);
  state.thread = { id, meta: meta ? { title: meta.title, emoji: meta.emoji, created: meta.created } : { title: "Chat", emoji: "💬", created: Date.now() }, messages: [] };
  renderThreads();
  $("chat").replaceChildren(el("p", { class: "loading", text: "Opening your chat…" }));
  try {
    const t = await store.load(id);
    if (state.thread?.id !== id) return;
    state.thread.messages = t.messages;
    renderChat();
  } catch (e) {
    $("chat").replaceChildren(el("p", { class: "loading", text: e.message }));
  }
  renderMic();
}

function route() {
  const m = location.hash.match(/^#\/t\/([a-z0-9]{1,40})$/);
  openThread(m ? m[1] : null);
}
window.addEventListener("hashchange", route);

function toast(msg) {
  const t = el("div", { class: "toast", role: "status", text: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), 4000);
}

route();
store.list().then((list) => { state.threads = list; renderThreads(); }).catch((e) => { $("threads").replaceChildren(el("p", { class: "empty", text: e.message })); });
