import { ask, STARTERS } from "./js/tutor.js";
import { newId, store } from "./js/threads.js";
import { canListen, createSpeaker, GEMINI_VOICES, record } from "./js/voice.js";
import { finished, forget, paint, pictureKey, pictureURL, shrink, upload } from "./js/pictures.js";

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
const DEFAULTS = { name: "Adi", speak: true, engine: "gemini", voice: "Puck", deviceVoice: "" };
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
  photo: null, // waiting to be sent: {key, url, ready: Promise<{blob, data, mime}>}
};
let recorder = null;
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
    const messages = state.thread?.id === t.id ? state.thread.messages : (await store.load(t.id)).messages;
    state.threads = await store.remove(t.id);
    for (const m of messages) {
      if (m.photo) forget(m.photo);
      if (m.picture?.key) forget(m.picture.key);
    }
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
      el("p", { text: `I'm Chandramouli. Ask me anything! ${canListen ? "Type it or tap Talk and say it. " : ""}Show me a picture with 📷, or ask me to draw something.` }),
      el("div", { class: "chips" }, picks.map((q) => el("button", { type: "button", class: "chip", onclick: () => send({ text: q }) }, q)))));
  }
  t.messages.forEach((m, i) => {
    const last = i === t.messages.length - 1;
    if (m.role === "kid") {
      const src = m.local || (m.photo && pictureURL(m.photo));
      chat.append(el("div", { class: `msg kid${m.pending ? " live" : ""}` }, el("div", { class: "bubble" },
        src && el("img", { class: "shared", src, alt: m.saw || "My picture", onclick: () => view(src, m.saw) }),
        m.text ? paragraphs(m.text) : null)));
      return;
    }
    chat.append(el("div", { class: `msg mouli${m.error ? " error" : ""}` },
      el("img", { src: "icon.svg", alt: "", class: "avatar" }),
      el("div", { class: `bubble${m.streaming ? " streaming" : ""}` }, paragraphs(m.text),
        m.picture && artwork(m.picture),
        m.sources?.length && el("p", { class: "sources" }, "🔎 I looked it up: ",
          m.sources.flatMap((x, j) => [j ? " · " : "", el("a", { href: x.url, target: "_blank", rel: "noopener noreferrer", text: x.title })])),
        !m.error && !m.streaming && el("button", { type: "button", class: "replay", title: "Read it again", "aria-label": "Read it again", onclick: () => { speaker.unlock(); speaker.speak(m.text); } }, "🔊"))));
    if (last && !state.thinking && m.suggestions?.length) {
      chat.append(el("div", { class: "chips follow" }, m.suggestions.map((q) => el("button", { type: "button", class: "chip", onclick: () => send({ text: q }) }, q))));
    }
  });
  if (state.listening) chat.append(el("div", { class: "msg kid live" }, el("div", { class: "bubble" }, "👂 I'm listening… tap the button when you're done.")));
  if (state.thinking && !t.messages.at(-1)?.streaming) {
    chat.append(el("div", { class: "msg mouli" }, el("img", { src: "icon.svg", alt: "", class: "avatar" }),
      el("div", { class: "bubble thinking", "aria-label": "Thinking" }, el("i"), el("i"), el("i"))));
  }
  chat.scrollTop = chat.scrollHeight;
  document.title = t.id ? `${t.meta.title} · Chandramouli` : "Chandramouli";
}

function artwork(p) {
  const ratio = (p.aspect || "4:3").replace(":", " / ");
  if (p.state === "done") {
    const src = pictureURL(p.key, p.version);
    return el("button", { type: "button", class: "art", title: "Make it big", onclick: () => view(src, p.prompt) },
      el("img", { src, alt: p.prompt, style: `aspect-ratio: ${ratio}` }));
  }
  if (p.state === "error") return el("p", { class: "art-note", text: `🎨 ${p.error || "I couldn't finish this drawing."}` });
  return el("div", { class: "art painting", style: `aspect-ratio: ${ratio}` }, el("span", { text: "🎨 Drawing…" }));
}

function view(src, alt) {
  $("viewer-img").src = src;
  $("viewer-img").alt = alt || "";
  $("viewer").showModal();
}
$("viewer").addEventListener("click", () => $("viewer").close());

