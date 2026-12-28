// One portrait on the page: a moving loop if there is one, else the photo
// with a slow breath of its own, else a monogram.
import { el } from "./dom.js";
import { initials } from "./card.js";
import { isDead } from "./model.js";

export function portrait(app, p, { talk = false } = {}) {
  const idle = app.loop(p), speaking = talk && app.loop(p, "talk"), src = app.photo(p);
  const film = (url, cls) => el("video", { class: cls, src: url, muted: true, loop: true, playsinline: true, autoplay: true, "aria-hidden": "true" });
  const box = el("figure", { class: `portrait${isDead(p) ? " gone" : ""}${idle ? " moving" : ""}` },
    el("div", { class: "glass-pane" },
      src ? el("img", { src, alt: `Portrait of ${p.name}` }) : el("span", { class: "monogram", role: "img", "aria-label": p.name || "Someone not known yet", text: initials(p.name) || "?" }),
      idle && film(idle, "idle"), speaking && film(speaking, "speaking")));
  // Old phones want a push before a silent video starts.
  box.querySelectorAll("video").forEach((v) => v.play().catch(() => {}));
  return box;
}
