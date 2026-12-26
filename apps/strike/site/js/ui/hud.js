// The heads-up display, laid out like Counter-Strike's: health and armour
// bottom left, ammo bottom right, money, the round clock and score on top,
// the kill feed top right, a radar top left, a crosshair that opens up as
// you move and spray, plus the buy menu, scoreboard and round banners.

import { WEAPONS, GEAR, AMMO, ammoPrice, maxReserve, BUY_MENU, usableBy } from "../data/weapons.js";
import { CELL } from "../data/maps.js";
import { Game } from "../sim/game.js";
import { STYLES, styleOf } from "../sim/characters.js";
import { activeId } from "../net/session.js";

const $ = (s, el = document) => el.querySelector(s);
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const fmtTime = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
const SIDE = { t: "Terrorists", ct: "Counter-Terrorists" };
const ICON = { head: "⌖", wb: "⧉" };

export class Hud {
  constructor(root) {
    this.root = root;
    this.feed = $("#killfeed", root);
    this.radar = $("#radar", root);
    this.rctx = this.radar.getContext("2d");
    this.chatLog = $("#chatlog", root);
    this.dmg = [];
    this.buyOpen = false;
    this.flash = { end: 0, full: 0, start: 0 };
    this.hitMark = 0;
  }

  setup(world, cfg, names) {
    this.world = world;
    this.cfg = cfg;
    this.names = names;
    this.radarBase = this.drawBase(4);
    this.radarScale = 4 / CELL;
    this.mapBase = null;
    this.map(false);
    this.feed.innerHTML = "";
    this.chatLog.innerHTML = "";
    $("#side-ct-name", this.root).textContent = names.ct;
    $("#side-t-name", this.root).textContent = names.t;
  }

  // drawBase paints the plan of the map, k pixels to a grid square.
  drawBase(k, letters = true) {
    const w = this.world;
    const c = document.createElement("canvas");
    c.width = w.w * k;
    c.height = w.h * k;
    const g = c.getContext("2d");
    for (let j = 0; j < w.h; j++)
      for (let i = 0; i < w.w; i++) {
        const ch = w.grid[j][i];
        g.fillStyle = "#=WwC".includes(ch) ? (ch === "#" ? "rgba(20,24,28,0.9)" : "rgba(60,66,72,0.95)")
          : "rg".includes(ch) ? "rgba(120,126,132,0.85)"
          : ch >= "1" && ch <= "6" ? `rgba(${150 + (ch - 0) * 12},${150 + (ch - 0) * 12},${150 + (ch - 0) * 12},0.85)`
          : "AaBb".includes(ch) ? "rgba(170,90,80,0.85)"
          : ch === "R" ? "rgba(80,160,90,0.85)"
          : "rgba(150,154,158,0.85)";
        if (ch === "r" || ch === "h" || ch === "W" || ch === "w") g.fillStyle = ch === "W" || ch === "w" ? "rgba(60,66,72,0.95)" : "rgba(118,122,128,0.88)";
        if (ch === "~") g.fillStyle = "rgba(18,52,74,0.6)";
        if (ch === ",") g.fillStyle = "rgba(70,130,145,0.85)";
        if (ch === "t") g.fillStyle = "rgba(50,90,45,0.95)";
        if (ch === "c" || ch === "o" || ch === "m") g.fillStyle = "rgba(95,90,80,0.9)";
        g.fillRect(i * k, j * k, k, k);
      }
    g.font = "bold 22px system-ui";
    g.fillStyle = "#ffdd66";
    g.textAlign = "center";
    g.textBaseline = "middle";
    if (letters) for (const [s, p] of Object.entries(w.siteCenter)) g.fillText(s, (p[0] / CELL) * k, (p[2] / CELL) * k);
    return c;
  }

  // ---------- events ----------

