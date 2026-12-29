// Small helpers for building the page. Text always goes in as text, never as
// HTML, so nothing the model, a web page or a name says can become markup.

export const $ = (id) => document.getElementById(id);

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "value" || k === "muted") n[k] = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false && kid !== "") n.append(kid instanceof Node ? kid : String(kid));
  return n;
}

let timer;
export function toast(msg, ms = 4500) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  // An open dialog covers the rest of the page; as a popover, shown afresh,
  // the message is above it.
  if (t.matches("[popover]") && t.showPopover) { if (t.matches(":popover-open")) t.hidePopover(); t.showPopover(); }
  clearTimeout(timer);
  timer = setTimeout(() => { t.hidden = true; if (t.showPopover) t.hidePopover(); }, ms);
}

export const button = (label, fn, cls = "", more = {}) => el("button", { type: "button", class: cls, onclick: fn, ...more }, label);

// sure asks once more before doing something that can't be undone.
export function sure(label, question, fn, cls = "text danger") {
  let armed = false, back;
  const b = button(label, () => {
    if (armed) { clearTimeout(back); fn(b); return; }
    armed = true;
    b.textContent = question;
    back = setTimeout(() => { armed = false; b.textContent = label; }, 5000);
  }, cls);
  return b;
}

// busy disables a button while its work runs, and says so if it fails.
export async function busy(b, text, fn) {
  const was = [...b.childNodes];
  b.disabled = true;
  b.replaceChildren(el("span", { class: "spin", "aria-hidden": "true" }), text);
  try { return await fn((t) => { b.lastChild.textContent = t; }); } catch (e) { console.warn(e); toast(`That didn't work: ${e.message}`, 8000); } finally { b.disabled = false; b.replaceChildren(...was); }
}

const ICONS = {
  plus: "M12 5v14M5 12h14", minus: "M5 12h14", pin: "M12 21c-4-5-6-8-6-11a6 6 0 0 1 12 0c0 3-2 6-6 11ZM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z", search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4", close: "M6 6l12 12M18 6L6 18", talk: "M4 5h16v11H10l-5 4v-4H4z", wand: "M5 19L15 9M14 4v3M19 9h3M17 5l2-2M19 13l1 1M10 4l1 1",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18", edit: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", mic: "M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM6 11a6 6 0 0 0 12 0M12 17v4", photo: "M4 7h4l2-2h4l2 2h4v12H4zM12 10a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z",
  play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", home: "M4 12a8 8 0 1 0 8-8M4 5v5h5", send: "M4 12l16-8-6 16-3-7z", stop: "M7 7h10v10H7z", link: "M9 15l6-6M8 11l-2 2a4 4 0 0 0 5 5l2-2M16 13l2-2a4 4 0 0 0-5-5l-2 2", chevron: "M7 10l5 5 5-5",
};
export function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "i"); s.setAttribute("aria-hidden", "true");
  p.setAttribute("d", ICONS[name]);
  s.append(p);
  return s;
}
