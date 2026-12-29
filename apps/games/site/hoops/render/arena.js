// The building: court, hoops, crowd, lights and scoreboard. Everything is drawn or modelled here.
import * as THREE from "../vendor/three.module.js";
import { COURT } from "../sim/court.js";
import { ink } from "./look.js";

const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const APRON = 2.6, FLOOR_X = COURT.halfLength + APRON, FLOOR_Z = COURT.halfWidth + APRON;
const FONT = '"Avenir Next Condensed", "Roboto Condensed", "Arial Narrow", Impact, sans-serif';

// ---- Court -------------------------------------------------------------------------------------------

function drawCourt(team, size) {
  const W = size, H = Math.round((size * FLOOR_Z) / FLOOR_X), k = W / (FLOOR_X * 2), c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d");
  const { paint, wood, pattern } = team.court, base = new THREE.Color("#dcae74").lerp(new THREE.Color("#a8703e"), wood);
  const X = (x) => (x + FLOOR_X) * k, Z = (z) => (z + FLOOR_Z) * k, col = (dl) => "#" + base.clone().multiplyScalar(1 + dl).getHexString();
  // Boards: 6 cm strips of maple in uneven lengths.
  g.fillStyle = col(0); g.fillRect(0, 0, W, H);
  const strip = 0.075 * k;
  for (let r = 0, y = 0; y < H; r++, y += strip) for (let x = -hash(r) * 1.6 * k, i = 0; x < W; i++) {
    const l = (0.7 + hash(r * 31 + i) * 1.5) * k, v = (hash(r * 17 + i * 7) - 0.5) * 0.17;
    const alt = pattern === "parquet" ? ((Math.floor((x / k) / 1.5) + Math.floor(y / k / 1.5)) % 2 ? 0.05 : -0.05) : 0;
    g.fillStyle = col(v + alt); g.fillRect(x, y, l, strip + 0.6);
    g.fillStyle = "rgba(60,30,8,.20)"; g.fillRect(x, y, 1, strip);
    if (size > 2000) { g.fillStyle = `rgba(80,42,14,${0.03 + hash(i + r * 3) * 0.05})`; for (let n = 0; n < 3; n++) g.fillRect(x, y + hash(n + i * 5 + r) * strip, l, 0.8); }
    x += l;
  }
  // A quiet pattern in the stain, inside the arcs.
  g.save(); g.globalAlpha = 0.10; g.strokeStyle = g.fillStyle = paint; g.lineWidth = 0.09 * k;
  g.beginPath(); g.rect(X(-COURT.halfLength), Z(-COURT.halfWidth), COURT.halfLength * 2 * k, COURT.halfWidth * 2 * k); g.clip();
  if (pattern === "rays") for (let i = 0; i < 48; i += 2) { g.beginPath(); g.moveTo(X(0), Z(0)); g.arc(X(0), Z(0), 20 * k, (i / 48) * 2 * Math.PI, ((i + 1) / 48) * 2 * Math.PI); g.fill(); }
  if (pattern === "stripes") for (let x = -15; x < 15; x += 1.6) g.fillRect(X(x), 0, 0.8 * k, H);
  if (pattern === "slash") for (let x = -26; x < 26; x += 1.5) { g.beginPath(); g.moveTo(X(x), Z(8)); g.lineTo(X(x + 9), Z(-8)); g.lineWidth = 0.6 * k; g.stroke(); }
  if (pattern === "hex") for (let r = -7; r < 8; r++) for (let q = -11; q < 12; q++) { g.beginPath(); for (let i = 0; i < 7; i++) g.lineTo(X(q * 1.4 + (r % 2 ? 0.7 : 0) + 0.74 * Math.sin((i * Math.PI) / 3)), Z(r * 1.21 + 0.74 * Math.cos((i * Math.PI) / 3))); g.stroke(); }
  if (pattern === "waves") for (let z = -8; z < 9; z += 0.9) { g.beginPath(); for (let x = -15; x <= 15; x += 0.25) g.lineTo(X(x), Z(z + Math.sin(x * 0.9 + z) * 0.35)); g.stroke(); }
  if (pattern === "peaks") for (const s of [1, -1]) { g.beginPath(); g.moveTo(X(-15), Z(s * 8)); for (let i = 0; i <= 24; i++) g.lineTo(X(-15 + i * 1.25), Z(s * (i % 2 ? 2.4 + hash(i) * 2 : 6))); g.lineTo(X(15), Z(s * 8)); g.fill(); }
  if (pattern === "herringbone") for (let x = -15; x < 15; x += 1) for (let z = -8; z < 8; z += 0.5) { g.lineWidth = 0.05 * k; g.beginPath(); g.moveTo(X(x), Z(z)); g.lineTo(X(x + 0.5), Z(z + 0.5)); g.lineTo(X(x + 1), Z(z)); g.stroke(); }
  if (pattern === "stars") for (let i = 0; i < 90; i++) star(g, X((hash(i) - 0.5) * 28), Z((hash(i + 99) - 0.5) * 15), (0.15 + hash(i + 5) * 0.35) * k);
  g.restore();

  // Painted border and lanes.
  g.fillStyle = paint;
  g.fillRect(0, 0, W, Z(-COURT.halfWidth)); g.fillRect(0, Z(COURT.halfWidth), W, H); g.fillRect(0, 0, X(-COURT.halfLength), H); g.fillRect(X(COURT.halfLength), 0, W, H);
  g.globalAlpha = 0.93;
  for (const s of [1, -1]) g.fillRect(Math.min(X(s * COURT.freeThrowX), X(s * COURT.halfLength)), Z(-COURT.laneHalfWidth), (COURT.halfLength - COURT.freeThrowX) * k, COURT.laneHalfWidth * 2 * k);
  g.globalAlpha = 1;

  // Centre mark: the team's initials in a ring, ours rather than anyone's logo.
  g.fillStyle = paint; g.beginPath(); g.arc(X(0), Z(0), 1.83 * k, 0, 7); g.fill();
  g.strokeStyle = team.colors.trim; g.lineWidth = 0.12 * k; g.beginPath(); g.arc(X(0), Z(0), 1.6 * k, 0, 7); g.stroke();
  const word = (t, x, z, px, turn, color, most) => { g.save(); g.translate(X(x), Z(z)); g.rotate(turn); g.font = `800 ${px * k}px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = color; const w = g.measureText(t).width; if (most && w > most * k) g.scale((most * k) / w, 1); g.fillText(t, 0, px * k * 0.04); g.restore(); };
  word(team.short, 0, 0, 1.5, 0, ink(paint) === "#ffffff" ? "#ffffff" : "#15161a", 2.5);
  for (const s of [1, -1]) word((s > 0 ? team.name : team.city).toUpperCase(), s * (COURT.halfLength + 1.0), 0, 1.25, s * Math.PI / 2, ink(paint), 12);
  word("HARDWOOD", -7.4, COURT.halfWidth + 1.05, 0.95, 0, ink(paint)); word(team.city.toUpperCase(), 7.4, COURT.halfWidth + 1.05, 0.95, 0, ink(paint));

  // Lines, 5 cm.
  g.strokeStyle = "#f7f5f0"; g.lineWidth = 0.055 * k;
  const line = (a, b, c1, d) => { g.beginPath(); g.moveTo(X(a), Z(b)); g.lineTo(X(c1), Z(d)); g.stroke(); };
  g.strokeRect(X(-COURT.halfLength), Z(-COURT.halfWidth), COURT.halfLength * 2 * k, COURT.halfWidth * 2 * k);
  line(0, -COURT.halfWidth, 0, COURT.halfWidth);
  for (const r of [0.61, 1.83]) { g.beginPath(); g.arc(X(0), Z(0), r * k, 0, 7); g.stroke(); }
  const meet = COURT.rimX - Math.sqrt(COURT.arcRadius ** 2 - COURT.cornerZ ** 2), swing = Math.asin(COURT.cornerZ / COURT.arcRadius);
  for (const s of [1, -1]) {
    const arc = (x, r, from, to, dash) => { g.setLineDash(dash ? [0.3 * k, 0.3 * k] : []); g.beginPath(); g.arc(X(x), Z(0), r * k, from, to); g.stroke(); g.setLineDash([]); }, back = s > 0 ? Math.PI : 0;
    g.strokeRect(Math.min(X(s * COURT.freeThrowX), X(s * COURT.halfLength)), Z(-COURT.laneHalfWidth), (COURT.halfLength - COURT.freeThrowX) * k, COURT.laneHalfWidth * 2 * k);
    arc(s * COURT.freeThrowX, 1.83, back - Math.PI / 2, back + Math.PI / 2); arc(s * COURT.freeThrowX, 1.83, back + Math.PI / 2, back + Math.PI * 1.5, true);
    arc(s * COURT.rimX, COURT.restricted, back - Math.PI / 2, back + Math.PI / 2);
    arc(s * COURT.rimX, COURT.arcRadius, back - swing, back + swing);
    for (const z of [1, -1]) { line(s * COURT.halfLength, z * COURT.cornerZ, s * meet, z * COURT.cornerZ); for (const x of [12.2, 11.0, 10.1, 9.2]) line(s * x, z * COURT.laneHalfWidth, s * x, z * (COURT.laneHalfWidth + 0.2)); }
    for (const z of [1, -1]) line(s * 5.9, z * COURT.halfWidth, s * 5.9, z * (COURT.halfWidth - 0.9));
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  return t;
}
function star(g, x, y, r) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = (i * Math.PI) / 5 - Math.PI / 2, q = i % 2 ? r * 0.42 : r; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); }

/** The floor, with the players and lights mirrored softly in the varnish. */
class Floor {
  constructor(team, quality) {
    this.on = quality.mirror > 0;
    this.material = new THREE.MeshStandardMaterial({ map: drawCourt(team, quality.court), roughness: 0.34, metalness: 0, envMapIntensity: 0.32 });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_X * 2, FLOOR_Z * 2), this.material);
    this.mesh.rotation.x = -Math.PI / 2; this.mesh.receiveShadow = true;
    this.camera = new THREE.PerspectiveCamera(); this.matrix = new THREE.Matrix4();
    if (!this.on) return;
    this.target = new THREE.WebGLRenderTarget(quality.mirror, quality.mirror / 2, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.material.onBeforeCompile = (s) => {
      s.uniforms.mirror = { value: this.target.texture }; s.uniforms.mirrorMatrix = { value: this.matrix };
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nuniform mat4 mirrorMatrix; varying vec4 vMirror; varying vec3 vWorld;").replace("#include <project_vertex>", "#include <project_vertex>\nvec4 mw = modelMatrix * vec4(transformed, 1.0); vWorld = mw.xyz; vMirror = mirrorMatrix * mw;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D mirror; varying vec4 vMirror; varying vec3 vWorld;").replace("#include <opaque_fragment>", `
        vec2 mu = vMirror.xy / vMirror.w;
        float graze = 1.0 - clamp(dot(normalize(cameraPosition - vWorld), vec3(0.0, 1.0, 0.0)), 0.0, 1.0);
        float strength = 0.07 + 0.38 * pow(graze, 3.0);
        // Boards aren't perfectly flat: each one tilts the reflection a hair.
        float board = fract(sin(floor(vWorld.z / 0.075) * 91.7) * 437.5) - 0.5;
        mu.x += board * 0.0035;
        vec3 seen = textureLod(mirror, mu, 1.2).rgb * 0.45 + textureLod(mirror, mu + vec2(0.0, 0.006), 2.6).rgb * 0.33 + textureLod(mirror, mu - vec2(0.0, 0.006), 3.4).rgb * 0.22;
        outgoingLight = outgoingLight * (1.0 - strength * 0.35) + seen * strength;
        #include <opaque_fragment>`);
    };
  }

  /** Draws the room upside down, for the varnish to show. Call before the main render. */
  reflect(renderer, scene, camera, hide) {
    if (!this.on) return;
    const m = this.camera;
    m.projectionMatrix.copy(camera.projectionMatrix); m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    m.matrixAutoUpdate = false;
    const flip = new THREE.Matrix4().makeScale(1, -1, 1);
    // Mirroring twice (world and view) keeps triangles the right way round.
    m.matrixWorld.copy(flip).multiply(camera.matrixWorld).multiply(flip); m.matrixWorldInverse.copy(m.matrixWorld).invert();
    this.matrix.set(0.5, 0, 0, 0.5, 0, -0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    this.mesh.visible = false; for (const h of hide) h.visible = false;
    const shadows = renderer.shadowMap.autoUpdate, tone = renderer.toneMapping;
    renderer.shadowMap.autoUpdate = false; renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(this.target); renderer.clear(); renderer.render(scene, m); renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = shadows; renderer.toneMapping = tone;
    this.mesh.visible = true; for (const h of hide) h.visible = true;
  }
}

