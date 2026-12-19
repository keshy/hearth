// The slice of UnityEngine's maths the presentation code uses, with Unity's exact semantics, so
// the C# ports read line for line. Vectors are THREE.Vector3 but treated as values: these
// helpers never mutate their arguments. Everything is in Unity's coordinate space; the engine
// mirrors the world group so it renders the way Unity does (see Engine.js).

import * as THREE from "../../vendor/three.module.min.js";

export { THREE };

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

// ---- Mathf -----------------------------------------------------------------------------------

export const Mathf = {
  PI: Math.PI,
  Deg2Rad: D2R,
  Rad2Deg: R2D,
  Infinity: Infinity,
  clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
  clamp01: (v) => (v < 0 ? 0 : v > 1 ? 1 : v),
  lerp: (a, b, t) => a + (b - a) * Mathf.clamp01(t),
  lerpUnclamped: (a, b, t) => a + (b - a) * t,
  inverseLerp: (a, b, v) => (a !== b ? Mathf.clamp01((v - a) / (b - a)) : 0),
  smoothStep(from, to, t) {
    t = Mathf.clamp01(t);
    t = -2 * t * t * t + 3 * t * t;
    return to * t + from * (1 - t);
  },
  moveTowards: (cur, target, maxDelta) => (Math.abs(target - cur) <= maxDelta ? target : cur + Math.sign(target - cur) * maxDelta),
  repeat: (t, length) => Mathf.clamp(t - Math.floor(t / length) * length, 0, length),
  pingPong(t, length) {
    t = Mathf.repeat(t, length * 2);
    return length - Math.abs(t - length);
  },
  deltaAngle(cur, target) {
    let d = Mathf.repeat(target - cur, 360);
    if (d > 180) d -= 360;
    return d;
  },
  lerpAngle(a, b, t) {
    let d = Mathf.repeat(b - a, 360);
    if (d > 180) d -= 360;
    return a + d * Mathf.clamp01(t);
  },
  moveTowardsAngle(cur, target, maxDelta) {
    const d = Mathf.deltaAngle(cur, target);
    if (-maxDelta < d && d < maxDelta) return target;
    return Mathf.moveTowards(cur, cur + d, maxDelta);
  },
  /** Unity's Sign returns 1 for 0. */
  sign: (v) => (v >= 0 ? 1 : -1),
  approximately: (a, b) => Math.abs(b - a) < Math.max(1e-6 * Math.max(Math.abs(a), Math.abs(b)), 1e-45 * 8),
  /** C# Math.Round rounds halves to even. */
  roundToInt(v) {
    const r = Math.round(v);
    return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
  },
  floorToInt: (v) => Math.floor(v),
  ceilToInt: (v) => Math.ceil(v),
  /** Critically damped spring. state = { velocity } is updated in place. */
  smoothDamp(cur, target, state, smoothTime, dt, maxSpeed = Infinity) {
    smoothTime = Math.max(0.0001, smoothTime);
    const omega = 2 / smoothTime;
    const x = omega * dt;
    const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    let change = cur - target;
    const original = target;
    const maxChange = maxSpeed * smoothTime;
    change = Mathf.clamp(change, -maxChange, maxChange);
    target = cur - change;
    const temp = (state.velocity + omega * change) * dt;
    state.velocity = (state.velocity - omega * temp) * exp;
    let out = target + (change + temp) * exp;
    if ((original - cur > 0) === (out > original)) {
      out = original;
      state.velocity = (out - original) / dt;
    }
    return out;
  },
  perlinNoise: (x, y) => perlin2(x, y),
};

// Classic 2D Perlin noise in [0, 1], like Mathf.PerlinNoise.
const P = (() => {
  const p = [];
  let s = 1337;
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  return p.concat(p);
})();
function fade(t) { return t * t * t * (t * (t * 6 - 15) + 10); }
function grad(h, x, y) {
  switch (h & 3) {
    case 0: return x + y;
    case 1: return -x + y;
    case 2: return x - y;
    default: return -x - y;
  }
}
function perlin2(x, y) {
  const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
  x -= Math.floor(x);
  y -= Math.floor(y);
  const u = fade(x), v = fade(y);
  const a = P[X] + Y, b = P[X + 1] + Y;
  const n = THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(grad(P[a], x, y), grad(P[b], x - 1, y), u),
    THREE.MathUtils.lerp(grad(P[a + 1], x, y - 1), grad(P[b + 1], x - 1, y - 1), u), v);
  return Mathf.clamp01(n * 0.5 + 0.5);
}

