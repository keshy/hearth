// node visible.mjs BASE_URL CARS_URL_PATH DIR [id ...]: writes DIR/<id>.vis.json
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.RACE_NODE ?? import.meta.url)("playwright-core");
const [, , base, cars, dir, ...only] = process.argv;
const ids = only.length ? only : fs.readdirSync(dir).filter((f) => f.endsWith(".glb")).map((f) => f.slice(0, -4));
const b = await chromium.launch({ channel: "chrome", headless: true, args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const p = await b.newPage();
p.on("pageerror", (e) => console.log("ERR", e.message)); p.on("console", (m) => m.type() === "error" && console.log(">", m.text().slice(0, 300)));
await p.goto(base + "/tools/visible.html"); await p.waitForFunction(() => document.title === "ready");
for (const id of ids) {
  const info = JSON.parse(fs.readFileSync(`${dir}/${id}.json`));
  const v = await p.evaluate(([u, i]) => window.scan(u, i), [`${cars}/${id}.glb`, info]);
  fs.writeFileSync(`${dir}/${id}.vis.json`, JSON.stringify(v.out));
  console.log(id, `${Math.round(v.total / 1000)}k -> ${Math.round(v.kept / 1000)}k visible`);
}
await b.close();
