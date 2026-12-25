// Things that grow and flow: jungle trees and palms, ferns, and water (the
// stream and the sea). Leaves are cards with drawn textures; each kind is one
// instanced mesh, so a whole jungle is a handful of draw calls.

import * as THREE from "three";

export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// A frond, stem at the bottom: leaflets either side of a rib.
function frondTexture() {
  const rnd = random(5);
  return canvasTexture(128, 512, (g, w, h) => {
    for (let i = 0; i < 64; i++) {
      const y = h - 8 - (i / 64) * (h - 30);
      const reach = (w / 2 - 3) * Math.sin(Math.PI * Math.min(1, 0.16 + (i / 64) * 0.86));
      for (const s of [-1, 1]) {
        const l = 26 + rnd() * 24;
        g.fillStyle = `hsl(${84 + rnd() * 26}, ${42 + rnd() * 18}%, ${l}%)`;
        g.beginPath();
        g.moveTo(w / 2, y + 5);
        g.quadraticCurveTo(w / 2 + s * reach * 0.6, y - 8, w / 2 + s * reach, y - 26);
        g.quadraticCurveTo(w / 2 + s * reach * 0.5, y - 14, w / 2, y - 5);
        g.fill();
      }
    }
    g.fillStyle = "#7d8a45";
    g.fillRect(w / 2 - 2, 14, 4, h - 14);
  });
}

// A spray of broad leaves.
function leavesTexture() {
  const rnd = random(9);
  return canvasTexture(256, 256, (g, w) => {
    for (let i = 0; i < 230; i++) {
      const r = Math.sqrt(rnd()) * (w / 2 - 20), a = rnd() * Math.PI * 2;
      g.save();
      g.translate(w / 2 + Math.cos(a) * r, w / 2 + Math.sin(a) * r);
      g.rotate(rnd() * Math.PI * 2);
      g.fillStyle = `hsl(${82 + rnd() * 36}, ${38 + rnd() * 22}%, ${17 + (i / 230) * 22 + rnd() * 8}%)`;
      g.beginPath();
      g.ellipse(0, 0, 15, 6.5, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });
}

class Cards {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.idx = []; }
  // strip runs along points (centre lines), `width(t)` across the side vector.
  strip(points, side, width) {
    const base = this.pos.length / 3;
    points.forEach((p, i) => {
      const t = i / (points.length - 1);
      const w = width(t) / 2;
      for (const s of [-1, 1]) {
        this.pos.push(p[0] + side[0] * w * s, p[1] + side[1] * w * s, p[2] + side[2] * w * s);
        this.nor.push(p[0] * 0.15, 1, p[2] * 0.15); // lit from above, like foliage
        this.uv.push((s + 1) / 2, t);
      }
      if (i) this.idx.push(base + i * 2 - 2, base + i * 2 - 1, base + i * 2 + 1, base + i * 2 - 2, base + i * 2 + 1, base + i * 2);
    });
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.normalizeNormals();
    return g;
  }
}

const PALM = 7.2, LEAN = 0.7, TREE = 9;

function palmCrown() {
  const c = new Cards();
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * Math.PI * 2 + (i % 3) * 0.2;
    const up = i % 2 ? 0.75 : 0.25, len = i % 2 ? 2.9 : 3.5;
    const pts = [];
    for (let k = 0; k <= 5; k++) {
      const t = k / 5;
      pts.push([LEAN + Math.cos(a) * len * t, PALM + up * Math.sin(t * 2.2) * 1.3 - t * t * 1.7, Math.sin(a) * len * t]);
    }
    c.strip(pts, [-Math.sin(a), 0, Math.cos(a)], () => 1.05);
  }
  return c.geometry();
}

function broadCrown() {
  const c = new Cards();
  const rnd = random(21);
  for (let i = 0; i < 30; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 2.9, y = TREE - 2.2 + rnd() * 3 - r * 0.25;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, s = 1.5 + rnd() * 1.1;
    const tilt = rnd() * 1.1, b = rnd() * Math.PI * 2;
    const along = [Math.cos(b) * Math.cos(tilt) * s, Math.sin(tilt) * s, Math.sin(b) * Math.cos(tilt) * s];
    c.strip([[x - along[0], y - along[1], z - along[2]], [x + along[0], y + along[1], z + along[2]]], [-Math.sin(b), 0, Math.cos(b)], () => s * 2);
  }
  return c.geometry();
}

function fern() {
  const c = new Cards();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (i % 2) * 0.25, len = i % 2 ? 0.55 : 0.75;
    const pts = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      pts.push([Math.cos(a) * len * t, Math.sin(t * 2.3) * 0.42, Math.sin(a) * len * t]);
    }
    c.strip(pts, [-Math.sin(a), 0, Math.cos(a)], () => 0.26);
  }
  return c.geometry();
}

