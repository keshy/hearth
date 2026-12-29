// A season: a fixture list, the other results, the table and the playoffs. Plain data, so it saves as JSON.

function random(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; }; }

/** Every team plays once on each of `games` days. */
export function newSeason(teams, mine, games = 29, seed = Date.now()) {
  const r = random(seed), ids = teams.map((t) => t.id);
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  // Circle method: one team stays put, the rest turn round it.
  const days = [];
  for (let d = 0; d < games; d++) {
    const turn = [ids[0], ...ids.slice(1).map((_, i) => ids[1 + ((i + d) % (ids.length - 1))])], day = [];
    for (let i = 0; i < ids.length / 2; i++) { const a = turn[i], b = turn[ids.length - 1 - i]; day.push({ home: (d + i + Math.floor(d / 29)) % 2 ? a : b, away: (d + i + Math.floor(d / 29)) % 2 ? b : a, score: null }); }
    days.push(day);
  }
  return { mine, seed, day: 0, days, playoffs: null, champion: null };
}

export const today = (s) => (s.playoffs ? s.playoffs.at(-1)?.find((g) => !g.score && [g.home, g.away].includes(s.mine)) : s.days[s.day]?.find((g) => [g.home, g.away].includes(s.mine))) ?? null;

/** A saved season can only run with all the teams in its schedule. */
export function seasonMatchesLeague(season, teams) {
  const ids = new Set(teams.map((team) => team.id));
  if (!ids.has(season.mine) || (season.champion && !ids.has(season.champion))) return false;
  const playoffs = season.playoffs ?? [];
  if (!Array.isArray(season.days) || !season.days.length || !Array.isArray(playoffs)) return false;
  return [...season.days, ...playoffs].every((round) => Array.isArray(round) &&
    round.every((game) => game && ids.has(game.home) && ids.has(game.away)));
}

/** A believable score for a game nobody watched. */
export function quickResult(home, away, r) {
  const bell = () => r() + r() + r() - 1.5, base = 112 + bell() * 12, gap = (home.rating - away.rating) * 2.1 + 2.4 + bell() * 17;
  let a = Math.round(base + gap / 2), b = Math.round(base - gap / 2); if (a === b) r() < 0.55 ? a++ : b++;
  return [a, b];
}

/** Records my score (if I had a game), plays everyone else's and moves on. */
export function finishDay(s, teams, score) {
  const by = new Map(teams.map((t) => [t.id, t])), r = random(s.seed + s.day * 977 + (s.playoffs?.length ?? 0) * 7919), g = today(s);
  if (g && score) g.score = score;
  const list = s.playoffs ? s.playoffs.at(-1) : s.days[s.day];
  for (const x of list) x.score ??= quickResult(by.get(x.home), by.get(x.away), r);
  if (s.playoffs) return nextRound(s, teams);
  s.day++;
  if (s.day >= s.days.length) { s.playoffs = []; nextRound(s, teams); }
  return s;
}

export function standings(s, teams, conference) {
  const row = new Map(teams.filter((t) => !conference || t.conference === conference).map((t) => [t.id, { id: t.id, team: t, w: 0, l: 0, diff: 0 }]));
  for (const day of s.days) for (const g of day) if (g.score) for (const [id, d] of [[g.home, g.score[0] - g.score[1]], [g.away, g.score[1] - g.score[0]]]) { const x = row.get(id); if (x) { x[d > 0 ? "w" : "l"]++; x.diff += d; } }
  return [...row.values()].sort((a, b) => b.w - b.l - (a.w - a.l) || b.diff - a.diff || (a.id < b.id ? -1 : 1));
}

export const ROUNDS = ["First round", "Conference semi-finals", "Conference finals", "The Finals"];
const winner = (g) => (g.score[0] > g.score[1] ? g.home : g.away);

function nextRound(s, teams) {
  const seeds = (c) => standings(s, teams, c).slice(0, 8).map((x) => x.id), better = (a, b) => { const all = standings(s, teams).map((x) => x.id); return all.indexOf(a) < all.indexOf(b) ? { home: a, away: b, score: null } : { home: b, away: a, score: null }; };
  if (!s.playoffs.length) { s.playoffs.push(["E", "W"].flatMap((c) => { const t = seeds(c); return [[0, 7], [3, 4], [1, 6], [2, 5]].map(([a, b]) => ({ home: t[a], away: t[b], score: null })); })); return s; }
  const won = s.playoffs.at(-1).map(winner);
  if (won.length === 1) { s.champion = won[0]; return s; }
  s.playoffs.push(Array.from({ length: won.length / 2 }, (_, i) => better(won[i * 2], won[i * 2 + 1])));
  return s;
}

/** Has my team been knocked out (or missed the playoffs)? */
export const isOut = (s) => !!s.playoffs && !s.champion && !s.playoffs.at(-1).some((g) => [g.home, g.away].includes(s.mine));
