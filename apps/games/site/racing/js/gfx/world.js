// Builds a whole place and keeps it moving round the camera.

import * as THREE from "three";
import { makeSky, makeLand, makeSea } from "./land.js";
import { makeRoad } from "./road.js";
import { makePlants, makeGrass, makeBuildings } from "./life.js";
import { Smoke, Sparks, Skids, Weather } from "./fx.js";
import { Mirror, mirror } from "./carview.js";
import { dispose, clock } from "./gfx.js";
import { LIGHT } from "../core/places.js";

export class World {
  static async make(gfx, T, base, say = () => {}) {
    const w = new World(); w.gfx = gfx; w.T = T;
    const S = (w.scene = new THREE.Scene());
    say("Sky"); w.sky = await makeSky(gfx, T, base); S.add(w.sky.dome, w.sky.light, w.sky.light.target); S.environment = w.sky.env.texture; S.environmentIntensity = LIGHT[T.id].sky;
    say("Ground"); w.land = await makeLand(gfx, T, base); S.add(w.land.group);
    if (T.sea) { w.sea = makeSea(gfx, T, w.land.sat, w.sky); S.add(w.sea); }
    say("Road"); w.road = await makeRoad(gfx, T, base); S.add(w.road.group);
    say("Buildings"); w.houses = makeBuildings(gfx, T); S.add(w.houses);
    say("Trees"); w.plants = await makePlants(gfx, T, base, w.sky.sun); S.add(w.plants);
    w.grass = await makeGrass(gfx, T, base, w.sky.sun); if (w.grass) S.add(w.grass);
    w.smoke = new Smoke(); w.sparks = new Sparks(); w.skids = new Skids(); S.add(w.smoke.mesh, w.sparks.mesh, w.skids.mesh);
    const L = w.sky.L, e = L.sky * 0.55 + (L.dark ? 0 : L.power * 0.16); w.smoke.lit.value.setRGB(...L.sun.map((c) => (0.5 + c * 0.5) * e));
    if (T.style.winter) { w.weather = new Weather("snow"); S.add(w.weather.mesh); w.skids.m.uniforms.col.value.setRGB(0.09, 0.1, 0.12); }
    if (gfx.q.cube) w.mirror = new Mirror(gfx, gfx.q.cube);
    gfx.exposure = L.exposure; w.exposure = L.exposure; w.dark = !!L.dark;
    // Dip beams for whoever's driving, when it's dark.
    const b = (w.beam = new THREE.SpotLight(0xfff0d8, 0, 130, 0.62, 0.75, 1.25)); S.add(b, b.target);
    S.traverse((o) => { if (o.isMesh && !o.matrixAutoUpdate) o.updateMatrix(); });
    return w;
  }

  // Shadows and detail follow the car; focus is where it is, dir where it's going.
  update(dt, cam, focus, dir, speed = 0) {
    clock.value += dt; this.t = (this.t || 0) + 1;
    const g = this.gfx, l = this.sky.light, s = this.sky.sun;
    const R = 75, tx = (2 * R) / g.q.shadow, ahead = 22;
    const cx = focus.x + dir.x * ahead, cz = focus.z + dir.z * ahead;
    // Move the shadow in whole texels so edges don't crawl.
    const m = (this.sm ||= new THREE.Matrix4()), inv = (this.smi ||= new THREE.Matrix4()); if (!this.smOk) { m.lookAt(s, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)); inv.copy(m).invert(); this.smOk = true; }
    const p = (this.sp ||= new THREE.Vector3()).set(cx, focus.y, cz).applyMatrix4(inv); p.x = Math.round(p.x / tx) * tx; p.y = Math.round(p.y / tx) * tx; p.applyMatrix4(m);
    l.target.position.copy(p); l.position.copy(p).addScaledVector(s, 330); l.target.updateMatrixWorld();
    this.sky.dome.position.set(0, 0, 0);
    if (this.t % 6 === 1) { const k = cam.fov / 60; this.land.group.userData.update(cam.position, k); this.plants.userData.update(cam.position, k); }
    this.grass?.userData.update(focus);
    this.weather?.update(cam.position);
    if (this.sea) this.sea.position.set(Math.round(cam.position.x / 100) * 100, 0, Math.round(cam.position.z / 100) * 100);
    this.smoke.update(dt); this.sparks.update(dt);
  }

  reflect(pos, hide, faces) {
    if (!this.mirror) return;
    if (this.grass) this.grass.visible = false;
    this.mirror.update(this.scene, pos, hide, faces);
    if (this.grass) this.grass.visible = true;
  }

  render(cam) { this.gfx.render(this.scene, cam); this.skids.flush(); }

  close() { this.mirror?.dispose(); this.sky.env.dispose(); dispose(this.scene); this.scene.clear(); mirror.on.value = 0; }
}
