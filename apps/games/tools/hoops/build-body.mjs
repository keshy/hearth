// Builds Hardwood's player body: node build-body.mjs <makehuman checkout> <output folder>
//
// From MakeHuman's CC0 base mesh, shape targets and skin weights this makes one skinned body in three
// builds (lean, athletic, heavy), a jersey and shorts shaped around it, and lighter index lists for
// phones. The 163 source bones are folded into the 26 the game animates.
//
// Output: body.json (layout, bones, joints per build) and body.bin (the buffers it points into).
// Needs meshoptimizer; run it from a folder that has it installed, or set NODE_PATH.
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error("usage: build-body.mjs <makehuman checkout> <output folder>");
const require = createRequire(path.join(process.cwd(), "x.js"));
const { MeshoptSimplifier } = await import(pathToFileURL(require.resolve("meshoptimizer")).href);
await MeshoptSimplifier.ready;

const data = path.join(src, "makehuman/data");
const DM = 0.1;                                   // source units are decimetres

// ---- Source mesh ------------------------------------------------------------------------------

const base = [], faces = [];
{
  let group = "";
  for (const line of fs.readFileSync(path.join(data, "3dobjs/base.obj"), "utf8").split("\n")) {
    const p = line.trim().split(/\s+/);
    if (p[0] === "v") base.push(+p[1], +p[2], +p[3]);
    else if (p[0] === "g") group = p[1];
    else if (p[0] === "f") faces.push({ group, v: p.slice(1).map((s) => parseInt(s, 10) - 1) });
  }
}
const count = base.length / 3;

const targets = new Map();
function target(name) {
  if (!targets.has(name)) {
    const list = [];
    for (const line of fs.readFileSync(path.join(data, "targets/macrodetails", `${name}.target`), "utf8").split("\n")) {
      if (!line || line[0] === "#") continue;
      const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
      if (Number.isFinite(z)) list.push([i, x, y, z]);
    }
    targets.set(name, list);
  }
  return targets.get(name);
}

/** muscle: 0 average to 1 full. weight: -1 least to 1 most. tall: how much of the long-limbed shape. */
function shape({ muscle, weight, tall }) {
  const v = Float64Array.from(base);
  const add = (name, k) => { if (k > 0) for (const [i, x, y, z] of target(name)) { v[i * 3] += x * k; v[i * 3 + 1] += y * k; v[i * 3 + 2] += z * k; } };
  for (const people of ["african", "asian", "caucasian"]) add(`${people}-male-young`, 1 / 3);
  const side = weight < 0 ? "minweight" : "maxweight";
  for (const [m, km] of [["averagemuscle", 1 - muscle], ["maxmuscle", muscle]])
    for (const [w, kw] of [["averageweight", 1 - Math.abs(weight)], [side, Math.abs(weight)]]) {
      add(`universal-male-young-${m}-${w}`, km * kw);
      add(`height/male-young-${m}-${w}-maxheight`, km * kw * tall);
    }
  let floor = Infinity;
  for (const f of faces) if (f.group === "body") for (const i of f.v) floor = Math.min(floor, v[i * 3 + 1]);
  for (let i = 0; i < count; i++) { v[i * 3] *= DM; v[i * 3 + 1] = (v[i * 3 + 1] - floor) * DM; v[i * 3 + 2] *= DM; }
  return v;
}

const BUILDS = {
  athletic: shape({ muscle: 0.75, weight: 0, tall: 0.45 }),
  lean: shape({ muscle: 0.5, weight: -0.65, tall: 0.45 }),
  heavy: shape({ muscle: 0.85, weight: 0.6, tall: 0.45 }),
};
const A = BUILDS.athletic;

// ---- Skeleton ---------------------------------------------------------------------------------

const rig = JSON.parse(fs.readFileSync(path.join(data, "rigs/default.mhskel"), "utf8"));
const weights = JSON.parse(fs.readFileSync(path.join(data, "rigs/default_weights.mhw"), "utf8")).weights;

