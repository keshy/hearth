// Playing with your thumbs. The left half of the screen is a stick that
// appears where you touch it (a small push walks quietly, all the way runs);
// dragging anywhere else looks around, and so does dragging on a fire
// button, so you can shoot and track someone with one thumb. Everything goes
// into the same commands a keyboard and mouse make.

import { WEAPONS } from "./data/weapons.js";

const $ = (s) => document.querySelector(s);
const REACH = 58; // pixels from the middle of the stick to a full run
const SHORT = { he: "HE", flash: "Flash", smoke: "Smoke", knife: "Knife", c4: "Bomb" };

export class Touch {
  constructor(input, hooks) {
    this.input = input;
    this.hooks = hooks;
    this.root = $("#touch");
    this.fingers = new Map();
    this.strip = "";
    const r = this.root;
    r.addEventListener("pointerdown", (e) => this.down(e));
    r.addEventListener("pointermove", (e) => this.moved(e));
    for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) r.addEventListener(t, (e) => this.up(e));
    // iPads zoom and select text on their own ideas of a tap.
    for (const t of ["touchstart", "touchmove", "gesturestart", "dblclick", "contextmenu"]) r.addEventListener(t, (e) => e.preventDefault(), { passive: false });
    // The way in: the first finger anywhere turns touch on, a mouse off.
    addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") input.setTouch(true);
      else if (e.pointerType === "mouse") input.setTouch(false);
    }, true);
    input.on("lock", (on) => { if (!on) this.letGo(); });
  }

  // letGo forgets every finger, for when a menu comes up under them.
  letGo() {
    this.fingers.clear();
    this.input.stick = [0, 0];
    this.input.touchHeld.clear();
    this.input.touchBusy = false;
    for (const b of this.root.querySelectorAll(".down")) b.classList.remove("down");
    $("#tstick").classList.remove("on");
  }

  down(e) {
    if (e.pointerType === "mouse" && !this.input.touch) return;
    e.preventDefault();
    const b = e.target.closest("[data-do]");
    try { this.root.setPointerCapture(e.pointerId); } catch { /* already gone */ }
    const f = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, at: performance.now(), kind: "look" };
    this.fingers.set(e.pointerId, f);
    if (b) {
      f.kind = "button";
      f.b = b;
      f.what = b.dataset.do;
      b.classList.add("down");
      this.press(f);
    } else if (e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.25 && this.alive && ![...this.fingers.values()].some((o) => o.kind === "stick")) {
      f.kind = "stick";
      const s = $("#tstick");
      s.style.left = `${e.clientX}px`;
      s.style.top = `${e.clientY}px`;
      s.classList.add("on");
      this.stick(f);
    }
    this.busy();
  }

  moved(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX;
    f.y = e.clientY;
    if (f.kind === "stick") this.stick(f);
    else if (f.kind === "look" || f.what === "fire" || f.what === "aim") this.input.turn(dx, dy);
  }

  up(e) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    this.fingers.delete(e.pointerId);
    if (f.kind === "stick") {
      this.input.stick = [0, 0];
      $("#tstick").classList.remove("on");
    } else if (f.kind === "button") {
      f.b.classList.remove("down");
      clearTimeout(f.hold);
      // Two fire buttons: let go only when neither's held.
      if (![...this.fingers.values()].some((o) => o.what === f.what)) this.input.touchHeld.delete(f.what);
      if (f.what === "slot" && !f.held) this.input.pickSlot(Number(f.b.dataset.slot));
    } else if (performance.now() - f.at < 250 && Math.hypot(f.x - f.x0, f.y - f.y0) < 12) this.input.emit("mouse", 0); // a tap: the next teammate, once you're out
    this.busy();
  }

  // busy: are you aiming? Aim assist only helps while you are.
  busy() {
    this.input.touchBusy = [...this.fingers.values()].some((f) => f.kind !== "stick" && (f.kind === "look" || f.what === "fire" || f.what === "aim"));
  }

  stick(f) {
    let x = f.x - f.x0, y = f.y - f.y0;
    const l = Math.hypot(x, y);
    // Past the edge the whole stick follows your thumb.
    if (l > REACH * 1.5) {
      f.x0 += (x / l) * (l - REACH * 1.5);
      f.y0 += (y / l) * (l - REACH * 1.5);
      $("#tstick").style.left = `${f.x0}px`;
      $("#tstick").style.top = `${f.y0}px`;
    }
    const k = Math.min(1, l / REACH);
    const push = k < 0.15 ? 0 : k > 0.8 ? 1 : 0.5; // still, walking quietly, or running
    x = l ? x / l : 0;
    y = l ? y / l : 0;
    this.input.stick = [x * push, -y * push];
    $("#tknob").style.transform = `translate(${x * k * REACH}px, ${y * k * REACH}px)`;
  }

  press(f) {
    const { input, hooks } = this;
    const w = f.what;
    if (w === "duck") {
      this.ducked = !this.ducked;
      f.b.classList.toggle("on", this.ducked);
      if (this.ducked) input.touchDuck = true;
      else input.touchDuck = false;
    } else if (w === "slot") {
      // Holding a gun's button drops it for a teammate.
      f.hold = setTimeout(() => { f.held = true; input.pickSlot(Number(f.b.dataset.slot)); setTimeout(() => input.tap("drop"), 60); }, 700);
    } else if (["fire", "aim", "jump", "reload", "use"].includes(w)) {
      input.touchHeld.add(w);
      input.tap(w); // a quick tap still lasts a tick
      if (w === "jump" && this.ducked) this.standUp();
    } else hooks[w]?.();
  }

  standUp() {
    this.ducked = false;
    this.input.touchDuck = false;
    $('#touch [data-do="duck"]').classList.remove("on");
  }

  // update shows the buttons that make sense just now.
  update({ self, canUse, canShop }) {
    const alive = !!self?.a;
    if (this.alive && !alive) { this.standUp(); this.letGo(); }
    this.alive = alive;
    this.root.classList.toggle("out", !alive);
    const show = (what, on) => { const b = $(`#touch [data-do="${what}"]`); if (b.hidden === !!on) b.hidden = !on; };
    show("use", alive && canUse);
    show("buy", alive && canShop);
    show("view", !alive);
    if (!alive) return;
    const w = WEAPONS[self.ac === 4 ? self.sl?.[4]?.[0] : self.sl?.[self.ac]?.id];
    show("aim", !!w && (!!w.scope || w.kind === "knife" || w.kind === "grenade"));
    show("reload", !!w?.mag);
    const slot = self.sl?.[self.ac];
    $('#touch [data-do="reload"]').classList.toggle("urge", !!w?.mag && slot.ammo <= w.mag * 0.25 && slot.reserve > 0 && !self.rl);
    // What you're carrying.
    const have = [1, 2, 3, 4, 5].filter((k) => { const s = self.sl?.[k]; return s && (!Array.isArray(s) || s.length); });
    const label = (k) => { const id = k === 4 ? self.sl[4][0] : self.sl[k].id; return (SHORT[id] || WEAPONS[id]?.name || id) + (k === 4 && self.sl[4].length > 1 ? ` ×${self.sl[4].length}` : ""); };
    const now = have.map((k) => `${k}${label(k)}${k === self.ac ? "*" : ""}`).join();
    if (now === this.strip) return;
    this.strip = now;
    const box = $("#tslots");
    box.replaceChildren(...have.map((k) => {
      const b = document.createElement("button");
      b.dataset.do = "slot";
      b.dataset.slot = k;
      b.className = k === self.ac ? "on" : "";
      b.textContent = label(k);
      return b;
    }));
  }
}