// ---- Vector3 ---------------------------------------------------------------------------------

export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export const V = {
  get zero() { return v3(0, 0, 0); },
  get one() { return v3(1, 1, 1); },
  get up() { return v3(0, 1, 0); },
  get down() { return v3(0, -1, 0); },
  get forward() { return v3(0, 0, 1); },
  get back() { return v3(0, 0, -1); },
  get right() { return v3(1, 0, 0); },
  get left() { return v3(-1, 0, 0); },
  add: (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z),
  sub: (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z),
  mul: (a, s) => v3(a.x * s, a.y * s, a.z * s),
  div: (a, s) => v3(a.x / s, a.y / s, a.z / s),
  neg: (a) => v3(-a.x, -a.y, -a.z),
  /** Component-wise product (Vector3.Scale). */
  scale: (a, b) => v3(a.x * b.x, a.y * b.y, a.z * b.z),
  dot: (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
  cross: (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x),
  magnitude: (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z),
  sqrMagnitude: (a) => a.x * a.x + a.y * a.y + a.z * a.z,
  normalized(a) {
    const m = V.magnitude(a);
    return m > 1e-5 ? V.div(a, m) : V.zero;
  },
  distance: (a, b) => V.magnitude(V.sub(a, b)),
  lerp: (a, b, t) => V.lerpUnclamped(a, b, Mathf.clamp01(t)),
  lerpUnclamped: (a, b, t) => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t),
  moveTowards(cur, target, maxDelta) {
    const d = V.sub(target, cur);
    const m = V.magnitude(d);
    if (m <= maxDelta || m === 0) return target.clone();
    return V.add(cur, V.mul(d, maxDelta / m));
  },
  project(v, onNormal) {
    const sq = V.dot(onNormal, onNormal);
    if (sq < 1e-15) return V.zero;
    return V.mul(onNormal, V.dot(v, onNormal) / sq);
  },
  projectOnPlane: (v, n) => V.sub(v, V.project(v, n)),
  /** Unsigned angle in degrees. */
  angle(a, b) {
    const d = Math.sqrt(V.sqrMagnitude(a) * V.sqrMagnitude(b));
    if (d < 1e-15) return 0;
    return Math.acos(Mathf.clamp(V.dot(a, b) / d, -1, 1)) * R2D;
  },
  signedAngle(a, b, axis) {
    const u = V.angle(a, b);
    const c = V.cross(a, b);
    return u * Mathf.sign(V.dot(axis, c));
  },
  slerp(a, b, t) {
    t = Mathf.clamp01(t);
    const ma = V.magnitude(a), mb = V.magnitude(b);
    if (ma < 1e-6 || mb < 1e-6) return V.lerp(a, b, t);
    const na = V.div(a, ma), nb = V.div(b, mb);
    const dot = Mathf.clamp(V.dot(na, nb), -1, 1);
    const theta = Math.acos(dot) * t;
    let rel = V.sub(nb, V.mul(na, dot));
    if (V.sqrMagnitude(rel) < 1e-12) return V.lerp(a, b, t);
    rel = V.normalized(rel);
    const dir = V.add(V.mul(na, Math.cos(theta)), V.mul(rel, Math.sin(theta)));
    return V.mul(dir, ma + (mb - ma) * t);
  },
  /** Vector3.SmoothDamp; state = { velocity: Vector3 } updated in place. */
  smoothDamp(cur, target, state, smoothTime, dt) {
    const vx = { velocity: state.velocity.x }, vy = { velocity: state.velocity.y }, vz = { velocity: state.velocity.z };
    const out = v3(
      Mathf.smoothDamp(cur.x, target.x, vx, smoothTime, dt),
      Mathf.smoothDamp(cur.y, target.y, vy, smoothTime, dt),
      Mathf.smoothDamp(cur.z, target.z, vz, smoothTime, dt));
    state.velocity = v3(vx.velocity, vy.velocity, vz.velocity);
    return out;
  },
};

