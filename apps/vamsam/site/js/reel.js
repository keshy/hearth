// What a portrait is showing: its photo or usual loop and, while it speaks, a
// clip of its own with nods, eyebrows and glances. Both clips start and end on
// the same picture, so one melts into the other. The mouth is added in face.js.
const MELT = 0.4; // seconds

// towards moves mix to where it should be, a little at a time.
export const towards = (mix, to, dt) => (to > mix ? Math.min(to, mix + dt / MELT) : Math.max(to, mix - dt / MELT));

export function createReel(base, act = null, talking = () => false) {
  const film = base.tagName === "VIDEO", films = [film && base, act].filter(Boolean);
  let mix = 0, fresh = true, over = false;
  const ready = (v) => v.readyState >= 2, play = (v) => v.play().catch(() => {});
  const watch = (v) => { const on = () => { if (over) return; fresh = true; v.requestVideoFrameCallback(on); }; v.requestVideoFrameCallback?.(on); };
  films.forEach(watch);
  const at = films.map(() => -1);
  return {
    get mix() { return mix; },
    // How much of what's on screen is moving film, 0 to 1.
    get moving() { return film ? 1 : mix; },
    async load() {
      if (!film) return base.decode();
      if (!ready(base)) await new Promise((ok, no) => { base.addEventListener("loadeddata", ok, { once: true }); setTimeout(() => no(new Error("the loop didn't start")), 12000); });
    },
    // A photo is 3:4; the clips are 9:16 with the photo in the middle.
    size() { const w = base.videoWidth || base.naturalWidth, h = base.videoHeight || base.naturalHeight; return film || !act ? [w, h] : [w, (w * 16) / 9]; },
    // step moves on by dt seconds, and says whether there's something new to see.
    step(dt) {
      const was = mix, want = !!act && talking();
      if (act) {
        if (want && act.paused) { act.currentTime = 0; play(act); }
        mix = towards(mix, want && ready(act) && !act.paused ? 1 : 0, dt);
        if (!want && !mix && !act.paused) act.pause();
        if (film && mix === 1 && !base.paused) base.pause();
        if (film && !want && base.paused) { base.currentTime = 0; play(base); }
      }
      films.forEach((v, i) => { if (!v.requestVideoFrameCallback && v.currentTime !== at[i]) { at[i] = v.currentTime; fresh = true; } });
      const now = fresh || mix !== was || (mix > 0 && mix < 1);
      fresh = false;
      return now;
    },
    // key names the frame on show, or is null while two are melting together.
    key: () => (mix === 0 ? (film ? `a${Math.round(base.currentTime * 30)}` : "photo") : mix === 1 ? `b${Math.round(act.currentTime * 30)}` : null),
    paint(g, w, h) {
      if (mix < 1) {
        g.drawImage(base, 0, 0, w, h);
        if (!film && act) g.drawImage(base, 0, (h - (w * 4) / 3) / 2, w, (w * 4) / 3);
      }
      if (mix > 0) { g.globalAlpha = mix; g.drawImage(act, 0, 0, w, h); g.globalAlpha = 1; }
    },
    stop() { over = true; act?.pause(); },
  };
}
