// Turns a saved roster listing into site/hoops/data/teams.json: node build-teams.mjs <listing.txt> <out.json>
//
// Names, numbers, positions, ages, heights and weights come from the listing. Ratings are ours: a
// baseline from size, position, age and experience, then opinions for players we know (KNOWN).
// Colours are plain colours; the jersey and court designs are drawn by the game.
import fs from "node:fs";

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error("usage: build-teams.mjs <listing.txt> <out.json>");

// name: [short, conference, main colour, second, trim, court paint, wood tone 0 pale to 1 dark, jersey style, court pattern]
const TEAMS = {
  "Atlanta Hawks": ["ATL", "E", "#c8202f", "#f2f2ee", "#f3b229", "#c8202f", 0.25, "chevron", "rays"],
  "Boston Celtics": ["BOS", "E", "#0b6b3a", "#f4f4ef", "#b9975b", "#0b6b3a", 0.45, "classic", "parquet"],
  "Brooklyn Nets": ["BKN", "E", "#16171a", "#f0f0f0", "#8d9399", "#3a3d42", 0.55, "band", "herringbone"],
  "Charlotte Hornets": ["CHA", "E", "#0f7f93", "#f1f3f4", "#4b2a86", "#0f7f93", 0.2, "pinstripe", "hex"],
  "Chicago Bulls": ["CHI", "E", "#b8132f", "#f5f3f0", "#141414", "#b8132f", 0.3, "classic", "plain"],
  "Cleveland Cavaliers": ["CLE", "E", "#6d1637", "#f3efe6", "#e0a526", "#6d1637", 0.4, "side", "stripes"],
  "Dallas Mavericks": ["DAL", "W", "#1259a8", "#eef2f6", "#9aa6b2", "#16315e", 0.2, "side", "plain"],
  "Denver Nuggets": ["DEN", "W", "#14284b", "#f4f1e6", "#f2bd2c", "#14284b", 0.35, "peaks", "peaks"],
  "Detroit Pistons": ["DET", "E", "#1d49a8", "#f1f3f7", "#d2202f", "#1d49a8", 0.25, "band", "stripes"],
  "Golden State Warriors": ["GSW", "W", "#1f4596", "#f4f3ec", "#f7bf2e", "#1f4596", 0.15, "ring", "plain"],
  "Houston Rockets": ["HOU", "W", "#c4122e", "#f2f1f1", "#1a1a1c", "#c4122e", 0.3, "chevron", "rays"],
  "Indiana Pacers": ["IND", "E", "#10264f", "#f3f2ec", "#f5b92f", "#10264f", 0.35, "pinstripe", "stripes"],
  "LA Clippers": ["LAC", "W", "#152a55", "#f1f3f6", "#c92036", "#152a55", 0.2, "band", "waves"],
  "Los Angeles Lakers": ["LAL", "W", "#50247f", "#f8b92a", "#f5f1e8", "#50247f", 0.3, "side", "plain"],
  "Memphis Grizzlies": ["MEM", "W", "#5470a4", "#eef1f6", "#12203c", "#12203c", 0.3, "peaks", "hex"],
  "Miami Heat": ["MIA", "E", "#97102f", "#f4f1ef", "#f39a22", "#97102f", 0.25, "chevron", "waves"],
  "Milwaukee Bucks": ["MIL", "E", "#13482b", "#efe9d4", "#4aa3d8", "#13482b", 0.3, "pinstripe", "peaks"],
  "Minnesota Timberwolves": ["MIN", "W", "#122a4c", "#eef1f3", "#74b52c", "#122a4c", 0.45, "peaks", "peaks"],
  "New Orleans Pelicans": ["NOP", "W", "#14284a", "#f3efe4", "#b8975a", "#14284a", 0.35, "ring", "waves"],
  "New York Knicks": ["NYK", "E", "#1666b0", "#f3f4f5", "#f0812b", "#1666b0", 0.4, "classic", "plain"],
  "Oklahoma City Thunder": ["OKC", "W", "#1a7fc3", "#f1f5f8", "#ef5a34", "#1a7fc3", 0.2, "chevron", "rays"],
  "Orlando Magic": ["ORL", "E", "#0f72b9", "#eff3f6", "#14171b", "#0f72b9", 0.2, "pinstripe", "stars"],
  "Philadelphia 76ers": ["PHI", "E", "#125fae", "#f3f4f6", "#d9263c", "#125fae", 0.35, "ring", "stars"],
  "Phoenix Suns": ["PHX", "W", "#2c1a58", "#f4f0ea", "#e8622a", "#2c1a58", 0.2, "rays", "rays"],
  "Portland Trail Blazers": ["POR", "W", "#191a1d", "#f3f2f1", "#d4212f", "#d4212f", 0.4, "slash", "slash"],
  "Sacramento Kings": ["SAC", "W", "#562c84", "#eff0f2", "#8b949c", "#562c84", 0.45, "band", "hex"],
  "San Antonio Spurs": ["SAS", "W", "#1a1b1d", "#eceeef", "#b4bcc3", "#4b5157", 0.3, "classic", "herringbone"],
  "Toronto Raptors": ["TOR", "E", "#bf1531", "#f3f2f2", "#17181a", "#bf1531", 0.35, "slash", "slash"],
  "Utah Jazz": ["UTA", "W", "#33195c", "#f3f0ea", "#6fb7e0", "#33195c", 0.25, "peaks", "peaks"],
  "Washington Wizards": ["WAS", "E", "#132c58", "#f2f3f5", "#dd2338", "#132c58", 0.3, "band", "stars"],
};

