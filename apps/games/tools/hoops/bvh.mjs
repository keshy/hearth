// Reads a CMU motion file and puts it on Hardwood's skeleton.
import fs from "node:fs";

// ---- Quaternions as [x, y, z, w] ----------------------------------------------------------------
export const mul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
export const inv = ([x, y, z, w]) => [-x, -y, -z, w];
export const unit = (q) => { const m = Math.hypot(...q) || 1; return q.map((v) => v / m); };
export const rotate = (q, v) => mul(mul(q, [...v, 0]), inv(q)).slice(0, 3);
export const axis = (k, a) => { const q = [0, 0, 0, Math.cos(a / 2)]; q[k] = Math.sin(a / 2); return q; };
export const between = (a, b) => {
  const u = unit(a), v = unit(b), d = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  return unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0], 1 + d]);
};
const sub = (a, b) => a.map((v, i) => v - b[i]);

export function readBVH(file) {
  const [head, tail] = fs.readFileSync(file, "utf8").split("MOTION");
  const joints = [], stack = [];
  let current = null, end = false;
  for (const raw of head.split("\n")) {
    const p = raw.trim().split(/\s+/);
    if (p[0] === "ROOT" || p[0] === "JOINT") { current = { name: p[1], parent: stack.at(-1) ?? null, offset: null, channels: [] }; joints.push(current); }
    else if (p[0] === "End") end = true;
    else if (p[0] === "{") { if (!end) stack.push(current); }
    else if (p[0] === "}") { if (end) end = false; else stack.pop(); }
    else if (p[0] === "OFFSET" && !end) current.offset = p.slice(1).map(Number);
    else if (p[0] === "CHANNELS") current.channels = p.slice(2);
  }
  const lines = tail.trim().split("\n"), step = Number(lines[1].split(":")[1]);
  const frames = lines.slice(2).map((l) => l.trim().split(/\s+/).map(Number));
  return { joints, frames, rate: Math.round(1 / step) };
}

const AXES = { X: 0, Y: 1, Z: 2 };
/** World rotation and position of every joint, in file units. */
function pose(bvh, frame) {
  const out = new Map();
  let c = 0;
  for (const j of bvh.joints) {
    let q = [0, 0, 0, 1], at = j.offset.slice();
    if (!j.parent) at = [0, 0, 0];
    for (const ch of j.channels) {
      const v = frame[c++], k = AXES[ch[0]];
      if (ch.endsWith("position")) at[k] += v; else q = mul(q, axis(k, (v * Math.PI) / 180));
    }
    const up = j.parent && out.get(j.parent);
    out.set(j, up ? { q: mul(up.q, q), p: rotate(up.q, at).map((v, i) => v + up.p[i]) } : { q, p: at });
  }
  return out;
}

// Game bone -> [source joint, the source joint it points to, the game bone it points to]
const MAP = {
  hips: ["hip"], spine: ["abdomen"], chest: ["chest"], upperChest: ["chest"], neck: ["neck"], head: ["head"],
};
for (const [s, r] of [["L", "l"], ["R", "r"]]) Object.assign(MAP, {
  [`clavicle${s}`]: [`${r}Collar`], [`upperArm${s}`]: [`${r}Shldr`, `${r}ForeArm`, `foreArm${s}`], [`foreArm${s}`]: [`${r}ForeArm`, `${r}Hand`, `hand${s}`],
  [`hand${s}`]: [`${r}Hand`, null, null], [`thigh${s}`]: [`${r}Thigh`, `${r}Shin`, `shin${s}`], [`shin${s}`]: [`${r}Shin`, `${r}Foot`, `foot${s}`], [`foot${s}`]: [`${r}Foot`],
});

/**
 * Every frame as { hips: [x, y, z], q: { bone: local rotation } } at `rate` frames a second, in metres
 * on the athletic build (2.056 m tall), with the feet on the floor.
 */
export function retarget(bvh, body, rate = 30) {
  const by = new Map(bvh.joints.map((j) => [j.name, j]));
  const index = new Map(body.bones.map((b, i) => [b.name, i])), rest = body.joints.athletic;
  const names = body.bones.map((b) => b.name).filter((n) => MAP[n]);
  // Turns our rest pose (arms lowered) into theirs (arms straight out), bone by bone.
  const align = {};
  for (const n of names) {
    const [, to, ours] = MAP[n];
    align[n] = to ? between(sub(rest[index.get(ours)], rest[index.get(n)]), by.get(to).offset) : null;
  }
  for (const s of ["L", "R"]) { align[`hand${s}`] = align[`foreArm${s}`]; }
  const ourLeg = rest[index.get("thighL")][1] - rest[index.get("footL")][1];
  const leg = Math.hypot(...by.get("lShin").offset) + Math.hypot(...by.get("lFoot").offset);
  const scale = ourLeg / leg;

  const step = bvh.rate / rate, frames = [];
  for (let f = 0; f < bvh.frames.length; f += step) {
    const p = pose(bvh, bvh.frames[Math.round(f)] ?? bvh.frames.at(-1)), world = {}, q = {};
    for (const n of names) {
      const j = p.get(by.get(MAP[n][0]));
      world[n] = align[n] ? mul(j.q, align[n]) : j.q;
      if (n === "chest") {                          // their one chest joint is shared by two of ours
        const low = p.get(by.get("abdomen")).q, d = low.reduce((s, v, i) => s + v * j.q[i], 0) < 0 ? -1 : 1;
        world[n] = unit(low.map((v, i) => v + j.q[i] * d));
      }
      const up = body.bones[index.get(n)].parent;
      q[n] = unit(up < 0 ? world[n] : mul(inv(world[body.bones[up].name]), world[n]));
    }
    frames.push({ hips: p.get(by.get("hip")).p.map((v) => v * scale), q });
  }
  // The floor is where the lowest foot usually is.
  const low = frames.map((fr) => { const w = worldOf(body, fr); return Math.min(w.footL.p[1], w.footR.p[1]); }).sort((a, b) => a - b);
  const drop = low[Math.floor(low.length * 0.1)] - rest[index.get("footL")][1];
  for (const fr of frames) fr.hips[1] -= drop;
  return frames;
}

/** World position and rotation of each game bone in a retargeted frame. */
export function worldOf(body, { hips, q }) {
  const out = {}, rest = body.joints.athletic;
  body.bones.forEach((b, i) => {
    const local = q[b.name] ?? [0, 0, 0, 1];
    if (b.parent < 0) { out[b.name] = { p: hips, q: local }; return; }
    const up = out[body.bones[b.parent].name], at = rotate(up.q, sub(rest[i], rest[b.parent]));
    out[b.name] = { p: at.map((v, k) => v + up.p[k]), q: mul(up.q, local) };
  });
  return out;
}