function trunk(h, r0, r1, lean) {
  const g = new THREE.CylinderGeometry(r1, r0, h, 10, 6, true);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h;
    p.setX(i, p.getX(i) + lean * t * t);
    uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * h * 0.4);
  }
  g.computeVertexNormals();
  return g;
}

let shared = null;
function assets() {
  if (shared) return shared;
  const leaf = (map, color = "#ffffff") => new THREE.MeshStandardMaterial({ map, color, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 });
  shared = { frond: leaf(frondTexture()), leaves: leaf(leavesTexture()), fern: leaf(frondTexture(), "#b9c9a0") };
  return shared;
}

function instanced(group, geo, mat, spots, { cast = true, tint } = {}) {
  if (!spots.length) return;
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  const o = new THREE.Object3D();
  spots.forEach((s, i) => {
    o.position.set(s.x, s.y || 0, s.z);
    o.rotation.set(0, s.turn, 0);
    o.scale.setScalar(s.size || 1);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    if (tint) mesh.setColorAt(i, new THREE.Color().setHSL(0.22 + s.shade * 0.06, 0.25, 0.68 + s.shade * 0.2));
  });
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  group.add(mesh);
}

// growJungle plants the map's trees, more on top of the rocks around it, and
// ferns along the ground, low enough that nobody can hide in them.
export function growJungle(group, world, cell, barkMaterial) {
  const A = assets();
  const rnd = random(77);
  const palms = [], broad = [], ferns = [];
  const { w, h, grid } = world;
  const open = (i, j) => { const ch = grid[j]?.[i]; return ch !== undefined && ch !== "#"; };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const ch = grid[j][i];
      const x = (i + 0.5) * cell, z = (j + 0.5) * cell;
      const s = { x, z, turn: rnd() * 6.28, shade: rnd() };
      if (ch === "t") (rnd() < 0.45 ? palms : broad).push({ ...s, size: 0.92 + rnd() * 0.2 });
      else if (ch === "#") {
        const edge = open(i - 1, j) || open(i + 1, j) || open(i, j - 1) || open(i, j + 1);
        if (rnd() < (edge ? 0.2 : 0.12)) (rnd() < 0.4 ? palms : broad).push({ ...s, y: 5.9, size: 0.6 + rnd() * 0.45 });
        if (edge) for (let k = 0; k < 2; k++) ferns.push({ x: x + (rnd() - 0.5) * 1.8, y: 5.95, z: z + (rnd() - 0.5) * 1.8, turn: rnd() * 6.28, size: 1.2 + rnd() * 0.9, shade: rnd() });
      } else if (ch === "." || ch === "t") {
        const bank = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => "#,Wt".includes(grid[j + b]?.[i + a] ?? "#"));
        const n = bank.length ? 1 + Math.floor(rnd() * 3) : rnd() < 0.3 ? 1 : 0;
        for (let k = 0; k < n; k++) {
          const [a, b] = bank.length ? bank[Math.floor(rnd() * bank.length)] : [0, 0];
          ferns.push({ x: x + a * 0.65 + (rnd() - 0.5) * (a ? 0.4 : 1.6), z: z + b * 0.65 + (rnd() - 0.5) * (b ? 0.4 : 1.6), turn: rnd() * 6.28, size: 0.7 + rnd() * 0.5, shade: rnd() });
        }
      }
    }
  instanced(group, trunk(TREE, 0.4, 0.2, 0), barkMaterial, broad);
  instanced(group, broadCrown(), A.leaves, broad, { tint: true });
  instanced(group, trunk(PALM, 0.27, 0.15, LEAN), barkMaterial, palms);
  instanced(group, palmCrown(), A.frond, palms, { tint: true });
  instanced(group, fern(), A.fern, ferns, { cast: false, tint: true });
}

// Ripples: a tiling normal map from a sum of waves.
function rippleTexture() {
  const n = 256;
  const rnd = random(3);
  const waves = Array.from({ length: 22 }, () => ({ kx: Math.round((rnd() - 0.5) * 18), ky: Math.round((rnd() - 0.5) * 18), p: rnd() * 6.28, a: 0.4 + rnd() }));
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let dx = 0, dy = 0;
      for (const w of waves) {
        const c = Math.cos(((w.kx * x + w.ky * y) / n) * Math.PI * 2 + w.p) * w.a;
        dx += c * w.kx;
        dy += c * w.ky;
      }
      const v = [-dx * 0.018, -dy * 0.018, 1];
      const l = Math.hypot(...v);
      data.set([(v[0] / l * 0.5 + 0.5) * 255, (v[1] / l * 0.5 + 0.5) * 255, (v[2] / l * 0.5 + 0.5) * 255, 255], (y * n + x) * 4);
    }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function waterMaterial({ color, opacity = 1, repeat = [1, 1], bump = 1 }) {
  const normalMap = rippleTexture();
  normalMap.repeat.set(...repeat);
  return new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.1, normalMap, normalScale: new THREE.Vector2(bump, bump), transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
}
