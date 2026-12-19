// Smooth procedural meshes for characters: lofted elliptical sections, limbs, ellipsoids, domes and
// arcs. Geometry is cached by key and shared (userData.shared). Same construction as the C#, with
// more segments around each section (20 instead of 14) for smoother silhouettes.

import { THREE, Mathf, V, v3, Q } from "../core/Unity.js";

/** One cross-section of a lofted body part: height, half-width, half-depth and forward offset. */
export class Ring {
  constructor(y = 0, rx = 0, rz = 0, z = 0) {
    this.y = y;
    this.rx = rx;
    this.rz = rz;
    this.z = z;
  }
  clone() { return new Ring(this.y, this.rx, this.rz, this.z); }
}

const Segments = 20;
const Cache = new Map();

function finish(key, verts, uvs, tris) {
  const g = new THREE.BufferGeometry();
  g.name = key;
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(tris);
  g.computeVertexNormals();
  return g;
}

export const BodyMeshes = {
  /** Rings must run top to bottom (descending Y). Ends with a zero radius close the shape. */
  loft(key, rings, segments = Segments) {
    const cached = Cache.get(key);
    if (cached) return cached;
    const verts = [], uvs = [], tris = [];
    const stride = segments + 1;
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      for (let j = 0; j <= segments; j++) {
        const a = (j / segments) * Math.PI * 2;
        verts.push(r.rx * Math.cos(a), r.y, r.rz * Math.sin(a) + r.z);
        uvs.push(j / segments, i / (rings.length - 1));
      }
    }
    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < segments; j++) {
        const a = i * stride + j, b = a + 1, c = a + stride, d = c + 1;
        tris.push(a, b, c, b, d, c);
      }
    }
    const g = finish(key, verts, uvs, tris);
    weldSeamNormals(g, rings.length, stride);
    g.computeBoundingSphere();
    g.userData.shared = true;
    Cache.set(key, g);
    return g;
  },

  /** A limb hanging from its joint along -Y with rounded ends and an optional muscle bulge. */
  limb(key, length, rTop, rBottom, bulge = 0, bulgeAt = 0.35, depthScale = 1, back = 0) {
    const cached = Cache.get(key);
    if (cached) return cached;
    const rings = [new Ring(rTop * 0.8, 0.001, 0.001)];
    for (let k = 1; k <= 3; k++) {
      const ang = (k / 4) * Math.PI * 0.5;
      const rr = rTop * Math.cos(ang);
      rings.push(new Ring(rTop * 0.8 * Math.sin(ang), rr, rr * depthScale));
    }
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const r = Mathf.lerp(rTop, rBottom, t) + bulge * Math.exp(-Math.pow((t - bulgeAt) / 0.22, 2));
      rings.push(new Ring(-length * t, r, r * depthScale, -back * Math.exp(-Math.pow((t - bulgeAt) / 0.25, 2))));
    }
    for (let k = 1; k <= 3; k++) {
      const ang = (k / 4) * Math.PI * 0.5;
      const rr = rBottom * Math.cos(ang);
      rings.push(new Ring(-length - rBottom * 0.8 * Math.sin(ang), rr, rr * depthScale));
    }
    rings.push(new Ring(-length - rBottom * 0.8, 0.001, 0.001));
    rings.sort((x, y) => y.y - x.y);
    return BodyMeshes.loft(key, rings);
  },

  ellipsoid(key, rx, ry, rz, stacks = 12) {
    const cached = Cache.get(key);
    if (cached) return cached;
    const rings = [];
    for (let i = 0; i <= stacks; i++) {
      const phi = (Math.PI * i) / stacks;
      const s = Math.max(Math.sin(phi), 0.001);
      rings.push(new Ring(ry * Math.cos(phi), rx * s, rz * s));
    }
    return BodyMeshes.loft(key, rings);
  },

  /** The upper part of an ellipsoid, open at the bottom: helmets, caps and hair. */
  dome(key, rx, ry, rz, coverage = 0.55, backDrop = 0, stacks = 10) {
    const cached = Cache.get(key);
    if (cached) return cached;
    const rings = [];
    for (let i = 0; i <= stacks; i++) {
      const phi = (Math.PI * coverage * i) / stacks;
      const s = Math.max(Math.sin(phi), 0.001);
      rings.push(new Ring(ry * Math.cos(phi), rx * s, rz * s, -backDrop * (i / stacks)));
    }
    return BodyMeshes.loft(key, rings, 24);
  },

  /** A thin tube following an elliptical arc in the XZ plane (angle 90° = +Z): helmet grilles, rims. */
  arc(key, rx, rz, fromDeg, toDeg, tube, steps = 16, sides = 6) {
    const cached = Cache.get(key);
    if (cached) return cached;
    const verts = [], uvs = [], tris = [];
    for (let i = 0; i <= steps; i++) {
      const a = Mathf.Deg2Rad * Mathf.lerp(fromDeg, toDeg, i / steps);
      const c = v3(rx * Math.cos(a), 0, rz * Math.sin(a));
      const tangent = V.normalized(v3(-rx * Math.sin(a), 0, rz * Math.cos(a)));
      const outward = V.normalized(V.cross(V.up, tangent));
      for (let j = 0; j < sides; j++) {
        const b = (j / sides) * Math.PI * 2;
        const p = V.add(c, V.mul(V.add(V.mul(outward, Math.cos(b)), V.mul(V.up, Math.sin(b))), tube));
        verts.push(p.x, p.y, p.z);
        uvs.push(0, 0);
      }
    }
    for (let i = 0; i < steps; i++)
      for (let j = 0; j < sides; j++) {
        const a = i * sides + j, b = i * sides + ((j + 1) % sides), c = a + sides, d = b + sides;
        tris.push(a, b, c, b, d, c);
      }
    const g = finish(key, verts, uvs, tris);
    g.computeBoundingSphere();
    g.userData.shared = true;
    Cache.set(key, g);
    return g;
  },

  /** A single mesh part under a joint (casts shadows). The Rig merges its parts instead; this is for other callers. */
  part(name, mesh, parent, localPos, mat, rot = null, scale = null) {
    const m = new THREE.Mesh(mesh, mat);
    m.name = name;
    m.position.copy(localPos);
    m.quaternion.copy(rot ?? Q.identity);
    m.scale.copy(scale ?? V.one);
    m.castShadow = true;
    m.receiveShadow = true;
    parent?.add(m);
    return m;
  },
};

/** The first and last vertex of each ring coincide; average their normals so the seam is invisible. */
function weldSeamNormals(g, ringCount, stride) {
  const n = g.attributes.normal;
  const a3 = new THREE.Vector3(), b3 = new THREE.Vector3();
  for (let i = 0; i < ringCount; i++) {
    const a = i * stride, b = a + stride - 1;
    a3.fromBufferAttribute(n, a);
    b3.fromBufferAttribute(n, b);
    a3.add(b3).normalize();
    n.setXYZ(a, a3.x, a3.y, a3.z);
    n.setXYZ(b, a3.x, a3.y, a3.z);
  }
  n.needsUpdate = true;
}
