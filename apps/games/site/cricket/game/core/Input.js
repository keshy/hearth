// UnityEngine.Input for the browser: polled once per frame by game code.
//
// Keys are KeyboardEvent.code strings: "Space", "KeyJ", "ArrowLeft", "ShiftLeft", "Escape",
// "Tab", "Digit1", "Minus", "Equal", "NumpadAdd", "Enter". Keys typed into form fields are ignored.
//
// Mouse and touch only count when they start on the game canvas, so taps and clicks on HUD or
// menu elements (which sit above the canvas) never reach the game. Positions are CSS pixels with
// a top-left origin. Touches follow Unity's Touch: { fingerId, position, deltaPosition, phase }.

export const TouchPhase = Object.freeze({ Began: "began", Moved: "moved", Stationary: "stationary", Ended: "ended", Canceled: "canceled" });

const held = new Set();
let down = new Set();
let up = new Set();
const mouseHeld = new Set();
let mouseDown = new Set();
let mouseUp = new Set();
let scroll = 0;
const mouse = { x: 0, y: 0 };
// Live touches by id, and the per-frame list handed to the game.
const live = new Map();
let frameTouches = [];
let attached = false;

function isFormField(t) {
  return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

export const Input = {
  /** Set while a menu or overlay owns the keyboard; game code should check it before reading keys. */
  blocked: false,

  attach(canvas) {
    if (attached) return;
    attached = true;
    window.addEventListener("keydown", (e) => {
      if (isFormField(e.target)) return;
      if (!held.has(e.code)) down.add(e.code);
      held.add(e.code);
      // Keep the page from scrolling or tabbing away while playing.
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab"].includes(e.code) && e.target === document.body) e.preventDefault();
    });
    window.addEventListener("keyup", (e) => {
      held.delete(e.code);
      up.add(e.code);
    });
    window.addEventListener("blur", () => {
      for (const k of held) up.add(k);
      held.clear();
      for (const b of mouseHeld) mouseUp.add(b);
      mouseHeld.clear();
    });

    window.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") {
        const t = live.get(e.pointerId);
        if (t) {
          t.dx += e.clientX - t.x;
          t.dy += e.clientY - t.y;
          t.x = e.clientX;
          t.y = e.clientY;
          t.moved = true;
        }
        return;
      }
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    });
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        live.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, began: true, ended: false, moved: false });
        canvas.setPointerCapture?.(e.pointerId);
        e.preventDefault();
        return;
      }
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      if (!mouseHeld.has(e.button)) mouseDown.add(e.button);
      mouseHeld.add(e.button);
    });
    const release = (e, canceled) => {
      if (e.pointerType === "touch") {
        const t = live.get(e.pointerId);
        if (t) { t.ended = true; t.canceled = canceled; t.x = e.clientX; t.y = e.clientY; }
        return;
      }
      if (mouseHeld.delete(e.button)) mouseUp.add(e.button);
    };
    window.addEventListener("pointerup", (e) => release(e, false));
    window.addEventListener("pointercancel", (e) => release(e, true));
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      scroll += e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0;
      e.preventDefault();
    }, { passive: false });
    this._buildTouches();
  },

  getKey: (code) => held.has(code),
  getKeyDown: (code) => down.has(code),
  getKeyUp: (code) => up.has(code),
  get anyKeyDown() { return down.size > 0 || mouseDown.size > 0; },

  /** 0 left, 1 right, 2 middle (Unity's numbering). */
  getMouseButton: (b) => mouseHeld.has(unityButton(b)),
  getMouseButtonDown: (b) => mouseDown.has(unityButton(b)),
  getMouseButtonUp: (b) => mouseUp.has(unityButton(b)),
  get mousePosition() { return { x: mouse.x, y: mouse.y }; },
  /** Unity's mouseScrollDelta: y > 0 when scrolling up. */
  get mouseScrollDelta() { return { x: 0, y: scroll }; },

  get touchCount() { return frameTouches.length; },
  getTouch: (i) => frameTouches[i],
  get touches() { return frameTouches.slice(); },

  /** Called by the engine after all updates. */
  endFrame() {
    down = new Set();
    up = new Set();
    mouseDown = new Set();
    mouseUp = new Set();
    scroll = 0;
    // A tap that began and ended within one frame reports Began now and Ended next frame.
    for (const [id, t] of live) if (t.ended && !t.began) live.delete(id);
    for (const t of live.values()) { t.began = false; t.moved = false; t.dx = 0; t.dy = 0; }
    this._buildTouches();
  },

  _buildTouches() {
    frameTouches = [...live.values()].map((t) => ({
      fingerId: t.id,
      position: { x: t.x, y: t.y },
      deltaPosition: { x: t.dx, y: t.dy },
      phase: t.began ? TouchPhase.Began : t.ended ? (t.canceled ? TouchPhase.Canceled : TouchPhase.Ended) : t.moved ? TouchPhase.Moved : TouchPhase.Stationary,
    }));
  },
};

// Unity: 0 left, 1 right, 2 middle. DOM: 0 left, 1 middle, 2 right.
function unityButton(b) {
  return b === 1 ? 2 : b === 2 ? 1 : b;
}

// Touches that begin within a frame need to be visible to that frame's Update, so rebuild the
// list as events arrive too (they land between frames).
for (const type of ["pointerdown", "pointerup", "pointercancel", "pointermove"]) {
  window.addEventListener(type, (e) => { if (e.pointerType === "touch") Input._buildTouches(); });
}
