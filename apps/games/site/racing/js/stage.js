// The race as you see and hear it: cars on the road, the camera, smoke and
// sparks, engines around you.

import * as THREE from "three";
import { World } from "./gfx/world.js";
import { CarView, carGeo } from "./gfx/carview.js";
import { Cockpit } from "./gfx/cockpit.js";
import { dispose, drawn, mat } from "./gfx/gfx.js";
import { loadTrack } from "./core/track.js";
import { CAR } from "./core/cars.js";
import { PANEL } from "./core/physics.js";
import { LIGHT } from "./core/places.js";
import { slipOf } from "./core/race.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const VIEWS = ["chase", "far", "cockpit", "bonnet", "bumper"];
const DUST = { grass: 0x6d6a48, dirt: 0x9a8466, gravel: 0x9c9182, forest: 0x5e5138, rock: 0x8f877c, snow: 0xeef3fa };
const TINT = { kolli: 0x8a4a2e, jais: 0xc4a47c, bigsur: 0xa08a66 };

let glow = null;
const glowTex = () => glow || (glow = drawn(64, 64, (c) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "#fff"); g.addColorStop(0.18, "rgba(255,255,255,.6)"); g.addColorStop(0.5, "rgba(255,255,255,.12)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 64, 64); }), (glow.userData.keep = true), glow);

function timingLine(track, s, checked) {
  const halfWidth = track.at(s).half - 0.25;
  const columns = 24, positions = [], colours = [];
  for (let row = 0; row < 2; row++) for (let col = 0; col < columns; col++) {
    const z = s + (row - 1) * 0.22, x = -halfWidth + col * (2 * halfWidth / columns);
    const a = track.at(z, x), b = track.at(z, x + 2 * halfWidth / columns);
    const c = track.at(z + 0.22, x), d = track.at(z + 0.22, x + 2 * halfWidth / columns);
    const colour = new THREE.Color(checked && (row + col) % 2 ? 0x252b34 : 0xf5f4ea);
    for (const p of [a, b, c, c, b, d]) { positions.push(p.x, p.y + 0.035, p.z); colours.push(colour.r, colour.g, colour.b); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  return new THREE.Mesh(geometry, mat(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })));
}

export class Stage {
  constructor(gfx, sound, input) { this.gfx = gfx; this.sound = sound; this.input = input; this.view = "chase"; this.views = new Map(); this.cam = gfx.cam; this.shake = 0; this.v3 = Array.from({ length: 8 }, () => new THREE.Vector3()); this.qa = new THREE.Quaternion(); this.fps = 60; this.slow = 0; }

  async load(id, say = () => {}, onBytes, strip = null) {
    if (this.world && this.T.id === id && this.T.strip === strip && this.quality === this.gfx.quality) { this.wipe(); return this.T; }
    this.close();
    say("Surveying the road"); this.T = await loadTrack(id, "./tracks/", onBytes, strip);
    this.world = await World.make(this.gfx, this.T, "./", say); this.quality = this.gfx.quality;
    if (id === "kolli") this.T.wet = { mu: 0.86, drag: 0, bump: 0, dust: 0, wet: 1 };
    this.place = { sea: this.T.sea, winter: this.T.style.winter, wet: id === "kolli", life: { nordschleife: "day", kolli: "day", stelvio: "day", haruna: "night" }[id] };
    return this.T;
  }

  geo(ids) { return Promise.all([...new Set(ids)].map(async (i) => [i, await carGeo(i)])).then(Object.fromEntries); }

  // The cars for a race: yours in full detail, the rest full when close by.
  async enter(race, say = () => {}) {
    this.wipe(); this.race = race; this.cut = true; const S = this.world.scene, low = this.gfx.quality === "low";
    say("Rolling out the cars");
    await Promise.all(race.all.map(async (e) => {
      const v = new CarView(CAR[e.car], await carGeo(e.car), e.paint || undefined, { damage: true }); this.views.set(e.id, v); v.head = []; v.tail = [];
      const mine = e === race.me; if (mine) await v.load(false); else { await v.load(true); if (!low && this.gfx.quality !== "medium") await v.load(false); v.show("lo"); }
      const g = v.geo, w = (g.hi[0] - g.lo[0]) / 2 - 0.3;
      for (const [arr, z, c] of [[v.head, g.hi[2] + 0.04, 0xcfe0ff], [v.tail, g.lo[2] - 0.04, 0xff1a0c]]) for (const x of [-w, w]) { const s = new THREE.Sprite(mat(new THREE.SpriteMaterial({ map: glowTex(), color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }), null, "glow")); s.position.set(x, g.hi[1] * 0.5, z); s.visible = false; s.renderOrder = 7; v.g.add(s); arr.push(s); }
      v.spin = [0, 0, 0, 0]; S.add(v.g);
    }));
    const me = this.views.get(race.me?.id); if (me) this.mount(me);
    if (race.strip) {
      this.stripMarks = new THREE.Group();
      this.stripMarks.add(timingLine(this.T, race.strip.start, false), timingLine(this.T, race.strip.start + race.total, true));
      S.add(this.stripMarks);
    }
    this.setLights(this.world.dark);
    this.sound.start(this.place);
    this.gfx.fade = 1;
  }

  // Where a camera on the bonnet would sit: rest it on the bodywork.
  mount(v) {
    v.g.updateMatrixWorld(true); const g = v.geo, z = lerp(g.hi[2], 0, 0.42), r = new THREE.Raycaster(new THREE.Vector3(0, 6, z).applyMatrix4(v.g.matrixWorld), new THREE.Vector3(0, -1, 0).transformDirection(v.g.matrixWorld), 0, 8);
    const h = r.intersectObject(v.set.root, true)[0]; const y = h ? 6 - h.distance : g.hi[1] * 0.65; this.bonnet = [0, Math.min(y + 0.24, g.hi[1] * 1.05), z]; this.bumper = [0, 0.52, g.hi[2] + 0.12];
  }

  setLights(on) { this.lights = on; const m = this.race?.me; if (m) m.c.lamp = on ? 1 : 0; for (const e of this.race?.all || []) if (e.kind === "bot") e.c.lamp = this.world.dark ? 1 : 0; }

  wipe() {
    this.cockpit?.dispose(); this.cockpit = null;
    if (this.stripMarks) { this.stripMarks.removeFromParent(); dispose(this.stripMarks); this.stripMarks = null; }
    for (const v of this.views.values()) v.dispose();
    this.views.clear(); this.ghostV?.dispose(); this.ghostV = null; this.race = null; this.sound.stop();
    if (this.world) { this.world.beam.intensity = 0; this.world.skids.last.clear(); }
  }
  close() { this.wipe(); this.world?.close(); this.world = null; }

  async ghost(g) { // a see-through car
    this.ghostV?.dispose(); this.ghostV = null; if (!g) return;
    const race = this.race;
    const v = new CarView(CAR[g.car], await carGeo(g.car), "#8fd8ff"); await v.load(true); v.blob.visible = false;
    if (this.race !== race) { v.dispose(); return; }
    for (const m of v.sets.lo.mats.values()) { m.transparent = true; m.opacity = 0.2; m.depthWrite = false; if (m.emissive) { m.emissive.set(0x2a6a90); m.emissiveIntensity = 0.5; } } v.set.root.traverse((o) => { o.castShadow = false; });
    this.world.scene.add(v.g); this.ghostV = v; v.o = { p: [0, 0, 0], q: [0, 0, 0, 1], steer: 0 };
  }

  cycle() { this.view = VIEWS[(VIEWS.indexOf(this.view) + 1) % VIEWS.length]; this.cut = true; return this.view; }

  // How things look dt after the last frame. watch: who the camera follows.
  frame(dt, { watch = this.race.me, tv = false, paused = false, orbit = null } = {}) {
    const R = this.race, W = this.world, T = this.T, g = this.gfx, [o, F, L, U] = this.v3, near = this.cam.position, X = R.acc;
    if (!R) return;
    for (const e of R.all) {
      const v = this.views.get(e.id), c = e.c; if (!v) continue; v.g.visible = !e.off; if (e.off) continue;
      const p = c.origin(v.o3 ||= [0, 0, 0]), k = c.remote ? 0 : X; v.g.position.set(p[0] + c.v[0] * k, p[1] + c.v[1] * k, p[2] + c.v[2] * k); v.g.quaternion.set(c.q[0], c.q[1], c.q[2], c.q[3]);
      const d = v.g.position.distanceTo(near); v.d = d; if (e !== R.me && v.sets.hi) { const w = v.which === "hi" ? (d < 17 ? "hi" : "lo") : d < 13 ? "hi" : "lo"; if (w !== v.which) v.show(w); }
      v.setDamage(c.damage);
      if (!paused) for (let i = 0; i < 4; i++) v.spin[i] += (c.wh[i].om || 0) * dt;
      v.pose(c.steer * 1.0, v.spin, (v.lift ||= [0, 0, 0, 0], c.wh.forEach((w, i) => { v.lift[i] = clamp(w.c || 0, -0.09, 0.06); }), v.lift));
      const assisted = e === R.me && R.assistBrake > 0.05;
      const br = c.in.brake > 0.05 || assisted || c.frozen ? 1 : 0, bm = c.lamp ? 1 : 0; v.lamps(br, bm);
      const fx = c.m[2], fz = c.m[8], dx = near.x - p[0], dz = near.z - p[2], face = (dx * fx + dz * fz) / Math.max(1, Math.hypot(dx, dz));
      const frontGlow = 1 - 0.85 * c.damage[PANEL.front], rearGlow = 1 - 0.85 * c.damage[PANEL.rear];
      for (const s of v.head) { s.visible = bm && face > 0.1 && (e !== R.me || tv); s.scale.setScalar((0.5 + d * 0.022) * clamp(face, 0, 1) * (W.dark ? 1.4 : 0.7)); s.material.opacity = (W.dark ? 0.9 : 0.5) * frontGlow; }
      for (const s of v.tail) { s.visible = (br || (bm && W.dark)) && face < -0.1; s.scale.setScalar((br ? 0.75 : 0.42) + d * (br ? 0.013 : 0.008)); s.material.opacity = (W.dark ? 0.75 : 0.32) * (br ? 1 : 0.5) * rearGlow; }
      v.blob.visible = c.wh.some((w) => w.on); if (e.ghost > 0 && e !== R.me) v.g.visible = Math.sin(R.now * 34) > -0.2;
      if (!paused) this.effects(e, c, d, dt);
    }
    this.clear(R);
    const e = watch || R.all[0], c = e.c, v = this.views.get(e.id); o.copy(v.g.position); F.set(c.m[2], c.m[5], c.m[8]); L.set(c.m[0], c.m[3], c.m[6]); U.set(c.m[1], c.m[4], c.m[7]);
    const cockpit = this.view === "cockpit" && e === R.me && !orbit && !tv && !this.input?.back;
    this.inCockpit = cockpit;
    if (cockpit && !this.cockpit) { this.cockpit = new Cockpit(v); v.g.add(this.cockpit.root); }
    if (this.ghostV) { const G = this.ghostV; if (R.ghost && R.phase === "go") { const live = R.ghost.at(R.t - (R.me.lapT || 0), G.o); G.g.visible = live && Math.hypot(G.o.p[0] - o.x, G.o.p[2] - o.z) > 2.5; G.g.position.set(...G.o.p); G.g.quaternion.set(...G.o.q); G.pose(G.o.steer, v.spin); } else G.g.visible = false; }
    if (orbit) this.orbit(orbit, o, v); else if (tv) this.tv(dt, c, o, F); else this.follow(dt, c, o, F, L, U, v, cockpit);
    this.cam.updateMatrixWorld();
    // Your dipped beams really light the road.
    const B = W.beam, on = c.lamp && (W.dark || (c.loc.flag & 2)); B.intensity += ((on ? (W.dark ? 1150 : 200) : 0) - B.intensity) * 0.2; if (B.intensity > 0.5) { B.position.copy(o).addScaledVector(F, v.geo.hi[2] - 0.25).addScaledVector(U, 0.72); B.target.position.copy(o).addScaledVector(F, 34).addScaledVector(U, -0.4); B.target.updateMatrixWorld(); }
    const inside = cockpit || (!tv && !orbit && (this.view === "bonnet" || this.view === "bumper")), sp = c.speed;
    g.blur = paused || orbit ? 0 : clamp((sp - 22) / 75, 0, 1) * (inside ? 0.085 : 0.06) * (this.motion ?? 1); g.sat = 1.06;
    // Your eyes adjust in the tunnel.
    const tun = c.loc.flag & 2 && T.tunnels.some(([a, b]) => c.loc.i >= a && c.loc.i <= b && (b - a) * T.ds > 60); g.exposure += (W.exposure * (tun ? 1.9 : 1) - g.exposure) * (1 - Math.exp(-dt * 2.2));
    W.update(paused ? 0 : dt, this.cam, o, F, sp);
    if (W.mirror) W.reflect(U.multiplyScalar(0.75).add(o), [v.g, W.smoke.mesh, W.sparks.mesh], this.cut ? 6 : g.q.rate);
    const vel = tv || orbit ? [0, 0, 0] : c.v; this.cam.matrixWorld.extractBasis(this.v3[4], this.v3[5], this.v3[6]);
    const ears = { p: this.cam.position.toArray(), r: this.v3[4].toArray(), v: vel };
    if (!paused) this.sound.update(dt, ears, R.all.filter((q) => !q.off).map((q) => ({ id: q.id, c: q.c, spec: q.c.S, mine: q === e && !tv })), this.view);
    if (cockpit) {
      this.cockpit.update(dt, c, this.input?.set.units === "mph");
      // The road view uses the fitted cabin in place of the tinted exterior shell.
      const exterior = v.set.root;
      exterior.visible = false;
      this.cockpit.root.visible = true;
      try { W.render(this.cam); } finally {
        this.cockpit.root.visible = false;
        exterior.visible = true;
      }
    } else W.render(this.cam);
    this.cut = false;
    this.adapt(dt);
  }

  // Keep it smooth: soften the picture before dropping frames.
  adapt(dt) {
    if (dt > 0.2) return; this.fps += (1 / Math.max(0.004, dt) - this.fps) * 0.03; this.slow += dt; if (this.slow < 1.5) return; const s = this.gfx.scale;
    if (this.fps < 50 && s > 0.55) { this.gfx.setScale(Math.max(0.55, s - 0.1)); this.slow = 0; } else if (this.fps > 58 && s < 1) { if (this.slow > 8) { this.gfx.setScale(Math.min(1, s + 0.05)); this.slow = 0; } }
  }

  follow(dt, c, o, F, L, U, v, cockpit) {
    const cam = this.cam, sp = c.speed, [, , , , , , A, B] = this.v3, back = this.input?.back ? -1 : 1, t = (this.clock = (this.clock || 0) + dt), G = v.geo;
    const rough = clamp(sp / 90, 0, 1) ** 2 * 0.012 + (c.wh.some((w) => w.on && w.surf?.bump) ? clamp(sp / 30, 0, 1) * 0.02 : 0); this.shake *= Math.exp(-dt * 5); const amp = (rough + this.shake * 0.12) * (this.motion ?? 1), nx = (Math.sin(t * 41) + Math.sin(t * 67.3)) * amp, ny = (Math.sin(t * 53.7) + Math.sin(t * 38.1)) * amp;
    if (cockpit) {
      const eye = this.cockpit.eye;
      cam.position.copy(o).addScaledVector(L, eye.x + nx * 0.35).addScaledVector(U, eye.y + ny * 0.35).addScaledVector(F, eye.z);
      A.copy(cam.position).addScaledVector(F, 24).addScaledVector(U, -1.9);
      cam.up.copy(U).lerp(B.set(0, 1, 0), 0.21).normalize();
      cam.lookAt(A);
      cam.fov = 60 + clamp(1 - cam.aspect, 0, 0.6) * 17;
      cam.updateProjectionMatrix(); this.yaw = undefined; return;
    }
    if (this.view === "bonnet" || this.view === "bumper") {
      const m = this.view === "bonnet" ? this.bonnet : this.bumper; cam.position.copy(o).addScaledVector(L, m[0]).addScaledVector(U, m[1]).addScaledVector(F, back > 0 ? m[2] : G.lo[2] - 0.2); A.copy(cam.position).addScaledVector(F, 20 * back).addScaledVector(U, -0.35 + ny * 6).addScaledVector(L, nx * 6 + (c.steer || 0) * 1.6 * back);
      cam.up.copy(U).lerp(B.set(0, 1, 0), 0.35).normalize(); cam.lookAt(A); cam.fov = this.fov = 66 + clamp(sp / 90, 0, 1) * 15; cam.updateProjectionMatrix(); this.yaw = undefined; return;
    }
    const far = this.view === "far", length = G.hi[2] - G.lo[2];
    const heading = Math.atan2(F.x, F.z), travel = sp > 4 && c.vf > 0 ? Math.atan2(c.v[0], c.v[2]) : heading;
    const want = heading + clamp(wrap(travel - heading), -0.5, 0.5) * 0.24;
    const slope = clamp(F.y, -0.35, 0.35);
    if (this.yaw === undefined || this.cut) { this.yaw = want; this.pit = slope; this.gy = 0; }
    this.yaw += wrap(want - this.yaw) * (1 - Math.exp(-dt * 4.5));
    this.pit = lerp(this.pit, slope, 1 - Math.exp(-dt * 3.2));
    const distance = far ? Math.max(11.2, length * 1.65 + 3.6) : Math.max(8.5, length * 1.35 + 2.7);
    const height = (far ? 4.1 : 2.95) * lerp(1, G.hi[1] / 1.3, 0.35);
    const yaw = this.yaw + (back < 0 ? Math.PI : 0), dx = Math.sin(yaw), dz = Math.cos(yaw);
    const flat = distance * Math.sqrt(1 - this.pit ** 2), pitch = this.pit * back;
    cam.position.set(o.x - dx * flat + nx * dz * 0.5, o.y - pitch * distance + height + ny * 0.5, o.z - dz * flat - nx * dx * 0.5);
    const l = this.T.locate(cam.position.x, cam.position.z, c.loc.i ?? -1, this.cl ||= {});
    let floor = Math.abs(l.lat) < l.half + 1.5 && Math.abs(o.y - l.y) < 4 ? l.y : this.T.ground(cam.position.x, cam.position.z);
    if (l.flag & 1 && o.y > l.y - 2) floor = Math.min(floor, l.y);
    this.gy = Math.max(floor + 0.75 - cam.position.y, this.gy * Math.exp(-dt * 5.5));
    cam.position.y += this.gy;
    if (l.flag & 2 && Math.abs(l.lat) < l.half + 2) cam.position.y = Math.min(cam.position.y, l.y + 4.6);
    const ahead = far ? 6 : 5;
    const lead = this.input?.fullAssist && back > 0 && c.vf > 3 ? clamp(wrap(want - this.yaw) * 0.5 + c.w[1] * 0.10, -0.2, 0.2) : 0;
    A.set(o.x + Math.sin(yaw + lead) * ahead, o.y + 1.05 + pitch * ahead, o.z + Math.cos(yaw + lead) * ahead);
    cam.up.set(0, 1, 0);
    cam.lookAt(A);
    const f = (far ? 57 : 58) + clamp(sp / 88, 0, 1) * 5;
    this.fov = this.cut ? f : lerp(this.fov ?? f, f, 1 - Math.exp(-dt * 3));
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
  }

  // Trackside cameras, one after another, zooming to keep the car in shot.
  tv(dt, c, o, F) {
    const T = this.T, cam = this.cam, t = (this.tvc ||= {}); t.age = (t.age || 0) + dt; const far = t.p ? t.p.distanceTo(o) : 1e9;
    if (!t.p || far > 150 || this.cut || t.age > 9 || (t.passed && far > 65)) {
      t.age = 0; t.passed = false; t.n = (t.n || 0) + 1; const s = (c.loc.s ?? 0) + 24 + Math.min(70, c.speed * 1.7), side = t.n % 2 ? 1 : -1, r = T.at(s), off = r.half + [2.4, 1.6, 4.5][t.n % 3], h = [0.7, 3.4, 1.7][t.n % 3]; let x = r.x - r.tz * off * side, z = r.z + r.tx * off * side, y = r.y - r.bank * off * side + h; if (!(T.flag[r.i] & 1)) y = Math.max(y, T.ground(x, z) + 0.7);
      if (t.n % 4 === 3) { x = o.x + F.x * 7 + F.z * 2.6; z = o.z + F.z * 7 - F.x * 2.6; y = o.y + 0.75; } t.p = new THREE.Vector3(x, y, z); t.look = o.clone(); t.fov = 40; t.d = 1e9;
    }
    if (far > (t.d ?? 0) + 0.4) t.passed = true; t.d = far; cam.position.copy(t.p); t.look.lerp(o, 1 - Math.exp(-dt * 11)); const A = this.v3[6].copy(t.look); A.y += 0.55; cam.up.set(0, 1, 0); cam.lookAt(A); t.fov = lerp(t.fov, clamp(560 / Math.max(9, far), 13, 52), 1 - Math.exp(-dt * 3)); cam.fov = t.fov; cam.updateProjectionMatrix();
  }

  orbit(q, o, v) { const cam = this.cam, y = Math.max(0.25, Math.sin(q.pitch) * q.dist + 0.5); cam.position.set(o.x + Math.sin(q.yaw) * Math.cos(q.pitch) * q.dist, o.y + y, o.z + Math.cos(q.yaw) * Math.cos(q.pitch) * q.dist); cam.position.y = Math.max(cam.position.y, this.T.ground(cam.position.x, cam.position.z) + 0.3); cam.up.set(0, 1, 0); cam.lookAt(o.x, o.y + v.geo.hi[1] * 0.42, o.z); cam.fov = 38; cam.updateProjectionMatrix(); }

  // A car that ends up around the camera would fill the picture: don't draw it.
  clear(R) {
    const C = this.cam.position; for (const e of R.all) { const v = this.views.get(e.id); if (!v || e === R.me || e.off) continue; const m = e.c.m, p = v.g.position, x = C.x - p.x, y = C.y - p.y, z = C.z - p.z, g = v.geo, lx = x * m[0] + y * m[3] + z * m[6], ly = x * m[1] + y * m[4] + z * m[7], lz = x * m[2] + y * m[5] + z * m[8]; if (Math.abs(lx) < g.hi[0] + 0.5 && lz > g.lo[2] - 0.4 && lz < g.hi[2] + 0.9 && ly > -0.2 && ly < g.hi[1] + 0.75) v.g.visible = false; }
  }

  effects(e, c, d, dt) {
    const W = this.world, S = W.smoke, sp = c.speed, rate = e === this.race.me ? 1 : d < 90 ? 0.5 : 0, mine = e === this.race.me;
    if (d < 130) for (let i = 0; i < 4; i++) {
      const w = c.wh[i], key = e.i * 4 + i; if (!w.on || !w.surf) { W.skids.mark(key, 0, 0, 0, 0, 0, 0, 0); continue; }
      const hard = w.surf.dust === 0 && !(w.surf.drag > 0.3), sl = w.slip || 0, x = w.x, z = w.z, y = w.y;
      const mk = hard ? clamp((sl - 0.04) * 1.1, 0, 0.72) * (w.surf.wet ? 0.3 : 1) : W.weather && sp > 1 ? 0.75 : 0;
      W.skids.mark(key, x, y, z, c.speed > 1 ? c.v[0] / sp : c.m[2], c.speed > 1 ? c.v[2] / sp : c.m[8], hard ? 0.11 : 0.13, mk);
      if (!rate) continue; const p = (k) => Math.random() < k * dt * rate;
      if (hard && sl > 0.22 && !w.surf.wet && p(60 * sl)) S.puff(x, y + 0.12, z, c.v[0] * 0.25 + (Math.random() - 0.5), 0.6 + Math.random() * 0.6, c.v[2] * 0.25 + (Math.random() - 0.5), 1.3 + Math.random() * 1.3, 0.5, 3.4, 0xdadde2, clamp(sl * 0.24, 0, 0.24));
      if (w.surf.wet && sp > 11 && p(30 * clamp(sp / 45, 0, 1))) S.puff(x, y + 0.15, z, c.v[0] * 0.45, 1 + sp * 0.02, c.v[2] * 0.45, 0.7 + Math.random() * 0.4, 0.4, 2.2, 0xc4ccd2, 0.10);
      if (w.surf.dust && sp > 3 && p(42 * w.surf.dust * clamp((sp + sl * 9) / 26, 0, 1))) { const n = Object.keys(DUST).find((k) => W.T.style && w.surf === this.surf(k)), col = n === "snow" ? DUST.snow : TINT[this.T.id] || DUST[n] || 0x9a8a70; S.puff(x, y + 0.15, z, c.v[0] * 0.35 + (Math.random() - 0.5) * 1.6, 0.8 + Math.random() * 1.4, c.v[2] * 0.35 + (Math.random() - 0.5) * 1.6, n === "snow" ? 1.1 : 1.6 + Math.random() * 1.5, 0.45, n === "snow" ? 2.6 : 4, col, n === "snow" ? 0.34 : 0.2); }
      if (w.surf.drag > 0.3 && sp > 2 && p(40)) S.puff(x, y + 0.4, z, c.v[0] * 0.3 + (Math.random() - 0.5) * 3, 2 + Math.random() * 3, c.v[2] * 0.3 + (Math.random() - 0.5) * 3, 0.7, 0.4, 1.8, 0xe4eef4, 0.4);
    }
    if ((c.scrape || 0) > 0.3 && sp > 7 && d < 80 && Math.random() < 0.5) { const s = (c.side?.[1] !== false && (c.loc.lat || 0) > 0 ? 1 : -1), r = c.S.halfW; W.sparks.burst(c.p[0] - c.loc.tz * s * r, c.p[1] - 0.05, c.p[2] + c.loc.tx * s * r, c.v[0], 1, c.v[2], 2); }
    for (const h of c.hits) {
      const [st, x, y, z, kind] = h, near = clamp(1.4 / (1 + d / 14), 0, 1); if (d < 90) { if (kind === "rail" || kind === "car" || kind === "wall" || kind === "scrape") W.sparks.burst(x, y, z, c.v[0], 1.5, c.v[2], Math.round(4 + st * 34)); if (st > 0.2) for (let i = 0; i < 3 + st * 7; i++) S.puff(x, y, z, (Math.random() - 0.5) * 4, 1 + Math.random() * 2, (Math.random() - 0.5) * 4, 1.2, 0.4, 2, kind === "tree" ? 0x5a4a30 : 0x9a948a, 0.24); }
      if (d < 100) { const r = this.cam.matrixWorld.elements, pan = d < 2 ? 0 : clamp(((x - this.cam.position.x) * r[0] + (z - this.cam.position.z) * r[2]) / Math.max(4, d), -0.8, 0.8); this.sound.hit(st, kind, pan, mine ? 1 : near); }
      if (mine) { this.shake = Math.min(1.6, this.shake + st * 1.5); this.input?.rumble(st, 120 + st * 260); }
    }
    c.hits.length = 0;
    if (c.shifted) { if (mine) { this.sound.play("shift", c.S.tier === "Hypercar" || c.S.tier === "Supercar" ? 0.34 : 0.2, 0.9 + Math.random() * 0.2); if (c.shifted > 0 && c.S.snd.rasp > 0.6 && c.in.gas > 0.7 && c.S.kw > 300) this.sound.play("thump", 0.2, 1.7); } c.shifted = 0; }
  }
  surf(k) { return (this.SF ||= this.T.constructor.SURF)[k]; }
}
export { LIGHT, slipOf };
