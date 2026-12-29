// A mouth that moves with what's being said. The face is found in the photo or
// in each frame of its moving loop (MediaPipe, running here on the device), and
// the part of the picture around the mouth is redrawn as it opens, widens and
// closes. Nothing is sent anywhere, and nothing is generated or paid for.
const HOME = new URL("../vendor/face/", import.meta.url).href;

// Points on MediaPipe's face, from one corner of the mouth to the other.
const UPPER = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308], LOWER = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
const UPPER_LIP = new Set([...UPPER, 61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 76, 184, 74, 73, 72, 11, 302, 303, 304, 408, 306, 62, 183, 42, 41, 38, 12, 268, 271, 272, 407, 292]);
const LEFT = 61, RIGHT = 291, CHIN = 152, BROW = 10, EAR_L = 234, EAR_R = 454;

let finder; // the face finder, loaded once for the page
const load = () => (finder ||= (async () => {
  const { FaceLandmarker } = await import("../vendor/face/vision.js");
  const make = (delegate) => FaceLandmarker.createFromOptions({ wasmLoaderPath: `${HOME}vision_wasm.js`, wasmBinaryPath: `${HOME}vision_wasm.wasm` }, { baseOptions: { modelAssetPath: `${HOME}face.task`, delegate }, runningMode: "IMAGE", numFaces: 1, minFaceDetectionConfidence: 0.3, minFacePresenceConfidence: 0.3 });
  const it = await make("GPU").catch(() => make("CPU"));
  const t = FaceLandmarker.FACE_LANDMARKS_TESSELATION, triangles = [];
  for (let i = 0; i < t.length; i += 3) triangles.push(t[i].start, t[i + 1].start, t[i + 2].start);
  return { find: (source) => it.detect(source).faceLandmarks?.[0] || null, triangles };
})().catch((e) => { finder = null; throw e; }));

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

// frameOf measures a face: where its mouth is, which way is down, and how big.
// Points are in pixels.
export function frameOf(p) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(...v) || 1;
  const across = sub(p[RIGHT], p[LEFT]), n = len(across), right = [across[0] / n, across[1] / n], down = [-right[1], right[0]];
  if (down[0] * (p[CHIN][0] - p[BROW][0]) + down[1] * (p[CHIN][1] - p[BROW][1]) < 0) { down[0] *= -1; down[1] *= -1; }
  // A usual mouth for this face, whatever it's doing now.
  const unit = (len(sub(p[EAR_R], p[EAR_L])) * 0.36 + len(sub(p[CHIN], p[BROW])) * 0.29) / 2;
  const mid = [(p[LEFT][0] + p[RIGHT][0]) / 2, (p[LEFT][1] + p[RIGHT][1]) / 2];
  const local = (q) => { const d = sub(q, mid); return [(d[0] * right[0] + d[1] * right[1]) / unit, (d[0] * down[0] + d[1] * down[1]) / unit]; };
  const half = n / unit / 2, line = (local(p[13])[1] + local(p[14])[1]) / 2, gap = Math.max(0, local(p[14])[1] - local(p[13])[1]);
  return { right, down, unit, mid, local, half, line, gap };
}

// moved says where a point of the face goes for a mouth {open, wide, shut}:
// open is 0 to 1, wide from -1 (as in "oo") to 1 (as in "ee"), and shut brings
// the lips of a smiling picture together.
export function moved(i, q, f, { open, wide, shut = 0 }) {
  const [u, v] = f.local(q), bow = Math.max(0, 1 - (u / f.half) ** 2), v0 = v - f.line * bow;
  const upper = UPPER_LIP.has(i) && !(LOWER.includes(i) && i !== LOWER[0] && i !== LOWER[10]);
  const close = f.gap * shut * bow;
  let dv;
  if (upper || v0 < -0.02) dv = (close * 0.2 - 0.08 * open * bow) * Math.exp(Math.min(0, v0) * 4);
  else {
    const t = ease(v0 / 0.55), jaw = Math.exp(-((u / 1.05) ** 2)) * 0.8;
    dv = 0.36 * open * (bow * (1 - t) + jaw * t) - close * 0.75 * (1 - t);
  }
  const near = Math.exp(-((v0 / 0.55) ** 2)), side = Math.abs(u) <= f.half ? u / f.half : Math.sign(u) * Math.exp(-(((Math.abs(u) - f.half) / 0.45) ** 2));
  const du = (wide > 0 ? 0.075 : 0.15) * wide * side * near;
  return [q[0] + (f.right[0] * du + f.down[0] * dv) * f.unit, q[1] + (f.right[1] * du + f.down[1] * dv) * f.unit];
}

