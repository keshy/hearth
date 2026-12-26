import { Mathf, V, v3 } from "../core/Unity.js";
import { Engine, Time } from "../core/Engine.js";
import { Input, TouchPhase } from "../core/Input.js";
import { ShotIntent, ShotCommand } from "../../sim/batting/ShotCatalog.js";
import { Footwork, Handedness } from "../../sim/model/Enums.js";
import { ControlPreset } from "../core/GameSettings.js";

/** The IMGUI virtual canvas scale (1600×900 reference) the Unity swipe lengths were measured in. */
export function uiScale() {
  const w = typeof window !== "undefined" ? window.innerWidth : 1600;
  const h = typeof window !== "undefined" ? window.innerHeight : 900;
  return Math.max(0.35, Math.min(w / 1600, h / 900));
}

/**
 * Turns keyboard, mouse or touch input into a device-independent ShotIntent.
 * Classic keys: arrows/WASD steer an aim arrow to any angle (diagonals included),
 * Space/J ground shot, K lofted, L defend, Q/E front/back foot, R charge. Power: 1 soft (placement),
 * 2 normal, 3 power (it stays set), or hold Shift for one powered shot.
 * Mouse: point where you want to hit it, left click ground, right click lofted, middle/Space defend.
 * Touch: swipe the way the ball should go (longer = harder), tap to defend, LOFT/FRONT/BACK toggles.
 */
export class BattingInput {
  /** Degrees per second the aim turns from one held direction to another (e.g. left, then up+left). */
  static AimTurnRate = 220;
  /** Swipe travel (reference px) at which a flick commits to a shot. */
  static SwipeCommitPx = 70;
  static PowerNames = ["Soft", "Normal", "Power"];
  /** Bat power for each level: placing it along the ground, normal, going hard. */
  static GroundPower = [0.38, 0.62, 0.92];
  static LoftedPower = [0.6, 0.9, 1];
  /** Swipe reach (virtual px; fast flicks are extrapolated) that lofts at full power. */
  static FullLoftFlickPx = 280;

  constructor() {
    this.preset = ControlPreset.Classic;
    this.touchLoft = false;
    this.touchFoot = Footwork.Auto;
    /** Batter-frame aim (0 straight, +off side, -leg side). Null until the player aims; then the shot goes there. */
    this.aimDeg = null;
    this._aimHeld = false;
    /** The last classic-keys swing had no direction yet (no aim, no arrow down), so it's playing the auto angle. */
    this.lastSwingUnaimed = false;
    /** 0 soft, 1 normal, 2 power; kept from ball to ball. */
    this.powerLevel = 1;
    this._touchStart = { x: 0, y: 0 };
    this._touchStartTime = 0;
    this._touching = false;
  }

  get hint() {
    switch (this.preset) {
      case ControlPreset.Mouse: return "Point to aim · Left click: ground · Right click: lofted · Space: defend · Q/E: front/back foot · 1/2/3: soft/normal/power · Shift: power";
      case ControlPreset.Touch: return "Swipe where the ball should go on screen (longer = harder) · Tap: defend · Toggle LOFT / FRONT / BACK";
      default: return "Arrows/WASD point where the ball should go on screen (diagonals too) · Space/J: ground · K: lofted · L: defend · 1/2/3: soft/normal/power · Shift: power";
    }
  }

  resetBall() {
    this.aimDeg = null;
    this._aimHeld = false;
    this.touchLoft = false;
    this.touchFoot = Footwork.Auto;
    this._touching = false;
  }

  /** Batter-frame angle of the direction keys down this frame, or null. */
  keyAngle(hand) {
    if (this.preset !== ControlPreset.Classic) return null;
    const held = BattingInput.heldDirection(BattingInput.camForward(), BattingInput.camRight());
    return V.sqrMagnitude(held) >= 1e-4 ? BattingInput.batterAngle(held, hand) : null;
  }

  /** Returns an intent once the player commits to a shot this frame, else null. */
  poll(ballTime, latency, strikerPos, hand, autoAngle) {
    const t = ballTime - latency;
    this.lastSwingUnaimed = false;
    switch (this.preset) {
      case ControlPreset.Mouse: return this._pollMouse(t, strikerPos, hand, autoAngle);
      case ControlPreset.Touch: return this._pollTouch(t, hand);
      default: return this._pollClassic(t, hand, autoAngle);
    }
  }

