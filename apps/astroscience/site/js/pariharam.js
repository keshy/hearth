// Pariharams (parikaram, remedial measures) as Tamil families traditionally
// practise them, and which ones a chart calls for. This is the tradition's
// own view, offered to the AI consultant as material to reason with: a graha
// can't be changed, but how its period is lived can be eased by devotion,
// discipline, charity and conduct in the areas it governs.

export const PRINCIPLES = [
  "A chart shows tendencies (karma already in motion); pariharams don't erase it but help a person meet it with steadiness and grace.",
  "Start with what costs nothing: daily prayer or mantra, discipline, and right conduct in the areas the graha rules. Then charity (daanam) and fasting (vratham), then temple visits, and only then homams or gems.",
  "Do a remedy on the graha's own weekday, ideally in its hora or at sunrise, steadily for a set time (often 48 days, a mandalam) rather than once.",
  "Conduct is the strongest remedy: honour what the graha signifies (the Sun's father and authority, the Moon's mother, Saturn's elders and workers).",
  "Gems (rathinam) are the most powerful and the most risky remedy: tradition says to wear one only for a graha that is a functional benefic for the lagna, after an experienced jothidar checks the chart, never for a graha ruling the 6th, 8th or 12th, and never blue sapphire (neelam) without a trial period.",
  "Navagraha pradakshinam (nine rounds of the Navagraha sannidhi, then a round of the main shrine), lighting a lamp there, and the nine Navagraha slokas help every graha at once.",
  "Rahu kalam is the traditional time to pray to Durga for Rahu; Yamagandam and Rahu kalam are avoided for starting new things.",
];

