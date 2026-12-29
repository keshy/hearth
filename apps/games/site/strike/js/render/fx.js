// Everything that flashes, flies or lingers: tracers, muzzle flashes, bullet
// holes and dust, blood, grenades in the air, explosions, smoke clouds, the
// planted bomb and the guns lying on the ground.

import * as THREE from "three";
import { gunModel } from "./guns.js";
import { WEAPONS } from "../data/weapons.js";

function softTexture(inner = "rgba(255,255,255,1)", outer = "rgba(255,255,255,0)", size = 64) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

function smokeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  for (let i = 0; i < 40; i++) {
    const x = 64 + (Math.random() - 0.5) * 50, y = 64 + (Math.random() - 0.5) * 50, r = 18 + Math.random() * 30;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, "rgba(255,255,255,0.22)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

function holeTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grd.addColorStop(0, "rgba(10,8,6,1)");
  grd.addColorStop(0.35, "rgba(30,26,22,0.9)");
  grd.addColorStop(1, "rgba(60,55,50,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

export class Effects {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.group = new THREE.Group();
    scene.add(this.group);
    this.soft = softTexture();
    this.smokeTex = smokeTexture();
    this.parts = [];
    this.tracers = [];
    this.holes = [];
    this.holeMat = new THREE.MeshBasicMaterial({ map: holeTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    this.holeGeo = new THREE.PlaneGeometry(0.07, 0.07);
    this.tracerMat = new THREE.MeshBasicMaterial({ color: "#ffe9b0", transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    this.tracerGeo = new THREE.BoxGeometry(0.012, 0.012, 1);
    this.tracerGeo.translate(0, 0, -0.5);
    this.flashLight = new THREE.PointLight("#ffb860", 0, 9, 1.8);
    this.boomLight = new THREE.PointLight("#ff9a40", 0, 40, 1.5);
    this.group.add(this.flashLight, this.boomLight);
    this.smokes = new Map();
    this.drops = new Map();
    this.nades = new Map();
    this.bomb = null;
    this.shake = 0;
  }

  sprite(tex, color, blend = THREE.NormalBlending) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: blend, fog: true }));
    this.group.add(s);
    return s;
  }

  // particle: one puff that grows, drifts and fades.
  particle(pos, o) {
    const s = this.sprite(o.tex || this.soft, o.color || "#ffffff", o.add ? THREE.AdditiveBlending : THREE.NormalBlending);
    s.position.set(...pos);
    s.scale.setScalar(o.size || 0.2);
    s.material.rotation = Math.random() * 6.28;
    this.parts.push({ s, vel: o.vel || [0, 0, 0], life: o.life || 0.5, age: 0, grow: o.grow || 1, size: o.size || 0.2, alpha: o.alpha ?? 1, gravity: o.gravity || 0 });
  }

  muzzle(pos, silenced) {
    if (silenced) return;
    this.particle(pos, { color: "#ffcf80", add: true, size: 0.35, life: 0.05, grow: 1.5 });
    this.flashLight.position.set(...pos);
    this.flashLight.intensity = 6;
  }

  tracer(from, to) {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const len = a.distanceTo(b);
    if (len < 1.5) return;
    const m = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
    m.position.copy(a);
    m.lookAt(b);
    m.scale.set(1, 1, len);
    this.group.add(m);
    this.tracers.push({ m, life: 0.06 });
  }

  impact(from, to, what) {
    const end = new THREE.Vector3(...to);
    if (what === "p" || what === "hs" || what === "h") {
      for (let i = 0; i < (what === "hs" ? 7 : 4); i++)
        this.particle(to, { color: "#6a0a0a", size: 0.08, life: 0.3, grow: 2.2, vel: [(Math.random() - 0.5) * 1.5, Math.random() * 1.2, (Math.random() - 0.5) * 1.5], gravity: 5, alpha: 0.9 });
      return;
    }
    if (what !== "w") return;
    const d = end.clone().sub(new THREE.Vector3(...from)).normalize();
    const hit = this.world.ray(from, [d.x, d.y, d.z], end.distanceTo(new THREE.Vector3(...from)) + 0.2);
    const n = hit?.normal ? new THREE.Vector3(...hit.normal) : d.clone().negate();
    const hole = new THREE.Mesh(this.holeGeo, this.holeMat);
    hole.position.copy(end).addScaledVector(n, 0.005);
    hole.lookAt(end.clone().add(n));
    hole.rotation.z = Math.random() * 6;
    this.group.add(hole);
    this.holes.push(hole);
    if (this.holes.length > 250) this.group.remove(this.holes.shift());
    for (let i = 0; i < 3; i++)
      this.particle(end.toArray(), { color: "#b8ab95", size: 0.1, life: 0.6, grow: 4, alpha: 0.6, vel: [n.x * 0.8 + (Math.random() - 0.5) * 0.4, n.y * 0.8 + Math.random() * 0.4, n.z * 0.8 + (Math.random() - 0.5) * 0.4], gravity: 1 });
    this.particle(end.toArray(), { color: "#ffd890", add: true, size: 0.06, life: 0.05 });
  }

  boom(pos, kind, near) {
    if (kind === "he" || kind === "c4") {
      const big = kind === "c4" ? 3.5 : 1;
      this.particle(pos, { color: "#ffd8a0", add: true, size: 2.5 * big, life: 0.25, grow: 2 });
      for (let i = 0; i < 14 * big; i++)
        this.particle([pos[0], pos[1] + 0.3, pos[2]], { color: "#ff8a30", add: true, size: 0.8 * big, life: 0.45 + Math.random() * 0.3, grow: 2.2, vel: [(Math.random() - 0.5) * 7 * big, Math.random() * 5 * big, (Math.random() - 0.5) * 7 * big], gravity: 2 });
      for (let i = 0; i < 10 * big; i++)
        this.particle([pos[0], pos[1] + 0.5, pos[2]], { tex: this.smokeTex, color: "#3a3632", size: 1.2 * big, life: 2.5 + Math.random() * 1.5, grow: 2.5, alpha: 0.75, vel: [(Math.random() - 0.5) * 2 * big, 1 + Math.random() * 1.5 * big, (Math.random() - 0.5) * 2 * big] });
      this.boomLight.position.set(pos[0], pos[1] + 1, pos[2]);
      this.boomLight.intensity = 80 * big;
      this.boomLight.distance = 18 * big;
      this.shake = Math.max(this.shake, Math.max(0, 1 - near / (14 * big)) * (kind === "c4" ? 1.4 : 0.7));
    } else if (kind === "flash") {
      this.particle(pos, { color: "#ffffff", add: true, size: 3, life: 0.15, grow: 1.5 });
      this.boomLight.position.set(...pos);
      this.boomLight.color.set("#ffffff");
      this.boomLight.intensity = 120;
      this.boomLight.distance = 25;
      setTimeout(() => this.boomLight.color.set("#ff9a40"), 200);
    }
  }

  // sync brings the lasting things (smokes, drops, grenades, bomb) in line
  // with a snapshot.
  sync(snap, time) {
    const seen = new Set();
    for (const s of snap.S || []) {
      seen.add(s.id);
      let c = this.smokes.get(s.id);
      if (!c) {
        c = { puffs: [], pos: s.pos };
        for (let i = 0; i < 46; i++) {
          const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 3.6, h = Math.random() * 3.2;
          const sp = this.sprite(this.smokeTex, i % 3 ? "#bdbdbd" : "#a8a8a8");
          sp.userData.off = [Math.cos(a) * r, h + 0.6, Math.sin(a) * r];
          sp.userData.size = 3.2 + Math.random() * 2;
          sp.material.rotation = Math.random() * 6;
          c.puffs.push(sp);
        }
        this.smokes.set(s.id, c);
      }
      const grow = Math.min(1, s.age / 1.2);
      const fade = Math.min(1, s.left / 2.5);
      c.puffs.forEach((sp, i) => {
        const o = sp.userData.off;
        sp.position.set(s.pos[0] + o[0] * grow, s.pos[1] + o[1] * (0.4 + 0.6 * grow), s.pos[2] + o[2] * grow);
        sp.scale.setScalar(sp.userData.size * (0.3 + 0.7 * grow));
        sp.material.opacity = 0.92 * fade;
        sp.material.rotation += 0.0006 * (i % 2 ? 1 : -1);
      });
    }
    for (const [id, c] of this.smokes) if (!seen.has(id)) { c.puffs.forEach((p) => this.group.remove(p)); this.smokes.delete(id); }

    const dseen = new Set();
    for (const d of snap.D || []) {
      dseen.add(d.id);
      let m = this.drops.get(d.id);
      if (!m) {
        m = d.i === "defuser" ? this.kit() : gunModel(d.i, WEAPONS[d.i]?.model);
        m.rotation.set(0, (d.id * 1.37) % 6.28, Math.PI / 2);
        if (d.i === "c4" || d.i === "defuser" || WEAPONS[d.i]?.kind === "grenade") m.rotation.z = 0;
        this.group.add(m);
        this.drops.set(d.id, m);
      }
      m.position.set(d.pos[0], d.pos[1] + 0.04, d.pos[2]);
      if (!d.r) m.rotation.y += 0.2;
    }
    for (const [id, m] of this.drops) if (!dseen.has(id)) { this.group.remove(m); this.drops.delete(id); }

    const nseen = new Set();
    for (const n of snap.N || []) {
      nseen.add(n.id);
      let m = this.nades.get(n.id);
      if (!m) {
        m = gunModel(n.k, WEAPONS[n.k]?.model);
        this.group.add(m);
        this.nades.set(n.id, m);
      }
      m.userData.target = n.pos;
      if (!m.userData.placed) { m.position.set(...n.pos); m.userData.placed = true; }
    }
    for (const [id, m] of this.nades) if (!nseen.has(id)) { this.group.remove(m); this.nades.delete(id); }

    const b = snap.B;
    if (b && (b.st === "planted" || b.st === "defused")) {
      if (!this.bomb) {
        this.bomb = gunModel("c4", "c4");
        this.bomb.scale.setScalar(1.6);
        this.bombLight = new THREE.PointLight("#ff2020", 0, 4, 2);
        this.bomb.add(this.bombLight);
        this.bombLight.position.set(0.05, 0.1, -0.03);
        this.group.add(this.bomb);
      }
      this.bomb.position.set(b.pos[0], b.pos[1] + 0.04, b.pos[2]);
      this.bombInfo = { left: b.left, defused: b.st === "defused" };
    } else if (this.bomb) {
      this.group.remove(this.bomb);
      this.bomb = null;
    }
  }

  kit() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.14), new THREE.MeshStandardMaterial({ color: "#2b3a4a", roughness: 0.6 }));
    g.add(m);
    return g;
  }

  update(dt) {
    for (const p of this.parts) {
      p.age += dt;
      const k = p.age / p.life;
      p.vel[1] -= p.gravity * dt;
      p.s.position.x += p.vel[0] * dt;
      p.s.position.y += p.vel[1] * dt;
      p.s.position.z += p.vel[2] * dt;
      p.s.scale.setScalar(p.size * (1 + (p.grow - 1) * k));
      p.s.material.opacity = p.alpha * (1 - k);
    }
    this.parts = this.parts.filter((p) => {
      if (p.age < p.life) return true;
      this.group.remove(p.s);
      p.s.material.dispose();
      return false;
    });
    for (const t of this.tracers) {
      t.life -= dt;
      t.m.material.opacity = Math.max(0, t.life / 0.06) * 0.8;
    }
    this.tracers = this.tracers.filter((t) => {
      if (t.life > 0) return true;
      this.group.remove(t.m);
      t.m.material.dispose();
      return false;
    });
    this.flashLight.intensity = Math.max(0, this.flashLight.intensity - dt * 120);
    this.boomLight.intensity = Math.max(0, this.boomLight.intensity - dt * this.boomLight.intensity * 6 - dt * 10);
    this.shake = Math.max(0, this.shake - dt * 1.5);
    for (const m of this.nades.values()) {
      const t = m.userData.target;
      if (t) m.position.lerp(new THREE.Vector3(...t), Math.min(1, dt * 20));
      m.rotation.x += dt * 8;
    }
    if (this.bomb && this.bombInfo) {
      const left = this.bombInfo.left ?? 40;
      const rate = left > 20 ? 1 : left > 10 ? 2 : left > 5 ? 4 : 8;
      const on = !this.bombInfo.defused && (performance.now() / 1000 * rate) % 1 < 0.25;
      this.bombLight.intensity = on ? 3 : 0;
      const led = this.bomb.userData.led;
      if (led) led.material.color.set(on ? "#ff2020" : "#300000");
    }
  }

  clearRound() {
    for (const h of this.holes) this.group.remove(h);
    this.holes = [];
  }

  dispose() {
    this.scene.remove(this.group);
  }
}