// ---- Quaternion ------------------------------------------------------------------------------

const _e = new THREE.Euler();
const _m = new THREE.Matrix4();

export const Q = {
  get identity() { return new THREE.Quaternion(); },
  /** Quaternion.Euler(x, y, z) in degrees: Z, then X, then Y, as Unity applies them. */
  euler(x, y, z) {
    if (typeof x === "object") ({ x, y, z } = x);
    _e.set(x * D2R, y * D2R, z * D2R, "YXZ");
    return new THREE.Quaternion().setFromEuler(_e);
  },
  /** Unity eulerAngles of a rotation, degrees in [0, 360). */
  eulerAngles(q) {
    _e.setFromQuaternion(q, "YXZ");
    const w = (a) => ((a * R2D) % 360 + 360) % 360;
    return v3(w(_e.x), w(_e.y), w(_e.z));
  },
  angleAxis(deg, axis) { return new THREE.Quaternion().setFromAxisAngle(V.normalized(axis), deg * D2R); },
  /** Rotation whose +Z points along forward and +Y toward up. */
  lookRotation(forward, up = V.up) {
    const z = V.normalized(forward);
    if (V.sqrMagnitude(z) < 1e-12) return Q.identity;
    let x = V.cross(up, z);
    if (V.sqrMagnitude(x) < 1e-12) x = V.cross(Math.abs(z.y) > 0.9 ? V.forward : V.up, z);
    x = V.normalized(x);
    const y = V.cross(z, x);
    _m.makeBasis(x, y, z);
    return new THREE.Quaternion().setFromRotationMatrix(_m);
  },
  fromToRotation(from, to) { return new THREE.Quaternion().setFromUnitVectors(V.normalized(from), V.normalized(to)); },
  slerp: (a, b, t) => a.clone().slerp(b, Mathf.clamp01(t)),
  /** Spherical interpolation that, like Unity's Lerp, takes the short way round. */
  lerp: (a, b, t) => a.clone().slerp(b, Mathf.clamp01(t)),
  rotateTowards(from, to, maxDeg) {
    const ang = Q.angle(from, to);
    if (ang === 0) return to.clone();
    return Q.slerp(from, to, Math.min(1, maxDeg / ang));
  },
  /** Angle between two rotations in degrees. */
  angle: (a, b) => a.angleTo(b) * R2D,
  /** a * b (apply b, then a). */
  mul: (a, b) => a.clone().multiply(b),
  /** q * v */
  rotate: (q, v) => v.clone().applyQuaternion(q),
  inverse: (q) => q.clone().invert(),
};

// ---- Color -----------------------------------------------------------------------------------

