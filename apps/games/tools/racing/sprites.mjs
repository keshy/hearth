// Tree and grass sprites from Poly Haven's scanned plants (CC0).
// Usage: RACE_NODE=... node sprites.mjs http://localhost:8123 OUT_DIR [id ...]
// then: python sprites.py OUT_DIR ../../site/racing/assets/plants
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.RACE_NODE)("playwright-core");
const JOBS = [
  { id: "spruce", src: "fir_tree_01", nodes: ["fir_tree_01_a_LOD0"], h: 2048, tint: [.72, .86, .62] },
  { id: "young", src: "fir_sapling_medium", nodes: ["fir_sapling_medium_a_LOD0"], h: 1536, tint: [.95, 1.1, .75] },
  { id: "snowfir", src: "fir_sapling_medium", nodes: ["fir_sapling_medium_b_LOD0"], h: 1536, snow: .95 },
  { id: "beech", src: "tree_small_02", h: 1536 },
  { id: "olive", src: "island_tree_01", h: 1536 },
  { id: "tropic", src: "jacaranda_tree", h: 1536, tint: [1, 1.05, .8] },
  { id: "palm", h: 1536 },
  { id: "bush", src: "shrub_02", nodes: ["shrub_02_a", "shrub_02_b", "shrub_02_c", "shrub_02_d"], clump: 44, h: 768, el: 12, tint: [.8, 1.05, .6] },
  { id: "scrub", src: "searsia_lucida", nodes: ["searsia_lucida_a_LOD0", "searsia_lucida_b_LOD0", "searsia_lucida_c_LOD0", "searsia_lucida_d_LOD0"], variants: 1, h: 768, el: 14 },
  { id: "grass", src: "grass_medium_02", nodes: ["grass_medium_02_c", "grass_medium_02_d", "grass_medium_02_e", "grass_medium_02_b"], variants: 1, views: 4, h: 768, el: 10 },
];
const [, , base, out, ...only] = process.argv;
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--js-flags=--max-old-space-size=8000"] });
for (const j of JOBS) {
  if (only.length && !only.includes(j.id)) continue;
  const p = await b.newPage(); p.on("console", (m) => /error/i.test(m.type()) && !/404/.test(m.text()) && console.log(">", m.text().slice(0, 300)));
  await p.goto(`${base}/tools/sprites.html`); await p.waitForFunction(() => document.title === "ready");
  try {
    const r = await p.evaluate((j) => window.shoot(j), j);
    r.out.forEach((d, i) => fs.writeFileSync(`${out}/${j.id}_${i >> 1}_${i & 1 ? "n" : "c"}.png`, Buffer.from(d.split(",")[1], "base64")));
    delete r.out; fs.writeFileSync(`${out}/${j.id}.json`, JSON.stringify(r)); console.log(j.id, JSON.stringify(r));
  } catch (e) { console.log("!!", j.id, String(e).slice(0, 300)); }
  await p.close();
}
await b.close();
