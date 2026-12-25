// Your own hands and gun, drawn in a second pass over the world so they
// never poke into walls. Draw, reload, recoil, walking bob and sway on mouse
// movement, knife swings and grenade throws.

import * as THREE from "three";
import { gunModel } from "./guns.js";
import { WEAPONS } from "../data/weapons.js";

const REST = {
  rifle: [0.15, -0.19, -0.34], sniper: [0.15, -0.19, -0.34], smg: [0.13, -0.17, -0.36], shotgun: [0.15, -0.19, -0.34],
  pistol: [0.11, -0.15, -0.42], knife: [0.15, -0.17, -0.36], grenade: [0.14, -0.17, -0.36], c4: [0.04, -0.2, -0.4],
};
// Guns angle in toward the crosshair, as they would held at the shoulder.
const ANGLE = { rifle: [0.03, 0.07], sniper: [0.03, 0.07], smg: [0.03, 0.06], shotgun: [0.03, 0.07], pistol: [0.02, 0.05] };
const LEFT = { rifle: [0, -0.02, -0.3], sniper: [0, -0.02, -0.34], smg: [0, -0.04, -0.17], shotgun: [0, -0.01, -0.3], pistol: [-0.03, -0.05, 0.02], c4: [-0.1, 0, 0.02] };

function limb(a, b, r0, r1, mat) {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, d.length(), 12), mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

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
    this.sway = new THREE.Vector2();
    this.flash = null;
    this.look = { uniform: "#555", gear: "#222" };
  }

  setLook(look) {
    if (look.uniform === this.look.uniform && look.gear === this.look.gear) return;
    this.look = look;
    const id = this.id;
    this.id = null;
    if (id) this.setWeapon(id, true);
  }

  setWeapon(id, quiet) {
    if (id === this.id) return;
    this.id = id;
    this.rig.clear();
    if (!id) return;
    const w = WEAPONS[id];
    this.kind = w?.model === "smgpistol" ? "pistol" : w?.kind || "rifle";
    const gun = gunModel(id, w?.model);
    if (this.kind === "knife") gun.rotation.set(0.25, 0.2, -0.5);
    if (this.kind === "grenade") gun.position.set(0, 0.02, -0.02);
    this.gun = gun;
    this.rig.add(gun);
    // Sleeves and gloves.
    const sleeve = new THREE.MeshStandardMaterial({ color: new THREE.Color(this.look.uniform).multiplyScalar(1.3), roughness: 0.95 });
    const glove = new THREE.MeshStandardMaterial({ color: "#1c1c1e", roughness: 0.75 });
    const right = new THREE.Vector3(0, -0.04, 0.035);
    this.rig.add(limb(right, new THREE.Vector3(0.09, -0.2, 0.32), 0.03, 0.038, glove));
    this.rig.add(limb(new THREE.Vector3(0.05, -0.12, 0.18), new THREE.Vector3(0.16, -0.32, 0.5), 0.045, 0.05, sleeve));
    const fist = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.08), glove);
    fist.position.copy(right).add(new THREE.Vector3(0.004, 0.0, 0.0));
    this.rig.add(fist);
    const l = LEFT[this.kind];
    if (l) {
      const left = new THREE.Vector3(...l);
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.08), glove);
      hand.position.copy(left).add(new THREE.Vector3(-0.01, -0.025, 0));
      this.rig.add(hand);
      this.rig.add(limb(left.clone().add(new THREE.Vector3(-0.02, -0.03, 0.02)), left.clone().add(new THREE.Vector3(-0.16, -0.2, 0.22)), 0.032, 0.04, glove));
      this.rig.add(limb(left.clone().add(new THREE.Vector3(-0.1, -0.13, 0.13)), left.clone().add(new THREE.Vector3(-0.26, -0.35, 0.42)), 0.045, 0.05, sleeve));
    }
    const flashTex = this.flashTexture();
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, color: "#ffd28a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flash.scale.setScalar(0.12);
    this.flash.position.copy(gun.userData.muzzle || new THREE.Vector3());
    this.flash.visible = false;
    gun.add(this.flash);
    this.gun.traverse((o) => (o.castShadow = false));
    if (!quiet) this.t.draw = 0;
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
  reload(secs) { this.t.reload = 0.0001; this.reloadLen = secs; }
  swing(heavy) { this.t.swing = heavy ? -1 : 1; }
  throwIt() { this.t.throw = 1; }
  look2(dx, dy) { this.sway.x += dx; this.sway.y += dy; }

  update(dt, s) {
    const t = this.t;
    this.rig.visible = !!this.id && !s.scoped && !s.dead;
    if (!this.id) return;
    const rest = REST[this.kind] || REST.rifle;
    t.draw = Math.min(1, t.draw + dt / (s.drawTime || 0.5));
    t.kick = Math.max(0, t.kick - dt * (this.kind === "sniper" || this.kind === "shotgun" ? 4 : 11));
    if (t.reload) {
      t.reload += dt / (this.reloadLen || 2.5);
      if (t.reload >= 1 || !s.reloading) t.reload = 0;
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
    const rl = t.reload ? Math.sin(Math.min(1, t.reload) * Math.PI) : 0;
    const sw = Math.abs(t.swing);
    const thr = Math.sin(t.throw * Math.PI);
    const p = this.rig.position;
    p.set(
      rest[0] + Math.cos(t.bob) * 0.008 * speed - this.sway.x * 0.0006 - sw * 0.12 * Math.sign(t.swing),
      rest[1] + Math.abs(Math.sin(t.bob)) * 0.01 * speed - (1 - draw) * 0.25 - rl * 0.08 + this.sway.y * 0.0005 + thr * 0.1 - (s.duck || 0) * 0.01,
      rest[2] + t.kick * (this.kind === "sniper" ? 0.08 : 0.035) - thr * 0.12,
    );
    const ang = ANGLE[this.kind] || [0, 0];
    this.rig.rotation.set(
      ang[0] - (1 - draw) * 0.9 + t.kick * (this.kind === "pistol" ? 0.22 : 0.07) - rl * 0.35 + sw * 0.6 + thr * 0.6,
      ang[1] + this.sway.x * 0.0008 + sw * 0.6 * Math.sign(t.swing),
      rl * 0.55 - sw * 0.9,
    );
  }

  render(cam) {
    this.camera.aspect = cam.aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
  }
}