/** Unity Color: sRGB components as authored in C#. toThree() hands three.js the right linear value. */
export class Color {
  constructor(r = 0, g = 0, b = 0, a = 1) {
    this.r = r;
    this.g = g;
    this.b = b;
    this.a = a;
  }
  static get white() { return new Color(1, 1, 1, 1); }
  static get black() { return new Color(0, 0, 0, 1); }
  static get gray() { return new Color(0.5, 0.5, 0.5, 1); }
  static get grey() { return Color.gray; }
  static get red() { return new Color(1, 0, 0, 1); }
  static get green() { return new Color(0, 1, 0, 1); }
  static get blue() { return new Color(0, 0, 1, 1); }
  static get yellow() { return new Color(1, 0.92, 0.016, 1); }
  static get cyan() { return new Color(0, 1, 1, 1); }
  static get magenta() { return new Color(1, 0, 1, 1); }
  static get clear() { return new Color(0, 0, 0, 0); }
  static lerp(a, b, t) {
    t = Mathf.clamp01(t);
    return new Color(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, a.a + (b.a - a.a) * t);
  }
  mul(s) { return new Color(this.r * s, this.g * s, this.b * s, this.a); }
  withAlpha(a) { return new Color(this.r, this.g, this.b, a); }
  clone() { return new Color(this.r, this.g, this.b, this.a); }
  equals(o) { return !!o && o.r === this.r && o.g === this.g && o.b === this.b && o.a === this.a; }
  toThree() { return new THREE.Color().setRGB(this.r, this.g, this.b, THREE.SRGBColorSpace); }
  /** "#rrggbb" for CSS. */
  toCss() {
    const h = (v) => Math.round(Mathf.clamp01(v) * 255).toString(16).padStart(2, "0");
    return this.a < 1 ? `rgba(${Math.round(this.r * 255)},${Math.round(this.g * 255)},${Math.round(this.b * 255)},${this.a})` : `#${h(this.r)}${h(this.g)}${h(this.b)}`;
  }
  /** ColorUtility.TryParseHtmlString: "#rgb", "#rrggbb", "#rrggbbaa" or a few names. Null if invalid. */
  static parse(str) {
    if (!str) return null;
    const s = String(str).trim().toLowerCase();
    const named = { white: Color.white, black: Color.black, red: Color.red, green: Color.green, blue: Color.blue, yellow: Color.yellow, grey: Color.gray, gray: Color.gray };
    if (named[s]) return named[s];
    const m = s.match(/^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
    if (!m) return null;
    let h = m[1];
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16) / 255;
    return new Color(n(0), n(2), n(4), h.length === 8 ? n(6) : 1);
  }
}

// ---- Random ----------------------------------------------------------------------------------

export const Random = {
  get value() { return Math.random(); },
  /** Random.Range(float, float). */
  range: (min, max) => min + (max - min) * Math.random(),
  /** Random.Range(int, int): max exclusive. */
  rangeInt: (min, max) => min + Math.floor(Math.random() * (max - min)),
  get insideUnitCircle() {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  },
  get insideUnitSphere() {
    for (;;) {
      const p = v3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (V.sqrMagnitude(p) <= 1) return p;
    }
  },
};

// ---- Transform helpers ------------------------------------------------------------------------

/** World position of an object in Unity space (the world group's own space). */
export function worldPos(obj) {
  return obj.getWorldPosition(new THREE.Vector3()).multiply(MIRROR);
}

/** transform.TransformPoint for an object inside the world group. */
export function transformPoint(obj, local) {
  obj.updateWorldMatrix(true, false);
  return obj.localToWorld(local.clone()).multiply(MIRROR);
}

/** transform.InverseTransformPoint for an object inside the world group. */
export function inverseTransformPoint(obj, unityPoint) {
  obj.updateWorldMatrix(true, false);
  return obj.worldToLocal(unityPoint.clone().multiply(MIRROR));
}

/** Unity-space world rotation of an object inside the world group (transform.rotation). */
export function worldRot(obj) {
  // Compose local rotations up to the mirrored world group; its mirror isn't a rotation.
  const q = new THREE.Quaternion();
  for (let o = obj; o && !o.userData.unityRoot; o = o.parent) q.premultiply(o.quaternion);
  return q;
}

/** Sets an object's Unity-space world rotation (transform.rotation = q). */
export function setWorldRot(obj, q) {
  const parent = obj.parent && !obj.parent.userData.unityRoot ? worldRot(obj.parent) : new THREE.Quaternion();
  obj.quaternion.copy(parent.invert().multiply(q));
}

/** Sets an object's Unity-space world position (transform.position = p). */
export function setWorldPos(obj, p) {
  if (!obj.parent || obj.parent.userData.unityRoot) obj.position.copy(p);
  else {
    obj.parent.updateWorldMatrix(true, false);
    obj.position.copy(obj.parent.worldToLocal(p.clone().multiply(MIRROR)));
  }
}

/** Direction from local to Unity world space (transform.TransformDirection). */
export function transformDirection(obj, dir) {
  return Q.rotate(worldRot(obj), dir);
}

const MIRROR = new THREE.Vector3(1, 1, -1);