const VS = `#version 300 es
in vec2 at; in vec2 from; in vec3 more; uniform vec2 size; uniform vec4 pose; out vec2 uv; out vec3 m;
void main() {
  uv = from / size; m = more;
  // The whole picture sways and breathes a little about the shoulders.
  vec2 p = at - size * vec2(.5, .8); float c = cos(pose.z), s = sin(pose.z);
  p = mat2(c, s, -s, c) * p * pose.w + size * (vec2(.5, .8) + pose.xy);
  gl_Position = vec4(p.x / size.x * 2. - 1., 1. - p.y / size.y * 2., 0, 1);
}`;
const FS_PICTURE = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D pic; out vec4 o;
void main() { o = vec4(texture(pic, uv).rgb, 1); }`;
// Inside the mouth. m is (across -1..1, depth below the upper lip, gap the
// picture already had), the last two in mouth widths.
const FS_INSIDE = `#version 300 es
precision highp float; in vec2 uv; in vec3 m; uniform sampler2D pic; uniform vec3 lip, skin; uniform float open; uniform vec2 downUV; out vec4 o;
void main() {
  float a = abs(m.x), d = m.y;
  float grey = dot(lip, vec3(.3, .59, .11)), light = dot(skin, vec3(.3, .59, .11));
  // An old black-and-white print stays black and white.
  float colour = smoothstep(.02, .1, distance(lip, vec3(grey)));
  vec3 dark = lip * .13 + vec3(.05, .008, .008) * colour;
  float tongue = smoothstep(.16, .42, d) * (1. - smoothstep(.35, .8, a));
  vec3 c = mix(dark, lip * .5, tongue * .55);
  // Upper teeth, lit like the face around them, darker towards the sides.
  float tall = .125 * (1. - a * a * .55), teeth = (1. - smoothstep(tall - .035, tall + .012, d)) * smoothstep(.0, .03, d) * (1. - smoothstep(.5, .86, a));
  vec3 warm = mix(vec3(1), normalize(skin + .001) * 1.732, .55);
  c = mix(c, warm * light * (.9 - a * .4) * smoothstep(-.03, .08, d), teeth * .8 * smoothstep(.08, .4, open));
  // A picture that already smiles keeps its own teeth, still under the lip.
  float own = m.z > .035 ? 1. - smoothstep(m.z - .03, m.z, d) : 0.;
  c = mix(c, texture(pic, uv + downUV * d).rgb, own);
  o = vec4(c, 1);
}`;

function program(gl, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  ["at", "from", "more"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
  gl.linkProgram(p);
  const at = {};
  return { p, u: (n) => (at[n] ??= gl.getUniformLocation(p, n)) };
}

// createFace draws source (an <img> or a playing <video>) onto a canvas with a
// mouth that follows shape() → {open, wide, shut, energy}. Rejects if there's no
// face to be found or the device can't draw it.
export async function createFace(source, shape) {
  const film = source.tagName === "VIDEO", { find, triangles } = await load();
  if (film) { if (source.readyState < 2) await new Promise((ok, no) => { source.addEventListener("loadeddata", ok, { once: true }); setTimeout(() => no(new Error("the loop didn't start")), 12000); }); } else await source.decode();
  const sw = source.videoWidth || source.naturalWidth, sh = source.videoHeight || source.naturalHeight, k = Math.min(1, 1280 / Math.max(sw, sh)), W = Math.round(sw * k), H = Math.round(sh * k);
  const canvas = Object.assign(document.createElement("canvas"), { width: W, height: H, className: "mouth" }), gl = canvas.getContext("webgl2", { alpha: false, antialias: true });
  if (!gl) throw new Error("no WebGL 2");
  // A copy the finder and the graphics card both read, so they see the same frame.
  const copy = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = copy.getContext("2d", { willReadFrequently: true });
  const picture = program(gl, FS_PICTURE), inside = program(gl, FS_INSIDE);
  const buf = gl.createBuffer(), tex = gl.createTexture();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  [[0, 2, 0], [1, 2, 8], [2, 3, 16]].forEach(([i, n, off]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, off); });
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
  gl.viewport(0, 0, W, H);

  // Each frame of a loop is looked at once and remembered for the next time round.
  const seen = new Map();
  let face = null, f = null, lip = [0.4, 0.2, 0.2], skin = [0.7, 0.5, 0.4], gone = false, raf = 0, last = 0;
  const colour = (x, y, r) => { const d = g.getImageData(clamp(Math.round(x - r), 0, W - 1), clamp(Math.round(y - r), 0, H - 1), Math.max(1, Math.round(2 * r)), Math.max(1, Math.round(2 * r))).data, s = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) s[j] += d[i + j]; return s.map((v) => v / (d.length / 4) / 255); };
  function take() {
    const key = film ? Math.round(source.currentTime * 30) : 0;
    g.drawImage(source, 0, 0, W, H);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, copy);
    let pts = seen.get(key);
    if (pts === undefined) { const l = find(copy); pts = l && l.map((q) => [q.x * W, q.y * H]); seen.set(key, pts); }
    if (!pts) { face = null; return; }
    // Steady the points a little, or the mouth would shiver.
    face = film && face ? pts.map((q, i) => [face[i][0] * 0.35 + q[0] * 0.65, face[i][1] * 0.35 + q[1] * 0.65]) : pts;
    f = frameOf(face);
    const r = f.unit * 0.05, tint = colour(...[17, 14].map((i) => face[i]).reduce((a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), r), cheek = [50, 280].map((i) => colour(...face[i], r * 2));
    lip = lip.map((v, i) => v + (tint[i] - v) * (last ? 0.2 : 1));
    skin = skin.map((v, i) => v + (Math.max(cheek[0][i], cheek[1][i]) - v) * (last ? 0.2 : 1));
  }

  const quad = [[0, 0], [W, 0], [0, H], [0, H], [W, 0], [W, H]].flatMap(([x, y]) => [x, y, x, y, 0, 0, 0]);
  const now = { open: 0, wide: 0, shut: 0, energy: 0 };
  function draw(verts, prog, pose) {
    gl.useProgram(prog.p);
    gl.uniform2f(prog.u("size"), W, H);
    gl.uniform4fv(prog.u("pose"), pose);
    if (prog === inside) { gl.uniform3fv(prog.u("lip"), lip); gl.uniform3fv(prog.u("skin"), skin); gl.uniform1f(prog.u("open"), now.open); gl.uniform2f(prog.u("downUV"), (f.down[0] * f.unit) / W, (f.down[1] * f.unit) / H); }
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 7);
  }
  function render(t) {
    if (gone) return;
    raf = requestAnimationFrame(render);
    if (film && !source.requestVideoFrameCallback && source.currentTime !== last) take();
    const dt = Math.min(0.05, (t - (render.t || t)) / 1000), want = shape();
    render.t = t;
    // Lips close faster than they open.
    const to = (key, up, down) => { now[key] += (want[key] - now[key]) * (1 - Math.exp(-dt * (want[key] > now[key] ? up : down))); };
    to("open", 26, 32); to("wide", 18, 18); to("shut", 24, 9); to("energy", 5, 3);
    last = source.currentTime || 1;
    const live = film ? 0.35 : 1, s = t / 1000, e = now.energy;
    const pose = [Math.sin(s * 0.7) * 0.0025 * live, (Math.sin(s * 1.1) * 0.002 + Math.sin(s * 3.1) * e * 0.0035) * live, (Math.sin(s * 0.53) * 0.004 + Math.sin(s * 2.3) * e * 0.008) * live, 1.022 + Math.sin(s * 0.95) * 0.004 * live];
    draw(quad, picture, pose);
    if (!face || (now.open < 0.012 && Math.abs(now.wide) < 0.02 && now.shut * f.gap < 0.01)) return;
    const at = face.map((q, i) => (i < 468 ? moved(i, q, f, now) : q));
    // The gap between the lips first, then the face over it.
    const strip = [], corner = (i, low) => {
      const a = at[UPPER[i]], b = at[LOWER[i]], p = low ? b : a, own = face[UPPER[i]], deep = low ? Math.hypot(b[0] - a[0], b[1] - a[1]) / f.unit : 0, had = Math.hypot(face[LOWER[i]][0] - own[0], face[LOWER[i]][1] - own[1]) / f.unit;
      return [...p, ...own, (i / 10) * 2 - 1, deep, had];
    };
    for (let i = 0; i < 10; i++) strip.push(...corner(i), ...corner(i + 1), ...corner(i, true), ...corner(i, true), ...corner(i + 1), ...corner(i + 1, true));
    draw(strip, inside, pose);
    const mesh = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const tri = [triangles[i], triangles[i + 1], triangles[i + 2]];
      if (tri.some((j) => Math.abs(at[j][0] - face[j][0]) + Math.abs(at[j][1] - face[j][1]) > 0.05)) for (const j of tri) mesh.push(...at[j], ...face[j], 0, 0, 0);
    }
    if (mesh.length) draw(mesh, picture, pose);
  }

  take();
  if (!face) throw new Error("no face found");
  if (f.unit < 12) throw new Error("the face is too small");
  const onFrame = () => { if (gone) return; take(); source.requestVideoFrameCallback(onFrame); };
  if (film && source.requestVideoFrameCallback) source.requestVideoFrameCallback(onFrame);
  raf = requestAnimationFrame(render);
  return { canvas, stop() { gone = true; cancelAnimationFrame(raf); gl.getExtension("WEBGL_lose_context")?.loseContext(); canvas.remove(); } };
}