// [name, parent, source bone whose head is the joint]
const BONES = [["hips", null, "root"], ["spine", "hips", "spine05"], ["chest", "spine", "spine03"], ["upperChest", "chest", "spine01"], ["neck", "upperChest", "neck01"], ["head", "neck", "head"]];
for (const s of ["L", "R"]) BONES.push(
  [`clavicle${s}`, "upperChest", `clavicle.${s}`], [`upperArm${s}`, `clavicle${s}`, `upperarm01.${s}`], [`foreArm${s}`, `upperArm${s}`, `lowerarm01.${s}`],
  [`hand${s}`, `foreArm${s}`, `wrist.${s}`], [`fingers${s}`, `hand${s}`, `finger3-1.${s}`], [`tips${s}`, `fingers${s}`, `finger3-2.${s}`],
  [`thigh${s}`, "hips", `upperleg01.${s}`], [`shin${s}`, `thigh${s}`, `lowerleg01.${s}`], [`foot${s}`, `shin${s}`, `foot.${s}`], [`toes${s}`, `foot${s}`, `toe1-1.${s}`],
);
const boneIndex = new Map(BONES.map(([n], i) => [n, i]));

/** Which game bone a source bone's skin follows. Anything unlisted follows its nearest listed ancestor. */
function follows(bone) {
  for (let b = bone; b; b = rig.bones[b].parent) {
    const s = b.endsWith(".L") ? "L" : b.endsWith(".R") ? "R" : "", n = b.replace(/\.[LR]$/, "");
    if (/^finger[2-5]-1$/.test(n)) return `fingers${s}`;
    if (/^finger[2-5]-[23]$/.test(n)) return `tips${s}`;
    if (/^(finger1-|metacarpal|wrist)/.test(n)) return `hand${s}`;
    if (/^toe/.test(n)) return `toes${s}`;
    const known = { root: "hips", spine05: "spine", spine04: "spine", spine03: "chest", spine02: "chest", spine01: "upperChest", neck01: "neck", neck02: "neck", neck03: "neck", head: "head" }[n];
    if (known) return known;
    if (n === "pelvis") return "hips";
    if (n === "clavicle" || n === "shoulder01") return `clavicle${s}`;
    if (n.startsWith("upperarm")) return `upperArm${s}`;
    if (n.startsWith("lowerarm")) return `foreArm${s}`;
    if (n.startsWith("upperleg")) return `thigh${s}`;
    if (n.startsWith("lowerleg")) return `shin${s}`;
    if (n === "foot") return `foot${s}`;
  }
  throw new Error(`no game bone for ${bone}`);
}

const skin = Array.from({ length: count }, () => new Map());
for (const [bone, list] of Object.entries(weights)) {
  const b = boneIndex.get(follows(bone));
  for (const [i, w] of list) skin[i].set(b, (skin[i].get(b) ?? 0) + w);
}

const jointsOf = (v) => BONES.map(([, , bone]) => {
  const ids = rig.joints[rig.bones[bone].head], p = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) p[k] += v[i * 3 + k] / ids.length;
  return p;
});
const joints = Object.fromEntries(Object.entries(BUILDS).map(([k, v]) => [k, jointsOf(v)]));
const at = (name) => joints.athletic[boneIndex.get(name)];

// The clothing guide mesh may carry no weights of its own: borrow them from the nearest skin.
const bodyVerts = [...new Set(faces.filter((f) => f.group === "body").flatMap((f) => f.v))];
let borrowed = 0;
for (const i of new Set(faces.filter((f) => f.group === "helper-tights").flatMap((f) => f.v))) {
  if (skin[i].size) continue;
  let best = -1, d = Infinity;
  for (const j of bodyVerts) {
    const q = (A[i * 3] - A[j * 3]) ** 2 + (A[i * 3 + 1] - A[j * 3 + 1]) ** 2 + (A[i * 3 + 2] - A[j * 3 + 2]) ** 2;
    if (q < d) { d = q; best = j; }
  }
  skin[i] = skin[best];
  borrowed++;
}
const mainBone = (i) => { let b = 0, m = -1; for (const [k, w] of skin[i]) if (w > m) { m = w; b = k; } return BONES[b][0]; };