// ---- Hoops -------------------------------------------------------------------------------------------------

class Hoop {
  constructor(side, team) {
    this.side = side; this.group = new THREE.Group(); this.swish = 0; this.shake = 0; this.push = 0;
    const steel = new THREE.MeshStandardMaterial({ color: "#2a2d33", roughness: 0.45, metalness: 0.6 }), orange = new THREE.MeshStandardMaterial({ color: "#e8481c", roughness: 0.35, metalness: 0.3 }), white = new THREE.MeshStandardMaterial({ color: "#f5f5f5", roughness: 0.5 }), pad = new THREE.MeshStandardMaterial({ color: team.court.paint, roughness: 0.75 });
    const add = (geo, mat, x, y, z, parent = this.group) => { const m = new THREE.Mesh(geo, mat); m.position.set(x * side, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    // Stand, behind the baseline.
    add(new THREE.BoxGeometry(2.0, 0.55, 1.1), pad, 16.4, 0.28, 0); add(new THREE.BoxGeometry(0.36, 2.4, 0.42), pad, 15.7, 1.4, 0);
    const arm = add(new THREE.BoxGeometry(2.9, 0.16, 0.2), steel, 14.55, 3.0, 0); arm.rotation.z = -side * 0.23;
    this.head = new THREE.Group(); this.group.add(this.head);
    const glass = add(new THREE.BoxGeometry(0.03, 1.067, 1.829), new THREE.MeshPhysicalMaterial({ color: "#dfeef4", roughness: 0.04, transparent: true, opacity: 0.17, envMapIntensity: 1.6, depthWrite: false }), COURT.boardX + 0.016, 3.433, 0, this.head); glass.castShadow = false;
    const edge = (h, d, y, z, w = 0.045) => add(new THREE.BoxGeometry(w, h, d), white, COURT.boardX + 0.012, y, z, this.head);
    edge(0.05, 1.83, 3.945, 0); edge(0.05, 1.83, 2.92, 0); edge(1.067, 0.05, 3.433, 0.9); edge(1.067, 0.05, 3.433, -0.9);
    edge(0.05, 0.61, 3.52, 0, 0.034); edge(0.05, 0.61, 3.11, 0, 0.034); edge(0.45, 0.05, 3.315, 0.28, 0.034); edge(0.45, 0.05, 3.315, -0.28, 0.034);
    add(new THREE.BoxGeometry(0.07, 0.07, 1.86), pad, COURT.boardX + 0.02, 2.885, 0, this.head);
    // Lights round the board that come on with the horn.
    this.glow = new THREE.MeshBasicMaterial({ color: "#ff2a1a", transparent: true, opacity: 0 });
    for (const [h, d, y, z] of [[0.03, 1.8, 3.98, 0], [1.0, 0.03, 3.433, 0.935], [1.0, 0.03, 3.433, -0.935]]) add(new THREE.BoxGeometry(0.05, h, d), this.glow, COURT.boardX, y, z, this.head).castShadow = false;
    this.rim = new THREE.Group(); this.rim.position.set(COURT.rimX * side, COURT.rimHeight, 0); this.head.add(this.rim);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(COURT.rimRadius + 0.004, COURT.rimTube, 10, 48), orange); ring.rotation.x = Math.PI / 2; ring.castShadow = true; this.rim.add(ring);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.16), orange); plate.position.x = side * 0.3; this.rim.add(plate);
    // Net: rings of knots joined in diamonds.
    this.rows = 7; this.round = 12;
    const idx = []; for (let r = 0; r < this.rows - 1; r++) for (let i = 0; i < this.round; i++) { const a = r * this.round + i, b = (r + 1) * this.round; idx.push(a, b + (r % 2 ? (i + 1) % this.round : i), a, b + (r % 2 ? i : (i + this.round - 1) % this.round)); }
    this.net = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0042, 0.0042, 1, 5), new THREE.MeshStandardMaterial({ color: "#f6f6f2", roughness: 0.9 }), idx.length / 2); this.net.frustumCulled = false; this.net.castShadow = true; this.links = idx; this.rim.add(this.net);
    this.knots = Array.from({ length: this.rows * this.round }, () => new THREE.Vector3());
    this.weave(0);
  }

  weave(time) {
    const s = this.swish, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3(), mid = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    for (let r = 0; r < this.rows; r++) for (let i = 0; i < this.round; i++) {
      const t = r / (this.rows - 1), a = ((i + (r % 2 ? 0.5 : 0)) / this.round) * Math.PI * 2, wave = Math.sin(time * 19 - t * 4.5) * s;
      const rad = THREE.MathUtils.lerp(COURT.rimRadius, 0.125, t ** 0.75) + wave * 0.055 * t, y = -0.43 * t + Math.max(0, wave) * 0.17 * t * t;
      this.knots[r * this.round + i].set(Math.cos(a) * rad + this.push * t * 0.05, y, Math.sin(a) * rad + Math.sin(time * 9) * s * 0.03 * t);
    }
    for (let i = 0; i < this.links.length; i += 2) { const a = this.knots[this.links[i]], b = this.knots[this.links[i + 1]]; d.copy(b).sub(a); const l = d.length(); m.compose(mid.copy(a).add(b).multiplyScalar(0.5), q.setFromUnitVectors(up, d.divideScalar(l)), one.set(1, l, 1)); this.net.setMatrixAt(i / 2, m); }
    this.net.instanceMatrix.needsUpdate = true;
  }

  update(dt, time) {
    if (this.shake > 0.001) { this.shake *= Math.exp(-dt * 4.5); this.head.rotation.z = Math.sin(time * 34) * this.shake * 0.006 * this.side; this.rim.rotation.z = Math.sin(time * 41) * this.shake * 0.03; }
    if (this.swish > 0.004) { this.swish *= Math.exp(-dt * 3.4); this.weave(time); }
    this.glow.opacity = Math.max(0, this.glow.opacity - dt * 0.45);
  }
}

