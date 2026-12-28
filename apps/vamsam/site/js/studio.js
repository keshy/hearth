// The portrait studio. A photo is enough; movement and a voice are there for
// whoever wants them.
import { $, busy, button, el, icon, sure, toast } from "./dom.js";
import { isChild, isDead } from "./model.js";
import { loopPrompt, notice, OIL, whyNot } from "./ask.js";
import { base64, canRecord, framesOf, openImage, portraits, recorder, speechOf, stillFor } from "./media.js";
import { clipURL, dropClip, dropPhoto, dropVoice, makeVoice, paintPicture, photoURL, putClip, putPhoto, startLoop, voices } from "./store.js";
import { portrait } from "./portrait.js";
import { linkField } from "./link.js";

const stamp = () => Date.now().toString(36);

// notMade says why a loop is missing, and makes just the ones that failed again.
export function notMade(app, p, done = () => {}) {
  const failed = ["idle", "talk"].filter((k) => app.loops[p.loop?.[k]]?.state === "error");
  if (!failed.length) return null;
  const again = p.photo?.still && !isChild(p) && button("Try again", () => busy(again, "Starting…", async () => {
    for (const k of failed) await startLoop(p.loop[k], p.photo.still, loopPrompt(p, k, p.photo.oil ? "oil" : "photo"));
    await app.refresh();
    done();
  }));
  return el("div", { class: "note not-made" }, el("p", { text: `${failed.includes("idle") ? "The moving portrait" : "The talking part"} wasn't made. ${whyNot(app.loops[p.loop[failed[0]]].error)}` }), again);
}

