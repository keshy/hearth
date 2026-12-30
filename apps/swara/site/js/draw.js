// Drawing music: the staff, the swaras under it, and the flowing line.
// Noteheads, clefs and accidentals come from the Bravura font.

import { staffNote, keySignature, SWARAS, sthana, beats, semis } from "./theory.js";

const G = { clef: "\uE050", black: "\uE0A4", half: "\uE0A3", whole: "\uE0A2", flagUp: "\uE240", flagDown: "\uE241", flat: "\uE260", natural: "\uE261", sharp: "\uE262", dsharp: "\uE263", dflat: "\uE264", dot: "\uE1E7", time: (n) => String.fromCharCode(0xe080 + n) };
const SIGN = { "-2": G.dflat, "-1": G.flat, 0: G.natural, 1: G.sharp, 2: G.dsharp };
const restGlyph = (d) => d >= 4 ? "\uE4E3" : d >= 2 ? "\uE4E4" : d >= 1 ? "\uE4E5" : d >= 0.5 ? "\uE4E6" : "\uE4E7";
const glyph = (g, x, y, cls = "", size = 40) => `<text class="mus ${cls}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}">${g}</text>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// bars says after which notes a bar line falls, if the notes fill whole bars.
// lead is how many beats come before the first one.
function bars(notes, bar, lead = 0) {
  const cut = [];
  let t = lead ? bar - lead : 0;
  for (let i = 0; i < notes.length; i++) {
    const to = t + notes[i].d;
    if (Math.floor(t / bar + 1e-6) !== Math.floor((to - 1e-6) / bar)) return null;
    if (Math.abs(to / bar - Math.round(to / bar)) < 1e-6) cut.push(i);
    t = to;
  }
  return cut;
}

// tied cuts notes that are held over a bar line, or are too long to write as
// one, into tied ones. Each keeps the number of the note it came from (i).
export function tied(notes, bar, lead = 0) {
  const out = [];
  let t = lead ? bar - lead : 0;
  notes.forEach((n, i) => {
    for (let left = n.d, first = true; left > 1e-6; first = false) {
      const room = bar - (t % bar), most = Math.min(left, room);
      const d = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25].find((x) => x <= most + 1e-6) || most;
      out.push({ ...n, d, i, held: !first });
      t += d;
      left -= d;
    }
  });
  return out;
}

// staff returns an SVG of a phrase. Each note is a group with data-i, so it
// can be tapped and coloured. Options: sa (the written key), script (latin,
// tamil or none), letters (C D E… too), full (R1, G3…), kid (coloured, with
// animals), hide ("staff" or "swaras" for a guessing turn), results (from
// the judge), across (how wide the page is), bar (beats in
// one; 0 for no bar lines), lead (beats before the first bar line), ties
// (cut long notes at the bars), words (a song's syllables to write under
// their notes: {text, at, wide, res}, at being the first note's number).
export function staff(raga, given, o = {}) {
  const lead = o.lead || 0, notes = o.ties && o.bar ? tied(given, o.bar, lead) : given.map((n, i) => ({ ...n, i }));
  const sa = o.sa ?? 60, kid = !!o.kid, script = o.script || "latin";
  const bar = o.bar ?? 4, cut = bar ? bars(notes, bar, lead) : null;
  const key = keySignature(sa);
  const left = kid ? 58 : 48 + key.letters.length * 10 + (cut && !o.plain ? 34 : 10);
  const accidentals = new Map();
  const steps = notes.map((n, i) => {
    const mark = n.s === null ? { step: 6 } : staffNote(raga, n, sa);
    if (o.cancelAccidentals) {
      if (n.s !== null) {
        const before = accidentals.get(mark.step);
        if (before !== undefined && before !== mark.alter && mark.sign === null) mark.sign = mark.alter;
        accidentals.set(mark.step, mark.alter);
      }
      if (cut?.includes(i)) accidentals.clear();
    }
    return mark;
  });
  // What comes after a note's head: longer when it's held, or when the
  // syllable under it needs the room.
  const tail = notes.map((n) => (kid ? 16 : 15) * n.d);
  o.words?.forEach((w, k) => {
    const from = notes.findIndex((n) => n.i === w.at), next = o.words[k + 1], to = next ? notes.findIndex((n) => n.i === next.at) : notes.length;
    let has = 0;
    for (let i = from; i < to; i++) has += 27 + tail[i];
    tail[to - 1] += Math.max(0, w.wide + 7 - has);
  });
  const width = (i, n = notes[i]) => (kid ? 58 : 27) + tail[i] + (n.s !== null && !kid && steps[i].sign !== null ? 12 : 0) + (n.g === "slide" ? 8 : 0);
  // Break into lines at a bar (or anywhere) when it's wider than the page.
  const room = Math.max(300, o.across || 640);
  const rows = [[]];
  let w = left;
  notes.forEach((n, i) => {
    let need = width(i);
    if (cut && (i === 0 || cut.includes(i - 1))) {
      need = 0;
      for (let k = i; k < notes.length; k++) { need += width(k); if (cut.includes(k)) break; }
      if (need > room - left) need = width(i);
    }
    if (rows.at(-1).length && w + need > room) { rows.push([]); w = left; }
    rows.at(-1).push(i);
    w += width(i);
  });
  const high = Math.max(10, ...steps.map((s) => s.step)), low = Math.min(2, ...steps.map((s) => s.step));
  const topPad = 22 + Math.max(0, high - 10) * 5 + (notes.some((n) => n.g === "shake") ? 8 : 0);
  const lowPad = 16 + Math.max(0, 2 - low) * 5;
  const names = (script === "none" ? 4 : kid ? 60 : 26) + (o.letters ? 14 : 0) + (o.full ? 13 : 0), words = names + (o.words ? (o.letters ? 30 : 26) : 0);
  const tall = topPad + 40 + lowPad + words + 6;
  const widths = rows.map((r) => left + r.reduce((t, i) => t + width(i), 0) + 14);
  const W = Math.max(...widths);
  let out = "";
  rows.forEach((row, r) => {
    const top = r * tall + topPad, bottom = top + 40;
    const y = (step) => bottom - (step - 2) * 5;
    const wide = rows.length > 1 && r < rows.length - 1 ? W - 4 : widths[r];
    for (let k = 0; k < 5; k++) out += `<line class="ln" x1="4" x2="${wide}" y1="${top + k * 10}" y2="${top + k * 10}"/>`;
    out += glyph(G.clef, 8, bottom - 10, "clef");
    if (!kid) key.letters.forEach((l, k) => {
      // Where sharps and flats sit in a key signature, by convention.
      const at = key.sign > 0 ? [10, 7, 11, 8, 5, 9, 6][k] : [6, 9, 5, 8, 4, 7, 3][k];
      out += glyph(key.sign > 0 ? G.sharp : G.flat, 38 + k * 10, y(at));
    });
    if (cut && !kid && !o.plain && r === 0) out += glyph(G.time(bar), left - 30, top + 10) + glyph(G.time(4), left - 30, top + 30);
    let x = left;
    const place = {};
    for (const i of row) {
      const n = notes[i];
      place[i] = x + width(i) - tail[i] - (kid ? 40 : 18);
      x += width(i);
      if (cut?.includes(i) && !kid) {
        const end = i === notes.length - 1;
        out += `<line class="bar-ln" x1="${x - 3}" x2="${x - 3}" y1="${top}" y2="${bottom}"/>`;
        if (end) out += `<line class="bar-end" x1="${x + 2}" x2="${x + 2}" y1="${top}" y2="${bottom}"/>`;
      }
    }
    // Pairs of quick notes on a beat share a beam.
    const beam = {};
    let t = beats(notes.slice(0, row[0]));
    for (const i of row) {
      if (notes[i].s !== null && notes[i + 1]?.s !== null && notes[i].d === 0.5 && notes[i + 1]?.d === 0.5 && row.includes(i + 1) && Math.abs(t % 1) < 1e-6 && !kid) { beam[i] = "a"; beam[i + 1] = "b"; }
      t += notes[i].d;
    }
    for (const i of row) {
      const n = notes[i], s = steps[i], px = place[i], py = y(s.step), hx = px + 6;
      if (n.s === null) {
        const dot = n.d === 3 || n.d === 1.5 || n.d === 0.75 ? glyph(G.dot, px + 17, py - 5) : "";
        out += `<g class="n" data-i="${n.i}" data-r="${r}">${glyph(restGlyph(n.d), px, py)}${dot}</g>`;
        continue;
      }
      const res = o.results?.[n.i];
      const color = SWARAS[n.s].color;
      let g = `<rect class="hit" x="${px - 14}" y="${top - topPad + 4}" width="${width(i)}" height="${tall - 6}" rx="8"/>`;
      if (o.hide !== "staff") {
        const ledger = (k) => `<line class="ln" x1="${px - (kid ? 10 : 5)}" x2="${px + (kid ? 26 : 17)}" y1="${y(k)}" y2="${y(k)}"/>`;
        for (let k = 0; k >= s.step; k -= 2) g += ledger(k);
        for (let k = 12; k <= s.step; k += 2) g += ledger(k);
        if (kid) {
          const long = n.d > 1 ? `<rect x="${px + 8}" y="${py - 5}" width="${16 * n.d + 8}" height="10" rx="5" fill="${color}" opacity=".35"/>` : "";
          g += `${long}<circle class="blob" cx="${px + 8}" cy="${py}" r="11" fill="${color}"/>`;
        } else {
          if (n.held) {
            const from = place[i - 1] === undefined ? px - 20 : place[i - 1] + 7, dip = s.step < 6 ? 8 : -8;
            g += `<path class="tie" d="M${from} ${py + dip} Q${(from + px + 4) / 2} ${py + dip * 2} ${px + 4} ${py + dip}"/>`;
          } else if (s.sign !== null) g += glyph(SIGN[s.sign], px - 11, py, "sign");
          g += glyph(n.d >= 4 ? G.whole : n.d >= 2 ? G.half : G.black, px, py, "head");
          if (n.d === 3 || n.d === 1.5 || n.d === 0.75) g += glyph(G.dot, px + 15, py - (s.step % 2 ? 0 : 5));
          if (n.d < 4) {
            const other = beam[i] === "a" ? steps[i + 1] : beam[i] === "b" ? steps[i - 1] : s;
            const up = (s.step + other.step) / 2 < 6;
            const sx = up ? px + 11.3 : px + 0.6;
            const tip = beam[i] ? (up ? y(Math.max(s.step, other.step)) - 32 : y(Math.min(s.step, other.step)) + 32) : up ? py - 35 : py + 35;
            g += `<line class="stem" x1="${sx}" x2="${sx}" y1="${py + (up ? -1.5 : 1.5)}" y2="${tip}"/>`;
            if (beam[i] === "a") g += `<rect class="ink" x="${sx - 0.6}" y="${up ? tip : tip - 5}" width="${place[i + 1] - px + 1.2}" height="5"/>`;
            else if (!beam[i] && n.d < 1) g += glyph(n.d <= 0.25 ? (up ? "\uE242" : "\uE243") : up ? G.flagUp : G.flagDown, sx - 0.5, tip);
          }
        }
        if (n.g === "slide") g += `<path class="orn" d="M${px - 17} ${py + 11} Q${px - 6} ${py + 9} ${px - 3} ${py + 2}"/>`;
        if (n.g === "shake") {
          const wy = Math.min(top, py - (s.step < 6 ? 38 : 8)) - 7;
          g += `<path class="orn" d="M${px - 4} ${wy}${" q2.5 -5 5 0 t5 0".repeat(1)} t5 0 t5 0"/>`;
        }
      }
      const line = bottom + lowPad;
      if (o.hide === "swaras") g += script === "none" ? "" : `<text class="sw q" x="${hx}" y="${line + 14}">?</text>`;
      else if (kid && script !== "none") {
        g += `<text class="beast" x="${px + 8}" y="${line + 22}">${SWARAS[n.s].animal}</text><text class="sw kid" x="${px + 8}" y="${line + 48}" fill="${color}">${esc(script === "tamil" ? SWARAS[n.s].tamil : SWARAS[n.s].name)}</text>`;
        if (n.o > 0) g += `<circle class="oct" cx="${px + 8}" cy="${line + 29}" r="2"/>`;
      } else if (script !== "none") {
        const word = script === "tamil" ? SWARAS[n.s].tamil : SWARAS[n.s].name;
        g += n.held ? `<text class="sw hold" x="${hx}" y="${line + 16}">,</text>` : `<text class="sw" x="${hx}" y="${line + 16}">${esc(word)}${n.a && !o.full ? (n.a < 0 ? "♭" : "♯") : ""}</text>`;
        // Carnatic marks: a dot above or below for the octave, a line above
        // for double speed, a comma for each beat held.
        if (n.o > 0 && !n.held) g += `<circle class="oct" cx="${hx}" cy="${line - 1}" r="1.7"/>`;
        if (n.o < 0 && !n.held) g += `<circle class="oct" cx="${hx}" cy="${line + 21}" r="1.7"/>`;
        if (n.d < 1) g += `<line class="fast" x1="${hx - 11}" x2="${hx + (beam[i] === "a" ? width(i) - 8 : 11)}" y1="${line - 4}" y2="${line - 4}"/>`;
        for (let k = 1; k < n.d; k++) g += `<text class="sw hold" x="${hx + 10 + k * 14}" y="${line + 16}">${k + 1 > n.d ? ";" : ","}</text>`;
        if (o.full) g += `<text class="full" x="${hx}" y="${line + 33.5}">${sthana(raga, n.s, n.a)}</text>`;
      }
      if (o.letters && o.hide !== "swaras" && !n.held) g += `<text class="west" x="${kid ? px + 8 : hx}" y="${line + names - 2}">${s.name}</text>`;
      const w = n.held ? -1 : o.words?.findIndex((x) => x.at === n.i) ?? -1;
      if (w >= 0) g += `<text class="sy ${o.words[w].res ? `r-${o.words[w].res}` : ""}" data-s="${w}" x="${px - 3}" y="${line + names + (o.letters ? 21 : 17)}">${esc(o.words[w].text)}</text>`;
      out += `<g class="n ${res ? `r-${res.result}` : ""} ${o.tap ? "tap" : ""}" data-i="${n.i}" data-r="${r}">${g}</g>`;
    }
  });
  const label = given.map((n) => n.s === null ? "rest" : o.script === "none" ? staffNote(raga, n, sa).name : SWARAS[n.s].name).join(" ");
  // Drawn up to a comfortable size, and never wider than the page.
  const scale = o.scale || 1.5;
  return `<svg class="staff${kid ? " kid" : ""}" viewBox="0 0 ${W.toFixed(0)} ${(rows.length * tall).toFixed(0)}" style="max-width:${Math.round(W * scale)}px" role="img" aria-label="${o.hide ? "A phrase to work out" : esc(label)}">${out}</svg>`;
}

// Lane draws the melody as a line with the learner's own voice over it. For
// a small child the swaras are animals up the side and the voice is a bird.
export class Lane {
  constructor(canvas) {
    this.c = canvas;
    this.trace = [];
  }

  set(raga, notes, line, { kid = false, hide = false, script = "latin" } = {}) {
    Object.assign(this, { raga, notes, line, kid, hide, script, trace: [], from: null, at: null });
    const all = notes.map((n) => semis(raga, n));
    this.low = Math.min(0, ...all) - 1.6;
    this.high = Math.max(...all, 4) + 1.6;
    this.draw();
  }

  // hear adds a moment of the learner's voice (at semitones above Sa).
  hear(t, at, key = false) {
    if (at !== null && this.from === null) this.from = t;
    // A key goes straight to its note: no line drawn from the last one.
    if (key && this.trace.length) this.trace.push([t - this.from, this.trace.at(-1)[1]], [t - this.from, null]);
    if (this.from !== null) this.trace.push([t - this.from, at]);
  }

  draw() {
    const c = this.c, d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth, h = c.clientHeight;
    if (!w || !this.raga) return;
    if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const g = c.getContext("2d"), css = getComputedStyle(c);
    const ink = css.getPropertyValue("--fg"), faint = css.getPropertyValue("--line"), muted = css.getPropertyValue("--muted"), accent = css.getPropertyValue("--accent");
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const left = this.kid ? 48 : 40;
    const long = Math.max(this.line.end, this.trace.length ? this.trace.at(-1)[0] + 0.3 : 0);
    const X = (t) => left + (t / long) * (w - left - 12), Y = (s) => h - 8 - ((s - this.low) / (this.high - this.low)) * (h - 16);
    g.textBaseline = "middle";
    for (let o = -1; o <= 1; o++) for (const s in this.raga.notes) {
      const at = this.raga.notes[s] + 12 * o;
      if (at < this.low + 0.5 || at > this.high - 0.5) continue;
      g.strokeStyle = faint;
      g.lineWidth = s === "S" ? 2 : 1;
      g.beginPath(); g.moveTo(left, Y(at)); g.lineTo(w - 8, Y(at)); g.stroke();
      g.fillStyle = muted;
      g.font = this.kid ? "22px system-ui" : `600 12px ${css.fontFamily}`;
      g.fillText(this.kid ? SWARAS[s].animal : this.script === "tamil" ? SWARAS[s].tamil : SWARAS[s].name, 8, Y(at));
    }
    if (!this.hide) {
      this.notes.forEach((n, i) => {
        const a = this.line.starts[i], z = a + (this.line.end - (this.line.starts[i + 1] ?? this.line.end) < 0 ? 0 : (this.line.starts[i + 1] ?? this.line.end) - a);
        g.strokeStyle = this.kid ? SWARAS[n.s].color : ink;
        g.globalAlpha = this.kid ? 0.45 : 0.22;
        g.lineWidth = this.kid ? 14 : 8;
        g.lineCap = "round";
        g.lineJoin = "round";
        g.beginPath();
        for (let t = a + 0.02; t < z - 0.03; t += 0.02) { const y = Y(this.line.at(t)); t === a + 0.02 ? g.moveTo(X(t), y) : g.lineTo(X(t), y); }
        g.stroke();
      });
      g.globalAlpha = 1;
    }
    if (this.at !== null && this.at >= 0 && this.at <= this.line.end) {
      g.fillStyle = accent;
      g.beginPath(); g.arc(X(this.at), Y(this.line.at(this.at)), this.kid ? 9 : 6, 0, 7); g.fill();
    }
    g.strokeStyle = accent;
    g.lineWidth = this.kid ? 5 : 3;
    g.lineCap = "round";
    g.beginPath();
    let pen = false, last = null;
    // Fold the learner's octave into the phrase's.
    const mean = this.trace.filter((p) => p[1] !== null);
    const mid = mean.length ? mean.reduce((t, p) => t + p[1], 0) / mean.length : 0;
    const want = this.notes.reduce((t, n) => t + semis(this.raga, n), 0) / this.notes.length;
    const fold = this.octave ?? Math.round((mid - want) / 12) * 12;
    for (const [t, at] of this.trace) {
      if (at === null) { pen = false; continue; }
      const y = Math.max(4, Math.min(h - 4, Y(at - fold)));
      if (pen && Math.abs(y - last[1]) < h * 0.5) g.lineTo(X(t), y); else g.moveTo(X(t), y);
      pen = true;
      last = [X(t), y];
    }
    g.stroke();
    if (last && this.live) {
      if (this.kid) { g.font = "26px system-ui"; g.fillText("🐦", last[0] - 8, last[1] - 10); }
      else { g.fillStyle = accent; g.beginPath(); g.arc(last[0], last[1], 5, 0, 7); g.fill(); }
    }
  }
}

// keyboard returns piano keys from one note to another, the raga's marked.
export function keyboard(raga, sa, { kid = false, script = "latin", from = sa - 1, to = sa + 13, only = null } = {}) {
  const black = (m) => [1, 3, 6, 8, 10].includes(((m % 12) + 12) % 12);
  while (black(from)) from--;
  while (black(to)) to++;
  const whites = [];
  for (let m = from; m <= to; m++) if (!black(m)) whites.push(m);
  const w = 100 / whites.length;
  const label = (m) => {
    const at = m - sa, pc = ((at % 12) + 12) % 12;
    const s = Object.keys(raga.notes).find((k) => raga.notes[k] === pc) || raga.extra?.find((x) => raga.notes[x.s] + x.a === pc)?.s;
    if (!s || (only && !only.includes(at))) return "";
    const o = Math.floor(at / 12);
    const word = script === "tamil" ? SWARAS[s].tamil : SWARAS[s].name;
    return `<span class="k-name" ${kid ? `style="--c:${SWARAS[s].color}"` : ""}>${kid ? `<i>${SWARAS[s].animal}</i>` : ""}${word}${o > 0 ? "<sup>•</sup>" : o < 0 ? "<sub>•</sub>" : ""}</span>`;
  };
  const LET = ["C", "", "D", "", "E", "F", "", "G", "", "A", "", "B"];
  const keys = [];
  for (let m = from; m <= to; m++) {
    const b = black(m);
    const i = whites.filter((x) => x < m).length;
    const l = label(m);
    keys.push(`<button type="button" class="key ${b ? "b" : "w"} ${l ? "in" : ""}" data-midi="${m}" style="left:${(b ? i * w - w * 0.31 : i * w).toFixed(3)}%;width:${(b ? w * 0.62 : w).toFixed(3)}%" aria-label="${LET[((m % 12) + 12) % 12] || "black key"}">${l}${b ? "" : `<small>${LET[((m % 12) + 12) % 12]}</small>`}</button>`);
  }
  return `<div class="keys${kid ? " kid" : ""}">${keys.join("")}</div>`;
}
