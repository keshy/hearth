// The 3D view: the map, everyone in it, effects, and your own hands, drawn
// from wherever your eyes are (or, once you're dead, over a teammate's
// shoulder).

import * as THREE from "three";
import { Map3D } from "./world3d.js";
import { Person, loadPeople, loadCivilians } from "./people.js";
import { Effects } from "./fx.js";
import { ViewModel } from "./viewmodel.js";
import { eyeHeight } from "../sim/world.js";
import { Game } from "../sim/game.js";
import { WEAPONS } from "../data/weapons.js";
import { activeId } from "../net/session.js";
import { LITE } from "./lite.js";

const FOV = 74; // vertical; CS's 90 horizontal at 4:3

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    const r = new THREE.WebGLRenderer({ canvas, antialias: !LITE, powerPreference: "high-performance" });
    this.sharp = this.sharpest = Math.min(devicePixelRatio, LITE ? 1.4 : 1.5);
    r.setPixelRatio(this.sharp);
    this.slow = 0;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.autoClear = false;
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 600);
    this.scene.add(this.camera);
    this.vm = new ViewModel(r);
    this.people = new Map();
    this.hostages = new Map();
    this.resize();
    window.addEventListener("resize", () => this.resize());
  }

  // pace drops the resolution when frames come too slowly, and brings it back
  // when there's time to spare. If a drop didn't speed anything up, drawing
  // isn't what's slow, so the sharper picture comes back for a while.
  // ms: how long the last frame took to come.
  pace(ms) {
    if (!LITE || !ms || ms > 250) return;
    this.slow = this.slow ? this.slow + (ms - this.slow) * 0.03 : ms;
    const now = performance.now();
    if (now < (this.paceAt ||= now + 4000)) return;
    this.paceAt = now + 2500;
    const was = this.dropped;
    this.dropped = null;
    if (was && this.slow > was.slow * 0.93) {
      this.paceAt = now + 30000;
      return this.setSharp(was.sharp);
    }
    if (this.slow > 26 && this.sharp > 0.7) {
      this.dropped = { sharp: this.sharp, slow: this.slow };
      this.setSharp(Math.max(0.7, this.sharp * 0.82));
    } else if (this.slow < 17.5 && this.sharp < this.sharpest) this.setSharp(Math.min(this.sharpest, this.sharp * 1.08));
  }

  setSharp(v) {
    this.sharp = v;
    this.renderer.setPixelRatio(v);
    this.resize();
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // load builds a match's map. looks: { ct: {uniform, gear}, t: {...} }
  async load(world, theme, looks) {
    this.unload();
    await Promise.all([loadPeople(), loadCivilians(world.map.people || [])]);
    this.world = world;
    this.looks = looks;
    this.map = new Map3D(this.renderer, this.scene, world, theme);
    this.fx = new Effects(this.scene, world);
    this.renderer.compile(this.scene, this.camera);
  }

  unload() {
    this.map?.dispose();
    this.fx?.dispose();
    for (const p of this.people.values()) p.dispose();
    for (const h of this.hostages.values()) h.dispose();
    this.people.clear();
    this.hostages.clear();
    this.map = null;
  }

  // inSight: could any of someone standing at pos be on screen, or near
  // enough to cast a shadow onto it?
  inSight(pos) {
    const c = this.camera.position;
    if (Math.hypot(pos[0] - c.x, pos[2] - c.z) < 18) return true;
    this.ball ||= new THREE.Sphere(new THREE.Vector3(), 2.2);
    this.ball.center.set(pos[0], pos[1] + 0.9, pos[2]);
    return this.frustum.intersectsSphere(this.ball);
  }

  person(p) {
    let a = this.people.get(p.id);
    if (a && a.side !== p.s) { a.dispose(); a = null; this.people.delete(p.id); }
    if (!a) {
      const look = p.s === "ct" ? { ...this.looks.ct, helmet: true } : { ...this.looks.t, helmet: false };
      a = new Person(look, this.world);
      a.side = p.s;
      this.scene.add(a.root);
      this.people.set(p.id, a);
    }
    return a;
  }

  // event reacts to something that happened in the game.
  event(e, me, snap) {
    const fx = this.fx;
    if (!fx) return;
    if (e.t === "shot") {
      const a = this.people.get(e.p);
      const silenced = WEAPONS[e.w]?.silenced;
      if (e.p === me && !this.spectating) {
        this.vm.shot(silenced);
        const muzzle = this.camera.localToWorld(new THREE.Vector3(0.12, -0.08, -0.6)).toArray();
        e.to.forEach((to, i) => { if (Math.random() < 0.5) fx.tracer(muzzle, to); fx.impact(e.from, to, e.hit[i]); });
        if (!silenced) fx.flashLight.position.copy(this.camera.position), (fx.flashLight.intensity = 4);
      } else {
        a?.shot();
        const m = a?.gun?.userData.muzzle ? a.gun.localToWorld(a.gun.userData.muzzle.clone()).toArray() : e.from;
        fx.muzzle(m, silenced);
        e.to.forEach((to, i) => { fx.tracer(m, to); fx.impact(e.from, to, e.hit[i]); });
      }
    } else if (e.t === "kill") {
      const a = this.people.get(e.v);
      a?.die(this.lastHitDir?.[e.v], e.hs);
    } else if (e.t === "hit") {
      (this.lastHitDir ||= {})[e.v] = e.dir;
    } else if (e.t === "reload" && e.p === me) {
      const w = WEAPONS[e.w];
      this.vm.reload(w?.reload || 2.5, w?.shellReload);
    } else if (e.t === "stab" && e.p === me) this.vm.swing(e.heavy);
    else if (e.t === "throw" && e.p === me) this.vm.throwIt();
    else if (e.t === "boom") fx.boom(e.pos, e.kind, this.camera.position.distanceTo(new THREE.Vector3(...e.pos)));
    else if (e.t === "round" && e.phase === "freeze") {
      fx.clearRound();
      for (const a of this.people.values()) a.revive();
      this.lastHitDir = {};
    }
  }

  // frame draws one frame. v: the session's view; look: { yaw, pitch } from
  // your mouse; spec: who you're watching if dead.
  frame(dt, v, me, look, spec) {
    if (!this.map || !v) return;
    const s = v.snap;
    const self = v.self;
    const seen = new Set();
    // Where the camera was a frame ago is near enough for this.
    this.camera.updateMatrixWorld();
    (this.frustum ||= new THREE.Frustum()).setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    for (const p of s.P) {
      if (p.s === "spec") continue;
      seen.add(p.id);
      const a = this.person(p);
      const firstPerson = p.id === me && self?.a;
      const watched = this.spectating && p.id === spec?.id && spec.firstPerson;
      const sight = this.inSight(p.pos);
      a.setVisible(sight && !firstPerson && !watched && (p.a || a.dead));
      if (!p.a && !a.dead) { a.setVisible(false); continue; }
      const id = activeId(p);
      a.update(dt, { pos: p.pos, yaw: p.y, pitch: p.pt, duck: p.d, vel: p.v, weapon: id, reloading: p.rl > 0 }, !sight || firstPerson);
    }
    for (const [id, a] of this.people) if (!seen.has(id)) { a.dispose(); this.people.delete(id); }

    const hseen = new Set();
    for (const h of s.H || []) {
      hseen.add(h.id);
      let a = this.hostages.get(h.id);
      if (!a) {
        const folk = this.world.map.people || [];
        a = new Person({ uniform: "#c9b18a", gear: "#3b2f27", hostage: true, civilian: folk[this.hostages.size % folk.length] }, this.world);
        this.scene.add(a.root);
        this.hostages.set(h.id, a);
      }
      if (!h.a && !a.dead) a.die(null);
      else if (h.a) a.revive();
      a.setVisible(!h.r);
      a.update(dt, { pos: h.pos, yaw: h.y, pitch: 0, free: !!(h.f || h.mv), duck: h.f || h.mv ? 0 : 0.85, vel: h.mv ? [Math.sin(-h.y) * 3, 0, -Math.cos(h.y) * 3] : [0, 0, 0] });
    }
    for (const [id, a] of this.hostages) if (!hseen.has(id)) { a.dispose(); this.hostages.delete(id); }

    this.fx.sync(v.latest, s.time);
    this.fx.update(dt);

    // The camera.
    const cam = this.camera;
    this.spectating = !self?.a;
    let fov = FOV;
    let scoped = false;
    if (!this.spectating) {
      const w = WEAPONS[activeId(self)];
      const punch = w?.kick ? Game.recoilOffset(w, self.rc || 0) : { pitch: 0, yaw: 0 };
      cam.position.set(self.pos[0], self.pos[1] + eyeHeight(self.d), self.pos[2]);
      cam.rotation.set(look.pitch + punch.pitch * 0.5, look.yaw - punch.yaw * 0.5, 0, "YXZ");
      if (self.z && w?.scope) {
        const h = w.scope[self.z - 1];
        fov = (2 * Math.atan(Math.tan((h * Math.PI) / 360) * 0.75) * 180) / Math.PI;
        scoped = w.kind === "sniper";
      }
    } else if (spec?.p) {
      const p = spec.p;
      const eye = [p.pos[0], p.pos[1] + eyeHeight(p.d), p.pos[2]];
      if (spec.firstPerson) {
        cam.position.set(...eye);
        cam.rotation.set(p.pt, p.y, 0, "YXZ");
      } else {
        // Over the shoulder, pulled in if a wall is behind.
        const yaw = spec.yaw ?? p.y, pitch = spec.pitch ?? -0.15;
        const back = [Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
        const hit = this.world.ray(eye, back, 3.2);
        const d = hit ? Math.max(0.3, hit.t - 0.25) : 3;
        cam.position.set(eye[0] + back[0] * d, eye[1] + back[1] * d + 0.2, eye[2] + back[2] * d);
        cam.rotation.set(pitch, yaw, 0, "YXZ");
      }
    } else if (spec?.free) {
      cam.position.set(...spec.free.pos);
      cam.rotation.set(spec.free.pitch, spec.free.yaw, 0, "YXZ");
    }
    if (this.fx.shake > 0) {
      const k = this.fx.shake * 0.03;
      cam.rotation.x += (Math.random() - 0.5) * k;
      cam.rotation.y += (Math.random() - 0.5) * k;
    }
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    this.map.update(dt, cam);
    if (this.scene.environment && !this.vm.scene.environment) {
      this.vm.scene.environment = this.scene.environment;
      this.vm.scene.environmentIntensity = this.scene.environmentIntensity;
    }

    // Your hands and gun.
    const watchedP = this.spectating ? (spec?.firstPerson ? spec.p : null) : self;
    if (watchedP) {
      const side = watchedP.s;
      this.vm.setLook(side === "ct" ? this.looks.ct : this.looks.t);
      this.vm.setWeapon(activeId(watchedP));
      const w = WEAPONS[activeId(watchedP)];
      this.vm.update(dt, { scoped, dead: false, speed: Math.hypot(watchedP.v[0], watchedP.v[2]), onGround: watchedP.g, reloading: watchedP.rl > 0, drawTime: w?.kind === "rifle" ? 0.8 : 0.5, duck: watchedP.d });
    } else this.vm.update(dt, { dead: true, speed: 0 });

    const r = this.renderer;
    r.clear();
    r.render(this.scene, cam);
    if (watchedP && !scoped) this.vm.render(cam);
    return { scoped };
  }

  // screen projects a world point to pixels (null if behind you).
  screen(pos) {
    const v = new THREE.Vector3(...pos).project(this.camera);
    if (v.z > 1) return null;
    return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
  }
}
