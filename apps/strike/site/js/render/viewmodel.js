// Your own hands and gun, drawn in a second pass over the world so they
// never poke into walls. The arms are the soldier's own, posed on the gun
// every frame. Draw, magazine changes, recoil, walking bob and sway on mouse
// movement, knife swings and grenade throws.

import * as THREE from "three";
import { gunModel } from "./guns.js";
import { armsOf } from "./people.js";
import { placeHand, curl, GRASP, CURL } from "./bones.js";
import { WEAPONS } from "../data/weapons.js";

const REST = {
  rifle: [0.13, -0.17, -0.34], sniper: [0.13, -0.18, -0.34], smg: [0.12, -0.16, -0.36], shotgun: [0.13, -0.17, -0.34],
  pistol: [0.1, -0.14, -0.42], knife: [0.15, -0.17, -0.4], grenade: [0.14, -0.17, -0.4], c4: [0.03, -0.2, -0.42],
};
// Guns angle in toward the crosshair, as they would held at the shoulder.
const ANGLE = { rifle: [0.03, 0.07], sniper: [0.03, 0.07], smg: [0.03, 0.06], shotgun: [0.03, 0.07], pistol: [0.02, 0.05] };
// Where each hand goes (gun space) and how it holds on.
const HANDS = {
  rifle: { left: [0, 0, -0.27] }, sniper: { left: [0, 0, -0.24] }, shotgun: { left: [0, -0.002, -0.28] }, smg: { left: [0, 0.005, -0.16] },
  pistol: { left: [0, -0.04, 0.01], how: "cup" }, c4: { right: [0.09, 0, 0], rhow: "hold", left: [-0.09, 0, 0], how: "side" },
  knife: { right: [0, 0, 0.04], rhow: "fist" }, grenade: { right: [0, 0, 0], rhow: "hold" },
};
const SHOULDER = { Left: [-0.15, -0.3, -0.12], Right: [0.21, -0.29, 0.03] };
const POLE = { Left: new THREE.Vector3(-0.5, -0.75, -0.1), Right: new THREE.Vector3(0.55, -0.7, 0.2) };
const REACH = 0.45; // an arm is a little longer than this to the wrist

