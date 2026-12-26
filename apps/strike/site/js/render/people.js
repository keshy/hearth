// The soldiers: one rigged, animated model (walk, run, idle), cloned for
// everyone and dressed in their unit's colours with a vest and helmet or a
// scarf. The hostages: ordinary people in their own clothes, rigged with the
// soldier's bones so they move the same way. Arms are posed with two-bone IK so both hands stay
// on whatever gun they're carrying; legs bend the same way to crouch; the
// dead go limp and crumple where they were shot.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { gunModel } from "./guns.js";
import { bonesOf, aimBone, twoBone, setWorldQuat, placeHand, curl, GRASP, CURL } from "./bones.js";
import { Ragdoll } from "./ragdoll.js";
import { WEAPONS } from "../data/weapons.js";
import { height, PLAYER } from "../sim/world.js";

let soldier = null;

export async function loadPeople() {
  if (soldier) return soldier;
  const gltf = await new GLTFLoader().loadAsync("assets/models/Soldier.glb");
  soldier = gltf;
  return gltf;
}

// loadCivilians fetches the ordinary people a map needs (see maps.js). Their
// legs are a different length from the soldier's, so the clips' hips are
// scaled to keep their feet on the ground.
const civilians = {};
export async function loadCivilians(names) {
  await loadPeople();
  const hips = (scene) => {
    let y = 1;
    scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (o.isBone && o.name.endsWith("Hips")) y = o.position.length(); });
    return y;
  };
  await Promise.all(names.map(async (n) => {
    if (civilians[n]) return;
    const { scene } = await new GLTFLoader().loadAsync(`assets/models/people/${n}.glb`);
    const k = hips(scene) / hips(soldier.scene);
    const animations = soldier.animations.filter((a) => a.name !== "Idle").map((a) => {
      const c = a.clone();
      for (const t of c.tracks) if (t.name.endsWith(".position")) t.values = t.values.map((v) => v * k);
      return c;
    });
    animations.push(standing(scene));
    civilians[n] = { scene, animations };
  }));
}

const V = () => new THREE.Vector3();

// standing is how someone stands with nothing to aim: feet together, arms
// hanging, breathing. (The soldier's own idle is a rifle stance.)
function standing(scene) {
  const model = SkeletonUtils.clone(scene);
  const B = bonesOf(model);
  model.updateMatrixWorld(true);
  for (const [side, x] of [["Left", -1], ["Right", 1]]) {
    const at = B[`${side}Arm`].getWorldPosition(V());
    twoBone(B[`${side}Arm`], B[`${side}ForeArm`], B[`${side}Hand`], V().set(at.x + x * 0.07, at.y - 0.5, at.z - 0.05), V().set(at.x + x * 0.3, at.y - 0.3, at.z + 1));
  }
  const tracks = [];
  const breath = [0, 1.8, 3.6];
  for (const [n, b] of Object.entries(B)) {
    const q = b.quaternion;
    // Every bone moves at least a hair: the mixer skips values that haven't
    // changed, and would leave whatever posing was done on top.
    const lift = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), n === "Spine2" ? -0.025 : 0.003));
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, breath, [...q.toArray(), ...lift.toArray(), ...q.toArray()]));
    if (n === "Hips") tracks.push(new THREE.VectorKeyframeTrack(`${b.name}.position`, breath, [0, 1, 2].flatMap(() => b.position.toArray())));
  }
  return new THREE.AnimationClip("Idle", breath[2], tracks);
}

// armsOf makes a pair of arms on their own, cut from the soldier's body, for
// your own view. Each is a model with bones; look colours the sleeves.
const cut = {};
export function armsOf(look) {
  if (!soldier) return null;
  const arms = {};
  for (const side of ["Left", "Right"]) {
    const model = SkeletonUtils.clone(soldier.scene);
    const bones = bonesOf(model);
    const drop = [];
    model.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.material.name.includes("Body")) return drop.push(o);
      o.geometry = cut[side] ||= armOnly(o, side);
      o.frustumCulled = false;
      o.material = o.material.clone();
      o.material.color = new THREE.Color(look.uniform).multiplyScalar(1.9);
      o.material.side = THREE.DoubleSide;
      o.material.vertexColors = true;
    });
    for (const o of drop) o.removeFromParent();
    // Start from the natural hang of the arms, not the T-pose.
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(soldier.animations.find((a) => a.name === "Idle")).play();
    mixer.update(0);
    const root = new THREE.Group();
    root.add(model);
    root.updateMatrixWorld(true);
    const rest = Object.fromEntries(Object.entries(bones).map(([n, b]) => [n, b.quaternion.clone()]));
    arms[side] = { root, bones, rest, shoulder: bones[`${side}Arm`].getWorldPosition(V()) };
  }
  return arms;
}