// assist nudges your aim toward an enemy you can see and are nearly on: it
// closes part of the gap each second and no more, so you still do the aiming.
// Returns how much to slow your own turning by while you're on them.
export function assist(input, dt, { eye, foes, clear, zoom }) {
  if (!input.touch || !input.aimAssist) return 1;
  const cone = 0.12 * Math.max(0.35, zoom); // radians, about 7 degrees
  let best = null;
  for (const f of foes) {
    const dx = f.pos[0] - eye[0], dz = f.pos[2] - eye[2];
    const flat = Math.hypot(dx, dz);
    if (flat > 60 || flat < 0.5) continue;
    const yaw = Math.atan2(-dx, -dz);
    const pitch = Math.atan2(f.pos[1] + f.chest - eye[1], flat);
    const y = Math.atan2(Math.sin(yaw - input.yaw), Math.cos(yaw - input.yaw));
    const p = pitch - input.pitch;
    const off = Math.hypot(y, p);
    // Up close a body is wider than the cone.
    const reach = Math.max(cone, Math.min(0.5, 0.45 / flat));
    if (off < reach && (!best || off < best.off) && clear([f.pos[0], f.pos[1] + f.chest, f.pos[2]])) best = { off, y, p, reach };
  }
  if (!best) return 1;
  if (input.touchBusy) {
    const k = 1 - Math.exp(-dt * 2.5);
    input.yaw += best.y * k;
    input.pitch += best.p * k * 0.7;
  }
  return 0.55;
}