  /**
   * Called every frame while the player is batting. Keys (including diagonals) give a target direction on
   * screen; the aim turns toward it, so any angle can be chosen. The mouse aims at the pointer.
   */
  updateAim(strikerPos, hand, autoAngle, dt) {
    for (let i = 0; i < 3; i++) if (Input.getKeyDown(`Digit${i + 1}`) || Input.getKeyDown(`Numpad${i + 1}`)) this.powerLevel = i;
    if (this.preset === ControlPreset.Mouse) {
      const m = Input.mousePosition;
      const p = BattingInput.groundPoint(m);
      if (p) {
        const dir = V.sub(p, strikerPos);
        dir.y = 0;
        if (V.magnitude(dir) > 1.5) this.aimDeg = BattingInput.batterAngle(dir, hand);
      }
      return;
    }
    if (this.preset !== ControlPreset.Classic) return;
    const held = BattingInput.heldDirection(BattingInput.camForward(), BattingInput.camRight());
    this.stepAim(held, hand, autoAngle, dt);
  }

  /**
   * Points the aim along a held world direction (pure: used by updateAim and tests). A fresh press aims
   * straight there; changing keys while still holding turns the aim across, so released mid-turn it can
   * rest at any angle.
   */
  stepAim(held, hand, autoAngle, dt) {
    if (V.sqrMagnitude(held) < 1e-4) {
      this._aimHeld = false;
      return;
    }
    const target = BattingInput.batterAngle(held, hand);
    if (!this._aimHeld || this.aimDeg == null) this.aimDeg = target;
    else this.aimDeg = Mathf.moveTowardsAngle(this.aimDeg, target, BattingInput.AimTurnRate * dt);
    this.aimDeg = Mathf.deltaAngle(0, this.aimDeg);
    this._aimHeld = true;
  }

  /**
   * World ground direction from the arrow/WASD keys, as seen on screen: from behind the bowler, down is a
   * straight drive (back toward the camera); from behind the batter, up is. A key tapped and released between
   * two frames still counts for the frame it went down in.
   */
  static heldDirection(camFwd, camRight, keys = null) {
    const on = (a, b) => Input.getKey(a) || Input.getKey(b) || Input.getKeyDown(a) || Input.getKeyDown(b);
    const k = keys ?? { up: on("ArrowUp", "KeyW"), down: on("ArrowDown", "KeyS"), left: on("ArrowLeft", "KeyA"), right: on("ArrowRight", "KeyD") };
    return BattingInput.screenToGround((k.right ? 1 : 0) - (k.left ? 1 : 0), (k.up ? 1 : 0) - (k.down ? 1 : 0), camFwd, camRight);
  }

  /** World ground direction for a screen direction (x right, y up) from the current camera. */
  static screenToGround(x, y, camFwd, camRight) {
    const fwd = camFwd ? BattingInput.flat(camFwd) : V.forward;
    let upDir, rightDir;
    if (Math.abs(fwd.z) >= Math.abs(fwd.x)) {
      // Cameras along the pitch: squared up to it, so straight is exactly straight.
      const away = fwd.z >= 0 ? 1 : -1;
      upDir = v3(0, 0, away);
      rightDir = v3(away, 0, 0);
    } else {
      upDir = fwd;
      rightDir = BattingInput.flat(camRight);
    }
    return V.add(V.mul(upDir, y), V.mul(rightDir, x));
  }

  static keyFoot() {
    if (Input.getKey("KeyR")) return Footwork.Advance;
    if (Input.getKey("KeyQ")) return Footwork.Front;
    if (Input.getKey("KeyE")) return Footwork.Back;
    return Footwork.Auto;
  }

  static get shift() { return Input.getKey("ShiftLeft") || Input.getKey("ShiftRight"); }

  /** The level the next shot uses: Shift makes it a power shot. */
  get effectivePower() { return BattingInput.shift ? 2 : this.powerLevel; }

  powerFor(lofted) {
    return (lofted ? BattingInput.LoftedPower : BattingInput.GroundPower)[this.effectivePower];
  }

  _pollClassic(t, hand, autoAngle) {
    const ground = Input.getKeyDown("Space") || Input.getKeyDown("KeyJ");
    const loft = Input.getKeyDown("KeyK");
    const defend = Input.getKeyDown("KeyL");
    if (!ground && !loft && !defend) return null;
    if (defend) return ShotIntent.defend(t, BattingInput.keyFoot());

    // Keys down as the swing starts say where it goes, even if the aim arrow hasn't caught up.
    const keyed = this.keyAngle(hand);
    this.lastSwingUnaimed = keyed == null && this.aimDeg == null;
    const angle = keyed ?? this.aimDeg ?? autoAngle;
    return new ShotIntent({
      command: ShotCommand.Play,
      directionDeg: angle,
      lofted: loft,
      footwork: BattingInput.keyFoot(),
      power: this.powerFor(loft),
      swingTime: t,
    });
  }

