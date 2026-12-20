// Procedural ground: outfield, pitch and creases, stumps, rope and boards, stands with an instanced
// crowd, sight screens, floodlights, sky and lighting. Everything is built in Unity coordinates
// under the view's root, which build() adds to Engine.world (re-parent it freely).
//
// Beyond the C#: lettered LED boards, instanced spectators in a team-tinted palette, framed sight
// screens, tapered floodlight towers with lamp banks (and glow at night), a gradient sky dome with a
// sun glow, image-based ambient light built from the same trilight colours, and a pitch texture
// with footmarks and cracks.

import { THREE, Mathf, V, v3, Q, Color, Random } from "../core/Unity.js";
import { Engine, Time, Screen } from "../core/Engine.js";
import { Conv } from "../core/Conv.js";
import { Geometry } from "../../sim/core/Geometry.js";
import { PitchType } from "../../sim/model/Enums.js";
import { Roof } from "../../sim/model/Stadium.js";
import { Mats } from "./Mats.js";
import { MeshUtil, PrimitiveType } from "./MeshUtil.js";
import { ProceduralTextures, configure } from "./ProceduralTextures.js";

export class StadiumView {
  constructor() {
    /** @type {THREE.Group} */ this.root = null;
    /** Stands, screens and lights; rotated 180° when the over is bowled from the far end. */
    /** @type {THREE.Group} */ this.venue = null;
    /** @type {StumpSet} */ this.strikerStumps = null;
    /** @type {StumpSet} */ this.bowlerStumps = null;
    this.boundaryRadius = 0;
    /** @type {THREE.DirectionalLight} */ this.sun = null;
    /** Instanced spectators: { torsos, heads } InstancedMeshes, or null. */
    this.crowd = null;
    this._environment = null;
  }

  /** C# Root is a GameObject; root.transform is the same object here. */
  get gameObject() { return this.root; }

  /** Re-tint the spectators' shirts, e.g. with both teams' colours (array of Color). */
  setCrowdColors(colors) {
    if (!this.crowd || !colors?.length) return;
    const { torsos } = this.crowd;
    const c = new THREE.Color();
    for (let i = 0; i < torsos.count; i++) {
      const pick = colors[(Math.random() * colors.length) | 0];
      c.copy(pick.toThree()).multiplyScalar(0.7 + Math.random() * 0.3);
      torsos.setColorAt(i, c);
    }
    torsos.instanceColor.needsUpdate = true;
  }

  /** Removes the ground and frees its GPU resources, including the shadow map and environment. */
  destroy() {
    this.sun?.dispose();
    if (this._environment) {
      if (Engine.scene?.environment === this._environment.texture) Engine.scene.environment = null;
      this._environment.dispose();
      this._environment = null;
    }
    this.root?.traverse((o) => { if (o.isInstancedMesh) o.dispose(); });
    Engine.destroy(this.root);
  }
}

export class StumpSet {
  constructor() {
    /** @type {THREE.Object3D[]} */ this.stumps = new Array(3);
    /** @type {THREE.Object3D[]} */ this.bails = new Array(2);
    this._stumpPos = null;
    this._bailPos = null;
    this._stumpRot = null;
    this._bailRot = null;
    this._bailVel = null;
    this._brokenAt = -1;
    this._direction = 1;
  }

  capture() {
    this._stumpPos = this.stumps.map((s) => s.position.clone());
    this._stumpRot = this.stumps.map((s) => s.quaternion.clone());
    this._bailPos = this.bails.map((b) => b.position.clone());
    this._bailRot = this.bails.map((b) => b.quaternion.clone());
    this._bailVel = [V.zero, V.zero];
  }

  /** Knock the stumps back (toward +Z for the striker's set) and send the bails flying. */
  break(directionSign) {
    this._brokenAt = Time.time;
    this._direction = directionSign;
    for (let i = 0; i < 2; i++)
      this._bailVel[i] = v3(Random.range(-1.5, 1.5), Random.range(2.5, 4), directionSign * Random.range(2, 4));
  }