// ---- Parts ------------------------------------------------------------------------------------
//
// A part is triangles over points { a, b, t }: a source vertex, or a point part way between two where
// a hem, neckline or armhole was cut. `place` turns points into positions for a build.

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mid = (f, k) => f.v.reduce((s, i) => s + A[i * 3 + k], 0) / f.v.length;
const J = (build, name) => joints[build][boneIndex.get(name)];
const rigJoint = (build, bone, end = "head") => {
  const ids = rig.joints[rig.bones[bone][end]], v = BUILDS[build];
  return [0, 1, 2].map((k) => ids.reduce((s, i) => s + v[i * 3 + k], 0) / ids.length);
};
const waist = at("spine")[1] + 0.03, knee = at("shinL")[1], hem = knee + 0.035, hipY = at("thighL")[1];
const shoulder = at("upperArmL"), neckAt = at("neck"), chestAt = at("chest"), headAt = at("head");

const triangles = (list) => list.flatMap(({ v: [a, b, c, d] }) => (d === undefined ? [[a, b, c]] : [[a, b, c], [a, c, d]]));

/** Keeps the side of the surface where every cut is positive, splitting triangles along the line. */
function cut(tris, ...cuts) {
  const points = [], ids = new Map();
  const point = (a, b, t) => {
    if (b < a) [a, b, t] = [b, a, 1 - t];
    if (t < 1e-4 || a === b) { b = a; t = 0; } else if (t > 1 - 1e-4) { a = b; t = 0; }
    const key = `${a}/${b}/${t.toFixed(5)}`;
    if (!ids.has(key)) { ids.set(key, points.length); points.push({ a, b, t }); }
    return ids.get(key);
  };
  let list = tris.map((t) => t.map((i) => point(i, i, 0)));
  const pos = (p) => [0, 1, 2].map((k) => mix(A[p.a * 3 + k], A[p.b * 3 + k], p.t));
  for (const f of cuts) {
    const val = new Map(), value = (i) => { if (!val.has(i)) val.set(i, f(...pos(points[i]))); return val.get(i); };
    const made = new Map();
    const between = (i, j) => {
      const key = i < j ? `${i}/${j}` : `${j}/${i}`;
      if (!made.has(key)) {
        const t = value(i) / (value(i) - value(j)), p = points[i], q = points[j];
        // A cut across an already cut edge is rare; the nearer source point is close enough.
        made.set(key, p.a === p.b && q.a === q.b ? point(p.a, q.a, t) : t < 0.5 ? i : j);
      }
      return made.get(key);
    };
    const next = [];
    for (const t of list) {
      const poly = [];
      for (let k = 0; k < 3; k++) {
        const i = t[k], j = t[(k + 1) % 3];
        if (value(i) >= 0) poly.push(i);
        if (value(i) >= 0 !== value(j) >= 0) poly.push(between(i, j));
      }
      for (let k = 2; k < poly.length; k++) if (poly[0] !== poly[k] && poly[0] !== poly[k - 1] && poly[k] !== poly[k - 1]) next.push([poly[0], poly[k - 1], poly[k]]);
    }
    list = next;
  }
  const used = new Map(), kept = [];
  const tri = list.map((t) => t.map((i) => { if (!used.has(i)) { used.set(i, kept.length); kept.push(points[i]); } return used.get(i); }));
  return { points: kept, tris: tri };
}

