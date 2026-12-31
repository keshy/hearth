// Keyboard, gamepad and touch, all turned into the same few numbers.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ease = (value) => {
  const t = clamp(value, 0, 1);
  return t * t * (3 - 2 * t);
};
const KEYS = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "gas", KeyW: "gas", ArrowDown: "brake", KeyS: "brake", Space: "hand",
  KeyE: "up", KeyX: "up", KeyQ: "down", KeyZ: "down", KeyG: "direction", KeyC: "cam", KeyV: "cam", KeyR: "reset", KeyB: "back", KeyH: "horn", KeyL: "lights", KeyM: "music", KeyP: "pause", Tab: "board",
};
const PAD_ACTIONS = { 0: "up", 2: "down", 3: "cam", 8: "reset", 5: "up", 4: "down", 12: "cam", 10: "horn", 13: "lights", 14: "direction" };
const FULL_THRUST = { easy: 3.6, sport: 5.25 }; // m/s² before driving help softens the extra thrust

export class Input {
  constructor(root, settings) {
    this.root = root; this.set = settings; this.k = {}; this.steer = 0; this.gas = 0; this.brake = 0; this.on = {}; this.pads = {}; this.touch = { steer: 0, gas: 0, brake: 0, hand: 0 }; this.active = false; this.kind = matchMedia("(pointer: coarse)").matches ? "touch" : "keys";
    addEventListener("keydown", (e) => {
      if (!this.active || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.code === "Space" && e.target.tagName === "BUTTON") return;
      const a = KEYS[e.code]; if (!a) return; e.preventDefault(); this.use("keys"); if (!e.repeat) { this.k[a] = 1; this.fire(a); }
    });
    addEventListener("keyup", (e) => { const a = KEYS[e.code]; if (a) this.k[a] = 0; });
    addEventListener("blur", () => { this.k = {}; this.gas = this.touch.gas = 0; });
    this.buildTouch();
  }

  fire(a) { this.on[a]?.(); }
  get fullAssist() { return (this.set.assist ?? "easy") === "easy"; }
  use(kind) {
    if (this.kind === kind) return;
    this.kind = kind;
    this.pad.hidden = !(this.active && kind === "touch");
  }
  resetSteering() { this.steerRequest = this.steer = this.turnDir = this.turnHeld = 0; }
  show(v) {
    this.active = v;
    this.k = {};
    this.gas = this.brake = 0;
    this.resetSteering();
    Object.assign(this.touch, { steer: 0, gas: 0, brake: 0, hand: 0 });
    this.pad.hidden = !(v && this.kind === "touch");
  }

