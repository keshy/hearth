// Posing a skeleton by hand: pointing bones, bending arms and legs to reach a
// spot, and wrapping hands round what they hold. Shared by the soldiers you
// see, your own arms, and falling bodies.

import * as THREE from "three";

const V = () => new THREE.Vector3();
const tmp = { a: V(), b: V(), c: V(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion() };

// bonesOf lists a model's bones by plain name ("LeftArm").
export function bonesOf(model) {
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig:?/, "")] = o; });
  return bones;
}

// setWorldQuat turns a bone to a rotation given in world space.
export function setWorldQuat(bone, q) {
  bone.quaternion.copy(bone.parent.getWorldQuaternion(tmp.q3).invert().multiply(q));
  bone.updateMatrixWorld(true);
}

// aimBone turns a bone so its child (at childPos, world space) points at target.
export function aimBone(bone, childPos, target) {
  const p = bone.getWorldPosition(tmp.a);
  const cur = tmp.b.subVectors(childPos, p).normalize();
  const want = tmp.c.subVectors(target, p).normalize();
  if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
  const turn = tmp.q.setFromUnitVectors(cur, want);
  setWorldQuat(bone, bone.getWorldQuaternion(tmp.q2).premultiply(turn));
}

// twoBone bends upper→lower→end to reach target, the middle joint leaning
// toward pole.
export function twoBone(upper, lower, end, target, pole) {
  const a = upper.getWorldPosition(V());
  const l = lower.getWorldPosition(V());
  const e = end.getWorldPosition(V());
  const lenA = a.distanceTo(l), lenB = l.distanceTo(e);
  const d = V().subVectors(target, a);
  const dist = Math.min(Math.max(d.length(), 0.01), lenA + lenB - 0.002);
  d.normalize();
  const x = (lenA * lenA - lenB * lenB + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, lenA * lenA - x * x));
  const side = V().subVectors(pole, a);
  side.addScaledVector(d, -side.dot(d)).normalize();
  const joint = V().copy(a).addScaledVector(d, x).addScaledVector(side, h);
  aimBone(upper, l, joint);
  aimBone(lower, end.getWorldPosition(V()), V().copy(a).addScaledVector(d, dist));
}

// How a hand sits on what it's holding, in gun space: where the wrist goes
// from the point it grips, which way the fingers point and which way the palm
// faces. In both hands' own space the fingers run along +y and the palm is -x.
function grasp(wrist, fingers, palm) {
  const y = new THREE.Vector3(...fingers).normalize();
  const x = new THREE.Vector3(...palm).negate();
  x.addScaledVector(y, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return { wrist: new THREE.Vector3(...wrist), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)) };
}
export const GRASP = {
  grip: grasp([0.03, 0.005, 0.085], [-0.12, -0.25, -1], [-1, 0, 0]), // right hand on a pistol grip
  under: grasp([-0.075, -0.045, 0.06], [0.75, 0.05, -0.65], [0, 1, 0]), // left hand under the barrel
  cup: grasp([-0.045, -0.02, 0.075], [0.2, -0.2, -1], [1, 0, 0]), // left hand round the right, on a pistol
  fist: grasp([0.035, 0.055, 0.075], [-0.1, -0.75, -0.65], [-1, 0, 0]), // round a knife handle
  hold: grasp([0.04, -0.02, 0.09], [-0.1, 0.15, -1], [-1, 0, 0]), // round a grenade
  side: grasp([0, -0.02, 0.08], [0.1, 0, -1], [1, 0, 0]), // one side of the bomb
  mag: grasp([-0.045, -0.03, 0.075], [0.25, 0.25, -1], [1, 0.1, 0.1]), // left hand round a magazine
};
export const CURL = { fist: [1.0, 1.35, 0.8], trigger: [0.45, 0.8, 0.5], wrap: [0.75, 0.95, 0.6], loose: [0.3, 0.4, 0.3] };

// placeHand puts a hand on a gun: the arm bends so the wrist lands at `at`
// (gun space) and the hand turns to q (gun space).
export function placeHand(bones, side, gun, at, q, pole) {
  const h = bones[`${side}Hand`];
  twoBone(bones[`${side}Arm`], bones[`${side}ForeArm`], h, gun.localToWorld(at.clone()), pole);
  setWorldQuat(h, gun.getWorldQuaternion(new THREE.Quaternion()).multiply(q));
}

const Z = new THREE.Vector3(0, 0, 1);

// curl closes a hand's fingers; the index can have its own bend (a trigger).
export function curl(bones, side, bend, index = bend) {
  for (const f of ["Index", "Middle", "Ring", "Pinky"])
    for (let i = 1; i <= 3; i++) bones[`${side}Hand${f}${i}`]?.quaternion.setFromAxisAngle(Z, (f === "Index" ? index : bend)[i - 1]);
}
