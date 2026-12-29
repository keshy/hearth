// Loads the player body and shapes one for each player.
import * as THREE from "../vendor/three.module.js";

const ASSETS = new URL("../assets/", import.meta.url);

/** Fetches the body once; every player is shaped from it. */
export async function loadBody() {
  const [info, bin] = await Promise.all([
    fetch(new URL("body.json", ASSETS)).then(ok).then((r) => r.json()),
    fetch(new URL("body.bin", ASSETS)).then(ok).then((r) => r.arrayBuffer()),
  ]);
  const view = (Type, { at, length }) => new Type(bin, at, length);
  const parts = info.parts.map((p) => ({
    name: p.name,
    count: p.vertices,
    base: view(Int16Array, p.position), lean: view(Int16Array, p.lean), heavy: view(Int16Array, p.heavy),
    normal: new THREE.BufferAttribute(view(Int8Array, p.normal), 3, true),
    uv: new THREE.BufferAttribute(view(Float32Array, p.uv), 2),
    skinIndex: new THREE.BufferAttribute(view(Uint8Array, p.skinIndex), 4),
    skinWeight: new THREE.BufferAttribute(view(Uint8Array, p.skinWeight), 4, true),
    index: p.index.map((l) => new THREE.BufferAttribute(view(Uint16Array, l), 1)),
  }));
  return { ...info, parts };
}

function ok(r) {
  if (!r.ok) throw new Error(`Couldn't load ${r.url} (${r.status})`);
  return r;
}

/** Listed height and weight to a build: -1 lean, 0 athletic, +1 heavy. */
export function buildFor(heightM, weightKg) {
  const bmi = weightKg / (heightM * heightM);
  return Math.max(-1, Math.min(1.2, bmi < 24.6 ? (bmi - 24.6) / 3 : (bmi - 24.6) / 4.5));
}

/**
 * One player's body. `materials` maps part name to a material; `detail` is 0 (full) to 2 (light).
 * Returns { group, bones, scale, setDetail }, with bones by name. The body is at its natural size
 * inside `group`, which is scaled to the player's height.
 */
export function makeBody(body, { height, build = 0, materials, detail = 0 }) {
  const other = build < 0 ? "lean" : "heavy", k = Math.abs(build);
  const joint = (i) => body.joints.athletic[i].map((x, a) => x + (body.joints[other][i][a] - x) * k);
  const bones = body.bones.map((b) => Object.assign(new THREE.Bone(), { name: b.name }));
  const inverses = bones.map((bone, i) => {
    const at = joint(i), up = body.bones[i].parent;
    const from = up < 0 ? [0, 0, 0] : joint(up);
    bone.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    if (up >= 0) bones[up].add(bone);
    return new THREE.Matrix4().makeTranslation(-at[0], -at[1], -at[2]);
  });

  const group = new THREE.Group();
  group.add(bones[0]);
  const skeleton = new THREE.Skeleton(bones, inverses);
  const unit = body.extent / 32767;
  const meshes = body.parts.map((p) => {
    const position = new Float32Array(p.count * 3), delta = p[other];
    for (let i = 0; i < position.length; i++) position[i] = (p.base[i] + delta[i] * k) * unit + (i % 3 === 1 ? 1 : 0);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    for (const name of ["normal", "uv", "skinIndex", "skinWeight"]) geometry.setAttribute(name, p[name]);
    geometry.setIndex(p.index[detail]);
    const mesh = new THREE.SkinnedMesh(geometry, materials[p.name]);
    mesh.name = p.name;
    mesh.frustumCulled = false;
    mesh.castShadow = p.name !== "eyes";
    mesh.receiveShadow = true;
    mesh.bind(skeleton, new THREE.Matrix4());
    group.add(mesh);
    return mesh;
  });

  const natural = body.height.athletic + (body.height[other] - body.height.athletic) * k;
  const scale = height / natural;
  group.scale.setScalar(scale);
  return {
    group, meshes, scale,
    bones: Object.fromEntries(bones.map((b) => [b.name, b])),
    setDetail(level) { meshes.forEach((m, i) => m.geometry.setIndex(body.parts[i].index[level])); },
  };
}