  event(e, ctx) {
    const { me, name, side } = ctx;
    switch (e.t) {
      case "kill": this.killFeed(e, ctx); break;
      case "hit":
        if (e.v === me && e.dir) this.dmg.push({ dir: e.dir, t: performance.now() });
        if (e.a === me && e.v !== me) this.hitMark = performance.now();
        break;
      case "roundEnd": {
        const who = e.winner === "ct" ? this.names.ct : this.names.t;
        this.banner(e.how === "elimination" ? `${who} win` : e.reason, e.winner, e.mvp ? `MVP: ${name(e.mvp)}` : "");
        break;
      }
      case "round":
        if (e.phase === "freeze") this.banner(`Round ${e.n}`, null, document.body.classList.contains("touch") ? "Buy your gear — tap Buy" : "Buy your gear — press B", 2.2);
        break;
      case "planted": this.notice(`The bomb has been planted at ${e.site}`, "warn"); break;
      case "defused": this.notice("The bomb has been defused", "good"); break;
      case "rescued": this.notice(`${name(e.by) || "A hostage"} rescued a hostage`, "good"); break;
      case "hostageDied": this.notice(e.by ? `${name(e.by)} killed a hostage` : "A hostage was killed", "warn"); break;
      case "hostage": if (e.p === me) this.notice(e.follow ? "The hostage is following you" : "The hostage will wait here"); break;
      case "ammo": if (e.p === me) this.notice(`+${e.n} ammo`, "good"); break;
      case "msg": if (!e.to || e.to === me) e.big ? this.banner(e.text, null, "", 3) : this.notice(e.text); break;
      case "chat": this.chat(e, ctx); break;
      case "gameover": this.banner(e.score.t > e.score.ct ? `${this.names.t} win the match` : e.score.ct > e.score.t ? `${this.names.ct} win the match` : "The match is a draw", e.score.t > e.score.ct ? "t" : "ct", `${e.score.t} – ${e.score.ct}`, 8); break;
      case "flash":
        if (e.p === me) this.flash = { start: performance.now(), end: performance.now() + e.secs * 1000, full: performance.now() + e.full * 1000 };
        break;
      default: break;
    }
  }

  killFeed(e, ctx) {
    const row = h("div", "kf");
    if (e.k === ctx.me || e.v === ctx.me) row.classList.add("mine");
    const k = ctx.find(e.k), v = ctx.find(e.v);
    if (k && e.k !== e.v) row.append(h("span", k.s, k.n));
    if (e.as) row.append(h("span", "plus", "+"), h("span", ctx.find(e.as)?.s || "", ctx.find(e.as)?.n || ""));
    row.append(h("span", "gun", WEAPONS[e.w]?.name || (e.w === "world" ? "☠" : e.w || "☠")));
    if (e.wb) row.append(h("span", "icon", ICON.wb));
    if (e.hs) row.append(h("span", "icon", ICON.head));
    row.append(h("span", v?.s || "", v?.n || "?"));
    this.feed.prepend(row);
    setTimeout(() => row.remove(), 7000);
    while (this.feed.children.length > 6) this.feed.lastChild.remove();
  }

  banner(text, side, sub = "", secs = 4) {
    const b = $("#banner", this.root);
    b.className = `show ${side || ""}`;
    $(".big", b).textContent = text;
    $(".sub", b).textContent = sub;
    clearTimeout(this.bannerT);
    this.bannerT = setTimeout(() => (b.className = ""), secs * 1000);
  }

  notice(text, kind = "") {
    const n = h("div", `notice ${kind}`, text);
    $("#notices", this.root).append(n);
    setTimeout(() => n.remove(), 3500);
  }

  chat(e, ctx) {
    const p = ctx.find(e.p);
    if (e.team && p?.s !== ctx.side) return;
    const row = h("div", "chatline");
    row.append(h("span", p?.s || "", `${e.team ? "(Team) " : ""}${p?.n || "?"}: `), h("span", "", e.text));
    this.chatLog.append(row);
    setTimeout(() => row.remove(), 12000);
    while (this.chatLog.children.length > 6) this.chatLog.firstChild.remove();
  }

  // ---------- every frame ----------

