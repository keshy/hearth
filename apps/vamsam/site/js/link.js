// A link in place of a file: to a photo, video or recording online, or
// something shared from Google Photos, Drive or Dropbox. The home server
// fetches it, and from there it's treated like a file chosen on the device.
import { busy, button, el } from "./dom.js";
import { linkThumb, openLink } from "./store.js";

const addressIn = (text) => String(text).match(/https?:\/\/\S+/)?.[0] || "";

// linkField calls use(blob, say) with what the link led to. want is "picture"
// or "recording".
export function linkField({ want, label = "Or paste a link to a photo", use }) {
  const input = el("input", { type: "url", inputmode: "url", autocomplete: "off", placeholder: "Google Photos, or any web link", "aria-label": label });
  const album = el("div", { class: "album", hidden: true }), note = el("p", { class: "note", role: "alert", hidden: true });
  const get = button("Get it", () => go()), box = el("div", { class: "from-link" }, el("label", {}, label, el("div", { class: "row" }, input, get)), note, album);
  const open = () => box.isConnected && box.closest("dialog")?.open;
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
  // Sharing often copies a line of text around the link; take only the link.
  input.addEventListener("paste", (e) => { const url = addressIn(e.clipboardData?.getData("text") || ""); if (url && !get.disabled) { e.preventDefault(); input.value = url; go(); } });

  function go() {
    if (get.disabled) return;
    const url = addressIn(input.value) || input.value.trim();
    if (!url) { input.focus(); return; }
    album.hidden = true;
    fetchFrom(url);
  }

  // What went wrong is said here, next to the link it's about.
  const fetchFrom = (url) => busy(get, "Fetching…", async (say) => {
    note.hidden = true;
    album.inert = true;
    try {
      const got = await openLink(url, want);
      if (!open()) return;
      if (!(got instanceof Blob)) { choose(got); return; }
      await use(got, say);
      album.hidden = true;
      input.value = "";
    } catch (e) {
      console.warn(e);
      note.textContent = e.message[0].toUpperCase() + e.message.slice(1) + (/[.!?]$/.test(e.message) ? "" : ".");
      note.hidden = false;
      note.scrollIntoView({ block: "nearest" });
    } finally { album.inert = false; }
  });

  function choose({ title, items }) {
    album.replaceChildren(...items.map((it, i) => button(el("img", { src: linkThumb(it.url), alt: "", loading: "lazy" }), () => fetchFrom(it.url), "shot", { "aria-label": `${it.video ? "Video" : "Photo"} ${i + 1} of ${items.length}` })));
    album.setAttribute("aria-label", title || "Shared album");
    album.hidden = false;
    album.scrollIntoView({ block: "nearest" });
  }
  return box;
}
