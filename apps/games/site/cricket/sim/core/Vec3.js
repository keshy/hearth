// Engine-agnostic vector. Sim space: origin at the middle of the pitch, +Z toward the striker's
// stumps, +Y up, +X toward the off side for a right-handed batter. Immutable: every operation
// returns a new vector, matching the C# value type.

export class Vec3 {
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  static get zero() { return new Vec3(0, 0, 0); }
  static get up() { return new Vec3(0, 1, 0); }

  get length() { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  get lengthSquared() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  get horizontal() { return new Vec3(this.x, 0, this.z); }
  get normalized() {
    const len = this.length;
    return len > 1e-6 ? this.div(len) : Vec3.zero;
  }

  add(b) { return new Vec3(this.x + b.x, this.y + b.y, this.z + b.z); }
  sub(b) { return new Vec3(this.x - b.x, this.y - b.y, this.z - b.z); }
  neg() { return new Vec3(-this.x, -this.y, -this.z); }
  mul(s) { return new Vec3(this.x * s, this.y * s, this.z * s); }
  div(s) { return new Vec3(this.x / s, this.y / s, this.z / s); }

  static dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  static cross(a, b) { return new Vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
  static distance(a, b) { return a.sub(b).length; }
  static lerp(a, b, t) { return a.add(b.sub(a).mul(t)); }

  equals(o) { return !!o && this.x === o.x && this.y === o.y && this.z === o.z; }
  clone() { return new Vec3(this.x, this.y, this.z); }
  toString() { return `(${this.x.toFixed(2)}, ${this.y.toFixed(2)}, ${this.z.toFixed(2)})`; }
  toJSON() { return { x: this.x, y: this.y, z: this.z }; }
  static from(o) { return o instanceof Vec3 ? o : new Vec3(o?.x || 0, o?.y || 0, o?.z || 0); }
}
