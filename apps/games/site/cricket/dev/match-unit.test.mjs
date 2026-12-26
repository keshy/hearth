// Node unit checks for the pure match pieces: node site/cricket/dev/match-unit.test.mjs
globalThis.window ??= { addEventListener() {}, innerWidth: 1600, innerHeight: 900, devicePixelRatio: 1 };
globalThis.matchMedia ??= () => ({ matches: false });
globalThis.localStorage ??= { getItem: () => null, setItem() {} };
globalThis.navigator ??= { maxTouchPoints: 0, userAgent: "node" };

const { V, v3, Mathf } = await import("../game/core/Unity.js");
const { BallTrack } = await import("./../game/match/BallTrack.js");
const { BattingInput } = await import("../game/match/BattingInput.js");
const { BowlingInput } = await import("../game/match/BowlingInput.js");
const { MatchController } = await import("../game/match/MatchController.js").catch((e) => ({ MatchController: null, err: e }));
const { Handedness, Footwork, BowlingSide, DeliveryType } = await import("../sim/model/Enums.js");
const { ShotCommand } = await import("../sim/batting/ShotCatalog.js");
const { Vec3 } = await import("../sim/core/Vec3.js");
const { Geometry } = await import("../sim/core/Geometry.js");

let fails = 0, passes = 0;
const near = (a, b, eps = 1e-4) => Math.abs(a - b) <= eps;
function ok(cond, msg) {
  if (cond) passes++;
  else { fails++; console.log("FAIL:", msg); }
}

// ---- BallTrack ---------------------------------------------------------------------------------
{
  const t = new BallTrack();
  ok(V.magnitude(t.at(1)) === 0 && t.end === 0 && t.count === 0, "empty track");
  t.add(0, v3(0, 0, 0));
  t.add(1, v3(10, 0, 0));
  t.add(1, v3(20, 0, 0)); // non-increasing time is nudged forward
  ok(t.count === 3 && t.end > 1 && near(t.end, 1.0001), "time nudge");
  ok(near(t.at(0.5).x, 5), "lerp mid");
  ok(near(t.at(-1).x, 0) && near(t.at(5).x, 20), "clamped ends");
  ok(near(t.velocityAt(0.5).x, 10, 1e-3), "velocity");
  const r = t.at(0.5); r.x = 99;
  ok(near(t.at(0.5).x, 5), "at() returns a copy");
  const last = t.last; last.x = 99;
  ok(near(t.last.x, 20), "last returns a copy");

  const s = new BallTrack();
  s.addSim([{ position: new Vec3(1, 2, 3), time: 0 }, { position: new Vec3(2, 2, 4), time: 0.5 }, { position: new Vec3(3, 2, 5), time: 1 }], 10, 10.6);
  ok(s.count === 2 && near(s.start, 10) && near(s.end, 10.5), "addSim offset/until");
  ok(near(s.at(10).x, -1) && near(s.at(10).z, 3), "addSim converts sim to Unity (x flips)");

  const a = new BallTrack();
  a.add(0, v3(0, 1, 0));
  a.addArc(v3(0, 1, 0), v3(10, 1, 0), 0, 1, 2);
  ok(a.count === 25 && near(a.at(0.5).y, 3, 1e-3) && near(a.end, 1), "arc apex");

  const b = new BallTrack();
  b.addBallistic(v3(0, 1, 0), v3(0, 0, 5), 0, 1.0);
  let minY = Infinity;
  for (let k = 0; k <= 1; k += 0.01) minY = Math.min(minY, b.at(k).y);
  ok(b.count >= 59 && minY >= 0.036 - 1e-6 && b.at(1).z > 3, "ballistic floor and travel");
}