// Opinions: overall, then what they're best at. s shooter, m mid-range, f finisher, d dunker,
// h ball handler, p passer, b big man inside, r rebounder, k shot blocker, l lockdown defender, q quick.
const KNOWN = `
Nikola Jokic 97 mbprs|Shai Gilgeous-Alexander 97 mfhlq|Luka Doncic 95 smhp|Giannis Antetokounmpo 95 fdbrk|Victor Wembanyama 96 skbrd|Anthony Edwards 94 sfdhq|Jayson Tatum 92 smrf
Stephen Curry 92 shpq|Kevin Durant 91 smfk|LeBron James 88 fpdb|Donovan Mitchell 92 sfhq|Jalen Brunson 92 mshp|Cade Cunningham 93 mhpf|Tyrese Haliburton 90 sphq|Anthony Davis 89 bkrlm
Devin Booker 90 msh|Jaylen Brown 90 fdml|Kawhi Leonard 89 mlsf|Karl-Anthony Towns 89 sbr|Evan Mobley 89 kblr|Chet Holmgren 88 ksb|Jalen Williams 89 mflh|Paolo Banchero 88 mfbr
Tyrese Maxey 91 sqhf|Joel Embiid 88 bmkr|James Harden 85 shp|Trae Young 86 shpq|LaMelo Ball 87 shpq|Alperen Sengun 88 bpr|Amen Thompson 88 dflqr|Franz Wagner 87 fml|Scottie Barnes 87 fplr
Pascal Siakam 87 fmbs|Bam Adebayo 87 lbmr|Domantas Sabonis 85 brp|De'Aaron Fox 87 qhmf|Ja Morant 86 qdhf|Zion Williamson 86 fdb|Jimmy Butler III 85 mlf|Jimmy Butler 85 mlf|Jaren Jackson Jr. 86 ksl
Lauri Markkanen 86 sdf|Jamal Murray 87 smh|Derrick White 85 slk|Kristaps Porzingis 83 skb|Rudy Gobert 83 krbl|Julius Randle 85 bmf|OG Anunoby 85 lsf|Mikal Bridges 82 slm|Josh Hart 80 rlf
Desmond Bane 85 sml|Darius Garland 84 shp|Jarrett Allen 83 brkd|Dyson Daniels 83 lqh|Jalen Johnson 88 dfrp|Cooper Flagg 88 fmldk|Stephon Castle 83 lqfd|Dylan Harper 83 fhq|Austin Reaves 86 smhp
Tyler Herro 84 smh|Norman Powell 82 sf|Brandon Ingram 84 mfs|Zach LaVine 82 sdm|DeMar DeRozan 81 mf|Paul George 80 sml|Kyrie Irving 85 hsmf|Klay Thompson 77 s|Draymond Green 77 lp|Jrue Holiday 79 lps
Fred VanVleet 78 slp|Damian Lillard 82 shq|CJ McCollum 79 smh|Khris Middleton 73 ms|Bradley Beal 76 msf|Michael Porter Jr. 83 sr|Cameron Johnson 80 sf|Aaron Gordon 82 dfls|Christian Braun 80 fql
Trey Murphy III 85 sdq|Herbert Jones 80 lk|Dejounte Murray 81 mlhq|Jalen Suggs 82 lqs|Alex Caruso 79 lq|Luguentz Dort 80 ls|Isaiah Hartenstein 82 rpb|Cason Wallace 80 lsq|Ausar Thompson 82 lqdr
Jalen Duren 86 brd|Tobias Harris 77 ms|Myles Turner 81 ksb|Andrew Nembhard 80 hpl|Aaron Nesmith 78 sl|Bennedict Mathurin 80 fs|Obi Toppin 77 ds|T.J. McConnell 76 qph|Deni Avdija 87 fprs
Shaedon Sharpe 82 dsf|Donovan Clingan 82 krb|Toumani Camara 79 ls|Scoot Henderson 79 qhf|Walker Kessler 82 krd|Keyonte George 84 shq|Ivica Zubac 83 brk|Brandon Miller 85 smf|Kon Knueppel 85 smp
Miles Bridges 80 dfs|Mark Williams 79 bdr|Coby White 81 sqh|Josh Giddey 83 prh|Matas Buzelis 82 dksf|Nikola Vucevic 78 brs|Ayo Dosunmu 79 qls|Naz Reid 81 sbf|Jaden McDaniels 82 lfk|Donte DiVincenzo 79 sl
Immanuel Quickley 81 sqh|RJ Barrett 81 fm|Jakob Poeltl 79 brk|Gradey Dick 75 s|VJ Edgecombe 84 dqls|Quentin Grimes 79 sl|Kelly Oubre Jr. 78 dfs|Ty Jerome 79 mshp|De'Andre Hunter 78 sm|Max Strus 76 s
Jabari Smith Jr. 81 srk|Reed Sheppard 80 slq|Tari Eason 79 lrf|Steven Adams 76 rb|Dillon Brooks 78 lsm|Jalen Green 82 qdsf|Grayson Allen 78 s|Onyeka Okongwu 81 brks|Nickeil Alexander-Walker 82 slh
Zaccharie Risacher 78 sf|Bilal Coulibaly 78 lqf|Alex Sarr 83 kbs|Alexandre Sarr 83 kbs|Tre Johnson 79 sm|Kyshawn George 80 spl|Ace Bailey 81 smd|Collin Sexton 78 qf|Devin Vassell 80 sml|Keldon Johnson 78 fb
Harrison Barnes 74 s|Payton Pritchard 82 shq|Sam Hauser 76 s|Neemias Queta 78 brk|Anfernee Simons 79 smh|Zach Edey 81 brk|Jaylen Wells 77 sl|Santi Aldama 78 sr|Ty Jerome 79 mshp|Mitchell Robinson 80 rkbd
Dereck Lively II 80 kbdr|Daniel Gafford 78 dkb|P.J. Washington 79 lsk|Naji Marshall 78 fl|Deandre Ayton 79 bmr|Rui Hachimura 78 sm|Marcus Smart 76 lp|Luke Kennard 76 s|Malik Monk 79 shd|Keegan Murray 80 sl
Peyton Watson 81 kldf|Isaiah Joe 78 s|Ajay Mitchell 81 hmf|Aaron Wiggins 77 sf|Wendell Carter Jr. 79 brm|Anthony Black 80 lqh|Jonathan Isaac 75 lk|Kel'el Ware 82 kbds|Andrew Wiggins 80 lsf|Davion Mitchell 77 lqp
Jaime Jaquez Jr. 80 mf|Nikola Jovic 76 sp|Kevin Porter Jr. 79 hsp|Bobby Portis 78 smr|Kyle Kuzma 76 mf|AJ Green 77 s|Ryan Rollins 80 sql|Gary Trent Jr. 75 s|Cam Thomas 80 msh|Nic Claxton 80 klbd|Egor Demin 78 sph
Al Horford 74 slp|Brandin Podziemski 78 psr|Jonathan Kuminga 79 dfq|Moses Moody 76 sl|Buddy Hield 74 s|Yves Missi 77 krbd|Jeremiah Fears 79 qhf|Derik Queen 80 bpf|Jordan Poole 77 shq|Chris Paul 72 phm
Russell Westbrook 77 qfpr|Mike Conley 71 ps|Brook Lopez 75 ks|John Collins 77 dfs|Bogdan Bogdanovic 74 s|Isaiah Jackson 74 kd|Jonas Valanciunas 75 br|Bruce Brown 75 lf|Tim Hardaway Jr. 76 s|Isaiah Stewart 78 klr`
  .trim().split(/[|\n]/).map((l) => l.trim().match(/^(.*) (\d+) (\w+)$/));
