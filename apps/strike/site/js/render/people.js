// The soldiers and the hostages: one rigged, animated model (walk, run,
// idle), cloned for everyone and dressed in their unit's colours with a vest
// and helmet or a scarf. Arms are posed with two-bone IK so both hands stay
// on whatever gun they're carrying; legs bend the same way to crouch; the
// dead fall where they were shot.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { gunModel } from "./guns.js";
import { WEAPONS } from "../data/weapons.js";
import { height, PLAYER } from "../sim/world.js";

let soldier = null;

export async function loadPeople() {
  if (soldier) return soldier;
  const gltf = await new GLTFLoader().loadAsync("assets/models/Soldier.glb");
  soldier = gltf;
  return gltf;
}

const V = () => new THREE.Vector3();
const tmp = { a: V(), b: V(), c: V(), d: V(), e: V(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), q3: new THREE.Quaternion() };

// aimBone turns a bone so its child (at childPos, world space) points at target.
function aimBone(bone, childPos, target) {
  const p = bone.getWorldPosition(tmp.a);
  const cur = tmp.b.subVectors(childPos, p).normalize();
  const want = tmp.c.subVectors(target, p).normalize();
  if (cur.lengthSq() < 1e-8 || want.lengthSq() < 1e-8) return;
  const turn = tmp.q.setFromUnitVectors(cur, want);
  const world = bone.getWorldQuaternion(tmp.q2).premultiply(turn);
  const parent = bone.parent.getWorldQuaternion(tmp.q3).invert();
  bone.quaternion.copy(parent.multiply(world));
  bone.updateMatrixWorld(true);
}

// twoBone bends upper→lower→end to reach target, the middle joint leaning
// toward pole.
function twoBone(upper, lower, end, target, pole) {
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
  aimBone(lower, lower.children.length ? end.getWorldPosition(V()) : e, V().copy(a).addScaledVector(d, dist));
}

// Where each kind of gun sits relative to the shoulders, and where the
// support hand goes on it (gun space, meters).
const HOLD = {
  rifle: { at: [0.17, -0.2, -0.22], left: [0, -0.005, -0.3] },
  sniper: { at: [0.17, -0.2, -0.2], left: [0, -0.005, -0.34] },
  smg: { at: [0.16, -0.22, -0.26], left: [0, -0.03, -0.17] },
  shotgun: { at: [0.17, -0.2, -0.22], left: [0, -0.01, -0.3] },
  pistol: { at: [0.06, -0.14, -0.44], left: [-0.025, -0.05, 0.02] },
  knife: { at: [0.24, -0.55, -0.22], left: null },
  grenade: { at: [0.22, -0.4, -0.2], left: null },
  c4: { at: [0.0, -0.5, -0.32], left: [-0.1, 0, 0] },
};