export function studio(app, person, tab = "photo") {
  const d = $("sheet"), get = () => app.g.get(person.id), body = el("div", { class: "studio" });
  const tabs = [["photo", "Photo"], ["move", "Movement"], ["voice", "Voice"]].map(([k, label]) => button(label, () => show(k), "tab", { role: "tab", "data-tab": k }));
  function show(k) {
    tabs.forEach((t) => { t.setAttribute("aria-selected", String(t.dataset.tab === k)); t.disabled = !get().photo && t.dataset.tab === "move"; });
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
    [loop?.idle, loop?.talk, loop?.was?.idle, loop?.was?.talk].forEach(dropClip);
  }

  // ---------- movement ----------
  function moveTab() {
    const p = get(), st = app.loopState(p), making = st && (st.state === "queued" || st.state === "filming");
    if (making) return [portrait(app, p), el("p", { class: "making" }, el("span", { class: "spin" }), "Coming to life. It takes a minute or two; you can close this and it carries on.")];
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
    const both = el("input", { type: "checkbox" });
    both.checked = true;
    const cost = el("small", { class: "quiet" }), price = () => { cost.textContent = `About $${both.checked ? "1.28" : "0.64"} at Google's list price${oil && !p.photo.oil ? ", plus about 13¢ for the painting" : ""}. Up to 6 loops a day.`; };
    both.addEventListener("change", price);
    look.addEventListener("click", price);
    price();
    const go = button([icon("wand"), app.loop(p) ? "Make it again" : "Bring to life"], () => busy(go, "Starting…", async (say) => {
      const t = stamp(), now = get(), photo = { ...now.photo };
      now.manner = manner.value.trim();
      if (oil && !photo.oil) { say("Painting in oils…"); const key = `oil-${p.id}-${t}`; await paintPicture(key, OIL, [photo.key]); photo.oil = key; }
      const gone = [photo.still, !oil && photo.oil];
      if (!oil) delete photo.oil;
      say("Preparing the frame…");
      photo.still = `still-${p.id}-${t}`;
      await putPhoto(photo.still, await stillFor(await openImage(photoURL(photo.oil || photo.key))));
      const loop = { idle: `loop-${p.id}-${t}`, ...(both.checked && { talk: `loop-${p.id}-${t}-talk` }) };
      await startLoop(loop.idle, photo.still, loopPrompt(now, "idle", oil ? "oil" : "photo"));
      let missed = "";
      if (loop.talk) await startLoop(loop.talk, photo.still, loopPrompt(now, "talk", oil ? "oil" : "photo")).catch((e) => { missed = e.message; delete loop.talk; });
      // Until the new one is ready the portrait goes on moving as it did.
      const good = now.loop && (app.loop(now) ? (app.loops[now.loop.idle]?.state === "done" ? { idle: now.loop.idle, talk: now.loop.talk } : now.loop.was) : null);
      if (good) loop.was = good;
      await app.commit([{ id: p.id, set: { photo, loop, manner: now.manner } }]);
      gone.forEach((k) => k && dropPhoto(k));
      if (missed) toast(`It will move, but not while talking: ${missed}`, 7000);
      show("move");
    }), "primary");
    return [portrait(app, p), notMade(app, p, () => show("move")), look, el("label", {}, "How do they move? (if you like)", manner), el("div", { class: "row wrap" }, watch, file), linkField({ want: "recording", label: "Or paste a link to a video", use: (f, say) => { say("Watching…"); return study(f); } }), el("label", { class: "check" }, both, "Also one for when they're talking"), el("div", { class: "row end" }, cost, go)];
  }

  // ---------- voice ----------
  function voiceTab() {
    const p = get(), made = app.voiceOf(p), clip = p.voice?.clip;
    let mic = null;
    const file = el("input", { type: "file", accept: "audio/*,video/*", hidden: true, onchange: () => file.files[0] && busy(up, "Listening…", () => keep(file.files[0])) });
    const up = button([icon("play"), "Choose a recording or video"], () => file.click(), clip ? "" : "primary");
    const rec = canRecord && button([icon("mic"), "Record now"], async () => {
      if (mic) { const m = mic; mic = null; rec.classList.remove("live"); rec.lastChild.textContent = "Record now"; const b = await m.stop(); if (b) busy(rec, "Listening…", () => keep(b)); return; }
      try { mic = await recorder({ most: 120000, onLevel: (l) => rec.style.setProperty("--level", l), onQuiet: () => mic && rec.click() }); rec.classList.add("live"); rec.lastChild.textContent = "Stop"; } catch (e) { toast(e.message, 7000); }
    });
    d.addEventListener("close", () => { mic?.cancel(); mic = null; }, { once: true });
    async function keep(blob) {
      const s = await speechOf(blob, 120);
      if (!s) throw new Error("there's no speech I can hear in that");
      const key = `voice-${p.id}-${stamp()}`, old = get().voice?.clip;
      await putClip(key, s.blob);
      await app.commit([{ id: p.id, set: { voice: { ...get().voice, clip: key, at: Date.now(), seconds: Math.round(s.seconds) } } }]);
      dropClip(old);
      show("voice");
      // How they speak, for the stock voice and for what the portrait says.
      const short = await speechOf(s.blob, 45, 16000), v = await notice(p, { speech: await base64(short.blob) }).catch(() => null);
      if (v?.style || v?.stock) { await app.commit([{ id: p.id, set: { voice: { ...get().voice, ...(v.style && { style: v.style }), ...(v.stock && { stock: v.stock }) } } }]); if (d.open && body.querySelector("audio")) show("voice"); }
    }
    const child = isChild(p), agreed = el("input", { type: "checkbox", onchange: () => { make.disabled = !agreed.checked; } });
    const consent = isDead(p) ? `The family is happy for ${p.name}'s voice to be used this way, and we have the right to use this recording.` : p.id === app.mine ? "This is my voice, and I agree to a copy of it being made." : `${p.name} knows what this is and has agreed to a copy of their voice being made.`;
    const make = button(made ? "Make it again" : "Make their voice", () => busy(make, "Making their voice…", async () => {
      await makeVoice(made || p.id, [clip], `${consent} (said by ${app.g.get(app.me.person).name}, ${new Date().toISOString().slice(0, 10)})`);
      app.voice = await voices();
      show("voice");
      toast(`${p.name.split(/\s+/)[0]}'s portrait has their voice now.`);
    }), "primary");
    make.disabled = true;
    const short = p.voice?.seconds < 10;
    return [
      el("p", { class: "quiet", text: "A minute or two of them speaking on their own, without music or other voices, is best. The recording is kept for the family to hear, whatever you do with it." }),
      clip && el("audio", { controls: true, preload: "metadata", src: clipURL(clip, p.voice.at) }),
      p.voice?.style && el("p", { class: "quiet", text: `Sounds: ${p.voice.style}` }),
      el("div", { class: "row wrap" }, up, file, rec || ""),
      linkField({ want: "recording", label: "Or paste a link to a recording or video", use: (f, say) => { say("Listening…"); return keep(f); } }),
      clip && el("section", { class: "own-voice" }, el("h3", { text: "Let the portrait speak in it" }),
        child ? el("p", { class: "quiet", text: "Children's voices aren't copied. Their portrait uses a ready-made voice." })
          : !app.voice.ready ? el("p", { class: "quiet" }, "This uses ElevenLabs. Add your key once, under ", el("a", { href: app.voice.setup || "#", target: "_blank", rel: "noopener", text: "Family voices on the admin page" }), ". Until then the portrait speaks in the closest ready-made voice.")
            : short ? el("p", { class: "quiet", text: "This recording is under 10 seconds, which is too short to make a voice from." })
              : [made && el("p", { class: "good", text: "Made. The portrait speaks in their own voice." }), el("label", { class: "check" }, agreed, consent), el("p", { class: "quiet", text: "The recording is sent to ElevenLabs, who keep the voice in your account until it's deleted here." }), el("div", { class: "row end" },
                made && sure("Delete the voice", "Tap again to delete it", (b) => busy(b, "Deleting…", async () => { await dropVoice(made); app.voice = await voices(); show("voice"); })), make)]),
    ];
  }
}
