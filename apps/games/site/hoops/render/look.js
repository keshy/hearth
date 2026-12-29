// How each player looks: face, hair, jersey, shorts and shoes, all drawn here.
import * as THREE from "../vendor/three.module.js";

const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 2 ** 32; };
export const TONES = ["#5b3826", "#6b432c", "#7f5236", "#946242", "#a9734c", "#c69068", "#dcae88", "#ecc8a6"];
export const HAIR = ["shaved", "fade", "short", "curls", "afro"];
export const BEARDS = ["none", "stubble", "goatee", "full"];
export const HAIR_COLORS = ["#0d0a08", "#1c120c", "#3a2414", "#6b4524", "#b08850"];

/** A player's look: whatever the roster editor set, and otherwise a steady pick from his name. */
export function lookOf(p) {
  const h = (k) => hash(p.name + k), pick = (list, k) => Math.floor(h(k) * list.length);
  const tone = p.look?.tone ?? pick(TONES, "tone");
  return { tone, hair: p.look?.hair ?? pick(HAIR, "hair"), beard: p.look?.beard ?? pick(BEARDS, "beard"), hairColor: p.look?.hairColor ?? (tone > 4 ? 1 + Math.floor(h("hc") * 3) : 0), band: p.look?.band ?? h("band") < 0.12, sleeve: p.look?.sleeve ?? h("sleeve") < 0.18 };
}

