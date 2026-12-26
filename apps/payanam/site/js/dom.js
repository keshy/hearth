// Small helpers for building the page. Text always goes in as text, never as
// HTML, so nothing the model or a note says can become markup.

export const $ = (id) => document.getElementById(id);

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "value") n.value = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) n.append(kid instanceof Node ? kid : String(kid));
  return n;
}

let timer;
export function toast(msg, ms = 4000) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { t.hidden = true; }, ms);
}

// sureButton asks once more before doing something that can't be undone.
export function sureButton(label, sure, fn) {
  let armed = false, back;
  const b = el("button", { type: "button", class: "danger small", text: label, onclick: () => {
    if (armed) { clearTimeout(back); fn(); return; }
    armed = true;
    b.textContent = sure;
    back = setTimeout(() => { armed = false; b.textContent = label; }, 4000);
  } });
  return b;
}

// busy disables a button while its work runs, and says so if it fails.
export async function busy(button, text, fn) {
  const was = button.textContent;
  button.disabled = true;
  button.textContent = text;
  try {
    return await fn();
  } catch (e) {
    toast(`That didn't work: ${e.message}`, 7000);
  } finally {
    button.disabled = false;
    button.textContent = was;
  }
}

const utc = (d, opt) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", ...opt });
export const MONTHS = Array.from({ length: 12 }, (_, i) => utc(`2027-${String(i + 1).padStart(2, "0")}-01`, { month: "short" }));
export const niceDay = (d) => utc(d, { month: "short", day: "numeric", year: "numeric" });
export function niceRange(a, b) {
  if (a === b) return niceDay(a);
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${utc(a, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} to ${utc(b, { month: "short", day: "numeric", year: "numeric" })}`;
}
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
