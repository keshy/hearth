// The floating "Ask the jothidar" chat. The app tells it which chart is on
// screen; conversations are kept per chart on this device.
import { ask } from "./consult.js";

const STORE = "astroscience.jothidar.v1";
const KEEP_CHARTS = 12, KEEP_MESSAGES = 40;

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) n.append(kid);
  return n;
};

function load() {
  try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; }
}
function save(all) {
  const keys = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0)).slice(0, KEEP_CHARTS);
  const out = {};
  for (const k of keys) out[k] = { at: all[k].at, messages: all[k].messages.slice(-KEEP_MESSAGES) };
  try { localStorage.setItem(STORE, JSON.stringify(out)); } catch { /* storage full or blocked */ }
}

// **bold** and *italic* inside a line of model text, as DOM nodes.
function inline(text) {
  const out = [];
  const re = /\*\*(.+?)\*\*|\*(.+?)\*/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(m[1] !== undefined ? el("strong", { text: m[1] }) : el("em", { text: m[2] }));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// Paragraphs and "- " lists.
function rich(text) {
  const blocks = [];
  for (const chunk of text.replace(/\r/g, "").split(/\n\s*\n/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let para = [], list = null;
    const flush = () => {
      if (para.length) blocks.push(el("p", {}, para.flatMap((l, i) => (i ? [el("br"), ...inline(l)] : inline(l)))));
      para = [];
    };
    for (const l of lines) {
      const item = l.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (item) {
        flush();
        if (!list) { list = el("ul"); blocks.push(list); }
        list.append(el("li", {}, inline(item[1])));
      } else {
        list = null;
        para.push(l);
      }
    }
    flush();
  }
  return blocks;
}

// people() lists the charts to choose from while none is open: [{name, open}].
export function mountConsultant({ subject, people }) {
  let all = load();
  let current = null; // {key, ...subject}
  let busy = false;
  let open = false;

  const fab = el("button", { type: "button", class: "jo-fab", "aria-expanded": "false", "aria-controls": "jo-panel", title: "Ask the jothidar about a chart" },
    el("span", { class: "jo-fab-icon", "aria-hidden": "true", text: "🪔" }), el("span", { class: "jo-fab-label", text: "Ask the jothidar" }));
  const who = el("small", { class: "jo-who" });
  const log = el("div", { class: "jo-log", role: "log", "aria-live": "polite" });
  const input = el("textarea", { rows: "1", maxlength: "1200", placeholder: "Ask about your chart, a period, or remedies…", "aria-label": "Your question" });
  const send = el("button", { type: "submit", class: "jo-send", "aria-label": "Send", text: "➤" });
  const form = el("form", { class: "jo-form" }, input, send);
  const again = el("button", { type: "button", class: "jo-icon", title: "Start a new conversation", "aria-label": "New conversation", onclick: () => reset() }, "↺");
  const panel = el("section", { class: "jo-panel", id: "jo-panel", role: "dialog", "aria-label": "Jothidar consultation", hidden: "" },
    el("header", { class: "jo-head" },
      el("span", { class: "jo-avatar", "aria-hidden": "true", text: "🪔" }),
      el("div", { class: "jo-title" }, el("b", { text: "Jothidar" }), who),
      again,
      el("button", { type: "button", class: "jo-icon", title: "Close", "aria-label": "Close", onclick: () => toggle(false) }, "✕")),
    log,
    form,
    el("p", { class: "jo-foot", text: "An AI reading of a cultural tradition, not a prediction. Pariharams are traditional practices, not medical, legal or financial advice." }));
  document.body.append(fab, panel);

  const messages = () => (current && all[current.key]?.messages) || [];
  function setMessages(list) {
    all[current.key] = { at: Date.now(), messages: list };
    save(all);
    all = load();
  }

  function chips(list) {
    if (!list?.length) return null;
    return el("div", { class: "jo-chips" }, list.map((q) => el("button", { type: "button", class: "jo-chip", disabled: busy || undefined, onclick: () => submit(q) }, q)));
  }

  function bubble(m, last) {
    if (m.role === "you") return el("div", { class: "jo-msg you" }, el("div", { class: "jo-bubble" }, m.text));
    const body = el("div", { class: `jo-bubble${m.error ? " error" : ""}` }, m.error ? m.text : rich(m.text));
    if (m.remedies?.length) {
      body.append(el("div", { class: "jo-remedies" },
        el("p", { class: "jo-kicker", text: "Pariharams to consider" }),
        m.remedies.map((x) => el("div", { class: "jo-remedy" },
          x.for ? el("b", { text: x.for }) : null,
          el("p", { text: x.practice }),
          x.why ? el("small", { text: x.why }) : null))));
    }
    return el("div", { class: "jo-msg jothidar" }, body, last && !busy ? chips(m.followups) : null);
  }

  function choose() {
    who.textContent = "No chart open yet";
    const list = people();
    log.replaceChildren(el("div", { class: "jo-msg jothidar" },
      el("div", { class: "jo-bubble" }, list.length ? "Vanakkam. Whose chart shall I read? Choose someone, or close this and enter a birth date, time and place." : "Vanakkam. I need a chart to read. Close this and enter a birth date, time and place, then ask me."),
      list.length ? el("div", { class: "jo-chips" }, list.map((p) => el("button", { type: "button", class: "jo-chip", onclick: p.open }, p.name))) : null));
    log.scrollTop = 0;
  }

  function render() {
    form.hidden = again.hidden = !current;
    if (!current) return choose();
    who.textContent = current.label;
    log.replaceChildren();
    const list = messages();
    log.append(el("div", { class: "jo-msg jothidar" }, el("div", { class: "jo-bubble" }, current.greeting()),
      list.length ? null : chips(current.starters())));
    let lastNode = null;
    list.forEach((m, i) => log.append((lastNode = bubble(m, i === list.length - 1))));
    if (busy) log.append(el("div", { class: "jo-msg jothidar" }, el("div", { class: "jo-bubble jo-typing", "aria-label": "The jothidar is thinking" }, el("i"), el("i"), el("i"))));
    send.disabled = busy;
    // Long answers are read from their first line, not their last.
    if (!busy && lastNode && list.at(-1).role === "jothidar") log.scrollTop = lastNode.offsetTop - log.offsetTop - 8;
    else log.scrollTop = log.scrollHeight;
  }

  async function submit(text) {
    const q = String(text || "").trim();
    if (!q || busy || !current) return;
    const key = current.key;
    const history = messages().filter((m) => !m.error);
    setMessages([...messages(), { role: "you", text: q }]);
    input.value = "";
    grow();
    busy = true;
    render();
    let reply;
    try {
      const out = await ask(current.facts(), history, q);
      reply = { role: "jothidar", text: out.answer, remedies: out.remedies, followups: out.followups };
    } catch (err) {
      reply = { role: "jothidar", error: true, text: `I couldn't answer just now: ${err.message}` };
    }
    busy = false;
    const list = all[key]?.messages || [];
    all[key] = { at: Date.now(), messages: [...list, reply] };
    save(all);
    all = load();
    render();
  }

  function reset() {
    if (!current || busy) return;
    delete all[current.key];
    save(all);
    all = load();
    render();
    input.focus();
  }

  function toggle(want = !open) {
    open = want;
    panel.hidden = !open;
    fab.setAttribute("aria-expanded", String(open));
    fab.classList.toggle("open", open);
    if (open) { render(); if (current) input.focus(); }
  }

  function grow() {
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }

  fab.addEventListener("click", () => toggle());
  form.addEventListener("submit", (e) => { e.preventDefault(); submit(input.value); });
  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(input.value); }
  });
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { toggle(false); fab.focus(); } });

  return {
    // Call after the chart on screen changes.
    refresh() {
      const s = subject();
      if (!s) { current = null; if (open) render(); return; }
      const changed = !current || current.key !== s.key;
      current = s;
      if (changed && open && !busy) render();
      else if (open) who.textContent = s.label;
    },
  };
}