const canvas = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });
const texture = (c, srgb = true) => { const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
const shade = (hex, k) => { const c = new THREE.Color(hex); return "#" + (k < 0 ? c.multiplyScalar(1 + k) : c.lerp(new THREE.Color("#fff"), k)).getHexString(); };
export const ink = (hex) => { const n = parseInt(hex.slice(1), 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 150 ? "#15161a" : "#ffffff"; };

// ---- Cloth and skin grain, shared by everyone --------------------------------------------------------
let grain;
function grains() {
  if (grain) return grain;
  const make = (size, draw) => { const c = canvas(size, size); draw(c.getContext("2d"), size); return texture(c, false); };
  const cloth = make(512, (g, n) => {
    g.fillStyle = "#808080"; g.fillRect(0, 0, n, n);
    // Long soft folds, mostly downward.
    for (let i = 0; i < 46; i++) { const x = hash("x" + i) * n, w = 8 + hash("w" + i) * 26, y = hash("y" + i) * n, l = 90 + hash("l" + i) * 260, up = i % 2; const f = g.createLinearGradient(x - w, 0, x + w, 0); const c = up ? "255,255,255" : "0,0,0"; f.addColorStop(0, `rgba(${c},0)`); f.addColorStop(0.5, `rgba(${c},.34)`); f.addColorStop(1, `rgba(${c},0)`); g.save(); g.translate(x, y); g.rotate((hash("r" + i) - 0.5) * 0.5); g.translate(-x, -y); g.fillStyle = f; g.beginPath(); g.ellipse(x, y, w, l / 2, 0, 0, 7); g.fill(); g.restore(); }
    g.fillStyle = "rgba(0,0,0,.16)"; for (let y = 0; y < n; y += 6) for (let x = (y / 6) % 2 ? 3 : 0; x < n; x += 6) g.fillRect(x, y, 2, 2);
  });
  const skin = make(256, (g, n) => { g.fillStyle = "#808080"; g.fillRect(0, 0, n, n); for (let i = 0; i < 5200; i++) { g.fillStyle = `rgba(${i % 2 ? "0,0,0" : "255,255,255"},${0.05 + hash("a" + i) * 0.14})`; g.beginPath(); g.arc(hash("u" + i) * n, hash("v" + i) * n, 0.5 + hash("s" + i) * 1.3, 0, 7); g.fill(); } });
  const curl = make(256, (g, n) => { g.fillStyle = "#555"; g.fillRect(0, 0, n, n); for (let i = 0; i < 2600; i++) { const v = Math.floor(hash("c" + i) * 190); g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1.5; g.beginPath(); g.arc(hash("p" + i) * n, hash("q" + i) * n, 1.5 + hash("o" + i) * 3, hash("m" + i) * 6, hash("m" + i) * 6 + 4); g.stroke(); } });
  skin.repeat.set(14, 14); curl.repeat.set(5, 2.5); cloth.repeat.set(1.5, 1);
  return (grain = { cloth, skin, curl });
}

// ---- Face ------------------------------------------------------------------------------------------------

function drawSkin(look, marks, detail) {
  const S = detail ? 512 : 1024, c = canvas(S, S), g = c.getContext("2d"), tone = TONES[look.tone], hair = HAIR_COLORS[look.hairColor];
  g.fillStyle = tone; g.fillRect(0, 0, S, S);
  const X = (u) => u * S, Y = (v) => (1 - v) * S, soft = (x, y, rx, ry, color, a) => { const f = g.createRadialGradient(0, 0, 0, 0, 0, 1); f.addColorStop(0, color + Math.round(a * 255).toString(16).padStart(2, "0")); f.addColorStop(1, color + "00"); g.save(); g.translate(x, y); g.scale(rx, ry); g.fillStyle = f; g.fillRect(-1, -1, 2, 2); g.restore(); };
  // Some unevenness, warmer at the joints and darker underneath.
  for (let i = 0; i < 70; i++) soft(hash("sx" + i) * S, hash("sy" + i) * S, S * 0.09, S * 0.07, i % 2 ? shade(tone, -0.25) : shade(tone, 0.12), 0.14);
  const [lx, ly] = [X(marks.eyeL[0]), Y(marks.eyeL[1])], [rx] = [X(marks.eyeR[0])], mid = (lx + rx) / 2, eye = Math.abs(rx - lx) / 2, mouth = Y(marks.mouth[1]), drop = mouth - ly;
  for (const x of [lx, rx]) {
    soft(x, ly, eye * 0.75, drop * 0.26, shade(tone, -0.45), 0.5);
    // Brow: short strokes following an arch.
    const out = Math.sign(x - mid);
    g.strokeStyle = hair; g.lineCap = "round";
    for (let i = 0; i < 46; i++) { const t = i / 45, bx = x + out * eye * (-0.50 + t * 1.12), by = ly - drop * (0.27 + 0.10 * Math.sin(t * 2.4) - 0.05 * t); g.globalAlpha = 0.55 + 0.4 * hash("br" + i); g.lineWidth = S * 0.0022 * (1.3 - t * 0.6); g.beginPath(); g.moveTo(bx, by + drop * 0.035); g.lineTo(bx + out * eye * 0.12, by - drop * 0.045 * (1 - t)); g.stroke(); }
    g.globalAlpha = 1;
  }
  soft(mid, mouth, eye * 0.95, drop * 0.15, look.tone < 4 ? "#7a3a34" : "#b8604f", 0.62);
  g.strokeStyle = shade(tone, -0.65); g.globalAlpha = 0.5; g.lineWidth = S * 0.0022; g.beginPath(); g.moveTo(mid - eye * 0.72, mouth); g.quadraticCurveTo(mid, mouth + drop * 0.03, mid + eye * 0.72, mouth); g.stroke(); g.globalAlpha = 1;
  // Beard, as many short hairs.
  const kind = BEARDS[look.beard];
  if (kind !== "none") {
    const n = { stubble: 9000, goatee: 6000, full: 20000 }[kind], a = kind === "stubble" ? 0.16 : 0.42;
    g.strokeStyle = hair; g.lineWidth = S * 0.0012;
    for (let i = 0; i < n; i++) {
      const u = (hash("bu" + i) - 0.5) * 2, v = hash("bv" + i), wide = kind === "goatee" ? 0.95 : 3.1, x = mid + u * eye * wide, y = mouth - drop * 0.24 + v * (S / 2 - mouth + drop * 0.3);
      const side = Math.abs(u) * wide, lip = Math.hypot((x - mid) / (eye * 0.8), (y - mouth) / (drop * 0.13)) < 1;
      if (lip || (side > 0.95 && y < mouth - drop * 0.05 + (side < 2 ? (2 - side) * drop * 0.34 : -(side - 2) * drop * 0.9)) || (side < 0.32 && y < mouth - drop * 0.06 && y > mouth - drop * 0.12)) continue;
      g.globalAlpha = a * (0.4 + 0.6 * hash("ba" + i)); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (hash("bx" + i) - 0.5) * 3, y + S * 0.006); g.stroke();
    }
    g.globalAlpha = 1;
  }
  // Scalp shadow under the hair, so a hairline never shows skin through it.
  if (HAIR[look.hair] !== "shaved") {
    g.fillStyle = hair;
    for (let x = 0; x < S; x += 2) { const front = Math.max(0, Math.cos(((x - mid) / S) * 2 * Math.PI)), line = S * (0.5 * (0.60 - 0.36 * Math.min(1, front * 1.25) ** 0.7)); const f = g.createLinearGradient(0, line - S * 0.02, 0, line + S * 0.015); f.addColorStop(0, hair); f.addColorStop(1, hair + "00"); g.fillStyle = f; g.fillRect(x, 0, 2, line + S * 0.015); }
  }
  return texture(c);
}

function drawEye(brown) {
  const c = canvas(128, 128), g = c.getContext("2d");
  g.fillStyle = "#e9e4dc"; g.fillRect(0, 0, 128, 128);
  const f = g.createRadialGradient(64, 64, 4, 64, 64, 28); f.addColorStop(0, "#050302"); f.addColorStop(0.42, "#050302"); f.addColorStop(0.5, brown); f.addColorStop(0.9, shade(brown, -0.5)); f.addColorStop(1, "#1a100a");
  g.fillStyle = f; g.beginPath(); g.arc(64, 64, 28, 0, 7); g.fill();
  g.fillStyle = "rgba(255,255,255,.9)"; g.beginPath(); g.arc(73, 55, 5, 0, 7); g.fill();
  return texture(c);
}

// ---- Kit ---------------------------------------------------------------------------------------------------

/** Colours for one side: at home in the main colour, away in the light one, never two alike. */
export function kitOf(team, away) {
  const { main, second, trim } = team.colors;
  return away ? { base: second, text: ink(second) === "#ffffff" ? "#ffffff" : main, edge: main, trim } : { base: main, text: ink(main) === "#ffffff" ? second : ink(main), edge: ink(main) === "#ffffff" ? second : ink(main), trim };
}

function pattern(g, style, w, h, kit) {
  g.save();
  const line = (a, b, c, d, t, color, alpha = 1) => { g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = t; g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); };
  if (style === "pinstripe") for (let x = 0; x < w; x += w / 44) line(x, 0, x, h, w * 0.0018, kit.edge, 0.38);
  if (style === "chevron") for (const cx of [w * 0.25, w * 0.75]) for (let i = 0; i < 3; i++) { g.globalAlpha = 0.22 - i * 0.05; g.strokeStyle = kit.trim; g.lineWidth = h * 0.045; g.beginPath(); g.moveTo(cx - w * 0.17, h * (0.70 + i * 0.09)); g.lineTo(cx, h * (0.82 + i * 0.09)); g.lineTo(cx + w * 0.17, h * (0.70 + i * 0.09)); g.stroke(); }
  if (style === "band") { g.globalAlpha = 0.95; g.fillStyle = kit.trim; g.fillRect(0, h * 0.80, w, h * 0.035); g.fillStyle = kit.edge; g.fillRect(0, h * 0.845, w, h * 0.014); }
  if (style === "peaks") { g.globalAlpha = 0.3; g.fillStyle = kit.trim; g.beginPath(); g.moveTo(0, h); for (let i = 0; i <= 20; i++) g.lineTo((i / 20) * w, h * (i % 2 ? 0.74 + 0.06 * hash("pk" + i) : 0.92)); g.lineTo(w, h); g.fill(); }
  if (style === "slash") for (const cx of [w * 0.25, w * 0.75]) line(cx - w * 0.16, h * 1.02, cx + w * 0.10, h * 0.42, h * 0.075, kit.trim, 0.55);
  if (style === "rays") for (const cx of [w * 0.25, w * 0.75]) for (let i = -5; i <= 5; i++) line(cx, h * 1.05, cx + i * w * 0.032, h * 0.45, h * 0.012, kit.trim, 0.32);
  if (style === "ring") for (const cx of [w * 0.25, w * 0.75]) { g.globalAlpha = 0.2; g.strokeStyle = kit.trim; g.lineWidth = h * 0.02; g.beginPath(); g.arc(cx, h * 0.50, h * 0.30, 0, 7); g.stroke(); }
  // Sides, on every style.
  g.globalAlpha = 1; g.fillStyle = style === "side" ? kit.trim : kit.edge;
  const t = style === "side" ? 0.05 : 0.018;
  for (const x of [0, 0.5, 1]) g.fillRect(w * (x - t / 2), h * 0.3, w * t, h);
  g.restore();
}

