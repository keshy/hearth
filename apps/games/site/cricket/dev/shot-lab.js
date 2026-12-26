// Dev-only: the cover drive as the match plays it now, next to one posed from the ball (not linked from the app).

import { Engine } from "../game/core/Engine.js";
import { THREE, V, v3, Q, Color, Mathf } from "../game/core/Unity.js";
import { DefaultContent } from "../sim/data/DefaultContent.js";
import { Rig, ShotAnim } from "../game/characters/Rig.js";
import { planDrive, poseDrive } from "../game/characters/BallLedDrive.js";
import { Kit, Headwear } from "../game/characters/Kit.js";
import { Mats } from "../game/world/Mats.js";
import { MeshUtil, PrimitiveType } from "../game/world/MeshUtil.js";

Engine.init(document.getElementById("stage"));
Engine.scene.background = new THREE.Color("#9cc6e8");
Engine.scene.add(new THREE.HemisphereLight("#dcecff", "#5d7a45", 1.5));
const sun = new THREE.DirectionalLight("#fff3dc", 2.6);
sun.position.set(-5, 9, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
sun.shadow.bias = -0.0005;
Engine.scene.add(sun);

const part = (...a) => MeshUtil.part(...a);
const flatQ = Q.euler(90, 0, 0);
part("Grass", PrimitiveType.Quad, Engine.world, v3(0, -0.01, 0), v3(120, 120, 1), Mats.lit(new Color(0.3, 0.52, 0.22), 0.05), flatQ).castShadow = false;

const roster = DefaultContent.build(), team = roster.internationals[0];
const look = Kit.forPlayer(roster.players.get(team.squadPlayerIds[2]), team, false, Headwear.Helmet, true, false);

// Each side: a strip with stumps, a batter and a ball. The batter's crease is at z = 0, the bowler at -z.
const HOME = v3(0.32, 0, 0.3);
function makeSide(name) {
  const root = new THREE.Group();
  root.name = name;
  Engine.world.add(root);
  part("Pitch", PrimitiveType.Quad, root, v3(0, 0, -9), v3(3.05, 24, 1), Mats.lit(new Color(0.78, 0.7, 0.5), 0.05), flatQ).castShadow = false;
  part("Crease", PrimitiveType.Quad, root, v3(0, 0.004, 0), v3(3.05, 0.05, 1), Mats.lit(Color.white, 0.1), flatQ).castShadow = false;
  for (const x of [-0.1, 0, 0.1]) part("Stump", PrimitiveType.Cylinder, root, v3(x, 0.355, 1.22), v3(0.036, 0.355, 0.036), Mats.lit(new Color(0.9, 0.78, 0.5), 0.3));
  const rig = Rig.create(name, look, root);
  const ball = part("Ball", PrimitiveType.Sphere, root, V.zero, V.mul(V.one, 0.072), Mats.lit(new Color(0.75, 0.08, 0.08), 0.6));
  return { root, rig, ball };
}
const now = makeSide("Now"), led = makeSide("Led");

const Balls = {
  "Good ball": { x: -0.3, y: 0.36, z: -0.55 },
  "Wide": { x: -0.72, y: 0.36, z: -0.6 },
  "Close": { x: -0.02, y: 0.36, z: -0.5 },
  "Fuller": { x: -0.36, y: 0.16, z: -0.85 },
};
const Views = {
  "Front": { from: v3(-1.2, 1.7, -8.2), at: v3(0, 0.85, 0), apart: v3(1.5, 0, 0), fov: 26 },
  "Side": { from: v3(-8.4, 1.5, -0.4), at: v3(0, 0.85, -0.4), apart: v3(0, 0, -1.6), fov: 26 },
  "Match": { from: v3(0, 6.2, -36.8), at: v3(0, 0.9, -3.6), apart: v3(1.8, 0, 0), fov: 13 },
};
const Speeds = { "Slow": 0.15, "Half": 0.5, "Full": 1, "Pause": 0 };
const state = { t: -0.9, speed: 0.15, ball: "Good ball", view: "Side", left: false };

let plan, contact, exit, aimDeg;
function setup() {
  const sx = state.left ? -1 : 1, b = state.custom ?? Balls[state.ball];
  contact = v3(b.x * sx, b.y, b.z);
  aimDeg = b.dir ?? 42;
  const th = aimDeg * Mathf.Deg2Rad, el = (b.el ?? 2) * Mathf.Deg2Rad;
  exit = v3(-Math.sin(th) * sx * Math.cos(el), Math.sin(el), -Math.cos(th) * Math.cos(el));
  const view = Views[state.view];
  const narrow = innerWidth < innerHeight;
  now.root.position.copy(V.mul(view.apart, narrow ? -0.62 : -1));
  led.root.position.copy(V.mul(view.apart, narrow ? 0.62 : 1));
  for (const s of [now, led]) {
    s.rig.root.scale.set(sx, 1, 1);
    s.rig.place(V.add(s.root.position, v3(HOME.x * sx, 0, HOME.z)), v3(-sx, 0, 0));
    if (state.left) s.rig.root.scale.set(-1, 1, 1);
  }
  plan = planDrive(led.rig, { contact: V.add(contact, led.root.position), direction: exit, batSpeed: b.bat ?? 23 });
  Engine.placeCamera(view.from, view.at, narrow ? view.fov * 1.55 : view.fov);
}

function ballAt(t) {
  if (t >= 0) return V.add(contact, V.mul(exit, t * 26));
  const bounce = v3(contact.x * 0.75, 0.036, contact.z - 2.6), release = v3(-0.5, 2.1, -18.2);
  const tb = -0.1, tr = -0.62;
  if (t > tb) {
    const k = (t - tb) / -tb;
    const p = V.lerp(bounce, contact, k);
    p.y = Mathf.lerp(0.036, contact.y, 1 - (1 - k) * (1 - k));
    return p;
  }
  const k = Mathf.clamp01((t - tr) / (tb - tr));
  const p = V.lerp(release, bounce, k);
  p.y = 2.1 - (2.1 - 0.036) * (0.45 * k + 0.55 * k * k);
  return p;
}

/** The match's own driver (MatchController._animateDelivery) for a front-foot drive, copied as it stands. */
function poseNow(t) {
  const sx = state.left ? -1 : 1, crease = 0.12, dur = 0.24, rig = now.rig;
  const pickUp = Mathf.clamp01((t - (crease - 0.62)) / 0.3);
  const progress = (t + dur) / dur;
  const generic = v3(0, 0.4, -0.55);
  const blend = Mathf.smoothStep(0, 1, Mathf.clamp01(progress / 0.35));
  const step = 0.35 * Mathf.clamp01((t - (crease - 0.55)) / 0.35);
  rig.root.position.copy(v3(HOME.x * sx, 0, HOME.z - step));
  if (pickUp <= 0) rig.stance();
  else rig.swing(new ShotAnim({
    progress: progress >= 0 ? Math.min(progress, 1.8) : pickUp - 1, aimDeg, front: true, driven: true,
    contact: V.add(now.root.position, V.lerp(generic, contact, blend)), direction: V.slerp(V.back, exit, blend),
  }));
  rig.poseNow();
}

function pose(t) {
  poseNow(t);
  const p = ballAt(t);
  now.ball.position.copy(p);
  led.ball.position.copy(p);
  return poseDrive(led.rig, plan, t, V.add(p, led.root.position));
}

// Controls.
const slider = document.getElementById("time");
slider.addEventListener("input", () => { state.t = +slider.value; state.speed = 0; paint(); });
const sets = [];
function buttons(id, names, get, set) {
  const el = document.getElementById(id);
  for (const n of names) {
    const b = document.createElement("button");
    b.textContent = n;
    b.addEventListener("click", () => { set(n); setup(); paint(); });
    el.append(b);
    sets.push(() => b.setAttribute("aria-pressed", String(get(n))));
  }
}
const paint = () => sets.forEach((f) => f());
buttons("speed", Object.keys(Speeds), (n) => state.speed === Speeds[n], (n) => { state.speed = Speeds[n]; });
buttons("ball", Object.keys(Balls), (n) => state.ball === n, (n) => { state.ball = n; });
buttons("view", Object.keys(Views), (n) => state.view === n, (n) => { state.view = n; });
buttons("hand", ["Left-hander"], () => state.left, () => { state.left = !state.left; });
window.addEventListener("resize", setup);
setup();
paint();

Engine.onLateUpdate((dt) => {
  if (state.speed > 0) {
    state.t += dt * state.speed;
    if (state.t > 0.9) state.t = -0.9;
    slider.value = state.t;
  }
  pose(state.t);
});

window.lab = { state, setup, paint, pose, now, led, Balls, Views, V, get plan() { return plan; }, get contact() { return contact; }, get exit() { return exit; } };
