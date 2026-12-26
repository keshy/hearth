// Dev-only: every ball-led move on its own, scrubbed or in slow motion (not linked from the app).

import { Engine } from "../game/core/Engine.js";
import { THREE, V, v3, Q, Color, Mathf } from "../game/core/Unity.js";
import { DefaultContent } from "../sim/data/DefaultContent.js";
import { Footwork, ShotType } from "../sim/model/Enums.js";
import { Rig, Anim } from "../game/characters/Rig.js";
import { DIVE_FROM, bowlerRun, planBowl, planDive, planShot, planTake, shotStyle, throwBody } from "../game/characters/Moves.js";
import { mix } from "../game/characters/BodySolver.js";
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
const player = (i) => roster.players.get(team.squadPlayerIds[i]);

// The pitch, with the batter's crease at z = 0 and the bowler at -z.
const pitch = new THREE.Group();
Engine.world.add(pitch);
part("Pitch", PrimitiveType.Quad, pitch, v3(0, 0, -9), v3(3.05, 24, 1), Mats.lit(new Color(0.78, 0.7, 0.5), 0.05), flatQ).castShadow = false;
part("Crease", PrimitiveType.Quad, pitch, v3(0, 0.004, 0), v3(3.05, 0.05, 1), Mats.lit(Color.white, 0.1), flatQ).castShadow = false;
const stumps = new THREE.Group();
pitch.add(stumps);
for (const x of [-0.1, 0, 0.1]) part("Stump", PrimitiveType.Cylinder, stumps, v3(x, 0.355, 1.22), v3(0.036, 0.355, 0.036), Mats.lit(new Color(0.9, 0.78, 0.5), 0.3));
const batter = Rig.create("Batter", Kit.forPlayer(player(2), team, false, Headwear.Helmet, true, false), Engine.world);
const fielder = Rig.create("Fielder", Kit.forPlayer(player(8), team, false, Headwear.Cap, false, false), Engine.world);
const ball = part("Ball", PrimitiveType.Sphere, Engine.world, V.zero, V.mul(V.one, 0.072), Mats.lit(new Color(0.75, 0.08, 0.08), 0.6));

/** Typical contacts from simulated matches: off-side offset and height of the ball, direction, loft. */
const SHOTS = {
  StraightDrive: [0.05, 0.41, 0, -1], OffDrive: [0.21, 0.41, 24, -1], CoverDrive: [0.29, 0.47, 38, -1], SquareDrive: [0.35, 0.34, 85, 0],
  OnDrive: [-0.08, 0.38, -23, -1], Flick: [-0.08, 0.39, -40, -1], Glance: [-0.08, 0.55, -122, -2], ForwardDefence: [0.11, 0.42, 0, -6], BackDefence: [0.04, 0.72, -6, -8],
  SquareCut: [0.4, 0.8, 100, -2], LateCut: [0.34, 0.7, 130, -2], UpperCut: [0.53, 1.2, 117, 31], Steer: [0.29, 0.72, 160, -2], Pull: [-0.12, 0.95, -88, 5], Hook: [-0.11, 1.45, -116, 22],
  Sweep: [0.06, 0.34, -100, 0], SlogSweep: [0, 0.36, -45, 30], ReverseSweep: [0.4, 0.36, 120, -1], Paddle: [-0.15, 0.32, -135, 10], Ramp: [0.1, 0.8, 165, 30],
  Slog: [-0.03, 0.35, -35, 33], InsideOut: [0.03, 0.36, 32, 26], SwitchHit: [0.2, 0.36, 90, 25], Helicopter: [0.03, 0.12, -29, 28],
};
const BACK = new Set(["BackDefence", "SquareCut", "LateCut", "UpperCut", "Steer", "Pull", "Hook", "Ramp", "Helicopter"]);
const FIELD = {
  "Bowl fast": { bowl: 1 }, "Bowl spin": { bowl: 1, spin: true },
  "Pick up": { take: v3(0.05, 0.04, 0.42), vel: v3(0, 0, -9), thrown: true }, "Take at waist": { take: v3(0.2, 0.95, 0.45), vel: v3(0, 0, -20) },
  "High catch": { take: v3(0.1, 1.95, 0.3), vel: v3(0, -18, -6) }, "Leaping catch": { take: v3(-0.3, 2.5, 0.2), vel: v3(0, -3, -20) }, "Low catch": { take: v3(-0.5, 0.25, 0.4), vel: v3(0, -3, -25) },
  "Dive right": { dive: v3(1.7, 0.3, 0.4) }, "Dive left": { dive: v3(-1.7, 0.8, 0.3) }, "Dive forward": { dive: v3(0.3, 0.12, 1.75) },
  "Throw": { thrown: true }, "Run": { run: 6.5 }, "Jog": { run: 3 }, "Walk": { run: 1.2 },
};
const Views = {
  Side: { from: v3(-7.6, 1.5, -0.4), at: v3(0, 0.9, -0.3), fov: 24 },
  Front: { from: v3(-0.6, 1.6, -8), at: v3(0, 0.9, 0), fov: 24 },
  Behind: { from: v3(1.2, 1.9, 8), at: v3(0, 0.9, -0.3), fov: 24 },
};
const Speeds = { Slow: 0.15, Half: 0.5, Full: 1, Pause: 0 };
const state = { t: -0.9, speed: 0.15, move: "CoverDrive", view: "Side", left: false, foot: null, contact: null };