const positionsOf = (points, v) => { const p = new Float64Array(points.length * 3); points.forEach(({ a, b, t }, i) => { for (let k = 0; k < 3; k++) p[i * 3 + k] = mix(v[a * 3 + k], v[b * 3 + k], t); }); return p; };
const skinOf = ({ a, b, t }) => { const m = new Map(); for (const [i, k] of [[a, 1 - t], [b, t]]) if (k > 0) for (const [bone, w] of skin[i]) m.set(bone, (m.get(bone) ?? 0) + w * k); return m; };
function normalsFor(p, tris) {
  const n = new Float64Array(p.length);
  for (const [a, b, c] of tris) {
    const u = [0, 1, 2].map((k) => p[b * 3 + k] - p[a * 3 + k]), w = [0, 1, 2].map((k) => p[c * 3 + k] - p[a * 3 + k]);
    const x = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) n[i * 3 + k] += x[k];
  }
  for (let i = 0; i < n.length; i += 3) { const m = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= m; n[i + 1] /= m; n[i + 2] /= m; }
  return n;
}
/** Evens a surface out. `edge` is how freely its open edges move. */
function relax(p, tris, rounds, edge = 0) {
  const near = Array.from({ length: p.length / 3 }, () => new Map());
  for (const t of tris) for (let k = 0; k < 3; k++) { const i = t[k], j = t[(k + 1) % 3]; near[i].set(j, (near[i].get(j) ?? 0) + 1); near[j].set(i, (near[j].get(i) ?? 0) + 1); }
  const open = near.map((m) => [...m].filter(([, c]) => c === 1).map(([j]) => j));
  for (let r = 0; r < rounds; r++) {
    const from = p.slice();
    near.forEach((m, i) => {
      const list = open[i].length ? open[i] : [...m.keys()], k = open[i].length ? edge : 0.5;
      if (!k || !list.length) return;
      for (let a = 0; a < 3; a++) p[i * 3 + a] = mix(from[i * 3 + a], list.reduce((s, j) => s + from[j * 3 + a], 0) / list.length, k);
    });
  }
}

const parts = [];
/** uv(x, y, z) is read off the athletic build; u may wrap, and is split at the seam. */
function part(name, { points, tris }, place, uv, weigh = skinOf) {
  const shaped = Object.fromEntries(Object.keys(BUILDS).map((k) => [k, place(k)])), base = shaped.athletic;
  const normals = normalsFor(base, tris), ids = new Map(), verts = [], index = [];
  const at = points.map((_, i) => uv(base[i * 3], base[i * 3 + 1], base[i * 3 + 2]));
  for (const t of tris) {
    const us = t.map((i) => at[i][0]), wrap = Math.max(...us) - Math.min(...us) > 0.5;
    for (const i of t) {
      const u = wrap && at[i][0] < 0.5 ? at[i][0] + 1 : at[i][0], key = `${i}/${u > 1}`;
      if (!ids.has(key)) { ids.set(key, verts.length); verts.push({ i, u, t: at[i][1], w: weigh(points[i]) }); }
      index.push(ids.get(key));
    }
  }
  const spread = (p) => Float32Array.from({ length: verts.length * 3 }, (_, k) => p[verts[(k / 3) | 0].i * 3 + (k % 3)]);
  parts.push({ name, verts, index: Uint32Array.from(index), normals: spread(normals), positions: Object.fromEntries(Object.entries(shaped).map(([k, p]) => [k, spread(p)])) });
}
const turn = (x, z) => Math.atan2(z, x) / (2 * Math.PI) + 0.5;   // 0.75 is the front, 0.25 the back

// -- Skin. The head has its own half of the texture (v above 0.5), unrolled around it.
const bodyFaces = faces.filter((f) => f.group === "body");
const chin = headAt[1] - 0.06, crown = Math.max(...bodyVerts.map((i) => A[i * 3 + 1]));
const headUV = (x, y, z) => [turn(x, z - headAt[2] - 0.02), 0.5 + 0.5 * clamp01((y - chin) / (crown - chin))];
// Whatever cloth and shoes always cover is dropped, so it can never show through.
const covered = (f) => {
  const y = mid(f, 1), x = Math.abs(mid(f, 0)), all = (re) => f.v.every((i) => re.test(mainBone(i)));
  if (y < 0.075 && all(/^(foot|toes)/)) return true;
  if (!all(/^(hips|spine|chest|upperChest|thigh)/)) return false;
  return (y > hem + 0.13 && y < waist + 0.03) || (y >= waist && y < at("upperChest")[1] - 0.04 && x < shoulder[0] * 0.66);
};
const whole = (tris) => cut(tris);
{
  const list = triangles(bodyFaces.filter((f) => !covered(f)));
  const m = whole(list);
  part("skin", m, (k) => positionsOf(m.points, BUILDS[k]), (x, y, z) => (y > chin && Math.abs(x) < 0.14 ? headUV(x, y, z) : [clamp01(x / 2 + 0.5), 0.49 * clamp01(y / 2)]));
}

