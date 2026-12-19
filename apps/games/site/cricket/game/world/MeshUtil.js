// Mesh helpers: Unity-sized primitives and the procedural ground meshes (discs, rings, stands,
// walls). Vertices and triangle order are the C#'s, in Unity space; the mirrored world group
// makes them render front-facing (see Engine.js).

import { THREE, Q } from "../core/Unity.js";
import { makeEnum } from "../../sim/core/Enum.js";

/** UnityEngine.PrimitiveType, same order. */
export const PrimitiveType = makeEnum("Sphere", "Capsule", "Cylinder", "Cube", "Plane", "Quad");

const Primitives = new Map();

/** Unity's Quad: 1 x 1 in the XY plane, facing -Z. */
function quadGeometry() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0], 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  g.setIndex([0, 3, 1, 3, 0, 2]);
  return g;
}

/** Builds a BufferGeometry from C#-style lists (vertices as [x,y,z] triples, uvs as [u,v]). */
export function buildGeometry(name, verts, uvs, tris) {
  const g = new THREE.BufferGeometry();
  g.name = name;
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  if (uvs) g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(tris);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export const MeshUtil = {
  /** Shared Unity-sized primitive geometry (cube 1 m, sphere 1 m across, cylinder 1 m across and 2 m tall, plane 10 m). */
  primitive(type) {
    let g = Primitives.get(type);
    if (g) return g;
    switch (type) {
      case PrimitiveType.Sphere: g = new THREE.SphereGeometry(0.5, 24, 16); break;
      case PrimitiveType.Capsule: g = new THREE.CapsuleGeometry(0.5, 1, 6, 16); break;
      case PrimitiveType.Cylinder: g = new THREE.CylinderGeometry(0.5, 0.5, 2, 20); break;
      case PrimitiveType.Plane: g = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2); break;
      case PrimitiveType.Quad: g = quadGeometry(); break;
      default: g = new THREE.BoxGeometry(1, 1, 1); break;
    }
    g.name = PrimitiveType.names[type];
    g.userData.shared = true;
    Primitives.set(type, g);
    return g;
  },

  /** A primitive part (casts and receives shadows, like a default MeshRenderer). */
  part(name, type, parent, localPos, scale, mat, rotation = null) {
    const m = new THREE.Mesh(MeshUtil.primitive(type), mat);
    m.name = name;
    m.position.copy(localPos);
    m.quaternion.copy(rotation ?? Q.identity);
    m.scale.copy(scale);
    m.castShadow = m.receiveShadow = true;
    parent?.add(m);
    return m;
  },

  fromMesh(name, mesh, parent, mat) {
    const m = new THREE.Mesh(mesh, mat);
    m.name = name;
    m.castShadow = m.receiveShadow = true;
    parent?.add(m);
    return m;
  },

  /** Elliptical disc on the XZ plane with planar UVs (uvScale metres per texture repeat). */
  ellipseDisc(radiusX, radiusZ, segments, uvScale) {
    const verts = [0, 0, 0], uvs = [0, 0], tris = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i * Math.PI * 2) / segments;
      const x = Math.cos(a) * radiusX, z = Math.sin(a) * radiusZ;
      verts.push(x, 0, z);
      uvs.push(x / uvScale, z / uvScale);
      if (i > 0) tris.push(0, i + 1, i);
    }
    return buildGeometry("Disc", verts, uvs, tris);
  },

  /** A flat ring band between two ellipses. */
  ellipseRing(innerX, innerZ, width, segments, y = 0) {
    const verts = [], uvs = [], tris = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i * Math.PI * 2) / segments;
      const c = Math.cos(a), s = Math.sin(a);
      verts.push(c * innerX, y, s * innerZ, c * (innerX + width), y, s * (innerZ + width));
      uvs.push((i / segments) * 40, 0, (i / segments) * 40, 1);
      if (i > 0) {
        const b = i * 2;
        tris.push(b - 2, b, b - 1, b - 1, b, b + 1);
      }
    }
    return buildGeometry("Ring", verts, uvs, tris);
  },

  /** A sloped stand (seating bowl section) rising outward from an inner ellipse. UV.x runs around the ground, UV.y up the rake. */
  standBowl(innerX, innerZ, depth, baseY, height, segments, fromAngle = 0, toAngle = 360, uvRepeat = 30) {
    const verts = [], uvs = [], tris = [];
    for (let i = 0; i <= segments; i++) {
      const a = (fromAngle + (toAngle - fromAngle) * (i / segments)) * (Math.PI / 180);
      const c = Math.cos(a), s = Math.sin(a);
      verts.push(c * innerX, baseY, s * innerZ, c * (innerX + depth), baseY + height, s * (innerZ + depth));
      const u = (i / segments) * uvRepeat;
      uvs.push(u, 0, u, 1);
      if (i > 0) {
        const b = i * 2;
        tris.push(b - 2, b, b - 1, b - 1, b, b + 1);
      }
    }
    return buildGeometry("Stand", verts, uvs, tris);
  },

  /** Vertical wall around an ellipse (advertising boards, stand fascia, back walls). */
  ellipseWall(rx, rz, baseY, height, segments, facingIn = true, uvRepeat = 20) {
    const verts = [], uvs = [], tris = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i * Math.PI * 2) / segments;
      const c = Math.cos(a), s = Math.sin(a);
      verts.push(c * rx, baseY, s * rz, c * rx, baseY + height, s * rz);
      const u = (i / segments) * uvRepeat;
      uvs.push(u, 0, u, 1);
      if (i > 0) {
        const b = i * 2;
        if (facingIn) tris.push(b - 2, b, b - 1, b - 1, b, b + 1);
        else tris.push(b - 2, b - 1, b, b - 1, b + 1, b);
      }
    }
    return buildGeometry("Wall", verts, uvs, tris);
  },
};
