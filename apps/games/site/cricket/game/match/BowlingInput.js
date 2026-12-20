import { Mathf } from "../core/Unity.js";
import { Time } from "../core/Engine.js";
import { Input, TouchPhase } from "../core/Input.js";
import { Conv } from "../core/Conv.js";
import { Geometry } from "../../sim/core/Geometry.js";
import { BowlingSide, CreasePosition, DeliveryType } from "../../sim/model/Enums.js";
import { BowlingIntent } from "../../sim/bowling/DeliveryPlanner.js";
import { DeliveryProfiles } from "../../sim/bowling/DeliveryProfiles.js";
import { BattingInput } from "./BattingInput.js";

/**
 * Bowling controls: place the pitch marker (drag, or WASD/arrows), pick the delivery (1–9 or the
 * on-screen list), set effort (mouse wheel or +/-), O for over/round the wicket, then Space/BOWL to
 * start the run-up and Space/tap again in the green zone of the release meter.
 */
export class BowlingInput {
  /** Fraction of the run-up at which a release press is perfect. */
  static SweetSpot = 0.82;

  constructor() {
    this.targetX = 0;
    this.targetZ = Geometry.strikerStumpsZ - 6;
    this.deliveryIndex = 0;
    this.effort = 0.75;
    this.variation = 0.7;
    this.side = BowlingSide.OverTheWicket;
    this.crease = CreasePosition.Normal;
    this.repertoire = [];
    this.runUpStarted = false;
    this.releaseMeterHit = null;
    this._dragging = false;
  }

  setBowler(bowler) {
    this.repertoire = bowler.bowling.repertoire.length > 0
      ? bowler.bowling.repertoire.slice()
      : [...DeliveryProfiles.for(bowler.bowling.type)].map((p) => p.type);
    this.deliveryIndex = Mathf.clamp(this.deliveryIndex, 0, this.repertoire.length - 1);
    if (this.deliveryIndex >= this.repertoire.length || this.deliveryIndex < 0) this.deliveryIndex = 0;
    this._suggestLength();
  }

  get delivery() {
    return this.repertoire.length === 0 ? DeliveryType.Stock : this.repertoire[Mathf.clamp(this.deliveryIndex, 0, this.repertoire.length - 1)];
  }

  select(index) {
    if (index < 0 || index >= this.repertoire.length) return;
    this.deliveryIndex = index;
    this._suggestLength();
  }

  _suggestLength() {
    const p = DeliveryProfiles.get(this.delivery);
    this.targetZ = Geometry.strikerStumpsZ - p.suggestedLength;
    if (this.delivery === DeliveryType.WideYorker) this.targetX = 0.55;
  }

  resetBall() {
    this.runUpStarted = false;
    this.releaseMeterHit = null;
    this.sledge = false;
  }

  /** Handles marker/selection input while waiting to bowl. Returns true when the run-up should start. */
  pollSetup(batter) {
    const dt = Time.unscaledDeltaTime;
    const lateral = (Input.getKey("KeyA") || Input.getKey("ArrowLeft") ? 1 : 0) - (Input.getKey("KeyD") || Input.getKey("ArrowRight") ? 1 : 0);
    const along = (Input.getKey("KeyW") || Input.getKey("ArrowUp") ? 1 : 0) - (Input.getKey("KeyS") || Input.getKey("ArrowDown") ? 1 : 0);
    // Screen-left from the bowler's end is sim +X.
    this.targetX += lateral * 0.9 * dt;
    this.targetZ += along * 3 * dt;

    for (let i = 0; i < 9; i++)
      if (Input.getKeyDown(`Digit${i + 1}`) || Input.getKeyDown(`Numpad${i + 1}`)) this.select(i);
    if (Input.getKeyDown("KeyO")) this.toggleSide();
    if (Input.getKeyDown("Equal") || Input.getKeyDown("NumpadAdd")) this.effort += 0.05;
    if (Input.getKeyDown("Minus") || Input.getKeyDown("NumpadSubtract")) this.effort -= 0.05;
    this.effort = Mathf.clamp(this.effort + Input.mouseScrollDelta.y * 0.03, 0.3, 1);
    if (Input.getKeyDown("BracketRight")) this.variation += 0.1;
    if (Input.getKeyDown("BracketLeft")) this.variation -= 0.1;
    this.variation = Mathf.clamp(Math.round(this.variation * 100) / 100, 0, 1);

    const touching = Input.touchCount > 0;
    const pointer = touching ? Input.getTouch(0).position : Input.mousePosition;
    const down = touching ? Input.getTouch(0).phase === TouchPhase.Began : Input.getMouseButtonDown(0);
    const held = touching ? Input.getTouch(0).phase !== TouchPhase.Ended && Input.getTouch(0).phase !== TouchPhase.Canceled : Input.getMouseButton(0);
    if (down) {
      const gp = BattingInput.groundPoint(pointer);
      if (gp && Math.abs(gp.x) < 6 && gp.z > -12 && gp.z < 14) this._dragging = true;
    }
    if (!held) this._dragging = false;
    if (this._dragging) {
      const p = BattingInput.groundPoint(pointer);
      if (p) {
        const sim = Conv.toSim(p);
        this.targetX = sim.x;
        this.targetZ = sim.z;
      }
    }

    this.clampTarget();
    return Input.getKeyDown("Space") || Input.getKeyDown("Enter") || Input.getKeyDown("NumpadEnter");
  }

  clampTarget() {
    this.targetX = Mathf.clamp(this.targetX, -1.6, 1.6);
    this.targetZ = Mathf.clamp(this.targetZ, -1, Geometry.strikerStumpsZ - 0.2);
  }

  toggleSide() {
    this.side = this.side === BowlingSide.OverTheWicket ? BowlingSide.RoundTheWicket : BowlingSide.OverTheWicket;
  }

  /** During the run-up: a press (key, click or tap) locks the release meter. */
  pollRunUp(meter) {
    if (this.releaseMeterHit != null) return;
    const press = Input.getKeyDown("Space") || Input.getKeyDown("Enter") || Input.getKeyDown("NumpadEnter") ||
      Input.getMouseButtonDown(0) ||
      (Input.touchCount > 0 && Input.getTouch(0).phase === TouchPhase.Began);
    if (press) this.releaseMeterHit = meter;
  }

  /** Release error in seconds from the meter: a late or missing press costs accuracy. */
  releaseError(runUpSeconds) {
    const hit = this.releaseMeterHit ?? 1.1;
    return Mathf.clamp((hit - BowlingInput.SweetSpot) * runUpSeconds * 0.35, -0.15, 0.15);
  }

  build(runUpSeconds) {
    return new BowlingIntent({
      delivery: this.delivery,
      side: this.side,
      crease: this.crease,
      targetX: this.targetX,
      targetZ: this.targetZ,
      effort: this.effort,
      variation: this.variation,
      releaseError: this.releaseError(runUpSeconds),
      sledge: !!this.sledge,
    });
  }
}
