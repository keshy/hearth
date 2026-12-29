// One portrait on the page: a moving loop if there is one, else the photo
// with a slow breath of its own, else a monogram.
import { el } from "./dom.js";
import { initials } from "./card.js";
import { isDead } from "./model.js";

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

// enliven gives a portrait on the page a mouth that follows shape() (see
// speak.js). Without a face to find, the portrait stays as it is and its frame
// glows with the voice. Returns a function that ends it.
export function enliven(box, shape) {
  let face = null, over = false;
  const pane = box.querySelector(".glass-pane"), source = pane.querySelector("video") || pane.querySelector("img");
  if (source) {
    import("./face.js").then(({ createFace }) => createFace(source, shape)).then((f) => {
      if (over) { f.stop(); return; }
      face = f;
      pane.append(f.canvas);
      box.dataset.mouth = "on";
    }).catch((e) => { box.dataset.mouth = "off"; console.info("no moving mouth:", e.message); });
  }
  return () => { over = true; face?.stop(); };
}
