// cycles puts one mark on every cycle of a voice, from sample `voice` on.
// First the length of a cycle all the way along: at each moment a few likely
// lengths, and then the smoothest way through them, so it can't slip to
// twice or half. Then each mark goes where the sound best repeats.
export function cycles(x, rate, voice) {
  const lo = Math.floor(rate / 400), hi = Math.ceil(rate / 120), hop = Math.round(rate / 200), win = hi * 2;
  const like = [];
  for (let i = voice; i + win + hi < x.length || !like.length; i += hop) {
    const at = Math.max(0, Math.min(i, x.length - win - hi - 1));
    const q = new Float32Array(hi + 2);
    let a = 1e-6, b = 1e-6;
    for (let k = 0; k < win; k++) { a += x[at + k] ** 2; b += (x[at + k + lo - 1] || 0) ** 2; }
    for (let l = lo - 1; l <= hi + 1; l++) {
      let dot = 0;
      for (let k = 0; k < win; k++) dot += x[at + k] * (x[at + k + l] || 0);
      q[l] = dot / Math.sqrt(a * b);
      b += (x[at + win + l] || 0) ** 2 - (x[at + l] || 0) ** 2;
    }
    const c = [];
    for (let l = lo; l <= hi; l++) if (q[l] > q[l - 1] && q[l] >= q[l + 1] && q[l] > 0.3) c.push({ l, cost: 1 - q[l] + l * 0.0006 });
    c.sort((m, n) => m.cost - n.cost);
    like.push(c.length ? c.slice(0, 6) : [{ l: 0, cost: 0.6 }]);
  }
  like.forEach((c, i) => c.forEach((n) => {
    n.sum = n.cost;
    if (!i) return;
    let best = Infinity;
    for (const p of like[i - 1]) {
      const jump = p.l && n.l ? Math.abs(Math.log2(n.l / p.l)) * 6 : 0.4;
      if (p.sum + jump < best) { best = p.sum + jump; n.was = p; }
    }
    n.sum += best;
  }));
  const track = [];
  for (let n = like.at(-1).reduce((a, b) => (b.sum < a.sum ? b : a)); n; n = n.was) track.unshift(n.l);
  const usual = track.filter(Boolean).sort((a, b) => a - b)[track.filter(Boolean).length >> 1] || rate / 210;
  const period = (at) => track[Math.max(0, Math.min(track.length - 1, Math.round((at - voice) / hop)))] || usual;

  let m = voice;
  for (let i = voice; i < voice + period(voice); i++) if (Math.abs(x[i]) > Math.abs(x[m])) m = i;
  const marks = [m];
  while (m + period(m) * 2.2 < x.length) {
    const p = period(m), half = Math.round(p * 0.6);
    let best = -Infinity, to = Math.round(m + p);
    for (let c = Math.round(m + p * 0.92); c <= m + p * 1.08; c++) {
      let dot = 0, e = 1e-9;
      for (let k = -half; k < half; k++) { const y = x[c + k] || 0; dot += (x[m + k] || 0) * y; e += y * y; }
      const q = dot / Math.sqrt(e);
      if (q > best) { best = q; to = c; }
    }
    marks.push(to);
    m = to;
  }
  return marks;
}
