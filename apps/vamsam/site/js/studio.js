// The portrait studio. A photo is enough; movement and a voice are there for
// whoever wants them.
import { $, busy, button, el, icon, sure, toast } from "./dom.js";
import { clipsOf, isChild, isDead } from "./model.js";
import { actPrompt, loopPrompt, notice, OIL, whyNot } from "./ask.js";
import { base64, canRecord, framesOf, openImage, portraits, recorder, speechOf, stillFor } from "./media.js";
import { createSpeaker } from "./speak.js";
import { clipURL, dropClip, dropPhoto, dropVoice, makeVoice, paintPicture, photoURL, putClip, putPhoto, startLoop, voices } from "./store.js";
import { portrait, speakingPortrait } from "./portrait.js";
import { linkField } from "./link.js";

const stamp = () => Date.now().toString(36);
const filming = (st) => st?.state === "queued" || st?.state === "filming";

function filmError(st) {
  if (st?.state === "missing") return "The home server no longer has this clip. You can try again.";
  if (st?.state === "error") return whyNot(st.error) || "The video model couldn't make the clip.";
  return "";
}

// notMade says why the idle loop is missing, and offers to make it again.
export function notMade(app, p, done = () => {}) {
  const error = filmError(app.loopState(p));
  if (!error) return null;
  const again = p.photo?.still && !isChild(p) && button("Try again", () => busy(again, "Starting…", async () => {
    await startLoop(p.loop.idle, p.photo.still, loopPrompt(p, p.photo.oil ? "oil" : "photo"));
    await app.refresh();
    done();
  }));
  return el("div", { class: "note not-made" }, el("p", { text: `The moving portrait wasn't made. ${error}` }), again);
}

