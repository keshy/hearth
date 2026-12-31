import { makeEnum } from "../../sim/core/Enum.js";
import { AssistLevel } from "../../sim/batting/ShotResolver.js";

export const ControlPreset = makeEnum("Classic", "Mouse", "Touch");

export const DeliveryCamera = makeEnum("Broadcast", "LowBroadcast", "BatterEye", "BowlerEye", "SideOn");

const Key = "cricket.settings";

function isTouchDevice() {
  try { return matchMedia("(pointer: coarse)").matches; } catch { return false; }
}

export class GameSettings {
  constructor(init = {}) {
    this.controls = isTouchDevice() ? ControlPreset.Touch : ControlPreset.Classic;
    this.assist = AssistLevel.Beginner;
    this.camera = DeliveryCamera.Broadcast;
    this.showPitchMarkerWhenBatting = false;
    this.controlsCard = false;
    this.compactScore = true;
    this.commentary = true;
    /** The pre-match show after the toss: line-ups, balance, conditions. */
    this.matchPreview = true;
    /** Sledging: the Sledge button, and computer sides having a word. */
    this.sledging = true;
    /** Call your own runs when batting; off, the batters judge them for you. */
    this.manualRunning = true;
    /** Slow-motion replays of wickets and boundaries. */
    this.replays = true;
    this.commentaryVoice = true;
    /** Web only: a speechSynthesis voice name for the lead commentator, or "" to pick automatically. */
    this.voiceName = "";
    this.masterVolume = 0.9;
    this.crowdVolume = 0.6;
    this.commentaryVolume = 1;
    /** Subtracted from input timestamps to cancel display/input lag. */
    this.inputLatency = 0.03;
    /** 1 = real time. Lower values slow the delivery for learning. */
    this.deliverySpeed = 1;
    for (const k of Object.keys(this)) {
      if (init[k] !== undefined && typeof init[k] === typeof this[k]) this[k] = init[k];
    }
  }

  /** Set when saved settings existed but could not be read. */
  static loadError = null;

  static load() {
    GameSettings.loadError = null;
    let json = null;
    try { json = localStorage.getItem(Key); } catch { return new GameSettings(); }
    if (!json) return new GameSettings();
    try {
      const o = JSON.parse(json);
      if (!o || typeof o !== "object") throw new Error("not an object");
      return new GameSettings(o);
    } catch (e) {
      GameSettings.loadError = e.message;
      return new GameSettings();
    }
  }

  save() {
    try { localStorage.setItem(Key, JSON.stringify(this)); } catch { /* storage full or blocked */ }
  }
}