// armOnly keeps the triangles that hang mostly on one arm's bones.
function armOnly(mesh, side) {
  const g = mesh.geometry;
  const on = mesh.skeleton.bones.map((b) => new RegExp(`${side}(Arm|ForeArm|Hand)`).test(b.name));
  const { skinIndex: si, skinWeight: sw } = g.attributes;
  const held = (i) => {
    let w = 0;
    for (let k = 0; k < 4; k++) if (on[si.getComponent(i, k)]) w += sw.getComponent(i, k);
    return w > 0.5;
  };
  const from = g.index, keep = [];
  for (let i = 0; i < from.count; i += 3) {
    const t = [from.getX(i), from.getX(i + 1), from.getX(i + 2)];
    if (t.every(held)) keep.push(...t);
  }
  const out = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(g.attributes)) out.setAttribute(n, a);
  out.setIndex(keep);
  // Dark gloves: a vertex counts as glove by how much the hand moves it.
  const hand = mesh.skeleton.bones.map((b) => /Hand/.test(b.name));
  const shade = new Float32Array(si.count * 3);
  for (let i = 0; i < si.count; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (hand[si.getComponent(i, k)]) w += sw.getComponent(i, k);
    shade.fill(1 - 0.78 * Math.min(1, w * 1.6), i * 3, i * 3 + 3);
  }
  out.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  return out;
}

// Where each kind of gun sits relative to the shoulders, and where the
// support hand goes on it (gun space, meters).
const HOLD = {
  rifle: { at: [0.15, -0.16, -0.25], left: [0, 0, -0.3] },
  sniper: { at: [0.15, -0.16, -0.25], left: [0, 0, -0.26] },
  smg: { at: [0.14, -0.18, -0.3], left: [0, -0.005, -0.19] },
  shotgun: { at: [0.15, -0.16, -0.25], left: [0, 0, -0.3] },
  pistol: { at: [0.05, -0.12, -0.5], left: [0, -0.04, 0.01], leftHand: "cup" },
  knife: { at: [0.22, -0.4, -0.34], grip: [0, 0, 0.04], hand: "fist", left: null },
  grenade: { at: [0.24, -0.25, -0.3], grip: [0, 0, 0], hand: "hold", left: null },
  c4: { at: [0.0, -0.42, -0.36], grip: [0.09, 0, 0], hand: "hold", left: [-0.09, 0, 0], leftHand: "side" },
};