  buildTouch() {
    const p = (this.pad = document.createElement("div")); p.className = "touch"; p.hidden = true;
    p.innerHTML = `<div class="t-steer" aria-label="Steer"><i></i></div><div class="t-ped"><button class="t-hand" aria-label="Handbrake">Drift</button><button class="t-brake" aria-label="Brake">Brake</button><button class="t-gas" aria-label="Accelerate">Go</button></div><div class="t-top"><button data-a="cam">View</button><button data-a="reset">Reset</button><button data-a="pause">Pause</button></div>`;
    this.root.append(p);
    const st = p.querySelector(".t-steer"), kn = st.querySelector("i"); let id = null, x0 = 0;
    const move = (e) => { const w = st.clientWidth * 0.36, v = clamp((e.clientX - x0) / w, -1, 1); this.touch.steer = Math.sign(v) * Math.abs(v) ** 1.35; kn.style.transform = `translateX(${v * w}px)`; };
    st.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      st.setPointerCapture(id);
      const r = st.getBoundingClientRect();
      // Full assist starts at the thumb, so putting a finger down cannot steer.
      x0 = this.fullAssist ? e.clientX : clamp(e.clientX, r.left + r.width * 0.36, r.right - r.width * 0.36);
      move(e);
      e.preventDefault();
    });
    st.addEventListener("pointermove", (e) => { if (e.pointerId === id) move(e); });
    for (const n of ["pointerup", "pointercancel", "lostpointercapture"]) st.addEventListener(n, (e) => { if (e.pointerId === id) { id = null; this.touch.steer = 0; kn.style.transform = ""; } });
    for (const k of ["gas", "brake", "hand"]) { const b = p.querySelector(".t-" + k); const off = () => { this.touch[k] = 0; b.classList.remove("on"); }; b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); this.touch[k] = 1; b.classList.add("on"); e.preventDefault(); }); b.addEventListener("pointerup", off); b.addEventListener("pointercancel", off); }
    for (const b of p.querySelectorAll("[data-a]")) b.addEventListener("click", () => this.fire(b.dataset.a));
    p.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("touchstart", () => this.use("touch"), { passive: true });
  }

  gamepad() {
    for (const g of navigator.getGamepads?.() || []) if (g && g.connected && g.mapping === "standard") return g;
    return null;
  }

  pollPause(pad) {
    const pressed = !!pad?.buttons[9]?.pressed;
    if (pressed && !this.pauseHeld) {
      this.use("pad");
      this.fire("pause");
    }
    this.pauseHeld = pressed;
  }

  steerTo(request, speed, dt, digital = false, hand = 0) {
    const sens = clamp(this.set.sens ?? 1, 0.35, 1.6);
    const full = this.fullAssist;
    this.steerRequest = request;
    const dir = Math.sign(request);
    if (!digital || !dir) this.turnHeld = 0;
    else if (dir === this.turnDir) this.turnHeld += dt;
    else {
      // Carry a little of a committed turn into the next bend.
      const countersteer = full && this.steer * dir < -0.18;
      this.turnHeld = dt + (countersteer ? Math.min(0.2, Math.abs(this.steer) * 0.3) : 0);
    }
    this.turnDir = dir;
    if (full) return this.steerEasy(request, speed, dt, digital, sens, hand);

    const fast = ease((speed - 18) / 31);
    const target = request * (1 - fast * (digital ? 0.52 : 0.28));
    const extra = digital ? 4.15 * clamp((this.turnHeld - 0.065) / 0.14, 0, 1) : 2.2 * Math.abs(request);
    const response = ((digital ? 2.55 : 4.65) + extra * (1 - fast)) * (1 - fast * 0.5) * sens;
    const aim = this.steer * target < 0 ? 0 : target;
    const rate = Math.abs(aim) > Math.abs(this.steer) ? response : 5.2 + (1 - fast) * 1.8;
    this.steer += clamp(aim - this.steer, -dt * rate, dt * rate);
    return this.steer;
  }

  steerEasy(request, speed, dt, digital, sens, hand) {
    // Build from the first press and ease into full travel. Taps start with
    // a small request, while a held turn can use the tyres' available grip.
    const fast = ease((speed - 8) / 32);
    const lock = 1 - fast * 0.44;
    const turnTime = 0.48 + fast * 0.08 - hand * 0.23;
    const held = ease(this.turnHeld / turnTime) ** 1.65;
    const tap = 0.16 - fast * 0.048;
    const analog = clamp((Math.abs(request) - 0.055) / 0.945, 0, 1) ** 1.8;
    const target = Math.sign(request) * (digital ? tap + (lock - tap) * held : lock * analog);
    const unwinding = this.steer * target < 0 || Math.abs(target) < Math.abs(this.steer);
    const response = digital ? 10 + held * 12 : 11 + analog * 11;
    const rate = unwinding ? 24 : response * sens;
    this.steer += (target - this.steer) * (1 - Math.exp(-dt * rate));
    return this.steer;
  }

  digitalPedals(controls, gas, brake, dt) {
    this.gas += clamp((brake ? 0 : gas) - this.gas, -dt * 12, dt * 1.65);
    this.brake += clamp(brake - this.brake, -dt * 12, dt * 5.5);
    controls.gas = this.gas * (0.68 + 0.32 * this.gas);
    controls.brake = this.brake;
  }

  read(dt, car, g = this.gamepad()) {
    const k = this.k, I = car.in;
    I.fullThrust = FULL_THRUST[this.set.assist ?? "easy"];
    I.arcade = this.fullAssist;
    if (g) {
      const b = (i) => g.buttons[i]?.pressed;
      const used = Math.abs(g.axes[0]) > 0.14 || g.buttons.some((x) => x.pressed); if (used) this.use("pad");
      for (const i in PAD_ACTIONS) { const v = b(+i); if (v && !this.pads[i]) this.fire(PAD_ACTIONS[i]); this.pads[i] = v; }
      if (this.kind === "pad") {
        const x = g.axes[0], dz = 0.09, v = Math.abs(x) < dz ? 0 : (Math.sign(x) * (Math.abs(x) - dz)) / (1 - dz), want = Math.sign(v) * Math.abs(v) ** 1.5;
        const trigger = g.buttons[7]?.value || 0;
        I.hand = b(1) ? 1 : 0;
        I.steer = this.steerTo(want, car.speed, dt, false, I.hand); I.gas = Math.max(0, (trigger - 0.025) / 0.975); I.brake = g.buttons[6]?.value || 0; this.back = Math.abs(g.axes[3] || 0) > 0.6 && g.axes[3] > 0 || b(11); return;
      }
    }
    if (this.kind === "touch") {
      const t = this.touch; I.steer = this.steerTo(t.steer, car.speed, dt, false, t.hand);
      const auto = this.set.autoGas && car.gear > 0 && !t.brake ? 1 : 0;
      this.digitalPedals(I, Math.max(t.gas, auto), t.brake, dt); I.hand = t.hand; this.back = 0; return;
    }
    const want = (k.right ? 1 : 0) - (k.left ? 1 : 0);
    I.hand = k.hand ? 1 : 0;
    I.steer = this.steerTo(want, car.speed, dt, true, I.hand);
    this.digitalPedals(I, k.gas ? 1 : 0, k.brake ? 1 : 0, dt); this.back = k.back;
  }

  rumble(s, ms) { const a = this.gamepad()?.vibrationActuator; if (a && this.kind === "pad") a.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: clamp(s, 0, 1), weakMagnitude: clamp(s * 0.7, 0, 1) }).catch(() => {}); else if (this.kind === "touch" && s > 0.3) navigator.vibrate?.(ms * 0.4); }
}