const known = new Map(KNOWN.map(([, name, overall, traits]) => [plain(name), { overall: +overall, traits }]));
function plain(s) { return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z ]/g, "").toLowerCase().trim(); }

const SKILLS = ["three", "mid", "finish", "dunk", "handle", "pass", "speed", "jump", "strength", "steal", "block", "rebound", "defence", "stamina"];
const TRAITS = {
  s: { three: 13, mid: 5 }, m: { mid: 13, three: 2 }, f: { finish: 11, dunk: 3 }, d: { dunk: 15, jump: 10 }, h: { handle: 10, speed: 2 }, p: { pass: 14 },
  b: { finish: 9, strength: 7 }, r: { rebound: 11 }, k: { block: 14, jump: 3 }, l: { defence: 13, steal: 10 }, q: { speed: 9 },
};
// A steady, name-based spread so two bench players of the same size don't play the same.
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 2 ** 32; };
const clamp = (v, a = 25, b = 99) => Math.round(Math.min(b, Math.max(a, v)));

function ratings(p) {
  const inch = p.height / 0.0254, tall = (inch - 78.5) / 4, heavy = (p.weight - 97) / 11, k = known.get(plain(p.name));
  const years = Math.min(p.years, 9), age = p.age;
  const overall = k?.overall ?? clamp(66 + years * 0.75 + (hash(p.name) - 0.5) * 7 - Math.max(0, age - 33) * 0.8, 60, 76);
  const o = overall - 75, noise = (key) => (hash(p.name + key) - 0.5) * 12, old = Math.max(0, age - 31);
  const r = {
    three: 70 - tall * 8, mid: 71 - tall * 4, finish: 73 + tall * 3, dunk: 58 + tall * 9 - old * 2, handle: 71 - tall * 11, pass: 69 - tall * 7,
    speed: 76 - tall * 7 - heavy * 3 - old * 1.6, jump: 74 - heavy * 2 - old * 2, strength: 66 + heavy * 9 + tall * 2, steal: 66 - tall * 5,
    block: 52 + tall * 14, rebound: 60 + tall * 12, defence: 70, stamina: 80 - old * 1.3,
  };
  for (const key of SKILLS) r[key] += o * (["three", "mid"].includes(key) ? 0.3 : 0.5) + noise(key) * (k ? 0.4 : 1);
  // A known player whose shot isn't one of his strengths is no threat from there.
  if (k && !/s/.test(k.traits)) r.three -= tall > 0.4 ? 14 : 4;
  if (k && !/[sm]/.test(k.traits)) r.mid -= tall > 0.8 ? 10 : 2;
  for (const t of k?.traits ?? "") for (const [key, v] of Object.entries(TRAITS[t])) r[key] += v * (0.55 + 0.45 * Math.min(1, Math.max(0, (overall - 70) / 20)));
  return { overall, ...Object.fromEntries(SKILLS.map((key) => [key, clamp(r[key])])) };
}