// -- Eyes: uv is the view of the eye from the front, pupil in the middle.
{
  const list = triangles(faces.filter((f) => /^helper-[lr]-eye$/.test(f.group))), m = whole(list);
  const eye = { 1: rigJoint("athletic", "eye.L"), [-1]: rigJoint("athletic", "eye.R") };
  const r = 0.0135;
  part("eyes", m, (k) => positionsOf(m.points, BUILDS[k]), (x, y, z) => { const c = eye[x > 0 ? 1 : -1]; return z < c[2] ? [0.02, 0.02] : [0.5 + (x - c[0]) / (2 * r) * 0.9, 0.5 + (y - c[1]) / (2 * r) * 0.9]; });
}

// -- Cloth, cut from the guide mesh and then hung.
const tights = triangles(faces.filter((f) => f.group === "helper-tights"));
const armhole = (x, y) => {                       // positive on the cloth side
  const dy = shoulder[1] + 0.045 - y, edge = shoulder[0] * mix(0.80, 1.02, smooth(0.02, 0.24, dy));
  return edge - Math.abs(x);
};
const neckCut = (x, y, z) => {
  const front = smooth(-0.03, 0.05, z - neckAt[2]), low = neckAt[1] - mix(0.005, 0.085, front), wide = 0.082;
  return Math.max(Math.abs(x) - wide, low + 0.09 * (x / wide) ** 2 * front + 0.02 * (x / wide) ** 2 - y);
};
const torso = tights.filter((t) => t.every((i) => !/^(foreArm|hand|fingers|tips|shin|foot|toes)/.test(mainBone(i))));

function hang(kind, m, build) {
  const v = BUILDS[build], p = positionsOf(m.points, v), body = p.slice(), n = normalsFor(p, m.tris);
  const cx = 0, cz = J(build, "chest")[2] + 0.01, chestY = J(build, "upperChest")[1] - 0.07;
  if (kind === "jersey") {
    // The widest the chest is in each direction; cloth falls from there rather than following the ribs.
    const wide = new Float64Array(48);
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1] - chestY) < 0.07 && Math.abs(p[i]) < 0.2) { const b = Math.floor(turn(p[i], p[i + 2] - cz) * 48) % 48; wide[b] = Math.max(wide[b], Math.hypot(p[i] - cx, p[i + 2] - cz)); }
    for (let r = 0; r < 4; r++) { const w = wide.slice(); wide.forEach((_, b) => { wide[b] = Math.max(w[b], (w[(b + 47) % 48] + w[b] * 2 + w[(b + 1) % 48]) / 4); }); }
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1], fall = smooth(chestY + 0.03, chestY - 0.12, y), tuck = smooth(waist + 0.075, waist - 0.02, y);
      const r = Math.hypot(p[i] - cx, p[i + 2] - cz), a = turn(p[i], p[i + 2] - cz) * 48 - 0.5, b = Math.floor(a), f = a - b;
      const w = mix(wide[(b + 48) % 48], wide[(b + 49) % 48], f);
      const loose = 0.010 + 0.010 * fall, want = Math.max(r + loose, mix(r + loose, w + 0.012, fall)), to = mix(want, r + 0.006, tuck);   // tucked in under the waistband
      for (const k of [0, 2]) p[i + k] += (p[i + k] - (k ? cz : cx)) * (to / r - 1) * (y > chestY + 0.03 ? 0 : 1);
      if (y > chestY + 0.03) for (let k = 0; k < 3; k++) p[i + k] += n[i + k] * 0.010;
    }
  } else {
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1], s = p[i] >= 0 ? 1 : -1, hip = J(build, s > 0 ? "thighL" : "thighR"), low = J(build, s > 0 ? "shinL" : "shinR");
      const leg = smooth(hipY + 0.02, hipY - 0.16, y), drop = clamp01((waist - y) / (waist - hem));
      for (let k = 0; k < 3; k++) p[i + k] += n[i + k] * (0.024 + 0.011 * drop) * (1 - leg);
      const t = clamp01((hip[1] - y) / (hip[1] - low[1])), ax = mix(hip[0], low[0], t) + s * 0.012 * t, az = mix(hip[2], low[2], t) + 0.004;
      const dx = body[i] - ax, dz = body[i + 2] - az, r = Math.hypot(dx, dz) || 1, to = Math.max(r + 0.020, mix(0.128, 0.142, drop) * (build === "heavy" ? 1.1 : build === "lean" ? 0.94 : 1));
      p[i] = mix(p[i], ax + (dx / r) * to, leg); p[i + 2] = mix(p[i + 2], az + (dz / r) * to, leg);
      if (y < hipY - 0.07) p[i] = s * Math.max(0.010, p[i] * s);
    }
  }
  relax(p, m.tris, kind === "jersey" ? 5 : 4, 0.35);
  for (let i = 0; i < p.length; i += 3) {           // never inside the body
    const d = (p[i] - body[i]) * n[i] + (p[i + 1] - body[i + 1]) * n[i + 1] + (p[i + 2] - body[i + 2]) * n[i + 2];
    if (d < 0.006) for (let k = 0; k < 3; k++) p[i + k] += n[i + k] * (0.006 - d);
  }
  return p;
}
const jersey = cut(torso, (x, y) => y - (waist - 0.035), armhole, neckCut);
const shorts = cut(torso, (x, y) => waist + 0.012 - y, (x, y) => y - hem);
const jerseyTop = neckAt[1] + 0.02, jerseyLow = waist - 0.02;
part("jersey", jersey, (k) => hang("jersey", jersey, k), (x, y, z) => [turn(x, z - chestAt[2]), (jerseyTop - y) / (jerseyTop - jerseyLow)]);
part("shorts", shorts, (k) => hang("shorts", shorts, k), (x, y, z) => [turn(x, z - chestAt[2]), clamp01((waist - y) / (waist - hem))]);