// Per graha. sthalam is the Navagraha temple in the Kaveri delta (around
// Kumbakonam) where the graha is worshipped.
export const PARIHARAMS = {
  sun: {
    day: "Sunday", deity: "Surya Bhagavan; also Shiva",
    sthalam: "Suryanar Kovil (Sivasuryanarayanar), near Kumbakonam",
    mantras: ["Om Suryaya Namaha", "Aditya Hrudayam (taught to Rama by Agastya)", "Surya namaskaram at sunrise"],
    practice: ["Offer water (arghyam) to the rising sun from a copper vessel", "Fast or eat simply on Sundays", "Wear or offer red; red lotus or erukku (arka) flowers"],
    daanam: "Wheat (godhumai), jaggery, red cloth; help fathers, elders or those in public service",
    conduct: "Respect the father and those in authority, keep your word, let go of ego and pride",
    gem: "Ruby (manikkam)",
  },
  moon: {
    day: "Monday", deity: "Ambal (Parvati); Shiva as Chandrasekhara",
    sthalam: "Thingalur (Kailasanathar), near Thiruvaiyaru",
    mantras: ["Om Chandraya Namaha", "Lalitha Sahasranamam or Abhirami Andhadhi", "Somavara (Monday) Shiva pooja"],
    practice: ["Somavara vratham (Monday fast)", "Pray on Pournami (full moon)", "White flowers (alli, jasmine)"],
    daanam: "Rice, milk, curd, white cloth; give water to the thirsty",
    conduct: "Care for and honour the mother; guard sleep and calm; spend time near water",
    gem: "Pearl (muthu)",
  },
  mars: {
    day: "Tuesday", deity: "Murugan (Subramanya)",
    sthalam: "Vaitheeswaran Koil (Angarakan), near Sirkazhi",
    mantras: ["Om Angarakaya Namaha", "Kanda Sashti Kavasam", "Skanda Sashti and Tuesday Murugan worship"],
    practice: ["Tuesday fast", "Kiruthigai and Sashti vratham for Murugan", "Red flowers, senbagam"],
    daanam: "Toor dal (thuvarai), red cloth; help brothers, soldiers, people doing hard physical work",
    conduct: "Channel anger into exercise and courage; settle land and sibling disputes fairly",
    gem: "Red coral (pavazham)",
    dosham: "For Sevvai dosham, families pray to Murugan, often at Vaitheeswaran Koil or Palani, and match charts for marriage.",
  },
  mercury: {
    day: "Wednesday", deity: "Perumal (Vishnu), Sri Krishna",
    sthalam: "Thiruvenkadu (Swetharanyeswarar), near Poompuhar",
    mantras: ["Om Budhaya Namaha", "Vishnu Sahasranamam", "Hayagriva stotram for learning"],
    practice: ["Wednesday worship of Perumal", "Tulasi to Vishnu", "Green clothes or offerings"],
    daanam: "Green gram (pachai payaru), green cloth, books and pens for students; greens for cows",
    conduct: "Speak truthfully and carefully, keep accounts clean, keep learning, help students",
    gem: "Emerald (maragatham)",
  },
  jupiter: {
    day: "Thursday", deity: "Dakshinamurthy (Guru), Sri Rama, one's own guru",
    sthalam: "Alangudi (Apatsahayeswarar), near Kumbakonam",
    mantras: ["Om Gurave Namaha / Om Brihaspataye Namaha", "Dakshinamurthy stotram", "Guru Kavasam"],
    practice: ["Thursday lamp and a garland of chana dal (kondai kadalai) to Dakshinamurthy", "Yellow flowers and clothes", "Read scripture"],
    daanam: "Chana dal (kondai kadalai), turmeric, yellow cloth, books; give to teachers and priests",
    conduct: "Honour teachers and elders, give good counsel freely, keep faith and ethics",
    gem: "Yellow sapphire (pushparagam)",
  },
  venus: {
    day: "Friday", deity: "Mahalakshmi; Andal",
    sthalam: "Kanjanur (Agneeswarar), near Kumbakonam",
    mantras: ["Om Shukraya Namaha", "Sri Suktam or Lakshmi Ashtothram", "Lalitha Sahasranamam on Fridays"],
    practice: ["Friday lamp (ghee) and kolam at the threshold", "Fragrant white flowers", "Keep the home clean and beautiful"],
    daanam: "White field beans (mochai), rice, sugar, white silk, perfume; help women and artists",
    conduct: "Respect women and the spouse, enjoy beauty without excess, keep relationships honest",
    gem: "Diamond (vairam)",
  },
  saturn: {
    day: "Saturday", deity: "Sani Bhagavan; Hanuman; Shiva; Venkateswara (Perumal on Saturdays in Purattasi)",
    sthalam: "Thirunallar (Dharbaranyeswarar), Karaikal: bathe in the Nala theertham",
    mantras: ["Om Shanaischaraya Namaha", "Hanuman Chalisa", "Dasaratha's Sani stotram (Nala charitham is read for Sani)"],
    practice: ["Sesame-oil lamp (ellu ennai deepam) for Sani on Saturdays", "Feed crows rice before eating", "Saturday fast; Purattasi Saturday Perumal worship"],
    daanam: "Black sesame (ellu), black or dark blue cloth, iron, oil; food and help for the old, the poor and labourers",
    conduct: "Patience, discipline and honest hard work; serve elders and workers; don't cut corners",
    gem: "Blue sapphire (neelam), tradition's strongest warning: only after a trial period and an expert's check",
    periods: "Sade sati (Saturn passing the 12th, 1st and 2nd from the Moon, about 7½ years), ashtama sani (8th from the Moon) and Saturn's dasha are the classic times for Sani pariharam.",
  },
  rahu: {
    day: "Saturday, and Rahu kalam each day", deity: "Durga; Naga devatas; Bhairavar",
    sthalam: "Thirunageswaram (Naganathaswamy), near Kumbakonam: milk abhishekam to Rahu",
    mantras: ["Om Rahave Namaha", "Durga Saptashati or Durga Ashtakam", "Durga pooja in Rahu kalam (often Tuesday or Friday)"],
    practice: ["Lemon lamp (elumichai vilakku) for Durga in Rahu kalam", "Worship at a Nagar (snake) shrine", "Avoid starting new work in Rahu kalam"],
    daanam: "Urad dal (ulundhu), blue or smoky cloth; help outcasts and those far from home",
    conduct: "Avoid shortcuts, deception and intoxicants; stay grounded when ambition runs high",
    gem: "Hessonite (gomedhakam)",
  },
  ketu: {
    day: "Tuesday or Thursday; Sankatahara Chaturthi", deity: "Vinayagar (Ganesha); Chitragupta",
    sthalam: "Keezhaperumpallam (Naganathar), near Poompuhar",
    mantras: ["Om Ketave Namaha", "Vinayagar Agaval", "Ganesha Pancharatnam"],
    practice: ["Sankatahara Chaturthi fast for Vinayagar", "Arugampul (durva grass) to Vinayagar", "Meditation, japa, quiet retreat"],
    daanam: "Horse gram (kollu), multi-coloured cloth, blankets; feed dogs",
    conduct: "Practise detachment and spiritual discipline; finish what you start; forgive old hurts",
    gem: "Cat's eye (vaiduryam)",
  },
};

