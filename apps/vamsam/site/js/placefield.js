// One box for a city: type a few letters and pick it. A place too small for
// the list is looked up by name.
import { el } from "./dom.js";
import { placeText } from "./home.js";
import { asHome, cities, search } from "./places.js";
import { locate } from "./ask.js";

// placeField returns {node, value()}. value resolves to a home, null if the
// box is empty, or throws if the place can't be found. onPick hears of a pick.
export function placeField({ home = null, label = "City", onPick = () => {} } = {}) {
  const id = `places-${Math.random().toString(36).slice(2, 8)}`;
  let now = home, at = -1, shown = [];
  const list = el("div", { class: "places", id, role: "listbox", hidden: true });
  const input = el("input", { value: placeText(home), maxlength: 120, autocomplete: "off", autocapitalize: "words", placeholder: "City, country", "aria-label": label, role: "combobox", "aria-expanded": "false", "aria-controls": id, "aria-autocomplete": "list",
    onfocus: () => cities(), oninput: () => { now = null; fill(); }, onblur: () => setTimeout(hide, 150),
    onkeydown: (e) => {
      if (list.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + shown.length) % shown.length; mark(); }
      if (e.key === "Enter" && shown.length) { e.preventDefault(); pick(shown[Math.max(0, at)]); }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); }
    } });
  const hide = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); };
  const mark = () => [...list.children].forEach((o, i) => o.setAttribute("aria-selected", String(i === at)));
  function pick(c) { now = asHome(c); input.value = placeText(now); hide(); onPick(now); }
  async function fill() {
    const q = input.value, b = await cities();
    if (q !== input.value) return;
    shown = search(b, q);
    at = -1;
    list.replaceChildren(...shown.map((c) => el("button", { type: "button", role: "option", tabindex: -1, onpointerdown: (e) => e.preventDefault(), onclick: () => pick(c) }, el("b", { text: c.city }), el("small", { text: [c.region, placeText({ country: c.country })].filter(Boolean).join(", ") }))));
    list.hidden = !shown.length;
    input.setAttribute("aria-expanded", String(!list.hidden));
  }
  async function value() {
    const text = input.value.trim();
    if (!text) return null;
    if (now) return now;
    const b = await cities(), [first] = search(b, text, 1);
    // Only when it's plainly that city, not one that merely begins the same.
    if (first && first.key === search(b, first.city, 1)[0]?.key && text.split(",")[0].trim().length >= first.city.length - 2) return asHome(first);
    return locate(text);
  }
  return { node: el("div", { class: "place-field" }, input, list), input, value };
}