function letters(g, text, x, y, size, most, fill, edge, spread = 0) {
  g.font = `800 ${size}px "Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", Impact, sans-serif`;
  g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  const k = Math.min(1, most / g.measureText(text).width);
  g.save(); g.translate(x, y); g.scale(k, 1 + spread);
  if (edge) { g.lineWidth = size * 0.13; g.strokeStyle = edge; g.strokeText(text, 0, 0); }
  g.fillStyle = fill; g.fillText(text, 0, 0); g.restore();
}

function drawJersey(team, p, kit, detail) {
  const w = detail ? 1024 : 2048, h = w / 2, c = canvas(w, h), g = c.getContext("2d"), away = kit.base === team.colors.second;
  g.fillStyle = kit.base; g.fillRect(0, 0, w, h);
  pattern(g, team.jersey, w, h, kit);
  const front = w * 0.25, back = w * 0.75, edge = kit.trim === kit.base ? kit.edge : kit.trim;
  letters(g, (away ? team.city : team.name).toUpperCase(), front, h * 0.40, h * 0.12, w * 0.185, kit.text, null);
  letters(g, p.number, front, h * 0.63, h * 0.31, w * 0.15, kit.text, edge);
  const last = p.name.replace(/ (Jr\.|Sr\.|II|III|IV)$/, "").split(" ").slice(1).join(" ") || p.name;
  letters(g, last.toUpperCase(), back, h * 0.26, h * 0.10, w * 0.185, kit.text, null);
  letters(g, p.number, back, h * 0.53, h * 0.42, w * 0.18, kit.text, edge);
  const t = texture(c); t.repeat.x = -1; t.offset.x = 1; t.flipY = false;   // v runs down the cloth
  return t;
}