export class Person {
  constructor(look, world) {
    const g = (look.hostage && civilians[look.civilian]) || soldier;
    const own = g !== soldier; // their own clothes, not a uniform
    this.look = look;
    this.world = world;
    this.root = new THREE.Group();
    this.model = SkeletonUtils.clone(g.scene);
    this.root.add(this.model);
    this.bones = bonesOf(this.model);
    this.model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (own) return;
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
    this.vel = [0, 0, 0];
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

  // hand puts one hand on the gun at a point.
  hand(side, point, how, pole) {
    const G = GRASP[how];
    placeHand(this.bones, side, this.gun, new THREE.Vector3(...point).add(G.wrist), G.q, pole);
  }

  // die lets go of everything: the body falls from exactly how it stood.
  // dir is the way the shot was going, head if that's where it hit.
  die(dir, head) {
    if (this.dead) return;
    this.dead = true;
    this.setWeapon(null);
    this.root.updateMatrixWorld(true);
    this.saved = Object.values(this.bones).map((b) => [b, b.position.clone(), b.quaternion.clone()]);
    curl(this.bones, "Left", CURL.loose);
    curl(this.bones, "Right", CURL.loose);
    const front = new THREE.Vector3(0, 0, -1).applyQuaternion(this.root.quaternion);
    this.limp = new Ragdoll(this.bones, this.world, { front, vel: this.vel, push: dir, head });
  }

  revive() {
    if (!this.dead) return;
    this.dead = false;
    this.limp = null;
    for (const [b, p, q] of this.saved) (b.position.copy(p), b.quaternion.copy(q));
  }

  // s: { pos, yaw, pitch, duck, vel, onGround, weapon, reloading, alive, free }
  // unseen: nobody can see them, so pose them only now and then.
  update(dt, s, unseen = false) {
    if (this.dead) return this.limp.update(dt);
    this.vel = s.vel;
    this.root.position.set(s.pos[0], s.pos[1], s.pos[2]);
    this.root.rotation.y = s.yaw;
    this.owed = (this.owed || 0) + dt;
    if (unseen && this.owed < 0.15) return;
    dt = Math.min(0.2, this.owed);
    this.owed = 0;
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
    if (this.look.hostage && !s.free) {
      // Held: down on both knees, shins flat behind.
      const thigh = B.LeftUpLeg.getWorldPosition(V()).distanceTo(B.LeftLeg.getWorldPosition(V()));
      this.model.position.y += thigh + 0.07 - this.root.worldToLocal(B.LeftUpLeg.getWorldPosition(V())).y;
      this.model.updateMatrixWorld(true);
      for (const [side, x] of [["Left", -0.11], ["Right", 0.11]]) {
        const knee = toWorld(x, 0.07, -0.06), foot = toWorld(x * 0.9, 0.09, 0.4);
        aimBone(B[`${side}UpLeg`], B[`${side}Leg`].getWorldPosition(V()), knee);
        aimBone(B[`${side}Leg`], B[`${side}Foot`].getWorldPosition(V()), foot);
        aimBone(B[`${side}Foot`], B[`${side}ToeBase`].getWorldPosition(V()), toWorld(x * 0.9, 0.02, 0.6));
      }
    } else if (drop > 0.02) {
      // Crouch: keep the feet planted and let the knees bend.
      for (const side of ["Left", "Right"]) {
        const foot = B[`${side}Foot`].getWorldPosition(V());
        foot.y += drop * 0.92;
        twoBone(B[`${side}UpLeg`], B[`${side}Leg`], B[`${side}Foot`], foot, toWorld(side === "Left" ? -0.2 : 0.2, 0.5 - drop, -1.2));
      }
    }
    // Lean the chest and head into where they're looking.
    const pitch = s.pitch || 0;
    if (B.Spine1) this.turnWorld(B.Spine1, pitch * 0.35);
    if (B.Neck) this.turnWorld(B.Neck, pitch * 0.4);
    if (this.look.hostage) {
      curl(this.bones, "Left", CURL.loose);
      curl(this.bones, "Right", CURL.loose);
      if (s.free) { // cut loose: arms swing as they run, back straighter than a soldier's
        if (B.Spine) this.turnWorld(B.Spine, 0.3 * moving);
        return;
      }
      // Hands bound in front, resting low, head bowed a little.
      const lap = this.root.worldToLocal(B.LeftUpLeg.getWorldPosition(V())).y + 0.13;
      for (const [side, x] of [["Right", 1], ["Left", -1]])
        twoBone(B[`${side}Arm`], B[`${side}ForeArm`], B[`${side}Hand`], toWorld(x * 0.05, lap, -0.27), toWorld(x * 0.7, lap + 0.1, 0.4));
      if (B.Neck) this.turnWorld(B.Neck, -0.2);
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
    this.hand("Right", h.grip || [0, -0.045, 0.05], h.hand || "grip", toWorld(0.7, shoulder - 0.6, 0.4));
    curl(this.bones, "Right", CURL.fist, h.hand ? CURL.fist : CURL.trigger);
    if (h.left) this.hand("Left", h.left, h.leftHand || "under", toWorld(-0.6, shoulder - 0.7, 0));
    curl(this.bones, "Left", h.left ? CURL.wrap : CURL.loose);
  }

  // turnWorld pitches a bone about the person's own sideways axis.
  turnWorld(bone, angle) {
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion);
    setWorldQuat(bone, bone.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(axis, angle)));
  }

  setVisible(v) { this.root.visible = v; }

  dispose() {
    this.root.parent?.remove(this.root);
    this.mixer.stopAllAction();
  }
}