  /** Call every frame (uses Time.deltaTime, like the C#). */
  tick() {
    if (this._brokenAt < 0) return;
    const t = Time.time - this._brokenAt;
    const dt = Time.deltaTime;
    for (let i = 0; i < 3; i++) {
      const k = Math.min(t * 6, 1);
      const lean = k * (i === 1 ? 25 : 15 + 5 * i);
      this.stumps[i].quaternion.copy(Q.mul(this._stumpRot[i], Q.euler(lean * this._direction, 0, (i - 1) * 8 * k)));
    }
    for (let i = 0; i < 2; i++) {
      const b = this.bails[i];
      if (b.position.y <= 0.01 && t > 0.1) continue;
      this._bailVel[i] = V.add(this._bailVel[i], V.mul(V.down, 9.81 * dt));
      b.position.add(V.mul(this._bailVel[i], dt));
      b.quaternion.multiply(Q.euler(720 * dt, 360 * dt, 0));
      if (b.position.y < 0.01) b.position.y = 0.01;
    }
  }

  reset() {
    this._brokenAt = -1;
    if (!this._stumpPos) return;
    for (let i = 0; i < 3; i++) { this.stumps[i].position.copy(this._stumpPos[i]); this.stumps[i].quaternion.copy(this._stumpRot[i]); }
    for (let i = 0; i < 2; i++) { this.bails[i].position.copy(this._bailPos[i]); this.bails[i].quaternion.copy(this._bailRot[i]); }
  }
}

const one = { x: 1, y: 1 };

function group(name, parent) {
  const g = new THREE.Group();
  g.name = name;
  parent?.add(g);
  return g;
}

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export const StadiumBuilder = {
  /**
   * Builds the ground. Adds view.root to Engine.world when the engine is running.
   * whiteBall: limited-overs cricket, so the sight screens are black rather than white.
   */
  build(stadium, boundaryRadius, pitch, night, { whiteBall = false } = {}) {
    const view = new StadiumView();
    view.boundaryRadius = boundaryRadius;
    const root = group(`Stadium_${stadium.id}`, Engine.world);
    view.root = root;
    const venue = group("Venue", root);
    view.venue = venue;
    const R = boundaryRadius;

    // Outfield.
    const grassColor = pitch.type === PitchType.Dusty ? new Color(0.36, 0.55, 0.24) : new Color(0.27, 0.55, 0.22);
    const grassMat = Mats.textured(ProceduralTextures.grass(grassColor), one, 0.05);
    const outfield = MeshUtil.fromMesh("Outfield", MeshUtil.ellipseDisc(R + 12, R + 12, 128, 64), root, grassMat);
    outfield.castShadow = false;

    // Boundary rope and the advertising boards just behind it.
    const ropeColor = Conv.hex(stadium.primaryColor, new Color(0.1, 0.2, 0.5));
    buildRope(root, R, ropeColor);
    const boardTex = adBoardTexture(ropeColor, Conv.hex(stadium.seatColor, Color.white));
    MeshUtil.fromMesh("AdBoards", MeshUtil.ellipseWall(R + 5, R + 5, 0, 0.9, 160, true, 24), venue, Mats.unlitTextured(boardTex));

    buildInnerCircle(root);
    buildPitch(root, pitch, view);
    buildStands(venue, stadium, R, night, view);
    buildSightScreens(venue, R, whiteBall);
    if (stadium.floodlights) buildFloodlights(venue, R, night);
    view.sun = buildLighting(root, night, view);
    return view;
  },
};

/** LED advertising boards: four 32-texel blocks per repeat (white, a, b, a) as in the C#, lettered. */
/** A padded boundary rope: a thick sponsor-striped cushion lying on the grass at radius R, with a mown apron inside it. */
function buildRope(root, R, color) {
  MeshUtil.fromMesh("RopeApron", MeshUtil.ellipseRing(R - 0.9, R - 0.9, 0.8, 200, 0.012), root, Mats.unlit(new Color(0.2, 0.42, 0.17))).castShadow = false;
  const cv = canvas(256, 8);
  const g = cv.getContext("2d");
  for (let i = 0; i < 4; i++) {
    g.fillStyle = (i % 2 === 0 ? color : Color.white).toCss();
    g.fillRect(i * 64, 0, 64, 8);
  }
  const tex = configure(new THREE.CanvasTexture(cv), "Rope");
  const mat = Mats.textured(tex, { x: 36, y: 1 }, 0.25);
  const rope = new THREE.Mesh(new THREE.TorusGeometry(R, ROPE_RADIUS, 10, 320), mat);
  rope.name = "Rope";
  rope.rotation.x = Math.PI / 2;
  rope.position.y = ROPE_RADIUS * 0.8;
  rope.castShadow = true;
  rope.receiveShadow = true;
  root.add(rope);
}

