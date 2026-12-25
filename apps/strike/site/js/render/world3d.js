// Builds the 3D map from the simulation's boxes: textured walls, floors,
// crates and containers, roofs, the sky and the sun, lamps at night and
// falling snow. Faces are batched by material so a map is a handful of
// draw calls; indoor faces and wall bases are shaded darker, a cheap stand-in
// for the light that doesn't reach them.

import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { CELL } from "../data/maps.js";

const ROOFED = new Set(["r", "a", "b", "h", "W", "w"]);
const SOLID = new Set(["#", "W", "w", "=", "C"]);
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
  return new THREE.MeshStandardMaterial({
    map: tex(name, "diff", renderer),
    normalMap: tex(name, "nor", renderer),
    roughnessMap: tex(name, "rough", renderer),
    normalScale: new THREE.Vector2(opts.bump ?? 1, opts.bump ?? 1),
    color: new THREE.Color(opts.tint || "#ffffff"),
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
    for (const b of this.batches.values()) {
      const m = b.mesh();
      if (m) this.group.add(m);
    }
    this.buildBarrels();
    this.buildSky();
    this.buildLamps();
    this.buildMarkers();
    if (theme.snow) this.buildSnow();
  }

  buildMaterials() {
    const r = this.renderer;
    const look = this.world.map.look;
    const snow = this.theme.snow;
    const M = {
      wall: [pbr(r, look.wall), 3],
      trim: [pbr(r, look.trim), 2.5],
      ground: [pbr(r, snow ? look.snowGround : look.ground), snow ? 3 : 4],
      floor: [pbr(r, snow ? look.snowGround : look.floor), 3],
      inside: [pbr(r, look.inside), 2.5],
      crate: [pbr(r, look.crate), 1.7],
      ceiling: [pbr(r, "plastered_wall_04", { tint: "#d8d2c8" }), 3],
      roof: [pbr(r, "rusty_metal_02"), 3],
      snowcap: [pbr(r, "snow_02"), 3],
    };
    const containers = look.crate === "painted_metal_shutter"
      ? ["#9a3b2a", "#2f5f8a", "#3f6b3a", "#b8742a", "#7a7f86"]
      : ["#d0c0a0", "#b8a888", "#c8b898"];
    containers.forEach((tint, i) => (M[`stack${i}`] = [pbr(r, look.crate, { tint, metal: look.crate === "painted_metal_shutter" ? 0.4 : 0 }), 2.4]));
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
    return ROOFED.has(this.world.cell(x, z));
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
        case "inside": case "sill": case "lintel": this.cube(b, "trim", "trim"); break;
        case "low": this.cube(b, "trim", outdoorTop ? "snowcap" : "trim"); break;
        case "stack": {
          const key = `stack${(n++ * 7) % this.stackKinds}`;
          this.cube(b, key, outdoorTop ? "snowcap" : key);
          break;
        }
        case "crate": this.cube(b, "crate", outdoorTop ? "snowcap" : "crate"); break;
        case "step": this.cube(b, "trim", "floor"); break;
        case "roof": this.cube(b, "roof", snow ? "snowcap" : "roof", "ceiling"); break;
        default: break; // edges and barrels
      }
    }
  }

  buildGround() {
    const w = this.world;
    for (let j = 0; j < w.h; j++)
      for (let i = 0; i < w.w; i++) {
        const ch = w.grid[j][i];
        if (SOLID.has(ch) || (ch >= "1" && ch <= "6")) continue;
        const key = ROOFED.has(ch) ? "inside" : "AB".includes(ch) || ch === "R" ? "floor" : "ground";
        const x0 = i * CELL, x1 = x0 + CELL, z0 = j * CELL, z1 = z0 + CELL;
        const corner = (x, z) => {
          let solid = 0;
          for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) if (SOLID.has(w.cell(x + dx, z + dz))) solid++;
          return (ROOFED.has(ch) ? 0.75 : 1) * (1 - solid * 0.11);
        };
        this.batch(key).quad([[x0, 0, z1], [x1, 0, z1], [x1, 0, z0], [x0, 0, z0]], [0, 1, 0], [corner(x0, z1), corner(x1, z1), corner(x1, z0), corner(x0, z0)]);
      }
    // The world beyond the walls, so the horizon isn't empty from high up.
    const far = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshStandardMaterial({ color: this.theme.snow ? "#e8eef4" : "#8a7d68", roughness: 1 }));
    far.rotation.x = -Math.PI / 2;
    far.position.set(w.size[0] / 2, -0.02, w.size[1] / 2);
    far.receiveShadow = true;
    this.group.add(far);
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
    new HDRLoader().load(`assets/sky/${t.sky}.hdr`, (hdr) => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      scene.background = hdr;
      scene.environment = hdr;
      scene.backgroundIntensity = t.lamps ? 0.6 : 1;
      scene.environmentIntensity = t.ambient;
      this.ready = true;
    });
    scene.background = new THREE.Color(t.fog);
    scene.fog = new THREE.Fog(t.fog, 25, t.fogFar);
    this.renderer.toneMappingExposure = t.exposure;
    const [W, D] = this.world.size;
    const sun = new THREE.DirectionalLight(t.sunColor, t.sunPower);
    const dir = new THREE.Vector3(...t.sun).normalize();
    const c = new THREE.Vector3(W / 2, 0, D / 2);
    sun.position.copy(c).addScaledVector(dir, 80);
    sun.target.position.copy(c);
    sun.castShadow = true;
    const half = Math.hypot(W, D) / 2 + 4;
    Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 200 });
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    scene.add(sun, sun.target);
    const hemi = new THREE.HemisphereLight(t.lamps ? "#2a3550" : "#dfe8f5", t.lamps ? "#0a0c10" : "#6b5d48", t.lamps ? 0.5 : 0.9);
    scene.add(hemi);
    this.lights.push(sun, hemi);
  }

  // Ceiling lights indoors, and lamps on the walls outside at night.
  buildLamps() {
    const w = this.world;
    const night = !!this.theme.lamps;
    const spots = { in: [], out: [] };
    const hash = (i, j) => ((i * 73856093) ^ (j * 19349663)) >>> 0;
    for (let j = 1; j < w.h - 1; j++)
      for (let i = 1; i < w.w - 1; i++) {
        const ch = w.grid[j][i];
        if (SOLID.has(ch) || ch === "c" || ch === "o") continue;
        if (ROOFED.has(ch)) spots.in.push([i, j, hash(i, j)]);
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
    const glow = new THREE.MeshBasicMaterial({ color: night ? "#ffe2a8" : "#f4f0e6" });
    const fixture = new THREE.MeshStandardMaterial({ color: "#222", metalness: 0.6, roughness: 0.4 });
    let budget = night ? 14 : 8;
    for (const [i, j] of pick(spots.in, 7, 40)) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.3), glow);
      panel.position.set(x, 3.17, z);
      this.group.add(panel);
      if (budget-- > 0) this.light(x, 2.9, z, night ? "#ffd9a0" : "#fff3e0", night ? 9 : 6, 11);
    }
    for (const [i, j, , di, dj] of pick(spots.out, 13, 24)) {
      const x = (i + 0.5 + di * 0.46) * CELL, z = (j + 0.5 + dj * 0.46) * CELL;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.6), fixture);
      arm.position.set(x - di * 0.3, 4.2, z - dj * 0.3);
      arm.rotation.y = Math.atan2(di, dj);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), glow);
      head.position.set(x - di * 0.6, 4.05, z - dj * 0.6);
      this.group.add(arm, head);
      if (budget-- > 0) this.light(x - di * 0.6, 3.9, z - dj * 0.6, "#ffcf87", 26, 18);
    }
  }

  light(x, y, z, color, intensity, distance) {
    const l = new THREE.PointLight(color, intensity, distance, 1.6);
    l.position.set(x, y, z);
    this.group.add(l);
    this.lights.push(l);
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

  update(dt, cam) {
    if (!this.snow) return;
    const p = this.snow.geometry.attributes.position;
    const a = p.array;
    const t = performance.now() / 1000;
    for (let i = 0; i < a.length; i += 3) {
      a[i + 1] -= dt * (1.2 + (i % 7) * 0.08);
      a[i] += Math.sin(t + i) * dt * 0.3;
      if (a[i + 1] < 0) a[i + 1] += 18;
    }
    p.needsUpdate = true;
    // The flurry follows you around, snapped so it doesn't swim.
    this.snow.position.set(Math.round(cam.position.x / 4) * 4, 0, Math.round(cam.position.z / 4) * 4);
  }

  dispose() {
    this.scene.remove(this.group);
    for (const l of this.lights) l.parent?.remove(l);
    if (this.snow) this.scene.remove(this.snow);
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
