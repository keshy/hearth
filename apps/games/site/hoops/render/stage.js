// Runs one game on screen: steps the simulation, draws it, moves the camera and shows replays.
import * as THREE from "../vendor/three.module.js";
import { loadBody } from "./body.js";
import { loadMotion } from "./motion.js";
import { Figure } from "./players.js";
import { Arena } from "./arena.js";
import { STEP } from "../sim/game.js";
import { COURT } from "../sim/court.js";

export const QUALITY = {
  low: { ratio: 1, crowd: 0.28, mirror: 0, court: 2048, shadow: 1024, detail: 1, msaa: true },
  medium: { ratio: 1.5, crowd: 0.55, mirror: 768, court: 2048, shadow: 2048, detail: 1, msaa: true },
  high: { ratio: 2, crowd: 1, mirror: 1536, court: 4096, shadow: 4096, detail: 0, msaa: true },
};
export const PLAYER_MARK_COLORS = ["#ffe16b", "#79edff"];

/** A sensible starting point for this device; the frame rate then adjusts the sharpness. */
export function guessQuality() {
  const small = Math.min(screen.width, screen.height) < 600, tv = /TV|Tizen|Web0S|BRAVIA|AFT|CrKey/i.test(navigator.userAgent), touch = matchMedia("(pointer: coarse)").matches;
  if (tv || (navigator.hardwareConcurrency ?? 4) <= 4) return "low";
  return small || touch ? "medium" : "high";
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = (k, dt) => 1 - Math.exp(-k * dt);
const SPAN = 150, RATE = 1 / 30;                  // five seconds of replay

export class Stage {
  constructor(canvas, quality = "auto") {
    this.level = quality === "auto" ? guessQuality() : quality; this.auto = quality === "auto"; this.q = QUALITY[this.level];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.q.msaa, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05; this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.3, 120); this.eye = new THREE.Vector3(0, 8, 20); this.aim = new THREE.Vector3(0, 1, 0);
    this.focus = new THREE.Vector3(0, 1, 0); this.view = "auto"; this.ratio = Math.min(devicePixelRatio, this.q.ratio); this.slow = 0; this.left = 0; this.way = 1; this.shakes = 0;
    this.resize(); this.watch = () => this.resize(); addEventListener("resize", this.watch);
  }

  static async assets() { const body = await loadBody(); return { body, motion: await loadMotion(body) }; }

  resize() {
    const w = innerWidth, h = innerHeight; this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.tall = w / h < 0.85; this.camera.updateProjectionMatrix();
  }

  open(assets, game) {
    this.close();
    this.assets = assets; this.game = game; this.scene = new THREE.Scene(); this.scene.background = new THREE.Color("#07080c"); this.scene.fog = new THREE.Fog("#07080c", 24, 58);
    this.arena = new Arena(this.renderer, game.teams, this.q); this.scene.add(this.arena.group); this.scene.environment = this.arena.env; this.scene.environmentIntensity = 0.55;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(COURT.ballRadius, 32, 20), new THREE.MeshStandardMaterial({ map: drawBall(), roughness: 0.62, bumpMap: pebble(), bumpScale: 0.6 })); this.ball.castShadow = true; this.scene.add(this.ball);
    this.figures = game.players.map((p) => this.figure(p));
    this.rings = PLAYER_MARK_COLORS.map(playerRing);
    this.hint = passRing();
    this.scene.add(...this.rings, this.hint);
    this.tape = []; this.tapeAt = 0; this.replay = null; this.left = 0; this.way = game.side(game.possession); this.spin = new THREE.Vector3(1, 0, 0);
    this.renderer.compile(this.scene, this.camera);
  }

  figure(p) { const f = new Figure(this.assets, p, this.game.teams[p.team], p.team === 1, this.q.detail); this.scene.add(f.group); return f; }

  close() {
    if (!this.scene) return;
    this.figures.forEach((f) => f.dispose());
    this.scene.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); } });
    this.arena.floor.target?.dispose(); this.arena.env.dispose(); for (const t of this.game.teams) delete t.kitCache;
    this.scene = null;
  }

  dispose() { this.close(); removeEventListener("resize", this.watch); this.renderer.dispose(); }

  /** Moves the game on by real time dt and draws it. inputs() is read every step; on(event) hears everything. */
  frame(dt, { paused, inputs, on }) {
    if (!this.scene) return;
    this.sharpness(dt); dt = Math.min(dt, 0.05);
    const g = this.game;
    if (this.replay) { this.playTape(dt); return this.draw(); }
    if (!paused) {
      const pace = this.slow > 0 ? 0.35 : 1; this.slow -= dt; this.left += dt * pace;
      let steps = 0;
      while (this.left >= STEP && steps++ < 4) {
        this.left -= STEP; g.step(inputs());
        for (const e of g.drain()) { this.arena.on(e, g); this.react(e); on(e); }
        g.players.forEach((p, i) => { if (this.figures[i].member !== p.member) { this.figures[i].dispose(); this.figures[i] = this.figure(p); } });
      }
      if (steps >= 4) this.left = 0;
      const moved = dt * pace; this.focus.lerp(this.ballAt(), ease(12, dt)); this.turnBall(moved);
      if (g.practice) this.figures.forEach((f, i) => { f.group.visible = i === g.control[0]; });
      const look = this.ball.position; g.players.forEach((p, i) => this.figures[i].update(p, { game: g, dt: moved, focus: look }));
      this.arena.update(moved, g, this.focus); this.record(moved);
      if (this.pending && g.time > this.pending.at) { const kind = this.pending; this.pending = null; if (this.tape.length > 60) this.startReplay(kind); }
    }
    this.marks(); this.shoot(dt); this.draw();
  }

  ballAt() { const b = this.game.ball.p; return new THREE.Vector3(b.x, b.y, b.z); }

  turnBall(dt) {
    const b = this.game.ball, at = this.ballAt(), was = this.ball.position.clone(), far = at.distanceTo(was);
    this.ball.position.lerp(at, far > 2 || !b.holder ? 1 : ease(38, dt));
    if (b.state === "shot") this.ball.rotateOnWorldAxis(this.spin.set(-b.v.z, 0, b.v.x).normalize(), dt * 11); else if (far > 0.001) this.ball.rotateOnWorldAxis(this.spin.set(at.z - was.z, 0, was.x - at.x).normalize(), Math.min(0.5, far * 4));
  }

  react(e) {
    if (e.type === "score" && e.kind === "dunk") { this.shakes = 0.5; this.pending = { at: this.game.time + 0.75, side: this.game.side(e.team) }; }
    if (e.type === "score" && e.late) this.pending = { at: this.game.time + 0.9, side: this.game.side(e.team) };
    if (e.type === "block" && e.player.data.block > 80) this.shakes = 0.25;
  }

  // ---- Camera -----------------------------------------------------------------------------------------

  shoot(dt) {
    const g = this.game, b = this.focus, c = this.camera, behind = this.view === "behind" || (this.view === "auto" && this.tall), want = new THREE.Vector3(), aim = new THREE.Vector3();
    if (g.phase === "free" || g.phase === "between") {
      const s = g.side(g.free.shooter.team); want.set(s * 3.6, 3.7, this.tall ? 1.2 : 2.8); aim.set(s * 11.2, 2.2, 0); c.fov += ((this.tall ? 58 : 34) - c.fov) * ease(4, dt);
    } else if (behind) {
      // Behind the attack, looking at its basket: up the screen is always toward the rim.
      this.way += (g.side(g.possession) - this.way) * ease(2.6, dt);
      const x = clamp(b.x, -10, 10), w = this.way, s = Math.sign(w) || 1, back = 8.6 + Math.abs(b.z) * 0.35; want.set(x - w * back, 5.6 + (1 - Math.abs(w)) * 3, b.z * 0.7);
      // Turn to fit both the ball and the basket, and if they won't fit, keep the ball.
      const deep = back + 3.4, half = deep * Math.tan(c.fov * Math.PI / 360) * c.aspect, across = (px, pz) => want.z + (pz - want.z) * deep / Math.max(4, (px - want.x) * s), ball = across(b.x, b.z);
      aim.set(x + w * 3.4, 1.1, THREE.MathUtils.lerp(b.z * 0.72, clamp((ball + across(s * COURT.rimX, 0)) / 2, ball - half * 0.68, ball + half * 0.68), clamp(Math.abs(w) * 2 - 1, 0, 1))); c.fov += ((this.tall ? 60 : 44) - c.fov) * ease(4, dt);
    } else {
      // With thumbs on the glass, the ball stays near the middle, clear of the buttons.
      const most = this.thumbs ? 13 : 9.6, x = clamp(b.x, -most, most), wide = clamp(1.9 / c.aspect, 0.85, 1.5); want.set(x * 0.80, 7.0, 17.6); aim.set(x * (this.thumbs ? 1 : 0.93), 0.95, this.thumbs ? clamp(b.z, -7, 7) * 0.6 : clamp(b.z, -4, 4) * 0.22); c.fov += (29 * wide - c.fov) * ease(4, dt);
    }
    const k = this.cut ? 1 : ease(behind ? 4 : 3.2, dt); this.cut = false;
    this.eye.lerp(want, k); this.aim.lerp(aim, k); this.shakes *= Math.exp(-dt * 6);
    c.position.copy(this.eye); c.position.y += Math.sin(performance.now() * 0.05) * this.shakes * 0.09; c.lookAt(this.aim); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }

  /** Turns a stick or arrow direction on screen into one on the court. */
  toCourt(x, y) {
    const f = new THREE.Vector3().subVectors(this.aim, this.eye).setY(0).normalize();
    return { x: f.x * y - f.z * x, z: f.z * y + f.x * x };
  }

  /** Where a point on the court appears on screen, in CSS pixels. */
  toScreen(x, y, z) { const v = new THREE.Vector3(x, y, z).project(this.camera); return { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight, seen: v.z > -1 && v.z < 1 }; }

  marks() {
    const g = this.game;
    this.rings.forEach((ring, slot) => {
      const team = g.humans[slot];
      ring.visible = !this.replay && team !== undefined && g.phase !== "final" && g.phase !== "break";
      if (ring.visible) {
        const f = this.figures[g.control[team]];
        ring.position.set(f.at.x, 0, f.at.z);
      }
    });
    const h = g.holder;
    const direction = h && g.last?.[h.team];
    const target = h && g.isHuman(h) && !g.practice && !this.replay && ["live", "inbound"].includes(g.phase)
      ? g.passTarget(h, direction?.x, direction?.z) : null;
    this.hint.visible = !!target;
    if (target) {
      const f = this.figures[target.id];
      this.hint.position.set(f.at.x, 0, f.at.z);
    }
  }

  // ---- Replay ------------------------------------------------------------------------------------------

  record(dt) {
    this.tapeAt += dt; if (this.tapeAt < RATE) return; this.tapeAt %= RATE;
    const shot = this.tape.length >= SPAN ? this.tape.shift() : { ball: new THREE.Vector3(), figures: this.figures.map(() => ({ q: new Float32Array(26 * 4), hips: new THREE.Vector3(), at: new THREE.Vector3(), turn: 0 })) };
    shot.ball.copy(this.ball.position);
    this.figures.forEach((f, i) => { const o = shot.figures[i]; let k = 0; for (const n in f.bones) { f.bones[n].quaternion.toArray(o.q, k); k += 4; } o.hips.copy(f.bones.hips.position); o.at.copy(f.group.position); o.turn = f.group.rotation.y; });
    this.tape.push(shot);
  }

  startReplay({ side }) { this.replay = { at: Math.max(0, this.tape.length - 64), side, eye: null }; this.onReplay?.(true); }
  skipReplay() { if (this.replay) { this.replay = null; this.cut = true; this.onReplay?.(false); } }

  playTape(dt) {
    const r = this.replay; r.at += (dt / RATE) * (r.at > this.tape.length - 48 ? 0.38 : 0.8);
    if (r.at >= this.tape.length - 2) return this.skipReplay();
    const i = Math.floor(r.at), t = r.at - i, a = this.tape[i], b = this.tape[i + 1], q = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    this.ball.position.lerpVectors(a.ball, b.ball, t);
    this.figures.forEach((f, n) => { const x = a.figures[n], y = b.figures[n]; let k = 0; for (const bone in f.bones) { f.bones[bone].quaternion.copy(q.fromArray(x.q, k)).slerp(q2.fromArray(y.q, k), t); k += 4; } f.bones.hips.position.lerpVectors(x.hips, y.hips, t); f.group.position.lerpVectors(x.at, y.at, t); f.group.rotation.y = x.turn + Math.atan2(Math.sin(y.turn - x.turn), Math.cos(y.turn - x.turn)) * t; });
    this.arena.update(dt * 0.4, this.game, this.ball.position); this.rings.forEach((m) => { m.visible = false; }); this.hint.visible = false;
    // A courtside camera near the basket, low down.
    const c = this.camera; c.position.set(r.side * 8.9, 1.7, 5.2); r.eye ??= this.ball.position.clone(); r.eye.lerp(this.ball.position, ease(7, dt)); c.lookAt(r.eye.x, Math.max(1.5, r.eye.y * 0.8), r.eye.z); c.fov = this.tall ? 62 : 42; c.updateProjectionMatrix(); c.updateMatrixWorld();
  }

  draw() { this.arena.reflect(this.renderer, this.scene, this.camera); this.renderer.render(this.scene, this.camera); }

  /** Trades sharpness for smoothness when frames run late, and back again when there's room. */
  sharpness(dt) {
    if (dt > 0.2 || document.hidden) return;
    this.pace = (this.pace ?? 1 / 60) * 0.96 + dt * 0.04; this.held = (this.held ?? 0) + dt;
    if (this.held < 1.6) return; this.held = 0;
    const most = Math.min(devicePixelRatio, this.q.ratio), was = this.ratio;
    if (this.pace > 1 / 48) this.ratio = Math.max(0.6, this.ratio * 0.86); else if (this.pace < 1 / 57 && this.ratio < most) this.ratio = Math.min(most, this.ratio * 1.08);
    if (Math.abs(this.ratio - was) > 0.01) this.resize();
    if (this.ratio <= 0.66 && this.arena.floor.on && this.auto) { this.arena.floor.on = false; }
  }
}

