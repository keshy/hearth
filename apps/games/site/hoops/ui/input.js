// Keyboard, gamepad, touch and TV remote, all turned into the same buttons.
//
// Pads: left stick moves, A/X shoot, B/circle pass, Y/triangle changes hands and right
// trigger sprints. Without the ball the same buttons block, steal and change player.
// The remote's OK button is a contextual tap or a hold to shoot or jump.

const KEYS = {
  KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
  Space: "shoot", KeyK: "shoot", KeyJ: "pass", KeyE: "pass", KeyL: "cross", KeyF: "cross", KeyI: "steal", KeyQ: "steal", ShiftLeft: "sprint", ShiftRight: "sprint", KeyC: "change", Tab: "change", Enter: "ok",
};
const HOLD = 0.2;
const keyAction = (e) => KEYS[e.code] ?? KEYS[e.key];

export class Input {
  constructor(touchRoot) {
    this.keys = new Set(); this.touch = { x: 0, y: 0 }; this.taps = new Set(); this.once = new Set(); this.live = false; this.padReady = [false, false]; this.wasStart = false; this.root = touchRoot; this.okAt = 0;
    const tv = /SmartTV|Tizen|Web[O0]S|BRAVIA|AFT|CrKey/i.test(navigator.userAgent);
    this.localKind = tv ? "remote" : matchMedia("(pointer: coarse)").matches ? "touch" : "keys";
    this.kind = this.localKind;
    addEventListener("keydown", (e) => {
      const k = keyAction(e);
      if (e.repeat || !this.playing) return;
      if (["Escape", "KeyP", "BrowserBack", "GoBack"].includes(e.code) || ["Escape", "GoBack", "BrowserBack"].includes(e.key)) { e.preventDefault(); this.onPause?.(); return; }
      if (!k) return;
      const remote = k === "ok" || (this.localKind === "remote" && e.key.startsWith("Arrow"));
      e.preventDefault(); this.use(remote ? "remote" : "keys");
      if (k === "ok" && !this.keys.has(k)) { this.okAt = performance.now(); this.okHeld = false; }
      this.keys.add(k);
    });
    addEventListener("keyup", (e) => {
      const k = keyAction(e);
      if (!k || !this.keys.delete(k) || k !== "ok" || !this.playing || this.okHeld) return;
      this.once.add(performance.now() - this.okAt < HOLD * 1000 ? "okTap" : "shoot");
    });
    addEventListener("blur", () => this.keys.clear());
    this.bindTouch();
  }

  get playing() { return this.live; }
  set playing(on) {
    if (on && !this.live) this.padReady.fill(false);
    this.live = on;
  }

  use(kind) {
    if (kind !== "pad") this.localKind = kind;
    this.kind = kind;
  }

  kindFor(n, players) {
    if (players === 1) return this.kind;
    return n === 1 || this.pad(1) ? "pad" : this.localKind;
  }