// ---- BattingInput: batterAngle, held direction, aim steering, swipe ------------------------------
{
  const R = Handedness.Right, L = Handedness.Left;
  // Unity -Z = toward the bowler (straight); sim +X (Unity -X) = off side for a right-hander.
  ok(near(BattingInput.batterAngle(v3(0, 0, -1), R), 0), "straight = 0");
  ok(near(BattingInput.batterAngle(v3(-1, 0, 0), R), 90), "RHB off side = +90");
  ok(near(BattingInput.batterAngle(v3(1, 0, 0), R), -90), "RHB leg side = -90");
  ok(near(BattingInput.batterAngle(v3(-1, 0, 0), L), -90), "LHB mirrored");
  ok(near(Math.abs(BattingInput.batterAngle(v3(0, 0, 1), R)), 180), "behind = ±180");
  ok(near(BattingInput.batterAngle(v3(-1, 0, -1), R), 45), "cover-ish diagonal");

  // Broadcast camera looks down +Z from behind the bowler.
  const fwd = V.normalized(v3(0, -0.2, 1)), right = v3(1, 0, 0);
  const keys = (o) => ({ up: false, down: false, left: false, right: false, ...o });
  let d = BattingInput.heldDirection(fwd, right, keys({ down: true }));
  ok(near(d.z, -1) && near(d.x, 0), "from behind the bowler, down = past the bowler");
  ok(near(Math.abs(BattingInput.batterAngle(BattingInput.heldDirection(fwd, right, keys({ up: true })), R)), 180), "and up = behind the batter");
  d = BattingInput.heldDirection(fwd, right, keys({ left: true }));
  ok(near(d.x, -1), "left = screen left (Unity -X) from behind the bowler");
  ok(near(BattingInput.batterAngle(d, R), 90), "left from broadcast cam = off side for RHB");
  d = BattingInput.heldDirection(fwd, right, keys({ down: true, left: true }));
  ok(near(BattingInput.batterAngle(d, R), 45), "down+left diagonal = 45");
  // Batter's-eye camera looks down -Z: screen left becomes Unity +X.
  d = BattingInput.heldDirection(v3(0, 0, -1), v3(-1, 0, 0), keys({ left: true }));
  ok(near(d.x, 1) && near(BattingInput.batterAngle(d, R), -90), "batter's-eye left = leg side for RHB");
  ok(near(BattingInput.batterAngle(BattingInput.heldDirection(v3(0, 0, -1), v3(-1, 0, 0), keys({ up: true })), R), 0), "batter's-eye up = straight");
  // Side-on camera looks along -X.
  d = BattingInput.heldDirection(v3(-1, 0, 0), v3(0, 0, 1), keys({ up: true }));
  ok(near(d.x, -1), "side-on up = camera forward");

  const bi = new BattingInput();
  bi.stepAim(v3(0, 0, 0), R, 30, 0.1);
  ok(bi.aimDeg === null, "no key held keeps aim null");
  bi.stepAim(v3(1, 0, 0), R, 30, 0.1);
  ok(near(bi.aimDeg, -90), "a fresh press aims straight at the held direction, not from the auto angle");
  bi.stepAim(v3(-1, 0, -1), R, 30, 0.1);
  ok(near(bi.aimDeg, -68), "changing keys while held turns across at 220°/s");
  bi.stepAim(v3(0, 0, 0), R, 30, 0.1);
  bi.stepAim(v3(-1, 0, 0), R, 30, 0.1);
  ok(near(bi.aimDeg, 90), "releasing and pressing again snaps to the new direction");
  for (let i = 0; i < 10; i++) bi.stepAim(v3(-1, 0, 0), R, 30, 0.1);
  ok(near(bi.aimDeg, 90), "settles on target");
  for (let i = 0; i < 20; i++) bi.stepAim(v3(0, 0, 1), R, 0, 0.1);
  ok(near(Math.abs(bi.aimDeg), 180), "can sweep all the way round (360° aim)");
  bi.stepAim(v3(1, 0, 0), R, 0, 0.1);
  ok(bi.aimDeg <= 180 && bi.aimDeg >= -180, "wrapped to (-180, 180]");
  bi.resetBall();
  ok(bi.aimDeg === null && bi.touchFoot === Footwork.Auto && !bi.touchLoft, "resetBall");

  // A swipe goes the way it points on screen, whichever end the camera is at.
  const tap = bi.swipeIntent(0.5, R, 5, -5, 1, fwd, right);
  ok(tap.command === ShotCommand.Defend && near(tap.swingTime, 0.5), "short swipe = defend");
  const up = bi.swipeIntent(0.5, R, 0, -300, 1, fwd, right);
  ok(up.command === ShotCommand.Play && near(Math.abs(up.directionDeg), 180, 1e-3), "from behind the bowler, swipe up = fine, behind");
  ok(near(bi.swipeIntent(0.5, R, 0, 300, 1, fwd, right).directionDeg, 0, 1e-3), "swipe down = straight");
  ok(near(bi.swipeIntent(0.5, R, 0, -300, 1, v3(0, 0, -1), v3(-1, 0, 0)).directionDeg, 0, 1e-3), "from behind the batter, swipe up = straight");
  const leftSwipe = bi.swipeIntent(0.5, R, -300, 0, 1, fwd, right);
  ok(near(leftSwipe.directionDeg, 90, 1e-3), "swipe left = off side for RHB");
  ok(near(up.power, Mathf.clamp01(Mathf.inverseLerp(40, 420, 300) * 0.6 + 0.4)), "swipe power");
  bi.touchLoft = true;
  ok(near(bi.swipeIntent(0.5, R, 0, -280, 1, fwd, right).power, 1) && near(bi.swipeIntent(0.5, R, 0, -40, 1, fwd, right).power, 0.6), "lofted flick spans 0.6–1");
  bi.touchLoft = false;
  ok(near(bi.swipeIntent(0, R, 0, -200, 0.5, fwd, right).power, bi.swipeIntent(0, R, 0, -400, 1, fwd, right).power), "swipe length in virtual px");
}

