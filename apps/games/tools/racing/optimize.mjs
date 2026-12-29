// Makes the game's two versions of each car: full (your car, the garage) and
// light (rivals further off). Usage: node optimize.mjs IN_DIR OUT_DIR [id ...]
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(process.env.RACE_NODE ?? import.meta.url);
const { NodeIO, Logger } = await import(require.resolve("@gltf-transform/core"));
const { ALL_EXTENSIONS } = await import(require.resolve("@gltf-transform/extensions"));
const { dedup, prune, weld, textureCompress, meshopt, getBounds } = await import(require.resolve("@gltf-transform/functions"));
const { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } = await import(require.resolve("meshoptimizer"));
const sharp = require("sharp");
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;

const [, , IN, OUT, ...only] = process.argv;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
// How much of the triangle budget each material deserves.
const WEIGHT = { paint: 3, glass: 2, lens: 1.4, headlight: 1, taillight: 1, rim: 1.1, chrome: 1, gloss: 1, carbon: 1, matte: .7, interior: .5, tyre: .45, caliper: .5, disc: .4, indicator: .8 };

// Only these may be simplified roughly when the budget is tight.
const SMALL = new Set(["interior", "tyre", "disc", "caliper", "matte"]);

function simplify(doc, budget, maxErr, crease) {
  const prims = [];
  for (const n of doc.getRoot().listNodes()) {
    if (!n.getMesh()) continue;
    for (const p of n.getMesh().listPrimitives()) prims.push({ p, t: p.getIndices().getCount() / 3, kind: p.getMaterial().getName().split(":")[0] });
  }
  // Share the budget by weight * sqrt(size), handing back what small parts don't need.
  let left = budget, open = prims.map((q) => ({ ...q, w: (WEIGHT[q.kind] ?? .7) * Math.sqrt(q.t) }));
  const goal = new Map();
  for (let i = 0; i < 8 && open.length; i++) {
    const W = open.reduce((a, q) => a + q.w, 0), next = [];
    let used = 0;
    for (const q of open) { const g = left * q.w / W; if (g >= q.t) { goal.set(q.p, q.t); used += q.t; } else next.push(q); }
    if (next.length === open.length) { for (const q of open) goal.set(q.p, left * q.w / W); break; }
    left -= used; open = next;
  }
  let total = 0;
  for (const { p, kind } of prims) {
    const pos = p.getAttribute("POSITION"), nor = p.getAttribute("NORMAL");
    const P = new Float32Array(pos.getArray()), N = new Float32Array(nor.getArray()), I = new Uint32Array(p.getIndices().getArray());
    const g = Math.max(12, Math.floor(goal.get(p))) * 3;
    let R = I;
    if (g < I.length) {
      const scale = MeshoptSimplifier.getScale(P, 3);
      [R] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, N, 3, [crease, crease, crease], null, g, maxErr / scale, []);
      if (SMALL.has(kind) && R.length > g * 2) [R] = MeshoptSimplifier.simplifySloppy(I, P, 3, null, g, maxErr * 4 / scale);
      if (!R.length) R = I.slice(0, 3);
    }
    p.getIndices().setArray(new Uint32Array(R));
    total += R.length / 3;
  }
  return total;
}

fs.mkdirSync(OUT, { recursive: true });
const ids = only.length ? only : fs.readdirSync(IN).filter((f) => f.endsWith(".glb")).map((f) => f.slice(0, -4));
for (const id of ids) {
  const line = [id];
  for (const [suffix, budget, err, tex] of [["", 130000, .0025, 1024], [".lo", 20000, .009, 256]]) {
    const doc = (await io.read(path.join(IN, id + ".glb"))).setLogger(new Logger(Logger.Verbosity.ERROR));
    const order = new Map(doc.getRoot().listNodes().map((n, i) => [n.getName(), i]));
    if (suffix) for (const n of doc.getRoot().listNodes()) if (/\|(interior|disc|caliper)/.test(n.getName())) n.dispose();
    const vis = JSON.parse(fs.readFileSync(path.join(IN, id + ".vis.json"), "utf8"));
    doc.getRoot().listNodes().forEach((n) => {
      const key = order.get(n.getName());
      if (!n.getMesh() || !vis[key]) return;
      const bits = Buffer.from(vis[key], "base64"), p = n.getMesh().listPrimitives()[0], I = p.getIndices().getArray(), keep = [];
      for (let f = 0; f < I.length / 3; f++) if (bits[f >> 3] >> (f & 7) & 1) keep.push(I[f * 3], I[f * 3 + 1], I[f * 3 + 2]);
      if (keep.length) p.getIndices().setArray(new Uint32Array(keep)); else n.dispose();
    });
    await doc.transform(prune(), dedup(), weld());
    let n = simplify(doc, budget, err, suffix ? .4 : .8);
    // The light one has to be light: loosen until it is.
    for (let e = err * 1.5; suffix && n > 45000 && e < .035; e *= 1.5) n = simplify(doc, budget, e, .2);
    await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: "webp", resize: [tex, tex], quality: 82 }), meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    const f = path.join(OUT, id + suffix + ".glb");
    await io.write(f, doc);
    line.push(`${Math.round(n / 1000)}k ${(fs.statSync(f).size / 1e6).toFixed(2)}MB`);
  }
  console.log(line.join("  "));
}