const text = fs.readFileSync(src, "utf8"), updated = text.match(/Updated ([A-Z][a-z]+ \d+, \d+)/)?.[1] ?? "";
const teams = [], missing = new Set(known.keys());
for (const block of text.split(/^## /m).slice(1)) {
  const title = block.match(/^(.*?) Roster/)?.[1]?.replace("Los Angeles Clippers", "LA Clippers"), t = TEAMS[title];
  if (!t) continue;
  const players = [];
  for (const line of block.split("\n")) {
    const m = line.match(/^\| ([^|]+?) \| ([^|]*?) \| ([^|]*?) \| ([^|]*?) \| ([^|]*?) \| ([^|]*?) \| ([^|]*?) \|/);
    if (!m || m[1] === "Player" || !m[1].trim() || m[1].startsWith("---")) continue;
    const [, name, number, pos, age, height, weight, exp] = m, h = height.match(/(\d+)' ?(\d+)/), kg = parseInt(weight, 10) * 0.45359;
    const p = { name, number: /^\d+$/.test(number) ? number : "", pos: pos.replace(/[^GFC]/g, "")[0] ?? "F", age: parseInt(age, 10) || 25, height: h ? +((+h[1] * 12 + +h[2]) * 0.0254).toFixed(3) : 1.98, weight: Math.round(kg) || 98, years: /rookie/i.test(exp) ? 0 : parseInt(exp, 10) || 0 };
    missing.delete(plain(name));
    const { years, ...keep } = p;
    players.push({ ...keep, ...ratings(p) });
  }
  // The five who start: the best line-up that covers point guard to centre.
  players.sort((a, b) => b.overall - a.overall);
  const size = (p) => p.height + (p.pos === "C" ? 0.05 : p.pos === "G" ? -0.04 : 0);
  const five = players.slice(0, 5);
  const need = (test, n) => { while (five.filter(test).length < n) { const add = players.find((p) => test(p) && !five.includes(p)); const drop = [...five].reverse().find((p) => !test(p)); if (!add || !drop) break; five[five.indexOf(drop)] = add; } };
  need((p) => p.height >= 2.05, 1);
  need((p) => p.handle >= 72, 2);
  five.sort((a, b) => size(a) - size(b));
  const lineup = [...five, ...players.filter((p) => !five.includes(p))];
  const [short, conference, main, second, trim, paint, wood, jersey, court] = t;
  const nick = title.replace(/^(Atlanta|Boston|Brooklyn|Charlotte|Chicago|Cleveland|Dallas|Denver|Detroit|Golden State|Houston|Indiana|LA|Los Angeles|Memphis|Miami|Milwaukee|Minnesota|New Orleans|New York|Oklahoma City|Orlando|Philadelphia|Phoenix|Portland|Sacramento|San Antonio|Toronto|Utah|Washington) /, "");
  const top = lineup.slice(0, 5).reduce((s, p) => s + p.overall, 0) / 5, bench = lineup.slice(5, 9).reduce((s, p) => s + p.overall, 0) / Math.max(1, lineup.slice(5, 9).length);
  teams.push({ id: short.toLowerCase(), short, city: title.slice(0, -nick.length - 1), name: nick, conference, rating: Math.round(top * 0.78 + bench * 0.22), colors: { main, second, trim }, court: { paint, wood, pattern: court }, jersey, players: lineup });
}
teams.sort((a, b) => (a.city + a.name).localeCompare(b.city + b.name));
fs.writeFileSync(out, JSON.stringify({ updated, teams }).replace(/\{"name"/g, '\n{"name"').replace(/\{"id"/g, '\n\n{"id"') + "\n");
console.log(teams.length, "teams,", teams.reduce((s, t) => s + t.players.length, 0), "players, listed", updated);
for (const t of [...teams].sort((a, b) => b.rating - a.rating)) console.log(t.short, t.rating, "|", t.players.slice(0, 5).map((p) => `${p.name} ${p.pos} ${p.overall}`).join(", "));
console.log("known but not listed:", [...missing].join(", "));
