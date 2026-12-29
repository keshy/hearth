// Keyboard, gamepad and touch, all turned into the same few numbers.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const KEYS = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right", ArrowUp: "gas", KeyW: "gas", ArrowDown: "brake", KeyS: "brake", Space: "hand",
  KeyE: "up", KeyX: "up", KeyQ: "down", KeyZ: "down", KeyC: "cam", KeyV: "cam", KeyR: "reset", KeyB: "back", KeyH: "horn", KeyL: "lights", KeyM: "music", Escape: "pause", KeyP: "pause", Tab: "board",
};

export class Input {
  constructor(root, settings) {
    this.root = root; this.set = settings; this.k = {}; this.steer = 0; this.gas = 0; this.brake = 0; this.on = {}; this.pads = {}; this.touch = { steer: 0, gas: 0, brake: 0, hand: 0 }; this.active = false; this.kind = matchMedia("(pointer: coarse)").matches ? "touch" : "keys";
    addEventListener("keydown", (e) => {
      if (!this.active || e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      const a = KEYS[e.code]; if (!a) return; if (a !== "pause" || !e.defaultPrevented) e.preventDefault(); this.kind = "keys"; if (!e.repeat) { this.k[a] = 1; this.fire(a); }
    });
    addEventListener("keyup", (e) => { const a = KEYS[e.code]; if (a) this.k[a] = 0; });
    addEventListener("blur", () => { this.k = {}; });
    this.buildTouch();
  }

  fire(a) { this.on[a]?.(); }
  show(v) { this.active = v; this.k = {}; this.steer = this.gas = this.brake = 0; Object.assign(this.touch, { steer: 0, gas: 0, brake: 0, hand: 0 }); this.pad.hidden = !(v && this.kind === "touch"); }

  buildTouch() {
    const p = (this.pad = document.createElement("div")); p.className = "touch"; p.hidden = true;
    p.innerHTML = `<div class="t-steer" aria-label="Steer"><i></i></div><div class="t-ped"><button class="t-hand" aria-label="Handbrake">P</button><button class="t-brake" aria-label="Brake">Brake</button><button class="t-gas" aria-label="Accelerate">Go</button></div><div class="t-top"><button data-a="cam">View</button><button data-a="reset">Reset</button><button data-a="pause">Pause</button></div>`;
    this.root.append(p);
    const st = p.querySelector(".t-steer"), kn = st.querySelector("i"); let id = null, x0 = 0;
    const move = (e) => { const w = st.clientWidth * 0.36, v = clamp((e.clientX - x0) / w, -1, 1); this.touch.steer = Math.sign(v) * Math.abs(v) ** 1.35; kn.style.transform = `translateX(${v * w}px)`; };
    st.addEventListener("pointerdown", (e) => { id = e.pointerId; st.setPointerCapture(id); const r = st.getBoundingClientRect(); x0 = clamp(e.clientX, r.left + r.width * 0.36, r.right - r.width * 0.36); move(e); e.preventDefault(); });
    st.addEventListener("pointermove", (e) => { if (e.pointerId === id) move(e); });
    for (const n of ["pointerup", "pointercancel"]) st.addEventListener(n, (e) => { if (e.pointerId === id) { id = null; this.touch.steer = 0; kn.style.transform = ""; } });
    for (const k of ["gas", "brake", "hand"]) { const b = p.querySelector(".t-" + k); const off = () => { this.touch[k] = 0; b.classList.remove("on"); }; b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); this.touch[k] = 1; b.classList.add("on"); e.preventDefault(); }); b.addEventListener("pointerup", off); b.addEventListener("pointercancel", off); }
    for (const b of p.querySelectorAll("[data-a]")) b.addEventListener("click", () => this.fire(b.dataset.a));
    p.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("touchstart", () => { if (this.kind !== "touch") { this.kind = "touch"; if (this.active) p.hidden = false; } }, { passive: true });
  }

  gamepad() {
    for (const g of navigator.getGamepads?.() || []) if (g && g.connected && g.mapping === "standard") return g;
    return null;
  }

  // Fills a car's controls. Keys are eased so a tap is a nudge, not a lurch.
  read(dt, car) {
    const k = this.k, I = car.in, g = this.gamepad(), sens = this.set.sens ?? 1;
    if (g) {
      const b = (i) => g.buttons[i]?.pressed, map = { 0: "up", 2: "down", 3: "cam", 1: "hand", 9: "pause", 8: "reset", 5: "up", 4: "down", 12: "cam", 10: "horn", 13: "lights" };
      const used = Math.abs(g.axes[0]) > 0.14 || g.buttons.some((x) => x.pressed); if (used) this.kind = "pad";
      for (const i in map) { const v = b(+i); if (v && !this.pads[i] && map[i] !== "hand") this.fire(map[i]); this.pads[i] = v; }
      if (this.kind === "pad") {
        const x = g.axes[0], dz = 0.09, v = Math.abs(x) < dz ? 0 : (Math.sign(x) * (Math.abs(x) - dz)) / (1 - dz), want = Math.sign(v) * Math.abs(v) ** 1.5;
        this.steer += clamp(want - this.steer, -dt * 7 * sens, dt * 7 * sens); I.steer = this.steer; I.gas = g.buttons[7]?.value || 0; I.brake = g.buttons[6]?.value || 0; I.hand = b(1) ? 1 : 0; this.back = Math.abs(g.axes[3] || 0) > 0.6 && g.axes[3] > 0 || b(11); return;
      }
    }
    if (this.kind === "touch") {
      const t = this.touch; this.steer += clamp(t.steer - this.steer, -dt * 8, dt * 8); I.steer = this.steer; const auto = this.set.autoGas && !t.brake ? 1 : 0;
      this.gas += clamp(Math.max(t.gas, auto) - this.gas, -dt * 8, dt * 5); this.brake += clamp(t.brake - this.brake, -dt * 10, dt * 6); I.gas = this.gas; I.brake = this.brake; I.hand = t.hand; this.back = 0; return;
    }
    const want = (k.right ? 1 : 0) - (k.left ? 1 : 0), sp = car.speed, out = (3.6 - Math.min(1.7, sp * 0.028)) * sens, rate = want === 0 || want * this.steer < 0 ? 6.5 : out;
    this.steer += clamp(want - this.steer, -dt * rate, dt * rate); I.steer = this.steer;
    this.gas += clamp((k.gas ? 1 : 0) - this.gas, -dt * 9, dt * 6); this.brake += clamp((k.brake ? 1 : 0) - this.brake, -dt * 12, dt * 5.5); I.gas = this.gas; I.brake = this.brake; I.hand = k.hand ? 1 : 0; this.back = k.back;
  }

  rumble(s, ms) { const a = this.gamepad()?.vibrationActuator; if (a && this.kind === "pad") a.playEffect?.("dual-rumble", { duration: ms, strongMagnitude: clamp(s, 0, 1), weakMagnitude: clamp(s * 0.7, 0, 1) }).catch(() => {}); else if (this.kind === "touch" && s > 0.3) navigator.vibrate?.(ms * 0.4); }
}
