// Who's here? Someone new types their name. If they're already in somebody's
// tree they say "that's me" and carry on from there; if not, they start one.
import { $, busy, button, el } from "./dom.js";
import { newId, years } from "./model.js";
import { nameMatch } from "./match.js";
import { changeProfiles, changeTrees, photoURL, saveSteps } from "./store.js";

let up = false;

export function welcome(app) {
  const box = $("welcome");
  if (!app) { box.hidden = true; up = false; return; }
  // Leave it alone while someone is typing.
  if (up && box.querySelector("input")?.value) return;
  up = true;
  const g = app.g, known = app.profiles.filter((p) => g.get(p.person));
  const start = button("Start my tree", () => begin(), "primary big");
  const maybe = el("div", { class: "maybe" });
  const input = el("input", { id: "my-name", maxlength: 80, autocomplete: "name", placeholder: "Your full name", oninput: look });

  function look() {
    const name = input.value.trim();
    const found = name.length < 2 ? [] : [...g.people.values()].filter((p) => p.name && !known.some((k) => g.who(k.person) === p.id))
      .map((p) => [nameMatch({ name }, p), p]).filter(([s]) => s >= 0.5).sort((a, b) => b[0] - a[0]).slice(0, 4);
    maybe.replaceChildren(...(found.length ? [el("p", { text: "Someone has already added you, maybe?" }), ...found.map(([, p]) => {
      const kids = p.children.map((x) => g.get(x).name).filter(Boolean), folks = p.parents.map((x) => g.get(x).name).filter(Boolean), with_ = p.partners.map((x) => g.get(x).name).filter(Boolean);
      const why = folks.length ? `child of ${folks.join(" and ")}` : with_.length ? `married to ${with_.join(", ")}` : kids.length ? `parent of ${kids.slice(0, 3).join(", ")}` : "";
      const b = button([p.photo ? el("img", { src: photoURL(p.photo.thumb), alt: "" }) : null, el("span", {}, el("b", { text: `That's me: ${p.name}` }), el("small", { text: [years(p), why, g.trees.find((t) => t.id === p.tree)?.name].filter(Boolean).join(" · ") }))], () => claim(p, b), "claim");
      return b;
    })] : []));
    start.textContent = found.length ? "None of these, start my own tree" : "Start my tree";
  }
  const signUp = async (person, tree) => {
    const p = { id: newId(), name: g.get(person)?.name || input.value.trim(), person, trees: [tree] };
    await changeProfiles((l) => [...l, p]);
    return p;
  };
  const claim = (p, b) => busy(b, "Opening…", async () => app.useProfile(await signUp(p.id, p.tree)));
  const begin = () => {
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    busy(start, "Planting…", async () => {
      const tree = newId(), person = newId();
      await saveSteps([{ id: person, make: { name, tree, at: Date.now() } }]);
      await changeTrees((l) => [...l, { id: tree, name: `${name.split(/\s+/)[0]}'s family`, by: person, at: Date.now() }]);
      const p = await signUp(person, tree);
      input.value = "";
      await app.useProfile(p);
      app.go(`p/${person}`);
    });
  };

  box.replaceChildren(el("div", { class: "hello" },
    el("img", { src: "icon.svg", alt: "", width: 84, height: 84 }),
    el("h1", {}, "Vamsam", el("span", { lang: "ta", text: "வம்சம்" })),
    el("p", { class: "lead", text: "Everyone who came before you, in one place. Alive, a little." }),
    known.length > 0 && el("div", { class: "faces" }, el("p", { text: "Who's looking?" }), el("div", {}, known.map((k) => {
      const p = g.get(k.person);
      return button([p.photo ? el("img", { src: photoURL(p.photo.thumb), alt: "" }) : el("span", { class: "face", text: p.name[0] }), el("b", { text: p.name.split(/\s+/)[0] })], () => app.useProfile(k), "face-pick");
    }))),
    el("form", { onsubmit: (e) => { e.preventDefault(); if (!maybe.children.length) begin(); } }, el("label", { for: "my-name", text: known.length ? "Someone new?" : "What's your name?" }), input, maybe, start),
    el("p", { class: "fine", text: "Names, photos and voices stay on the computer at home. When you ask for a story, a search, a moving portrait or a chat, what's needed for it goes to Google; voices go to ElevenLabs." })));
  box.hidden = false;
}