// ---- BowlingInput ------------------------------------------------------------------------------
{
  const b = new BowlingInput();
  ok(b.delivery === DeliveryType.Stock, "empty repertoire = stock");
  b.releaseMeterHit = BowlingInput.SweetSpot;
  ok(near(b.releaseError(1.6), 0), "perfect release");
  b.releaseMeterHit = null;
  ok(near(b.releaseError(1.6), Math.min(0.15, (1.1 - 0.82) * 1.6 * 0.35)), "missed press = late");
  b.releaseMeterHit = 0;
  ok(near(b.releaseError(1.6), -0.15), "early clamps");
  b.targetX = 5; b.targetZ = 50;
  b.clampTarget();
  ok(near(b.targetX, 1.6) && near(b.targetZ, Geometry.strikerStumpsZ - 0.2), "marker clamp");
  b.toggleSide();
  ok(b.side === BowlingSide.RoundTheWicket, "toggle side");
  const fakeBowler = { bowling: { type: 1, repertoire: [DeliveryType.Stock, DeliveryType.Yorker, DeliveryType.WideYorker] } };
  b.setBowler(fakeBowler);
  ok(b.repertoire.length === 3 && b.deliveryIndex === 0, "setBowler");
  b.select(2);
  ok(b.delivery === DeliveryType.WideYorker && near(b.targetX, 0.55), "wide yorker moves the marker wide");
  b.select(7);
  ok(b.deliveryIndex === 2, "out-of-range select ignored");
  const intent = b.build(1.6);
  ok(intent.delivery === DeliveryType.WideYorker && intent.side === BowlingSide.RoundTheWicket && near(intent.targetX, 0.55), "build intent");
}

// ---- Aim regions ---------------------------------------------------------------------------------
if (MatchController) {
  const r = MatchController.aimRegion;
  ok(r(0) === "Straight" && r(52) === "Cover" && r(-90) === "Square leg" && r(170) === "Fine (off side)" && r(-170) === "Fine (leg side)" && r(-120) === "Fine leg", "aimRegion");
} else console.log("(MatchController not importable in Node yet — skipped aimRegion)");

console.log(`${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