  update(v, ctx) {
    const s = v.latest;
    const me = v.self;
    const R = this.root;
    const alive = me?.a;
    R.classList.toggle("dead", !alive);
    // Clock and score.
    $("#score-ct", R).textContent = s.score.ct;
    $("#score-t", R).textContent = s.score.t;
    const bomb = s.B?.st === "planted";
    const clock = $("#clock", R);
    clock.textContent = bomb ? "💣" : s.round.ph === "freeze" ? fmtTime(s.round.tm) : fmtTime(s.round.tm);
    clock.classList.toggle("freeze", s.round.ph === "freeze");
    clock.classList.toggle("low", !bomb && s.round.ph === "live" && s.round.tm < 10);
    const aliveCount = (side) => s.P.filter((p) => p.s === side && p.a).length;
    // Dots for a small team; a count for a big one.
    const dots = (n) => (n > 6 ? `${n} alive` : "●".repeat(n));
    $("#alive-ct", R).textContent = dots(aliveCount("ct"));
    $("#alive-t", R).textContent = dots(aliveCount("t"));
    $("#round-n", R).textContent = `Round ${s.round.n} / ${this.cfg.maxRounds}`;

    if (me) {
      $("#hp", R).textContent = me.hp;
      $("#hp", R).parentElement.classList.toggle("low", me.hp <= 25);
      $("#ar", R).textContent = me.ar;
      $("#helmet", R).style.opacity = me.hm ? 1 : 0.25;
      $("#money", R).textContent = `$${me.$}`;
      $("#kit", R).style.display = me.df ? "" : "none";
      $("#c4icon", R).style.display = me.sl?.[5] ? "" : "none";
      const id = activeId(me);
      const w = WEAPONS[id];
      const slot = me.sl?.[me.ac];
      $("#wname", R).textContent = w?.name || "";
      if (w?.mag && slot && !Array.isArray(slot)) {
        $("#ammo", R).textContent = slot.ammo;
        $("#reserve", R).textContent = `/ ${slot.reserve}`;
        $("#ammo", R).classList.toggle("low", slot.ammo <= Math.ceil(w.mag * 0.2));
      } else {
        $("#ammo", R).textContent = Array.isArray(slot) ? slot.length : "";
        $("#reserve", R).textContent = "";
      }
      const nades = (me.sl?.[4] || []).map((g) => ({ he: "HE", flash: "FL", smoke: "SM" })[g]).join(" ");
      $("#nades", R).textContent = nades;
      // The shop shuts after a while, but keeps selling ammo.
      const canShop = this.canShop(v);
      const thumbs = document.body.classList.contains("touch");
      $("#buyhint", R).style.display = canShop && !this.buyOpen && !thumbs ? "" : "none";
      $("#buyhint", R).innerHTML = s.round.buy ? "Press <kbd>B</kbd> to buy" : "Press <kbd>B</kbd> for more ammo";
      if (!canShop && this.buyOpen) this.closeBuy();
      if (this.buyOpen) this.refreshBuy(me, s.round.buy);
      // Planting or defusing.
      const bar = $("#progress", R);
      if (me.us) {
        const total = me.us.k === "plant" ? 3.2 : me.us.kit ? 5 : 10;
        bar.style.display = "";
        $(".fill", bar).style.width = `${Math.min(100, (me.us.t / total) * 100)}%`;
        $(".label", bar).textContent = me.us.k === "plant" ? "Planting the bomb…" : `Defusing${me.us.kit ? " (kit)" : ""}…`;
      } else bar.style.display = "none";
    }
    // Bomb timer, for those who'd hear the beeps anyway.
    const bt = $("#bombtimer", R);
    if (bomb && s.B.left != null) { bt.style.display = ""; bt.textContent = `${s.B.left.toFixed(1)}s`; }
    else bt.style.display = "none";

    this.crosshair(me, ctx);
    this.damage(me, ctx);
    this.flashed();
    this.drawRadar(v, ctx);
    if (this.mapOpen) this.drawMap(v, ctx);
    $("#spectating", R).style.display = !alive && ctx.spec?.p ? "" : "none";
    if (!alive && ctx.spec?.p) $("#spec-name", R).textContent = ctx.spec.p.n;
    $("#scope", R).style.display = ctx.scoped ? "" : "none";
    const hint = $("#usehint", R);
    hint.textContent = ctx.hint || "";
    hint.style.display = ctx.hint ? "" : "none";
    if (this.boardOpen) this.refreshBoard(s, ctx);
  }

