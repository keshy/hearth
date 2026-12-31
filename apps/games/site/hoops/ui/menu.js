// Moves around the menus with arrow keys, a TV remote or a gamepad.
import { keyboardCode } from "./keyboard.js";

const FIELDS = "button, a[href], select, input, [tabindex='0']";

export function feedbackOwnsFocus() {
  const host = document.activeElement;
  return host?.hasAttribute("data-hearth-feedback") && !!host.shadowRoot?.activeElement?.closest("dialog[open]");
}

/** The nearest control from `now` in one direction: close along the way, and not far off to the side. */
export function nearest(now, all, dx, dy) {
  let best = null, least = Infinity;
  for (const b of all) {
    if (b === now) continue;
    // Gaps between edges, so a wide button counts as near everything under it.
    const along = dx ? (dx > 0 ? b.left - now.right : now.left - b.right) : dy > 0 ? b.top - now.bottom : now.top - b.bottom;
    const aside = dx ? Math.max(0, b.top - now.bottom, now.top - b.bottom) : Math.max(0, b.left - now.right, now.left - b.right);
    if (along < -4 || (dx && aside > 0)) continue;
    const centre = dx ? Math.abs(b.top + b.bottom - now.top - now.bottom) : Math.abs(b.left + b.right - now.left - now.right);
    const cost = Math.max(0, along) + aside * 2.5 + centre * 0.05;
    if (cost < least) { least = cost; best = b; }
  }
  return best;
}

export class Menu {
  constructor(root, input) {
    this.root = root; this.input = input; this.held = {}; this.next = 0;
    addEventListener("keydown", (e) => {
      if (e.defaultPrevented || input.playing || !root.childElementCount || feedbackOwnsFocus()) return;
      const way = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
      if (way) { if (this.move(...way)) e.preventDefault(); }
      else if (!e.repeat) {
        const back = ["Escape", "GoBack", "BrowserBack"].includes(e.key);
        const resume = !e.altKey && !e.ctrlKey && !e.metaKey && root.querySelector("button[data-menu-back]") && input.keyAction(keyboardCode(e)) === "pause";
        if ((back || resume) && this.back()) e.preventDefault();
      }
    });
    addEventListener("pointerdown", () => document.body.classList.remove("nav"));
  }

  move(dx, dy) {
    const at = document.activeElement, inside = this.root.contains(at) && at !== this.root;
    if (dx && inside && at.tagName === "INPUT") return at.type === "range" && this.nudge(at, dx);
    if (dx && inside && at.tagName === "SELECT" && !this.sideways(at, dx)) { at.selectedIndex = (at.selectedIndex + dx + at.length) % at.length; at.dispatchEvent(new Event("change", { bubbles: true })); return true; }
    const all = [...this.root.querySelectorAll(FIELDS)].filter((n) => n.offsetParent && !n.disabled), boxes = all.map((n) => { const { left, right, top, bottom } = n.getBoundingClientRect(); return { left, right, top, bottom, n }; });
    const to = inside ? nearest(boxes.find((b) => b.n === at) ?? boxes[0], boxes, dx, dy) : boxes[0];
    document.body.classList.add("nav"); if (!to) return true;
    to.n.focus({ preventScroll: true }); to.n.scrollIntoView({ block: "nearest" }); return true;
  }

  /** Left and right change a list's choice, unless there's a button right beside it. */
  sideways(at) { return !!at.closest(".pick"); }
  nudge(at, d) { at.value = +at.value + d * (at.max - at.min > 10 ? 1 : 0.05); at.dispatchEvent(new Event("input", { bubbles: true })); return true; }
  back() { const b = this.root.querySelector("button.back, button[data-menu-back]"); b?.click(); return !!b; }

  /** Reads the first gamepad. Called every frame. */
  poll(now) {
    const p = this.input.pad(0); if (!p || this.input.playing || !this.root.childElementCount || feedbackOwnsFocus()) { this.held = { a: true, b: true }; return; }
    const dx = Math.abs(p.x) > 0.6 ? Math.sign(p.x) : 0, dy = !dx && Math.abs(p.y) > 0.6 ? -Math.sign(p.y) : 0;
    if (!dx && !dy) this.next = 0; else if (now > this.next) { this.move(dx, dy); this.next = now + (this.next ? 130 : 340); }
    if (p.shoot && !this.held.a) document.activeElement?.click?.(); if (p.pass && !this.held.b) this.back();
    this.held = { a: p.shoot, b: p.pass };
  }
}