const DUSTHANA = new Set([6, 8, 12]);

function addReason(map, g, why, weight) {
  const cur = map.get(g) || { graha: g, reasons: [], weight: 0 };
  cur.reasons.push(why);
  cur.weight += weight;
  map.set(g, cur);
}

const hasYoga = (c, id) => c.yogas.some((y) => y.id === id && y.present);

// Saturn's transit (gocharam) from the Moon sign: the periods Tamil families
// watch.
export function saturnTransit(moonSign, saturnSign) {
  const fromMoon = ((saturnSign - moonSign + 12) % 12) + 1;
  if (fromMoon === 12) return { fromMoon, name: "Sade sati, first phase (vraya sani)" };
  if (fromMoon === 1) return { fromMoon, name: "Sade sati, peak phase (janma sani)" };
  if (fromMoon === 2) return { fromMoon, name: "Sade sati, last phase (paada sani)" };
  if (fromMoon === 8) return { fromMoon, name: "Ashtama sani (Saturn 8th from the Moon)" };
  if (fromMoon === 4) return { fromMoon, name: "Ardhashtama sani (Saturn 4th from the Moon)" };
  return { fromMoon, name: null };
}

// Which grahas this chart's pariharams should address, strongest need first,
// each with the reasons in plain words.
export function remedyFocus(c, r, transit) {
  const need = new Map();
  const P = c.planets;
  if (r.current) {
    addReason(need, r.current.maha.lord, `runs the current mahadasha`, 3);
    if (r.current.sub.lord !== r.current.maha.lord) addReason(need, r.current.sub.lord, `runs the current bhukti (sub-period)`, 2);
  }
  for (const [g, p] of Object.entries(P)) {
    const s = p.strength?.score ?? 5;
    if (p.dignity === "debilitated") addReason(need, g, "is debilitated (neecham)", 2);
    if (p.combust) addReason(need, g, "is combust (too close to the Sun)", 1);
    if (s < 4 && g !== "rahu" && g !== "ketu") addReason(need, g, `is weak (strength ${s.toFixed(1)}/10)`, 1);
  }
  const ll = c.lagnaLord;
  if ((P[ll].strength?.score ?? 5) < 5 || DUSTHANA.has(P[ll].house)) addReason(need, ll, `is the lagna lord and is under strain (house ${P[ll].house})`, 2);
  if (r.weak) addReason(need, r.weak, "is the weakest planet in the chart", 1);
  if (hasYoga(c, "sevvai_dosham")) addReason(need, "mars", `sits in house ${P.mars.house}, which counts as Sevvai dosham in the common Tamil check`, 1);
  if (hasYoga(c, "kala_sarpa")) {
    addReason(need, "rahu", "all planets lie on one side of the Rahu–Ketu axis (kala sarpa yogam)", 1);
    addReason(need, "ketu", "all planets lie on one side of the Rahu–Ketu axis (kala sarpa yogam)", 1);
  }
  if (transit?.saturn?.name) addReason(need, "saturn", `is now in ${transit.saturn.name}`, 2);
  return [...need.values()].sort((a, b) => b.weight - a.weight).slice(0, 5);
}
