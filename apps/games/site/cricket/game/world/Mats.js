// Runtime materials, cached like the C# Mats: Lit → MeshStandardMaterial (roughness = 1 - smoothness),
// Unlit → MeshBasicMaterial. Cached materials are shared between objects and flagged
// userData.shared so Engine.destroy() leaves them alone.

import { THREE, Color } from "../core/Unity.js";

const Cache = new Map();

function keyOf(c) {
  const h = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0").toUpperCase();
  return `${h(c.r)}${h(c.g)}${h(c.b)}${h(c.a)}`;
}

function shared(m) {
  m.userData.shared = true;
  return m;
}

export const Mats = {
  /** Opaque lit colour. smoothness is Unity's (0 = matte, 1 = mirror). */
  lit(c, smoothness = 0.15) {
    const key = `lit${keyOf(c)}${smoothness.toFixed(2)}`;
    let m = Cache.get(key);
    if (m) return m;
    m = new THREE.MeshStandardMaterial({ name: key, color: c.toThree(), roughness: 1 - smoothness, metalness: 0 });
    Cache.set(key, shared(m));
    return m;
  },

  /** Flat colour, unaffected by lights. Alpha below 1 makes it transparent. */
  unlit(c) {
    const key = `unlit${keyOf(c)}`;
    let m = Cache.get(key);
    if (m) return m;
    m = new THREE.MeshBasicMaterial({ name: key, color: c.toThree() });
    if (c.a < 1) {
      m.transparent = true;
      m.opacity = c.a;
      m.depthWrite = false;
    }
    Cache.set(key, shared(m));
    return m;
  },

  /** A new (uncached) lit material showing a texture. tiling is {x, y} repeats. */
  textured(tex, tiling = { x: 1, y: 1 }, smoothness = 0.05) {
    if (tex.repeat.x !== tiling.x || tex.repeat.y !== tiling.y) {
      tex = tex.clone();
      tex.repeat.set(tiling.x, tiling.y);
      tex.needsUpdate = true;
    }
    return new THREE.MeshStandardMaterial({ name: tex.name, color: Color.white.toThree(), map: tex, roughness: 1 - smoothness, metalness: 0 });
  },

  /** A new (uncached) unlit material showing a texture. */
  unlitTextured(tex) {
    return new THREE.MeshBasicMaterial({ name: tex.name, color: Color.white.toThree(), map: tex });
  },
};