export class Person {
  constructor(look) {
    const g = soldier;
    this.look = look;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.model = SkeletonUtils.clone(g.scene);
    this.model.rotation.y = Math.PI; // the model faces +z; we face -z
    this.body.add(this.model);
    this.bones = {};
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name.replace(/^mixamorig:?/, "")] = o;
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        o.material = o.material.clone();
        if (o.material.name.includes("Body")) {
          o.material.color = new THREE.Color(look.uniform).multiplyScalar(1.9);
          this.bodyMat = o.material;
        } else o.material.color = new THREE.Color(look.gear).multiplyScalar(1.4);
      }
    });
    this.dress(look);
    this.mixer = new THREE.AnimationMixer(this.model);
    const clip = (n) => g.animations.find((a) => a.name === n);
    this.acts = { idle: this.mixer.clipAction(clip("Idle")), walk: this.mixer.clipAction(clip("Walk")), run: this.mixer.clipAction(clip("Run")) };
    for (const a of Object.values(this.acts)) { a.play(); a.setEffectiveWeight(0); }
    this.acts.idle.setEffectiveWeight(1);
    this.mixer.update(Math.random() * 2);
    this.aim = new THREE.Group();
    this.root.add(this.aim);
    this.gun = null;
    this.gunId = null;
    this.kick = 0;
    this.dead = false;
    this.fall = 0;
  }

  // Vest, helmet or scarf, in the unit's colours, hung on the skeleton.
  dress(look) {
    const gear = new THREE.MeshStandardMaterial({ color: look.gear, roughness: 0.85 });
    const fix = (o) => { o.scale.setScalar(100); o.castShadow = true; return o; };
    const chest = this.bones.Spine2;
    if (chest && !look.hostage) {
      const vest = fix(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.25), gear));
      vest.position.set(0, -6, 2);
      chest.add(vest);
      for (let i = -1; i <= 1; i++) {
        const pouch = fix(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.05), gear));
        pouch.position.set(i * 9, -12, 15);
        chest.add(pouch);
      }
    }
    const head = this.bones.Head;
    if (head && look.helmet) {
      const helmet = fix(new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), gear));
      helmet.position.set(0, 12, -1);
      head.add(helmet);
    }
    if (head && look.scarf) {
      const scarf = fix(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 14), new THREE.MeshStandardMaterial({ color: look.scarf, roughness: 1 })));
      scarf.position.set(0, -2, 1);
      head.add(scarf);
      const wrap = fix(new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), new THREE.MeshStandardMaterial({ color: look.scarf, roughness: 1 })));
      wrap.position.set(0, 11, 0);
      head.add(wrap);
    }
  }

  setWeapon(id) {
    if (id === this.gunId) return;
    this.gunId = id;
    if (this.gun) this.aim.remove(this.gun);
    this.gun = null;
    if (!id) return;
    const w = WEAPONS[id];
    this.gun = gunModel(id, w?.model);
    this.aim.add(this.gun);
    this.hold = HOLD[w?.kind === "smg" && w.model === "smgpistol" ? "pistol" : w?.kind] || HOLD.rifle;
  }

  shot() { this.kick = 1; }

  die(dir) {
    if (this.dead) return;
    this.dead = true;
    this.fall = 0;
    this.setWeapon(null);
    // Fall away from the shot, with a bit of a twist.
    const f = new THREE.Vector3(-Math.sin(this.yaw || 0), 0, -Math.cos(this.yaw || 0));
    const back = dir ? f.x * dir[0] + f.z * dir[2] < 0.3 : true;
    this.fallDir = back ? 1 : -1;
    this.fallRoll = (Math.random() - 0.5) * 0.6;
  }

  revive() {
    this.dead = false;
    this.fall = 0;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
  }

  // s: { pos, yaw, pitch, duck, vel, onGround, weapon, reloading, alive }
  update(dt, s) {
    this.yaw = s.yaw;
    this.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
    this.root.rotation.y = s.yaw;
    if (this.dead) {
      this.fall = Math.min(1, this.fall + dt * 2.6);
      const k = 1 - (1 - this.fall) ** 3;
      this.body.rotation.x = this.fallDir * k * Math.PI * 0.5;
      this.body.rotation.z = this.fallRoll * k;
      this.body.position.y = 0.14 * k;
      return;
    }
    if (!this.look.hostage) this.setWeapon(s.weapon);
    const speed = Math.hypot(s.vel[0], s.vel[2]);
    const wIdle = speed < 0.4 ? 1 : 0;
    const run = Math.min(1, Math.max(0, (speed - 2.2) / 2.2));
    const moving = 1 - wIdle;
    const fade = Math.min(1, dt * 10);
    const blend = (a, w) => a.setEffectiveWeight(a.getEffectiveWeight() + (w - a.getEffectiveWeight()) * fade);
    blend(this.acts.idle, wIdle);
    blend(this.acts.walk, moving * (1 - run));
    blend(this.acts.run, moving * run);
    this.acts.walk.timeScale = Math.max(0.5, speed / 1.6);
    this.acts.run.timeScale = Math.max(0.6, speed / 5.2);
    // Moving backwards plays the walk backwards.
    const back = s.vel[0] * -Math.sin(s.yaw) + s.vel[2] * -Math.cos(s.yaw) < -0.3;
    if (back) { this.acts.walk.timeScale *= -1; this.acts.run.timeScale *= -1; }
    this.mixer.update(dt);

    const drop = PLAYER.height - height(s.duck);
    this.model.position.y = -drop;
    this.model.updateMatrixWorld(true);
    const B = this.bones;
    const toWorld = (x, y, z) => this.root.localToWorld(new THREE.Vector3(x, y, z));
    // Crouch: keep the feet planted and let the knees bend.
    if (drop > 0.02) {
      for (const side of ["Left", "Right"]) {
        const foot = B[`${side}Foot`].getWorldPosition(V());
        foot.y += drop * 0.92;
        twoBone(B[`${side}UpLeg`], B[`${side}Leg`], B[`${side}Foot`], foot, toWorld(side === "Left" ? 0.2 : -0.2, 0.5 - drop, -1.2));
      }
    }
    // Lean the chest and head into where they're looking.
    const pitch = s.pitch || 0;
    if (B.Spine1) this.turnWorld(B.Spine1, pitch * 0.35);
    if (B.Neck) this.turnWorld(B.Neck, pitch * 0.4);
    if (this.look.hostage) {
      // Hands bound in front.
      const at = toWorld(0, 1.05 - drop, -0.25);
      twoBone(B.RightArm, B.RightForeArm, B.RightHand, at, toWorld(0.6, 0.6, 0.3));
      twoBone(B.LeftArm, B.LeftForeArm, B.LeftHand, at, toWorld(-0.6, 0.6, 0.3));
      return;
    }
    if (!this.gun) return;
    const shoulder = PLAYER.eye - drop - 0.12;
    const h = this.hold;
    this.kick = Math.max(0, this.kick - dt * 9);
    let reloadDip = s.reloading ? 0.5 : 0;
    this.aim.position.set(h.at[0], shoulder + h.at[1] - reloadDip * 0.1, h.at[2] + this.kick * 0.05);
    this.aim.rotation.set(pitch + this.kick * 0.08 - reloadDip * 0.5, 0, 0);
    this.aim.updateMatrixWorld(true);
    const grip = this.gun.localToWorld(new THREE.Vector3(0, -0.035, 0.03));
    twoBone(B.RightArm, B.RightForeArm, B.RightHand, grip, toWorld(0.7, shoulder - 0.6, 0.4));
    if (h.left) {
      const support = this.gun.localToWorld(new THREE.Vector3(...h.left));
      twoBone(B.LeftArm, B.LeftForeArm, B.LeftHand, support, toWorld(-0.6, shoulder - 0.7, 0));
    }
  }

  // turnWorld pitches a bone about the person's own sideways axis.
  turnWorld(bone, angle) {
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(tmp.q2));
    const world = bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle));
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    bone.quaternion.copy(parent.multiply(world));
    bone.updateMatrixWorld(true);
  }

  setVisible(v) { this.root.visible = v; }

  dispose() {
    this.root.parent?.remove(this.root);
    this.mixer.stopAllAction();
  }
}
