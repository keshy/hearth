import { V, v3 } from "../core/Unity.js";
import { Engine } from "../core/Engine.js";
import { Input, TouchPhase } from "../core/Input.js";
import { Conv } from "../core/Conv.js";
import { Vec3 } from "../../sim/core/Vec3.js";
import { Geometry } from "../../sim/core/Geometry.js";
import { FieldPositions, FieldValidator } from "../../sim/fielding/FieldSetting.js";
import { SessionState } from "../../sim/play/MatchSession.js";
import { BattingInput } from "./BattingInput.js";
import { SavedFields } from "../core/SavedFields.js";
import { CamMode } from "./CameraDirector.js";
import { Phase } from "./MatchController.js";

/** FieldPositions.FromWorld returns an (angleDeg, distance) tuple in C#; accept either JS shape. */
function fromWorld(p, hand) {
  const r = FieldPositions.fromWorld(p, hand);
  return Array.isArray(r) ? { angleDeg: r[0], distance: r[1] } : r;
}

/** Field editor: drag fielders in a top-down or ground-level view, or pick a preset. Mixed into MatchController. */
export class MatchField {
  /** CSS px from a fielder (or their label) that still grabs them. */
  static PickRadius = 40;

  _initField() {
    this._editField = null;
    this._dragIndex = -1;
    this._groundView = false;
    this._fieldSession = 0;
    this._fieldBusy = false;
  }

  get canEditField() {
    return this.userControlsBowling && this.phase === Phase.PreBall && this.s.state === SessionState.AwaitingDelivery;
  }

  get editingField() { return this._editField; }
  get groundView() { return this._groundView; }
  get dragIndex() { return this._dragIndex; }

  openFieldEditor() {
    if (!this.canEditField) return;
    this._editField = this.s.field.clone();
    const session = ++this._fieldSession;
    const loading = "Loading shared fields…";
    this._fieldNote = loading;
    this.fieldEditing = true;
    this._groundView = false;
    this.director.mode = CamMode.FieldTop;
    const note = (text) => {
      if (this.fieldEditing && this._fieldSession === session && this._fieldNote === loading) this._fieldNote = text;
    };
    void SavedFields.refresh().then(() => note(""), (error) => note(error.message));
  }

  toggleFieldView() {
    this._groundView = !this._groundView;
    this.director.mode = this._groundView ? CamMode.FieldGround : CamMode.FieldTop;
  }

  applyPreset(preset) {
    const ids = this._editField.spots.map((s) => s.playerId);
    this._editField = preset.clone();
    for (let i = 0; i < this._editField.spots.length && i < ids.length; i++) this._editField.spots[i].playerId = ids[i];
    this._placeFieldersFromEdit();
  }

  /** Save the field being edited and return the name once Hearth acknowledges it. */
  async saveCustomField(name) {
    if (this._editField == null) throw new Error("Open the field editor to save a field.");
    return SavedFields.save(name, this._editField);
  }

  toggleKeeperUp() {
    this._editField.keeperStandingUp = !this._editField.keeperStandingUp;
  }

  fieldIssues() {
    if (this._editField == null) return [];
    const over = this.s.innings.currentOver;
    return FieldValidator.validate(this._editField, this._strikerHand, this.s.setup.rules.maxFieldersOutsideCircle(over), this.s.setup.rules.isLimitedOvers);
  }

  closeFieldEditor(apply) {
    if (!this.fieldEditing) return;
    this.fieldEditing = false;
    if (apply && this._editField != null) {
      const field = this.online ? this._onlineSendField(this._editField) : this._editField;
      this.s.setUserField(this.s.bowler.id, field);
      this.s.setField(field);
    }
    this._editField = null;
    this._dragIndex = -1;
    this.director.setDelivery(this.settings.camera);
    this._placeForBall();
  }

  _placeFieldersFromEdit() {
    for (const spot of this._editField.spots) {
      const r = spot.playerId ? this._rigs.get(spot.playerId) : null;
      if (!r) continue;
      const pos = Conv.toUnity(spot.world(this._strikerHand));
      r.place(pos, V.sub(Conv.toUnity(new Vec3(0, 0, Geometry.strikerStumpsZ)), pos));
      r.idle();
    }
  }

  /** Called every frame (LateUpdate) while the editor is open. */
  _fieldLateUpdate() {
    if (!this.fieldEditing || this._editField == null) return;
    const touching = Input.touchCount > 0;
    const pointer = touching ? Input.getTouch(0).position : Input.mousePosition;
    const down = touching ? Input.getTouch(0).phase === TouchPhase.Began : Input.getMouseButtonDown(0);
    const held = touching ? Input.getTouch(0).phase !== TouchPhase.Ended && Input.getTouch(0).phase !== TouchPhase.Canceled : Input.getMouseButton(0);

    if (down) {
      // Picked by screen distance to the fielder or their label: on a phone's overhead view a fingertip spans metres.
      let best = MatchField.PickRadius;
      this._dragIndex = -1;
      for (let i = 0; i < this._editField.spots.length; i++) {
        const p = Conv.toUnity(this._editField.spots[i].world(this._strikerHand));
        const at = Engine.worldToScreen(p), label = Engine.worldToScreen(V.add(p, V.mul(V.up, 2.2)));
        const d = Math.min(Math.hypot(at.x - pointer.x, at.y - pointer.y), Math.hypot(label.x - pointer.x, label.y - 14 - pointer.y));
        if (d < best) { best = d; this._dragIndex = i; }
      }
    }
    if (!held) this._dragIndex = -1;
    const drag = this._dragIndex >= 0 ? BattingInput.groundPoint(pointer) : null;
    if (drag) {
      const sim = Conv.toSim(drag);
      let flat = new Vec3(sim.x, 0, sim.z);
      const maxR = this.s.setup.boundaryRadius - 2;
      if (flat.horizontal.length > maxR) flat = flat.horizontal.normalized.mul(maxR);
      const { angleDeg, distance } = fromWorld(flat, this._strikerHand);
      const spot = this._editField.spots[this._dragIndex];
      spot.angleDeg = angleDeg;
      spot.distance = Math.max(distance, 4);
      this._placeFieldersFromEdit();
    }
  }

  /** Screen positions (CSS px, top-left) and labels of fielders for the editor overlay. */
  fieldLabels() {
    const out = [];
    if (this._editField == null || !Engine.camera) return out;
    for (let i = 0; i < this._editField.spots.length; i++) {
      const spot = this._editField.spots[i];
      const world = spot.world(this._strikerHand);
      const sp = Engine.worldToScreen(V.add(Conv.toUnity(world), V.mul(V.up, 2.2)));
      if (sp.z < 0) continue;
      const name = FieldPositions.nearest(world, this._strikerHand)?.name ?? "";
      const p = this.s.p(spot.playerId);
      out.push({ x: sp.x, y: sp.y, name, player: p?.shortName ?? "", dragging: i === this._dragIndex });
    }
    return out;
  }
}