/** Thickness of the cushioned rope (m); the ball track uses it to pop balls over. */
export const ROPE_RADIUS = 0.11;

function adBoardTexture(a, b) {
  const w = 1024, h = 64, block = w / 4;
  const cv = canvas(w, h);
  const g = cv.getContext("2d");
  const words = ["HEARTH", "BOUNDARY", "SIXER", "GAME ROOM"];
  const contrast = (c) => (0.299 * c.r + 0.587 * c.g + 0.114 * c.b > 0.6 ? "#14181f" : "#ffffff");
  for (let i = 0; i < 4; i++) {
    const bg = i % 4 === 0 ? Color.white : i % 2 === 0 ? a : b;
    g.fillStyle = bg.toCss();
    g.fillRect(i * block, 0, block, h);
    g.fillStyle = i === 0 ? a.toCss() : contrast(bg);
    g.font = `900 ${Math.round(h * 0.62)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    // The wall's U runs right-to-left seen from the field, so letter it mirrored.
    g.save();
    g.translate((i + 0.5) * block, h / 2 + 2);
    g.scale(-1, 1);
    g.fillText(words[i], 0, 0, block * 0.86);
    g.restore();
  }
  return configure(new THREE.CanvasTexture(cv), "AdBoards");
}

function buildInnerCircle(root) {
  const mat = Mats.unlit(new Color(0.95, 0.95, 0.95));
  const r = Geometry.innerCircleRadius;
  const half = Geometry.halfPitch;
  // Two semicircles around each set of stumps joined by straight lines, as a dotted marking.
  const dots = 96;
  const straight = 2 * half;
  const arc = Math.PI * r;
  const perimeter = 2 * straight + 2 * arc;
  const inst = new THREE.InstancedMesh(MeshUtil.primitive(PrimitiveType.Cylinder), mat, dots);
  inst.name = "CircleDots";
  const m = new THREE.Matrix4(), q = Q.identity, s = v3(0.35, 0.005, 0.35);
  for (let i = 0; i < dots; i++) {
    let d = (i * perimeter) / dots;
    let p;
    if (d < arc) { const a = d / r; p = v3(Math.cos(a) * r, 0, half + Math.sin(a) * r); }
    else if ((d -= arc) < straight) p = v3(-r, 0, half - d);
    else if ((d -= straight) < arc) { const a = Math.PI + d / r; p = v3(Math.cos(a) * r, 0, -half + Math.sin(a) * r); }
    else { d -= arc; p = v3(r, 0, -half + d); }
    inst.setMatrixAt(i, m.compose(V.add(p, V.mul(V.up, 0.01)), q, s));
  }
  inst.computeBoundingSphere();
  root.add(inst);
}

function buildPitch(root, pitch, view) {
  const greenness = pitch.type === PitchType.Green ? 0.7 : pitch.type === PitchType.Dusty ? 0.05 : 0.3;
  const cracks = pitch.type === PitchType.Cracked ? 1 : pitch.type === PitchType.Dusty ? 0.4 : 0;
  const tex = ProceduralTextures.pitch(pitch.wear ?? 0, greenness, 128, 1024, cracks);
  const mat = Mats.textured(tex, one, 0.1);
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;
  const len = Geometry.pitchLength + 2 * 2.5;
  const strip = MeshUtil.part("Pitch", PrimitiveType.Quad, root, v3(0, 0.004, 0), v3(Geometry.pitchWidth, len, 1), mat, Q.euler(90, 0, 0));
  strip.castShadow = false;

  const white = Mats.unlit(new Color(0.97, 0.97, 0.95)).clone();
  white.polygonOffset = true;
  white.polygonOffsetFactor = -2;
  white.polygonOffsetUnits = -2;
  for (const end of [1, -1]) {
    const stumpsZ = end * Geometry.strikerStumpsZ;
    const poppingZ = end * Geometry.strikerPoppingZ;
    line(root, white, v3(0, 0, stumpsZ), 2.64, 0.05);
    line(root, white, v3(0, 0, poppingZ), 3.66, 0.05);
    for (const side of [1, -1]) {
      const x = side * Geometry.returnCreaseHalfWidth;
      const z0 = poppingZ, z1 = poppingZ + end * 2.44;
      lineAlong(root, white, v3(x, 0, (z0 + z1) / 2), Math.abs(z1 - z0), 0.05);
      const wx = side * Geometry.wideLineX;
      lineAlong(root, white, v3(wx, 0, poppingZ - end * 0.15), 0.3, 0.04);
    }
    const set = buildStumps(root, stumpsZ);
    if (end === 1) view.strikerStumps = set;
    else view.bowlerStumps = set;
  }
}

function crease(root, m, centre, sx, sz) {
  const p = MeshUtil.part("Crease", PrimitiveType.Quad, root, V.add(centre, V.mul(V.up, 0.008)), v3(sx, sz, 1), m, Q.euler(90, 0, 0));
  p.castShadow = false;
  return p;
}
const line = (root, m, centre, lengthX, width) => crease(root, m, centre, lengthX, width);
const lineAlong = (root, m, centre, lengthZ, width) => crease(root, m, centre, width, lengthZ);

function buildStumps(root, z) {
  const set = new StumpSet();
  const wood = Mats.lit(new Color(0.93, 0.88, 0.74), 0.3);
  const holder = group("Stumps", root);
  holder.position.set(0, 0, z);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * (Geometry.stumpsHalfWidth - 0.0175);
    const pivot = group(`Stump${i}`, holder);
    pivot.position.set(x, 0, 0);
    MeshUtil.part("Stump", PrimitiveType.Cylinder, pivot, v3(0, Geometry.stumpHeight / 2, 0), v3(0.035, Geometry.stumpHeight / 2, 0.035), wood);
    set.stumps[i] = pivot;
  }
  for (let i = 0; i < 2; i++) {
    const x = ((i === 0 ? -1 : 1) * (Geometry.stumpsHalfWidth - 0.0175)) / 2;
    set.bails[i] = MeshUtil.part("Bail", PrimitiveType.Cylinder, holder, v3(x, Geometry.stumpHeight + 0.012, 0), v3(0.016, 0.055, 0.016), wood, Q.euler(0, 0, 90));
  }
  set.capture();
  return set;
}

function buildStands(venue, s, R, night, view) {
  const seat = Conv.hex(s.seatColor, new Color(0.2, 0.4, 0.7));
  const primary = Conv.hex(s.primaryColor, new Color(0.2, 0.25, 0.3));
  const structure = primary.mul(0.8);
  const fill = Mathf.clamp01(0.55 + (s.capacity ?? 30000) / 200000);
  const crowdMat = Mats.textured(ProceduralTextures.crowd(seat, fill), one, 0);
  const concrete = Mats.lit(new Color(0.55, 0.55, 0.57));
  const fascia = Mats.lit(structure);

  let inner = R + 9;
  let baseY = 0.6;
  const tiers = Mathf.clamp(s.tiers ?? 2, 1, 3);
  const rakes = [];
  for (let t = 0; t < tiers; t++) {
    const depth = 18, height = 9;
    MeshUtil.fromMesh(`Tier${t}`, MeshUtil.standBowl(inner, inner, depth, baseY, height, 96, 0, 360, 36), venue, crowdMat).castShadow = false;
    MeshUtil.fromMesh(`Fascia${t}`, MeshUtil.ellipseWall(inner, inner, baseY - (t === 0 ? 0.6 : 3), t === 0 ? 0.6 : 3, 96, true), venue, t === 0 ? concrete : fascia).castShadow = false;
    rakes.push({ inner, baseY, depth, height });
    inner += depth + 2;
    baseY += height + 3;
  }
  MeshUtil.fromMesh("BackWall", MeshUtil.ellipseWall(inner - 2, inner - 2, 0, baseY + 2, 96, true), venue, fascia).castShadow = false;
  if (s.roof != null && s.roof !== Roof.Open) {
    const roof = MeshUtil.standBowl(inner - 22, inner - 22, 24, baseY + 6, 2, 96, 0, 360, 1);
    const roofMat = Mats.lit(new Color(0.85, 0.86, 0.88)).clone();
    roofMat.side = THREE.DoubleSide;
    MeshUtil.fromMesh("Roof", roof, venue, roofMat);
  }
  view.crowd = buildCrowd(venue, rakes, R, fill, [primary, seat]);
}

/** Seated spectators as two instanced meshes (shirts and heads) on the stand rakes. */
function buildCrowd(venue, rakes, R, fill, teamColors) {
  const shirts = [
    Color.white, new Color(0.1, 0.2, 0.6), new Color(0.9, 0.5, 0.1), new Color(0.8, 0.1, 0.1),
    new Color(0.95, 0.85, 0.2), new Color(0.1, 0.5, 0.2), new Color(0.15, 0.15, 0.15), new Color(0.4, 0.75, 0.95),
  ];
  const seats = [];
  const rows = 16, spacing = 0.8, maxCount = Screen.isTouch ? 9000 : 26000;
  for (let t = 0; t < rakes.length; t++) {
    const k = rakes[t];
    for (let r = 0; r < rows; r++) {
      const f = (r + 0.6) / rows;
      const rad = k.inner + k.depth * f;
      const y = k.baseY + k.height * f;
      const n = Math.floor((Math.PI * 2 * rad) / spacing);
      const screenHalf = 8.5 / rad + 0.02;
      for (let i = 0; i < n; i++) {
        const a = ((i + Random.range(-0.2, 0.2)) / n) * Math.PI * 2;
        // Nobody sits behind the sight screens in the lower tier.
        if (t === 0 && (Math.abs(a - Math.PI / 2) < screenHalf || Math.abs(a - Math.PI * 1.5) < screenHalf)) continue;
        if (Random.value > fill * 0.92) continue;
        seats.push(a, rad, y);
      }
    }
  }
  let count = seats.length / 3;
  const keep = Math.min(1, maxCount / Math.max(count, 1));

  const torsoGeo = new THREE.BoxGeometry(0.44, 0.52, 0.28).translate(0, 0.42, 0);
  const headGeo = new THREE.IcosahedronGeometry(0.12, 0).translate(0, 0.84, 0.02);
  const mat = new THREE.MeshStandardMaterial({ name: "Crowd", roughness: 0.9, metalness: 0 });
  const torsos = new THREE.InstancedMesh(torsoGeo, mat, Math.ceil(count * keep) + 1);
  const heads = new THREE.InstancedMesh(headGeo, mat, Math.ceil(count * keep) + 1);
  torsos.name = "CrowdShirts";
  heads.name = "CrowdHeads";
  const m = new THREE.Matrix4(), c = new THREE.Color();
  let n = 0;
  for (let i = 0; i < count && n < torsos.instanceMatrix.count; i++) {
    if (keep < 1 && Random.value > keep) continue;
    const a = seats[i * 3], rad = seats[i * 3 + 1], y = seats[i * 3 + 2];
    const pos = v3(Math.cos(a) * rad, y, Math.sin(a) * rad);
    const face = Q.lookRotation(v3(-Math.cos(a), 0, -Math.sin(a)));
    const rot = Q.mul(face, Q.euler(Random.range(-4, 8), Random.range(-25, 25), 0));
    const sc = Random.range(0.92, 1.08);
    m.compose(pos, rot, v3(sc, sc * Random.range(0.95, 1.1), sc));
    torsos.setMatrixAt(n, m);
    heads.setMatrixAt(n, m);
    const shirt = Random.value < 0.45 ? teamColors[Random.rangeInt(0, teamColors.length)] : shirts[Random.rangeInt(0, shirts.length)];
    torsos.setColorAt(n, c.copy(shirt.toThree()).multiplyScalar(Random.range(0.65, 1)));
    heads.setColorAt(n, c.copy(Conv.skin(Random.value).toThree()).multiplyScalar(0.9));
    n++;
  }
  torsos.count = heads.count = n;
  for (const im of [torsos, heads]) {
    im.castShadow = false;
    im.receiveShadow = false;
    im.instanceMatrix.needsUpdate = true;
    im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    venue.add(im);
  }
  return { torsos, heads };
}

/** The screen behind the bowler's arm contrasts with the ball: black for the white ball, white for red or pink. */
function buildSightScreens(venue, R, whiteBall) {
  const screen = whiteBall ? Mats.lit(new Color(0.04, 0.04, 0.05), 0.08) : Mats.lit(new Color(0.96, 0.96, 0.96), 0.05);
  const frame = Mats.lit(new Color(0.18, 0.19, 0.21), 0.3);
  for (const end of [1, -1]) {
    MeshUtil.part("SightScreen", PrimitiveType.Cube, venue, v3(0, 4, end * (R + 7)), v3(16, 8, 0.6), screen);
    MeshUtil.part("SightScreenFrame", PrimitiveType.Cube, venue, v3(0, 4.1, end * (R + 7.4)), v3(16.6, 8.6, 0.3), frame);
    for (const x of [-6, 0, 6])
      MeshUtil.part("SightScreenLeg", PrimitiveType.Cube, venue, v3(x, 1.5, end * (R + 8.6)), v3(0.25, 3, 2.4), frame, Q.euler(end * -28, 0, 0));
  }
}

function lampTexture(night) {
  const cv = canvas(128, 80);
  const g = cv.getContext("2d");
  g.fillStyle = "#2a2d33";
  g.fillRect(0, 0, 128, 80);
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 8; x++) {
      const cx = 8 + x * 16, cy = 8 + y * 16;
      const grd = g.createRadialGradient(cx, cy, 0, cx, cy, 7);
      grd.addColorStop(0, night ? "#ffffff" : "#e8eaec");
      grd.addColorStop(0.6, night ? "#fffbe8" : "#c9ccd0");
      grd.addColorStop(1, night ? "#b8b49a" : "#8d9096");
      g.fillStyle = grd;
      g.beginPath();
      g.arc(cx, cy, 6.5, 0, Math.PI * 2);
      g.fill();
    }
  return configure(new THREE.CanvasTexture(cv), "Lamps");
}

let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const cv = canvas(128, 128);
  const g = cv.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,245,1)");
  grd.addColorStop(0.15, "rgba(255,252,230,0.55)");
  grd.addColorStop(0.45, "rgba(255,245,210,0.12)");
  grd.addColorStop(1, "rgba(255,245,210,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowTex = configure(new THREE.CanvasTexture(cv), "Glow", THREE.ClampToEdgeWrapping);
  glowTex.userData.shared = true;
  return glowTex;
}

function buildFloodlights(venue, R, night) {
  const steel = Mats.lit(new Color(0.6, 0.62, 0.65), 0.4);
  const lampColor = night ? new Color(1, 1, 0.92) : new Color(0.85, 0.85, 0.85);
  const lampFace = new THREE.MeshBasicMaterial({ name: "LampFace", color: lampColor.toThree(), map: lampTexture(night), toneMapped: !night });
  const pylonGeo = new THREE.CylinderGeometry(0.42, 1.05, 60, 10, 1, true);
  for (const a of [40, 140, 220, 320]) {
    const rad = a * Mathf.Deg2Rad;
    const basePos = V.mul(v3(Math.cos(rad), 0, Math.sin(rad)), R + 70);
    const pylon = MeshUtil.fromMesh("Pylon", pylonGeo, venue, steel);
    pylon.position.copy(V.add(basePos, V.mul(V.up, 30)));
    pylon.castShadow = false;
    const head = MeshUtil.part("Lamps", PrimitiveType.Cube, venue, V.add(basePos, V.mul(V.up, 62)), v3(12, 7, 1), [steel, steel, steel, steel, lampFace, steel]);
    head.castShadow = false;
    head.quaternion.copy(Q.mul(Q.lookRotation(V.sub(v3(0, 62, 0), head.position), V.up), Q.euler(25, 0, 0)));
    // Cross-bracing under the head.
    MeshUtil.part("Brace", PrimitiveType.Cube, venue, V.add(basePos, V.mul(V.up, 58)), v3(6, 0.4, 0.4), steel, Q.lookRotation(V.sub(v3(0, 58, 0), head.position))).castShadow = false;
    if (night) {
      const sm = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide });
      const glow = new THREE.Sprite(sm);
      glow.name = "LampGlow";
      glow.position.copy(V.add(head.position, V.mul(V.normalized(V.sub(v3(0, 40, 0), head.position)), 2)));
      glow.scale.set(34, 34, 1);
      venue.add(glow);
    }
  }
}

/** Vertical gradient (ground, horizon, zenith) with an optional sun glow. Positions are object space, i.e. Unity space. */
function skyMaterial({ zenith, horizon, ground, sunDir, sunColor, sunSize, glow, stars = 0, env = false }) {
  return new THREE.ShaderMaterial({
    name: env ? "EnvGradient" : "Sky",
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      zenith: { value: zenith.toThree() },
      horizon: { value: horizon.toThree() },
      ground: { value: ground.toThree() },
      sunDir: { value: V.normalized(sunDir) },
      sunColor: { value: sunColor.toThree() },
      sunSize: { value: sunSize },
      glow: { value: glow },
      stars: { value: stars },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith, horizon, ground, sunColor, sunDir;
      uniform float sunSize, glow, stars;
      varying vec3 vDir;
      float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, zenith, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-h * 6.0, 0.0, 1.0));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (glow * pow(s, 8.0) + 0.6 * glow * pow(s, 64.0));
        col += sunColor * smoothstep(1.0 - sunSize, 1.0 - sunSize * 0.6, s) * 6.0;
        if (stars > 0.0 && h > 0.05) {
          vec3 cell = floor(d * 380.0);
          float st = step(0.9975, hash(cell));
          col += vec3(st * stars * smoothstep(0.05, 0.4, h));
        }
        gl_FragColor = vec4(col, 1.0);
        ${env ? "" : "#include <tonemapping_fragment>\n#include <colorspace_fragment>"}
      }`,
  });
}