let play, rig, hit;
function setup() {
  const sx = state.left ? -1 : 1, shot = SHOTS[state.move], f = FIELD[state.move];
  batter.root.visible = !!shot;
  fielder.root.visible = !shot;
  pitch.visible = !!shot || !!f.bowl;
  stumps.visible = !!shot;
  rig = shot ? batter : fielder;
  rig.root.scale.x = shot ? sx : 1;
  if (shot) {
    const c = state.contact;
    const [x, y, dir, el] = c ? [c.x, c.y, c.dir, c.el] : shot;
    const foot = state.foot ?? (BACK.has(state.move) ? Footwork.Back : Footwork.Front);
    const style = shotStyle(ShotType[state.move], foot, el > 15);
    hit = v3(-x * sx, y, style.foot === "back" ? 0.45 : style.foot === "advance" ? -1.6 : -0.55);
    const th = dir * Mathf.Deg2Rad, e = el * Mathf.Deg2Rad;
    const out = v3(-Math.sin(th) * sx * Math.cos(e), Math.sin(e), -Math.cos(th) * Math.cos(e));
    rig.place(v3(0.32 * sx, 0, 0.3), v3(-sx, 0, 0));
    const plan = planShot(rig, { contact: hit, out, batSpeed: c?.bat ?? 22, swing: style.defend ? 0.16 : 0.2, style });
    state.plan = plan;
    play = (t) => {
      const p = shotBall(t, out);
      ball.position.copy(p);
      rig.play(Anim.Swing, () => plan(t, p), plan, 0);
    };
  } else if (f.bowl) {
    rig.wearHat(false);
    const m = state.left ? -1 : 1, spin = !!f.spin;
    hit = v3(-0.22 * m, spin ? 1.95 : 2.2, 0.35);
    const plan = planBowl(rig, { release: hit, creaseZ: 0, left: state.left, spin });
    const run = bowlerRun(0, spin ? 1 : 1.6, spin ? 4.2 : 7.2, spin);
    rig.place(v3(-0.47 * m, 0, run(-0.9)), V.forward);
    play = (t) => {
      rig.root.position.z = run(t);
      rig.play(Anim.Bowl, () => plan(t, rig.gait()), plan, 0);
      ball.position.copy(t < 0 ? rig.palm(state.left) : V.add(hit, V.mul(v3(0.01, -0.08, 1), t * (spin ? 22 : 38))));
    };
  } else {
    rig.wearHat(true);
    rig.place(V.zero, V.back);
    hit = f.take ? v3(-f.take.x, f.take.y, -f.take.z) : f.dive ? v3(-f.dive.x, f.dive.y, -f.dive.z) : V.zero;
    const vel = f.vel ? v3(-f.vel.x, f.vel.y, -f.vel.z) : v3(4, 0, 12);
    const plan = f.take ? planTake(rig, { ball: hit, vel }) : f.dive ? planDive(rig, { ball: hit }) : null;
    play = (t) => {
      if (f.run) {
        rig.root.position.z = -t * f.run;
        rig.root.position.x = 0;
        rig.idle();
      } else if (plan) rig.play(Anim.Gather, () => (f.thrown && t > 0 ? mix(plan(t), throwBody(t - 0.35), Mathf.smoothStep(0, 1, t / 0.14)) : plan(t)), plan, 0);
      else rig.play(Anim.Throw, () => throwBody(t), throwBody, 0);
      const free = f.thrown ? (f.take ? 0.35 : 0) : 9;
      if (f.take || f.dive ? t < 0 : false) ball.position.copy(V.add(hit, V.mul(vel, t)));
      else if (t > free) ball.position.copy(V.add(state.hand ?? V.zero, V.mul(v3(0, 0.1, -1), (t - free) * 30)));
      else ball.position.copy(state.hand = rig.palm());
    };
  }
  const view = Views[state.view], narrow = innerWidth < innerHeight;
  Engine.placeCamera(view.from, view.at, narrow ? view.fov * 2.4 : view.fov);
}

function shotBall(t, out) {
  if (t >= 0) return V.add(hit, V.mul(out, t * 26));
  const tb = -0.1, bounce = v3(hit.x * 0.75, 0.036, hit.z - 2.6);
  if (t > tb) {
    const k = (t - tb) / -tb, p = V.lerp(bounce, hit, k);
    p.y = Mathf.lerp(0.036, hit.y, 1 - (1 - k) * (1 - k));
    return p;
  }
  const k = Mathf.clamp01((t + 0.62) / (tb + 0.62)), p = V.lerp(v3(-0.5, 2.1, -18.2), bounce, k);
  p.y = 2.1 - 2.064 * (0.45 * k + 0.55 * k * k);
  return p;
}

/** Shows a moment and reports how well the body fits: { handErr, footErr, pulled }. */
function pose(t, dt = 1e-4) {
  play(t);
  rig.update(dt);
  if (FIELD[state.move]) play(t);                            // the ball in the hand as it is now
  return rig._fit;
}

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
const pick = document.getElementById("move");
for (const n of [...Object.keys(SHOTS), ...Object.keys(FIELD)]) pick.append(new Option(n.replace(/([a-z])([A-Z])/g, "$1 $2"), n));
pick.addEventListener("change", () => { state.move = pick.value; setup(); });
pick.value = state.move;
buttons("speed", Object.keys(Speeds), (n) => state.speed === Speeds[n], (n) => { state.speed = Speeds[n]; });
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
  pose(state.t, dt);
});

window.lab = { state, setup, paint, pose, V, SHOTS, FIELD, batter, fielder, ball, get rig() { return rig; }, get hit() { return hit; } };
