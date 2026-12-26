// Dev-only preview of the procedural ground and characters (not linked from the app).
// Builds a stadium from the default roster, places a batter, bowler, keeper, fielders and two
// umpires, loops a delivery (run-up, bowling action, swing) and frames it with the broadcast camera.

import { Engine, Time } from "../game/core/Engine.js";
import { V, v3, Color } from "../game/core/Unity.js";
import { Conv } from "../game/core/Conv.js";
import { Vec3 } from "../sim/core/Vec3.js";
import { Geometry } from "../sim/core/Geometry.js";
import { PitchType, Handedness } from "../sim/model/Enums.js";
import { Roof } from "../sim/model/Stadium.js";
import { PitchConditions } from "../sim/physics/PitchConditions.js";
import { DefaultContent } from "../sim/data/DefaultContent.js";
import { FieldPresets } from "../sim/fielding/FieldSetting.js";
import { StadiumBuilder } from "../game/world/StadiumBuilder.js";
import { Rig, UmpireSignal, Anim } from "../game/characters/Rig.js";
import { bowlerRun, planBowl, planShot } from "../game/characters/Moves.js";
import { Kit, Headwear, Competition } from "../game/characters/Kit.js";

const q = new URLSearchParams(location.search);
const night = q.get("night") === "1";
const camMode = q.get("cam") || "broadcast";
const freezeT = q.has("t") ? parseFloat(q.get("t")) : null;

Engine.init(document.getElementById("stage"));

const roster = DefaultContent.build();
const bat = roster.internationals[0];
const bowl = roster.internationals[1];
const stadium = roster.stadium(bat.homeStadiumId) ?? roster.stadiums[0];
if (q.get("roof") === "1") stadium.roof = Roof.Partial;
const pitch = new PitchConditions({ type: PitchType[q.get("pitch") || "Balanced"] ?? PitchType.Balanced, wear: parseFloat(q.get("wear") ?? "0.35") });
const view = StadiumBuilder.build(stadium, 68, pitch, night);
view.setCrowdColors([Conv.hex(bat.kits.limited.primary), Conv.hex(bowl.kits.limited.primary), Color.white, Conv.hex(stadium.primaryColor)]);

const P = (t, i) => roster.players.get(t.squadPlayerIds[i % t.squadPlayerIds.length]);
const Sim = (x, z) => Conv.toUnity(new Vec3(x, 0, z));
const rigs = [];
const make = (name, look) => {
  const r = Rig.create(name, look, view.root);
  rigs.push(r);
  return r;
};

const striker = make("Striker", Kit.forPlayer(P(bat, 0), bat, false, Headwear.Helmet, true, false));
const strikerHome = Sim(-0.32, Geometry.strikerPoppingZ + 0.3);
striker.place(strikerHome, V.left);
striker.stance();
const ns = make("NonStriker", Kit.forPlayer(P(bat, 1), bat, false, Headwear.Helmet, true, false));
ns.place(Sim(-1.3, Geometry.bowlerPoppingZ - 0.4), V.forward);
ns.idle();
const bowler = make("Bowler", Kit.forPlayer(P(bowl, 10), bowl, false, Headwear.None, false, false));
const keeper = make("Keeper", Kit.forPlayer(P(bowl, 5), bowl, false, Headwear.Cap, false, true));
keeper.place(Sim(0.3, Geometry.strikerStumpsZ + 15), V.back);
keeper.keep();
const umpA = make("Umpire A", Kit.umpire(Competition.International, 0.35));
umpA.place(Sim(-0.45, Geometry.bowlerStumpsZ - 2), V.forward);
umpA.idle();
const umpB = make("Umpire B", Kit.umpire(Competition.International, 0.7));
const sq = Sim(-24, Geometry.strikerPoppingZ);
umpB.place(sq, V.sub(Sim(0, Geometry.strikerPoppingZ), sq));
umpB.idle();
let fi = 2;
for (const spot of FieldPresets.paceBalanced().spots) {
  const f = make("Fielder", Kit.forPlayer(P(bowl, fi++), bowl, false, Headwear.Cap, false, false));
  const pos = Conv.toUnity(spot.world(Handedness.Right));
  f.place(pos, V.sub(Sim(0, Geometry.strikerStumpsZ), pos));
  f.ready();
}

// Extra rigs for close-up checks.
if (camMode === "lineup" || camMode === "face") {
  const lineup = Sim(-40, 30);
  const kinds = [
    ["Batter", Kit.forPlayer(P(bat, 3), bat, false, Headwear.Helmet, true, false), (r) => r.stance()],
    ["TestBatter", Kit.forPlayer(P(bat, 4), bat, true, Headwear.Helmet, true, false), (r) => r.idle()],
    ["Fielder", Kit.forPlayer(P(bowl, 6), bowl, false, Headwear.Cap, false, false), (r) => r.ready()],
    ["Keeper", Kit.forPlayer(P(bowl, 5), bowl, false, Headwear.Helmet, false, true), (r) => r.idle()],
    ["UmpireIntl", Kit.umpire(Competition.International, 0.3), (r) => r.idle()],
    ["UmpireLeague", Kit.umpire(Competition.Franchise, 0.7), (r) => r.signal(UmpireSignal.Out)],
    ["UmpireTest", Kit.umpire(Competition.TestCricket, 0.5), (r) => r.signal(UmpireSignal.Six)],
  ];
  kinds.forEach(([name, look, pose], i) => {
    const r = make(name, look);
    r.place(V.add(lineup, v3(i * 1.1, 0, 0)), q.get("back") === "1" ? V.forward : V.back);
    pose(r);
  });
}
// Ball, so the scale reads.
import { THREE } from "../game/core/Unity.js";
import { Mats } from "../game/world/Mats.js";
import { MeshUtil, PrimitiveType } from "../game/world/MeshUtil.js";
const ball = MeshUtil.part("Ball", PrimitiveType.Sphere, view.root, V.zero, V.mul(V.one, 0.072), Mats.lit(new Color(0.97, 0.97, 0.95), 0.7));

