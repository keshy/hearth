// A procedural humanoid with procedural animation: batting swings, bowling action, throws, dives,
// keeping and umpire signals. Joint names follow the Mixamo skeleton.
//
// Usage: `const rig = Rig.create(name, look, parentObject3D)`. The rig is a plain class wrapping
// `rig.root` (an Object3D in Unity space; C# `rig.transform` / `rig.gameObject` are aliases of it).
// Whoever creates a rig must call `rig.update(dt)` once per frame, after moving it (it is the C#
// LateUpdate), e.g. from Engine.onLateUpdate. Destroy it with Engine.destroy(rig.root).
//
// Rendering: the C# builds ~50 separate meshes per character. Here every part is baked onto its
// joint in one rigidly skinned mesh (each vertex follows exactly one joint, so it moves like the
// separate parts did) with three material groups: matte, gloss (helmet shell and grille) and the
// kit shirt, whose canvas texture carries trim panels, cuffs, a name and the shirt number. That keeps
// a character at 3 draw calls (plus 3 for shadows).

import { THREE, Mathf, V, v3, Q, Color, worldPos, setWorldPos, worldRot, setWorldRot } from "../core/Unity.js";
import { Engine, Time } from "../core/Engine.js";
import { makeEnum } from "../../sim/core/Enum.js";
import { BodyMeshes, Ring } from "./BodyMeshes.js";
import { Headwear } from "./Kit.js";
import { applyBody, dirToBody } from "./BodySolver.js";
import { gait, readyBody, stanceBody, strideLength } from "./Moves.js";

export const Anim = makeEnum("Idle", "Ready", "Stance", "Swing", "Bowl", "Keep", "Dive", "Throw", "Celebrate", "Signal", "Appeal", "Gather");

export const UmpireSignal = makeEnum("None", "Out", "Four", "Six", "Wide", "NoBall", "Bye", "LegBye", "FreeHit");

const VEC = ["spine", "chest", "neck", "lSh", "lEl", "rSh", "rEl", "lHip", "lKn", "rHip", "rKn", "bat"];

/** Joint angles (Unity Euler degrees) for one frame. C# private struct. */
export class Pose {
  constructor() {
    this.hipsY = 0;
    this.hipsRoll = 0;
    this.hipsYaw = 0;
    for (const f of VEC) this[f] = V.zero;
  }
  clone() {
    const p = new Pose();
    p.hipsY = this.hipsY; p.hipsRoll = this.hipsRoll; p.hipsYaw = this.hipsYaw;
    for (const f of VEC) p[f] = this[f].clone();
    return p;
  }
  static lerp(a, b, k) {
    const p = new Pose();
    p.hipsY = Mathf.lerp(a.hipsY, b.hipsY, k);
    p.hipsRoll = Mathf.lerp(a.hipsRoll, b.hipsRoll, k);
    p.hipsYaw = Mathf.lerp(a.hipsYaw, b.hipsYaw, k);
    for (const f of VEC) p[f] = V.lerp(a[f], b[f], k);
    return p;
  }
}

// Material groups of the merged character mesh.
const MATTE = 0, GLOSS = 1, SHIRT = 2;
// Texture bands of the shirt (v ranges): chest, abdomen, sleeves.
const BAND_CHEST = [0, 0.45], BAND_ABDOMEN = [0.45, 0.8], BAND_SLEEVE = [0.8, 1];

let matteMat = null, glossMat = null;
function sharedMats() {
  if (!matteMat) {
    matteMat = new THREE.MeshStandardMaterial({ name: "RigMatte", vertexColors: true, roughness: 0.72, metalness: 0 });
    glossMat = new THREE.MeshStandardMaterial({ name: "RigGloss", vertexColors: true, roughness: 0.28, metalness: 0.1 });
    matteMat.userData.shared = glossMat.userData.shared = true;
  }
  return [matteMat, glossMat];
}