// -- Hair: the scalp, lifted. The game lifts it further for fuller styles.
{
  const ear = headAt[1] + 0.045;
  const line = (x, y, z) => {
    const f = clamp01((z - headAt[2] + 0.03) / 0.13);     // 0 at the ears and behind, 1 at the forehead
    return y - mix(ear - 0.035 + 0.02 * smooth(-0.04, 0.02, z - headAt[2]), crown - 0.062, smooth(0.1, 0.75, f));
  };
  const list = triangles(bodyFaces.filter((f) => f.v.every((i) => mainBone(i) === "head" && Math.abs(A[i * 3]) < 0.083)));
  const m = cut(list, line);
  part("hair", m, (k) => { const p = positionsOf(m.points, BUILDS[k]), n = normalsFor(p, m.tris); relax(p, m.tris, 2, 0.3); return p.map((x, i) => x + n[i] * 0.005); }, headUV);
}

// -- Socks, from the shin.
{
  const list = triangles(bodyFaces.filter((f) => f.v.every((i) => /^(shin|foot)/.test(mainBone(i)))));
  const top = 0.235, m = cut(list, (x, y) => top - y, (x, y) => y - 0.07);
  part("socks", m, (k) => { const p = positionsOf(m.points, BUILDS[k]), n = normalsFor(p, m.tris); return p.map((x, i) => x + n[i] * 0.004); }, (x, y) => [0.5, (y - 0.07) / (top - 0.07)]);
}

