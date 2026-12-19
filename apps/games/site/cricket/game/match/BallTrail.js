import { THREE, V } from "../core/Unity.js";
import { Engine, Time } from "../core/Engine.js";

const MAX = 64;

/**
 * Stand-in for Unity's TrailRenderer on the ball: a camera-facing ribbon through the positions of the
 * last `time` seconds, tapering from startWidth to 0 and fading from startAlpha to 0.
 */
export class BallTrail {
  constructor(parent, { time = 0.12, startWidth = 0.07, startAlpha = 0.5, color = null } = {}) {
    this.time = time;
    this.startWidth = startWidth;
    this.startAlpha = startAlpha;
    /** Linear RGB of the trail (a THREE.Color); white by default. */
    this.rgb = color ? [color.r, color.g, color.b] : [1, 1, 1];
    this.emitting = false;
    this._pts = [];
    const g = new THREE.BufferGeometry();
    this._pos = new Float32Array(MAX * 2 * 3);
    this._col = new Float32Array(MAX * 2 * 4);
    g.setAttribute("position", new THREE.BufferAttribute(this._pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this._col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let i = 0; i < MAX - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = "BallTrail";
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 2;
    parent.add(this.mesh);
  }

  clear() {
    this._pts.length = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }

  /** Call once per frame with the ball's Unity-space position. */
  update(pos) {
    const now = Time.time;
    if (this.emitting) {
      const last = this._pts[this._pts.length - 1];
      if (!last || V.distance(last.p, pos) > 1e-4) this._pts.push({ p: pos.clone(), t: now });
    }
    while (this._pts.length > 0 && (now - this._pts[0].t > this.time || this._pts.length > MAX)) this._pts.shift();
    const n = this._pts.length;
    const g = this.mesh.geometry;
    if (n < 2) { g.setDrawRange(0, 0); return; }
    const cam = Engine.camPos;
    for (let i = 0; i < n; i++) {
      const p = this._pts[i].p;
      const next = this._pts[Math.min(i + 1, n - 1)].p, prev = this._pts[Math.max(i - 1, 0)].p;
      const tangent = V.sub(next, prev);
      let side = V.cross(tangent, V.sub(cam, p));
      side = V.normalized(side);
      // 0 at the tail, 1 at the head.
      const k = Math.max(0, 1 - (now - this._pts[i].t) / this.time);
      const w = this.startWidth * 0.5 * k;
      const a = V.add(p, V.mul(side, w)), b = V.sub(p, V.mul(side, w));
      this._pos.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
      const alpha = this.startAlpha * k;
      const [cr, cg, cb] = this.rgb;
      this._col.set([cr, cg, cb, alpha, cr, cg, cb, alpha], i * 8);
    }
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.setDrawRange(0, (n - 1) * 6);
  }
}