  crosshair(me, ctx) {
    const el = $("#crosshair", this.root);
    const w = WEAPONS[activeId(me)];
    if (!me?.a || !w || ctx.scoped) { el.style.display = "none"; return; }
    el.style.display = "";
    let spread = 1.2;
    if (w.spread) spread = Game.prototype.spread.call(null, { vel: me.v, duck: me.d, onGround: me.g, zoom: me.z, recoil: me.rc }, w);
    const fov = ctx.fov * (Math.PI / 180);
    const gap = Math.max(3, Math.min(90, (Math.tan((spread * Math.PI) / 180) / Math.tan(fov / 2)) * (innerHeight / 2)));
    el.style.setProperty("--gap", `${gap.toFixed(1)}px`);
    el.classList.toggle("hit", performance.now() - this.hitMark < 160);
    el.classList.toggle("enemy", !!ctx.aimEnemy);
    const tag = $("#aimname", this.root);
    tag.textContent = ctx.aimName || "";
    tag.className = ctx.aimEnemy ? "enemy" : "friend";
  }

  damage(me, ctx) {
    const box = $("#damage", this.root);
    const now = performance.now();
    this.dmg = this.dmg.filter((d) => now - d.t < 1200);
    box.innerHTML = "";
    if (!me?.a) return;
    for (const d of this.dmg) {
      // Where the shot came from, relative to where you're looking.
      const from = Math.atan2(-(-d.dir[0]), -(-d.dir[2]));
      const rel = from - ctx.yaw;
      const arc = h("div", "arc");
      arc.style.transform = `rotate(${(-rel * 180) / Math.PI}deg)`;
      arc.style.opacity = 1 - (now - d.t) / 1200;
      box.append(arc);
    }
  }

  flashed() {
    const el = $("#flash", this.root);
    const now = performance.now();
    const f = this.flash;
    if (now >= f.end) { el.style.opacity = 0; return; }
    el.style.opacity = now < f.full ? 1 : Math.max(0, (f.end - now) / (f.end - f.full));
  }

  drawRadar(v, ctx) {
    const g = this.rctx;
    const c = this.radar;
    const k = this.radarScale;
    g.clearRect(0, 0, c.width, c.height);
    const base = this.radarBase;
    // The whole map, or on a big one the part around you.
    const me = v.self;
    const fit = Math.min(c.width / base.width, c.height / base.height);
    const near = this.world.map.big && me?.a;
    const sc = near ? fit * 1.7 : fit;
    const place = (full, room, at) => (near && full > room ? Math.min(0, Math.max(room - full, room / 2 - at)) : (room - full) / 2);
    const ox = place(base.width * sc, c.width, (me?.pos[0] || 0) * k * sc), oy = place(base.height * sc, c.height, (me?.pos[2] || 0) * k * sc);
    g.drawImage(base, ox, oy, base.width * sc, base.height * sc);
    this.marks(g, (p) => [ox + p[0] * k * sc, oy + p[2] * k * sc], v, ctx);
  }

  // map opens and closes the whole map.
  map(open) {
    this.mapOpen = open;
    $("#fullmap", this.root).style.display = open ? "" : "none";
  }

