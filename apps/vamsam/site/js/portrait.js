// One portrait on the page: a moving loop if there is one, else the photo
// with a slow breath of its own, else a monogram.
import { button, el } from "./dom.js";
import { initials } from "./card.js";
import { isDead } from "./model.js";
import { createReel } from "./reel.js";

function video(src, cls, autoplay = false) {
  return el("video", { class: cls, src, muted: true, loop: true, playsinline: true, autoplay, preload: "auto", "aria-hidden": "true" });
}

export function portrait(app, p, { idle = app.loop(p) } = {}) {
  const src = app.photo(p);
  const box = el("figure", { class: `portrait${isDead(p) ? " gone" : ""}${idle ? " moving" : ""}` },
    el("div", { class: "glass-pane" },
      src ? el("img", { src, alt: `Portrait of ${p.name}` }) : el("span", { class: "monogram", role: "img", "aria-label": p.name || "Someone not known yet", text: initials(p.name) || "?" }),
      idle && video(idle, "idle", true)));
  // Old phones want a push before a silent video starts.
  box.querySelectorAll("video").forEach((v) => v.play().catch(() => {}));
  return box;
}

const MODE_KEY = "vamsam.speaking-portrait-mode";
const nothing = () => {};
let chosenMode;

function preferredMode() {
  if (chosenMode) return chosenMode;
  try { return localStorage.getItem(MODE_KEY) === "motion" ? "motion" : "lip"; } catch { return "lip"; }
}

// Talk and Voice share the same device preference. Switching changes the
// picture only, so a reply can continue through either mode.
export function speakingPortrait(app, p, speaker) {
  const frame = portrait(app, p, { idle: "" }), pane = frame.querySelector(".glass-pane");
  frame.classList.add("speaking-portrait");
  const note = el("small", { class: "quiet", role: "status", hidden: true });
  const report = (message) => { note.textContent = message; note.hidden = !message; };
  const lip = button("Lip sync", () => choose("lip"));
  const motion = button("Motion portrait", () => choose("motion"));
  const controls = el("div", { class: "portrait-controls" },
    el("div", { class: "portrait-modes", role: "group", "aria-label": "Speaking portrait style" }, lip, motion), note);
  let mode, stop = nothing;

  function show(next) {
    stop();
    mode = next;
    frame.dataset.portraitMode = mode;
    lip.setAttribute("aria-pressed", String(mode === "lip"));
    motion.setAttribute("aria-pressed", String(mode === "motion"));
    report("");
    stop = mode === "lip" ? syncPhoto(pane, speaker.shape, report) : playMotion(pane, app.loop(p), app.act(p), speaker.talking, report);
  }
  function choose(next) {
    if (next === mode && note.hidden) return;
    chosenMode = next;
    try { localStorage.setItem(MODE_KEY, next); } catch { /* remember it until the page closes */ }
    show(next);
  }
  show(preferredMode());
  return { frame, controls, stop: () => stop() };
}

function syncPhoto(pane, shape, report) {
  const photo = pane.querySelector("img");
  if (!photo) { report("Add a portrait photo to use Lip sync."); return nothing; }
  let face, stopped = false;
  import("./face.js").then(async ({ createFace }) => {
    if (stopped) return;
    const drawn = await createFace(photo, shape);
    if (stopped) { drawn.stop(); return; }
    face = drawn;
    pane.append(face.canvas);
  }).catch(() => {
    if (!stopped) report("Lip sync is unavailable for this photo. The voice still plays.");
  });
  return () => { stopped = true; face?.stop(); };
}

function playMotion(pane, idle, act, talking, report) {
  if (!idle && !act) { report("This portrait has no motion clip yet."); return nothing; }
  const base = video(idle || act, "idle", true);
  const expressions = idle && act && idle !== act ? video(act, "act") : null;
  const clips = expressions ? [base, expressions] : [base];
  let raf = 0, last = 0, stopped = false, baseFailed = false;
  const failed = new Set();
  for (const clip of clips) {
    clip.addEventListener("playing", () => { clip.dataset.playing = "true"; });
    clip.addEventListener("error", () => {
      if (stopped) return;
      delete clip.dataset.playing;
      failed.add(clip);
      if (clip === base) baseFailed = true;
      if (failed.size === clips.length) report("The motion clip couldn't play. The voice still plays.");
    });
    pane.append(clip);
  }
  base.play().catch((e) => {
    if (!stopped && e.name === "NotAllowedError") report("Tap Motion portrait to play the clip.");
  });
  if (expressions) {
    const reel = createReel(base, expressions, () => baseFailed || talking());
    const animate = (t) => {
      reel.step(Math.min(0.05, (t - (last || t)) / 1000));
      last = t;
      expressions.style.opacity = reel.mix;
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
  }
  return () => {
    stopped = true;
    cancelAnimationFrame(raf);
    for (const clip of clips) { clip.pause(); clip.removeAttribute("src"); clip.load(); clip.remove(); }
  };
}