// ---- Crowd ---------------------------------------------------------------------------------------------------

function personGeometry() {
  // Sitting torso, thighs and a head in one small mesh; `part` says which colour each point takes.
  const pieces = [[new THREE.CapsuleGeometry(0.17, 0.30, 2, 6), 0, 0.42, 0, 0], [new THREE.SphereGeometry(0.105, 7, 5), 0, 0.83, 0.02, 1], [new THREE.BoxGeometry(0.34, 0.13, 0.42), 0, 0.16, 0.2, 2], [new THREE.SphereGeometry(0.112, 7, 3, 0, 7, 0, 1.4), 0, 0.85, -0.005, 3], [new THREE.CapsuleGeometry(0.05, 0.30, 1, 5), 0.21, 0.42, 0.08, 4], [new THREE.CapsuleGeometry(0.05, 0.30, 1, 5), -0.21, 0.42, 0.08, 4]];
  const pos = [], nor = [], part = [], idx = [];
  for (const [g, x, y, z, k] of pieces) { const o = pos.length / 3, p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z); nor.push(n.getX(i), n.getY(i), n.getZ(i)); part.push(k); } for (const i of g.index.array) idx.push(i + o); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute("part", new THREE.Float32BufferAttribute(part, 1)); g.setIndex(idx);
  return g;
}

