// The guns, cut from side profiles with bevelled edges and dressed with
// barrels, rails, sights, triggers and pins, in real proportions. A model
// points down -z with its grip at the origin; muzzle is where the barrel ends.
// Each design is built once and merged by finish, so a gun is a few draw
// calls however many people carry one. The magazine and a pistol's slide stay
// separate parts so your hands can move them.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

function grain() {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 90; i++) {
    const y = Math.random() * 64, a = 0.05 + Math.random() * 0.22;
    g.strokeStyle = `rgba(60,25,5,${a})`;
    g.lineWidth = 0.5 + Math.random() * 1.6;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(80, y + Math.random() * 8 - 4, 170, y + Math.random() * 8 - 4, 256, y);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 12);
  return t;
}

const M = {};
function mats() {
  if (M.metal) return M;
  const std = (o) => new THREE.MeshStandardMaterial(o);
  Object.assign(M, {
    metal: std({ color: 0x3a3c40, metalness: 0.8, roughness: 0.42 }),
    steel: std({ color: 0x7b7f86, metalness: 0.9, roughness: 0.3 }),
    black: std({ color: 0x212327, metalness: 0.45, roughness: 0.5 }),
    dark: std({ color: 0x0b0b0c, metalness: 0.2, roughness: 0.9 }),
    polymer: std({ color: 0x2b2d30, metalness: 0.05, roughness: 0.72 }),
    rubber: std({ color: 0x161617, metalness: 0, roughness: 0.95 }),
    tan: std({ color: 0x8a7a5a, metalness: 0.05, roughness: 0.7 }),
    green: std({ color: 0x4f5a3b, metalness: 0.08, roughness: 0.68 }),
    wood: std({ color: 0x9a5a2c, metalness: 0.02, roughness: 0.48, map: grain() }),
    glass: std({ color: 0x1d3c5c, metalness: 0.9, roughness: 0.05, emissive: 0x050d18 }),
    smoke: std({ color: 0x3b3a34, metalness: 0.1, roughness: 0.25, transparent: true, opacity: 0.72 }),
    blade: std({ color: 0xb4bac2, metalness: 1, roughness: 0.2 }),
    brass: std({ color: 0xc79a45, metalness: 0.9, roughness: 0.3 }),
    olive: std({ color: 0x55603f, metalness: 0.1, roughness: 0.6 }),
    red: std({ color: 0xa02222, metalness: 0.1, roughness: 0.5 }),
    white: std({ color: 0xe8e8e0, metalness: 0, roughness: 0.6 }),
    c4: std({ color: 0xb8a77a, metalness: 0, roughness: 0.8 }),
    led: new THREE.MeshBasicMaterial({ color: 0xff2020 }),
  });
  return M;
}

// Side profiles are drawn in (z, y); this lays the extrusion across x.
const SIDEWAYS = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0));

class Builder {
  constructor() {
    mats();
    this.parts = new Map(); // "part|finish" -> geometries
    this.part = "body";
    this.magAt = null;
  }

  add(geo, mat) {
    const key = `${this.part}|${mat}`;
    if (!this.parts.has(key)) this.parts.set(key, []);
    this.parts.get(key).push(geo.index ? geo.toNonIndexed() : geo);
  }

  // on switches to a moving part ("mag", "slide") while fn adds to it.
  on(part, fn) {
    const was = this.part;
    this.part = part;
    fn();
    this.part = was;
  }

