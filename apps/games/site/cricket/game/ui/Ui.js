// DOM building blocks for the menus: the web replacement for the IMGUI helpers in Ui.cs. Screens are
// rebuilt from state whenever something changes, so every control takes its value and an onChange.

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k === "style" && typeof v === "object") {
      for (const [p, x] of Object.entries(v)) {
        if (p.startsWith("--")) n.style.setProperty(p, x);
        else n.style[p] = x;
      }
    }
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "value") n.value = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c.nodeType ? c : String(c));
  return n;
}

let uid = 0;
const nextId = (p) => `${p}-${++uid}`;

export const Ui = {
  /** Called on every button press (the menu click sound). */
  onClick: null,

  click() { Ui.onClick?.(); },

  /** A themed button. kind: "primary" | "ghost" | "danger" | undefined. */
  btn(label, onClick, { kind, disabled, title, cls, wide } = {}) {
    return el("button", {
      type: "button",
      class: ["btn", kind && `btn-${kind}`, wide && "btn-wide", cls].filter(Boolean).join(" "),
      disabled: !!disabled,
      title,
      onclick: (e) => { Ui.click(); onClick?.(e); },
    }, label);
  },

  /** Full screen wrapper with a title bar. size: "narrow" | "wide". */
  screen({ title, kicker, size = "narrow", body, footer, onBack, cls }) {
    const panel = el("section", { class: `panel panel-${size} ${cls || ""}`, role: "dialog", "aria-label": title },
      el("header", { class: "panel-head" },
        kicker ? el("div", { class: "kicker", text: kicker }) : null,
        el("h1", { class: "panel-title", text: title })),
      el("div", { class: "panel-body" }, body),
      footer ? el("footer", { class: "panel-foot" }, footer) : null);
    if (onBack) panel.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); Ui.click(); onBack(); }
    });
    return el("div", { class: "screen" }, panel);
  },

  /** A labelled form row. */
  row(label, control, hint) {
    const id = control.id || nextId("f");
    if (!control.id && /^(SELECT|INPUT)$/.test(control.tagName)) control.id = id;
    return el("div", { class: "row" },
      el(/^(SELECT|INPUT)$/.test(control.tagName) ? "label" : "div", { class: "row-label", for: control.tagName ? control.id : null }, label),
      el("div", { class: "row-control" }, control, hint ? el("div", { class: "hint", text: hint }) : null));
  },

  /**
   * Ui.Cycle: choose one of options (strings or { label, chip }). Short lists render as a segmented
   * control (arrow keys move the choice); long ones as a native select with ◀ ▶ steppers.
   */
  choice(label, value, options, onChange, { hint, forceSelect } = {}) {
    const opts = options.map((o) => (typeof o === "string" ? { label: o } : o));
    const v = Math.max(0, Math.min(opts.length - 1, value | 0));
    const total = opts.reduce((n, o) => n + o.label.length, 0);
    const set = (i) => { if (i !== v) { Ui.click(); onChange((i + opts.length) % opts.length); } };
    let control;
    if (!forceSelect && opts.length <= 4 && total <= 44) {
      control = el("div", { class: "seg", role: "radiogroup", "aria-label": label },
        opts.map((o, i) => el("button", {
          type: "button", role: "radio", class: "seg-btn" + (i === v ? " on" : ""),
          "aria-checked": i === v ? "true" : "false", tabindex: i === v ? "0" : "-1",
          onclick: () => set(i),
          onkeydown: (e) => {
            const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            Ui._refocus = { label, index: (v + d + opts.length) % opts.length };
            set(v + d);
          },
        }, o.chip ? Ui.chip(o.chip) : null, o.label)));
    } else {
      const sel = el("select", {
        class: "select", "aria-label": label,
        onchange: (e) => { Ui._refocus = { label, select: true }; set(+e.target.value); },
      }, opts.map((o, i) => el("option", { value: String(i), selected: i === v }, o.label)));
      control = el("div", { class: "stepper" },
        el("button", { type: "button", class: "step", "aria-label": `Previous ${label}`, onclick: () => set(v - 1) }, "◀"),
        opts[v].chip ? Ui.chip(opts[v].chip, "chip-lg") : null,
        sel,
        el("button", { type: "button", class: "step", "aria-label": `Next ${label}`, onclick: () => set(v + 1) }, "▶"));
    }
    control.dataset.label = label;
    return Ui.row(label, control, hint);
  },

  toggle(label, value, onChange, hint) {
    const b = el("button", {
      type: "button", role: "switch", class: "switch" + (value ? " on" : ""), "aria-checked": value ? "true" : "false",
      "aria-label": label,
      onclick: () => { Ui.click(); onChange(!value); },
    }, el("span", { class: "knob" }), el("span", { class: "switch-text", text: value ? "On" : "Off" }));
    b.dataset.label = label;
    return Ui.row(label, b, hint);
  },

  /** Ui.Slider. format(v) renders the readout. */
  slider(label, value, min, max, onChange, { step = 0.01, format = (v) => v.toFixed(2), hint } = {}) {
    const out = el("output", { class: "slider-val", text: format(value) });
    const input = el("input", {
      type: "range", class: "range", min, max, step, value: String(value), "aria-label": label,
      oninput: (e) => { out.textContent = format(+e.target.value); },
      onchange: (e) => onChange(+e.target.value),
    });
    input.style.setProperty("--fill", `${((value - min) / (max - min)) * 100}%`);
    input.addEventListener("input", () => input.style.setProperty("--fill", `${((+input.value - min) / (max - min)) * 100}%`));
    const wrap = el("div", { class: "slider" }, input, out);
    wrap.dataset.label = label;
    return Ui.row(label, wrap, hint);
  },

  text(label, value, onChange, { maxLength = 24, placeholder } = {}) {
    const input = el("input", {
      type: "text", class: "field", value: value ?? "", maxlength: String(maxLength), placeholder, spellcheck: "false",
      autocomplete: "off",
      oninput: (e) => onChange(e.target.value),
    });
    return Ui.row(label, input);
  },

  /** A small team colour swatch: { primary, secondary }. */
  chip(c, cls = "") {
    return el("span", {
      class: `chip ${cls}`, "aria-hidden": "true",
      style: { "--c1": c.primary || "#888", "--c2": c.secondary || c.primary || "#888" },
    });
  },

  teamChip(team) {
    const k = team?.kits?.limited;
    return Ui.chip({ primary: k?.primary, secondary: k?.secondary });
  },

  /** Inline yes/no confirmation that replaces a button (no window.confirm). */
  confirmButton(label, question, onYes, opts = {}) {
    const holder = el("span", { class: "confirm-holder" });
    const show = () => {
      holder.replaceChildren(el("span", { class: "confirm", role: "group", "aria-label": question },
        el("span", { class: "confirm-q", text: question }),
        Ui.btn("Yes", () => onYes(), { kind: "danger" }),
        Ui.btn("No", () => reset(), { kind: "ghost" })));
      holder.querySelector(".btn-danger")?.focus();
    };
    const reset = () => holder.replaceChildren(Ui.btn(label, show, opts));
    reset();
    return holder;
  },

  /** Transient message at the bottom of the screen. */
  toast(msg, bad = false) {
    const t = el("div", { class: "c-toast" + (bad ? " bad" : ""), role: "status", text: msg });
    document.body.append(t);
    requestAnimationFrame(() => t.classList.add("in"));
    setTimeout(() => t.classList.remove("in"), 2600);
    setTimeout(() => t.remove(), 3100);
  },

  /** Persistent small notice (e.g. saved data could not be read). */
  notice(msg) {
    let box = document.getElementById("c-notices");
    if (!box) document.body.append((box = el("div", { id: "c-notices", class: "c-notices", "aria-live": "polite" })));
    const n = el("div", { class: "c-notice" }, el("span", { text: msg }),
      el("button", { type: "button", class: "c-notice-x", "aria-label": "Dismiss", onclick: () => n.remove() }, "×"));
    box.append(n);
    setTimeout(() => n.remove(), 12000);
  },

  /** Restores focus to the control that triggered a re-render (by its data-label). */
  restoreFocus(root) {
    const r = Ui._refocus;
    Ui._refocus = null;
    if (!r) return false;
    const box = root.querySelector(`[data-label="${CSS.escape(r.label)}"]`);
    if (!box) return false;
    const target = r.select ? box.querySelector("select") : box.querySelectorAll(".seg-btn")[r.index];
    target?.focus();
    return !!target;
  },
};

export function bowlerTypeName(t) {
  return ["Part-time", "Fast", "Fast-medium", "Medium", "Off-spin", "Left-arm orthodox", "Leg-spin", "Left-arm wrist spin"][t] ?? "Part-time";
}

export function download(filename, text, type = "application/json") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = el("a", { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function pickFile(accept = ".json,application/json") {
  return new Promise((resolve) => {
    const input = el("input", { type: "file", accept, style: { display: "none" } });
    input.addEventListener("change", () => {
      const f = input.files?.[0];
      input.remove();
      if (!f) return resolve(null);
      f.text().then((text) => resolve({ name: f.name, text }), () => resolve(null));
    });
    document.body.append(input);
    input.click();
  });
}