const ease = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class ViewModel {
  constructor(renderer) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.01, 10);
    this.scene.add(this.camera);
    this.key = new THREE.DirectionalLight("#ffffff", 2.2);
    this.key.position.set(0.4, 1, 0.3);
    this.scene.add(this.key, new THREE.HemisphereLight("#dfe8f5", "#4a4035", 0.9));
    this.rig = new THREE.Group();
    this.camera.add(this.rig);
    this.id = null;
    this.t = { draw: 1, reload: 0, kick: 0, swing: 0, throw: 0, bob: 0 };
    this.away = 0; // how far the left hand has left the gun for the magazine
    this.sway = new THREE.Vector2();
    this.flash = null;
    this.look = null;
    this.arms = null;
  }

  // setLook dresses the arms in a side's colours.
  setLook(look) {
    if (this.arms && look.uniform === this.look.uniform) return;
    this.look = look;
    for (const a of Object.values(this.arms || {})) this.camera.remove(a.root);
    this.arms = armsOf(look);
    for (const a of Object.values(this.arms || {})) this.camera.add(a.root);
  }

  setWeapon(id) {
    if (id === this.id) return;
    this.id = id;
    this.rig.clear();
    this.gun = null;
    if (!id) return;
    const w = WEAPONS[id];
    this.kind = w?.model === "smgpistol" ? "pistol" : w?.kind || "rifle";
    const gun = gunModel(id, w?.model);
    if (this.kind === "knife") gun.rotation.set(0.35, 0.35, -0.35);
    if (this.kind === "grenade") gun.position.set(0, 0.02, -0.02);
    this.gun = gun;
    this.rig.add(gun);
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTexture(), color: "#ffd28a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flash.scale.setScalar(0.12);
    this.flash.position.copy(gun.userData.muzzle);
    this.flash.visible = false;
    gun.add(this.flash);
    this.t.draw = 0;
    this.t.reload = 0;
    this.away = 0;
  }

  flashTexture() {
    if (this._ft) return this._ft;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,230,1)");
    grd.addColorStop(0.25, "rgba(255,200,90,0.9)");
    grd.addColorStop(1, "rgba(255,120,20,0)");
    g.fillStyle = grd;
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, r = i % 2 ? 12 : 32;
      g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.fill();
    this._ft = new THREE.CanvasTexture(c);
    return this._ft;
  }

  shot(silenced) {
    this.t.kick = 1;
    if (this.flash && !silenced) {
      this.flash.visible = true;
      this.flash.material.rotation = Math.random() * 6;
      this.flashLeft = 0.04;
    }
  }
  // shells: loaded one at a time, secs each, until the gun's full.
  reload(secs, shells) {
    this.t.reload = 0.0001;
    this.reloadLen = secs;
    this.shells = shells;
  }
  swing(heavy) { this.t.swing = heavy ? -1 : 1; }
  throwIt() { this.t.throw = 1; }
  look2(dx, dy) { this.sway.x += dx; this.sway.y += dy; }

  update(dt, s) {
    const t = this.t;
    const show = !!this.id && !s.scoped && !s.dead;
    this.rig.visible = show;
    for (const a of Object.values(this.arms || {})) a.root.visible = show;
    if (!this.id) return;
    const rest = REST[this.kind] || REST.rifle;
    t.draw = Math.min(1, t.draw + dt / (s.drawTime || 0.5));
    t.kick = Math.max(0, t.kick - dt * (this.kind === "sniper" || this.kind === "shotgun" ? 4 : 11));
    if (t.reload) {
      t.reload += dt / (this.reloadLen || 2.5);
      if (!s.reloading || (t.reload >= 1 && !this.shells)) t.reload = 0;
      if (t.reload >= 1) t.reload -= 1; // the next shell
    }
    if (t.swing) t.swing = Math.sign(t.swing) * Math.max(0, Math.abs(t.swing) - dt * 3.2);
    t.throw = Math.max(0, t.throw - dt * 2.5);
    if (this.flashLeft !== undefined) {
      this.flashLeft -= dt;
      if (this.flashLeft <= 0 && this.flash) this.flash.visible = false;
    }
    const speed = s.onGround ? Math.min(1, s.speed / 5) : 0;
    t.bob += dt * (6 + speed * 5) * (speed > 0.05 ? 1 : 0.3);
    this.sway.multiplyScalar(Math.max(0, 1 - dt * 10));
    const draw = 1 - (1 - t.draw) ** 2;
    // The left hand's part in a reload, and the gun tipped to meet it.
    const want = !t.reload ? 0 : this.shells ? 1 : ease(0, 0.12, t.reload) - ease(0.72, 0.9, t.reload);
    this.away = t.reload && !this.shells ? want : this.away + Math.max(-dt * 6, Math.min(dt * 8, want - this.away));
    const rl = this.away;
    const seat = t.reload && !this.shells ? Math.exp(-(((t.reload - 0.66) / 0.025) ** 2)) : 0;
    const sw = Math.abs(t.swing);
    const thr = Math.sin(t.throw * Math.PI);
    const pistol = this.kind === "pistol";
    this.rig.position.set(
      rest[0] + Math.cos(t.bob) * 0.008 * speed - this.sway.x * 0.0006 - sw * 0.12 * Math.sign(t.swing) - rl * 0.03,
      rest[1] + Math.abs(Math.sin(t.bob)) * 0.01 * speed - (1 - draw) * 0.25 + rl * (pistol ? 0.04 : 0.025) + seat * 0.012 + this.sway.y * 0.0005 + thr * 0.1 - (s.duck || 0) * 0.01,
      rest[2] + t.kick * (this.kind === "sniper" ? 0.08 : 0.035) - thr * 0.12,
    );
    const ang = ANGLE[this.kind] || [0, 0];
    this.rig.rotation.set(
      ang[0] - (1 - draw) * 0.9 + t.kick * (pistol ? 0.22 : 0.07) + rl * 0.22 + seat * 0.03 + sw * 0.6 + thr * 0.6,
      ang[1] + this.sway.x * 0.0008 + sw * 0.6 * Math.sign(t.swing) + rl * 0.12,
      -rl * 0.38 - sw * 0.9,
    );
    this.parts();
    if (show) this.hands();
  }

  // parts moves the magazine and the slide.
  parts() {
    const t = this.t, u = this.gun.userData;
    this.pulled = new THREE.Vector3();
    if (t.reload && !this.shells) {
      // Out and down past the bottom of the view, then a fresh one back up.
      const k = ease(0.12, 0.34, t.reload) - ease(0.42, 0.66, t.reload);
      const top = u.magAt?.[1] > 0;
      const first = top ? [-0.12, 0.05, 0.02] : this.kind === "pistol" ? [0, -0.1, 0.025] : [0, -0.09, 0.01];
      const last = [-0.16, -0.42, 0.14];
      for (let i = 0; i < 3; i++) this.pulled.setComponent(i, 2 * k * (1 - k) * first[i] + k * k * last[i]);
    } else if (t.reload) {
      // A shell at a time from the belt to the loading port.
      const k = Math.sin(t.reload * Math.PI);
      this.pulled.set(-0.05 * k, -0.16 * k, 0.07 * k);
    }
    if (u.mag) u.mag.position.copy(this.pulled);
    if (u.slide) u.slide.position.z = Math.max(Math.min(1, t.kick * 1.4), t.reload ? ease(0.76, 0.82, t.reload) - ease(0.84, 0.87, t.reload) : 0) * 0.034;
  }

  // hands bends both arms onto the gun.
  hands() {
    if (!this.arms) return;
    const h = HANDS[this.kind] || HANDS.rifle;
    this.camera.updateMatrixWorld(true);
    const R = GRASP[h.rhow || "grip"];
    this.arm("Right", new THREE.Vector3(...(h.right || [0, -0.045, 0.05])).add(R.wrist), R.q);
    curl(this.arms.Right.bones, "Right", CURL.fist, h.rhow ? CURL.fist : CURL.trigger);
    this.arms.Left.root.visible = !!h.left;
    if (!h.left) return;
    const L = GRASP[h.how || "under"];
    const at = new THREE.Vector3(...h.left).add(L.wrist), q = L.q.clone();
    const u = this.gun.userData;
    if (this.away > 0 && u.magAt) {
      const G = GRASP[this.shells || this.kind === "pistol" ? "under" : "mag"];
      at.lerp(new THREE.Vector3(...u.magAt).add(G.wrist).add(this.pulled), this.away);
      q.slerp(G.q, this.away);
    }
    this.arm("Left", at, q);
    curl(this.arms.Left.bones, "Left", CURL.wrap);
  }

  arm(side, at, q) {
    const a = this.arms[side];
    for (const [n, r] of Object.entries(a.rest)) a.bones[n].quaternion.copy(r);
    // The shoulder leans in when the hand is out of reach.
    const from = new THREE.Vector3(...SHOULDER[side]);
    const to = this.gun.localToWorld(at.clone());
    const d = to.clone().sub(from), far = d.length() - REACH;
    if (far > 0) from.addScaledVector(d.normalize(), far);
    a.root.position.copy(from).sub(a.shoulder);
    a.root.updateMatrixWorld(true);
    placeHand(a.bones, side, this.gun, at, q, POLE[side]);
  }

  render(cam) {
    this.camera.aspect = cam.aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
  }
}