  box(w, h, d, x, y, z, mat, rx = 0) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    this.add(g, mat);
  }

  // A cylinder along the barrel; r2 is the front radius.
  cyl(r, len, x, y, z, mat, r2 = r, seg = 18) {
    const g = new THREE.CylinderGeometry(r, r2, len, seg);
    g.rotateX(Math.PI / 2);
    g.translate(x, y, z);
    this.add(g, mat);
  }

  // A cylinder standing up, and one lying across the gun (pins, levers).
  post(r, h, x, y, z, mat, r2 = r) {
    const g = new THREE.CylinderGeometry(r2, r, h, 16);
    g.translate(x, y, z);
    this.add(g, mat);
  }
  pin(r, len, x, y, z, mat) {
    const g = new THREE.CylinderGeometry(r, r, len, 12);
    g.rotateZ(Math.PI / 2);
    g.translate(x, y, z);
    this.add(g, mat);
  }

  // A plate cut to a side profile, w wide, its edges bevelled.
  cut(pts, w, mat, bevel = 0.003, x = 0, holes = []) {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
    const b = Math.min(bevel, w * 0.45);
    const g = new THREE.ExtrudeGeometry(s, { depth: w - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b * 0.9, bevelOffset: -b * 0.9, bevelSegments: 2, steps: 1 });
    g.translate(0, 0, -(w - b * 2) / 2);
    g.applyMatrix4(SIDEWAYS);
    g.translate(x, 0, 0);
    this.add(g, mat);
  }

  // ---------- the parts guns share ----------

  grip(z = 0, y = 0, mat = "polymer", w = 0.031) {
    this.cut([[z - 0.018, y], [z + 0.034, y], [z + 0.042, y - 0.022], [z + 0.068, y - 0.09], [z + 0.064, y - 0.103], [z + 0.02, y - 0.105], [z + 0.012, y - 0.085], [z - 0.006, y - 0.035]], w, mat, 0.008);
  }

  trigger(z = -0.03, y = 0, mat = "black") {
    // The guard is an open loop: down the outside, back up the inside.
    this.cut([[z + 0.022, y], [z + 0.018, y - 0.024], [z + 0.008, y - 0.034], [z - 0.03, y - 0.034], [z - 0.042, y - 0.022], [z - 0.044, y],
      [z - 0.039, y], [z - 0.037, y - 0.02], [z - 0.028, y - 0.029], [z + 0.006, y - 0.029], [z + 0.013, y - 0.021], [z + 0.017, y]], 0.011, mat, 0.0012);
    this.cut([[z - 0.004, y], [z + 0.004, y], [z - 0.002, y - 0.013], [z - 0.008, y - 0.024], [z - 0.011, y - 0.023], [z - 0.007, y - 0.012]], 0.007, "steel", 0.001);
  }

  // A picatinny rail from z0 forward to z1; side lays it on its side.
  rail(z0, z1, y, x = 0, side = 0) {
    const put = (w, h, d, off, z) => (side ? this.box(h, w, d, x + side * off, y, z, "black") : this.box(w, h, d, x, y + off, z, "black"));
    put(0.014, 0.005, z0 - z1, 0.0025, (z0 + z1) / 2);
    for (let z = z0 - 0.004; z > z1; z -= 0.0105) put(0.021, 0.0045, 0.0058, 0.0072, z);
  }

  // A box magazine, curved forward by `curve` radians over its length.
  mag(z, { len = 0.19, curve = 0, w = 0.024, d = 0.058, y = 0.01, mat = "metal", ribs = 0 } = {}) {
    this.magAt = [0, y - len * 0.72, z - Math.sin(curve * 0.6) * len * 0.4];
    this.on("mag", () => {
      const n = curve ? 9 : 1;
      const front = [], back = [];
      let cy = y, cz = z;
      for (let i = 0; i <= n; i++) {
        const a = (curve * i) / n;
        front.push([cz - Math.cos(a) * d / 2, cy + Math.sin(a) * d / 2]);
        back.push([cz + Math.cos(a) * d / 2, cy - Math.sin(a) * d / 2]);
        if (i < n) {
          cy -= Math.cos(a) * (len / n);
          cz -= Math.sin(a) * (len / n);
        }
      }
      this.cut([...front, ...[...back].reverse()], w, mat, 0.003);
      for (let r = 1; r <= ribs; r++) {
        const i = Math.floor((r / (ribs + 1)) * n), f = front[i], k = back[i];
        const g = new THREE.BoxGeometry(w + 0.002, 0.004, d * 0.8);
        g.rotateX((curve * i) / n);
        g.translate(0, (f[1] + k[1]) / 2, (f[0] + k[0]) / 2);
        this.add(g, mat);
      }
      this.box(w + 0.005, 0.011, d + 0.007, 0, cy - Math.cos(curve) * 0.004, cz - Math.sin(curve) * 0.004, "black", curve);
    });
  }

  // A telescopic sight: tube, bells, turrets and rings on the rail.
  scope(y, z, len = 0.3, r = 0.016, base = y - 0.035) {
    const f = z - len / 2, k = z + len / 2;
    this.cyl(r, len * 0.72, 0, y, z, "black");
    this.cyl(r * 1.02, len * 0.12, 0, y, f + len * 0.16, "black", r * 1.55);
    this.cyl(r * 1.55, len * 0.12, 0, y, f + len * 0.05, "black", r * 1.6);
    this.cyl(r * 1.35, len * 0.16, 0, y, k - len * 0.06, "black", r * 1.2);
    this.cyl(r * 1.42, 0.012, 0, y, k - len * 0.16, "rubber");
    this.cyl(r * 1.4, 0.003, 0, y, f - len * 0.011, "glass");
    this.cyl(r * 1.15, 0.003, 0, y, k + len * 0.021, "glass");
    this.post(r * 0.75, 0.018, 0, y + r + 0.007, z - 0.005, "metal");
    this.pin(r * 0.75, 0.018, r + 0.007, y, z - 0.005, "metal");
    for (const s of [-0.22, 0.2]) {
      this.cyl(r * 1.18, 0.016, 0, y, z + len * s, "metal");
      this.box(0.02, y - base, 0.016, 0, (y + base) / 2, z + len * s, "metal");
    }
  }

  // A small open red-dot sight.
  dot(y, z) {
    this.box(0.024, 0.012, 0.055, 0, y - 0.02, z, "black");
    for (const s of [-1, 1]) this.cut([[z + 0.03, y - 0.015], [z + 0.03, y + 0.018], [z + 0.022, y + 0.022], [z - 0.024, y + 0.022], [z - 0.032, y + 0.016], [z - 0.032, y - 0.015]], 0.004, "black", 0.001, s * 0.017);
    this.box(0.037, 0.004, 0.05, 0, y + 0.021, z, "black");
    this.pin(0.007, 0.01, 0.023, y - 0.004, z, "metal");
  }

  // Front post and rear notch.
  irons(y, front, rear) {
    this.box(0.0025, 0.012, 0.004, 0, y, front, "metal");
    for (const s of [-1, 1]) {
      this.box(0.003, 0.016, 0.006, s * 0.009, y + 0.001, front, "black");
      this.box(0.006, 0.012, 0.006, s * 0.0065, y, rear, "black");
    }
    this.box(0.021, 0.005, 0.012, 0, y - 0.008, front, "black");
    this.box(0.021, 0.005, 0.012, 0, y - 0.008, rear, "black");
  }

  suppressor(z, len, y, r = 0.0165) {
    this.cyl(r, len, 0, y, z - len / 2, "black", r, 22);
    this.cyl(r * 0.93, 0.004, 0, y, z - len - 0.001, "metal");
    this.cyl(0.0055, 0.002, 0, y, z - len - 0.0035, "dark");
    this.cyl(r * 1.03, 0.014, 0, y, z - 0.01, "metal");
  }

  // A bolt handle sticking out to the right, with its knob.
  bolt(y, z, len = 0.055) {
    const h = new THREE.CylinderGeometry(0.0045, 0.0045, len, 10);
    h.rotateZ(Math.PI / 2 - 0.6);
    h.translate(0.012 + len * 0.41, y - len * 0.28, z);
    this.add(h, "steel");
    const k = new THREE.SphereGeometry(0.0105, 14, 10);
    k.translate(0.012 + len * 0.86, y - len * 0.58, z);
    this.add(k, "black");
  }

  done(muzzleZ, muzzleY = 0.02) {
    const meshes = [];
    for (const [key, list] of this.parts) {
      const [part, mat] = key.split("|");
      meshes.push({ part, mat: M[mat], geo: list.length > 1 ? mergeGeometries(list) : list[0] });
    }
    return { meshes, muzzle: new THREE.Vector3(0, muzzleY, muzzleZ), magAt: this.magAt };
  }
}