function buildLighting(root, night, view) {
  const color = night ? new Color(0.95, 0.96, 1) : new Color(1, 0.96, 0.88);
  // Unity's light units are three's divided by π.
  const sun = new THREE.DirectionalLight(color.toThree(), (night ? 0.9 : 1.25) * Math.PI);
  sun.name = "Sun";
  const rot = night ? Q.euler(80, 20, 0) : Q.euler(52, -35, 0);
  const forward = Q.rotate(rot, V.forward);
  sun.position.copy(V.mul(forward, -160));
  sun.target.name = "SunTarget";
  root.add(sun);
  root.add(sun.target);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90;
  sc.near = 10; sc.far = 360;
  sc.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0001;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 1.5;
  sun.shadow.intensity = night ? 0.45 : 0.75;

  if (night) {
    // Fill from the floodlight towers.
    for (const a of [40, 140, 220, 320]) {
      const rad = a * Mathf.Deg2Rad;
      const fill = new THREE.DirectionalLight(new Color(1, 0.98, 0.92).toThree(), 0.22 * Math.PI);
      fill.name = "FloodFill";
      fill.position.set(Math.cos(rad) * 140, 62, Math.sin(rad) * 140);
      root.add(fill);
    }
  }

  // Trilight ambient: sky, equator and ground colours (RenderSettings.ambient*).
  const skyAmb = night ? new Color(0.35, 0.38, 0.45) : new Color(0.62, 0.7, 0.82);
  const eqAmb = night ? new Color(0.3, 0.3, 0.32) : new Color(0.55, 0.58, 0.55);
  const groundAmb = night ? new Color(0.15, 0.17, 0.15) : new Color(0.3, 0.35, 0.25);
  const sunDir = V.neg(forward);
  if (!applyEnvironment(view, skyAmb, eqAmb, groundAmb)) {
    const hemi = new THREE.HemisphereLight(skyAmb.toThree(), groundAmb.toThree(), Math.PI);
    hemi.name = "Ambient";
    root.add(hemi);
  }

  const skyMat = night
    ? skyMaterial({ zenith: new Color(0.012, 0.016, 0.045), horizon: new Color(0.11, 0.12, 0.17), ground: new Color(0.05, 0.06, 0.06), sunDir, sunColor: Color.black, sunSize: 0, glow: 0, stars: 0.8 })
    : skyMaterial({ zenith: new Color(0.22, 0.45, 0.82), horizon: new Color(0.74, 0.84, 0.94), ground: new Color(0.42, 0.46, 0.42), sunDir, sunColor: new Color(1, 0.93, 0.78), sunSize: 0.0015, glow: 0.35 });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1100, 48, 24), skyMat);
  sky.name = "Sky";
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  root.add(sky);
  if (Engine.scene) {
    Engine.scene.background = (night ? new Color(0.11, 0.12, 0.17) : new Color(0.74, 0.84, 0.94)).toThree();
    Engine.scene.fog = null;
  }
  return sun;
}

/** Image-based ambient from the trilight colours (adds specular sheen too). False without a renderer. */
function applyEnvironment(view, sky, equator, ground) {
  if (!Engine.renderer || !Engine.scene) return false;
  const scene = new THREE.Scene();
  const mat = skyMaterial({ zenith: sky, horizon: equator, ground, sunDir: V.up, sunColor: Color.black, sunSize: 0, glow: 0, env: true });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), mat);
  scene.add(mesh);
  const pmrem = new THREE.PMREMGenerator(Engine.renderer);
  const rt = pmrem.fromScene(scene, 0.02, 0.1, 200);
  pmrem.dispose();
  mesh.geometry.dispose();
  mat.dispose();
  Engine.scene.environment = rt.texture;
  view._environment = rt;
  return true;
}
