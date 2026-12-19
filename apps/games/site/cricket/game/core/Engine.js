// Renderer, scene, camera and the frame loop: the web stand-in for Unity's player loop.
//
// Coordinates: all game code works in Unity's (left-handed) space, exactly as the C# did, and
// puts its objects under `Engine.world`. That group is mirrored on Z, which turns Unity space into
// three.js's right-handed space; three.js flips triangle winding for mirrored objects, so meshes
// render correctly. The camera is *not* in the world group: place it with placeCamera(), which
// takes Unity-space positions. Ray casts and screen projections below also speak Unity space.
//
// Screen coordinates are CSS pixels with the origin at the top left (unlike Unity's bottom left).

import { THREE, V, v3, Mathf } from "./Unity.js";
import { Input } from "./Input.js";

const MIRROR = new THREE.Vector3(1, 1, -1);
const toThree = (p) => p.clone().multiply(MIRROR);

export const Time = {
  time: 0,
  deltaTime: 0,
  unscaledTime: 0,
  unscaledDeltaTime: 0,
  timeScale: 1,
  frameCount: 0,
};

export const Screen = {
  get width() { return window.innerWidth; },
  get height() { return window.innerHeight; },
  get isTouch() { return matchMedia("(pointer: coarse)").matches; },
};

const updaters = new Set();
const lateUpdaters = new Set();

export const Engine = {
  /** @type {THREE.WebGLRenderer} */ renderer: null,
  /** @type {THREE.Scene} */ scene: null,
  /** Mirrored group holding everything placed in Unity coordinates. */
  world: null,
  /** @type {THREE.PerspectiveCamera} */ camera: null,
  canvas: null,
  /** Unity-space camera pose, kept in sync by placeCamera(). */
  camPos: v3(0, 5, -10),
  camForward: v3(0, 0, 1),

  init(canvas) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Screen.isTouch ? 1.5 : 2));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.world = new THREE.Group();
    this.world.name = "World (Unity space)";
    this.world.scale.set(1, 1, -1);
    this.world.userData.unityRoot = true;
    this.scene.add(this.world);

    this.camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 2500);
    this.placeCamera(v3(0, 5, -10), v3(0, 0, 0), 60);

    Input.attach(canvas);
    window.addEventListener("resize", () => this.resize());
    this.resize();

    let last = performance.now();
    const frame = (now) => {
      requestAnimationFrame(frame);
      const raw = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      Time.unscaledDeltaTime = raw;
      Time.unscaledTime += raw;
      Time.deltaTime = raw * Time.timeScale;
      Time.time += Time.deltaTime;
      Time.frameCount++;
      for (const f of [...updaters]) runSafely(f, Time.deltaTime);
      for (const f of [...lateUpdaters]) runSafely(f, Time.deltaTime);
      Input.endFrame();
      renderer.render(this.scene, this.camera);
    };
    requestAnimationFrame(frame);
  },

  resize() {
    if (!this.renderer) return;
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  },

  /** Register a per-frame Update(dt). Returns a function that unregisters it. */
  onUpdate(fn) {
    updaters.add(fn);
    return () => updaters.delete(fn);
  },

  /** Register a LateUpdate(dt) (runs after every Update, before rendering; cameras go here). */
  onLateUpdate(fn) {
    lateUpdaters.add(fn);
    return () => lateUpdaters.delete(fn);
  },

  /** Camera at a Unity-space position looking at a Unity-space point, vertical FOV in degrees. */
  placeCamera(pos, look, fov) {
    this.camPos = pos.clone();
    const fwd = V.sub(look, pos);
    if (V.sqrMagnitude(fwd) > 1e-10) this.camForward = V.normalized(fwd);
    this.camera.position.copy(toThree(pos));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(toThree(look));
    if (fov != null && Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  },

  /** Camera from a Unity-space position and rotation (transform.rotation). */
  placeCameraRot(pos, rot, fov) {
    const fwd = v3(0, 0, 1).applyQuaternion(rot);
    const up = v3(0, 1, 0).applyQuaternion(rot);
    this.camPos = pos.clone();
    this.camForward = fwd;
    this.camera.position.copy(toThree(pos));
    this.camera.up.copy(toThree(up));
    this.camera.lookAt(toThree(V.add(pos, fwd)));
    if (fov != null && Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  },

  get fov() { return this.camera.fov; },

  /** Camera.ScreenPointToRay from CSS pixels (top-left origin). Unity-space origin and direction. */
  screenRay(x, y) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    return { origin: toThree(rc.ray.origin), direction: V.normalized(toThree(rc.ray.direction)) };
  },

  /** Where a ray from the screen point meets the ground plane y = height, or null. */
  groundPoint(x, y, height = 0) {
    const r = this.screenRay(x, y);
    if (Math.abs(r.direction.y) < 1e-5) return null;
    const t = (height - r.origin.y) / r.direction.y;
    if (t <= 0) return null;
    return V.add(r.origin, V.mul(r.direction, t));
  },

  /** Camera.WorldToScreenPoint: CSS pixels (top-left origin); z is the distance in front of the camera. */
  worldToScreen(p) {
    const w = toThree(p);
    const camSpace = w.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const ndc = w.clone().project(this.camera);
    return {
      x: (ndc.x * 0.5 + 0.5) * window.innerWidth,
      y: (-ndc.y * 0.5 + 0.5) * window.innerHeight,
      z: -camSpace.z,
      visible: camSpace.z < 0 && Math.abs(ndc.x) <= 1.2 && Math.abs(ndc.y) <= 1.2,
    };
  },

  /** Remove an object and free its GPU resources (Object.Destroy). Shared geometry/materials flagged userData.shared are kept. */
  destroy(obj) {
    if (!obj) return;
    obj.parent?.remove(obj);
    obj.traverse((o) => {
      if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (m.userData?.shared) continue;
        for (const k of ["map", "normalMap", "roughnessMap", "emissiveMap", "alphaMap"]) if (m[k] && !m[k].userData?.shared) m[k].dispose();
        m.dispose();
      }
    });
  },
};

let errorsShown = 0;
function runSafely(f, dt) {
  try {
    f(dt);
  } catch (e) {
    if (errorsShown++ < 20) console.error(e);
  }
}

export { Mathf };