function renderTray() {
  const tray = $("tray");
  tray.hidden = !state.photo;
  tray.replaceChildren();
  if (!state.photo) return;
  tray.append(el("img", { src: state.photo.url, alt: "Picture to show" }),
    el("span", { text: "I'll show this picture" }),
    el("button", { type: "button", class: "icon-btn", "aria-label": "Don't show this picture", onclick: () => clearPhoto() }, "✕"));
}

function clearPhoto(revoke = true) {
  if (revoke && state.photo) URL.revokeObjectURL(state.photo.url);
  state.photo = null;
  $("photo-input").value = "";
  renderTray();
}

$("photo-input").addEventListener("change", () => {
  const file = $("photo-input").files?.[0];
  if (!file) return;
  clearPhoto();
  const photo = { key: pictureKey("photo"), url: URL.createObjectURL(file), ready: shrink(file) };
  photo.ready.catch((e) => { if (state.photo === photo) { clearPhoto(); toast(e.message); } });
  state.photo = photo;
  renderTray();
  $("input").focus({ preventScroll: true });
});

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
  $("attach").classList.toggle("disabled", state.thinking);
  $("speak-toggle").textContent = settings.speak ? "🔊" : "🔈";
  $("speak-toggle").setAttribute("aria-pressed", String(settings.speak));
  $("speak-toggle").title = settings.speak ? "Reading answers aloud (tap to stop)" : "Not reading aloud (tap to turn on)";
}

const forHistory = (m) => ({ role: m.role, text: m.text, saw: m.saw, drew: m.picture?.state === "done" ? m.picture.prompt.slice(0, 300) : undefined });
const forSaving = (messages) => messages.filter((m) => !m.error && !m.pending && !m.streaming).map(({ local, ...m }) => m);

function save(t) {
  return store.save({ id: t.id, messages: forSaving(t.messages) }, t.meta)
    .then((list) => { state.threads = list; renderThreads(); })
    .catch((e) => toast(`Couldn't save this chat: ${e.message}`));
}

// send takes one turn: typed text and/or a recording, plus the photo waiting in the tray.
async function send({ text = "", audio = null } = {}, { spoken = false } = {}) {
  const q = String(text || "").trim();
  const photo = state.photo;
  if ((!q && !audio && !photo) || state.thinking) return;
  speaker.unlock();
  speaker.stop();
  const t = state.thread;
  const past = t.messages.filter((m) => !m.error).map(forHistory);
  const kid = { role: "kid", text: audio ? "🎤 …" : q, at: Date.now(), pending: !!audio };
  if (photo) Object.assign(kid, { photo: photo.key, local: photo.url });
  t.messages.push(kid);
  if (photo) clearPhoto(false);
  $("input").value = "";
  grow();
  state.thinking = true;
  renderChat();
  renderMic();
  let reply;
  const live = { role: "mouli", text: "", streaming: true };
  let frame = 0;
  const onPartial = ({ heard, reply: soFar }) => {
    if (audio && heard) kid.text = [q, heard].filter(Boolean).join(" ");
    if (soFar && !live.text) t.messages.push(live);
    live.text = soFar;
    if (!frame && state.thread === t) frame = requestAnimationFrame(() => { frame = 0; if (state.thread === t && state.thinking) renderChat(); });
  };
  try {
    const shrunk = photo ? await photo.ready : null;
    const kept = shrunk ? upload(photo.key, shrunk.blob).then(() => true, (e) => { console.warn("photo not kept:", e.message); return false; }) : null;
    const out = await ask(past, { text: q, audio, photo: shrunk && { mime: shrunk.mime, data: shrunk.data } }, { name: settings.name }, onPartial);
    if (audio) {
      kid.text = [q, out.heard].filter(Boolean).join(" ") || "🎤 (I couldn't hear that)";
      kid.voice = true;
      delete kid.pending;
    }
    if (out.saw) kid.saw = out.saw;
    if (kept && !(await kept)) delete kid.photo;
    reply = { role: "mouli", text: out.reply, at: Date.now(), suggestions: out.suggestions };
    if (out.sources.length) reply.sources = out.sources;
    if (out.picture) {
      const shown = [...t.messages].reverse().find((m) => m.role === "kid" && m.photo)?.photo;
      reply.picture = { key: pictureKey("pic"), prompt: out.picture.prompt, aspect: out.picture.aspect, refs: out.picture.usePhoto && shown ? [shown] : [], state: "painting" };
    }
    if (!t.id) {
      t.id = newId();
      t.meta = { title: out.title || q.slice(0, 40) || "A chat", emoji: out.emoji || "💬", created: Date.now() };
      history.replaceState(null, "", `#/t/${t.id}`);
    }
  } catch (e) {
    if (kid.pending) { kid.text = "🎤"; delete kid.pending; }
    reply = { role: "mouli", text: e.message.startsWith("I need") ? e.message : `Oops, I couldn't think of an answer just now. (${e.message})`, error: true, at: Date.now() };
  }
  if (frame) cancelAnimationFrame(frame);
  const at = t.messages.indexOf(live);
  if (at >= 0) t.messages.splice(at, 1);
  t.messages.push(reply);
  state.thinking = false;
  if (state.thread === t) { renderChat(); renderMic(); }
  if (!reply.error) {
    save(t);
    if (reply.picture) draw(t, reply.picture, true);
  }
  if (state.thread !== t) return;
  if (spoken || settings.speak) {
    await speaker.speak(reply.text);
    if (spoken && talkLoop && state.thread === t && !reply.error) startListening();
  }
}

