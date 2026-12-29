// The showroom: one car, a dark polished floor and a lot of light.

import * as THREE from "three";
import { CarView, carGeo, mirror } from "./carview.js";
import { mat, drawn, haze } from "./gfx.js";
import { CAR } from "../core/cars.js";

export class Garage {
  constructor(gfx) {
    this.gfx = gfx; const S = (this.scene = new THREE.Scene()); this.yaw = 0.7; this.pitch = 0.16; this.dist = 6.9; this.turn = 0.1; this.cam = gfx.cam; this.off = 0; this.offY = 0;
    const strip = mat(new THREE.MeshBasicMaterial(), null, "strip"); strip.color.setRGB(7, 7.2, 7.8); this.strips = [];
    for (let i = -2; i <= 2; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 9.5), strip); m.position.set(i * 1.9, 4.5, 0); S.add(m); this.strips.push(m); const r = m.clone(); r.position.y = -4.5; S.add(r); this.strips.push(r); }
    const wall = drawn(1024, 256, (c, w, h) => { const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#07080a"); g.addColorStop(0.62, "#15181d"); g.addColorStop(0.97, "#2b3037"); g.addColorStop(1, "#0b0c0e"); c.fillStyle = g; c.fillRect(0, 0, w, h); c.fillStyle = "rgba(0,0,0,.35)"; for (let i = 0; i < 40; i++) c.fillRect(i * 25.6, 0, 1.5, h); });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 7.5, 64, 1, true), mat(new THREE.MeshBasicMaterial({ map: wall, side: THREE.BackSide }), null, "wall")); cyl.position.y = 3.75; S.add(cyl);
    const fl = drawn(1024, 1024, (c, w) => { c.fillStyle = "#1a1c20"; c.fillRect(0, 0, w, w); for (let i = 0; i < 9000; i++) { c.fillStyle = `rgba(${i & 1 ? "255,255,255" : "0,0,0"},${Math.random() * 0.05})`; c.fillRect(Math.random() * w, Math.random() * w, 1 + Math.random() * 3, 1 + Math.random() * 3); } });
    const alpha = drawn(256, 256, (c) => { const g = c.createRadialGradient(128, 128, 10, 128, 128, 128); g.addColorStop(0, "#c4c4c4"); g.addColorStop(0.3, "#d8d8d8"); g.addColorStop(1, "#fff"); c.fillStyle = g; c.fillRect(0, 0, 256, 256); }, false);
    fl.wrapS = fl.wrapT = THREE.RepeatWrapping; this.floor = new THREE.Mesh(new THREE.CircleGeometry(17, 64), mat(new THREE.MeshLambertMaterial({ map: fl, alphaMap: alpha, transparent: true, envMapIntensity: 0.12 }), null, "floor")); this.floor.rotation.x = -Math.PI / 2; this.floor.receiveShadow = true; this.floor.renderOrder = 2; S.add(this.floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.35, 3.4, 96), mat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.8 }), null, "ring")); ring.material.color.setRGB(1.5, 0.3, 0.07); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.006; ring.renderOrder = 3; S.add(ring); this.ring = ring;
    const key = new THREE.SpotLight(0xffffff, 58, 20, 0.7, 0.8, 1.6); key.position.set(3.2, 6.4, 4.2); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.02; key.shadow.radius = 5; S.add(key, key.target); const rim = new THREE.SpotLight(0xa8c8ff, 20, 20, 0.8, 0.9, 1.6); rim.position.set(-4.5, 4.2, -5); S.add(rim, rim.target);
    this.n = 0;
  }
  async init() { this.env = await this.gfx.light("./assets/sky/studio.hdr"); this.scene.environment = this.env.texture; this.scene.environmentIntensity = 0.7; }

  async show(id, paint) {
    const n = ++this.n; if (this.v?.spec.id === id) { if (paint) this.v.recolour(paint); return true; }
    const v = new CarView(CAR[id], await carGeo(id), paint || undefined); await v.load(false); if (n !== this.n) { v.dispose(); return false; }
    this.v?.dispose(); this.refl?.removeFromParent(); this.v = v; this.scene.add(v.g); v.blob.material.opacity = 0.95; const g = v.geo; v.g.position.set(0, 0, -(g.hi[2] + g.lo[2]) / 2);
    v.pose(0.32, [0, 0, 0, 0]); this.refl = v.set.root.clone(); this.refl.scale.y = -1; this.refl.position.copy(v.g.position); this.refl.traverse((o) => { o.castShadow = o.receiveShadow = false; }); this.scene.add(this.refl); this.pop = 1; this.h = g.hi[1]; return true;
  }

  // Colours the haze needs even indoors.
  enter() { haze.hzP.value.set(0, 1e4, 0, 0); haze.hzCol.value.setRGB(0, 0, 0); mirror.on.value = 0; this.gfx.exposure = 0.82; this.gfx.blur = 0; this.gfx.fade = 1; this.gfx.sat = 1.05; }

  frame(dt, lamps) {
    if (!this.drag) this.yaw += this.turn * dt; this.pop = Math.max(0, (this.pop || 0) - dt * 1.6); const v = this.v, c = this.cam, e = (this.pop || 0) ** 3, narrow = innerWidth / innerHeight < 0.9, D = this.dist * (narrow ? 1.75 : 1) + e * 1.2, y = this.yaw - e * 0.5;
    if (v) v.lamps(0, lamps ? 1 : 0, 0, 0.45);
    c.position.set(Math.sin(y) * Math.cos(this.pitch) * D, 0.62 + Math.sin(this.pitch) * D, Math.cos(y) * Math.cos(this.pitch) * D); c.up.set(0, 1, 0); c.fov = 34; c.setViewOffset(innerWidth, innerHeight, innerWidth * this.off, innerHeight * this.offY, innerWidth, innerHeight); c.lookAt(0, (this.h || 1.3) * 0.44, 0); c.updateProjectionMatrix(); c.updateMatrixWorld();
    this.gfx.fade = 1 - e * 0.55; this.gfx.render(this.scene, c); c.clearViewOffset(); c.updateProjectionMatrix();
  }
  hide() { this.v?.dispose(); this.refl?.removeFromParent(); this.v = this.refl = null; this.n++; }
}