// One delivery every 4.6 s: run-up, bowling action, ball to the bat, shot, follow-through.
const LOOP = 4.6, RUN = 1.6, RELEASE = RUN, FLIGHT = 0.5, CONTACT = RELEASE + FLIGHT;
const release = Sim(0.22, Geometry.bowlerPoppingZ + 0.35);
release.y = 2.2;
const contactPt = V.add(Sim(0.25, Geometry.strikerPoppingZ - 0.55), v3(0, 0.4, 0));
const exitDir = V.normalized(v3(-0.55, 0.05, -1));
const run = bowlerRun(Geometry.bowlerPoppingZ, RUN, 7.2, false);
const at = (t) => v3(Sim(0.47, 0).x, 0, run(t));
bowler.place(at(-RUN), V.forward);
const action = planBowl(bowler, { release, creaseZ: Geometry.bowlerPoppingZ });
const shot = planShot(striker, { contact: contactPt, out: exitDir, style: { foot: "front", bat: "straight" } });

function animate(t) {
  const b = t - RELEASE;
  if (t < 0.05) bowler.place(at(-RUN), V.forward);
  bowler.root.position.copy(at(b));
  if (b >= action.start && b < action.end) bowler.play(Anim.Bowl, () => action(b, bowler.gait()), action);
  else bowler.idle();
  if (t > CONTACT - 0.72 && t < CONTACT + 1.4) striker.play(Anim.Swing, () => shot(t - CONTACT, ball.position), shot);
  else striker.stance();

  // Ball: hand → bounce → bat → away.
  if (t < RELEASE) ball.position.copy(bowler.palm());
  else if (t < CONTACT) {
    const k = (t - RELEASE) / FLIGHT, bounceK = 0.72;
    const p = V.lerp(V.add(release, v3(-0.3, 2.2, 0.6)), contactPt, k);
    p.y = k < bounceK ? 2.2 + (0.04 - 2.2) * (k / bounceK) ** 1.3 : 0.04 + (0.4 - 0.04) * Math.sin(((k - bounceK) / (1 - bounceK)) * Math.PI / 2);
    ball.position.copy(p);
  } else ball.position.copy(V.add(contactPt, V.mul(exitDir, (t - CONTACT) * 28)));
}

// Cameras (Unity space); broadcast is CameraDirector.DeliveryTarget(Broadcast).
const cams = {
  broadcast: [v3(0, 6.2, -28), v3(0, 0.9, 5.2), 26],
  low: [v3(0, 2.7, -19), v3(0, 1.0, 6.5), 32],
  batter: [v3(-0.1, 1.7, 11.6), v3(0, 1.0, -8), 52],
  bowler: [v3(0.7, 2.1, -13.5), v3(0, 0.7, 8), 44],
  side: [v3(36, 5, 1), v3(0, 1, 1), 34],
  top: [v3(0, 68 * 2.3, 6), v3(0, 0, 6.5), 52],
  closebat: [V.add(Sim(-6, Geometry.strikerPoppingZ - 1.5), v3(0, 1.4, 0)), V.add(strikerHome, v3(0, 0.9, 0)), 30],
  closebowl: [V.add(Sim(-5, Geometry.bowlerPoppingZ - 2), v3(0, 1.3, 0)), v3(release.x, 1.1, release.z), 32],
  lineup: [V.add(Sim(-40, 30), v3(3.3, 1.3, q.get("back") === "1" ? 7.5 : -7.5)), V.add(Sim(-40, 30), v3(3.3, 0.95, 0)), 34],
  face: [V.add(Sim(-40, 30), v3(0, 1.62, -1.4)), V.add(Sim(-40, 30), v3(0, 1.6, 0)), 30],
};
const cam = cams[camMode] ?? cams.broadcast;
let orbit = 0;
Engine.placeCamera(cam[0], cam[1], cam[2]);

let clock = 0, frames = 0;
const stats = document.getElementById("stats");
Engine.onLateUpdate((dt) => {
  clock += dt;
  const t = freezeT != null ? freezeT : clock % LOOP;
  animate(t);
  view.strikerStumps.tick();
  view.bowlerStumps.tick();
  for (const r of rigs) r.update(dt);
  if (camMode === "orbit") {
    orbit += dt * 4;
    const a = orbit * Math.PI / 180;
    Engine.placeCamera(v3(Math.sin(a) * 78, 28, Math.cos(a) * 78), V.zero, 50);
  }
  window.__frames = ++frames;
  if (frames % 30 === 0) {
    const info = Engine.renderer.info.render;
    stats.textContent = `calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k  t ${t.toFixed(2)}`;
    if (frames % 120 === 0) console.log(`[preview] frame ${frames} calls=${info.calls} tris=${info.triangles} geoms=${Engine.renderer.info.memory.geometries} tex=${Engine.renderer.info.memory.textures}`);
  }
});
window.__preview = { view, rigs, striker, bowler, Engine, Time, THREE };
