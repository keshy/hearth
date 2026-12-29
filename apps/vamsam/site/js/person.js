// The panel about one person: who they were, their family, and everything
// that can be done with them.
import { personRow } from "./row.js";
import { $, busy, button, el, icon, sure, toast } from "./dom.js";
import { addRelative, goodDate, isChild, isDead, linkRelative, PLAIN, RELATIVES, unlink, years } from "./model.js";
import { nameMatch, partSteps } from "./match.js";
import { lookUp, writeStory } from "./ask.js";
import { portrait } from "./portrait.js";
import { placeText } from "./home.js";
import { placeField } from "./placefield.js";
import { notMade, studio } from "./studio.js";
import { dropClip, dropPhoto, dropVoice } from "./store.js";

const paragraphs = (t) => String(t).split(/\n+/).filter(Boolean).map((x) => el("p", { text: x }));

export function renderPerson(app, p) {
  const g = app.g, rel = app.kin(p.id), first = (p.name || "them").split(/\s+/)[0], st = app.loopState(p);
  const making = st && (st.state === "queued" || st.state === "filming");
  const line = [p.work, p.place].filter(Boolean).join(" · ");
  const out = [
    el("div", { class: "panel-top" }, rel && el("span", { class: "chip", text: rel === "you" ? "You" : `Your ${rel}` }), el("span", { class: "grow" }), button(icon("close"), () => app.go(""), "round", { "aria-label": "Close" })),
    el("button", { type: "button", class: "portrait-button", "aria-label": p.photo ? "Change the portrait" : "Add a photo", onclick: () => studio(app, p, p.photo ? "move" : "photo") }, portrait(app, p), !p.photo && el("span", { class: "add-photo" }, icon("photo"), "Add a photo")),
    el("h2", { class: "name", text: p.name || "Not known yet" }),
    p.aka && el("p", { class: "aka", text: `“${p.aka}”` }),
    el("p", { class: "facts-line", text: [years(p), line].filter(Boolean).join("  ·  ") }),
    p.home && button([icon("pin"), `${isDead(p) ? "Lived" : "Lives"} in ${placeText(p.home)}`], () => app.go(`map/${p.id}`), "text lives", { "aria-label": `${placeText(p.home)}: see it on the map` }),
    making && el("p", { class: "making" }, el("span", { class: "spin" }), "Coming to life. It takes a minute or two, and you can close this."),
    notMade(app, p),
    p.name && el("div", { class: "actions" },
      button([icon("talk"), "Talk"], () => app.go(`talk/${p.id}`), "primary"),
      button([icon("wand"), app.loop(p) ? "Portrait" : "Bring to life"], () => studio(app, p, p.photo ? "move" : "photo")),
      button([icon("edit"), "Edit"], () => editSheet(app, p))),
    addFamily(app, p),
    story(app, p, first),
    family(app, p),
    found(app, p),
    el("footer", {},
      p.all.length > 1 && sure(`Not one person? Part ${first} from the other tree`, "Tap again to part them", () => app.commit(partSteps(g, p.id)), "text"),
      app.mine !== p.id && sure(`Remove ${first} from the tree`, "Tap again to remove for good", (b) => busy(b, "Removing…", () => remove(app, p)))),
  ];
  return out.filter(Boolean);
}

// ---------- adding family: tap who, type a name ----------
function addFamily(app, p) {
  const g = app.g, form = el("form", { class: "quick", hidden: true });
  const full = p.parents.map(g.get).filter((x) => x.name).length > 1;
  const chips = RELATIVES.filter(([r]) => r !== "partner" && !(full && (r === "mother" || r === "father"))).map(([r, label]) => button(label, () => open(r, label), "chip pick", { "data-rel": r }));
  let rel = "";
  const name = el("input", { maxlength: 80, "aria-label": "Name", autocomplete: "off", autocapitalize: "words", oninput: same });
  const born = el("input", { maxlength: 10, "aria-label": "Year born", placeholder: "Born (if known)", inputmode: "numeric" });
  const here = el("div", { class: "here" }), go = el("button", { class: "primary", text: "Add" });
  function open(r, label) {
    rel = r;
    chips.forEach((c) => c.classList.toggle("on", c.dataset.rel === r));
    form.hidden = false;
    name.placeholder = `${label}'s name`;
    go.lastChild.textContent = `Add ${label.toLowerCase()}`;
    name.focus();
    same();
  }
  // Already in the tree? Then link them rather than add them twice.
  function same() {
    const q = name.value.trim(), near = q.length < 3 ? [] : g.list(app.tree).filter((x) => x.name && x.id !== p.id && !p.parents.includes(x.id) && !p.children.includes(x.id) && !p.partners.includes(x.id) && nameMatch({ name: q }, x) >= 0.7).slice(0, 2);
    here.replaceChildren(...near.map((x) => button([icon("link"), `It's ${x.name}${app.kin(x.id) ? `, your ${app.kin(x.id)}` : ""}, already here`], (e) => busy(e.currentTarget, "Linking…", () => app.commit(linkRelative(g, p.id, rel, x.id))), "text")));
  }
  form.append(el("div", { class: "row" }, name, born), here, go);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!name.value.trim()) { name.focus(); return; }
    if (born.value.trim() && !goodDate(born.value)) { toast("Write the date like 1952, 1952-08 or 1952-08-15."); born.focus(); return; }
    busy(go, "Adding…", async () => {
      const who = name.value.trim(), r = addRelative(g, p.id, rel, { name: who, born: goodDate(born.value) });
      name.value = born.value = "";
      name.blur(); born.blur();
      form.hidden = true;
      await app.commit(r.steps);
      const also = r.also.filter(Boolean);
      toast(`Added ${who}.${also.length ? ` Linked to ${also.join(" and ")} too.` : ""}`);
    });
  });
  return el("section", { class: "add" }, el("h3", { text: "Add their" }), el("div", { class: "chips" }, chips), form);
}