const shirtCache = new Map();
/** The kit shirt: colour, trim side panels and cuffs, name and number on the back, a badge on the chest. */
function shirtMaterial(look) {
  const key = `${look.shirt.toCss()}|${look.trim.toCss()}|${look.number || ""}|${look.name || ""}|${look.mirrored ? "m" : ""}`;
  let m = shirtCache.get(key);
  if (m) return m;
  const W = 512, H = 512;
  const cv = document.createElement("canvas");
  cv.width = W;
  cv.height = H;
  const g = cv.getContext("2d");
  const shirt = look.shirt.toCss(), trim = look.trim.toCss();
  g.fillStyle = shirt;
  g.fillRect(0, 0, W, H);
  // Subtle vertical gradient for fabric shading.
  const grd = g.createLinearGradient(0, 0, 0, BAND_ABDOMEN[1] * H);
  grd.addColorStop(0, "rgba(255,255,255,0.06)");
  grd.addColorStop(1, "rgba(0,0,0,0.08)");
  g.fillStyle = grd;
  g.fillRect(0, 0, W, BAND_ABDOMEN[1] * H);
  // Side panels at u = 0 / 1 (+X) and u = 0.5 (-X), down chest and abdomen.
  g.fillStyle = trim;
  const pw = 0.035 * W, top = BAND_CHEST[0] * H + 0.12 * H, bottom = BAND_ABDOMEN[1] * H;
  g.fillRect(0, top, pw, bottom - top);
  g.fillRect(W - pw, top, pw, bottom - top);
  g.fillRect(W / 2 - pw, top, pw * 2, bottom - top);
  // Shoulder piping across the top of the chest.
  g.fillRect(0, 0.06 * H, W, 0.012 * H);
  // Sleeve cuffs near the elbow end of the sleeve band.
  const sl = (t) => (BAND_SLEEVE[0] + (BAND_SLEEVE[1] - BAND_SLEEVE[0]) * t) * H;
  g.fillRect(0, sl(0.74), W, sl(0.84) - sl(0.74));
  // Contrast colour for lettering.
  const lum = (c) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
  const ink = Math.abs(lum(look.trim) - lum(look.shirt)) > 0.25 ? trim : lum(look.shirt) > 0.5 ? "#15171c" : "#f4f4f4";
  g.fillStyle = ink;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const bx = 0.75 * W;
  // A left-handed batter is a mirrored model, so the lettering is drawn backwards to read the right way.
  g.save();
  if (look.mirrored) { g.translate(2 * bx, 0); g.scale(-1, 1); }
  if (look.name) {
    g.font = `800 ${Math.round(0.045 * H)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.fillText(look.name.slice(0, 12), bx, 0.13 * H, 0.2 * W);
  }
  if (look.number) {
    g.font = `900 ${Math.round(0.2 * H)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.fillText(String(look.number), bx, 0.29 * H, 0.18 * W);
  }
  g.restore();
  // Badge on the left chest (player's left is -X: u between 0.25 and 0.5).
  g.beginPath();
  g.arc(0.33 * W, 0.2 * H, 0.022 * W, 0, Math.PI * 2);
  g.fillStyle = trim;
  g.fill();
  const tex = new THREE.CanvasTexture(cv);
  tex.name = "Shirt";
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.RepeatWrapping;
  tex.userData.shared = true;
  m = new THREE.MeshStandardMaterial({ name: "Shirt", map: tex, roughness: 0.82, metalness: 0 });
  m.userData.shared = true;
  shirtCache.set(key, m);
  return m;
}

// ---- Raw (three.js world) space helpers. Unity space is three's world with Z negated. ----------

const _inv = new THREE.Matrix4();
const _m3 = new THREE.Matrix3();
const toRaw = (v) => v3(v.x, v.y, -v.z);
function rawPoint(o, x, y, z) {
  o.updateWorldMatrix(true, false);
  return v3(x, y, z).applyMatrix4(o.matrixWorld);
}
function rawVector(o, v) {
  o.updateWorldMatrix(true, false);
  return v.clone().applyMatrix3(_m3.setFromMatrix4(o.matrixWorld));
}

export class Rig {
  constructor(name = "Rig") {
    /** @type {THREE.Group} */
    this.root = new THREE.Group();
    this.root.name = name;
    this.root.userData.rig = this;
    this._hips = this._spine = this._chest = this._neck = null;
    this._lSh = this._lEl = this._lHand = this._rSh = this._rEl = null;
    this._lHip = this._lKn = this._rHip = this._rKn = this._bat = null;
    this._anim = Anim.Idle;
    /** The move being played: () => body sample (see BodySolver.js), or null for a plain pose. */
    this._move = null;
    this._moveKey = null;
    this._shown = null;
    this._fade = null;
    this._stride = 0;
    this._heading = V.forward;
    this._signal = UmpireSignal.None;
    this._speed = 0;
    this._lastPos = V.zero;
    this._hipsBaseY = 0;
    this._signalTime = 0;
    this._look = null;
    this._rightHand = null;
    this._parts = [];
    this._bones = [];
  }

  get look() { return this._look; }
  get rightHand() { return this._rightHand; }
  /** Aliases for mechanical ports of `rig.transform` / `rig.gameObject`. */
  get transform() { return this.root; }
  get gameObject() { return this.root; }

  /** Builds a character under parent (Engine.world if omitted). */
  static create(name, look, parent) {
    const rig = new Rig(name);
    (parent ?? Engine.world)?.add(rig.root);
    rig._build(look);
    return rig;
  }

  _build(look) {
    this._look = look;
    const s = look.height / 1.8;
    const shirt = SHIRT;
    const trousers = [look.trousers, MATTE];
    const skin = [look.skin, MATTE];
    const trim = [look.trim, MATTE];
    const shoes = [look.shoes, MATTE];
    const pads = [look.pads, MATTE];
    const hair = [look.hair, MATTE];
    const glove = [look.keeperGloves ? new Color(0.95, 0.95, 0.9) : Color.lerp(look.pads, Color.white, 0.5), MATTE];
    const dark = [new Color(0.08, 0.07, 0.07), MATTE];
    const P = (name, mesh, parent, pos, mat, rot = null, scale = null, band = null) => this._part(name, mesh, parent, pos, mat, rot, scale, band);
    const J = (name, parent, pos) => this._joint(name, parent, pos);

    const body = new THREE.Object3D();
    body.name = "Body";
    this.root.add(body);
    body.scale.set(s * look.build, s, s * look.build);

    // Pelvis and torso: elliptical sections give a waist, a chest and shoulders.
    this._hips = J("mixamorig:Hips", body, v3(0, 0.95, 0));
    this._hipsBaseY = 0.95;
    P("Pelvis", BodyMeshes.loft("pelvis", [
      new Ring(0.12, 0.15, 0.095), new Ring(0.04, 0.165, 0.105), new Ring(-0.04, 0.175, 0.11, -0.01),
      new Ring(-0.1, 0.16, 0.1, -0.01), new Ring(-0.15, 0.1, 0.075), new Ring(-0.17, 0.02, 0.02),
    ]), this._hips, V.zero, trousers);
    this._spine = J("mixamorig:Spine", this._hips, v3(0, 0.08, 0));
    P("Abdomen", BodyMeshes.loft("abdomen", [
      new Ring(0.32, 0.165, 0.11, 0.005), new Ring(0.22, 0.15, 0.1, 0.01), new Ring(0.1, 0.145, 0.098, 0.008),
      new Ring(0.0, 0.152, 0.1), new Ring(-0.04, 0.155, 0.1),
    ]), this._spine, V.zero, shirt, null, null, BAND_ABDOMEN);
    this._chest = J("mixamorig:Spine2", this._spine, v3(0, 0.3, 0));
    P("Chest", BodyMeshes.loft("chest", [
      new Ring(0.255, 0.05, 0.045), new Ring(0.235, 0.13, 0.075), new Ring(0.2, 0.195, 0.1),
      new Ring(0.15, 0.21, 0.115, 0.005), new Ring(0.07, 0.195, 0.125, 0.015), new Ring(-0.02, 0.172, 0.115, 0.01),
      new Ring(-0.06, 0.165, 0.11, 0.005),
    ]), this._chest, V.zero, shirt, null, null, BAND_CHEST);
    P("Collar", BodyMeshes.loft("collar", [
      new Ring(0.275, 0.058, 0.055, 0.005), new Ring(0.235, 0.07, 0.065, 0.005), new Ring(0.225, 0.06, 0.055),
    ]), this._chest, V.zero, trim);

    this._neck = J("mixamorig:Neck", this._chest, v3(0, 0.22, 0));
    const neck = this._neck;
    P("NeckMesh", BodyMeshes.limb("neck", 0.08, 0.048, 0.055), neck, v3(0, 0.1, 0), skin);
    P("Head", BodyMeshes.ellipsoid("head", 0.085, 0.115, 0.1), neck, v3(0, 0.16, 0.012), skin);
    P("Jaw", BodyMeshes.ellipsoid("jaw", 0.07, 0.06, 0.075), neck, v3(0, 0.1, 0.03), skin);
    P("Nose", BodyMeshes.ellipsoid("nose", 0.016, 0.024, 0.02), neck, v3(0, 0.15, 0.108), skin);
    P("EarL", BodyMeshes.ellipsoid("ear", 0.012, 0.028, 0.02), neck, v3(-0.085, 0.155, 0.005), skin);
    P("EarR", BodyMeshes.ellipsoid("ear", 0.012, 0.028, 0.02), neck, v3(0.085, 0.155, 0.005), skin);
    P("EyeL", BodyMeshes.ellipsoid("eye", 0.014, 0.008, 0.006), neck, v3(-0.034, 0.175, 0.1), dark);
    P("EyeR", BodyMeshes.ellipsoid("eye", 0.014, 0.008, 0.006), neck, v3(0.034, 0.175, 0.1), dark);
    // Brows and mouth (web addition).
    const brow = [look.hair.mul(0.8), MATTE];
    P("BrowL", BodyMeshes.ellipsoid("brow", 0.019, 0.0045, 0.006), neck, v3(-0.035, 0.192, 0.099), brow, Q.euler(0, 0, -6));
    P("BrowR", BodyMeshes.ellipsoid("brow", 0.019, 0.0045, 0.006), neck, v3(0.035, 0.192, 0.099), brow, Q.euler(0, 0, 6));
    P("Mouth", BodyMeshes.ellipsoid("mouth", 0.022, 0.004, 0.006), neck, v3(0, 0.116, 0.1), [look.skin.mul(0.62), MATTE]);
    if (look.head !== Headwear.Helmet)
      P("Hair", BodyMeshes.dome("hair", 0.09, 0.12, 0.106, 0.5, 0.02), neck, v3(0, 0.17, 0.006), hair);
    this._buildHeadwear(look);

    // Arms: sleeve over the upper arm, bare forearm, gloved hands for batters and keepers.
    this._lSh = J("mixamorig:LeftArm", this._chest, v3(-0.2, 0.17, 0));
    this._rSh = J("mixamorig:RightArm", this._chest, v3(0.2, 0.17, 0));
    const gloved = look.gloves || look.keeperGloves;
    for (const [sh, side] of [[this._lSh, -1], [this._rSh, 1]]) {
      P("Deltoid", BodyMeshes.ellipsoid("deltoid", 0.052, 0.06, 0.055), sh, v3(0.004 * side, -0.03, 0), shirt, null, null, [BAND_SLEEVE[0] + 0.02, BAND_SLEEVE[0] + 0.02]);
      P("UpperArm", BodyMeshes.limb("upperarm", 0.27, 0.052, 0.04, 0.008, 0.4), sh, V.zero, shirt, null, null, BAND_SLEEVE);
      const el = J(side < 0 ? "mixamorig:LeftForeArm" : "mixamorig:RightForeArm", sh, v3(0, -0.29, 0));
      P("ForeArm", BodyMeshes.limb("forearm", 0.25, 0.042, 0.029, 0.006, 0.25), el, V.zero, skin);
      const hand = J(side < 0 ? "mixamorig:LeftHand" : "mixamorig:RightHand", el, v3(0, -0.27, 0));
      if (gloved) {
        const g = look.keeperGloves ? 1.35 : 1;
        P("Glove", BodyMeshes.ellipsoid("glove" + g.toFixed(2), 0.05 * g, 0.07 * g, 0.045 * g), hand, v3(0, -0.045, 0.005), glove);
        P("Cuff", BodyMeshes.limb("cuff", 0.05, 0.042, 0.045), hand, v3(0, 0.03, 0), glove);
        if (!look.keeperGloves) {
          // Padded finger rolls on the back of batting gloves (web addition).
          const rollC = [Color.lerp(glove[0], look.trim, 0.35), MATTE];
          for (let f = 0; f < 4; f++)
            P("FingerRoll", BodyMeshes.limb("fingerroll", 0.05, 0.011, 0.01), hand, v3((f - 1.5) * 0.022, -0.06, 0.038), rollC, Q.euler(10, 0, 0));
        }
      } else {
        P("Palm", BodyMeshes.ellipsoid("palm", 0.035, 0.05, 0.018), hand, v3(0, -0.045, 0), skin);
        P("Thumb", BodyMeshes.ellipsoid("thumb", 0.011, 0.025, 0.011), hand, v3(0.025 * -side, -0.035, 0.015), skin, Q.euler(0, 0, 30 * side));
      }
      if (side < 0) { this._lEl = el; this._lHand = hand; }
      else { this._rEl = el; this._rightHand = hand; }
    }

    // Legs: tapered thighs, calves with a bulge, pads with knee rolls, shaped boots.
    this._lHip = J("mixamorig:LeftUpLeg", this._hips, v3(-0.095, -0.07, 0));
    this._rHip = J("mixamorig:RightUpLeg", this._hips, v3(0.095, -0.07, 0));
    for (const [hip, side] of [[this._lHip, -1], [this._rHip, 1]]) {
      P("Thigh", BodyMeshes.limb("thigh", 0.42, 0.085, 0.055, 0.01, 0.25), hip, V.zero, trousers);
      const kn = J(side < 0 ? "mixamorig:LeftLeg" : "mixamorig:RightLeg", hip, v3(0, -0.43, 0));
      P("Shin", BodyMeshes.limb("shin", 0.4, 0.052, 0.034, 0.014, 0.28, 1, 0.015), kn, V.zero, trousers);
      if (look.hasPads) {
        P("Pad", BodyMeshes.loft("pad", [
          new Ring(0.17, 0.03, 0.02, 0.05), new Ring(0.14, 0.072, 0.04, 0.055), new Ring(0.06, 0.08, 0.05, 0.06),
          new Ring(0.0, 0.085, 0.06, 0.065), new Ring(-0.08, 0.078, 0.055, 0.06), new Ring(-0.25, 0.072, 0.052, 0.055),
          new Ring(-0.38, 0.068, 0.05, 0.06), new Ring(-0.41, 0.05, 0.03, 0.075), new Ring(-0.42, 0.01, 0.01, 0.08),
        ], 20), kn, V.zero, pads);
        for (let r = 0; r < 3; r++)
          P("PadRoll", BodyMeshes.limb("padroll", 0.5, 0.012, 0.012), kn, v3((r - 1) * 0.04, 0.12, 0.12 + (r === 1 ? 0.008 : 0)), pads);
        P("KneeRoll", BodyMeshes.ellipsoid("kneeroll", 0.08, 0.05, 0.05), kn, v3(0, 0.03, 0.1), pads);
        // Straps (web addition).
        const strap = [look.pads.mul(0.55), MATTE];
        for (const y of [0.08, -0.12, -0.3])
          P("PadStrap", BodyMeshes.loft("padstrap", [new Ring(0.012, 0.088, 0.062, 0.058), new Ring(-0.012, 0.088, 0.062, 0.058)]), kn, v3(0, y, 0), strap, null, v3(1.02, 1, 1.02));
      }
      const ankle = J("Ankle", kn, v3(0, -0.42, 0));
      P("Shoe", BodyMeshes.loft("shoe", [
        new Ring(0.035, 0.035, 0.05, 0.0), new Ring(0.0, 0.048, 0.11, 0.06), new Ring(-0.035, 0.05, 0.13, 0.065),
        new Ring(-0.045, 0.046, 0.12, 0.065), new Ring(-0.048, 0.01, 0.03, 0.06),
      ]), ankle, V.zero, shoes);
      P("Sole", BodyMeshes.ellipsoid("sole", 0.05, 0.008, 0.13), ankle, v3(0, -0.044, 0.065), dark);
      if (side < 0) { this._lKn = kn; this._lAnkle = ankle; }
      else { this._rKn = kn; this._rAnkle = ankle; }
    }

    if (look.bat) this._buildBat();
    this._finish();
    this._lastPos = worldPos(this.root);
  }

  _buildBat() {
    const willow = [new Color(0.88, 0.78, 0.56), MATTE];
    const grip = [new Color(0.12, 0.12, 0.14), MATTE];
    const sticker = [this._look.trim, MATTE];
    // The bottom (right) hand holds the handle; the top hand grips it 9 cm higher.
    this._bat = this._joint("Bat", this.root, V.zero);
    const bat = this._bat;
    this._part("Handle", BodyMeshes.limb("handle", 0.3, 0.017, 0.019), bat, v3(0, 0.14, 0), grip);
    this._part("Shoulders", BodyMeshes.loft("batshoulder", [
      new Ring(-0.14, 0.022, 0.02), new Ring(-0.2, 0.052, 0.022), new Ring(-0.23, 0.054, 0.02),
    ]), bat, V.zero, willow);
    this._part("Blade", BodyMeshes.loft("blade", [
      new Ring(-0.22, 0.054, 0.018, -0.002), new Ring(-0.4, 0.054, 0.022, -0.006), new Ring(-0.62, 0.054, 0.03, -0.012),
      new Ring(-0.76, 0.054, 0.026, -0.01), new Ring(-0.84, 0.053, 0.018, -0.006), new Ring(-0.855, 0.045, 0.01),
      new Ring(-0.86, 0.01, 0.004),
    ], 16), bat, V.zero, willow);
    this._part("Sticker", BodyMeshes.ellipsoid("sticker", 0.045, 0.08, 0.004), bat, v3(0, -0.33, -0.022), sticker);
    // Maker's label on the back and a grip collar (web addition).
    this._part("BackLabel", BodyMeshes.ellipsoid("backlabel", 0.04, 0.12, 0.004), bat, v3(0, -0.5, 0.027), sticker);
    this._part("GripCollar", BodyMeshes.limb("gripcollar", 0.012, 0.021, 0.021), bat, v3(0, -0.12, 0), [this._look.trim, MATTE]);
  }

  _buildHeadwear(look) {
    // On a joint of its own, so it can come off.
    const hat = this._hat = this._joint("Headwear", this._neck, V.zero);
    const P = (name, mesh, pos, mat, rot = null) => this._part(name, mesh, hat, pos, mat, rot);
    switch (look.head) {
      case Headwear.Helmet: {
        const shell = [look.helmet, GLOSS];
        const steel = [new Color(0.72, 0.73, 0.76), GLOSS];
        P("Helmet", BodyMeshes.dome("helmet", 0.112, 0.13, 0.125, 0.58, 0.04), v3(0, 0.175, 0.0), shell);
        P("Peak", BodyMeshes.ellipsoid("peak", 0.1, 0.008, 0.06), v3(0, 0.215, 0.125), shell, Q.euler(-12, 0, 0));
        for (let i = 0; i < 3; i++)
          P("GrilleBar", BodyMeshes.arc("grille" + i, 0.11 - i * 0.008, 0.135 - i * 0.006, 15, 165, 0.0045), v3(0, 0.185 - i * 0.045, 0), steel);
        P("GrilleStem", BodyMeshes.limb("grillestem", 0.09, 0.0045, 0.0045), v3(0, 0.19, 0.133), steel);
        // Extra vertical grille bars, ear guards and a badge (web addition).
        for (const a of [52, 128]) {
          const r = a * Mathf.Deg2Rad;
          P("GrilleStem", BodyMeshes.limb("grillestem", 0.09, 0.0045, 0.0045), v3(Math.cos(r) * 0.104, 0.19, Math.sin(r) * 0.13), steel);
        }
        for (const side of [-1, 1])
          P("EarGuard", BodyMeshes.ellipsoid("earguard", 0.018, 0.05, 0.045), v3(side * 0.108, 0.14, 0.015), shell);
        P("Badge", BodyMeshes.ellipsoid("helmetbadge", 0.022, 0.026, 0.006), v3(0, 0.255, 0.112), [look.trim, MATTE], Q.euler(-30, 0, 0));
        P("NeckGuard", BodyMeshes.ellipsoid("neckguard", 0.075, 0.04, 0.03), v3(0, 0.09, -0.095), shell);
        break;
      }
      case Headwear.Cap: {
        const shell = [look.helmet, MATTE];
        P("Cap", BodyMeshes.dome("cap", 0.095, 0.09, 0.11, 0.5), v3(0, 0.2, 0.005), shell);
        P("Brim", BodyMeshes.ellipsoid("brim", 0.08, 0.006, 0.065), v3(0, 0.205, 0.13), shell, Q.euler(-8, 0, 0));
        P("CapButton", BodyMeshes.ellipsoid("capbutton", 0.01, 0.006, 0.01), v3(0, 0.29, 0.005), shell);
        break;
      }
      case Headwear.SunHat:
      case Headwear.UmpireHat: {
        const shell = [look.helmet, MATTE];
        P("Crown", BodyMeshes.dome("crown", 0.098, 0.08, 0.108, 0.5), v3(0, 0.215, 0), shell);
        P("Brim", BodyMeshes.ellipsoid("widebrim", 0.19, 0.006, 0.2), v3(0, 0.215, 0.005), shell);
        P("HatBand", BodyMeshes.loft("hatband", [new Ring(0.016, 0.1, 0.11), new Ring(0, 0.1, 0.11)]), v3(0, 0.222, 0), [look.trim, MATTE]);
        break;
      }
    }
  }

  _joint(name, parent, localPos, skinned = true) {
    const t = skinned ? new THREE.Bone() : new THREE.Object3D();
    t.name = name;
    parent.add(t);
    t.position.copy(localPos);
    if (skinned) this._bones.push(t);
    return t;
  }

  /** Records a part: mat is SHIRT or [Color, MATTE|GLOSS]; band maps a shirt part's V into the shirt texture. */
  _part(name, mesh, joint, localPos, mat, rot = null, scale = null, band = null) {
    this._parts.push({ name, mesh, joint, pos: localPos.clone(), rot: rot ?? Q.identity, scale: scale ?? V.one, mat, band });
  }

  /** Bakes every part onto its joint in one skinned mesh. */
  _finish() {
    const root = this.root;
    root.traverse((o) => o.updateMatrix());
    const rel = new Map();
    const relOf = (j) => {
      let m = rel.get(j);
      if (m) return m;
      m = new THREE.Matrix4();
      for (let o = j; o && o !== root; o = o.parent) m.premultiply(o.matrix);
      rel.set(j, m);
      return m;
    };
    const boneIndex = new Map(this._bones.map((b, i) => [b, i]));
    let vertCount = 0;
    for (const p of this._parts) vertCount += p.mesh.attributes.position.count;
    const pos = new Float32Array(vertCount * 3), nrm = new Float32Array(vertCount * 3), uv = new Float32Array(vertCount * 2);
    const col = new Float32Array(vertCount * 3), si = new Uint16Array(vertCount * 4), sw = new Float32Array(vertCount * 4);
    const idx = [[], [], []];
    const m = new THREE.Matrix4(), nm = new THREE.Matrix3(), local = new THREE.Matrix4(), tmp = new THREE.Vector3();
    const c = new THREE.Color();
    let base = 0;
    for (const p of this._parts) {
      local.compose(p.pos, p.rot, p.scale);
      m.multiplyMatrices(relOf(p.joint), local);
      nm.getNormalMatrix(m);
      const g = p.mesh, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      const group = p.mat === SHIRT ? SHIRT : p.mat[1];
      if (group !== SHIRT) c.copy(p.mat[0].toThree());
      else c.setRGB(1, 1, 1);
      const bi = boneIndex.get(p.joint);
      for (let i = 0; i < P.count; i++) {
        const k = base + i;
        tmp.fromBufferAttribute(P, i).applyMatrix4(m);
        pos[k * 3] = tmp.x; pos[k * 3 + 1] = tmp.y; pos[k * 3 + 2] = tmp.z;
        tmp.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
        nrm[k * 3] = tmp.x; nrm[k * 3 + 1] = tmp.y; nrm[k * 3 + 2] = tmp.z;
        const u = U ? U.getX(i) : 0, v = U ? U.getY(i) : 0;
        uv[k * 2] = u;
        uv[k * 2 + 1] = p.band ? p.band[0] + (p.band[1] - p.band[0]) * v : 0.9;
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
        si[k * 4] = bi;
        sw[k * 4] = 1;
      }
      const I = g.index;
      const list = idx[group];
      for (let i = 0; i < I.count; i++) list.push(base + I.getX(i));
      base += P.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.name = `${root.name}_Body`;
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
    const all = [];
    let start = 0;
    for (let gi = 0; gi < 3; gi++) {
      if (idx[gi].length) geo.addGroup(start, idx[gi].length, gi);
      for (const i of idx[gi]) all.push(i);
      start += idx[gi].length;
    }
    geo.setIndex(all);
    geo.computeBoundingSphere();
    const [matte, gloss] = sharedMats();
    const mesh = new THREE.SkinnedMesh(geo, [matte, gloss, shirtMaterial(this._look)]);
    mesh.name = "BodyMesh";
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    const inverses = this._bones.map((b) => relOf(b).clone().invert());
    mesh.bind(new THREE.Skeleton(this._bones, inverses), new THREE.Matrix4());
    this._mesh = mesh;
    this._parts = null;
  }

  // ---- Commands -------------------------------------------------------------------------

  idle() { this._pose(Anim.Idle); }
  ready() { this._pose(Anim.Ready); }
  stance() { this._pose(Anim.Stance); }
  keep() { this._pose(Anim.Keep); }
  celebrate() { this._pose(Anim.Celebrate); }
  appeal() { this._pose(Anim.Appeal); }

  _pose(anim) {
    this._anim = anim;
    this._move = this._moveKey = null;
  }

  /**
   * Plays a move from Moves.js. sample: () => body sample, asked for when the rig is posed (after it has
   * been put in place). key: what makes this the same move as last frame; a new one is eased into over
   * `fade` seconds.
   */
  play(anim, sample, key, fade = 0.12) {
    this._anim = anim;
    this._move = sample;
    this._moveKey = key;
    this._moveFade = fade;
  }

  signal(s) {
    if (this._anim !== Anim.Signal || this._signal !== s) this._signalTime = Time.time;
    this._pose(Anim.Signal);
    this._signal = s;
  }

  get current() { return this._anim; }

  /** Cap or sun hat on or off. A helmet stays on: there is no hair modelled under it. */
  wearHat(on) { this._hat.scale.setScalar(on || this._look.head === Headwear.Helmet ? 1 : 1e-4); }

  /**
   * Places the character (Unity world position) and turns it to face a world direction (ignores Y).
   * A placement is a teleport: unlike the C#, it doesn't register as running speed.
   */
  place(position, face) {
    this.root.parent?.updateWorldMatrix(true, false);
    setWorldPos(this.root, position);
    this._lastPos = position.clone();
    this._speed = 0;
    this._shown = null;
    const f = v3(face.x, 0, face.z);
    if (V.sqrMagnitude(f) > 1e-4) setWorldRot(this.root, Q.lookRotation(V.normalized(f), V.up));
  }

  face(face, rate = 10) {
    const f = v3(face.x, 0, face.z);
    if (V.sqrMagnitude(f) < 1e-4) return;
    const target = Q.lookRotation(V.normalized(f), V.up);
    setWorldRot(this.root, rate <= 0 ? target : Q.slerp(worldRot(this.root), target, 1 - Math.exp(-rate * Time.deltaTime)));
  }

  destroy() { Engine.destroy(this.root); }

  // ---- Animation ------------------------------------------------------------------------

  /** The C# LateUpdate: call once per frame after moving the rig. */
  update(dt = Time.deltaTime) {
    dt = Math.max(dt, 1e-4);
    const now = worldPos(this.root);
    const delta = V.sub(now, this._lastPos);
    delta.y = 0;
    const gone = V.magnitude(delta), far = gone / dt > 25 ? 0 : gone;   // quicker than that is being put somewhere
    this._speed = Mathf.lerp(this._speed, far / dt, 1 - Math.exp(-12 * dt));
    this._lastPos = now;
    if (far > 1e-4) {
      this._stride += far / strideLength(this._speed);
      this._heading = V.normalized(V.lerp(this._heading, dirToBody(this, V.div(delta, far)), 1 - Math.exp(-14 * dt)));
    }

    const a = this._anim;
    const moving = !this._move && this._speed > 0.6 && a !== Anim.Signal && a !== Anim.Appeal;
    const sample = this._move ?? (moving ? () => this.gait() : a === Anim.Ready ? Ready : a === Anim.Stance ? Stance : null);
    const key = this._move ? this._moveKey : moving ? "gait" : a;
    if (key !== this._shown) {
      // Ease from however the body was into the new move.
      this._fade = this._shown == null ? null : { from: this._snapshot(), t: 0, over: this._move ? this._moveFade : 0.16, all: sample != null };
      if (this._fade?.over <= 0) this._fade = null;
    }
    const first = this._shown == null;
    this._shown = key;
    if (sample) this._fit = applyBody(this, sample());
    else {
      const p = this._poseFor(a);
      this._apply(p, first ? 1 : 1 - Math.exp(-14 * dt));
      this._hangBat(p);
    }
    const f = this._fade;
    if (f) {
      f.t += dt;
      const k = Mathf.smoothStep(0, 1, f.t / f.over);
      if (k >= 1) this._fade = null;
      else {
        f.from.forEach(({ o, p, q }) => {
          if (!f.all && o !== this._bat) return;
          o.quaternion.copy(Q.slerp(q, o.quaternion, k));
          if (p) o.position.copy(V.lerp(p, o.position, k));
        });
      }
    }
    this.root.updateMatrixWorld(true);
  }

  /** Running or walking the way the rig is being moved, at the speed it is moving. */
  gait() { return gait(this._stride, this._speed, this._heading, this._bat != null); }
  get speed() { return this._speed; }

  _snapshot() {
    return this._bones.map((o) => ({ o, q: o.quaternion.clone(), p: o === this._hips || o === this._bat ? o.position.clone() : null }));
  }

  /** Puts the root under wherever a move has carried the body, so it can run or stand from there. */
  recentre() {
    const root = this.root, hips = this._hips;
    root.updateWorldMatrix(true, true);
    const p = worldPos(hips);
    root.position.x += p.x - worldPos(root).x;
    root.position.z += p.z - worldPos(root).z;
    if (this._bat) { this._bat.position.x -= hips.position.x * hips.parent.scale.x; this._bat.position.z -= hips.position.z * hips.parent.scale.z; }
    hips.position.x = hips.position.z = 0;
    root.updateMatrixWorld(true);
    this._lastPos = worldPos(root);
  }

  /** Where a ball sits in the fingers (world), of the right hand unless left is set. */
  palm(left = false) {
    const hand = left ? this._lHand : this._rightHand;
    hand.updateWorldMatrix(true, false);
    const p = v3(0, -0.08, 0.02).applyMatrix4(hand.matrixWorld);
    return toRaw(p);
  }

  /** Applies the current pose immediately. */
  poseNow() {
    this._shown = null;
    this._lastPos = worldPos(this.root);
    this.update(1e-4);
  }

  /** Lets the bat hang from the bottom hand when the batter isn't playing a shot. */
  _hangBat(p) {
    if (!this._bat) return;
    const rot = Q.euler(p.bat);
    this._setBatRaw(rawPoint(this._rightHand, 0, -0.05, 0),
      rawVector(this._rightHand, Q.rotate(rot, V.up)), rawVector(this._rightHand, Q.rotate(rot, V.forward)));
  }

  /** Sets the bat's pose from three-world vectors; converts through the root so mirrored rigs keep the bat axis exact. */
  _setBatRaw(position, up, forward) {
    const root = this.root;
    root.updateWorldMatrix(true, false);
    _inv.copy(root.matrixWorld).invert();
    _m3.setFromMatrix4(_inv);
    const lu = V.normalized(up.clone().applyMatrix3(_m3));
    let lf = forward.clone().applyMatrix3(_m3);
    lf = V.sub(lf, V.project(lf, lu));
    if (V.sqrMagnitude(lf) < 1e-6) lf = V.cross(lu, V.right);
    this._bat.position.copy(position.clone().applyMatrix4(_inv));
    this._bat.quaternion.copy(Q.lookRotation(V.normalized(lf), lu));
    this._bat.updateMatrixWorld(true);
  }

  static _base() {
    const p = new Pose();
    p.lSh = v3(0, 0, -6);
    p.rSh = v3(0, 0, 6);
    p.lEl = v3(-8, 0, 0);
    p.rEl = v3(-8, 0, 0);
    return p;
  }

  _poseFor(a) {
    let p = Rig._base();
    switch (a) {
      case Anim.Keep:
        p.hipsY = -0.42;
        p.spine = v3(35, 0, 0);
        p.lHip = v3(-95, -18, 0); p.rHip = v3(-95, 18, 0);
        p.lKn = v3(125, 0, 0); p.rKn = v3(125, 0, 0);
        p.lSh = v3(-60, 0, -8); p.rSh = v3(-60, 0, 8);
        p.lEl = v3(-30, 0, 0); p.rEl = v3(-30, 0, 0);
        break;
      case Anim.Celebrate: {
        const w = Math.sin(Time.time * 9) * 12;
        p.lSh = v3(-165 + w, 0, -20); p.rSh = v3(-165 - w, 0, 20);
        p.lEl = v3(-10, 0, 0); p.rEl = v3(-10, 0, 0);
        p.hipsY = Math.abs(Math.sin(Time.time * 6)) * 0.06;
        break;
      }
      case Anim.Appeal:
        p.spine = v3(-12, 0, 0);
        p.neck = v3(-20, 0, 0);
        p.lSh = v3(-150, 0, -35); p.rSh = v3(-150, 0, 35);
        p.lEl = v3(-15, 0, 0); p.rEl = v3(-15, 0, 0);
        break;
      case Anim.Signal:
        p = Rig._signalPose(this._signal, Time.time - this._signalTime);
        break;
    }
    return p;
  }

  static _signalPose(s, t) {
    const p = Rig._base();
    switch (s) {
      case UmpireSignal.Out:
        p.rSh = v3(-165, 0, 8);
        p.rEl = V.zero;
        break;
      case UmpireSignal.Four: {
        const wave = Math.sin(t * 8) * 45;
        p.rSh = v3(-90, wave, 0);
        p.rEl = v3(-5, 0, 0);
        break;
      }
      case UmpireSignal.Six:
        p.lSh = v3(-175, 0, -10);
        p.rSh = v3(-175, 0, 10);
        p.lEl = V.zero; p.rEl = V.zero;
        break;
      case UmpireSignal.Wide:
        p.lSh = v3(0, 0, -90);
        p.rSh = v3(0, 0, 90);
        p.lEl = V.zero; p.rEl = V.zero;
        break;
      case UmpireSignal.NoBall:
        p.rSh = v3(0, 0, 90);
        p.rEl = V.zero;
        break;
      case UmpireSignal.FreeHit:
        p.rSh = v3(-170, Math.sin(t * 5) * 25, 0);
        p.rEl = V.zero;
        break;
      case UmpireSignal.Bye:
        p.rSh = v3(-170, 0, 20);
        p.rEl = v3(0, 0, 0);
        break;
      case UmpireSignal.LegBye:
        p.rHip = v3(-70, 0, 0);
        p.rKn = v3(80, 0, 0);
        p.rSh = v3(-40, 0, 0);
        p.rEl = v3(-30, 0, 0);
        break;
    }
    return p;
  }

  _apply(p, k) {
    const set = (j, euler) => {
      if (!j) return;
      const target = Q.euler(euler);
      if (k >= 1) j.quaternion.copy(target);
      else j.quaternion.slerp(target, k);
    };
    this._hips.position.x = Mathf.lerp(this._hips.position.x, 0, k);
    this._hips.position.z = Mathf.lerp(this._hips.position.z, 0, k);
    this._hips.position.y = Mathf.lerp(this._hips.position.y, this._hipsBaseY + p.hipsY, k);
    set(this._hips, v3(0, p.hipsYaw, p.hipsRoll));
    set(this._spine, p.spine);
    set(this._chest, p.chest);
    set(this._neck, p.neck);
    set(this._lSh, p.lSh);
    set(this._lEl, p.lEl);
    set(this._rSh, p.rSh);
    set(this._rEl, p.rEl);
    set(this._lHip, p.lHip);
    set(this._lKn, p.lKn);
    set(this._rHip, p.rHip);
    set(this._rKn, p.rKn);
    for (const j of [this._lAnkle, this._rAnkle, this._lHand, this._rightHand]) set(j, V.zero);
    this.root.updateMatrixWorld(true);
  }
}

const READY = readyBody(0.5), STANCE = stanceBody();
const Ready = () => READY, Stance = () => STANCE;