function akBody(b, o = {}) {
  const furn = o.furn || "wood";
  // Receiver, ribbed top cover, rear sight block
  b.cut([[0.13, 0.002], [0.13, 0.05], [0.115, 0.058], [-0.19, 0.058], [-0.2, 0.05], [-0.2, 0.004], [-0.16, -0.004], [-0.08, -0.004], [-0.07, 0]], 0.034, "metal");
  b.cut([[0.122, 0.055], [0.124, 0.07], [0.112, 0.082], [0.09, 0.086], [-0.13, 0.086], [-0.145, 0.08], [-0.148, 0.055]], 0.032, "metal", 0.009);
  for (const z of [0.05, 0.01, -0.03, -0.1]) b.box(0.0335, 0.012, 0.004, 0, 0.076, z, "metal");
  b.cut([[-0.146, 0.05], [-0.15, 0.088], [-0.2, 0.09], [-0.225, 0.078], [-0.225, 0.05]], 0.03, "metal");
  b.box(0.012, 0.006, 0.055, 0, 0.096, -0.178, "black", 0.06);
  b.box(0.018, 0.01, 0.005, 0, 0.1, -0.153, "black");
  // Handguards and gas tube
  b.cut([[-0.2, -0.002], [-0.2, 0.046], [-0.395, 0.044], [-0.4, 0.012], [-0.37, -0.002], [-0.3, -0.01]], 0.045, furn, 0.01);
  b.cyl(0.0175, 0.165, 0, 0.066, -0.312, furn, 0.016);
  b.cyl(0.02, 0.012, 0, 0.066, -0.23, "metal");
  b.box(0.044, 0.05, 0.014, 0, 0.022, -0.402, "metal");
  b.cyl(0.0095, 0.09, 0, 0.066, -0.435, "metal");
  b.cut([[-0.465, 0.022], [-0.465, 0.078], [-0.49, 0.078], [-0.515, 0.045], [-0.515, 0.022]], 0.021, "metal");
  // Barrel, front sight, muzzle brake, cleaning rod
  b.cyl(0.0088, 0.4, 0, 0.033, -0.55, "metal", 0.0078);
  b.cut([[-0.655, 0.022], [-0.655, 0.05], [-0.665, 0.082], [-0.665, 0.104], [-0.683, 0.104], [-0.683, 0.082], [-0.69, 0.05], [-0.69, 0.022]], 0.017, "metal", 0.003, 0, [[[-0.668, 0.086], [-0.68, 0.086], [-0.68, 0.1], [-0.668, 0.1]]]);
  b.post(0.0014, 0.02, 0, 0.092, -0.674, "steel");
  b.cyl(0.0125, 0.05, 0, 0.033, -0.765, "metal", 0.0115);
  b.cyl(0.0028, 0.26, 0, 0.016, -0.6, "steel");
  // Working parts on the right: bolt slot, handle, selector; pins and rivets
  b.box(0.003, 0.013, 0.11, 0.0165, 0.05, -0.05, "dark");
  b.box(0.004, 0.012, 0.05, 0.0165, 0.05, -0.065, "steel");
  b.pin(0.0045, 0.03, 0.03, 0.05, -0.085, "steel");
  b.cut([[0.09, 0.028], [0.09, 0.04], [0.06, 0.043], [-0.03, 0.04], [-0.03, 0.032], [0.06, 0.03]], 0.004, "metal", 0.001, 0.019);
  for (const [y, z] of [[0.014, 0.015], [0.014, -0.05], [0.02, 0.09], [0.014, -0.17]]) b.pin(0.003, 0.037, 0, y, z, "steel");
  b.mag(-0.118, { len: 0.205, curve: 0.62, ribs: 4, mat: o.mag || "metal" });
  b.box(0.012, 0.02, 0.008, 0, -0.012, -0.076, "metal");
  b.trigger(-0.022, 0);
  b.grip(0.022, 0, furn, 0.029);
  if (o.fold) {
    b.cut([[0.13, 0.05], [0.13, 0.034], [0.37, 0.02], [0.385, 0.048]], 0.016, "metal");
    b.cut([[0.13, 0.014], [0.13, 0.002], [0.36, -0.068], [0.372, -0.055]], 0.016, "metal");
    b.cut([[0.36, 0.052], [0.36, -0.07], [0.385, -0.075], [0.392, 0.05]], 0.03, "rubber");
  } else {
    b.cut([[0.125, 0.05], [0.125, 0.004], [0.17, -0.006], [0.39, -0.076], [0.402, -0.068], [0.408, 0.034], [0.395, 0.042], [0.2, 0.045]], 0.034, furn, 0.011);
    b.cut([[0.4, 0.04], [0.396, -0.076], [0.41, -0.076], [0.416, 0.036]], 0.035, "metal", 0.003);
  }
}

function pistolFrame(b, { mat = "polymer", w = 0.027, len = 0.165, grip = "polymer" } = {}) {
  b.cut([[0.028, 0.028], [0.034, 0.018], [0.026, 0.004], [0.052, -0.088], [0.046, -0.098], [0.004, -0.098], [-0.018, -0.008], [-0.03, 0.004], [-len + 0.03, 0.008], [-len + 0.03, 0.028]], w, mat, 0.005);
  b.cut([[0.03, -0.006], [0.046, -0.082], [0.012, -0.086], [-0.008, -0.012]], w + 0.0035, grip, 0.003);
  b.trigger(-0.036, 0.006, mat);
}
function pistolSlide(b, { mat = "black", w = 0.025, h = 0.032, len = 0.18 } = {}) {
  b.on("slide", () => {
    const y0 = 0.028, y1 = y0 + h, z1 = 0.03 - len;
    b.cut([[0.032, y0], [0.032, y1 - 0.004], [0.027, y1], [z1 + 0.006, y1], [z1, y1 - 0.007], [z1, y0]], w, mat, 0.0035);
    for (let i = 0; i < 7; i++) b.box(w + 0.0012, h * 0.72, 0.0016, 0, y0 + h * 0.48, 0.024 - i * 0.0046, "dark");
    b.box(0.0018, 0.013, 0.032, w / 2, y1 - 0.0085, -0.036, "steel");
    b.box(0.0038, 0.006, 0.005, 0, y1 + 0.002, z1 + 0.012, "black");
    b.box(0.0016, 0.002, 0.0008, 0, y1 + 0.0035, z1 + 0.0147, "white");
    for (const s of [-1, 1]) {
      b.box(0.006, 0.007, 0.007, s * 0.0065, y1 + 0.003, 0.022, "black");
      b.box(0.0016, 0.002, 0.0008, s * 0.0062, y1 + 0.0035, 0.0258, "white");
    }
  });
}
function pistolMag(b, w = 0.021) {
  b.magAt = [0, -0.11, 0.028];
  b.on("mag", () => {
    b.cut([[0.022, -0.02], [0.046, -0.1], [0.012, -0.1], [-0.008, -0.02]], w * 0.8, "metal", 0.002);
    b.cut([[0.056, -0.096], [0.057, -0.107], [0.002, -0.107], [0.002, -0.096]], w + 0.007, "black", 0.003);
  });
}
function can(b, body, band) {
  b.post(0.0235, 0.1, 0, -0.002, 0, body);
  b.post(0.0245, 0.007, 0, 0.044, 0, "black");
  b.post(0.0245, 0.007, 0, -0.048, 0, "black");
  b.post(0.024, 0.014, 0, 0.02, 0, band);
  b.post(0.0105, 0.02, 0, 0.057, 0, "metal", 0.009);
  b.cut([[0.008, 0.068], [0.022, 0.066], [0.031, 0.05], [0.03, -0.02], [0.027, -0.02], [0.027, 0.046], [0.02, 0.06], [0.008, 0.061]], 0.011, "steel", 0.001);
  const r = new THREE.TorusGeometry(0.011, 0.0013, 6, 18);
  r.translate(-0.018, 0.06, 0);
  b.add(r, "steel");
  return b.done(0, 0);
}

