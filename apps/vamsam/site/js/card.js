// What's painted on a portrait's card: the photo (or a monogram for someone
// without one) and their name and years below. Frames, light and movement are
// the scene's job. Sizes are in the scene's units; `words` is how far the
// writing reaches below the photo.

export const CARD = { w: 1.32, h: 2.02, photoW: 1, photoH: 1.3333, photoY: 0.2, words: 0.42 };

const HUES = [22, 38, 160, 190, 215, 250, 285, 325, 350];
export const hueOf = (seed) => HUES[Math.floor(seed * HUES.length) % HUES.length];
export const initials = (name) => (String(name || "").match(/\p{L}[\p{L}\p{M}]*/gu) || []).map((w) => [...new Intl.Segmenter().segment(w)][0].segment.toUpperCase()).filter((_, i, a) => i === 0 || i === a.length - 1).join("");

function cover(g, img, x, y, w, h) {
  const iw = img.videoWidth || img.naturalWidth, ih = img.videoHeight || img.naturalHeight, s = Math.max(w / iw, h / ih);
  g.drawImage(img, x + (w - iw * s) / 2, y + (h - ih * s) / 2, iw * s, ih * s);
}

export function drawCard(canvas, p, img, { dark, seed }) {
  const g = canvas.getContext("2d"), k = canvas.width / CARD.w;
  g.clearRect(0, 0, canvas.width, canvas.height);
  // A little bigger than the frame, so the picture can breathe inside it.
  const w = CARD.photoW * k * 1.04, h = CARD.photoH * k * 1.04, cx = canvas.width / 2, cy = (CARD.h / 2 - CARD.photoY) * k, x = cx - w / 2, y = cy - h / 2;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  if (img) cover(g, img, x, y, w, h);
  else {
    const hue = hueOf(seed), bg = g.createRadialGradient(cx, y + h * 0.35, 0, cx, cy, h * 0.8);
    bg.addColorStop(0, `hsl(${hue} 38% ${dark ? 34 : 62}%)`);
    bg.addColorStop(1, `hsl(${hue + 25} 45% ${dark ? 11 : 36}%)`);
    g.fillStyle = bg;
    g.fillRect(x, y, w, h);
    g.fillStyle = "rgba(255, 246, 226, .9)";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `500 ${0.4 * k}px Fraunces, Georgia, serif`;
    g.fillText(initials(p.name) || "?", cx, cy + 0.02 * k, w * 0.86);
  }
  g.restore();

  // The first name is what's read from across the room; the rest is smaller.
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const top = cy + (CARD.photoH / 2) * k, room = canvas.width * 0.98;
  const [first, ...more] = String(p.name || "").trim().split(/\s+/);
  const line = (text, y, px, weight, face, colour) => {
    do g.font = `${weight} ${px}px ${face}`; while (g.measureText(text).width > room && (px *= 0.94) > 0.08 * k);
    g.fillStyle = colour;
    g.fillText(text, cx, top + y * k, room);
  };
  if (!p.name) { line("Not known yet", 0.2, 0.13 * k, 500, "Inter, system-ui, sans-serif", dark ? "#c9c2dc" : "#5f5446"); return; }
  line(first, 0.245, 0.215 * k, 600, "Fraunces, Georgia, serif", dark ? "#fdf6e6" : "#2a2118");
  const rest = [more.join(" "), p.years].filter(Boolean);
  if (rest.length) line(rest.join("  ·  "), 0.385, 0.105 * k, 500, "Inter, system-ui, sans-serif", dark ? "#c9c2dc" : "#5f5446");
}