  bindTouch() {
    const stick = this.root.querySelector(".stick"), knob = this.root.querySelector(".knob"), zone = this.root.querySelector(".stick-zone"); let id = null, from = null;
    const move = (e) => { const r = stick.offsetWidth * 0.42, dx = e.clientX - from.x, dy = e.clientY - from.y, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / r); this.touch.x = (dx / d) * k; this.touch.y = (-dy / d) * k; this.touch.far = d > r * 1.25; knob.style.transform = `translate(${(dx / d) * k * r}px, ${(dy / d) * k * r}px)`; };
    zone.addEventListener("pointerdown", (e) => { if (id !== null) return; e.preventDefault(); this.use("touch"); id = e.pointerId; zone.setPointerCapture(id); const b = zone.getBoundingClientRect(), h = stick.offsetWidth / 2; from = { x: Math.min(Math.max(e.clientX, b.left + h), b.right - h), y: Math.min(Math.max(e.clientY, b.top + h), b.bottom - h) }; stick.style.left = from.x - b.left + "px"; stick.style.top = from.y - b.top + "px"; stick.classList.add("on"); move(e); });
    zone.addEventListener("pointermove", (e) => { if (e.pointerId === id) move(e); });
    const end = (e) => { if (e.pointerId !== id) return; id = null; this.touch.x = this.touch.y = 0; this.touch.far = false; knob.style.transform = ""; stick.style.left = stick.style.top = ""; stick.classList.remove("on"); };
    zone.addEventListener("pointerup", end); zone.addEventListener("pointercancel", end); zone.addEventListener("lostpointercapture", end);
    for (const b of this.root.querySelectorAll("[data-do]")) {
      const off = () => { this.taps.delete(b.dataset.do); b.classList.remove("on"); };
      b.addEventListener("pointerdown", (e) => { e.preventDefault(); this.use("touch"); b.setPointerCapture(e.pointerId); this.taps.add(b.dataset.do); this.once.add(b.dataset.do); b.classList.add("on"); });
      b.addEventListener("pointerup", off); b.addEventListener("pointercancel", off); b.addEventListener("lostpointercapture", off); b.addEventListener("contextmenu", (e) => e.preventDefault());
    }
  }

  pad(n) {
    const p = [...(navigator.getGamepads?.() ?? [])].filter(Boolean)[n]; if (!p) return null;
    const on = (i) => !!p.buttons[i]?.pressed, dz = (v) => (Math.abs(v) < 0.18 ? 0 : v);
    return { x: dz(p.axes[0] ?? 0) + (on(15) - on(14)), y: -dz(p.axes[1] ?? 0) + (on(12) - on(13)), shoot: on(0), pass: on(1), steal: on(2), cross: on(3), sprint: on(7) || on(5) || on(6), change: on(4), start: on(9), any: p.buttons.some((b) => b.pressed) || Math.hypot(p.axes[0] ?? 0, p.axes[1] ?? 0) > 0.4 };
  }

  /** A Start press is counted once, even while the game is paused. */
  pressedStart(players) {
    const down = Boolean(this.pad(0)?.start || (players === 2 && this.pad(1)?.start));
    const pressed = down && !this.wasStart;
    this.wasStart = down;
    return pressed;
  }

  /** The buttons for player `n`. A single pad in a two-person game goes to player two. */
  read(n, players, toCourt) {
    const pads = [this.pad(0), this.pad(1)];
    const index = players === 2 && !pads[1] ? n - 1 : n;
    const own = pads[index], local = players === 1 || n === 0, k = (v) => local && this.keys.has(v), t = (v) => local && this.taps.has(v);
    // A button still down from the menu isn't a shot.
    if (own && !this.padReady[index]) {
      this.padReady[index] = !own.shoot && !own.pass;
      own.shoot = own.pass = false;
    }
    if (own?.any) this.use("pad");
    let x = own?.x ?? 0, y = own?.y ?? 0;
    if (local) { x += k("right") - k("left") + this.touch.x; y += k("up") - k("down") + this.touch.y; }
    const size = Math.hypot(x, y); if (size > 1) { x /= size; y /= size; }
    const one = (v) => local && this.once.has(v), ok = k("ok") && performance.now() - this.okAt > HOLD * 1000, act = k("shoot") || t("shoot") || ok || !!own?.shoot;
    if (ok) this.okHeld = true;
    return { ...toCourt(x, y), shoot: act || one("shoot"), pass: k("pass") || t("pass") || one("pass") || !!own?.pass, okTap: one("okTap"), steal: k("steal") || !!own?.steal, cross: k("cross") || t("cross") || one("cross") || !!own?.cross, sprint: k("sprint") || t("sprint") || !!(local && this.touch.far) || !!own?.sprint, change: k("change") || t("change") || one("change") || !!own?.change };
  }

  /** Call once the step has seen the quick taps. */
  spent() { this.once.clear(); }
}