const MODELS = {
  ak(b, o) {
    akBody(b, o);
    return b.done(-0.79, 0.033);
  },
  sg(b) {
    akBody(b, { furn: "polymer", fold: true, mag: "smoke" });
    b.rail(0.06, -0.13, 0.086);
    b.scope(0.128, -0.05, 0.17, 0.015, 0.095);
    return b.done(-0.79, 0.033);
  },
  m4(b, o = {}) {
    // Upper and lower receivers
    b.cut([[0.092, 0.026], [0.092, 0.056], [0.08, 0.064], [-0.15, 0.064], [-0.152, 0.026]], 0.034, "black", 0.004);
    b.cut([[0.094, 0.03], [0.098, 0.014], [0.082, 0.002], [0.05, -0.004], [-0.065, -0.002], [-0.076, -0.03], [-0.146, -0.034], [-0.15, 0.03]], 0.03, "black", 0.004);
    b.box(0.0025, 0.014, 0.05, 0.0172, 0.046, -0.055, "steel");
    b.box(0.004, 0.01, 0.056, 0.0185, 0.032, -0.055, "black");
    b.cyl(0.0065, 0.026, 0.0195, 0.047, 0.02, "metal");
    b.pin(0.0055, 0.006, 0.018, 0.012, -0.06, "steel");
    b.pin(0.005, 0.038, 0, 0.012, 0.028, "steel");
    for (const z of [0, -0.022, -0.14]) b.pin(0.0028, 0.0325, 0, 0.012, z, "steel");
    b.box(0.034, 0.006, 0.02, 0, 0.061, 0.098, "metal");
    b.rail(0.088, -0.148, 0.064);
    // Railed handguard
    b.cyl(0.024, 0.255, 0, 0.041, -0.28, "polymer", 0.024, 8);
    b.cyl(0.0265, 0.016, 0, 0.041, -0.158, "metal");
    b.rail(-0.152, -0.405, 0.064);
    b.rail(-0.2, -0.405, 0.041, 0.022, 1);
    b.rail(-0.2, -0.405, 0.041, -0.022, -1);
    // Barrel, gas block, muzzle
    b.cyl(0.009, 0.24, 0, 0.041, -0.5, "metal", 0.0082);
    b.cut([[-0.42, 0.03], [-0.42, 0.058], [-0.452, 0.058], [-0.452, 0.03]], 0.022, "metal");
    if (o.silenced) b.suppressor(-0.59, 0.19, 0.041, 0.018);
    else {
      b.cyl(0.011, 0.045, 0, 0.041, -0.635, "metal");
      for (let i = 0; i < 3; i++) b.box(0.024, 0.005, 0.003, 0, 0.041, -0.625 - i * 0.01, "dark");
    }
    // Stock on its tube
    b.cyl(0.0145, 0.17, 0, 0.042, 0.175, "black");
    b.cut([[0.16, 0.062], [0.16, 0.03], [0.185, 0.02], [0.205, 0.012], [0.28, -0.062], [0.308, -0.064], [0.31, 0.058], [0.296, 0.066], [0.18, 0.066]], 0.034, "polymer", 0.007);
    b.cut([[0.306, 0.06], [0.306, -0.066], [0.319, -0.064], [0.321, 0.056]], 0.036, "rubber", 0.004);
    b.mag(-0.11, { len: 0.18, curve: 0.26, ribs: 3, y: 0, mat: "polymer" });
    b.trigger(-0.024, 0);
    b.grip(0.022, 0);
    b.box(0.022, 0.012, 0.05, 0, 0.082, -0.03, "metal");
    b.dot(0.108, -0.03);
    b.irons(0.082, -0.385, 0.075);
    return b.done(o.silenced ? -0.785 : -0.66, 0.041);
  },
  famas(b) {
    b.cut([[0.27, 0.058], [0.275, -0.052], [0.262, -0.058], [0.16, -0.03], [0.05, -0.012], [-0.09, -0.008], [-0.13, 0], [-0.36, 0.006], [-0.375, 0.018], [-0.375, 0.05], [-0.3, 0.066], [0.2, 0.074]], 0.045, "polymer", 0.01);
    b.cut([[0.27, 0.06], [0.272, -0.056], [0.286, -0.05], [0.288, 0.05]], 0.044, "rubber", 0.004);
    // The carrying handle with its long opening
    b.cut([[0.09, 0.06], [0.06, 0.128], [0.03, 0.14], [-0.3, 0.14], [-0.325, 0.128], [-0.35, 0.06]], 0.024, "polymer", 0.005, 0, [[[0.055, 0.072], [0.036, 0.118], [-0.292, 0.118], [-0.318, 0.072]]]);
    b.irons(0.148, -0.29, 0.01);
    b.box(0.012, 0.014, 0.03, 0, 0.076, -0.12, "metal");
    b.cyl(0.0095, 0.24, 0, 0.034, -0.48, "metal", 0.0085);
    b.cyl(0.0125, 0.05, 0, 0.034, -0.6, "metal");
    b.cyl(0.013, 0.012, 0, 0.034, -0.44, "metal");
    b.box(0.002, 0.02, 0.05, 0.0225, 0.046, 0.12, "dark");
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) b.box(0.0015, 0.018, 0.005, s * 0.0225, 0.028, -0.2 - i * 0.022, "dark");
    b.mag(0.13, { len: 0.17, curve: 0.12, ribs: 2, y: -0.01 });
    b.trigger(-0.035, -0.006, "polymer");
    b.grip(0.012, -0.008);
    return b.done(-0.63, 0.034);
  },
  aug(b) {
    b.cut([[0.275, 0.062], [0.285, -0.05], [0.268, -0.062], [0.19, -0.05], [0.16, -0.016], [0.06, -0.01], [0.035, 0], [-0.13, 0], [-0.17, 0.012], [-0.2, 0.03], [-0.2, 0.056], [0.05, 0.072], [0.2, 0.076]], 0.044, "green", 0.011);
    b.cut([[0.278, 0.06], [0.282, -0.055], [0.297, -0.048], [0.294, 0.052]], 0.043, "rubber", 0.004);
    b.cut([[-0.02, 0.066], [-0.02, 0.084], [-0.22, 0.084], [-0.24, 0.066], [-0.24, 0.03], [-0.19, 0.03]], 0.026, "metal", 0.004);
    b.scope(0.122, -0.1, 0.19, 0.0165, 0.08);
    b.cyl(0.011, 0.36, 0, 0.042, -0.41, "metal", 0.009);
    b.cyl(0.0135, 0.06, 0, 0.042, -0.6, "metal", 0.0125);
    b.cyl(0.007, 0.13, 0, 0.066, -0.28, "metal");
    // Foregrip
    b.box(0.018, 0.02, 0.03, 0, 0.024, -0.272, "metal");
    b.cut([[-0.254, 0.016], [-0.25, -0.082], [-0.264, -0.09], [-0.288, -0.086], [-0.29, 0.016]], 0.026, "green", 0.009);
    b.box(0.002, 0.018, 0.05, 0.0215, 0.05, 0.13, "dark");
    b.pin(0.004, 0.026, -0.026, 0.06, -0.15, "metal");
    b.mag(0.135, { len: 0.17, curve: 0.3, ribs: 3, y: -0.01, mat: "smoke" });
    // The whole-hand trigger guard
    b.cut([[0.03, 0.004], [0.012, -0.002], [-0.12, -0.002], [-0.128, -0.04], [-0.108, -0.092], [0.03, -0.098], [0.038, -0.09]], 0.016, "green", 0.004, 0, [[[0.006, -0.012], [-0.112, -0.012], [-0.112, -0.04], [-0.098, -0.082], [0.012, -0.086]]]);
    b.cut([[-0.024, -0.004], [-0.016, -0.004], [-0.022, -0.03], [-0.03, -0.03]], 0.008, "steel", 0.001);
    b.grip(0.012, -0.004, "green");
    return b.done(-0.635, 0.042);
  },
  awp(b) {
    b.cut([[0.36, 0.05], [0.37, -0.066], [0.35, -0.074], [0.2, -0.05], [0.13, -0.062], [0.1, -0.05], [0.085, -0.004], [-0.06, -0.012], [-0.32, 0.006], [-0.335, 0.02], [-0.335, 0.046], [0.09, 0.05], [0.13, 0.036], [0.2, 0.046]], 0.046, "green", 0.011, 0,
      [[[0.17, 0.02], [0.18, -0.03], [0.118, -0.042], [0.108, 0.008]]]);
    b.cut([[0.36, 0.05], [0.366, -0.07], [0.384, -0.064], [0.38, 0.046]], 0.045, "rubber", 0.005);
    b.cut([[0.2, 0.046], [0.2, 0.066], [0.31, 0.064], [0.32, 0.046]], 0.034, "green", 0.008);
    b.cyl(0.0185, 0.26, 0, 0.056, -0.06, "metal");
    b.cyl(0.014, 0.6, 0, 0.056, -0.47, "metal", 0.0105);
    b.cyl(0.018, 0.075, 0, 0.056, -0.8, "metal", 0.017);
    for (let i = 0; i < 3; i++) b.box(0.04, 0.012, 0.007, 0, 0.056, -0.782 - i * 0.018, "dark");
    b.cyl(0.012, 0.06, 0, 0.056, 0.098, "steel");
    b.bolt(0.056, 0.075);
    b.box(0.003, 0.018, 0.075, 0.0175, 0.062, -0.03, "dark");
    b.rail(0.06, -0.17, 0.072);
    b.scope(0.122, -0.05, 0.34, 0.019, 0.08);
    for (const s of [-1, 1]) b.cyl(0.005, 0.2, s * 0.014, 0, -0.24, "metal"); // folded bipod
    b.mag(-0.05, { len: 0.075, w: 0.032, d: 0.09, y: -0.005 });
    b.trigger(-0.012, -0.006);
    b.grip(0.04, -0.004, "green", 0.034);
    return b.done(-0.84, 0.056);
  },
  sniper(b) {
    b.cut([[0.3, 0.046], [0.31, -0.06], [0.29, -0.066], [0.15, -0.02], [0.09, 0], [-0.08, -0.004], [-0.3, 0.012], [-0.31, 0.026], [-0.31, 0.044], [0.09, 0.046]], 0.04, "polymer", 0.01);
    b.cut([[0.3, 0.046], [0.306, -0.063], [0.322, -0.058], [0.318, 0.042]], 0.04, "rubber", 0.005);
    b.cut([[0.16, 0.044], [0.16, 0.062], [0.26, 0.06], [0.27, 0.044]], 0.03, "polymer", 0.008);
    b.cyl(0.016, 0.24, 0, 0.052, -0.04, "metal");
    b.cyl(0.0105, 0.48, 0, 0.052, -0.4, "metal", 0.0082);
    b.cyl(0.013, 0.045, 0, 0.052, -0.655, "metal");
    b.cyl(0.0105, 0.05, 0, 0.052, 0.1, "steel");
    b.bolt(0.052, 0.08, 0.05);
    b.box(0.003, 0.016, 0.065, 0.0152, 0.058, -0.02, "dark");
    b.rail(0.05, -0.15, 0.066);
    b.scope(0.112, -0.04, 0.29, 0.016, 0.074);
    b.mag(-0.045, { len: 0.055, w: 0.028, d: 0.075, y: -0.002, mat: "polymer" });
    b.trigger(-0.012, 0);
    b.grip(0.034, 0);
    return b.done(-0.68, 0.052);
  },
  ump(b) {
    b.cut([[0.11, 0.01], [0.11, 0.07], [0.09, 0.078], [-0.27, 0.078], [-0.285, 0.066], [-0.285, 0.026], [-0.24, 0.008], [-0.13, 0.002], [-0.12, -0.028], [-0.06, -0.028], [-0.05, 0], [0.06, 0]], 0.038, "polymer", 0.007);
    b.rail(0.08, -0.26, 0.078);
    b.irons(0.096, -0.24, 0.07);
    b.cyl(0.0095, 0.07, 0, 0.05, -0.31, "metal");
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.box(0.0015, 0.008, 0.02, s * 0.019, 0.04, -0.16 - i * 0.03, "dark");
    b.box(0.002, 0.018, 0.05, 0.019, 0.05, -0.06, "dark");
    b.mag(-0.09, { len: 0.2, w: 0.026, d: 0.044, y: -0.01, mat: "smoke" });
    b.cut([[0.11, 0.066], [0.11, 0.046], [0.32, 0.03], [0.32, -0.055], [0.338, -0.058], [0.342, 0.056], [0.32, 0.064]], 0.022, "polymer", 0.005);
    b.trigger(-0.024, 0, "polymer");
    b.grip(0.022, 0);
    return b.done(-0.345, 0.05);
  },
  // MP9
  smg(b) {
    b.cut([[0.09, 0.012], [0.09, 0.062], [0.075, 0.07], [-0.2, 0.07], [-0.215, 0.058], [-0.215, 0.02], [-0.1, 0.006]], 0.034, "polymer", 0.006);
    b.rail(0.07, -0.19, 0.07);
    b.irons(0.088, -0.18, 0.055);
    b.cyl(0.009, 0.05, 0, 0.044, -0.235, "metal");
    b.cyl(0.013, 0.015, 0, 0.044, -0.222, "black");
    b.cut([[-0.165, 0.014], [-0.17, -0.055], [-0.182, -0.062], [-0.2, -0.055], [-0.2, 0.014]], 0.022, "polymer", 0.007);
    b.box(0.002, 0.014, 0.05, 0.017, 0.05, -0.05, "dark");
    b.magAt = [0, -0.15, 0.045];
    b.on("mag", () => {
      b.cut([[0.05, -0.06], [0.075, -0.2], [0.042, -0.202], [0.014, -0.06]], 0.021, "smoke", 0.002);
      b.cut([[0.08, -0.196], [0.08, -0.207], [0.036, -0.209], [0.038, -0.198]], 0.025, "black", 0.002);
    });
    b.cut([[0.09, 0.05], [0.09, 0.038], [0.26, 0.024], [0.26, -0.03], [0.272, -0.032], [0.276, 0.044]], 0.014, "metal", 0.003);
    b.trigger(-0.03, 0.004, "polymer");
    b.grip(0.012, 0.006);
    return b.done(-0.26, 0.044);
  },
  mp5(b) {
    b.cut([[0.12, 0.022], [0.12, 0.062], [0.108, 0.07], [-0.16, 0.07], [-0.17, 0.06], [-0.17, 0.024], [-0.12, 0.018], [-0.115, 0], [-0.055, 0], [-0.05, 0.016]], 0.032, "metal", 0.008);
    b.cut([[0.07, 0.02], [0.07, 0.002], [0.03, -0.004], [-0.045, -0.002], [-0.05, 0.02]], 0.03, "polymer", 0.004);
    b.cyl(0.009, 0.24, 0, 0.076, -0.17, "metal");
    b.cut([[-0.172, 0.016], [-0.172, 0.062], [-0.36, 0.064], [-0.368, 0.05], [-0.36, 0.014], [-0.26, 0.006]], 0.042, "polymer", 0.013);
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) b.box(0.002, 0.03, 0.004, s * 0.0205, 0.036, -0.2 - i * 0.021, "dark");
    b.suppressor(-0.36, 0.17, 0.042, 0.0195);
    b.pin(0.004, 0.03, -0.018, 0.078, -0.22, "metal");
    b.cyl(0.014, 0.014, 0, 0.098, 0.075, "black");
    b.box(0.018, 0.022, 0.02, 0, 0.082, 0.075, "black");
    b.cut([[-0.352, 0.06], [-0.352, 0.106], [-0.366, 0.106], [-0.366, 0.06]], 0.022, "black", 0.003, 0, [[[-0.355, 0.084], [-0.363, 0.084], [-0.363, 0.102], [-0.355, 0.102]]]);
    b.box(0.0025, 0.014, 0.05, 0.0165, 0.052, -0.05, "dark");
    b.mag(-0.086, { len: 0.18, curve: 0.5, d: 0.042, w: 0.021, y: 0.005 });
    b.cut([[0.12, 0.066], [0.12, 0.02], [0.17, 0.018], [0.3, -0.05], [0.315, -0.05], [0.32, 0.05], [0.3, 0.06]], 0.03, "polymer", 0.009);
    b.cut([[0.316, 0.052], [0.312, -0.054], [0.325, -0.052], [0.33, 0.048]], 0.031, "rubber", 0.004);
    b.trigger(-0.022, 0, "polymer");
    b.grip(0.02, 0);
    return b.done(-0.535, 0.042);
  },
  p90(b) {
    b.cut([[0.25, 0.066], [0.262, 0.05], [0.258, -0.044], [0.24, -0.056], [0.11, -0.05], [0.088, -0.02], [0.062, -0.012], [0.052, -0.066], [0.03, -0.088], [-0.004, -0.088], [-0.016, -0.05], [-0.026, -0.008], [-0.082, -0.008], [-0.1, -0.05], [-0.13, -0.062], [-0.152, -0.05], [-0.17, 0], [-0.2, 0.03], [-0.2, 0.058], [-0.14, 0.066]], 0.046, "polymer", 0.012);
    b.cut([[0.25, 0.062], [0.254, -0.05], [0.268, -0.044], [0.268, 0.052]], 0.043, "rubber", 0.004);
    b.magAt = [-0.005, 0.082, -0.07];
    b.on("mag", () => {
      b.cut([[0.2, 0.066], [0.2, 0.088], [-0.11, 0.088], [-0.12, 0.066]], 0.038, "smoke", 0.005);
      for (let i = 0; i < 18; i++) b.pin(0.0028, 0.026, 0, 0.077, 0.17 - i * 0.0155, "brass");
    });
    b.cut([[-0.05, 0.066], [-0.06, 0.12], [-0.08, 0.13], [-0.15, 0.13], [-0.17, 0.12], [-0.18, 0.06]], 0.03, "black", 0.005, 0, [[[-0.07, 0.094], [-0.078, 0.118], [-0.15, 0.118], [-0.162, 0.094]]]);
    b.cyl(0.012, 0.085, 0, 0.138, -0.11, "black");
    b.cyl(0.0095, 0.002, 0, 0.138, -0.066, "glass");
    b.cyl(0.0095, 0.002, 0, 0.138, -0.154, "glass");
    b.cyl(0.0105, 0.06, 0, 0.042, -0.225, "metal");
    b.cyl(0.013, 0.02, 0, 0.042, -0.25, "metal");
    b.cut([[-0.04, -0.01], [-0.032, -0.01], [-0.038, -0.034], [-0.046, -0.034]], 0.009, "steel", 0.001);
    return b.done(-0.265, 0.042);
  },
  mac10(b) {
    b.cut([[0.09, 0], [0.09, 0.062], [0.082, 0.068], [-0.17, 0.068], [-0.176, 0.06], [-0.176, 0.006], [-0.1, 0]], 0.042, "metal", 0.004);
    b.cyl(0.0105, 0.06, 0, 0.042, -0.205, "metal");
    b.post(0.007, 0.018, 0, 0.074, -0.06, "steel");
    b.box(0.0025, 0.018, 0.05, 0.021, 0.044, -0.03, "dark");
    b.irons(0.076, -0.16, 0.076);
    b.cut([[0.05, 0.002], [0.058, -0.092], [0.004, -0.094], [-0.004, 0.002]], 0.032, "metal", 0.005);
    b.cut([[0.046, -0.02], [0.052, -0.088], [0.01, -0.09], [0.004, -0.02]], 0.035, "polymer", 0.004);
    b.magAt = [0, -0.15, 0.032];
    b.on("mag", () => {
      b.cut([[0.046, -0.05], [0.056, -0.2], [0.016, -0.202], [0.008, -0.05]], 0.022, "metal", 0.002);
      b.cut([[0.06, -0.197], [0.06, -0.207], [0.012, -0.209], [0.012, -0.199]], 0.026, "black", 0.002);
    });
    b.trigger(-0.026, 0.002);
    for (const s of [-1, 1]) b.cyl(0.003, 0.17, s * 0.014, 0.012, 0.17, "steel");
    b.cut([[0.25, 0.018], [0.25, -0.06], [0.258, -0.06], [0.26, 0.018]], 0.034, "steel", 0.002);
    return b.done(-0.235, 0.042);
  },
  shotgun(b, o = {}) {
    b.cut([[0.09, 0.004], [0.09, 0.06], [0.075, 0.07], [-0.14, 0.07], [-0.15, 0.06], [-0.15, 0.004], [-0.1, -0.004], [0.05, -0.004]], 0.038, "black", 0.007);
    b.cyl(0.0125, 0.52, 0, 0.056, -0.4, "metal", 0.012);
    b.cyl(0.0135, 0.44, 0, 0.026, -0.36, "metal");
    b.cyl(0.015, 0.02, 0, 0.026, -0.575, "black");
    b.cut([[-0.55, 0.018], [-0.55, 0.066], [-0.57, 0.066], [-0.57, 0.018]], 0.02, "metal", 0.003);
    // The pump (a fixed fore-end on the self-loader)
    b.cut([[-0.2, 0], [-0.2, 0.046], [-0.385, 0.046], [-0.395, 0.032], [-0.385, 0.002], [-0.3, -0.006]], 0.046, "polymer", 0.013);
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) b.box(0.0016, 0.03, 0.004, s * 0.0226, 0.02, -0.225 - i * 0.018, "dark");
    b.box(0.0025, 0.018, 0.06, 0.0192, 0.048, -0.05, o.auto ? "steel" : "dark");
    if (o.auto) {
      b.pin(0.0045, 0.024, 0.028, 0.05, -0.06, "steel");
      b.rail(0.07, -0.13, 0.07);
    }
    b.box(0.022, 0.002, 0.07, 0, -0.004, -0.06, "dark");
    b.irons(0.082, -0.63, 0.07);
    // Spare shells on the side
    for (let i = 0; i < 4; i++) {
      b.post(0.0095, 0.045, -0.027, 0.036, 0.035 - i * 0.022, "red");
      b.post(0.0097, 0.013, -0.027, 0.011, 0.035 - i * 0.022, "brass");
    }
    b.cut([[0.088, 0.056], [0.088, 0.004], [0.14, -0.004], [0.36, -0.07], [0.374, -0.064], [0.38, 0.032], [0.365, 0.042], [0.16, 0.05]], 0.036, "polymer", 0.012);
    b.cut([[0.372, 0.038], [0.368, -0.07], [0.386, -0.066], [0.392, 0.034]], 0.036, "rubber", 0.005);
    b.magAt = [0, -0.02, -0.06];
    b.trigger(-0.014, -0.002);
    b.grip(0.03, 0);
    return b.done(-0.665, 0.056);
  },
  pistol(b, o = {}) {
    const len = o.len || 0.185;
    pistolFrame(b, { len, mat: o.frame });
    pistolSlide(b, { len, mat: o.mat });
    pistolMag(b);
    b.cyl(0.0068, 0.012, 0, 0.046, 0.026 - len, "metal");
    b.cyl(0.0045, 0.002, 0, 0.046, 0.0195 - len, "dark");
    if (o.silenced) b.suppressor(0.024 - len, 0.145, 0.046, 0.0155);
    if (o.hammer) b.cut([[0.03, 0.04], [0.046, 0.052], [0.042, 0.058], [0.03, 0.05]], 0.007, "metal", 0.001);
    return b.done(o.silenced ? -0.31 : 0.018 - len, 0.046);
  },
  deagle(b) {
    pistolFrame(b, { w: 0.032, len: 0.24, mat: "steel", grip: "rubber" });
    pistolSlide(b, { w: 0.031, h: 0.04, len: 0.13, mat: "steel" });
    b.cut([[-0.1, 0.026], [-0.1, 0.066], [-0.108, 0.07], [-0.236, 0.07], [-0.242, 0.062], [-0.242, 0.036], [-0.232, 0.026]], 0.029, "steel", 0.007);
    b.rail(-0.112, -0.225, 0.069);
    b.cyl(0.0075, 0.004, 0, 0.051, -0.2435, "dark");
    pistolMag(b, 0.025);
    b.cut([[0.03, 0.044], [0.05, 0.058], [0.045, 0.066], [0.03, 0.056]], 0.009, "metal", 0.001);
    return b.done(-0.248, 0.051);
  },
  // Tec-9: a tube receiver with a long magazine ahead of the trigger
  smgpistol(b) {
    b.cyl(0.0185, 0.27, 0, 0.044, -0.05, "black");
    b.cyl(0.0165, 0.11, 0, 0.044, -0.235, "metal");
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) b.pin(0.0045, 0.003, s * 0.0158, 0.044, -0.2 - i * 0.019, "dark");
    b.cyl(0.0095, 0.02, 0, 0.044, -0.297, "metal");
    b.cut([[0.08, 0.034], [0.07, 0.006], [0, 0], [-0.05, 0], [-0.056, -0.03], [-0.108, -0.03], [-0.112, 0.034]], 0.027, "polymer", 0.005);
    b.mag(-0.082, { len: 0.17, w: 0.02, d: 0.04, y: -0.01 });
    b.irons(0.07, -0.17, 0.07);
    b.pin(0.0045, 0.024, -0.024, 0.05, -0.07, "steel");
    b.trigger(-0.016, 0.002, "polymer");
    b.grip(0.022, 0.006);
    return b.done(-0.31, 0.044);
  },
  knife(b) {
    b.cut([[-0.022, -0.013], [-0.022, 0.014], [-0.13, 0.014], [-0.172, 0.006], [-0.196, -0.004], [-0.17, -0.013], [-0.06, -0.014]], 0.0042, "blade", 0.0018);
    b.cut([[-0.03, 0], [-0.03, 0.005], [-0.12, 0.005], [-0.135, 0.002]], 0.0048, "metal", 0.0005);
    for (let i = 0; i < 6; i++) b.box(0.005, 0.004, 0.003, 0, 0.0148, -0.034 - i * 0.007, "metal");
    b.cut([[-0.012, -0.026], [-0.012, 0.022], [-0.022, 0.022], [-0.022, -0.026]], 0.02, "black", 0.003);
    b.cut([[-0.012, -0.013], [-0.012, 0.013], [0.04, 0.0155], [0.095, 0.012], [0.102, 0], [0.095, -0.015], [0.04, -0.012]], 0.023, "rubber", 0.008);
    for (let i = 0; i < 5; i++) b.box(0.0238, 0.024, 0.0025, 0, 0, 0.012 + i * 0.015, "dark");
    return b.done(-0.2, 0);
  },
  frag(b) {
    const s = new THREE.SphereGeometry(0.031, 22, 16);
    s.scale(1, 1.18, 1);
    b.add(s, "olive");
    b.post(0.0315, 0.004, 0, 0.012, 0, "brass", 0.0312);
    b.post(0.013, 0.02, 0, 0.041, 0, "metal", 0.011);
    b.cut([[0.012, 0.052], [0.026, 0.05], [0.037, 0.03], [0.036, -0.02], [0.032, -0.02], [0.033, 0.028], [0.022, 0.044], [0.012, 0.045]], 0.011, "steel", 0.001);
    const r = new THREE.TorusGeometry(0.012, 0.0014, 6, 18);
    r.translate(-0.02, 0.043, 0);
    b.add(r, "steel");
    return b.done(0, 0);
  },
  flash: (b) => can(b, "steel", "black"),
  smoke: (b) => can(b, "olive", "red"),
  c4(b) {
    for (let i = 0; i < 3; i++) b.cut([[0.06, -0.022], [0.06, 0.018], [-0.06, 0.018], [-0.06, -0.022]], 0.055, "c4", 0.006, -0.06 + i * 0.06);
    for (const z of [-0.035, 0.035]) b.box(0.186, 0.043, 0.014, 0, -0.002, z, "rubber");
    b.cut([[0.036, 0.018], [0.036, 0.032], [-0.036, 0.032], [-0.036, 0.018]], 0.1, "black", 0.003, -0.015);
    b.box(0.046, 0.002, 0.018, -0.032, 0.0325, -0.02, "glass");
    for (let i = 0; i < 12; i++) b.box(0.0085, 0.003, 0.0085, -0.05 + (i % 4) * 0.012, 0.033, Math.floor(i / 4) * 0.011, "polymer");
    b.on("led", () => b.box(0.009, 0.007, 0.009, 0.02, 0.0345, -0.022, "led"));
    for (const [m, x] of [["red", 0.045], ["white", 0.055], ["rubber", 0.065]]) {
      const w = new THREE.TorusGeometry(0.022, 0.0022, 6, 20, Math.PI);
      w.rotateY(0.3);
      w.translate(x, 0.018, (x - 0.055) * 2);
      b.add(w, m);
    }
    return b.done(0, 0);
  },
};