function ringPart(color, inner, outer, level, start = 0, arc = Math.PI * 2) {
  const part = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 48, 1, start, arc),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
  part.rotation.x = -Math.PI / 2;
  part.position.y = 0.012 + level * 0.004;
  part.renderOrder = 2 + level;
  return part;
}

function playerRing(color) {
  const ring = new THREE.Group();
  ring.add(ringPart("#090c12", 0.38, 0.80, 0), ringPart("#ffffff", 0.43, 0.75, 1), ringPart(color, 0.47, 0.71, 2));
  ring.visible = false;
  return ring;
}

function passRing() {
  const ring = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const start = i * Math.PI / 2;
    ring.add(ringPart("#090c12", 0.30, 0.49, 0, start, 0.95), ringPart("#ffffff", 0.34, 0.45, 1, start, 0.95));
  }
  ring.visible = false;
  return ring;
}

function drawBall() {
  const c = Object.assign(document.createElement("canvas"), { width: 1024, height: 512 }), g = c.getContext("2d"); g.fillStyle = "#c4602a"; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = "#1c120d"; g.lineWidth = 7; const curve = (f) => { g.beginPath(); for (let i = 0; i <= 64; i++) g.lineTo((i / 64) * 1024, f(i / 64)); g.stroke(); };
  curve(() => 256); for (const x of [0, 512, 1024]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 512); g.stroke(); }
  for (const s of [1, -1]) curve((t) => 256 + s * (70 + 95 * Math.abs(Math.cos(t * 2 * Math.PI))));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function pebble() { const c = Object.assign(document.createElement("canvas"), { width: 256, height: 256 }), g = c.getContext("2d"); g.fillStyle = "#555"; g.fillRect(0, 0, 256, 256); g.fillStyle = "#aaa"; for (let y = 0; y < 256; y += 5) for (let x = (y % 2) * 3; x < 256; x += 5) { g.beginPath(); g.arc(x, y, 1.7, 0, 7); g.fill(); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 3); return t; }