  _pollMouse(t, strikerPos, hand, autoAngle) {
    const ground = Input.getMouseButtonDown(0);
    const loft = Input.getMouseButtonDown(1);
    const defend = Input.getMouseButtonDown(2) || Input.getKeyDown("Space");
    if (!ground && !loft && !defend) return null;
    if (defend) return ShotIntent.defend(t, BattingInput.keyFoot());

    const angle = this.aimDeg ?? autoAngle;
    return new ShotIntent({
      command: ShotCommand.Play,
      directionDeg: angle,
      lofted: loft,
      footwork: BattingInput.keyFoot(),
      power: this.powerFor(loft),
      swingTime: t,
    });
  }

  _pollTouch(t, hand) {
    let pos, began, ended;
    if (Input.touchCount > 0) {
      const touch = Input.getTouch(0);
      pos = touch.position;
      began = touch.phase === TouchPhase.Began;
      ended = touch.phase === TouchPhase.Ended || touch.phase === TouchPhase.Canceled;
    } else {
      // Mouse stands in for a finger on desktop.
      pos = Input.mousePosition;
      began = Input.getMouseButtonDown(0);
      ended = Input.getMouseButtonUp(0);
    }

    if (began) {
      this._touching = true;
      this._touchStart = { x: pos.x, y: pos.y };
      this._touchStartTime = Time.unscaledTime;
      return null;
    }
    if (!this._touching) return null;
    const scale = uiScale();
    let dx = pos.x - this._touchStart.x, dy = pos.y - this._touchStart.y;
    const mag = Math.hypot(dx, dy) / scale;
    // A flick swings the moment its direction is clear rather than when the finger lifts, so the
    // timing is the gesture, not the gesture plus the lift. Its speed stands in for the length.
    const committed = mag >= BattingInput.SwipeCommitPx;
    if (!committed && !ended) return null;
    this._touching = false;
    if (committed) {
      const elapsed = Math.max(0.03, Time.unscaledTime - this._touchStartTime);
      const reach = Math.max(mag, Math.min(420, (mag / elapsed) * 0.14));
      dx *= reach / mag; dy *= reach / mag;
    }
    return this.swipeIntent(t, hand, dx, dy, scale, BattingInput.camForward(), BattingInput.camRight());
  }

  /** A finished swipe (CSS px, y down) as a shot. Pure: used by touch polling and tests. */
  swipeIntent(t, hand, dxPx, dyPx, scale, camFwd, camRight) {
    // Unity's screen y grows upward; the DOM's grows downward.
    const sx = dxPx / scale, sy = -dyPx / scale;
    const mag = Math.hypot(sx, sy);
    if (mag < 40) return ShotIntent.defend(t, this.touchFoot);

    let angle = 0;
    if (camFwd) angle = BattingInput.batterAngle(BattingInput.screenToGround(sx, sy, camFwd, camRight), hand);
    // A lofted flick spans the keyboard's loft levels (0.6–1): a firm flick is a full-blooded hit,
    // as Shift+K is, or sixes are out of reach on a phone.
    const power = this.touchLoft
      ? Mathf.lerp(BattingInput.LoftedPower[0], 1, Mathf.clamp01(Mathf.inverseLerp(40, BattingInput.FullLoftFlickPx, mag)))
      : Mathf.clamp01(Mathf.inverseLerp(40, 420, mag) * 0.6 + 0.4);
    return new ShotIntent({
      command: ShotCommand.Play,
      directionDeg: angle,
      lofted: this.touchLoft,
      footwork: this.touchFoot,
      power,
      swingTime: t,
    });
  }

  static flat(v) {
    const f = v3(v.x, 0, v.z);
    return V.sqrMagnitude(f) > 1e-6 ? V.normalized(f) : V.forward;
  }

  /** Batter-frame angle (0 straight past the bowler, +90 off side, ±180 fine) of a Unity ground direction. */
  static batterAngle(unityDir, hand) {
    const simX = -unityDir.x, simZ = unityDir.z;
    const sign = hand === Handedness.Right ? 1 : -1;
    return Math.atan2(simX * sign, -simZ) * Mathf.Rad2Deg;
  }

  /** Where a screen point (CSS px, top-left) meets the ground, in Unity space; null if it misses. */
  static groundPoint(screen) {
    if (!Engine.camera) return null;
    const ray = Engine.screenRay(screen.x, screen.y);
    if (Math.abs(ray.direction.y) < 1e-6) return null;
    const d = -ray.origin.y / ray.direction.y;
    if (d > 0 && d < 600) return V.add(ray.origin, V.mul(ray.direction, d));
    return null;
  }

  static camForward() { return Engine.camForward ?? V.forward; }

  /** Camera transform.right (the director never rolls the camera). */
  static camRight() {
    const f = BattingInput.camForward();
    const r = V.cross(V.up, f);
    return V.sqrMagnitude(r) > 1e-8 ? V.normalized(r) : V.right;
  }
}
