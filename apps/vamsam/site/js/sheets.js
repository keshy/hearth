// The bigger ways to change the tree: telling it about the family in your own
// words, joining two trees, and choosing or starting a tree.
import { personRow } from "./row.js";
import { $, busy, button, el, icon, toast } from "./dom.js";
import { applySteps, build, fromTelling, isDead, newId, years } from "./model.js";
import { kin } from "./kin.js";
import { placeText } from "./home.js";
import { apartSteps, joinPlan, joinSteps } from "./match.js";
import { tell } from "./ask.js";
import { base64, canRecord, recorder, shrunk, speechOf } from "./media.js";
import { linkField } from "./link.js";
import { changeProfiles, changeTrees, saveSteps } from "./store.js";

function open(title, ...body) {
  const d = $("sheet");
  d.replaceChildren(el("header", {}, el("h2", { text: title }), button(icon("close"), () => d.close(), "round", { "aria-label": "Close" })), ...body.flat(Infinity).filter(Boolean));
  if (!d.open) d.showModal();
  return d;
}

// ---------- tell it ----------
export function tellSheet(app) {
  const text = el("textarea", { rows: 6, maxlength: 8000, "aria-label": "About your family", placeholder: "My mother Kavya was born in Madurai in 1958. Her parents were Rukmini and Gopal, a schoolteacher. She has a younger brother, Mohan…" });
  let mic = null;
  const d = open("Tell me about your family", el("p", { class: "quiet", text: "Say it however it comes, in any language. I'll work out who's who, and you check before anything is added." }), text);
  const go = button("Add them", () => busy(go, "Working out who's who…", () => send({ text: text.value.trim() })), "primary");
  const talk = canRecord && button([icon("mic"), "Say it"], async () => {
    if (mic) { const m = mic; mic = null; talk.classList.remove("live"); talk.lastChild.textContent = "Say it"; const clip = await m.stop(); if (clip) busy(talk, "Listening back…", () => send({ clip })); return; }
    try {
      mic = await recorder({ onLevel: (l) => talk.style.setProperty("--level", l), onQuiet: () => talk.click() });
      talk.classList.add("live");
      talk.lastChild.textContent = "I'm done";
    } catch (e) { toast(e.message, 7000); }
  });
  const page = el("input", { type: "file", accept: "image/*", hidden: true, onchange: () => page.files[0] && busy(photo, "Reading it…", () => send({ picture: page.files[0] })) });
  const photo = button([icon("photo"), "Photo of a written tree"], () => page.click());
  d.append(el("div", { class: "row wrap" }, go, talk || "", photo, page), linkField({ want: "picture", label: "Or paste a link to that photo", use: (picture, say) => { say("Reading it…"); return send({ picture }); } }));
  d.addEventListener("close", () => { mic?.cancel(); mic = null; }, { once: true });
  text.focus();

  async function send({ text: words = "", clip, picture }) {
    if (!words && !clip && !picture) { text.focus(); return; }
    const media = [];
    if (clip) { const s = await speechOf(clip, 180, 16000); if (!s) throw new Error("I didn't hear anything"); media.push({ mime: "audio/wav", data: await base64(s.blob) }); }
    if (picture) media.push({ mime: "image/jpeg", data: await base64(await shrunk(picture)) });
    const told = await tell({ g: app.g, tree: app.tree, me: app.mine, text: words, media }), plan = fromTelling(app.g, app.tree, told);
    if (!d.open) return;
    if (!plan.steps.length) throw new Error("nothing new in that; everyone's already here");
    check(app, plan, clip || picture ? String(told.heard || "") : "");
  }
}

function check(app, plan, heard) {
  const g = plan.after, name = (id) => g.get(id)?.name || "someone";
  const cards = plan.people.map((p) => {
    const f = p.fields || p.set, input = el("input", { value: p.name, maxlength: 80, "aria-label": "Name" });
    return { p, input, node: el("article", { class: "told" }, p.old ? el("b", { text: p.name }) : input, el("small", { text: [p.old ? "already here" : "new", app.mine && kin(g, app.mine, p.id), years(f), f.work, f.home && `${isDead(f) ? "lived" : "lives"} in ${placeText(f.home)}`, f.place && `from ${f.place}`, f.about].filter(Boolean).join(" · ") })) };
  });
  const save = button(`Add to the tree`, () => busy(save, "Adding…", async () => {
    const names = new Map(cards.filter((c) => !c.p.old && c.input.value.trim()).map((c) => [c.p.id, c.input.value.trim()]));
    await app.commit(plan.steps.map((s) => (s.make && names.has(s.id) ? { ...s, make: { ...s.make, name: names.get(s.id) } } : s)));
    $("sheet").close();
    const n = plan.people.filter((p) => !p.old).length;
    toast(n ? `${n} ${n === 1 ? "person" : "people"} joined the family.` : "Noted.");
    app.scene?.home();
  }), "primary");
  open("Did I get that right?", heard && el("blockquote", { text: heard }), el("div", { class: "told-list" }, cards.map((c) => c.node)),
    plan.links.length > 0 && el("ul", { class: "ties" }, plan.links.map((l) => el("li", { text: l.type === "parent" ? `${name(l.a)} is ${name(l.b)}'s parent` : `${name(l.a)} and ${name(l.b)} are partners` }))),
    el("div", { class: "row end" }, button("Say it differently", () => tellSheet(app), "text"), save));
}

