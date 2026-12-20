// Small SVG charts drawn from plain numbers: monthly bars, a category
// donut, price lines per store and sparklines.

const NS = "http://www.w3.org/2000/svg";
export const PALETTE = ["#0f9d74", "#e0803a", "#5b6ee1", "#d14d72", "#c9a227", "#2a9fd6", "#8a5cd1", "#6b8e23", "#e05d44", "#4fa3a5", "#b07aa1", "#7f7f7f"];

function svg(w, h, cls) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", `0 0 ${w} ${h}`);
  s.setAttribute("class", cls);
  return s;
}
function node(tag, attrs, text) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// bars: [{month: "YYYY-MM", total}] with the last bar highlighted.
export function bars(data, fmt) {
  const w = 640, h = 200, pad = 26, bw = (w - pad) / data.length;
  const max = Math.max(1, ...data.map((d) => d.total));
  const s = svg(w, h, "chart bars");
  data.forEach((d, i) => {
    const bh = Math.max(d.total ? 3 : 0, ((h - 50) * d.total) / max);
    const x = pad / 2 + i * bw + bw * 0.18, y = h - 24 - bh;
    const g = node("g", { class: i === data.length - 1 ? "now" : "" });
    const r = node("rect", { x, y, width: bw * 0.64, height: bh, rx: 5 });
    r.append(node("title", {}, `${MONTHS[Number(d.month.slice(5)) - 1]} ${d.month.slice(0, 4)}: ${fmt(d.total)} on ${d.count} receipts`));
    g.append(r, node("text", { x: x + bw * 0.32, y: h - 8, class: "lbl" }, MONTHS[Number(d.month.slice(5)) - 1].slice(0, 3)));
    if (d.total && (i === data.length - 1 || d.total === max)) g.append(node("text", { x: x + bw * 0.32, y: y - 6, class: "val" }, fmt(d.total)));
    s.append(g);
  });
  return s;
}

// donut: [{label, value}] → svg with a total in the middle.
export function donut(data, centre) {
  const s = svg(200, 200, "chart donut");
  const total = data.reduce((a, d) => a + d.value, 0) || 1;
  let a0 = -Math.PI / 2;
  const R = 90, r = 58;
  data.forEach((d, i) => {
    const a1 = a0 + (2 * Math.PI * d.value) / total;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, ang) => `${100 + rad * Math.cos(ang)} ${100 + rad * Math.sin(ang)}`;
    const path = data.length === 1
      ? `M ${p(R, 0)} A ${R} ${R} 0 1 1 ${p(R, Math.PI)} A ${R} ${R} 0 1 1 ${p(R, 0)} M ${p(r, 0)} A ${r} ${r} 0 1 0 ${p(r, Math.PI)} A ${r} ${r} 0 1 0 ${p(r, 0)} Z`
      : `M ${p(R, a0)} A ${R} ${R} 0 ${large} 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 ${large} 0 ${p(r, a0)} Z`;
    const el = node("path", { d: path, fill: PALETTE[i % PALETTE.length], "fill-rule": "evenodd" });
    el.append(node("title", {}, `${d.label}: ${Math.round((100 * d.value) / total)}%`));
    s.append(el);
    a0 = a1;
  });
  if (centre) {
    s.append(node("text", { x: 100, y: 98, class: "big" }, centre[0]));
    s.append(node("text", { x: 100, y: 120, class: "small" }, centre[1]));
  }
  return s;
}

// lines: one series per store, [{label, points: [{date, price}]}].
export function lines(series, fmt) {
  const w = 640, h = 240, l = 56, r = 14, t = 14, b = 28;
  const all = series.flatMap((x) => x.points);
  const s = svg(w, h, "chart lines");
  if (!all.length) return s;
  const t0 = Math.min(...all.map((p) => Date.parse(p.date))), t1 = Math.max(...all.map((p) => Date.parse(p.date)));
  let lo = Math.min(...all.map((p) => p.price)), hi = Math.max(...all.map((p) => p.price));
  if (hi - lo < 0.01) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.12;
  lo = Math.max(0, lo - pad); hi += pad;
  const X = (d) => l + (t1 === t0 ? (w - l - r) / 2 : ((Date.parse(d) - t0) / (t1 - t0)) * (w - l - r));
  const Y = (v) => t + (1 - (v - lo) / (hi - lo)) * (h - t - b);
  for (let i = 0; i <= 3; i++) {
    const v = lo + ((hi - lo) * i) / 3;
    s.append(node("line", { x1: l, x2: w - r, y1: Y(v), y2: Y(v), class: "grid" }), node("text", { x: l - 8, y: Y(v) + 4, class: "axis y" }, fmt(v)));
  }
  const d0 = new Date(t0), d1 = new Date(t1);
  s.append(node("text", { x: l, y: h - 8, class: "axis" }, `${MONTHS[d0.getUTCMonth()]} ${d0.getUTCFullYear()}`));
  if (t1 > t0) s.append(node("text", { x: w - r, y: h - 8, class: "axis end" }, `${MONTHS[d1.getUTCMonth()]} ${d1.getUTCFullYear()}`));
  series.forEach((x, i) => {
    const c = PALETTE[i % PALETTE.length];
    const pts = x.points.map((p) => `${X(p.date)},${Y(p.price)}`).join(" ");
    if (x.points.length > 1) s.append(node("polyline", { points: pts, fill: "none", stroke: c, "stroke-width": 2.5, "stroke-linejoin": "round" }));
    for (const p of x.points) {
      const dot = node("circle", { cx: X(p.date), cy: Y(p.price), r: 4.5, fill: c });
      dot.append(node("title", {}, `${x.label}: ${fmt(p.price)} on ${p.date}`));
      s.append(dot);
    }
  });
  return s;
}

export function sparkline(values) {
  const w = 90, h = 28;
  const s = svg(w, h, "spark");
  if (values.length < 2) return s;
  const lo = Math.min(...values), hi = Math.max(...values);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (w - 4) + 2},${hi === lo ? h / 2 : h - 3 - ((v - lo) / (hi - lo)) * (h - 6)}`).join(" ");
  s.append(node("polyline", { points: pts, fill: "none", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }));
  return s;
}