// draw paints a picture Chandramouli asked for (or keeps waiting for one
// that was still being painted when the chat was last open).
async function draw(t, p, start = false) {
  try {
    if (start) await paint(p.key, p.prompt, p.aspect, p.refs);
    const st = await finished(p.key, { alive: () => t.id && (state.thread === t || state.threads.some((x) => x.id === t.id)) });
    if (st.state === "done") Object.assign(p, { state: "done", version: st.version });
    else Object.assign(p, { state: "error", error: st.state === "missing" ? "This drawing got lost. Ask me again!" : "I couldn't finish this drawing." });
  } catch (e) {
    Object.assign(p, { state: "error", error: e.status === 429 ? "I've drawn all my pictures for today! I can draw more tomorrow." : `I couldn't draw it (${e.message}).` });
  }
  if (state.thread === t) renderChat();
  save(t);
}

// ---------- listening ----------
function startListening() {
  if (!canListen || state.listening || state.thinking) return;
  speaker.unlock();
  speaker.stop();
  state.listening = true;
  renderMic();
  renderChat();
  recorder = record({
    onLevel: (l) => $("mic").style.setProperty("--level", l.toFixed(2)),
    onDone: (clip) => {
      recorder = null;
      state.listening = false;
      $("mic").style.setProperty("--level", 0);
      renderMic();
      if (!clip) { talkLoop = false; renderChat(); return; } // silence ends the back-and-forth
      send({ audio: clip }, { spoken: true });
    },
    onError: (msg) => { talkLoop = false; toast(msg); },
  });
}

$("mic").addEventListener("click", () => {
  if (state.listening) { recorder?.stop(true); return; }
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
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send({ text: $("input").value }); }
});
$("composer").addEventListener("submit", (e) => { e.preventDefault(); talkLoop = false; send({ text: $("input").value }); });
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
  recorder?.stop(false);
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
  // Opened from a link: the list gives the chat's title (saves write it back).
  if (!state.threads.some((t) => t.id === id)) state.threads = await store.list().catch(() => state.threads);
  const meta = state.threads.find((t) => t.id === id);
  state.thread = { id, meta: meta ? { title: meta.title, emoji: meta.emoji, created: meta.created } : { title: "Chat", emoji: "💬", created: Date.now() }, messages: [] };
  renderThreads();
  $("chat").replaceChildren(el("p", { class: "loading", text: "Opening your chat…" }));
  try {
    const t = await store.load(id);
    if (state.thread?.id !== id) return;
    state.thread.messages = t.messages;
    renderChat();
    for (const m of t.messages) if (m.picture?.state === "painting") draw(state.thread, m.picture);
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
