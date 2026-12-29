// The family in the air: a framed portrait for everyone, threads of light
// from parents to children, dust and a slow sky behind. Drawn with three.js
// on WebGPU, or WebGL 2 where there's none.
import * as THREE from "three/webgpu";
import {
  abs, atan, attribute, color, exp, float, fract, fwidth, instancedBufferAttribute, length, materialReference, max, mix, mrt,
  mx_fractal_noise_float, output, pass, positionLocal, sin, smoothstep, time, uniform, uv, vec2, vec3, vec4,
} from "three/tsl";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { CARD, drawCard } from "./card.js";

const SX = 1.38, SY = 2.62; // how far apart cards and generations stand
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const small = matchMedia("(max-width: 760px), (pointer: coarse)");
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
// fall is 1 below a, 0 above b. A smoothstep with its edges swapped isn't defined.
const fall = (a, b, x) => smoothstep(a, b, x).oneMinus();
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

export async function createScene(canvas, { onPick, onHover }) {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, small.matches ? 1.5 : 2));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 3000);
  const dark = uniform(1), year = uniform(9999), still = uniform(calm.matches ? 0 : 1);
  const wide = uniform(0.2); // half a thread's width; wider from far away, or it would vanish
  const t = time.mul(still);

  // ---------- sky ----------
  {
    const dir = positionLocal.normalize();
    const cloud = mx_fractal_noise_float(dir.mul(vec3(1.6, 2.6, 1.6)).add(vec3(t.mul(0.012), 0, t.mul(0.008))), 3).mul(0.5).add(0.5);
    const wisps = mx_fractal_noise_float(dir.mul(4.2).sub(vec3(0, t.mul(0.01), 0)), 2).mul(0.5).add(0.5);
    const h = dir.y.mul(0.5).add(0.5);
    const night = mix(color("#05060f"), color("#101a38"), smoothstep(0.2, 0.75, h))
      .add(color("#4a2a78").mul(smoothstep(0.5, 0.95, cloud)).mul(0.55))
      .add(color("#0f5a6b").mul(smoothstep(0.55, 0.95, wisps)).mul(0.3));
    const day = mix(color("#f3e6d2"), color("#dfe7f3"), smoothstep(0.3, 0.7, h))
      .add(color("#ffd9b0").mul(smoothstep(0.5, 0.95, cloud)).mul(0.16)).sub(color("#8a97c0").mul(smoothstep(0.6, 1, wisps)).mul(0.06));
    const sky = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false });
    sky.colorNode = vec4(mix(day, night, dark), 1);
    const m = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 20), sky);
    m.renderOrder = -10;
    m.onBeforeRender = () => m.position.copy(camera.position);
    scene.add(m);
  }

  // ---------- drifting lights ----------
  const dust = (() => {
    const n = small.matches ? 500 : 1400, pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos.set([(Math.random() - 0.5) * 70, (Math.random() - 0.5) * 44, -26 + Math.random() * 30], i * 3);
      seed[i] = Math.random();
    }
    const at = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3)), s = instancedBufferAttribute(new THREE.InstancedBufferAttribute(seed, 1));
    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
    const phase = s.mul(6.283);
    mat.positionNode = at.add(vec3(sin(t.mul(0.21).add(phase)).mul(0.9), sin(t.mul(0.16).add(phase.mul(3))).mul(0.8).add(t.mul(0.04).mul(s)), sin(t.mul(0.13).add(phase.mul(2)))));
    mat.scaleNode = s.mul(s).mul(0.09).add(0.025);
    const spot = exp(length(uv().sub(0.5)).mul(-9)).sub(0.011).max(0);
    const blink = sin(t.mul(0.9).add(phase.mul(5))).mul(0.35).add(0.65);
    const tint = mix(mix(color("#c79a4b"), color("#8e7cc3"), s), mix(color("#ffd994"), color("#a9c8ff"), s), dark);
    mat.colorNode = vec4(tint, spot.mul(blink).mul(mix(0.55, 1, dark)));
    mat.mrtNode = mrt({ glow: vec4(tint.mul(spot).mul(blink).mul(dark).mul(0.8), spot) });
    const sprite = new THREE.Sprite(mat);
    sprite.count = n;
    sprite.frustumCulled = false;
    sprite.renderOrder = -5;
    scene.add(sprite);
    return sprite;
  })();

  // ---------- portraits ----------
  // Every card has its own material but the same nodes, so the shader is
  // built once however big the family is.
  const each = (k) => uniform(0).onObjectUpdate(({ object }) => object.userData[k]);
  const nodes = (() => {
    const focus = each("focus"), hover = each("hover"), dim = each("dim"), alive = each("alive"), gone = each("gone"), seed = each("seed");
    const p = uv().sub(0.5).mul(vec2(CARD.w, CARD.h)), c = p.sub(vec2(0, CARD.photoY));
    const half = vec2(CARD.photoW / 2, CARD.photoH / 2), r = 0.13;
    const q = abs(c).sub(half).add(r);
    const d = length(max(q, 0)).add(max(q.x, q.y).min(0)).sub(r);
    const aa = fwidth(d).max(0.0005);
    const inside = fall(aa.negate(), aa, d);
    // A slow breath: the middle of the picture swells a little.
    const breath = sin(t.mul(1.15).add(seed.mul(6.283))).mul(0.5).add(0.5);
    const swell = fall(0, 0.75, length(c.add(vec2(0, 0.12)))).mul(breath).mul(0.02);
    const tex = materialReference("map", "texture").sample(uv().sub(c.mul(swell).div(vec2(CARD.w, CARD.h))));
    const sweep = fract(t.mul(0.045).add(seed)).mul(6).sub(1.5);
    const sheen = fall(0, 0.16, abs(c.x.add(c.y.mul(0.45)).sub(sweep))).mul(0.13);
    const shade = fall(-0.16, 0.05, d).mul(0.3).add(0.7);
    const photo = tex.rgb.mul(shade).add(sheen);

    const metal = mix(mix(color("#b27a1e"), color("#77819c"), gone), mix(color("#ffcf7a"), color("#b9c9ef"), gone), dark);
    const angle = atan(c.y, c.x);
    const shimmer = sin(angle.mul(3).sub(t.mul(0.9)).add(seed.mul(20))).mul(0.32).add(0.68);
    const ring = fall(0.007, aa.add(0.011), abs(d.sub(0.012)));
    // The glow fades out before the card's own edge, or the edge would show.
    const edge = vec2(CARD.w / 2, CARD.h / 2).sub(abs(p)), room = smoothstep(0, 0.12, edge.x).mul(smoothstep(0, 0.12, edge.y));
    const halo = exp(max(d, 0).mul(-11)).mul(room).mul(smoothstep(-0.02, 0.01, d));
    const lift = focus.add(hover.mul(0.5));
    const haloA = halo.mul(lift.mul(0.55).add(0.1)).mul(mix(0.8, 1, dark));
    const words = tex.a.mul(fall(-CARD.photoH / 2 - 0.05, -CARD.photoH / 2 - 0.04, c.y));
    const around = haloA.mul(words.oneMinus()), outer = words.add(around);
    const rgb = mix(tex.rgb.mul(words).add(metal.mul(around)).div(outer.max(0.0001)), mix(photo, metal.mul(shimmer.add(0.25)), ring), max(inside, ring));
    const show = alive.mul(mix(1, 0.26, dim));
    const a = max(max(inside, ring), outer).mul(show);
    return {
      color: vec4(rgb, a),
      glow: mrt({ glow: vec4(metal.mul(ring.mul(shimmer).mul(lift.mul(0.9).add(0.32)).add(haloA.mul(0.8))).mul(dark).mul(show), a) }),
    };
  })();
  const plane = new THREE.PlaneGeometry(CARD.w, CARD.h);
  const cards = new Map();

  function makeCard(id) {
    const map = new THREE.CanvasTexture(document.createElement("canvas"));
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, map });
    mat.colorNode = nodes.color;
    mat.mrtNode = nodes.glow;
    const mesh = new THREE.Mesh(plane, mat);
    mesh.userData = { id, focus: 0, hover: 0, dim: 0, alive: 0, gone: 0, seed: hash(id), to: new THREE.Vector3(), want: {}, year: 0 };
    scene.add(mesh);
    return { id, mesh, map, person: null, image: null, video: null, key: "" };
  }

  function paint(card) {
    const px = cards.size <= 60 ? 448 : cards.size <= 160 ? 320 : 224, c = card.map.image, h = Math.round(px * CARD.h / CARD.w);
    const film = card.video?.readyState >= 2 ? card.video : null;
    // A texture can't change size once it's on the graphics card.
    if (c.width !== px || c.height !== h) { c.width = px; c.height = h; card.map.dispose(); }
    drawCard(c, card.person, film || card.image, { dark: dark.value > 0.5, seed: card.mesh.userData.seed });
    card.map.needsUpdate = true;
  }

  function loadImage(card) {
    const src = card.person.thumb;
    if (card.key === src) return;
    card.key = src;
    card.image = null;
    if (!src) return;
    const img = new Image();
    img.onload = () => { if (card.key === src) { card.image = img; paint(card); } };
    img.src = src;
  }

  // Loops play only up close (see chooseFilms).
  function film(card, on) {
    if (on === !!card.video) return;
    if (!on) {
      card.video.pause();
      card.video.removeAttribute("src");
      card.video.load();
      card.video = null;
      paint(card);
      return;
    }
    const v = Object.assign(document.createElement("video"), { muted: true, loop: true, playsInline: true, src: card.person.film });
    card.video = v;
    v.play().catch(() => {});
  }

  // ---------- threads ----------
  const threads = (() => {
    const along = attribute("threadAlong", "float"), side = attribute("threadSide", "float"), starts = attribute("threadStarts", "float"), lit = attribute("threadLit", "float"), kind = attribute("threadKind", "float"), s = attribute("threadSeed", "float");
    const grown = smoothstep(starts.sub(3), starts, year);
    const reach = smoothstep(along.sub(0.04), along, grown.mul(1.05));
    const core = exp(side.mul(side).mul(-70)), soft = exp(side.mul(side).mul(-7)).sub(0.001);
    const flow = fract(along.mul(1.1).sub(t.mul(0.17)).add(s));
    const spark = smoothstep(0.86, 0.985, flow).mul(fall(0.985, 1, flow));
    const tint = mix(mix(color("#b98a3a"), color("#7a6bb8"), kind), mix(color("#ffc873"), color("#b59bff"), kind), dark);
    const power = mix(0.3, 1, lit);
    const a = core.mul(0.62).add(soft.mul(0.12)).add(spark.mul(core.add(soft.mul(0.6)))).mul(power).mul(reach).mul(smoothstep(0, 0.03, along)).mul(fall(0.97, 1, along));
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    mat.positionNode = positionLocal.add(attribute("threadOut", "vec3").mul(wide));
    mat.colorNode = vec4(tint.add(spark.mul(0.4)), a.min(1));
    mat.mrtNode = mrt({ glow: vec4(tint.mul(a).mul(dark).mul(spark.mul(1.6).add(0.32)), a) });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  })();
  let ribbons = []; // {ids, start, count}: which vertices belong to whom

  function weave(lay, born) {
    const pos = [], out = [], along = [], side = [], from = [], kind = [], seed = [], index = [];
    ribbons = [];
    const STEPS = 28;
    const ribbon = (curve, year, k, ids) => {
      const start = along.length, sd = hash(ids.join());
      for (let i = 0; i <= STEPS; i++) {
        const u = i / STEPS, c = curve.getPoint(u), d = curve.getTangent(u), l = Math.hypot(d.x, d.y) || 1;
        for (const e of [-1, 1]) {
          pos.push(c.x, c.y, c.z);
          out.push(-(d.y / l) * e, (d.x / l) * e, 0);
          along.push(u); side.push(e); from.push(year); kind.push(k); seed.push(sd);
        }
        if (i) { const b = start + i * 2; index.push(b - 2, b - 1, b, b, b - 1, b + 1); }
      }
      ribbons.push({ ids, start, count: (STEPS + 1) * 2 });
    };
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const f of lay.families) {
      const ps = f.parents.map((id) => spot(lay.at.get(id)));
      const mid = ps.reduce((a, b) => a.add(b.clone().divideScalar(ps.length)), V(0, 0, 0));
      const lowest = Math.min(...ps.map((p) => p.y));
      const together = ps.length === 1 || Math.abs(ps[0].x - ps.at(-1).x) < SX * 1.05;
      // From between a couple, or from under one parent's name.
      const under = lowest + CARD.photoY - CARD.photoH / 2 - CARD.words, top = V(mid.x, together && ps.length > 1 ? lowest + 0.1 : under, mid.z - 0.06);
      for (const kid of f.kids) {
        const k = spot(lay.at.get(kid)), end = V(k.x, k.y + CARD.photoY + CARD.photoH / 2 + 0.03, k.z - 0.04), turn = V(top.x, Math.min(top.y - 0.01, under), top.z), drop = (turn.y - end.y) * 0.62, path = new THREE.CurvePath();
        // Straight down between the two names first, and only then across.
        path.add(new THREE.LineCurve3(top, turn));
        path.add(new THREE.CubicBezierCurve3(turn, V(turn.x, turn.y - drop, turn.z - 0.05), V(end.x, end.y + drop, end.z), end));
        ribbon(path, born.get(kid) ?? 0, 0, [...f.parents, kid]);
      }
    }
    for (const [a, b] of lay.couples) {
      const p = spot(lay.at.get(a)), q = spot(lay.at.get(b)), near = Math.abs(p.x - q.x) < SX * 1.05 && p.y === q.y;
      const y = CARD.photoY - 0.1, e = CARD.photoW / 2, s = Math.sign(q.x - p.x) || 1;
      const A = V(p.x + e * s, p.y + y, p.z - 0.02), B = V(q.x - e * s, q.y + y, q.z - 0.02), sag = near ? 0.04 : 0.5;
      ribbon(new THREE.CubicBezierCurve3(A, V(A.x + (B.x - A.x) * 0.3, A.y - sag, A.z - sag), V(A.x + (B.x - A.x) * 0.7, B.y - sag, B.z - sag), B), Math.max(born.get(a) ?? 0, born.get(b) ?? 0) + 24, 1, [a, b]);
    }
    const g = new THREE.BufferGeometry();
    const put = (name, list, n = 1) => g.setAttribute(name, new THREE.Float32BufferAttribute(list, n));
    put("position", pos, 3); put("threadOut", out, 3); put("threadAlong", along); put("threadSide", side); put("threadStarts", from); put("threadKind", kind); put("threadSeed", seed); put("threadLit", along.map(() => 0.75));
    g.setIndex(index);
    threads.geometry.dispose();
    threads.geometry = g;
    threads.visible = ribbons.length > 0;
  }

  // The family stands on a gentle curve, like the front rows of a theatre,
  // flatter the wider it is so nobody at the ends is seen edge-on.
  let bend = 0.006;
  function spot({ x, row }) {
    const X = x * SX;
    return new THREE.Vector3(X, -row * SY, -X * X * bend);
  }

  // ---------- finishing ----------
  const pipeline = new THREE.RenderPipeline(renderer);
  {
    const view = pass(scene, camera);
    view.setMRT(mrt({ output, glow: vec4(0) }));
    const shine = bloom(view.getTextureNode("glow"), 0.75, 0.55, 0);
    pipeline.outputNode = view.getTextureNode("output").add(shine.mul(dark));
  }

  // ---------- the camera ----------
  const rig = { x: 0, y: 0, d: 16, to: { x: 0, y: 0, d: 13 }, tilt: { x: 0, y: 0 }, lean: { x: 0, y: 0 } };
  const inset = { right: 0, bottom: 0, top: 64 };
  let box = { w: 1, h: 1, cx: 0, cy: 0 }, size = { w: 1, h: 1 }, focused = null, self = null, touched = false;

  const tan = () => Math.tan((camera.fov * Math.PI) / 360);
  const free = () => ({ w: Math.max(120, size.w - inset.right), h: Math.max(160, size.h - inset.bottom - inset.top) });
  // How far back shows w × h units in the part of the screen not covered.
  const back = (w, h) => { const f = free(); return Math.max(h / (2 * tan() * (f.h / size.h)), w / (2 * tan() * (size.w / size.h) * (f.w / size.w))); };
  const limits = () => [3.2, Math.max(14, back(box.w, box.h) * 1.15)];

  function fit() {
    // A wide family on a phone would be specks: show a readable part of it.
    const far = small.matches ? 15 : 34, d = back(box.w, box.h);
    const me = d > far && cards.get(focused || self);
    rig.to = { x: me ? me.mesh.userData.to.x : box.cx, y: me ? me.mesh.userData.to.y : box.cy, d: clamp(Math.min(d, far), 5, 60) };
  }
  function goTo(id, closeness = 4.3) {
    const c = cards.get(id);
    if (c) rig.to = { x: c.mesh.userData.to.x, y: c.mesh.userData.to.y - 0.1, d: back(closeness * 0.7, closeness) };
  }

  function resize() {
    size = { w: canvas.clientWidth || 1, h: canvas.clientHeight || 1 };
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    if (!touched && !focused) fit();
  }
  new ResizeObserver(resize).observe(canvas);

  // ---------- pointers ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), touches = new Map();
  let moved = 0, pinch = 0, hovered = null;
  const pick = (e) => {
    const b = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([...cards.values()].map((c) => c.mesh), false)
      .find((h) => h.object.userData.alive > 0.4 && Math.abs(h.uv.x - 0.5) < 0.42);
    return hit?.object.userData.id ?? null;
  };
  const perPixel = () => (2 * tan() * rig.d) / size.h;
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) moved = 0;
    pinch = 0;
  });
  canvas.addEventListener("pointermove", (e) => {
    const was = touches.get(e.pointerId);
    rig.tilt = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 };
    if (!was) {
      const id = pick(e);
      if (id !== hovered) { hovered = id; canvas.style.cursor = id ? "pointer" : "grab"; onHover?.(id); }
      return;
    }
    const dx = e.clientX - was.x, dy = e.clientY - was.y, k = perPixel();
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved > 6) touched = true;
    if (touches.size === 1) {
      move(-dx * k, dy * k);
    } else if (touches.size === 2) {
      const [a, b] = [...touches.values()], gap = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) zoom(pinch / gap);
      pinch = gap;
    }
  });
  const up = (e) => {
    const was = touches.delete(e.pointerId);
    pinch = 0;
    if (was && e.type === "pointerup" && moved < 8 && !touches.size) onPick?.(pick(e));
  };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  canvas.addEventListener("pointerleave", () => { if (hovered) { hovered = null; onHover?.(null); } });
  // zoom keeps the point under the pointer (px from the middle) where it is.
  function zoom(f, px = 0, py = 0) {
    const [a, b] = limits(), was = rig.to.d, k = (2 * tan()) / size.h;
    rig.to.d = clamp(was * f, a, b);
    move((was - rig.to.d) * k * px, (rig.to.d - was) * k * py);
    touched = true;
  }
  // move pans, but never so far that the family leaves the screen.
  function move(dx, dy) {
    const h = tan() * rig.to.d, w = h * (size.w / size.h), over = (half, seen) => Math.max(1.5, half - seen * 0.6);
    const X = over(box.w / 2, w), Y = over(box.h / 2, h);
    rig.to.x = clamp(rig.to.x + dx, box.cx - X, box.cx + X);
    rig.to.y = clamp(rig.to.y + dy, box.cy - Y, box.cy + Y);
  }
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const b = canvas.getBoundingClientRect();
    zoom(Math.exp(clamp(e.deltaY, -80, 80) * 0.004), e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2);
  }, { passive: false });

  // ---------- each frame ----------
  let last = performance.now(), sinceFilm = 0, voice = 0;
  const look = new THREE.Vector3();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    rig.x = damp(rig.x, rig.to.x, 4.2, dt); rig.y = damp(rig.y, rig.to.y, 4.2, dt); rig.d = damp(rig.d, rig.to.d, 3.6, dt);
    const sway = still.value;
    rig.lean.x = damp(rig.lean.x, rig.tilt.x * sway, 2.5, dt); rig.lean.y = damp(rig.lean.y, rig.tilt.y * sway, 2.5, dt);
    // Shift the view so what's looked at is in the middle of the free part.
    const k = perPixel(), ox = (inset.right / 2) * k, oy = ((inset.bottom - inset.top) / 2) * k;
    look.set(rig.x + ox, rig.y - oy, 0);
    camera.position.set(look.x + rig.lean.x * rig.d * 0.07, look.y - rig.lean.y * rig.d * 0.045, rig.d);
    camera.lookAt(look);
    wide.value = Math.max(0.2, rig.d * 0.0065);
    dust.position.set(rig.x * 0.6, rig.y * 0.6, 0);

    for (const c of cards.values()) {
      const u = c.mesh.userData, on = year.value >= u.year ? 1 : 0;
      u.alive = damp(u.alive, on, 3.5, dt);
      u.focus = damp(u.focus, c.id === focused ? 1 + voice : 0, 6, dt);
      u.hover = damp(u.hover, c.id === hovered ? 1 : 0, 9, dt);
      u.dim = damp(u.dim, u.want.dim ? 1 : 0, 5, dt);
      const m = c.mesh;
      m.position.x = damp(m.position.x, u.to.x, 5, dt); m.position.y = damp(m.position.y, u.to.y, 5, dt);
      const bob = sway ? Math.sin(now * 0.0006 + u.seed * 40) * 0.035 : 0;
      m.position.z = damp(m.position.z, u.to.z + u.focus * 0.35 + u.hover * 0.12 + bob, 5, dt);
      m.scale.setScalar(Math.max(0.001, u.alive * (1 + u.hover * 0.03)));
      m.rotation.y = -m.position.x * bend * 1.2 + (sway ? Math.sin(now * 0.0004 + u.seed * 30) * 0.03 : 0);
      m.visible = u.alive > 0.01;
    }
    if ((sinceFilm += dt) > 0.5) { sinceFilm = 0; chooseFilms(); }
    for (const c of cards.values()) if (c.video && c.video.readyState >= 2 && c.video.currentTime !== c.shown) { c.shown = c.video.currentTime; paint(c); }
    pipeline.render();
  }
  // From across the room everyone keeps still. Come close enough that only
  // three or four people are in view, or open someone, and they start to move.
  let near = false;
  function chooseFilms() {
    const f = free(), h = tan() * rig.d * (f.h / size.h), w = tan() * rig.d * (f.w / size.h);
    const seen = [...cards.values()].map((c) => [c.mesh.position.x - rig.x, c.mesh.position.y + CARD.photoY - rig.y, c]).filter(([x, y, c]) => c.mesh.visible && Math.abs(x) < w && Math.abs(y) < h);
    near = seen.length <= (near ? 5 : 4) || (!!focused && rig.d < back(3, 4.3) * 1.25);
    const play = !near || calm.matches ? [] : seen.filter(([, , c]) => c.person.film).sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1])).slice(0, small.matches ? 3 : 4).map(([, , c]) => c);
    for (const c of cards.values()) film(c, play.includes(c));
  }

  let running = false;
  const run = (on) => { if (on === running) return; running = on; last = performance.now(); renderer.setAnimationLoop(on ? frame : null); };
  document.addEventListener("visibilitychange", () => run(!document.hidden && !paused));
  let paused = false;
  calm.addEventListener("change", () => { still.value = calm.matches ? 0 : 1; });
  resize();
  run(true);

  return {
    backend: renderer.backend.isWebGPUBackend ? "WebGPU" : "WebGL 2",

    // show puts a family on stage. people: [{id, name, years, thumb, film, gone}].
    // self is whoever's looking: a tree too wide for the screen opens on them.
    show(people, lay, born, me) {
      self = me;
      const first = !cards.size, ids = new Set(people.map((p) => p.id));
      for (const [id, c] of cards) if (!ids.has(id)) { film(c, false); scene.remove(c.mesh); c.map.dispose(); c.mesh.material.dispose(); cards.delete(id); }
      const half = Math.max(1, ...[...lay.at.values()].map((a) => Math.abs(a.x) * SX));
      bend = Math.min(0.006, 3 / (half * half));
      const fresh = people.filter((p) => !cards.has(p.id));
      for (const p of fresh) cards.set(p.id, makeCard(p.id));
      for (const p of people) {
        const c = cards.get(p.id), to = spot(lay.at.get(p.id)), u = c.mesh.userData, before = JSON.stringify(c.person);
        u.to.copy(to);
        u.gone = p.gone ? 1 : 0;
        u.year = born.get(p.id) ?? 0;
        if (fresh.includes(p)) c.mesh.position.copy(to).add(new THREE.Vector3(0, -0.6, first ? -2 : 0.8));
        if (c.video && c.person?.film !== p.film) film(c, false);
        c.person = p;
        if (before !== JSON.stringify(p)) { loadImage(c); paint(c); }
      }
      weave(lay, born);
      const xs = [...cards.values()].map((c) => c.mesh.userData.to);
      const lo = (k) => Math.min(...xs.map((v) => v[k])), hi = (k) => Math.max(...xs.map((v) => v[k]));
      box = xs.length ? { w: hi("x") - lo("x") + 2.2, h: hi("y") - lo("y") + 3, cx: (hi("x") + lo("x")) / 2, cy: (hi("y") + lo("y")) / 2 } : { w: 4, h: 4, cx: 0, cy: 0 };
      if (first) { fit(); rig.x = rig.to.x; rig.y = rig.to.y - 1.5; rig.d = rig.to.d * 1.7; }
    },
    // focus flies to someone and lights the people given; null lets go.
    focus(id, lit) {
      focused = id;
      const some = id && lit;
      for (const c of cards.values()) c.mesh.userData.want.dim = some ? !lit.has(c.id) : false;
      const a = threads.geometry.getAttribute("threadLit");
      if (a) {
        for (const r of ribbons) a.array.fill(some ? (r.ids.every((x) => lit.has(x)) ? 1 : 0.12) : 0.75, r.start, r.start + r.count);
        a.needsUpdate = true;
      }
      if (id) goTo(id);
    },
    home() { touched = false; fit(); },
    get playing() { return [...cards.values()].filter((c) => c.video).map((c) => c.id); },
    zoom,
    setInset(v) { Object.assign(inset, v); if (focused) goTo(focused); else if (!touched) fit(); },
    setYear(y) { year.value = y; },
    setDark(on) { dark.value = on ? 1 : 0; for (const c of cards.values()) if (c.person) paint(c); },
    // voice makes the focused frame glow with someone's speech, 0 to 1.
    setVoice(v) { voice = v; },
    pause(on) { paused = on; run(!on && !document.hidden); },
  };
}