// -- Shoes: outlines stacked from the sole to the collar, wrapped round the foot.
{
  const RINGS = 15, ROUND = 28, points = [], tris = [];
  const box = (build, s) => {
    const v = BUILDS[build], list = bodyVerts.filter((i) => v[i * 3] * s > 0 && v[i * 3 + 1] < 0.06 && /^(foot|toes)/.test(mainBone(i)));
    const lo = (k) => Math.min(...list.map((i) => v[i * 3 + k])), hi = (k) => Math.max(...list.map((i) => v[i * 3 + k]));
    const ankle = J(build, s > 0 ? "footL" : "footR");
    // The foot points along the line from heel to toe, turned out a little.
    const toes = list.filter((i) => v[i * 3 + 2] > hi(2) - 0.05), heel = list.filter((i) => v[i * 3 + 2] < lo(2) + 0.04);
    const mean = (l) => l.reduce((a, i) => a + v[i * 3], 0) / l.length;
    return { z0: lo(2) - 0.012, z1: hi(2) + 0.014, x0: mean(heel), x1: mean(toes), ankle };
  };
  const place = (build) => {
    const p = [];
    for (const s of [1, -1]) {
      const b = box(build, s), len = b.z1 - b.z0;
      for (let r = 0; r < RINGS; r++) {
        const h = r / (RINGS - 1), y = [0, 0.004, 0.018, 0.028, 0.031, 0.040, 0.052, 0.064, 0.076, 0.089, 0.102, 0.116, 0.130, 0.140, 0.139][r];
        const sole = r <= 3 ? [0.94, 1.03, 1.03, 1.01][r] : 1;
        const front = y < 0.034 ? 1 : 1 - 0.56 * smooth(0.036, 0.112, y) ** 0.8;
        const back = 0.03 * smooth(0.03, 0.1, y) - 0.012 * smooth(0.1, 0.14, y), thin = r === RINGS - 1 ? 0.86 : 1;
        for (let k = 0; k < ROUND; k++) {
          const a = (k / ROUND) * 2 * Math.PI, c = Math.cos(a), sn = Math.sin(a);
          const z01 = mix(back, front, 0.5 + 0.5 * c * thin), along = clamp01(z01);
          // Widest at the ball, waisted at the arch, round at the heel.
          const width = 0.036 + 0.016 * smooth(0.25, 0.68, along) - 0.004 * smooth(0.75, 1, along);
          const lift = smooth(0.112, 0.036, y) * 0.2 + 0.8, wide = width * sole * (y > 0.034 ? mix(0.88, 1, lift) : 1) * thin;
          const side = Math.sign(sn) * Math.abs(sn) ** 0.72;
          p.push(mix(b.x0, b.x1, along) + side * wide, y + (y < 0.03 ? 0.010 * smooth(0.86, 1, along) : 0), b.z0 + len * z01);
        }
      }
      p.push(mix(b.x0, b.x1, 0.5), 0, b.z0 + len * 0.5);
    }
    return Float64Array.from(p);
  };
  const size = RINGS * ROUND + 1, b = { 1: box("athletic", 1), [-1]: box("athletic", -1) };
  const flat = place("athletic");
  for (const [f, s] of [[0, 1], [1, -1]]) {
    const o = f * size;
    for (let r = 0; r < RINGS - 1; r++) for (let k = 0; k < ROUND; k++) { const i = o + r * ROUND + k, j = o + r * ROUND + (k + 1) % ROUND; tris.push([i, j, i + ROUND], [j, j + ROUND, i + ROUND]); }
    for (let k = 0; k < ROUND; k++) tris.push([o + size - 1, o + (k + 1) % ROUND, o + k]);
    for (let i = 0; i < size; i++) {
      const y = flat[(o + i) * 3 + 1], along = (flat[(o + i) * 3 + 2] - b[s].z0) / (b[s].z1 - b[s].z0), S = s > 0 ? "L" : "R";
      const toe = smooth(0.62, 0.78, along), shin = smooth(0.095, 0.14, y) * 0.75;
      points.push({ weights: new Map([[boneIndex.get(`toes${S}`), toe], [boneIndex.get(`shin${S}`), (1 - toe) * shin], [boneIndex.get(`foot${S}`), (1 - toe) * (1 - shin)]].filter(([, w]) => w > 0)) });
    }
  }
  part("shoes", { points, tris }, place, (x, y, z) => { const c = b[x > 0 ? 1 : -1]; return [clamp01((z - c.z0) / (c.z1 - c.z0)) * 0.49, y / 0.14]; }, (p) => p.weights);
}