export function studio(app, person, tab = "photo") {
  const d = $("sheet"), get = () => app.g.get(person.id), body = el("div", { class: "studio" });
  const tabs = [["photo", "Photo"], ["move", "Movement"], ["voice", "Voice"]].map(([k, label]) => button(label, () => show(k), "tab", { role: "tab", "data-tab": k }));
  const nothing = () => {};
  let leave = nothing, refresh = nothing, changingMovement = false;
  const changed = () => { if (d.open && body.isConnected) refresh(); };
  d.addEventListener("vamsam:refresh", changed);
  d.addEventListener("close", () => {
    d.removeEventListener("vamsam:refresh", changed);
    leave();
    leave = refresh = nothing;
  }, { once: true });
  function show(k) {
    leave();
    leave = refresh = nothing;
    const p = get();
    if (!p) { d.close(); return; }
    if (k === "move" && !p.photo) k = "photo";
    tabs.forEach((t) => { t.setAttribute("aria-selected", String(t.dataset.tab === k)); t.disabled = !p.photo && t.dataset.tab === "move"; });
    body.replaceChildren(...{ photo: photoTab, move: moveTab, voice: voiceTab }[k]().filter(Boolean));
  }
  d.replaceChildren(el("header", {}, el("h2", { text: `${person.name}'s portrait` }), button(icon("close"), () => d.close(), "round", { "aria-label": "Close" })), el("div", { class: "tabs", role: "tablist" }, tabs), body);
  show(tab);
  d.showModal();

  // ---------- photo ----------
  function photoTab() {
    const p = get(), pick = el("input", { type: "file", accept: "image/*", hidden: true, onchange: () => pick.files[0] && crop(pick.files[0]) });
    const drop = el("div", { class: "drop", ondragover: (e) => { e.preventDefault(); drop.classList.add("over"); }, ondragleave: () => drop.classList.remove("over"), ondrop: (e) => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files[0]) crop(e.dataTransfer.files[0]); } },
      p.photo ? portrait(app, p) : icon("photo"), button(p.photo ? "Choose another photo" : "Choose a photo", () => pick.click(), "primary"), pick,
      el("p", { class: "quiet", text: "An old print photographed with your phone is fine. A clear face, looking at the camera, moves best." }));
    return [drop, linkField({ want: "picture", use: crop }), p.photo && sure("Remove the photo", "Tap again to remove it", (b) => busy(b, "Removing…", async () => {
      const { photo, loop } = get();
      await app.commit(p.all.map((id) => ({ id, set: { photo: null, loop: null } })));
      wipe(photo, loop);
      show("photo");
    }))];
  }

  async function crop(file) {
    let img;
    try { img = await openImage(file); } catch (e) { toast(e.message); return; }
    const iw = img.naturalWidth, ih = img.naturalHeight, widest = Math.min(iw, ih * 0.75);
    let w = widest, x = (iw - w) / 2, y = Math.max(0, (ih - w * 4 / 3) * 0.3), drag = null;
    const pic = el("img", { src: img.src, alt: "", draggable: "false" }), frame = el("div", { class: "crop", tabindex: 0, "aria-label": "Drag to place the face; use the slider to zoom" }, pic);
    const blobURL = URL.createObjectURL(file);
    pic.src = blobURL;
    const place = () => {
      x = Math.min(iw - w, Math.max(0, x)); y = Math.min(ih - w * 4 / 3, Math.max(0, y));
      const s = frame.clientWidth / w;
      Object.assign(pic.style, { width: `${iw * s}px`, height: `${ih * s}px`, transform: `translate(${-x * s}px, ${-y * s}px)` });
    };
    const zoom = el("input", { type: "range", min: 1, max: 6, step: 0.01, value: 1, "aria-label": "Zoom", oninput: () => { const next = widest / Number(zoom.value); x += (w - next) / 2; y += ((w - next) * 4 / 3) / 2; w = next; place(); } });
    frame.addEventListener("pointerdown", (e) => { frame.setPointerCapture(e.pointerId); drag = [e.clientX, e.clientY]; });
    frame.addEventListener("pointermove", (e) => { if (!drag) return; const s = w / frame.clientWidth; x -= (e.clientX - drag[0]) * s; y -= (e.clientY - drag[1]) * s; drag = [e.clientX, e.clientY]; place(); });
    frame.addEventListener("pointerup", () => { drag = null; });
    frame.addEventListener("wheel", (e) => { e.preventDefault(); zoom.value = Number(zoom.value) * Math.exp(-e.deltaY * 0.002); zoom.dispatchEvent(new Event("input")); }, { passive: false });
    frame.addEventListener("keydown", (e) => { const m = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (m) { e.preventDefault(); x += m[0] * w * 0.03; y += m[1] * w * 0.03; place(); } });
    const save = button("Hang it on the wall", () => busy(save, "Hanging…", async () => {
      const t = stamp(), key = `photo-${person.id}-${t}`, thumb = `thumb-${person.id}-${t}`, cut = await portraits(img, { x, y, w }), old = get();
      await Promise.all([putPhoto(key, cut.photo), putPhoto(thumb, cut.thumb)]);
      // A new photo starts still; the old loop was of another picture.
      await app.commit([...old.all.slice(1).filter((id) => app.g.raw.get(id).photo).map((id) => ({ id, set: { photo: null, loop: null } })), { id: person.id, set: { photo: { key, thumb }, loop: null } }]);
      wipe(old.photo, old.loop);
      URL.revokeObjectURL(blobURL);
      show("move");
    }), "primary");
    body.replaceChildren(el("p", { class: "quiet", text: "Drag so the face sits in the upper middle." }), frame, zoom, el("div", { class: "row end" }, button("Back", () => show("photo"), "text"), save));
    requestAnimationFrame(place);
  }

  function wipe(photo, loop) {
    [photo?.key, photo?.thumb, photo?.oil, photo?.still].forEach(dropPhoto);
    clipsOf(loop).forEach(dropClip);
  }

  // ---------- movement ----------
  async function makeMovement(b, fn) {
    if (changingMovement) return;
    changingMovement = true;
    try { await busy(b, "Starting…", fn); } finally { changingMovement = false; }
  }

  function moveTab() {
    const p = get();
    if (filming(app.loopState(p))) {
      refresh = () => {
        const now = get();
        if (!now?.photo || !filming(app.loopState(now))) show(now?.photo ? "move" : "photo");
      };
      return [portrait(app, p), el("p", { class: "making", role: "status" }, el("span", { class: "spin" }), "Coming to life. It takes a minute or two; you can close this and it carries on.")];
    }
    if (isChild(p)) return [portrait(app, p), el("p", { class: "quiet", text: "Google's video model doesn't animate children, so this portrait keeps its own gentle breath. That's all it needs." })];
    const look = el("div", { class: "looks", role: "radiogroup" }), manner = el("textarea", { rows: 3, maxlength: 500, value: p.manner || "", "aria-label": "How they moved", placeholder: "Raises one eyebrow before smiling. Adjusts her glasses…" });
    let oil = !!p.photo.oil;
    const pick = (v) => { oil = v; [...look.children].forEach((b, i) => b.setAttribute("aria-checked", String(!!i === v))); };
    look.append(button([el("b", { text: "As the photo" }), el("small", { text: "The picture itself moves" })], () => pick(false), "look", { role: "radio" }), button([el("b", { text: "Oil painting" }), el("small", { text: "Painted first, like the castle walls" })], () => pick(true), "look", { role: "radio" }));
    pick(oil);
    const file = el("input", { type: "file", accept: "video/*", hidden: true, onchange: () => file.files[0] && busy(watch, "Watching…", () => study(file.files[0])) });
    const watch = button([icon("play"), "Learn from a home video"], () => file.click());
    async function study(f) {
      const frames = await Promise.all((await framesOf(f)).map(base64)), sound = await speechOf(f, 60, 16000), v = await notice(p, { frames, speech: sound && await base64(sound.blob), words: manner.value.trim() });
      if (v.manner) manner.value = v.manner;
      if (sound && (v.style || v.stock)) await app.commit([{ id: p.id, set: { voice: { ...get().voice, ...(v.style && { style: v.style }), ...(v.stock && { stock: v.stock }) } } }]);
      toast(v.manner ? "Noted how they move. Change anything that's off." : "There wasn't much to go on in that one. A few words from you will do.");
    }
    const cost = el("small", { class: "quiet" }), price = () => { cost.textContent = `About $0.64 at Google's list price${oil && !p.photo.oil ? ", plus about 13¢ for the painting" : ""}, once. Playing it is free. Up to 20 a day.`; };
    look.addEventListener("click", price);
    price();
    const go = button([icon("wand"), app.loop(p) ? "Make it again" : "Bring to life"], () => makeMovement(go, async (say) => {
      const t = stamp(), now = get(), photo = { ...now.photo };
      const notes = manner.value.trim();
      if (oil && !photo.oil) { say("Painting in oils…"); const key = `oil-${p.id}-${t}`; await paintPicture(key, OIL, [photo.key]); photo.oil = key; }
      const gone = [photo.still, !oil && photo.oil];
      if (!oil) delete photo.oil;
      say("Preparing the frame…");
      photo.still = `still-${p.id}-${t}`;
      await putPhoto(photo.still, await stillFor(await openImage(photoURL(photo.oil || photo.key))));
      const loop = { idle: `loop-${p.id}-${t}` };
      await startLoop(loop.idle, photo.still, loopPrompt({ ...now, manner: notes }, oil ? "oil" : "photo"));
      // Until the new one is ready the portrait goes on moving as it did.
      const good = now.loop && (app.loop(now) ? (app.loops[now.loop.idle]?.state === "done" ? { idle: now.loop.idle, talk: now.loop.talk } : now.loop.was) : null);
      if (good) loop.was = good;
      // Expressions made from the same picture still fit.
      if (now.loop?.act && !!now.photo.oil === oil) Object.assign(loop, { act: now.loop.act, ...(now.loop.actWas && { actWas: now.loop.actWas }) });
      await app.commit([{ id: p.id, set: { photo, loop, manner: notes } }]);
      if (!loop.act) [now.loop?.act, now.loop?.actWas].forEach(dropClip);
      gone.forEach((k) => k && dropPhoto(k));
      if (d.open && body.contains(go)) show("move");
    }), "primary");

    const expressions = el("section", { class: "stack" });
    let shown = "";
    refresh = () => {
      const now = get();
      if (!now?.photo || isChild(now)) { show(now?.photo ? "move" : "photo"); return; }
      const st = app.actState(now), clip = app.act(now);
      const state = JSON.stringify([now.loop?.act, st, clip]);
      if (shown === state) return;
      shown = state;
      expressions.replaceChildren(...acting(now, st, clip, () => manner.value.trim()).filter(Boolean));
    };
    refresh();
    return [portrait(app, p), notMade(app, p, () => { if (d.open && body.contains(go)) show("move"); }), look, el("label", {}, "How do they move? (if you like)", manner), el("div", { class: "row wrap" }, watch, file), linkField({ want: "recording", label: "Or paste a link to a video", use: (f, say) => { say("Watching…"); return study(f); } }), el("div", { class: "row end" }, cost, go), expressions];
  }

  // The clip for when they speak: nods, eyebrows and glances, lips together.
  function acting(p, st, clip, notes) {
    const making = filming(st), error = filmError(st);
    const go = button([icon("wand"), error ? "Try again" : clip ? "Make them again" : "Add expressions"], () => makeMovement(go, async () => {
      const now = get(), photo = { ...now.photo }, t = stamp(), manner = notes();
      const key = error && now.loop?.act ? now.loop.act : `act-${p.id}-${t}`;
      if (!photo.still) { photo.still = `still-${p.id}-${t}`; await putPhoto(photo.still, await stillFor(await openImage(photoURL(photo.oil || photo.key)))); }
      await startLoop(key, photo.still, actPrompt({ ...now, manner }, photo.oil ? "oil" : "photo"));
      const was = [now.loop?.act, now.loop?.actWas].find((k) => app.loops[k]?.state === "done");
      await app.commit([{ id: p.id, set: { photo, loop: { ...now.loop, act: key, actWas: was }, manner } }]);
    }));
    return [el("h3", { text: "When they talk" }), el("p", { class: "quiet", text: clip ? "Choose Motion portrait to see their expressions as they speak." : "Add nods, raised eyebrows and glances for Motion portrait." }),
      clip && button("Try in Voice", () => show("voice"), "text"),
      making && el("p", { class: "making", role: "status" }, el("span", { class: "spin" }), "Learning their expressions. It takes a minute or two; you can close this and it carries on."),
      error && el("p", { class: "note", role: "status", text: `Their expressions weren't made. ${error}` }),
      !making && el("div", { class: "row end" }, el("small", { class: "quiet", text: "About $0.64, once. Playing it is free. Counts towards the 20 a day." }), go)];
  }

  // ---------- voice ----------
  // A voice of their own is made from a sample straight away, and the sample
  // isn't kept: what stays is a voice that can say anything.
  function voiceTab() {
    const p = get(), first = p.name.split(/\s+/)[0], made = app.voiceOf(p), old = p.voice?.clip;
    const speaker = createSpeaker({ onLevel: (l) => frame.style.setProperty("--voice", l.toFixed(3)) });
    const { frame, controls, stop: stopPortrait } = speakingPortrait(app, p, speaker);
    let mic = null;
    leave = () => { stopPortrait(); speaker.stop(); mic?.cancel(); mic = null; };

    const words = el("input", { maxlength: 300, value: p.id === app.mine ? "Hello! This is my portrait talking." : `Hello, it's ${first}. Come and sit with me.`, "aria-label": `Something for ${first} to say` });
    const hear = (text) => speaker.speak(app.g.get(p.id), app.voice.ready && app.voiceOf(app.g.get(p.id)), text);
    const say = el("form", { class: "row", onsubmit: (e) => { e.preventDefault(); speaker.unlock(); if (words.value.trim()) hear(words.value.trim()); } }, words, el("button", { class: made ? "primary" : "", "aria-label": "Say it" }, icon("play"), "Say it"));
    const out = [frame, controls, made && el("p", { class: "good centre", text: `${p.id === app.mine ? "Your" : `${first}'s`} portrait speaks in ${p.id === app.mine ? "your" : "their"} own voice. Type anything.` }), say];

    if (isChild(p)) return [...out, el("p", { class: "quiet", text: "Children's voices aren't copied, so this portrait uses a ready-made one." })];
    if (!app.voice.ready) return [...out, el("p", { class: "quiet" }, "This is a ready-made voice. To give them their own, add your ElevenLabs key once, under ", el("a", { href: app.voice.setup || "#", target: "_blank", rel: "noopener", text: "Family voices on the admin page" }), ".")];

    const note = el("p", { class: "note", role: "alert", hidden: true }), agreed = el("input", { type: "checkbox", onchange: () => { ways.disabled = !agreed.checked; } });
    const consent = isDead(p) ? `The family is happy for ${p.name}'s voice to be copied, and we have the right to use this recording.` : p.id === app.mine ? "This is my voice, and I agree to a copy of it being made." : `${p.name} knows what this is and has agreed to a copy of their voice being made.`;
    // Everything a sample goes through: heard, sent, learnt from, deleted.
    const copy = async (blob, step) => {
      note.hidden = true;
      speaker.unlock();
      let key = "";
      try {
        const s = await speechOf(blob, 120);
        if (!s) throw new Error("there's no speech I can hear in that");
        if (s.seconds < 10) throw new Error(`that's only ${Math.round(s.seconds)} seconds. It takes at least 10, and a minute is much better`);
        step("Learning their voice…");
        key = `voice-${p.id}-${stamp()}`;
        await putClip(key, s.blob);
        await makeVoice(made || p.id, [key], `${consent} (said by ${app.g.get(app.me.person).name}, ${new Date().toISOString().slice(0, 10)})`);
        app.voice = await voices();
        const { clip, seconds, ...kept } = get().voice || {};
        await app.commit([{ id: p.id, set: { voice: { ...kept, at: Date.now() } } }]);
        dropClip(clip);
        toast(`${first}'s portrait has their voice.`);
        // How they speak, for the way the portrait talks.
        speechOf(s.blob, 45, 16000).then(async (short) => notice(p, { speech: await base64(short.blob) })).then((v) => v.style && app.commit([{ id: p.id, set: { voice: { ...get().voice, style: v.style, ...(v.stock && { stock: v.stock }) } } }])).catch(() => {});
        if (d.open) { show("voice"); body.querySelector("form.row")?.requestSubmit(); }
      } catch (e) {
        console.warn(e);
        note.textContent = `That didn't work: ${e.message}.`;
        note.hidden = false;
        note.scrollIntoView({ block: "nearest" });
      } finally { dropClip(key); }
    };
    const file = el("input", { type: "file", accept: "audio/*,video/*", hidden: true, onchange: () => file.files[0] && busy(up, "Listening…", (step) => copy(file.files[0], step)) });
    const up = button([icon("play"), "Choose a recording or video"], () => file.click());
    const label = p.id === app.mine ? "Record yourself" : "Record them now";
    const rec = canRecord && button([icon("mic"), label], async () => {
      if (mic) { const m = mic; mic = null; rec.classList.remove("live"); rec.lastChild.textContent = label; read.hidden = true; const b = await m.stop(); if (b) busy(rec, "Listening…", (step) => copy(b, step)); return; }
      try { mic = await recorder({ most: 120000, onLevel: (l) => rec.style.setProperty("--level", l), onQuiet: () => mic && rec.click() }); rec.classList.add("live"); rec.lastChild.textContent = "I'm done"; read.hidden = false; } catch (e) { toast(e.message, 9000); }
    }, "primary");
    const read = el("blockquote", { hidden: true, text: "Speak for about a minute, the way you'd talk to family. If it helps: What was your street like when you were small? Who lived next door? What did the house smell of on a festival morning, and who was always late to eat?" });
    const again = old && button("Use the recording you added before", () => busy(again, "Listening…", async (step) => { const res = await fetch(clipURL(old, p.voice.at)); if (!res.ok) throw new Error("that recording is gone"); return copy(await res.blob(), step); }));
    const ways = el("fieldset", { class: "stack", disabled: true }, el("div", { class: "row wrap" }, rec || "", up, file, again || ""), read, linkField({ want: "recording", label: "Or paste a link to a recording or video of them", use: (f, step) => copy(f, step) }));
    const own = el(made ? "details" : "section", { class: "own-voice" }, made ? el("summary", { text: "Make it again, or delete it" }) : el("h3", { text: p.id === app.mine ? "Give it your voice" : `Give it ${first}'s own voice` }),
      el("p", { class: "quiet", text: "From a minute of them speaking on their own, the portrait learns their voice and can say anything in it. The sample goes to ElevenLabs to make the voice and is then deleted here, so keep your own copy of anything precious." }),
      el("label", { class: "check" }, agreed, consent), ways, note,
      made && el("div", { class: "row end" }, sure("Delete the voice", "Tap again to delete it", (b) => busy(b, "Deleting…", async () => { await dropVoice(made); app.voice = await voices(); show("voice"); }))));
    return [...out, own];
  }
}
