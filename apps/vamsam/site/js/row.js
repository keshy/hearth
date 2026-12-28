// One person as a row in a list: face, name, and who they are to you.
import { el } from "./dom.js";
import { years } from "./model.js";
import { photoURL } from "./store.js";

export function personRow(a, p, onclick, extra = "") {
  const face = photoURL(p.photo?.thumb);
  return el("button", { type: "button", class: "person-row", onclick },
    face ? el("img", { src: face, alt: "", loading: "lazy" }) : el("span", { class: "face", "aria-hidden": "true", text: (p.name || "?")[0] }),
    el("span", { class: "who" }, el("b", { text: p.name || "Not known yet" }), el("small", { text: [a.kin(p.id), years(p), extra].filter(Boolean).join(" · ") })));
}