// ---------- their story ----------
function story(app, p, first) {
  const enough = p.about || p.facts?.length || p.work;
  if (!p.story && !p.about && !p.name) return null;
  const body = el("div", { class: "prose" }, paragraphs(p.story || p.about || ""));
  const write = button(p.story ? "Write it again" : "Write their story", (e) => busy(e.currentTarget, "Writing…", async () => {
    const s = await writeStory(app.g, p, (t) => body.replaceChildren(...paragraphs(t)));
    await app.commit([{ id: p.id, set: { story: s } }]);
  }), "text");
  return el("section", {}, el("h3", { text: "Story" }), p.story || p.about ? body : [el("p", { class: "quiet", text: `What do you remember about ${first}? A saying, a dish, a habit. Anything helps their portrait talk like them.` }), body],
    el("div", { class: "row links" }, button(p.about ? "Add a memory" : "Write a memory", () => memorySheet(app, p), "text"), enough && write));
}

function memorySheet(app, p) {
  const d = $("sheet"), t = el("textarea", { rows: 6, maxlength: 4000, "aria-label": "Memory", placeholder: "She sang while she cooked, and never let anyone leave without eating…" });
  const save = button("Keep it", () => busy(save, "Keeping…", async () => {
    if (!t.value.trim()) return;
    await app.commit([{ id: p.id, set: { about: [app.g.get(p.id).about, t.value.trim()].filter(Boolean).join("\n").slice(0, 12000) } }]);
    d.close();
  }), "primary");
  d.replaceChildren(el("header", {}, el("h2", { text: `Remembering ${p.name}` }), button(icon("close"), () => d.close(), "round", { "aria-label": "Close" })), t, el("div", { class: "row end" }, save));
  d.showModal();
  t.focus();
}

// ---------- their family ----------
function family(app, p) {
  const g = app.g, groups = [["Parents", p.parents], [p.partners.length > 1 ? "Married to" : "Partner", p.partners], ["Children", p.children], ["Brothers and sisters", g.siblings(p.id)]].filter(([, l]) => l.length);
  if (!groups.length) return null;
  const age = (a, b) => (g.get(a).born || "9999").localeCompare(g.get(b).born || "9999");
  return el("section", {}, groups.map(([title, ids]) => [el("h3", { text: title }), el("div", { class: "people-list" }, [...ids].sort(age).map((x) => personRow(app, g.get(x), () => app.go(`p/${x}`))))]));
}

// ---------- what the world knows ----------
// What a search turned up stays until each is answered or the page is closed.
const turnedUp = new Map(); // person → {hint, summary, findings, more}

function found(app, p) {
  if (!p.name) return null;
  const facts = p.facts || [], results = el("div", { class: "findings" }), before = turnedUp.get(p.id);
  const link = (f) => f.url && el("a", { href: f.url, target: "_blank", rel: "noopener noreferrer", text: f.title || new URL(f.url).hostname });
  const keep = (f) => app.commit([{ id: p.id, set: { facts: [...(app.g.get(p.id).facts || []), { text: f.text, url: f.url, title: f.title }] } }]);
  const hint = el("input", { maxlength: 300, value: before?.hint || "", "aria-label": "Anything that narrows it down", placeholder: "A school, an employer, a town…" });
  function show(r) {
    const answered = (f) => { r.findings = r.findings.filter((x) => x !== f); };
    results.replaceChildren(...[el("p", { class: "quiet", text: r.summary || "Nothing certain turned up." }),
      ...r.findings.map((f) => {
        const card = el("article", { class: `finding ${f.sure}` }, el("span", { class: "sureness", text: f.sure === "strong" ? "Likely them" : "Maybe them" }), el("p", { text: f.text }), f.why && el("small", { text: f.why }), link(f),
          el("div", { class: "row" }, button("Yes, keep this", (e) => busy(e.currentTarget, "Keeping…", async () => { answered(f); try { await keep(f); } catch (err) { r.findings.push(f); throw err; } card.remove(); })), button("Not them", () => { answered(f); card.remove(); }, "text")));
        return card;
      }),
      r.more.length > 0 && el("p", { class: "quiet", text: `It would help to know: ${r.more.join("; ")}.` })].filter(Boolean));
  }
  const look = button([icon("globe"), "Look them up"], () => busy(look, "Searching the web…", async (say) => {
    results.replaceChildren();
    let n = 0;
    const r = { hint: hint.value.trim(), ...(await lookUp(app.g, p, hint.value.trim(), () => { if (++n === 3) say("Reading what turned up…"); })) };
    turnedUp.set(p.id, r);
    show(r);
  }));
  if (before) show(before);
  return el("section", {}, el("h3", { text: "What's known" }),
    facts.length > 0 && el("ul", { class: "facts" }, facts.map((f) => el("li", {}, el("span", { text: f.text }), " ", link(f), button(icon("close"), () => app.commit([{ id: p.id, set: { facts: facts.filter((x) => x !== f) } }]), "tiny", { "aria-label": "Remove this" })))),
    isChild(p) ? el("p", { class: "quiet", text: "Children aren't looked up on the internet." }) : [el("p", { class: "quiet", text: "Search old papers, records and pages for them. Nothing is kept until you say it's them." }), hint, look], results);
}

