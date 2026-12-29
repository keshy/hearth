// Builds the 3D map from the simulation's boxes: textured walls, floors,
// crates and containers, roofs, the sky and the sun, lamps at night and
// falling snow. Faces are batched by material so a map is a handful of
// draw calls; indoor faces and wall bases are shaded darker, a cheap stand-in
// for the light that doesn't reach them.

import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { CELL, THEMES } from "../data/maps.js";
import { LITE } from "./lite.js";
import { growJungle, waterMaterial } from "./nature.js";

const SOLID = new Set(["#", "W", "w", "=", "C"]);
const SEA = -7; // how far below the deck the sea is
const texCache = new Map();
const loader = new THREE.TextureLoader();

function tex(name, kind, renderer) {
  const key = `${name}_${kind}`;
  if (texCache.has(key)) return texCache.get(key);
  const t = loader.load(`assets/tex/${key}.jpg`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  if (kind === "diff") t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

function pbr(renderer, name, opts = {}) {
  const color = new THREE.Color(opts.tint || "#ffffff").multiplyScalar(opts.gain ?? 1);
  return new THREE.MeshStandardMaterial({
    map: tex(name, "diff", renderer),
    normalMap: tex(name, "nor", renderer),
    roughnessMap: tex(name, "rough", renderer),
    normalScale: new THREE.Vector2(opts.bump ?? 1, opts.bump ?? 1),
    color,
    metalness: opts.metal ?? 0,
    roughness: 1,
    vertexColors: true,
  });
}

// A growing pile of quads for one material.
class Batch {
  constructor(mat, scale) {
    this.mat = mat;
    this.scale = scale;
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.idx = [];
  }
  // corners: four [x,y,z] in counter-clockwise order seen from the front.
  quad(c, n, shades) {
    const base = this.pos.length / 3;
    const s = this.scale;
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = c[i];
      this.pos.push(x, y, z);
      this.nor.push(...n);
      if (Math.abs(n[1]) > 0.5) this.uv.push(x / s, -z / s);
      else if (Math.abs(n[0]) > 0.5) this.uv.push((n[0] > 0 ? -z : z) / s, y / s);
      else this.uv.push((n[2] > 0 ? x : -x) / s, y / s);
      const k = shades[i];
      this.col.push(k, k, k);
    }
    this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  mesh() {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    const m = new THREE.Mesh(g, this.mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

export class Map3D {
  constructor(renderer, scene, world, theme) {
    this.renderer = renderer;
    this.scene = scene;
    this.world = world;
    this.theme = theme;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.lights = [];
    this.batches = new Map();
    this.buildMaterials();
    this.buildBoxes();
    this.buildGround();
    if (world.map.sea) this.buildHull();
    for (const b of this.batches.values()) {
      const m = b.mesh();
      if (m) this.group.add(m);
    }
    this.buildBarrels();
    this.buildSky();
    this.buildLamps();
    this.buildMarkers();
    this.buildSigns();
    this.buildBeds();
    this.buildStream();
    if (world.map.look.jungle) growJungle(this.group, world, CELL, new THREE.MeshStandardMaterial({ map: tex("bark_brown_02", "diff", renderer), normalMap: tex("bark_brown_02", "nor", renderer), roughness: 0.95 }));
    if (world.map.look.ship) this.buildShip();
    if (theme.snow) this.buildSnow();
    if (theme.rain) this.buildRain();
  }

  buildMaterials() {
    const r = this.renderer;
    const look = this.world.map.look;
    const snow = this.theme.snow;
    const M = {
      wall: [pbr(r, look.wall, { tint: look.tint?.wall, gain: look.gain?.wall }), look.jungle ? 5 : 3],
      trim: [pbr(r, look.trim), 2.5],
      low: [pbr(r, look.low || look.trim), 2.5],
      step: [pbr(r, look.step || look.trim), 2.5],
      hull: [pbr(r, look.hull || look.trim), 5],
      rail: [new THREE.MeshStandardMaterial({ color: "#d9dcd8", roughness: 0.5, metalness: 0.3, vertexColors: true }), 1],
      ground: [pbr(r, snow ? look.snowGround : look.ground, snow ? {} : { tint: look.tint?.ground, gain: look.gain?.ground }), snow ? 3 : 4],
      floor: [pbr(r, snow ? look.snowGround : look.floor), 3],
      inside: [pbr(r, look.inside), 2.5],
      crate: [pbr(r, look.crate), 1.7],
      ceiling: [pbr(r, look.ceiling || "plastered_wall_04", { tint: look.ceiling ? "#ffffff" : "#d8d2c8" }), 3],
      roof: [pbr(r, look.roof || "rusty_metal_02"), 3],
      snowcap: [pbr(r, "snow_02"), 3],
    };
    const stack = look.stack || look.crate;
    const steel = stack === "painted_metal_shutter";
    const containers = look.stackTints || (steel ? ["#9a3b2a", "#2f5f8a", "#3f6b3a", "#b8742a", "#7a7f86"] : look.stack ? ["#ffffff", "#e6e6dc"] : ["#d0c0a0", "#b8a888", "#c8b898"]);
    containers.forEach((tint, i) => (M[`stack${i}`] = [pbr(r, stack, { tint, metal: steel ? 0.4 : 0 }), 2.4]));
    // A lit white ceiling, for places kept bright inside.
    if (look.bright) {
      const c = M.ceiling[0];
      c.emissive.set("#dfe6e8");
      c.emissiveIntensity = this.theme.lamps ? 0.05 : 0.42;
    }
    this.stackKinds = containers.length;
    this.M = M;
  }

  batch(key) {
    let b = this.batches.get(key);
    if (!b) {
      const [mat, scale] = this.M[key];
      b = new Batch(mat, scale);
      this.batches.set(key, b);
    }
    return b;
  }

  roofed(x, z) {
    return this.world.roofedAt(x, z);
  }

  // How much light reaches a spot on the ground: less indoors and in the
  // corner where floor meets wall.
  shadeAt(x, y, z, n) {
    const px = x + n[0] * 0.3, pz = z + n[2] * 0.3;
    let k = this.roofed(px, pz) && y < 3.1 ? 0.72 : 1;
    if (Math.abs(n[1]) < 0.5) k *= y < 0.05 ? 0.62 : y < 1.2 ? 0.8 + y * 0.15 : 1;
    return k;
  }

  // Emits one face of a box, cut into cell-sized pieces so the shading can
  // follow the indoor and outdoor cells along it.
  face(key, box, axis, sign) {
    const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max;
    const [W, D] = this.world.size;
    const n = [0, 0, 0];
    n[axis] = sign;
    const b = this.batch(key);
    if (axis === 1) {
      const y = sign > 0 ? y1 : y0;
      if (sign < 0 && y0 <= 0.01) return;
      const xs = cuts(x0, x1), zs = cuts(z0, z1);
      for (let i = 0; i < xs.length - 1; i++)
        for (let j = 0; j < zs.length - 1; j++) {
          const a = xs[i], c = xs[i + 1], e = zs[j], f = zs[j + 1];
          const corners = sign > 0 ? [[a, y, f], [c, y, f], [c, y, e], [a, y, e]] : [[a, y, e], [c, y, e], [c, y, f], [a, y, f]];
          const k = sign > 0 ? (this.roofed((a + c) / 2, (e + f) / 2) && y < 3 ? 0.75 : 1) : 0.85;
          b.quad(corners, n, [k, k, k, k]);
        }
      return;
    }
    const at = axis === 0 ? (sign > 0 ? x1 : x0) : sign > 0 ? z1 : z0;
    if (at <= 0.01 || (axis === 0 && at >= W - 0.01) || (axis === 2 && at >= D - 0.01)) return;
    const [u0, u1] = axis === 0 ? [z0, z1] : [x0, x1];
    const us = cuts(u0, u1);
    for (let i = 0; i < us.length - 1; i++) {
      const a = us[i], c = us[i + 1];
      let corners;
      if (axis === 0) corners = sign > 0 ? [[at, y0, c], [at, y0, a], [at, y1, a], [at, y1, c]] : [[at, y0, a], [at, y0, c], [at, y1, c], [at, y1, a]];
      else corners = sign > 0 ? [[a, y0, at], [c, y0, at], [c, y1, at], [a, y1, at]] : [[c, y0, at], [a, y0, at], [a, y1, at], [c, y1, at]];
      b.quad(corners, n, corners.map(([x, y, z]) => this.shadeAt(axis === 0 ? x : (a + c) / 2, y, axis === 2 ? z : (a + c) / 2, n)));
    }
  }

  cube(box, side, top, bottom = side) {
    for (const axis of [0, 2]) for (const s of [-1, 1]) this.face(side, box, axis, s);
    this.face(top, box, 1, 1);
    if (bottom) this.face(bottom, box, 1, -1);
  }

  buildBoxes() {
    const snow = this.theme.snow;
    let n = 0;
    for (const b of this.world.boxes) {
      const outdoorTop = snow && !this.roofed((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2);
      switch (b.kind) {
        case "wall": this.cube(b, "wall", outdoorTop ? "snowcap" : "wall"); break;
        case "header": this.cube(b, "wall", snow ? "snowcap" : "wall"); break;
        case "inside": case "sill": case "lintel": this.cube(b, "trim", "trim"); break;
        case "low": this.cube(b, "low", outdoorTop ? "snowcap" : "low"); break;
        case "stack": {
          const key = `stack${(n++ * 7) % this.stackKinds}`;
          this.cube(b, key, outdoorTop ? "snowcap" : key);
          break;
        }
        case "crate": this.cube(b, "crate", outdoorTop ? "snowcap" : "crate"); break;
        case "step": this.cube(b, "step", this.world.map.look.step ? "step" : "floor"); break;
        case "roof": this.cube(b, "roof", snow ? "snowcap" : "roof", "ceiling"); break;
        default: break; // edges, the sea, barrels, trees and beds
      }
    }
  }

  buildGround() {
    const w = this.world;
    for (let j = 0; j < w.h; j++)
      for (let i = 0; i < w.w; i++) {
        const ch = w.grid[j][i];
        if (SOLID.has(ch) || ch === "~" || (ch >= "1" && ch <= "6")) continue;
        const roofed = w.roofs[j][i] === "r";
        const key = roofed ? "inside" : "AB".includes(ch) || ch === "R" ? "floor" : "ground";
        const x0 = i * CELL, x1 = x0 + CELL, z0 = j * CELL, z1 = z0 + CELL;
        const corner = (x, z) => {
          let solid = 0;
          for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) if (SOLID.has(w.cell(x + dx, z + dz))) solid++;
          return (roofed ? 0.75 : 1) * (1 - solid * 0.11);
        };
        this.batch(key).quad([[x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]], [0, 1, 0], [corner(x0, z1), corner(x1, z1), corner(x1, z0), corner(x0, z0)]);
      }
    // The world beyond the walls, so the horizon isn't empty from high up.
    const sea = w.map.sea;
    if (sea) this.sea = waterMaterial({ color: this.theme.lamps ? "#0a1a26" : this.theme.rain ? "#2b4350" : "#0f3f55", repeat: [100, 100], bump: this.theme.rain ? 1.3 : 0.7 });
    const far = new THREE.Mesh(new THREE.PlaneGeometry(sea ? 1400 : 600, sea ? 1400 : 600), this.sea || new THREE.MeshStandardMaterial({ color: this.theme.snow ? "#e8eef4" : w.map.look.far || "#8a7d68", roughness: 1 }));
    far.rotation.x = -Math.PI / 2;
    far.position.set(w.size[0] / 2, sea ? SEA : -0.02, w.size[1] / 2);
    far.receiveShadow = true;
    this.group.add(far);
  }

  // The ship's side down to the water, and a rail round the deck.
  buildHull() {
    const w = this.world;
    const box = (x0, y0, z0, x1, y1, z1) => this.cube({ min: [x0, y0, z0], max: [x1, y1, z1] }, "rail", "rail");
    for (let j = 0; j < w.h; j++)
      for (let i = 0; i < w.w; i++) {
        const ch = w.grid[j][i];
        if (ch === "~") continue;
        const x0 = i * CELL, x1 = x0 + CELL, z0 = j * CELL, z1 = z0 + CELL;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if ((w.grid[j + dj]?.[i + di] ?? "~") !== "~") continue;
          const c = di > 0 ? [[x1, SEA, z1], [x1, SEA, z0], [x1, 0, z0], [x1, 0, z1]]
            : di < 0 ? [[x0, SEA, z0], [x0, SEA, z1], [x0, 0, z1], [x0, 0, z0]]
            : dj > 0 ? [[x0, SEA, z1], [x1, SEA, z1], [x1, 0, z1], [x0, 0, z1]]
            : [[x1, SEA, z0], [x0, SEA, z0], [x0, 0, z0], [x1, 0, z0]];
          this.batch("hull").quad(c, [di, 0, dj], [0.6, 0.6, 1, 1]);
          if (SOLID.has(ch)) continue;
          for (const y of [0.35, 0.7, 1.05]) {
            if (di) { const x = di > 0 ? x1 - 0.06 : x0; box(x, y, z0, x + 0.06, y + 0.05, z1); }
            else { const z = dj > 0 ? z1 - 0.06 : z0; box(x0, y, z, x1, y + 0.05, z + 0.06); }
          }
          const px = di > 0 ? x1 - 0.08 : x0, pz = dj > 0 ? z1 - 0.08 : z0;
          box(px, 0.02, pz, px + 0.08, 1.1, pz + 0.08);
        }
      }
  }

  // Up on the bridge house: funnel, wheelhouse windows, mast and radar.
  buildShip() {
    const cells = [];
    this.world.grid.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === "#") cells.push([i, j]); }));
    if (!cells.length) return;
    const x0 = Math.min(...cells.map((c) => c[0])) * CELL, x1 = (Math.max(...cells.map((c) => c[0])) + 1) * CELL;
    const z0 = Math.min(...cells.map((c) => c[1])) * CELL, z1 = (Math.max(...cells.map((c) => c[1])) + 1) * CELL;
    const cz = (z0 + z1) / 2;
    const white = new THREE.MeshStandardMaterial({ color: "#e4e7e5", roughness: 0.6 });
    const glass = new THREE.MeshStandardMaterial({ color: "#11202a", roughness: 0.08, metalness: 0.6 });
    const red = new THREE.MeshStandardMaterial({ color: "#a3302a", roughness: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: "#2a2d30", roughness: 0.7 });
    const add = (geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      return m;
    };
    const depth = z1 - z0;
    add(new THREE.BoxGeometry(9, 3.4, depth), white, x1 - 4.5, 7.7, cz);
    add(new THREE.BoxGeometry(9.1, 1.2, depth - 1), glass, x1 - 4.5, 8.2, cz);
    add(new THREE.BoxGeometry(10, 0.25, depth + 3), white, x1 - 4.5, 9.5, cz);
    add(new THREE.BoxGeometry(x1 - x0 - 9, 0.3, depth), white, (x0 + x1 - 9) / 2, 5.95, cz);
    add(new THREE.CylinderGeometry(1.5, 1.8, 6, 20), red, x0 + 5, 9, cz);
    add(new THREE.CylinderGeometry(1.55, 1.58, 1.1, 20), dark, x0 + 5, 12, cz);
    add(new THREE.CylinderGeometry(0.12, 0.2, 7, 8), white, x1 - 5, 13, cz);
    this.radar = add(new THREE.BoxGeometry(0.2, 0.3, 3), white, x1 - 5, 14.5, cz);
  }

  buildSigns() {
    for (const s of this.world.map.signs || []) {
      const cv = document.createElement("canvas");
      cv.height = 128;
      cv.width = Math.round((128 * s.w) / s.h);
      const g = cv.getContext("2d");
      g.fillStyle = s.bg;
      g.fillRect(0, 0, cv.width, cv.height);
      g.fillStyle = s.fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = "bold 84px 'Helvetica Neue', Arial, sans-serif";
      g.fillText(s.text, cv.width / 2, 68, cv.width * 0.9);
      const map = new THREE.CanvasTexture(cv);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.5, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: this.theme.lamps ? 0.7 : 0.12, side: THREE.DoubleSide });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), mat);
      m.position.set(...s.at);
      m.rotation.y = { s: 0, e: Math.PI / 2, n: Math.PI, w: -Math.PI / 2 }[s.face];
      this.group.add(m);
    }
  }

  buildBeds() {
    const list = this.world.boxes.filter((b) => b.kind === "bed");
    if (!list.length) return;
    const parts = [
      [new THREE.BoxGeometry(0.92, 0.16, 1.86), "#e9eef0", 0, 0.62, 0], // mattress
      [new THREE.BoxGeometry(0.94, 0.06, 1.15), "#6fa3b8", 0, 0.71, 0.34], // blanket
      [new THREE.BoxGeometry(0.62, 0.1, 0.34), "#ffffff", 0, 0.74, -0.68], // pillow
      [new THREE.BoxGeometry(1, 0.06, 1.9), "#9aa4aa", 0, 0.5, 0], // frame
      [new THREE.BoxGeometry(0.98, 0.5, 0.05), "#c4ccd0", 0, 0.78, -0.93],
      [new THREE.BoxGeometry(0.98, 0.3, 0.05), "#c4ccd0", 0, 0.68, 0.93],
      ...[[-0.42, -0.85], [0.42, -0.85], [-0.42, 0.85], [0.42, 0.85]].map(([x, z]) => [new THREE.CylinderGeometry(0.025, 0.025, 0.5, 6), "#8a9499", x, 0.25, z]),
    ];
    for (const [geo, color, x, y, z] of parts) {
      geo.translate(x, y, z);
      const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7 }), list.length);
      list.forEach((b, i) => inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation((b.min[0] + b.max[0]) / 2, 0, (b.min[2] + b.max[2]) / 2)));
      inst.castShadow = inst.receiveShadow = true;
      this.group.add(inst);
    }
  }

  buildStream() {
    const w = this.world;
    const cells = [];
    // Under anything standing in the water too.
    const wet = (i, j) => w.grid[j]?.[i] === ",";
    for (let j = 0; j < w.h; j++) for (let i = 0; i < w.w; i++) if (wet(i, j) || (w.grid[j][i] === "t" && wet(i - 1, j) && wet(i + 1, j))) cells.push([i, j]);
    if (!cells.length) return;
    const pos = [], uv = [], nor = [], idx = [];
    for (const [i, j] of cells) {
      const n = pos.length / 3, x = i * CELL, z = j * CELL;
      for (const [a, b] of [[0, 1], [1, 1], [1, 0], [0, 0]]) {
        pos.push(x + a * CELL, 0.1, z + b * CELL);
        uv.push((x + a * CELL) / 9, -(z + b * CELL) / 9);
        nor.push(0, 1, 0);
      }
      idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.stream = waterMaterial({ color: "#16302a", opacity: 0.8, bump: 0.22 });
    const m = new THREE.Mesh(g, this.stream);
    m.receiveShadow = true;
    this.group.add(m);
  }

  buildBarrels() {
    const list = this.world.boxes.filter((b) => b.kind === "barrel");
    if (!list.length) return;
    const geo = new THREE.CylinderGeometry(0.42, 0.42, 1.1, 20);
    geo.translate(0, 0.55, 0);
    const mat = new THREE.MeshStandardMaterial({ map: tex("rusty_metal_02", "diff", this.renderer), normalMap: tex("rusty_metal_02", "nor", this.renderer), roughness: 0.7, metalness: 0.5 });
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    const colors = ["#3a5a8a", "#8a2e22", "#4b5a32", "#b06a20"];
    list.forEach((b, i) => {
      const m = new THREE.Matrix4().makeRotationY(i * 1.7).setPosition((b.min[0] + b.max[0]) / 2, 0, (b.min[2] + b.max[2]) / 2);
      inst.setMatrixAt(i, m);
      inst.setColorAt(i, new THREE.Color(colors[i % colors.length]));
    });
    inst.castShadow = inst.receiveShadow = true;
    this.group.add(inst);
  }

  buildSky() {
    const t = this.theme;
    const scene = this.scene;
    const own = this.world.map.look.sky?.[Object.keys(THEMES).find((k) => THEMES[k] === t)];
    new HDRLoader().load(`assets/sky/${own || t.sky}.hdr`, (hdr) => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      scene.background = hdr;
      scene.environment = hdr;
      const dim = own && t.lamps ? 0.16 : 1; // that night sky was shot bright
      scene.backgroundIntensity = (t.lamps ? 0.6 : 1) * dim;
      scene.environmentIntensity = t.ambient * (dim < 1 ? 0.3 : 1);
      this.ready = true;
    });
    scene.background = new THREE.Color(t.fog);
    scene.fog = new THREE.Fog(t.fog, 25, t.fogFar);
    this.renderer.toneMappingExposure = t.exposure;
    const [W, D] = this.world.size;
    const sun = new THREE.DirectionalLight(t.sunColor, t.sunPower);
    const dir = new THREE.Vector3(...t.sun).normalize();
    const c = new THREE.Vector3(W / 2, 0, D / 2);
    const half = Math.hypot(W, D) / 2 + 4;
    sun.position.copy(c).addScaledVector(dir, half + 30);
    sun.target.position.copy(c);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: half * 2 + 60 });
    sun.shadow.mapSize.setScalar(LITE ? 2048 : 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = half > 70 ? 0.045 : 0.03;
    scene.add(sun, sun.target);
    const hemi = new THREE.HemisphereLight(t.lamps ? (this.world.map.look.jungle ? "#6f86b4" : "#2a3550") : "#dfe8f5", t.lamps ? (this.world.map.look.jungle ? "#26302c" : "#0a0c10") : "#6b5d48", t.lamps ? (this.world.map.look.jungle || this.world.map.look.bright ? 1.5 : 0.5) : 0.9);
    scene.add(hemi);
    this.lights.push(sun, hemi);
  }

  // Ceiling lights indoors, and lamps on the walls outside at night.
  buildLamps() {
    const w = this.world;
    const night = !!this.theme.lamps;
    const bright = w.map.look.bright && !night;
    const spots = { in: [], out: [] };
    const hash = (i, j) => ((i * 73856093) ^ (j * 19349663)) >>> 0;
    for (let j = 1; j < w.h - 1; j++)
      for (let i = 1; i < w.w - 1; i++) {
        const ch = w.grid[j][i];
        if (SOLID.has(ch) || "co~tm,".includes(ch)) continue;
        if (w.roofs[j][i] === "r") spots.in.push([i, j, ch === "h" ? -1 : hash(i, j)]); // hostages get a light first
        else if (night) {
          for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            if (w.grid[j + dj]?.[i + di] === "#") { spots.out.push([i, j, hash(i, j), di, dj]); break; }
          }
        }
      }
    const pick = (list, gap, max) => {
      const out = [];
      for (const s of list.sort((a, b) => a[2] - b[2])) {
        if (out.length >= max) break;
        if (out.every((o) => Math.hypot(o[0] - s[0], o[1] - s[1]) * CELL >= gap)) out.push(s);
      }
      return out;
    };
    const tone = this.theme.lampColor || w.map.look.lamp;
    const glow = new THREE.MeshBasicMaterial({ color: night ? tone || "#ffe2a8" : "#f4f0e6" });
    const fixture = new THREE.MeshStandardMaterial({ color: "#222", metalness: 0.6, roughness: 0.4 });
    const more = w.map.big ? 2 : 1;
    this.lamps = []; // everything that glows; only the nearest few light the scene
    const many = (geo, mat, places) => {
      if (!places.length) return;
      const inst = new THREE.InstancedMesh(geo, mat, places.length);
      places.forEach((m, i) => inst.setMatrixAt(i, m));
      this.group.add(inst);
    };
    const at = (x, y, z, turn = 0) => new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
    const panels = [], arms = [], heads = [];
    for (const [i, j] of pick(spots.in, 7, 40 * more)) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      panels.push(at(x, 3.17, z));
      this.lamps.push({ x, y: 2.9, z, color: night ? tone || "#ffd9a0" : "#fff3e0", power: night ? 9 : bright ? 12 : 6, reach: bright ? 15 : 11 });
    }
    for (const [i, j, , di, dj] of pick(spots.out, 13, 24 * more)) {
      const x = (i + 0.5 + di * 0.46) * CELL, z = (j + 0.5 + dj * 0.46) * CELL;
      arms.push(at(x - di * 0.3, 4.2, z - dj * 0.3, Math.atan2(di, dj)));
      heads.push(at(x - di * 0.6, 4.05, z - dj * 0.6));
      this.lamps.push({ x: x - di * 0.6, y: 3.9, z: z - dj * 0.6, color: tone || "#ffcf87", power: 26, reach: 18 });
    }
    many(new THREE.BoxGeometry(0.9, 0.05, 0.3), glow, panels);
    many(new THREE.BoxGeometry(0.08, 0.08, 0.6), fixture, arms);
    many(new THREE.SphereGeometry(0.18, 12, 8), glow, heads);
    // Real lights are costly, so a handful of them follow you from lamp to lamp.
    this.bulbs = [];
    for (let n = Math.min(this.lamps.length, LITE ? 4 : night || bright ? 14 : 8); n > 0; n--) {
      const l = new THREE.PointLight("#ffffff", 0, 11, 1.6);
      this.group.add(l);
      this.lights.push(l);
      this.bulbs.push({ l, lamp: null });
    }
  }

  // stepLamps hands the bulbs to the lamps nearest you, fading one out before
  // it moves on.
  stepLamps(dt, cam) {
    if (!this.bulbs.length) return;
    this.lampT = (this.lampT ?? 0) - dt;
    // A cut to somewhere else (a new round, another teammate's eyes) doesn't fade.
    const cut = !this.lit || this.lampEye.distanceTo(cam.position) > 6;
    (this.lampEye ||= new THREE.Vector3()).copy(cam.position);
    if (cut || this.lampT <= 0) {
      this.lampT = 0.25;
      const e = cam.matrixWorld.elements; // a little ahead of where you look
      const x = cam.position.x - e[8] * 5, z = cam.position.z - e[10] * 5;
      this.lit = new Set([...this.lamps].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).slice(0, this.bulbs.length));
      if (cut) [...this.lit].forEach((lamp, i) => this.hang(this.bulbs[i], lamp, lamp.power));
    }
    const taken = new Set(this.bulbs.map((b) => b.lamp));
    const waiting = [...this.lit].filter((lamp) => !taken.has(lamp));
    for (const b of this.bulbs) {
      const want = this.lit.has(b.lamp) ? b.lamp.power : 0;
      const step = dt * 4 * (b.lamp?.power || 10);
      b.l.intensity += Math.max(-step, Math.min(step, want - b.l.intensity));
      if (!want && b.l.intensity < 0.01 && waiting.length) this.hang(b, waiting.shift(), 0);
    }
  }

  hang(b, lamp, power) {
    b.lamp = lamp;
    b.l.position.set(lamp.x, lamp.y, lamp.z);
    b.l.color.set(lamp.color);
    b.l.distance = lamp.reach;
    b.l.intensity = power;
  }

  // Bomb site letters painted on the ground, and the rescue zones outlined.
  buildMarkers() {
    const w = this.world;
    for (const [k, c] of Object.entries(w.siteCenter)) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = 256;
      const g = cv.getContext("2d");
      g.font = "bold 200px 'Arial Black', sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "rgba(190,30,25,0.8)";
      g.fillText(k, 128, 136);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, roughness: 0.9, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.material.map.colorSpace = THREE.SRGBColorSpace;
      m.rotation.x = -Math.PI / 2;
      m.position.set(c[0], 0.02, c[2]);
      m.receiveShadow = true;
      this.group.add(m);
    }
    if (w.map.look.helipad) {
      const s = w.spawns.ct;
      const cv = document.createElement("canvas");
      cv.width = cv.height = 512;
      const g = cv.getContext("2d");
      g.strokeStyle = g.fillStyle = "rgba(240,240,232,0.92)";
      g.lineWidth = 18;
      g.beginPath();
      g.arc(256, 256, 236, 0, Math.PI * 2);
      g.stroke();
      g.font = "bold 300px Arial, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("H", 256, 272);
      const map = new THREE.CanvasTexture(cv);
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 8;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
      m.position.set(s.reduce((a, p) => a + p[0], 0) / s.length, 0.02, s.reduce((a, p) => a + p[2], 0) / s.length);
      m.receiveShadow = true;
      this.group.add(m);
    }
    if (w.rescue.length) {
      const mat = new THREE.MeshBasicMaterial({ color: "#2fb34a", transparent: true, opacity: 0.22, depthWrite: false });
      for (const [i, j] of w.rescue) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL, CELL), mat);
        m.rotation.x = -Math.PI / 2;
        m.position.set((i + 0.5) * CELL, 0.03, (j + 0.5) * CELL);
        this.group.add(m);
      }
    }
  }

  buildSnow() {
    const n = 4000;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([Math.random() * 60 - 30, Math.random() * 18, Math.random() * 60 - 30], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const cv = document.createElement("canvas");
    cv.width = cv.height = 32;
    const c = cv.getContext("2d");
    const grd = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = grd;
    c.fillRect(0, 0, 32, 32);
    this.snow = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, color: "#ffffff" }));
    this.snow.frustumCulled = false;
    this.scene.add(this.snow);
  }

  // Rain: streaks that follow you around, and a flash of lightning now and then.
  buildRain() {
    const n = 2600;
    const pos = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * 44 - 22, y = Math.random() * 18, z = Math.random() * 44 - 22;
      pos.set([x, y, z, x + 0.05, y + 0.55, z], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: "#c4d2dc", transparent: true, opacity: 0.32, depthWrite: false }));
    this.rain.frustumCulled = false;
    this.scene.add(this.rain);
    this.flash = new THREE.HemisphereLight("#dfe9ff", "#8fa0b8", 0);
    this.scene.add(this.flash);
    this.lights.push(this.flash);
    this.nextFlash = 6 + Math.random() * 10;
  }

  stepRain(dt, cam) {
    const p = this.rain.geometry.attributes.position;
    const a = p.array;
    const ox = Math.round(cam.position.x / 4) * 4, oz = Math.round(cam.position.z / 4) * 4;
    this.rain.position.set(ox, 0, oz);
    for (let i = 0; i < a.length; i += 6) {
      let y = a[i + 1] - dt * (15 + (i % 5));
      // It stops at the ground, or at the roof if there is one.
      if (y < (this.world.roofedAt(a[i] + ox, a[i + 2] + oz) ? 3.5 : 0)) y = 14 + Math.random() * 4;
      a[i + 1] = y;
      a[i + 4] = y + 0.55;
    }
    p.needsUpdate = true;
    this.nextFlash -= dt;
    if (this.nextFlash < 0) {
      this.nextFlash = 14 + Math.random() * 22;
      this.flashAt = 0.35;
      this.onThunder?.();
    }
    if (this.flashAt > 0) this.flashAt -= dt;
    this.flash.intensity = this.flashAt > 0 ? (Math.floor(this.flashAt * 20) % 3 ? 2.2 : 0.4) : 0;
  }

  update(dt, cam) {
    this.time = (this.time || 0) + dt;
    this.sea?.normalMap.offset.set(this.time * 0.02, this.time * 0.011);
    this.stream?.normalMap.offset.set(this.time * 0.09, this.time * 0.015);
    if (this.radar) this.radar.rotation.y += dt * 2;
    this.stepLamps(dt, cam);
    if (this.rain) this.stepRain(dt, cam);
    if (!this.snow) return;
    const p = this.snow.geometry.attributes.position;
    const a = p.array;
    const t = performance.now() / 1000;
    for (let i = 0; i < a.length; i += 3) {
      a[i + 1] -= dt * (1.2 + (i % 7) * 0.08);
      a[i] += Math.sin(t + i) * dt * 0.3;
      if (a[i + 1] < (this.world.roofedAt(a[i] + this.snow.position.x, a[i + 2] + this.snow.position.z) ? 3.5 : 0)) a[i + 1] = 17 + Math.random();
    }
    p.needsUpdate = true;
    // The flurry follows you around, snapped so it doesn't swim.
    this.snow.position.set(Math.round(cam.position.x / 4) * 4, 0, Math.round(cam.position.z / 4) * 4);
  }

  dispose() {
    this.scene.remove(this.group);
    for (const l of this.lights) l.parent?.remove(l);
    if (this.snow) this.scene.remove(this.snow);
    if (this.rain) { this.scene.remove(this.rain); this.rain.geometry.dispose(); }
    this.group.traverse((o) => o.geometry?.dispose());
  }
}

// cuts splits a span at every cell boundary.
function cuts(a, b) {
  const out = [a];
  for (let v = Math.floor(a / CELL + 1e-6) * CELL + CELL; v < b - 1e-6; v += CELL) if (v > a + 1e-6) out.push(v);
  out.push(b);
  return out;
}