const MODEL_OF = {
  m4a1s: ["m4", { silenced: true }],
  galil: ["ak", { furn: "polymer", fold: true }],
  usp: ["pistol", { silenced: true, len: 0.19, hammer: true }],
  p250: ["pistol", { len: 0.175, frame: "tan", hammer: true }],
  fiveseven: ["pistol", { len: 0.2, mat: "polymer" }],
  ump: ["ump"],
  xm1014: ["shotgun", { auto: true }],
};

const built = new Map();

// gunModel makes the 3D model for a weapon id ("ak47") or model name. Copies
// share geometry; userData has the muzzle, the moving parts (mag, slide) and
// where the magazine is held.
export function gunModel(id, model) {
  let t = built.get(id);
  if (!t) {
    const [name, opts] = MODEL_OF[id] || [model || id];
    t = (MODELS[name] || MODELS.pistol)(new Builder(), opts);
    built.set(id, t);
  }
  const g = new THREE.Group();
  g.userData = { id, muzzle: t.muzzle, magAt: t.magAt };
  for (const m of t.meshes) {
    const led = m.part === "led";
    const mesh = new THREE.Mesh(m.geo, led ? m.mat.clone() : m.mat);
    mesh.castShadow = true;
    if (led) g.userData.led = mesh;
    if (led || m.part === "body") g.add(mesh);
    else {
      if (!g.userData[m.part]) g.add((g.userData[m.part] = new THREE.Group()));
      g.userData[m.part].add(mesh);
    }
  }
  return g;
}
