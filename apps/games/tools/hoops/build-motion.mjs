// Packs the motion capture: node build-motion.mjs <folder of CMU .bvh files> <assets folder with body.json>
//
// Output: motion.json (clips and their marks) and motion.bin, 30 frames a second. Each frame is the hip
// position (3 x int16, in steps of `unit` metres), a contact byte, a spare byte, then one
// int16 quaternion per moving bone. Clips start at the origin; the game mirrors them for the other hand.
import fs from "node:fs";
import path from "node:path";
import { readBVH, retarget, worldOf } from "./bvh.mjs";

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error("usage: build-motion.mjs <bvh folder> <assets folder>");
const RATE = 30, UNIT = 0.0005;                   // metres per step: +/-16 m
const body = JSON.parse(fs.readFileSync(path.join(out, "body.json"), "utf8"));

// [kind, take, first frame, last frame, name for one-off actions]. Chosen by eye from filmstrips.
const CLIPS = [
  ["idle", "102_22", 1, 20], ["idle", "124_04", 1, 22], ["idle", "124_04", 160, 181], ["idle", "06_15", 102, 122],
  ["run", "102_03", 1, 38], ["run", "102_04", 1, 41], ["run", "102_05", 1, 27], ["run", "102_10", 1, 24], ["run", "102_11", 1, 43],
  ["run", "102_13", 1, 38], ["run", "102_14", 1, 49], ["run", "102_15", 1, 44], ["run", "102_18", 14, 57], ["run", "102_19", 9, 56],
  ["run", "102_20", 86, 151], ["run", "102_22", 20, 61], ["run", "102_30", 1, 53], ["run", "102_31", 1, 57], ["run", "102_32", 1, 76],
  ["dribble", "06_02", 40, 165], ["dribble", "06_03", 24, 131], ["dribble", "06_04", 1, 99], ["dribble", "06_06", 1, 100],
  ["dribble", "06_08", 1, 85], ["dribble", "06_12", 24, 305], ["dribble", "06_13", 60, 1226],
  ["defend", "102_24", 12, 81], ["defend", "102_25", 22, 74], ["defend", "102_26", 6, 112], ["defend", "102_28", 1, 170],
  ["act", "124_05", 66, 140, "jumper"], ["act", "124_03", 90, 162, "setshot"], ["act", "124_04", 86, 166, "freethrow"],
  ["act", "06_15", 40, 108, "jumper2"], ["act", "06_14", 40, 100, "jumper3"], ["act", "124_06", 56, 124, "layup"], ["act", "102_29", 40, 80, "fake"],
];

const moving = body.bones.map((b) => b.name).filter((n) => !/^(fingers|tips|toes)/.test(n));
const rest = body.joints.athletic, idx = (n) => body.bones.findIndex((b) => b.name === n), ankle = rest[idx("footL")][1];
const takes = new Map(), clips = [], buffers = [];
let total = 0;

for (const [kind, take, from, to, name] of CLIPS) {
  if (!takes.has(take)) takes.set(take, retarget(readBVH(path.join(src, `${take}.bvh`)), body, RATE));
  const frames = takes.get(take).slice(from, to + 1), n = frames.length, world = frames.map((f) => worldOf(body, f));
  const [ox, , oz] = frames[0].hips;
  const speed = (bone, i) => { const a = world[Math.max(0, i - 1)][bone].p, b = world[Math.min(n - 1, i + 1)][bone].p; return (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * RATE) / (Math.min(n - 1, i + 1) - Math.max(0, i - 1)); };

  const buf = Buffer.alloc(n * (8 + moving.length * 8));
  const down = { L: [], R: [] }, last = {};
  frames.forEach((f, i) => {
    let o = i * (8 + moving.length * 8), contact = 0;
    [f.hips[0] - ox, f.hips[1], f.hips[2] - oz].forEach((v, k) => buf.writeInt16LE(Math.round(v / UNIT), o + k * 2));
    ["L", "R"].forEach((s, k) => { const on = world[i][`foot${s}`].p[1] < ankle + 0.075 && speed(`foot${s}`, i) < 1.1; down[s].push(on); if (on) contact |= 1 << k; });
    buf.writeUInt8(contact, o + 6);
    o += 8;
    for (const b of moving) {
      let q = f.q[b];
      if (last[b] && q.reduce((s, v, k) => s + v * last[b][k], 0) < 0) q = q.map((v) => -v);
      last[b] = q;
      q.forEach((v, k) => buf.writeInt16LE(Math.round(v * 32767), o + k * 2));
      o += 8;
    }
  });

  const clip = { kind, take, start: total, frames: n };
  if (kind === "act") {
    clip.name = name;
    // Release: the shooting hand at its highest. In the air: both ankles clear of the floor around it.
    let top = 0;
    for (let i = 1; i < n; i++) if (world[i].handR.p[1] > world[top].handR.p[1]) top = i;
    const air = (i) => Math.min(world[i].footL.p[1], world[i].footR.p[1]) > ankle + 0.07;
    let up = top, land = top;
    while (up > 0 && air(up - 1)) up--;
    while (land < n - 1 && air(land + 1)) land++;
    clip.marks = { release: top, up: air(top) ? up : null, land: air(top) ? land + 1 : null };
    clip.rise = +(Math.max(...frames.map((f) => f.hips[1])) - frames[0].hips[1]).toFixed(2);
    clip.reach = +world[top].handR.p[1].toFixed(2);
  }
  clips.push(clip);
  buffers.push(buf);
  total += n;
  const planted = (down.L.filter(Boolean).length + down.R.filter(Boolean).length) / (2 * n);
  console.log(kind.padEnd(8), take.padEnd(7), String(n).padStart(5), `planted ${(planted * 100).toFixed(0)}%`.padEnd(13), name ? `${name} ${JSON.stringify(clip.marks)} rise ${clip.rise} m, hand at ${clip.reach} m` : "");
}

fs.writeFileSync(path.join(out, "motion.bin"), Buffer.concat(buffers));
fs.writeFileSync(path.join(out, "motion.json"), JSON.stringify({ rate: RATE, unit: UNIT, bones: moving, stride: 8 + moving.length * 8, frames: total, clips }));
console.log(`${total} frames, ${(total / RATE).toFixed(0)} s, ${(Buffer.concat(buffers).length / 1024).toFixed(0)} KB`);