  drawMap(v, ctx) {
    const w = this.world;
    const box = $("#fullmap", this.root);
    const c = $("canvas", box);
    const dpr = Math.min(2, devicePixelRatio || 1);
    // As big as fits, leaving room for the line of words under it.
    const px = Math.max(4, Math.min((innerWidth * 0.94) / w.w, (innerHeight - (innerHeight < 520 ? 52 : 120)) / w.h));
    const W = Math.round(w.w * px), H = Math.round(w.h * px);
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr) || !this.mapBase) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
      c.style.width = `${W}px`;
      c.style.height = `${H}px`;
      this.mapBase = this.drawBase(Math.ceil(px * dpr), false);
    }
    const g = c.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(this.mapBase, 0, 0, c.width, c.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const at = (p) => [(p[0] / CELL) * px, (p[2] / CELL) * px];
    const small = innerHeight < 520;
    const label = (text, p, color, size) => {
      const [x, y] = at(p);
      g.font = `bold ${size}px system-ui`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 4;
      g.strokeStyle = "rgba(0,0,0,0.75)";
      g.strokeText(text, x, y);
      g.fillStyle = color;
      g.fillText(text, x, y);
    };
    const middle = (spots) => [0, 1, 2].map((i) => spots.reduce((n, p) => n + p[i], 0) / spots.length);
    if (this.cfg.mode !== "hostage") for (const [s, p] of Object.entries(w.siteCenter)) label(s, p, "#ffdd66", small ? 22 : 34);
    label(`${this.names.ct} start`, middle(w.spawns.ct), "#9fd0ff", small ? 10 : 14);
    label(`${this.names.t} start`, middle(w.spawns.t), "#ffd08a", small ? 10 : 14);
    if (this.cfg.mode !== "bomb") for (const p of this.rescues()) label("Rescue", p, "#a8f0b0", small ? 10 : 14);
    this.marks(g, at, v, ctx, small ? 1.2 : 1.6);
  }

  // rescues finds the middle of each separate rescue zone.
  rescues() {
    if (this.rescueOf === this.world) return this.rescueSpots;
    const w = this.world, seen = new Set(), out = [];
    for (let j = 0; j < w.h; j++) for (let i = 0; i < w.w; i++) {
      if (w.grid[j][i] !== "R" || seen.has(`${i},${j}`)) continue;
      const zone = [], todo = [[i, j]];
      seen.add(`${i},${j}`);
      while (todo.length) {
        const [x, y] = todo.pop();
        zone.push([x, y]);
        for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) if (w.grid[b]?.[a] === "R" && !seen.has(`${a},${b}`)) { seen.add(`${a},${b}`); todo.push([a, b]); }
      }
      const mid = (n) => (zone.reduce((t, z) => t + z[n], 0) / zone.length + 0.5) * CELL;
      if (zone.length > 3) out.push([mid(0), 0, mid(1)]);
    }
    this.rescueOf = w;
    return (this.rescueSpots = out);
  }

  // marks draws everyone you know about: big is how much larger than on the
  // radar, and past 1 your teammates get their names.
  marks(g, at, v, ctx, big = 1) {
    const me = v.self;
    const s = v.snap;
    for (const hst of s.H || []) {
      if (!hst.a || hst.r) continue;
      const [x, y] = at(hst.pos);
      g.fillStyle = "#ffffff";
      g.fillRect(x - 2.5 * big, y - 2.5 * big, 5 * big, 5 * big);
    }
    if (s.B && s.B.st !== "carried" && (me?.s === "t" || s.B.st === "planted")) {
      const [x, y] = at(s.B.pos);
      g.fillStyle = s.B.st === "planted" ? (Math.floor(performance.now() / 300) % 2 ? "#ff3030" : "#ffaa00") : "#ffaa00";
      g.fillRect(x - 3 * big, y - 3 * big, 6 * big, 6 * big);
    }
    // You last, so you're on top of whoever's beside you.
    for (const p of [...s.P.filter((o) => o.id !== ctx.me), ...s.P.filter((o) => o.id === ctx.me)]) {
      if (!p.a || p.s === "spec") continue;
      const mine = p.id === ctx.me;
      const friend = p.s === me?.s || me?.s === "spec" || !me;
      if (!friend && !ctx.spotted.has(p.id)) continue;
      const [x, y] = at(p.pos);
      g.fillStyle = mine ? "#ffffff" : friend ? (p.s === "ct" ? "#5aa9ff" : "#ffb347") : "#ff4040";
      g.beginPath();
      g.arc(x, y, (mine ? 4 : 3.5) * big, 0, Math.PI * 2);
      g.fill();
      if (mine || friend) {
        const yaw = mine ? ctx.yaw : p.y;
        g.strokeStyle = g.fillStyle;
        g.lineWidth = 2 * big;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - Math.sin(yaw) * 9 * big, y - Math.cos(yaw) * 9 * big);
        g.stroke();
        if (big > 1) {
          g.font = `600 ${mine ? 13 : 11}px system-ui`;
          g.textAlign = "center";
          g.textBaseline = "top";
          g.lineWidth = 3;
          g.strokeStyle = "rgba(0,0,0,0.7)";
          g.strokeText(mine ? "You" : p.n, x, y + 8);
          g.fillText(mine ? "You" : p.n, x, y + 8);
        }
      }
      if (p.id === s.B?.c && friend) {
        g.fillStyle = "#ffaa00";
        g.fillRect(x + 3 * big, y - 7 * big, 4 * big, 4 * big);
      }
    }
  }

  // ---------- buy menu ----------

  canShop(v) {
    const me = v?.self;
    const ph = v?.latest.round.ph;
    return !!me?.a && (ph === "freeze" || ph === "live") && this.world.inBuyZone(me.s, me.pos);
  }

  openBuy(me, onBuy) {
    this.buyOpen = true;
    this.onBuy = onBuy;
    const el = $("#buymenu", this.root);
    el.style.display = "";
    const cols = $(".cols", el);
    cols.innerHTML = "";
    BUY_MENU.forEach((cat, ci) => {
      const col = h("div", "col");
      col.append(h("h3", "", `${ci + 1}  ${cat.name}`));
      cat.items.forEach((id, ii) => {
        if (!usableBy(id, me.s)) return;
        const it = WEAPONS[id] || GEAR[id] || AMMO[id];
        const b = h("button", "item");
        b.dataset.id = id;
        b.append(h("span", "n", it.name), h("span", "p", AMMO[id] ? "" : `$${it.price}`));
        b.onclick = () => this.onBuy(id);
        col.append(b);
      });
      cols.append(col);
    });
    this.refreshBuy(me);
  }

  refreshBuy(me, open = true) {
    for (const b of this.root.querySelectorAll("#buymenu .item")) {
      const id = b.dataset.id;
      if (AMMO[id]) {
        const s = me.sl?.[AMMO[id].slot];
        const w = WEAPONS[s?.id];
        const full = !!w && s.reserve >= maxReserve(w);
        b.querySelector(".n").textContent = w ? `${w.name} ammo +${w.mag}` : AMMO[id].name;
        b.querySelector(".p").textContent = !w ? "" : full ? "Full" : `$${ammoPrice(w)}`;
        b.disabled = !w || full || me.$ < ammoPrice(w);
        continue;
      }
      const price = (WEAPONS[id] || GEAR[id]).price;
      const owned = (id === "kevlar" && me.ar >= 100) || (id === "helmet" && me.hm && me.ar >= 100) || (id === "defuser" && me.df) || me.sl?.[1]?.id === id || me.sl?.[2]?.id === id;
      b.disabled = !open || me.$ < price || owned;
      b.classList.toggle("owned", owned);
    }
    $("#buymenu .cash", this.root).textContent = `$${me.$}`;
  }

  closeBuy() {
    this.buyOpen = false;
    $("#buymenu", this.root).style.display = "none";
  }

  // ---------- scoreboard ----------

  board(open) {
    this.boardOpen = open;
    $("#board", this.root).style.display = open ? "" : "none";
  }

  refreshBoard(s, ctx) {
    $("#board", this.root).classList.toggle("wide", s.P.length > 16);
    for (const side of ["ct", "t"]) {
      const body = $(`#board-${side} tbody`, this.root);
      const rows = s.P.filter((p) => p.s === side).sort((a, b) => b.k - a.k || a.de - b.de);
      body.innerHTML = "";
      for (const p of rows) {
        const tr = h("tr", `${p.a ? "" : "deadrow"} ${p.id === ctx.me ? "me" : ""}`);
        const who = h("td", "", p.n);
        if (p.b) who.append(h("span", "style", STYLES[styleOf(p.n)].name));
        tr.append(who, h("td", "", side === ctx.side ? `$${p.$}` : ""), h("td", "", p.k), h("td", "", p.as), h("td", "", p.de), h("td", "", p.mv ? `★${p.mv}` : ""));
        body.append(tr);
      }
      $(`#board-${side} .sc`, this.root).textContent = s.score[side];
    }
  }
}
