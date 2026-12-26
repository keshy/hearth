// Keyboard and mouse, Counter-Strike's layout: WASD to move, mouse to aim,
// Space jump, Ctrl crouch, Shift walk, R reload, E use, G drop, 1-5 and the
// wheel to switch, Q last weapon, B buy, Tab scores. Each 1/64 s tick turns
// what's held into one command.

const SENS_KEY = "strike.sens";
const TOUCH_SENS_KEY = "strike.touchSens";
const ASSIST_KEY = "strike.assist";

export class Input {
  constructor(el) {
    this.el = el;
    this.keys = new Set();
    this.mouse = { left: false, right: false };
    this.yaw = 0;
    this.pitch = 0;
    this.seq = 0;
    this.slotN = 0;
    this.slot = 0;
    this.buyN = 0;
    this.buy = null;
    this.sens = Number(localStorage.getItem(SENS_KEY)) || 1.0;
    this.enabled = true;
    this.handlers = {};
    this.lookDelta = [0, 0];
    this.zoomFactor = 1;
    // Thumbs instead (touch.js): on once a finger touches the screen.
    this.touch = false;
    this.playing = false; // stands in for the mouse being captured
    this.touchSens = Number(localStorage.getItem(TOUCH_SENS_KEY)) || 1.0;
    this.aimAssist = localStorage.getItem(ASSIST_KEY) !== "off";
    this.stick = [0, 0]; // right, forward
    this.touchHeld = new Set();
    this.touchDuck = false;
    this.touchBusy = false;
    this.taps = new Set();
    this.drag = 1;
    window.addEventListener("keydown", (e) => this.key(e, true));
    window.addEventListener("keyup", (e) => this.key(e, false));
    window.addEventListener("blur", () => { this.keys.clear(); this.mouse.left = this.mouse.right = false; });
    document.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      // 0.022 degrees per count at sensitivity 1, like CS.
      const k = 0.022 * (Math.PI / 180) * this.sens * 2.2 * this.zoomFactor;
      this.yaw -= e.movementX * k;
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - e.movementY * k));
      this.lookDelta[0] += e.movementX;
      this.lookDelta[1] += e.movementY;
    });
    el.addEventListener("mousedown", (e) => {
      if (!this.locked) return;
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
      this.emit("mouse", e.button);
    });
    window.addEventListener("mouseup", (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("wheel", (e) => {
      if (!this.locked) return;
      this.emit("wheel", Math.sign(e.deltaY));
    }, { passive: true });
    document.addEventListener("pointerlockchange", () => {
      this.emit("lock", this.locked);
      if (!this.locked) { this.keys.clear(); this.mouse.left = this.mouse.right = false; }
    });
  }

  get locked() { return this.touch ? this.playing : document.pointerLockElement === this.el; }

  setTouch(on) {
    if (this.touch === on) return;
    const was = this.locked;
    if (on && document.pointerLockElement) document.exitPointerLock();
    this.touch = on;
    this.playing = on && was;
    document.body.classList.toggle("touch", on);
    this.emit("touch", on);
  }

  // tap holds a button down for one command, however short the touch.
  tap(what) { this.taps.add(what); }

  // turn looks around by a finger's drag in pixels.
  turn(dx, dy) {
    if (!this.locked) return;
    const k = 0.0052 * this.touchSens * this.zoomFactor * this.drag;
    this.yaw -= dx * k;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * k * 0.85));
    this.lookDelta[0] += dx;
    this.lookDelta[1] += dy;
  }

  setAssist(on) {
    this.aimAssist = on;
    localStorage.setItem(ASSIST_KEY, on ? "on" : "off");
  }

  unlock() {
    if (!this.touch) return document.exitPointerLock();
    if (!this.playing) return;
    this.playing = false;
    this.emit("lock", false);
  }

  lock() {
    if (this.locked) return;
    if (this.touch) {
      this.playing = true;
      this.emit("lock", true);
      return;
    }
    const p = this.el.requestPointerLock?.({ unadjustedMovement: true });
    p?.catch?.(() => this.el.requestPointerLock?.());
  }

  setSens(v) {
    if (this.touch) this.touchSens = v;
    else this.sens = v;
    localStorage.setItem(this.touch ? TOUCH_SENS_KEY : SENS_KEY, String(v));
  }

  on(name, fn) { (this.handlers[name] ||= []).push(fn); }
  emit(name, v) { for (const fn of this.handlers[name] || []) fn(v); }

  key(e, down) {
    if (e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") return;
    const k = e.code;
    if (["Tab", "Space", "ControlLeft", "ControlRight", "KeyW", "KeyA", "KeyS", "KeyD"].includes(k) && (this.locked || k === "Tab")) e.preventDefault();
    if (down) {
      if (this.keys.has(k)) return;
      this.keys.add(k);
      this.emit("key", k);
    } else {
      this.keys.delete(k);
      this.emit("keyup", k);
    }
  }

  pickSlot(s) {
    this.slotN++;
    this.slot = `${s}:${this.slotN}`;
  }

  buyItem(id) {
    this.buyN++;
    this.buy = `${id}:${this.buyN}`;
  }

  held(...codes) { return codes.some((c) => this.keys.has(c)); }

  cmd() {
    const on = this.enabled && this.locked;
    const k = (...c) => on && this.held(...c);
    const t = (what) => on && (this.touchHeld.has(what) || this.taps.has(what));
    const c = {
      seq: ++this.seq,
      fwd: (k("KeyW") ? 1 : 0) - (k("KeyS") ? 1 : 0) + (on ? this.stick[1] : 0),
      side: (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0) + (on ? this.stick[0] : 0),
      yaw: this.yaw,
      pitch: this.pitch,
      jump: k("Space") || t("jump"),
      duck: k("ControlLeft", "ControlRight", "KeyC") || (on && this.touchDuck),
      walk: k("ShiftLeft", "ShiftRight"),
      fire: (on && this.mouse.left) || t("fire"),
      alt: (on && this.mouse.right) || t("aim"),
      reload: k("KeyR") || t("reload"),
      use: k("KeyE") || t("use"),
      drop: k("KeyG") || t("drop"),
      slot: this.slot,
      buy: this.buy,
      view: 0,
    };
    this.taps.clear();
    return c;
  }

  takeLook() {
    const d = this.lookDelta;
    this.lookDelta = [0, 0];
    return d;
  }
}
