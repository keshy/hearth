// What's on the glass: speed, revs, where you are, who's ahead.

import { bendPace } from "./core/physics.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const DEGREES = 180 / Math.PI;
const turn = (value, unit, digits = 0) => {
  if (value === null) return "—";
  const amount = Math.abs(value).toFixed(digits);
  return `${amount}${unit}${Number(amount) ? (value > 0 ? " R" : " L") : ""}`;
};
export const clock = (t, d = 3) => { if (!(t > 0)) return "–:––"; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(d).padStart(d ? 3 + d : 2, "0")}`; };
const ord = (n) => n + (n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th");
const COL = ["#ff5a1f", "#4cc2ff", "#ffd23f", "#7ee081", "#d58cff", "#ff8fb1", "#8be0d4", "#c7c9cf"];

export class Hud {
  constructor(root, settings) {
    this.set = settings; const e = (this.el = document.createElement("div")); e.className = "hud"; e.hidden = true;
    e.innerHTML = `<div class="h-tl"><div class="h-pos"><b></b><span></span></div><div class="h-lap"></div><div class="h-corner-brake" hidden>Corner braking</div><ol class="h-board"></ol></div>
      <div class="h-tr"><div class="h-time"></div><dl class="h-laps"></dl><div class="h-delta"></div></div>
      <div class="h-sect"></div><div class="h-msg"></div><div class="h-count"></div><canvas class="h-map"></canvas>
      <div class="h-dash"><canvas class="h-tach"></canvas><div class="h-gear"></div><div class="h-speed"><b></b><span></span></div><button class="h-shift" type="button" aria-keyshortcuts="G">Shift to reverse</button></div><div class="h-tags"></div><div class="h-hint"></div>
      <aside class="h-handling" aria-label="Handling readout" hidden><dl>
        <dt>Steer / wheels</dt><dd data-handling="steering"></dd>
        <dt>Path / road turn</dt><dd data-handling="turning"></dd>
        <dt>Slip angle</dt><dd data-handling="slide"></dd>
        <dt>Acceleration</dt><dd data-handling="acceleration"></dd>
        <dt>Bend pace</dt><dd data-handling="pace"></dd>
        <dt>Road position</dt><dd data-handling="position"></dd>
      </dl></aside>`;
    root.append(e); this.q = (s) => e.querySelector(s); this.D = { pos: this.q(".h-pos b"), of: this.q(".h-pos span"), lap: this.q(".h-lap"), board: this.q(".h-board"), time: this.q(".h-time"), laps: this.q(".h-laps"), delta: this.q(".h-delta"), sect: this.q(".h-sect"), msg: this.q(".h-msg"), count: this.q(".h-count"), gear: this.q(".h-gear"), speed: this.q(".h-speed b"), unit: this.q(".h-speed span"), tags: this.q(".h-tags"), hint: this.q(".h-hint") };
    this.D.shift = this.q(".h-shift");
    this.D.cornerBrake = this.q(".h-corner-brake");
    this.D.handling = this.q(".h-handling");
    for (const cell of e.querySelectorAll("[data-handling]")) this.D[cell.dataset.handling] = cell;
    this.map = this.q(".h-map"); this.tach = this.q(".h-tach"); this.txt = new Map(); this.tags = new Map(); this.f = 0;
  }
  t(k, v) { if (this.txt.get(k) !== v) { this.txt.set(k, v); this.D[k].textContent = v; } }

  start(T, race) {
    this.T = T; this.R = race; this.el.hidden = false; this.txt.clear(); for (const k of ["sect", "msg", "count", "delta", "lap", "hint"]) this.D[k].textContent = ""; this.D.board.innerHTML = ""; this.D.laps.innerHTML = ""; this.D.tags.innerHTML = ""; this.tags.clear(); this.sect = ""; this.el.dataset.mode = race.mode; this.col = new Map(race.all.map((e, i) => [e.id, e === race.me ? COL[0] : COL[1 + (i % 7)]]));
    this.rows = race.all.map((e) => { const l = document.createElement("li"), n = document.createElement("b"), g = document.createElement("span"); n.textContent = e.name; l.append(n, g); l.style.setProperty("--c", this.col.get(e.id)); if (e === race.me) l.className = "me"; this.D.board.append(l); return { e, l, g }; }); this.D.board.hidden = race.mode !== "race" || race.all.length < 2;
    this.D.cornerBrake.hidden = true;
    this.D.handling.hidden = true; this.handlingSample = null; this.handlingElapsed = 0;
    this.outline();
  }
  hide() { this.el.hidden = true; this.D.tags.innerHTML = ""; this.tags.clear(); }

  outline() { // the road from above, once
    const T = this.T, d = Math.min(2, devicePixelRatio || 1), w = this.map.clientWidth || 190, h = this.map.clientHeight || 190; this.map.width = w * d; this.map.height = h * d; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (let i = 0; i < T.n; i++) { x0 = Math.min(x0, T.x[i]); x1 = Math.max(x1, T.x[i]); z0 = Math.min(z0, T.z[i]); z1 = Math.max(z1, T.z[i]); }
    const pad = 14, k = Math.min((w - pad * 2) / (x1 - x0), (h - pad * 2) / (z1 - z0)), ox = w / 2 - ((x0 + x1) / 2) * k, oz = h / 2 - ((z0 + z1) / 2) * k; this.mp = (x, z) => [x * k + ox, z * k + oz];
    const c = (this.base = document.createElement("canvas")); c.width = w * d; c.height = h * d; const g = c.getContext("2d"); g.scale(d, d); g.lineJoin = g.lineCap = "round"; const path = () => { g.beginPath(); for (let i = 0; i < T.n; i += 2) { const [a, b] = this.mp(T.x[i], T.z[i]); i ? g.lineTo(a, b) : g.moveTo(a, b); } if (T.loop) g.closePath(); g.stroke(); }; g.strokeStyle = "rgba(0,0,0,.55)"; g.lineWidth = 6.5; path(); g.strokeStyle = "#fff"; g.lineWidth = 2.6; path();
    for (const s of T.loop ? [0] : [T.startAt, T.endAt]) { const p = T.at(s), [a, b] = this.mp(p.x, p.z); g.save(); g.translate(a, b); g.rotate(Math.atan2(p.tz, p.tx)); g.fillStyle = "#fff"; g.fillRect(-1.6, -6, 3.2, 12); g.fillStyle = "#111"; g.fillRect(-1.6, -3, 3.2, 3); g.fillRect(-1.6, 3, 3.2, 3); g.restore(); } this.dpr = d;
  }

  say(text, ms = 2200, cls = "") { const m = this.D.msg; m.textContent = text; m.className = "h-msg on " + cls; clearTimeout(this.mt); this.mt = setTimeout(() => { m.className = "h-msg"; }, ms); }
  count(v) { const c = this.D.count; c.textContent = v; c.classList.remove("on"); void c.offsetWidth; c.className = "h-count on" + (v === "GO" ? " go" : ""); }
  delta(d) { const e = this.D.delta; e.textContent = (d > 0 ? "+" : "−") + Math.abs(d).toFixed(2); e.className = "h-delta on " + (d > 0 ? "slow" : "fast"); clearTimeout(this.dt); this.dt = setTimeout(() => { e.className = "h-delta"; }, 3000); }

  update(dt, cam, steerRequest, cockpit) {
    const R = this.R, me = R.me, c = me.c, T = this.T, mph = this.set.units === "mph"; this.f++;
    this.t("speed", String(Math.round(c.speed * (mph ? 2.237 : 3.6)))); this.t("unit", mph ? "mph" : "km/h"); this.t("gear", c.frozen ? "N" : c.gear < 0 ? "R" : c.S.ev ? "D" : String(c.gear));
    this.el.classList.toggle("cockpit", cockpit);
    if (!cockpit) this.dial(c);
    this.t("shift", c.gear < 0 ? "Shift to drive" : "Shift to reverse");
    this.D.shift.disabled = R.phase !== "go" || !!me.done;
    this.D.cornerBrake.hidden = !(R.assistBrake > 0.1);
    this.D.gear.classList.toggle("reverse", c.gear < 0);
    if (this.set.handling || !this.D.handling.hidden) this.updateHandling(dt, steerRequest, mph);
    if (this.f % 3 === 0) this.dots();
    if (this.f % 6 === 0) {
      if (R.strip) { this.t("pos", "Drag run"); this.t("of", ""); this.t("lap", `${Math.round(Math.max(0, R.total - Math.max(0, me.prog)))} m to go`); }
      else if (R.mode === "race") { this.t("pos", ord(me.pos)); this.t("of", "of " + R.all.length); this.t("lap", T.loop ? `Lap ${clamp(me.lap + 1, 1, R.cfg.laps)}/${R.cfg.laps}` : `${Math.max(0, (R.total - me.prog) / 1000).toFixed(1)} km to go`); }
      else if (R.mode === "trial") { this.t("pos", "Time trial"); this.t("of", ""); this.t("lap", T.loop ? `Lap ${me.lap + 1}` : `${Math.max(0, (R.total - me.prog) / 1000).toFixed(1)} km to go`); } else { this.t("pos", "Explore"); this.t("of", ""); this.t("lap", `${Math.round(c.p[1])} m above the sea`); }
      const nm = c.loc.d < 60 ? T.nameAt(c.loc.s ?? 0) : ""; if (nm !== this.sect) { this.sect = nm; const s = this.D.sect; if (nm) { s.textContent = nm; s.classList.remove("on"); void s.offsetWidth; s.classList.add("on"); } }
      if (!this.D.board.hidden) for (const r of this.rows) { const e = r.e; r.l.style.order = e.pos; r.l.classList.toggle("out", !!e.off); const g = e === me ? "" : e.off ? "left" : e.done ? clock(e.done, 1) : R.phase !== "go" ? "" : (() => { const s = R.gap(me, e); return Math.abs(s) > 99 ? "" : (s > 0 ? "−" : "+") + Math.abs(s).toFixed(1); })(); if (r.t !== g) r.g.textContent = r.t = g; }
      const L = R.mode === "free" ? "" : [me.laps.length ? `<dt>Last</dt><dd>${clock(me.laps[me.laps.length - 1])}</dd>` : "", me.best || R.record ? `<dt>Best</dt><dd>${clock(Math.min(me.best || 1e9, R.record || 1e9))}</dd>` : ""].join(""); if (this.lp !== L) this.D.laps.innerHTML = this.lp = L;
    }
    if (R.mode !== "free") this.t("time", clock(me.done || Math.max(0, R.t - (T.loop && R.mode !== "race" ? me.lapT : 0)) || 0.0001, me.done ? 3 : 1)); else this.t("time", "");
    this.names(cam);
  }

  updateHandling(dt, steerRequest, mph) {
    if (!this.set.handling) {
      this.D.handling.hidden = true;
      this.handlingSample = null;
      this.handlingElapsed = 0;
      return;
    }
    const me = this.R.me, car = me.c, loc = car.loc, track = this.T;
    const previous = this.handlingSample;
    const elapsed = (this.handlingElapsed += dt);
    const reset = previous && me.ghost > previous.ghost;
    if (previous && !reset && elapsed < 0.16) return;

    // Use the path of the car, since a sliding car can point into the bend
    // while its direction of travel is still taking it wide.
    const speed = Math.hypot(car.v[0], car.v[2]);
    const heading = Math.atan2(-car.v[0], car.v[2]);
    const deltaHeading = heading - (previous?.heading ?? heading);
    const continuous = previous && !reset && elapsed > 0;
    const pathTurn = continuous && speed > 1.5 && previous.speed > 1.5
      ? Math.atan2(Math.sin(deltaHeading), Math.cos(deltaHeading)) * DEGREES / elapsed : null;
    const accel = continuous ? (speed - previous.speed) / elapsed : null;
    const onRoad = loc.s !== undefined && loc.d < loc.half && car.gear > 0;
    const roadTurn = onRoad ? speed * track.k[loc.i] * DEGREES : null;
    const bend = onRoad ? track.bendAhead(loc.s, clamp(speed * 1.4, 14, 56)) : null;
    let pace = "—";
    if (bend) {
      pace = "Open road";
      if (Math.abs(bend.curvature) >= 0.003) {
        const estimate = bendPace(track, car.S, bend.curvature) * (mph ? 2.237 : 3.6);
        const direction = bend.curvature > 0 ? "R" : "L";
        const distance = bend.distance > 1 ? ` · ${Math.round(bend.distance)} m ahead` : "";
        pace = `${direction} ≈${Math.round(estimate)} ${mph ? "mph" : "km/h"}${distance}`;
      }
    }
    this.t("steering", `${turn(steerRequest * 100, "%")} / ${turn(-car.steer * DEGREES, "°", 1)}`);
    this.t("turning", `${turn(pathTurn, "°/s")} / ${turn(roadTurn, "°/s")}`);
    this.t("slide", turn(car.vf > 3 ? -Math.atan2(car.vl, car.vf) * DEGREES : null, "°", 1));
    this.t("acceleration", accel === null ? "—" : `${accel >= 0.05 ? "+" : ""}${accel.toFixed(1)} m/s²`);
    this.t("pace", pace);
    this.t("position", loc.s === undefined ? "—" : `${(loc.s / 1000).toFixed(2)} km`);
    this.handlingSample = { speed, heading, ghost: me.ghost };
    this.handlingElapsed = 0;
    this.D.handling.hidden = false;
  }

  dial(c) {
    const v = this.tach, d = this.dpr || 1, w = v.clientWidth || 210, h = v.clientHeight || 210; if (v.width !== Math.round(w * d)) { v.width = w * d; v.height = h * d; } const g = v.getContext("2d"), S = c.S, max = S.ev ? S.kw : S.red * 1.06, val = S.ev ? S.kw * c.in.gas * clamp(c.speed / 14, 0.08, 1) : c.rpm, k = clamp(val / max, 0, 1); this.nd = (this.nd ?? 0) + (k - (this.nd ?? 0)) * 0.45; const A = Math.PI * 0.78, B = Math.PI * 2.06, r = w * 0.43, a = (t) => A + (B - A) * t;
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.translate(w / 2, h / 2); g.lineCap = "butt"; g.lineWidth = w * 0.045; g.strokeStyle = "rgba(8,10,14,.5)"; g.beginPath(); g.arc(0, 0, r, A, B); g.stroke();
    const red = S.ev ? 1 : S.red / max, hot = !S.ev && c.rpm > S.red * 0.95; if (!S.ev) { g.strokeStyle = "rgba(255,50,40,.75)"; g.beginPath(); g.arc(0, 0, r, a(red * 0.955), B); g.stroke(); }
    g.strokeStyle = hot ? "#ff3b2e" : "#fff"; g.beginPath(); g.arc(0, 0, r, A, a(Math.max(0.004, this.nd))); g.stroke();
    if (!S.ev) { g.fillStyle = "rgba(255,255,255,.78)"; g.font = `600 ${w * 0.058}px "Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; for (let i = 0; i <= S.red / 1000; i++) { const t = a((i * 1000) / max); g.fillText(i, Math.cos(t) * r * 0.86, Math.sin(t) * r * 0.86); } } this.D.gear.classList.toggle("hot", hot);
    if (c.boost > 0.03 && S.snd.turbo) { g.lineWidth = 3; g.strokeStyle = "#4cc2ff"; g.beginPath(); g.arc(0, 0, r * 1.1, A, a(0.32 * c.boost)); g.stroke(); }
  }

  dots() {
    const g = this.map.getContext("2d"), d = this.dpr; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.map.width, this.map.height); g.drawImage(this.base, 0, 0); g.scale(d, d);
    for (const e of [...this.R.all].reverse().sort((a) => (a === this.R.me ? 1 : -1))) { if (e.off) continue; const [x, y] = this.mp(e.c.p[0], e.c.p[2]), mine = e === this.R.me; g.fillStyle = this.col.get(e.id); g.strokeStyle = "rgba(0,0,0,.8)"; g.lineWidth = 1.5; g.beginPath(); if (mine) { const a = Math.atan2(e.c.m[8], e.c.m[2]), q = (r, t) => [x + Math.cos(a + t) * r, y + Math.sin(a + t) * r]; g.moveTo(...q(8, 0)); g.lineTo(...q(6.5, 2.5)); g.lineTo(...q(3, Math.PI)); g.lineTo(...q(6.5, -2.5)); g.closePath(); } else g.arc(x, y, 3.8, 0, 7); g.fill(); g.stroke(); }
  }

  names(cam) {
    const R = this.R, M = cam.matrixWorldInverse.elements, P = cam.projectionMatrix.elements, W = innerWidth, H = innerHeight;
    const used = [], C = cam.position, near = R.all.slice().sort((a, b) => Math.hypot(a.c.p[0] - C.x, a.c.p[2] - C.z) - Math.hypot(b.c.p[0] - C.x, b.c.p[2] - C.z));
    for (const e of near) {
      if (e === R.me) continue; let t = this.tags.get(e.id); if (!t) { t = document.createElement("div"); t.className = "tag" + (e.bot ? " bot" : ""); t.textContent = e.name; t.style.setProperty("--c", this.col.get(e.id)); this.D.tags.append(t); this.tags.set(e.id, t); }
      const p = e.c.p, x = p[0], y = p[1] + e.c.S.hi[1] * 0.55 + 0.75, z = p[2], vx = M[0] * x + M[4] * y + M[8] * z + M[12], vy = M[1] * x + M[5] * y + M[9] * z + M[13], vz = M[2] * x + M[6] * y + M[10] * z + M[14], far = e.bot ? 75 : 260, show = vz < -3 && -vz < far && !e.off && this.set.names !== false;
      if (!show) { if (!t.hidden) t.hidden = true; continue; } t.hidden = false; const sx = ((P[0] * vx + P[8] * vz) / -vz) * 0.5 + 0.5, sy = 0.5 - ((P[5] * vy + P[9] * vz) / -vz) * 0.5; const X = sx * W, Y = sy * H, w = e.name.length * 4 + 12; if (used.some((u) => Math.abs(u[0] - X) < u[2] + w && Math.abs(u[1] - Y) < 24)) { t.hidden = true; continue; } used.push([X, Y, w]); t.style.transform = `translate(${(sx * W).toFixed(1)}px,${(sy * H).toFixed(1)}px) translate(-50%,-100%)`; t.style.opacity = clamp(1.3 + vz / far, 0, 1).toFixed(2);
    }
  }
}