// ---------- two trees, one family ----------
export function joinSheet(app, s) {
  const g = app.g, pairs = joinPlan(g, s.a, s.b), other = g.trees.find((t) => t.id === g.get(s.b).tree);
  const boxes = pairs.map(({ a, b }, i) => {
    const on = el("input", { type: "checkbox" });
    on.checked = true;
    if (i === 0) on.disabled = true;
    const side = (p) => el("span", { class: "who" }, el("b", { text: p.name }), el("small", { text: [years(p), p.place].filter(Boolean).join(" · ") }));
    return { a, b, on, node: el("label", { class: "pair" }, on, side(g.get(a)), el("span", { class: "same", text: "is" }), side(g.get(b))) };
  });
  const join = button("Yes, join the trees", () => busy(join, "Joining…", async () => {
    await app.commit(joinSteps(boxes.filter((x) => x.on.checked)));
    $("sheet").close();
    toast("One family now. Everyone in it can see and add to the whole tree.", 6000);
    app.scene?.home();
  }), "primary");
  open("The same people?", el("p", { class: "quiet", text: `${g.get(s.a).name} is here and in ${other?.name || "another tree"}. If they're the same person, the two trees become one, for everyone in them. Nothing is lost, and you can part them again.` }),
    el("div", { class: "pairs" }, boxes.map((b) => b.node)),
    el("div", { class: "row end" }, button("No, different people", (e) => busy(e.currentTarget, "Noted…", async () => { await app.commit(apartSteps(g, s.a, s.b)); $("sheet").close(); }), "text"), join));
}

// ---------- trees ----------
export function treeSheet(app, alike, join) {
  const g = app.g, now = g.trees.find((t) => t.id === app.tree), mine = new Set(app.me.trees.map(g.treeOf));
  mine.add(g.get(app.me.person).tree);
  const card = (t) => el("button", { type: "button", class: `tree-row${t.id === app.tree ? " on" : ""}`, onclick: () => { $("sheet").close(); app.tree = t.id; app.go(""); app.refresh(); show(t.id); } },
    el("b", { text: t.name }), el("small", { text: `${t.size} ${t.size === 1 ? "person" : "people"}${t.joined.length ? ` · joined with ${t.joined.join(", ")}` : ""}` }));
  const show = (id) => { app.tree = id; const first = g.list(id)[0]; app.go(id === g.get(app.me.person).tree ? "" : `p/${first.id}`); };
  const name = el("input", { value: now?.name || "", maxlength: 60, "aria-label": "Tree name" });
  const rename = button("Rename", () => busy(rename, "Saving…", async () => { if (name.value.trim()) await changeTrees((l) => l.map((t) => (t.id === app.tree ? { ...t, name: name.value.trim() } : t))); await app.refresh(); $("sheet").close(); }));
  const title = el("input", { maxlength: 60, placeholder: "Whose family? “Ilan's family”", "aria-label": "New tree's name" }), first = el("input", { maxlength: 80, placeholder: "First person in it", "aria-label": "First person" });
  const plant = button("Start it", () => busy(plant, "Planting…", async () => {
    if (!title.value.trim() || !first.value.trim()) throw new Error("give it a name and a first person");
    const tree = newId(), person = newId();
    await saveSteps([{ id: person, make: { name: first.value.trim(), tree, at: Date.now() } }]);
    await changeTrees((l) => [...l, { id: tree, name: title.value.trim(), by: app.me.person, at: Date.now() }]);
    await changeProfiles((l) => l.map((p) => (p.id === app.me.id ? { ...p, trees: [...p.trees, tree] } : p)));
    $("sheet").close();
    app.tree = tree;
    await app.refresh();
    app.go(`p/${person}`);
  }), "primary");
  const others = g.trees.filter((t) => !mine.has(t.id) && t.size);
  open("Family trees",
    alike.length > 0 && el("section", { class: "alike" }, el("h3", { text: "Someone may be in two trees" }), alike.slice(0, 5).map((s) => el("div", { class: "row" }, el("span", { class: "grow", text: `${g.get(s.a).name}, also in ${g.trees.find((t) => t.id === g.get(s.b).tree)?.name}` }), button("Have a look", () => join(s), "primary")))),
    el("h3", { text: "Yours" }), g.trees.filter((t) => mine.has(t.id) && t.size).map(card),
    others.length > 0 && [el("h3", { text: "Others in the house" }), others.map(card)],
    el("details", {}, el("summary", { text: "Rename this tree" }), el("div", { class: "row" }, name, rename)),
    el("details", {}, el("summary", { text: "Start another tree" }), el("div", { class: "stack" }, title, first, plant)),
    el("div", { class: "row links" }, el("span", { class: "grow quiet", text: `You're ${g.get(app.me.person).name}.` }), button("Someone else?", () => { $("sheet").close(); app.signOut(); }, "text")));
}
