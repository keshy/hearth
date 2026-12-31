import * as THREE from "three";
import { dispose, drawn, mat } from "./gfx.js";

const RIGHT_HAND_DRIVE = new Set(["ae86", "nano", "swift"]);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function panel(width, height, depth, radius, material) {
  const x = width / 2 - radius, y = height / 2 - radius;
  const shape = new THREE.Shape();
  shape.moveTo(-x, -y - radius);
  shape.lineTo(x, -y - radius); shape.quadraticCurveTo(x + radius, -y - radius, x + radius, -y);
  shape.lineTo(x + radius, y); shape.quadraticCurveTo(x + radius, y + radius, x, y + radius);
  shape.lineTo(-x, y + radius); shape.quadraticCurveTo(-x - radius, y + radius, -x - radius, y);
  shape.lineTo(-x - radius, -y); shape.quadraticCurveTo(-x - radius, -y - radius, -x, -y - radius);
  return new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth, curveSegments: 5, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 2 }), material);
}

function beam(from, to, radius, material) {
  const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), axis = b.clone().sub(a);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 1.15, axis.length(), 8), material);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  return mesh;
}

function bonnet(halfWidth, length, height, material) {
  const vertices = [], indices = [];
  const rows = [[0.88, halfWidth, -0.29], [length * 0.68 + 0.28, halfWidth * 0.96, height + 0.06], [length, halfWidth * 0.78, height]];
  for (const [z, width, y] of rows) {
    vertices.push(-width, y - 0.06, z, -width * 0.60, y, z, width * 0.60, y, z, width, y - 0.06, z);
  }
  for (let row = 0; row < rows.length - 1; row++) for (let col = 0; col < 3; col++) {
    const i = row * 4 + col;
    indices.push(i, i + 4, i + 1, i + 1, i + 4, i + 5);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

function dial(ctx, x, value, limit, label) {
  const y = 99, radius = 72, start = Math.PI * 0.75, sweep = Math.PI * 1.5;
  ctx.beginPath(); ctx.arc(x, y, 82, 0, Math.PI * 2);
  ctx.fillStyle = "#141921"; ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = "#5b6877"; ctx.stroke();
  for (let i = 0; i <= 24; i++) {
    const a = start + sweep * i / 24, r = radius - (i % 4 ? 5 : 12);
    ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.lineTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
    ctx.lineWidth = i % 4 ? 2 : 3; ctx.strokeStyle = label === "RPM" && i >= 21 ? "#ff5945" : "#c9d8e7"; ctx.stroke();
  }
  const a = start + sweep * clamp(value / limit, 0, 1);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 61, y + Math.sin(a) * 61);
  ctx.lineWidth = 4; ctx.strokeStyle = "#ff6a46"; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fillStyle = "#c2c9cf"; ctx.fill();
  ctx.fillStyle = "#d0dae2"; ctx.font = "600 16px sans-serif"; ctx.fillText(label, x, 149);
}

/** A cabin sized from the car model, with an animated wheel and instruments. */
export class Cockpit {
  constructor(view) {
    const { spec, geo, paint } = view;
    const front = geo.wheels.fl[2], wheelbase = front - geo.wheels.rl[2];
    const halfWidth = (geo.hi[0] - geo.lo[0]) * 0.44;
    const classic = spec.tier === "Classic", digital = spec.ev;
    const driver = halfWidth * (RIGHT_HAND_DRIVE.has(spec.id) ? -0.42 : 0.42);
    this.eye = new THREE.Vector3(driver, geo.hi[1] * 0.82, front - wheelbase * 0.51);
    this.root = new THREE.Group();
    this.root.position.set(0, this.eye.y, this.eye.z);
    this.root.visible = false;

    const trim = mat(new THREE.MeshStandardMaterial({ color: classic ? 0x35312b : 0x343943, roughness: 0.68, emissive: 0x202329, emissiveIntensity: 0.28 }));
    const rubber = mat(new THREE.MeshStandardMaterial({ color: 0x1d2025, roughness: 0.88, emissive: 0x17191c, emissiveIntensity: 0.32 }));
    const metal = mat(new THREE.MeshStandardMaterial({ color: classic ? 0xb1a28b : 0x8c9ba8, metalness: 0.46, roughness: 0.42 }));
    const paintMat = mat(new THREE.MeshPhysicalMaterial({ color: paint || 0x536779, roughness: 0.31, metalness: 0.26, clearcoat: 0.8 }));
    const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); this.root.add(mesh); return mesh; };

    const dash = panel(halfWidth * 1.96, 0.36, 0.23, 0.11, trim);
    add(dash, 0, -0.43, 0.72);
    add(panel(halfWidth * 1.96, 0.028, 0.037, 0.013, metal), 0, -0.36, 0.701);
    const nose = Math.max(1.17, geo.hi[2] - this.eye.z);
    this.root.add(bonnet(halfWidth * 1.04, nose, Math.min(-0.35, geo.hi[1] * 0.5 - this.eye.y), paintMat));
    const roofY = clamp(geo.hi[1] - this.eye.y, 0.18, 0.31);
    for (const side of [-1, 1]) {
      const foot = [side * halfWidth * 0.95, -0.31, 0.82];
      this.root.add(beam(foot, [side * halfWidth * 0.78, roofY, 0.32], 0.036, trim));
      this.root.add(beam(foot, [side * halfWidth * 1.04, -0.39, -0.28], 0.044, trim));
    }
    const roof = halfWidth * 0.78;
    this.root.add(beam([-roof, roofY, 0.32], [roof, roofY, 0.32], 0.033, trim));

    const centre = digital || spec.id === "nano" ? 0 : driver;
    const screenWidth = digital ? 0.43 : classic ? 0.43 : 0.46;
    const screenY = digital ? -0.145 : -0.18;
    add(panel(screenWidth + 0.04, 0.20, 0.07, digital ? 0.014 : 0.055, rubber), centre, screenY, 0.796);
    this.display = drawn(432, 180, (ctx, w, h) => { ctx.fillStyle = "#10141b"; ctx.fillRect(0, 0, w, h); });
    this.display.anisotropy = 2;
    const display = new THREE.Mesh(new THREE.PlaneGeometry(screenWidth, 0.185), mat(new THREE.MeshBasicMaterial({ map: this.display, side: THREE.DoubleSide, toneMapped: false })));
    display.rotation.y = Math.PI;
    add(display, centre, screenY, 0.775);
    this.digital = digital;
    this.elapsed = 1;

    for (const ventX of [driver - Math.sign(driver) * 0.42, driver + Math.sign(driver) * 0.29]) {
      add(panel(0.16, 0.073, 0.024, 0.018, rubber), ventX, -0.32, 0.697);
      for (const slot of [-1, 0, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.136, 0.006, 0.01), trim), ventX, -0.32 + slot * 0.017, 0.681);
    }

    const column = new THREE.Group();
    column.rotation.x = Math.PI / 10;
    add(column, driver, -0.21, 0.64);
    const wheel = (this.wheel = new THREE.Group()); column.add(wheel);
    const radius = clamp(halfWidth * 0.204, 0.154, 0.178);
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(radius, classic ? 0.014 : 0.017, 10, 52), rubber));
    for (const angle of [-Math.PI / 7, Math.PI + Math.PI / 7, Math.PI * 1.5]) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.9, 0.025, 0.019), metal);
      spoke.position.set(Math.cos(angle) * radius * 0.55, Math.sin(angle) * radius * 0.55, 0.006);
      spoke.rotation.z = angle; wheel.add(spoke);
    }
    const hub = panel(radius * 1.05, radius * 0.59, 0.026, 0.036, trim);
    hub.position.z = -0.037; wheel.add(hub);
    const badge = new THREE.Mesh(new THREE.CircleGeometry(0.018, 20), metal);
    badge.rotation.y = Math.PI; badge.position.z = -0.049; wheel.add(badge);
  }

  update(dt, car, mph) {
    this.wheel.rotation.z = -car.steer * 8.4;
    this.elapsed += dt;
    if (this.elapsed < 0.085) return;
    this.elapsed = 0;

    const ctx = this.display.image.getContext("2d"), speed = Math.round(car.speed * (mph ? 2.237 : 3.6));
    const gear = car.frozen ? "N" : car.gear < 0 ? "R" : car.S.ev ? "D" : String(car.gear);
    const unit = mph ? "MPH" : "KM/H";
    ctx.fillStyle = "#10141b"; ctx.fillRect(0, 0, 432, 180);
    ctx.textAlign = "center";
    if (!this.digital) {
      dial(ctx, 92, speed, car.S.vmax * (mph ? 0.6214 : 1), unit);
      dial(ctx, 340, car.rpm, car.S.red, "RPM");
    }
    ctx.fillStyle = "#e5f2fc"; ctx.font = this.digital ? "700 82px sans-serif" : "700 48px sans-serif";
    ctx.fillText(speed, 216, 88);
    ctx.fillStyle = "#9aafbf"; ctx.font = "600 18px sans-serif"; ctx.fillText(unit, 216, 111);
    ctx.fillStyle = gear === "R" ? "#ffc36a" : "#d4e7f7";
    ctx.font = "700 27px sans-serif"; ctx.fillText(gear, 216, 152);
    this.display.needsUpdate = true;
  }

  dispose() { this.root.removeFromParent(); dispose(this.root); }
}