const landmarks = Object.fromEntries([["eyeL", rigJoint("athletic", "eye.L")], ["eyeR", rigJoint("athletic", "eye.R")], ["jaw", rigJoint("athletic", "jaw", "tail")], ["mouth", rigJoint("athletic", "oris05", "tail")]].map(([k, p]) => [k, headUV(...p)]));

// ---- Pack -------------------------------------------------------------------------------------

const chunks = [];
let size = 0;
function put(array) {
  const pad = (4 - (size % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; }
  const at = size;
  chunks.push(Buffer.from(array.buffer, array.byteOffset, array.byteLength));
  size += array.byteLength;
  return { at, length: array.length };
}

const EXTENT = 1.25;                              // metres a 16-bit position can reach from (0, 1, 0)
const pack = (p, delta) => Int16Array.from(p, (x, k) => Math.round(((x - (!delta && k % 3 === 1 ? 1 : 0)) / EXTENT) * 32767));
const layout = parts.map((p) => {
  const n = p.verts.length, uv = new Float32Array(n * 2), nrm = new Int8Array(n * 3), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
  p.verts.forEach(({ u, t, w: held }, k) => {
    uv[k * 2] = u; uv[k * 2 + 1] = t;
    for (let a = 0; a < 3; a++) nrm[k * 3 + a] = Math.round(p.normals[k * 3 + a] * 127);
    const top = [...held].sort((a, b) => b[1] - a[1]).slice(0, 4), sum = top.reduce((s, w) => s + w[1], 0) || 1;
    let left = 255;
    top.forEach(([b, w], j) => { si[k * 4 + j] = b; sw[k * 4 + j] = Math.round((w / sum) * 255); left -= sw[k * 4 + j]; });
    sw[k * 4] += left;
  });
  const base = p.positions.athletic;
  const lods = [p.index];
  for (const [ratio, error] of [[0.45, 0.01], [0.18, 0.03]]) {
    const goal = Math.floor((p.index.length * ratio) / 3) * 3;
    lods.push(p.index.length < 600 ? p.index : MeshoptSimplifier.simplify(p.index, base, 3, goal, error, ["LockBorder"])[0]);
  }
  return {
    name: p.name, vertices: n, triangles: lods.map((l) => l.length / 3),
    position: put(pack(base)), normal: put(nrm), uv: put(uv), skinIndex: put(si), skinWeight: put(sw),
    lean: put(pack(p.positions.lean.map((x, k) => x - base[k]), true)), heavy: put(pack(p.positions.heavy.map((x, k) => x - base[k]), true)),
    index: lods.map((l) => put(n < 65536 ? Uint16Array.from(l) : l)),
  };
});

const height = (v) => bodyVerts.reduce((m, i) => Math.max(m, v[i * 3 + 1]), 0);
const round = (p) => p.map((x) => +x.toFixed(5));
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "body.bin"), Buffer.concat(chunks));
fs.writeFileSync(path.join(out, "body.json"), JSON.stringify({
  extent: EXTENT, landmarks, bones: BONES.map(([name, parent]) => ({ name, parent: parent === null ? -1 : boneIndex.get(parent) })),
  height: Object.fromEntries(Object.entries(BUILDS).map(([k, v]) => [k, +height(v).toFixed(4)])),
  joints: Object.fromEntries(Object.entries(joints).map(([k, j]) => [k, j.map(round)])), parts: layout,
}));

console.log("heights", Object.fromEntries(Object.entries(BUILDS).map(([k, v]) => [k, height(v).toFixed(3)])), "| cloth weights borrowed", borrowed);
for (const p of layout) console.log(p.name.padEnd(7), "vertices", p.vertices, "triangles", p.triangles.join(" / "));
console.log("unweighted vertices", parts.map((p) => p.verts.filter(({ w }) => !w.size).length).join(","), "| size", (size / 1024).toFixed(0), "KB");
for (const n of ["hips", "neck", "upperArmL", "handL", "thighL", "shinL", "footL"]) console.log(n.padEnd(10), round(at(n)).join(", "));