// ---------- editing ----------
function editSheet(app, p) {
  const d = $("sheet"), f = {};
  const field = (k, label, more = {}) => { f[k] = more.rows ? el("textarea", { ...more, value: p[k] || "" }) : el("input", { maxlength: 120, ...more, value: p[k] || "" }); return el("label", {}, label, f[k]); };
  const sex = el("select", {}, [["", "Not said"], ["f", "Woman or girl"], ["m", "Man or boy"]].map(([v, t]) => el("option", { value: v, selected: v === (p.sex || "") }, t)));
  const dead = el("input", { type: "checkbox" });
  dead.checked = isDead(p);
  const lives = placeField({ home: p.home, label: "Lives in" });
  const links = [["parents", "Parent"], ["partners", "Partner"], ["children", "Child"]].flatMap(([k, label]) => p[k].map((x) => [label, app.g.get(x)]));
  const save = el("button", { class: "primary", text: "Save" });
  const form = el("form", {}, field("name", "Name", { required: true, maxlength: 80 }), field("aka", "Also called"), el("label", {}, "Sex", sex),
    el("div", { class: "row" }, field("born", "Born", { placeholder: "1952 or 1952-08-15" }), field("died", "Died", { placeholder: "Year or date" })),
    el("label", { class: "check" }, dead, "Has died"), el("label", {}, "Lives in, or lived last", lives.node), el("div", { class: "row" }, field("place", "From"), field("work", "Work")),
    field("about", "What we remember", { rows: 5, maxlength: 12000 }), p.story && field("story", "Story", { rows: 6, maxlength: 4000 }),
    links.length > 0 && el("details", {}, el("summary", { text: "Fix a wrong link" }), links.map(([label, x]) => el("div", { class: "row links" }, el("span", { class: "grow", text: `${label}: ${x.name || "Not known yet"}` }), sure("Unlink", "Tap again", (b) => busy(b, "Unlinking…", async () => { await app.commit(unlink(app.g, p.id, x.id)); d.close(); }))))),
    el("div", { class: "row end" }, save));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    for (const k of ["born", "died"]) if (f[k].value.trim() && !goodDate(f[k].value)) { toast("Write dates like 1952, 1952-08 or 1952-08-15."); f[k].focus(); return; }
    const set = Object.fromEntries(PLAIN.filter((k) => f[k] && f[k].value.trim() !== (p[k] || "")).map((k) => [k, f[k].value.trim()]));
    if (sex.value !== (p.sex || "")) set.sex = sex.value;
    if ((dead.checked || !!f.died.value.trim()) !== isDead(p)) set.dead = dead.checked || !!f.died.value.trim();
    busy(save, "Saving…", async () => {
      const home = await lives.value();
      if (JSON.stringify(home) !== JSON.stringify(p.home || null)) set.home = home;
      if (Object.keys(set).length) await app.commit([{ id: p.id, set }]);
      d.close();
    });
  });
  d.replaceChildren(el("header", {}, el("h2", { text: `About ${p.name || "them"}` }), button(icon("close"), () => d.close(), "round", { "aria-label": "Close" })), form);
  d.showModal();
}

async function remove(app, p) {
  if (app.profiles.some((x) => p.all.includes(x.person))) throw new Error(`${p.name} uses Vamsam, so they stay in the tree`);
  // The voice first: it's in the ElevenLabs account, and must not be forgotten there.
  for (const id of p.all) if (app.voice.voices[id]) await dropVoice(id);
  const raw = p.all.map((id) => app.g.raw.get(id));
  app.go("");
  await app.commit(p.all.map((id) => ({ id, gone: true })));
  for (const r of raw) {
    [r.photo?.key, r.photo?.thumb, r.photo?.oil, r.photo?.still].forEach(dropPhoto);
    [r.loop?.idle, r.loop?.talk, r.loop?.was?.idle, r.loop?.was?.talk, r.voice?.clip].forEach(dropClip);
    localStorage.removeItem(`vamsam.talk.${r.id}`);
  }
  toast(`${p.name || "They"} was removed, with their photos and recordings.`);
}