class Crowd {
  constructor(team, quality, away) {
    this.group = new THREE.Group(); this.uniforms = { time: { value: 0 }, joy: { value: 0 }, hush: { value: 0.1 } };
    const seats = [], step = quality.crowd, rows = [];
    // Two tiers of rows round the floor, rounded at the corners.
    for (let r = 0; r < 30; r++) { const upper = r >= 17; rows.push({ out: 1.6 + r * 0.86 + (upper ? 2.6 : 0), y: 0.12 + r * 0.40 + (r > 4 ? (r - 4) * 0.08 : 0) + (upper ? 2.4 + (r - 17) * 0.16 : 0) }); }
    const steps = new THREE.MeshStandardMaterial({ color: "#22252c", roughness: 0.95 });
    rows.forEach(({ out, y }, r) => {
      const hx = FLOOR_X + out, hz = FLOOR_Z + out, arc = Math.min(out + 0.6, 9), path = loop(hx, hz, arc);
      const shape = path.map(([x, z]) => new THREE.Vector2(x, z)), inner = loop(hx - 0.44, hz - 0.44, Math.max(0.2, arc - 0.44)).map(([x, z]) => new THREE.Vector2(x, z)).reverse();
      const s = new THREE.Shape(shape); s.holes.push(new THREE.Path(inner));
      const geo = new THREE.ExtrudeGeometry(s, { depth: 0.46, bevelEnabled: false, curveSegments: 4 }); geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, steps); m.position.y = y; m.receiveShadow = r < 6; this.group.add(m);
      // Seats along it, with aisles.
      let d = 0; const total = path.length;
      for (let i = 0; i < total; i++) {
        const [ax, az] = path[i], [bx, bz] = path[(i + 1) % total], l = Math.hypot(bx - ax, bz - az);
        for (let t = d; t < l; t += 0.56) {
          const x = ax + ((bx - ax) * t) / l, z = az + ((bz - az) * t) / l, angle = Math.atan2(z, x), aisle = Math.abs(((angle / (Math.PI * 2)) * 26 + 100) % 1 - 0.5) < 0.045;
          if (aisle || (r < 3 && z < 0 && Math.abs(x) < 12.5) || (r < 1 && z > 0 && Math.abs(x) < 14)) continue;       // aisles, benches and the camera side
          if (hash(x * 3.1 + z * 7.7) < 0.07 || hash(x * 9.3 + z * 1.7 + r) > step) continue;
          seats.push([x, y, z, Math.atan2(-x * 0.5, -z)]);
        }
        d = 0;
      }
    });
    // The benches, in team colours and lit like the court.
    for (const [t, s] of [[team, -1], [away, 1]]) for (let i = 0; i < 12; i++) if (hash(i * 5.3 + s) > 0.12) seats.push([s * (4.2 + i * 0.62), 0.34, -FLOOR_Z + 0.62, (hash(i + s) - 0.5) * 0.5, t.colors.main]);
    const geo = personGeometry(), n = seats.length;
    this.material = new THREE.MeshLambertMaterial({ color: "#ffffff" });
    this.material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float part; attribute vec4 who; attribute vec3 shirt; uniform float time, joy, hush; varying vec3 vShirt;").replace("#include <begin_vertex>", `
        vec3 transformed = vec3(position);
        float keen = who.x, beat = time * (5.0 + who.y * 4.0) + who.y * 40.0;
        float up = smoothstep(keen * 0.9, keen * 0.9 + 0.25, joy);
        // Standing up: the head, arms and shoulders rise, and the torso stretches down into legs.
        float legs = step(1.5, part) * step(part, 2.5), foot = (1.0 - step(0.5, part)) * (1.0 - step(0.4, position.y));
        transformed.y += up * (0.36 + 0.10 * abs(sin(beat))) * (1.0 - legs) * (1.0 - foot);
        transformed.z *= 1.0 - up * 0.7 * legs;
        transformed.x += sin(time * (0.7 + who.y) + who.y * 30.0) * 0.022 * position.y * (1.0 + hush);
        if (part > 3.5) { float a = up * (0.75 + 0.25 * sin(beat * 1.1)); transformed.y += a * 0.52; transformed.x *= 1.0 + a * 0.35; }
        vec3 skin = mix(vec3(0.86, 0.62, 0.46), vec3(0.25, 0.14, 0.09), who.z);
        vShirt = part < 0.5 || part > 3.5 ? shirt : part < 1.5 ? skin : part < 2.5 ? vec3(0.09, 0.10, 0.14) : mix(vec3(0.03), vec3(0.30, 0.18, 0.08), who.w);
        vShirt = mix(vShirt, vec3(0.09, 0.10, 0.14), foot * up);
        // House lights are down: the stands fade the higher they go.
        vec3 seat = instanceMatrix[3].xyz; vShirt *= seat.y > 0.3 && seat.y < 0.38 && abs(seat.x) < 12.0 && seat.z > -10.0 ? 1.0 : mix(0.46, 0.17, smoothstep(0.5, 11.0, seat.y));`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vShirt;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vShirt;");
    };
    const mesh = new THREE.InstancedMesh(geo, this.material, n), who = new Float32Array(n * 4), shirt = new Float32Array(n * 3), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3();
    const colors = [team.colors.main, team.colors.main, team.colors.main, team.colors.second, team.colors.trim, "#d8d8d8", "#2c2f38", "#7d8696", "#93482f"].map((c) => new THREE.Color(c));
    seats.forEach(([x, y, z, a, own], i) => {
      const k = 0.92 + hash(i * 3) * 0.16; m.compose(p.set(x, y, z), q.setFromAxisAngle(up, a), one.set(k, k, k)); mesh.setMatrixAt(i, m);
      who.set([hash(i), hash(i + 0.5), hash(i + 0.25), hash(i + 0.75)], i * 4);
      const c = own ? new THREE.Color(own) : colors[Math.floor(hash(i * 1.7) * colors.length)], v = own ? 1 : 0.7 + hash(i * 2.3) * 0.4; shirt.set([c.r * v, c.g * v, c.b * v], i * 3);
    });
    geo.setAttribute("who", new THREE.InstancedBufferAttribute(who, 4)); geo.setAttribute("shirt", new THREE.InstancedBufferAttribute(shirt, 3));
    mesh.frustumCulled = false; this.group.add(mesh); this.count = n; this.joy = 0;
  }
  cheer(amount) { this.joy = Math.max(this.joy, amount); }
  update(dt, time) { this.joy = Math.max(0, this.joy - dt * 0.28); this.uniforms.time.value = time; this.uniforms.joy.value += (Math.min(1.1, this.joy) - this.uniforms.joy.value) * Math.min(1, dt * 7); }
}

function loop(hx, hz, r) {
  const out = [];
  for (const [cx, cz, a] of [[hx - r, hz - r, 0], [-hx + r, hz - r, 1], [-hx + r, -hz + r, 2], [hx - r, -hz + r, 3]]) for (let i = 0; i <= 5; i++) { const t = (a + i / 5) * (Math.PI / 2); out.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]); }
  return out;
}

// ---- The whole building -----------------------------------------------------------------------------------------

export class Arena {
  constructor(renderer, teams, quality) {
    const [home, away] = teams;
    this.teams = teams; this.quality = quality; this.time = 0; this.group = new THREE.Group();
    this.floor = new Floor(home, quality); this.group.add(this.floor.mesh);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), new THREE.MeshStandardMaterial({ color: "#15171c", roughness: 0.9 })); under.rotation.x = -Math.PI / 2; under.position.y = -0.03; this.group.add(under);
    this.hoops = { 1: new Hoop(1, home), [-1]: new Hoop(-1, home) }; this.group.add(this.hoops[1].group, this.hoops[-1].group);
    this.crowd = new Crowd(home, quality, away); this.group.add(this.crowd.group);
    this.boards(home); this.furniture(home, away); this.lights(renderer, quality);
  }

  lights(renderer, quality) {
    // What shiny things reflect: a dark room with banks of lights in the roof.
    const room = new THREE.Scene(), panel = (w, d, x, y, z, power) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(power, power * 0.98, power * 0.94) })); m.position.set(x, y, z); room.add(m); };
    room.add(new THREE.Mesh(new THREE.SphereGeometry(60, 24, 12), new THREE.MeshBasicMaterial({ color: "#171b24", side: THREE.BackSide })));
    for (const x of [-14, -5, 5, 14]) for (const z of [-9, 9]) panel(6, 1.6, x, 19, z, 17);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), new THREE.MeshBasicMaterial({ color: "#a87444" })); ground.rotation.x = -Math.PI / 2; ground.position.y = -2; room.add(ground);
    const gen = new THREE.PMREMGenerator(renderer); this.env = gen.fromScene(room, 0.02).texture; gen.dispose();
    this.sky = new THREE.HemisphereLight("#e6eeff", "#8a5c36", 0.85); this.group.add(this.sky);
    this.key = new THREE.DirectionalLight("#fff6e8", 2.7); this.key.position.set(5, 21, 9); this.key.castShadow = quality.shadow > 0; this.group.add(this.key, this.key.target);
    Object.assign(this.key.shadow.camera, { left: -11, right: 11, top: 10, bottom: -10, near: 4, far: 40 }); this.key.shadow.mapSize.set(quality.shadow || 512, quality.shadow || 512); this.key.shadow.normalBias = 0.025; this.key.shadow.radius = 3;
    this.fill = new THREE.DirectionalLight("#dfe8ff", 1.15); this.fill.position.set(-9, 15, -13); this.group.add(this.fill);
    const lamp = new THREE.MeshBasicMaterial({ color: "#fffaf0", fog: false });
    for (const z of [-10, 10]) for (let x = -16; x <= 16; x += 4) { const m = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.15, 0.7), lamp); m.position.set(x, 18.5, z); this.group.add(m); }
    const truss = new THREE.MeshStandardMaterial({ color: "#1b1e25", roughness: 0.8 });
    for (const z of [-10, 0, 10]) { const m = new THREE.Mesh(new THREE.BoxGeometry(48, 0.35, 0.35), truss); m.position.set(0, 18.85, z); this.group.add(m); }
  }

  /** Ribbon boards at courtside and the big scoreboard overhead. */
  boards(home) {
    const c = Object.assign(document.createElement("canvas"), { width: 2048, height: 64 }), g = c.getContext("2d");
    this.ribbon = { g, map: new THREE.CanvasTexture(c) }; this.ribbon.map.colorSpace = THREE.SRGBColorSpace; this.ribbon.map.wrapS = THREE.RepeatWrapping;
    this.say(`${home.city} ${home.name}`, home.colors);
    const led = new THREE.MeshBasicMaterial({ map: this.ribbon.map, toneMapped: false }); led.color.setScalar(0.85); this.led = led;
    const strip = (w, x, y, z, turn, h = 0.8) => { const geo = new THREE.PlaneGeometry(w, h); geo.attributes.uv.array.forEach((v, i, all) => { if (i % 2 === 0) all[i] = (v * w) / 22; }); const m = new THREE.Mesh(geo, led); m.position.set(x, y, z); m.rotation.y = turn; this.group.add(m); };
    strip(24, 0, 0.45, -FLOOR_Z - 0.55, 0); strip(13, FLOOR_X + 0.6, 0.45, 0, -Math.PI / 2); strip(13, -FLOOR_X - 0.6, 0.45, 0, Math.PI / 2);
    strip(54, 0, 9.35, -FLOOR_Z - 16.9, 0, 0.9); strip(38, FLOOR_X + 16.9, 9.35, 0, -Math.PI / 2, 0.9); strip(38, -FLOOR_X - 16.9, 9.35, 0, Math.PI / 2, 0.9);
    const s = Object.assign(document.createElement("canvas"), { width: 1024, height: 512 }); this.big = { g: s.getContext("2d"), map: new THREE.CanvasTexture(s), shown: "" }; this.big.map.colorSpace = THREE.SRGBColorSpace;
    this.cube = new THREE.Group(); const face = new THREE.MeshBasicMaterial({ map: this.big.map, toneMapped: false });
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(i % 2 ? 4.4 : 6.6, 3.3), face), a = (i * Math.PI) / 2; m.position.set(Math.sin(a) * 3.32, 0, Math.cos(a) * 2.22); m.rotation.y = a; this.cube.add(m); }
    const shell = new THREE.Mesh(new THREE.BoxGeometry(6.6, 3.5, 4.4), new THREE.MeshStandardMaterial({ color: "#14161b", roughness: 0.6 })); this.cube.add(shell); this.cube.position.set(0, 13.6, 0); this.group.add(this.cube);
  }

  say(text, colors) {
    const { g, map } = this.ribbon; g.fillStyle = colors.main; g.fillRect(0, 0, 2048, 64);
    g.font = `800 46px ${FONT}`; g.textBaseline = "middle"; g.fillStyle = ink(colors.main); const t = `${text.toUpperCase()}   ◆   `, w = g.measureText(t).width, n = Math.max(1, Math.round(2048 / w));
    for (let i = 0; i < n; i++) g.fillText(t, (i * 2048) / n, 35, 2048 / n);
    map.needsUpdate = true;
  }

  scoreboard(game) {
    const mm = Math.floor(game.clock / 60), ss = Math.floor(game.clock % 60), text = `${game.score.join()}|${game.period}|${mm}:${ss}|${Math.ceil(game.shotClock)}`;
    if (text === this.big.shown) return; this.big.shown = text;
    const { g, map } = this.big, [h, a] = this.teams; g.fillStyle = "#07080b"; g.fillRect(0, 0, 1024, 512);
    const side = (t, x, s) => { g.fillStyle = t.colors.main; g.fillRect(x, 0, 400, 130); g.fillStyle = ink(t.colors.main); g.font = `800 100px ${FONT}`; g.textAlign = "center"; g.fillText(t.short, x + 200, 102); g.fillStyle = "#fff"; g.font = `800 250px ${FONT}`; g.fillText(s, x + 200, 365); };
    g.textBaseline = "alphabetic"; side(h, 0, game.score[0]); side(a, 624, game.score[1]);
    g.fillStyle = "#ffb52e"; g.font = `800 96px ${FONT}`; g.fillText(`${mm}:${String(ss).padStart(2, "0")}`, 512, 230, 215); g.font = `800 64px ${FONT}`; g.fillStyle = "#fff"; g.fillText(game.period > game.quarters ? "OT" : `Q${game.period}`, 512, 90);
    g.fillStyle = "#ff4b34"; g.font = `800 110px ${FONT}`; g.fillText(Math.ceil(game.shotClock), 512, 360);
    map.needsUpdate = true;
  }

  furniture(home, away) {
    const seat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.7 }), box = new THREE.BoxGeometry(0.48, 0.45, 0.5), back = new THREE.BoxGeometry(0.48, 0.5, 0.08);
    // Benches on the far side, and the table between them.
    [[home, -1], [away, 1]].forEach(([t, s]) => { const mat = seat(t.colors.main); for (let i = 0; i < 12; i++) { const x = s * (4.2 + i * 0.62), z = -FLOOR_Z + 0.55; for (const [g, y, dz] of [[box, 0.24, 0], [back, 0.7, -0.24]]) { const m = new THREE.Mesh(g, mat); m.position.set(x, y, z + dz); m.castShadow = true; this.group.add(m); } } });
    const table = new THREE.Mesh(new THREE.BoxGeometry(6, 0.8, 0.7), new THREE.MeshStandardMaterial({ color: home.court.paint, roughness: 0.6 })); table.position.set(0, 0.4, -FLOOR_Z + 0.6); table.castShadow = true; this.group.add(table);
    for (const x of [-1, 1]) { const geo = new THREE.PlaneGeometry(2.9, 0.66); geo.attributes.uv.array.forEach((v, i, all) => { if (i % 2 === 0) all[i] = (v * 2.9) / 18; }); const m = new THREE.Mesh(geo, this.led); m.position.set(x * 1.47, 0.42, -FLOOR_Z + 0.96); this.group.add(m); }
  }

  /** Reacts to something that happened in the game. */
  on(e, game) {
    if (e.type === "score") { const h = this.hoops[game.side(e.team)] ?? this.hoops[1]; h.swish = e.kind === "dunk" ? 1.5 : 1; h.push = -h.side; if (e.kind === "dunk") h.shake = 1.6; this.crowd.cheer(e.team === 0 ? (e.kind === "dunk" || e.points === 3 ? 1.05 : e.kind === "free" ? 0.2 : 0.55) : 0.12); }
    if (e.type === "rim" || e.type === "board") this.hoops[e.side].shake = Math.max(this.hoops[e.side].shake, Math.min(0.8, e.speed * 0.12));
    if (e.type === "block" || e.type === "steal") this.crowd.cheer(e.player.team === 0 ? 0.75 : 0.1);
    if (e.type === "horn") { this.hoops[1].glow.opacity = this.hoops[-1].glow.opacity = 1; this.crowd.cheer(e.final && game.score[0] > game.score[1] ? 1.1 : 0.3); }
    if (e.type === "score" && game.score[e.team] % 2 === 0) this.say(e.player ? e.player.data.name : this.teams[e.team].name, this.teams[e.team].colors);
  }

  update(dt, game, focus) {
    this.time += dt; this.hoops[1].update(dt, this.time); this.hoops[-1].update(dt, this.time); this.crowd.update(dt, this.time);
    this.ribbon.map.offset.x = (this.time * 0.02) % 1; this.scoreboard(game);
    // Shadows stay sharp by covering only the end being played.
    const x = THREE.MathUtils.clamp(focus.x, -7, 7); this.key.position.set(x + 5, 21, 9); this.key.target.position.set(x, 0, 0);
  }

  reflect(renderer, scene, camera) { this.floor.reflect(renderer, scene, camera, [this.crowd.group]); }
}
