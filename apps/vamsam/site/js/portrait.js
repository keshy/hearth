// One portrait on the page: a moving loop if there is one, else the photo
// with a slow breath of its own, else a monogram.
import { el } from "./dom.js";
import { initials } from "./card.js";
import { isDead } from "./model.js";
import { createReel } from "./reel.js";

export function portrait(app, p) {
  const idle = app.loop(p), src = app.photo(p);
  const box = el("figure", { class: `portrait${isDead(p) ? " gone" : ""}${idle ? " moving" : ""}` },
    el("div", { class: "glass-pane" },
      src ? el("img", { src, alt: `Portrait of ${p.name}` }) : el("span", { class: "monogram", role: "img", "aria-label": p.name || "Someone not known yet", text: initials(p.name) || "?" }),
      idle && el("video", { class: "idle", src: idle, muted: true, loop: true, playsinline: true, autoplay: true, "aria-hidden": "true" })));
  // Old phones want a push before a silent video starts.
  box.querySelectorAll("video").forEach((v) => v.play().catch(() => {}));
  return box;
}

// enliven brings a portrait on the page to life while speaker (see speak.js)
// talks: a mouth that follows the words and, if they have one, their speaking
// clip (act) with its nods and eyebrows. Without a face to find there's no
// mouth, but the clip still plays. Returns a function that ends it.
export function enliven(box, speaker, act = "") {
  const pane = box.querySelector(".glass-pane"), source = pane.querySelector("video") || pane.querySelector("img");
  if (!source) return () => {};
  const film = act && el("video", { class: "act", src: act, muted: true, loop: true, playsinline: true, preload: "auto", "aria-hidden": "true" });
  if (film) pane.append(film);
  const reel = createReel(source, film || null, speaker.talking);
  let face = null, over = false, raf = 0, last = 0;
  const plain = (t) => {
    if (over || face) return;
    raf = requestAnimationFrame(plain);
    reel.step(Math.min(0.05, (t - (last || t)) / 1000));
    last = t;
    if (film) film.style.opacity = reel.mix;
  };
  raf = requestAnimationFrame(plain);
  import("./face.js").then(({ createFace }) => createFace(reel, speaker.shape)).then((f) => {
    if (over) { f.stop(); return; }
    face = f;
    pane.append(f.canvas);
    box.dataset.mouth = "on";
  }).catch((e) => { box.dataset.mouth = "off"; console.info("no moving mouth:", e.message); });
  return () => { over = true; cancelAnimationFrame(raf); face?.stop(); reel.stop(); film?.remove?.(); };
}
