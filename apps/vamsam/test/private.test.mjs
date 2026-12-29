// Nothing about the family may be in git: no photo, recording, export or
// name. .gitignore keeps such files out; this fails if one got in anyway
// (git add -f, or a name typed into the code).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), ".."), repo = join(app, "../..");
const git = (...a) => execFileSync("git", ["-C", app, ...a], { encoding: "utf8" });
// What's committed, and what `git add .` would add.
const files = () => [...new Set(git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0"))].filter((f) => f && existsSync(join(app, f)));

const ALLOWED = [/^\.gitignore$/, /^app\.yaml$/, /^site\/(index\.html|style\.css|icon\.svg|app\.js)$/, /^site\/js\/[\w-]+\.js$/, /^site\/vendor\/([\w.-]+\/)*[\w.-]+\.(js|woff2|LICENSE\.txt)$/, /^site\/vendor\/face\/(vision_wasm\.wasm|face\.task)$/, /^test\/[\w-]+\.test\.mjs$/];

test("only the app's own code is in git", () => {
  const odd = files().filter((f) => !ALLOWED.some((re) => re.test(f)));
  assert.deepEqual(odd, [], "these don't belong in the repo");
});

test("everything the app needs is let in", () => {
  const have = new Set(files());
  for (const f of ["app.yaml", "site/index.html", "site/js/scene.js", "site/vendor/three.webgpu.js", "site/vendor/three.LICENSE.txt", "site/vendor/face/vision_wasm.wasm", "site/vendor/face/face.task", "site/vendor/world/cities.js", "site/vendor/fonts/fraunces.woff2", "site/vendor/fonts/fraunces.LICENSE.txt", "site/vendor/addons/tsl/display/BloomNode.js"]) assert.ok(have.has(f), `${f} would be left out`);
});

test("no picture or sound is hidden inside the code", () => {
  for (const f of files().filter((f) => /\.(js|mjs|css|html|svg|yaml)$/.test(f))) {
    const text = readFileSync(join(app, f), "utf8");
    assert.doesNotMatch(text, /data:(image|audio|video)\/[\w.+-]+;base64,[A-Za-z0-9+/=]{200,}/, `${f} has a picture or recording in it`);
  }
});

test("family files are ignored whatever they're called", () => {
  for (const f of ["paati.jpg", "site/thatha.HEIC", "site/js/photo.png", "site/img/a.webp", "test/voice.m4a", "video.mov", "tree.json", "family.ged", "names.csv", "notes.txt", "site/people-00.json", "exports/tree.zip", "site/vendor/fonts/gran.jpg", "site/vendor/face/thatha.jpg", "site/vendor/face/voice.wasm.mp3"]) {
    assert.doesNotThrow(() => git("check-ignore", "-q", "--no-index", f), `${f} could be committed`);
  }
});

// On a computer that also runs the app, look for the family's own names.
test("nobody in the local family data is named in the code", () => {
  const names = new Set();
  for (const root of [join(repo, ".dev-data"), "/opt/homebrew/var/apps-home", "/usr/local/var/apps-home"]) {
    const dir = join(root, "appdata/vamsam");
    let list = [];
    try { list = readdirSync(dir).filter((f) => /^people-\d\d/.test(f) && statSync(join(dir, f)).isFile()); } catch { continue; }
    for (const f of list) try { for (const p of Object.values(JSON.parse(readFileSync(join(dir, f), "utf8")))) if (/\S\s+\S/.test(p?.name || "")) names.add(p.name.toLowerCase()); } catch { /* not ours */ }
  }
  const text = files().filter((f) => !f.includes("vendor/") && !f.endsWith("woff2")).map((f) => [f, readFileSync(join(app, f), "utf8").toLowerCase()]);
  // The names themselves aren't printed: test output gets pasted around.
  const found = text.filter(([, t]) => [...names].some((n) => t.includes(n))).map(([f]) => f);
  assert.deepEqual(found, [], "someone in the family is named in these files");
});