function drawShorts(team, kit) {
  const w = 1024, h = 512, c = canvas(w, h), g = c.getContext("2d");
  g.fillStyle = kit.base; g.fillRect(0, 0, w, h);
  if (team.jersey === "pinstripe") for (let x = 0; x < w; x += w / 44) { g.globalAlpha = 0.35; g.fillStyle = kit.edge; g.fillRect(x, 0, 2, h); }
  g.globalAlpha = 1;
  for (const x of [0, 0.5, 1]) { g.fillStyle = kit.trim; g.fillRect(w * (x - 0.034), 0, w * 0.068, h); g.fillStyle = kit.edge; g.fillRect(w * (x - 0.012), 0, w * 0.024, h); }
  g.fillStyle = kit.edge; g.fillRect(0, 0, w, h * 0.06); g.fillStyle = kit.trim; g.fillRect(0, h * 0.955, w, h * 0.045);
  const t = texture(c); t.repeat.x = -1; t.offset.x = 1; t.flipY = false;   // v runs down the cloth
  return t;
}

function drawShoes(kit, dark) {
  const c = canvas(256, 128), g = c.getContext("2d"), upper = dark ? "#1b1c20" : "#eceae6";
  g.fillStyle = upper; g.fillRect(0, 0, 256, 128);
  g.fillStyle = dark ? "#e8e8e8" : "#fafafa"; g.fillRect(0, 128 * 0.77, 256, 30);                  // sole, at the bottom
  g.fillStyle = kit.base; g.fillRect(0, 128 * 0.755, 256, 4);
  g.strokeStyle = kit.base; g.lineWidth = 9; g.beginPath(); g.moveTo(16, 82); g.quadraticCurveTo(64, 88, 104, 44); g.stroke();
  g.strokeStyle = shade(upper, dark ? 0.35 : -0.3); g.lineWidth = 2.4; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(62 + i * 8, 22 + i * 7); g.lineTo(76 + i * 8, 20 + i * 7); g.stroke(); }
  return texture(c);
}

/** Every material one player needs. detail 0 is full size; 1 and 2 use half-size drawings. */
export function dress(body, team, p, away, detail = 0) {
  const look = lookOf(p), kit = kitOf(team, away), { cloth, skin, curl } = grains();
  team.kitCache ??= {};
  const shared = (team.kitCache[away] ??= { shorts: drawShorts(team, kit), light: drawShoes(kit, false), dark: drawShoes(kit, true) });
  const fabric = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.78, bumpMap: cloth, bumpScale: 2.2, side: THREE.DoubleSide });
  const m = {
    skin: new THREE.MeshPhysicalMaterial({ map: drawSkin(look, body.landmarks, detail), roughness: 0.5, bumpMap: skin, bumpScale: 0.35, clearcoat: 0.16, clearcoatRoughness: 0.42, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color("#c4553a") }),
    eyes: new THREE.MeshStandardMaterial({ map: drawEye(look.tone > 5 && hash(p.name + "eye") < 0.5 ? "#4d6a80" : "#4a2a15"), roughness: 0.12 }),
    jersey: fabric(drawJersey(team, p, kit, detail)), shorts: fabric(shared.shorts),
    hair: new THREE.MeshStandardMaterial({ color: HAIR_COLORS[look.hairColor], roughness: 0.95, bumpMap: curl, bumpScale: 3 }),
    socks: new THREE.MeshStandardMaterial({ color: hash(p.name + "sock") < 0.3 ? "#1a1b1e" : "#f1f1f0", roughness: 0.9, bumpMap: skin, bumpScale: 0.6 }),
    shoes: new THREE.MeshStandardMaterial({ map: hash(p.name + "shoe") < 0.4 ? shared.dark : shared.light, roughness: 0.5, side: THREE.DoubleSide }),
  };
  // Hair is lifted off the scalp along its normals, further for fuller styles.
  const lift = { shaved: -0.02, fade: 0.0, short: 0.005, curls: 0.017, afro: 0.036 }[HAIR[look.hair]];
  m.hair.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n  transformed += objectNormal * ${lift.toFixed(4)} * (0.55 + 0.45 * smoothstep(0.62, 0.9, uv.y));`); };
  m.hair.customProgramCacheKey = () => `hair${lift}`;
  m.hair.visible = lift > -0.01;
  return { materials: m, look, dispose() { for (const x of Object.values(m)) { if (x.map && ![shared.shorts, shared.light, shared.dark].includes(x.map)) x.map.dispose(); x.dispose(); } } };
}
