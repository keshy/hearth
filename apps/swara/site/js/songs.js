// The bhajans: old songs whose words and tunes belong to everybody. The notes
// were checked against published notation (from), and where the publishers
// differ in an ornament, the plainer one that most agree on is here.
//
// In a line, words has its syllables, joined by hyphens, spelled so the
// Devanagari and Tamil can be made from them (script.js). tune has one group
// of notes per syllable; a hyphen joins notes sung on the same one. b and #
// step outside the raga. means is what the line says.

import { parse } from "./theory.js";

const KHAMAJ = { id: "khamaj", name: "Khamaj", tamil: "கமாஸ்", notes: { S: 0, R: 2, G: 4, M: 5, P: 7, D: 9, N: 10 }, mood: "tender and devotional" };
const GARA = { ...KHAMAJ, id: "gara", name: "Mishra Gara", tamil: "மிஷ்ர காரா", mood: "homely and warm" };
const MALAHARI = { id: "malahari", name: "Malahari", tamil: "மலஹரி", notes: { S: 0, R: 1, G: 4, M: 5, P: 7, D: 8 }, mood: "calm and grave" };
const MOHANAM = { id: "mohanam", name: "Mohanam", tamil: "மோகனம்", notes: { S: 0, R: 2, G: 4, P: 7, D: 9 }, mood: "happy and open" };
const SHANKARA = { id: "shankarabharanam", name: "Shankarabharanam", tamil: "சங்கராபரணம்", notes: { S: 0, R: 2, G: 4, M: 5, P: 7, D: 9, N: 11 }, mood: "bright and settled" };

export const SONGS = [
  { id: "raghupati", name: "Raghupati Raghava", to: "Rama", icon: "🏹", raga: GARA, bar: 4, beat: 0.52, level: 1, hindi: true,
    by: "Traditional; this tune by V. D. Paluskar (1872–1931)",
    about: "The Ram Dhun. Everyone in India knows it, it stays within a few notes, and it's meant for a room full of people.",
    from: "sharda.org, vishwamohini.com, onlinesangeet.com, synthesizernotes.com",
    lines: [
      { words: "ra-ghu-pa-ti raa-gha-va raa-jaa raam", tune: "S S S S S:2 N. D. N.:2 R:2 R-M-G-M", means: "Rama, lord of the Raghu clan, king Rama," },
      { words: "pa-ti-ta paa-va-na see-taa raam", tune: "R Gb:2 R S:2 N. D. N.:2 Gb-R S:4", means: "Sita's Rama, who lifts up the fallen." },
      { words: "see-taa raa-ma ja-ya see-taa raam", tune: "G:2 G:2 G G G R S:2 G:2 M:4", means: "Sita and Rama, victory to Sita and Rama." },
      { words: "bha-ja pyaa-re too see-taa raam", tune: "R R M:2 P:2 Db-P M:2 Gb-R S:4", means: "Dear one, sing of Sita and Rama." },
      { words: "ee-shwa-ra al-laah te-ro naam", tune: "G:2 G G G:2 G-R S:2 G:2 M:4", means: "Ishwar and Allah are both your names." },
      { words: "sab-ko san-ma-ti de bha-ga-vaan", tune: "R R M:2 P P Db-P M:2 Gb-R S:4", means: "Lord, give good sense to everyone." },
    ], order: [0, 1, 2, 3, 0, 1, 4, 5, 0, 1] },
  { id: "mooshika", name: "Mooshika Vahana", to: "Ganesha", icon: "🐘", raga: MOHANAM, bar: 4, beat: 0.46, level: 1,
    by: "Traditional", about: "Eight names of Ganesha, each line ending in Gajanana, the elephant-faced one. The easiest way into Mohanam.",
    from: "saifinearts.in",
    lines: [
      { words: "moo-Shi-ka vaa-ha-na ga-jaa-na-na", tune: "G:2 G P R:2 S S S S:2 R G:4", means: "You who ride a mouse, Gajanana," },
      { words: "mo-da-ka ha-sta ga-jaa-na-na", tune: "G:2 G G P:2 P:2 P G:2 P D:4", means: "who hold a sweet modaka in your hand," },
      { words: "shyaa-ma-la ka-rNa ga-jaa-na-na", tune: "G:2 P D S':2 S':2 S' S':2 D S':3-P", means: "with dark and lovely ears," },
      { words: "vi-lam-bi-ta soo-tra ga-jaa-na-na", tune: "P D S' S' D:2 P:2 P G:2 R S:4", means: "with a long thread across your chest," },
      { words: "vaa-ma-na roo-pa ga-jaa-na-na", tune: "G:2 G P R:2 S:2 S S:2 R G:4", means: "small and round in form," },
      { words: "ma-he-shwa-ra pu-tra ga-jaa-na-na", tune: "G G G G P:2 P:2 P G:2 P D:4", means: "son of the great lord Shiva," },
      { words: "vi-ghna vi-naa-ya-ka ga-jaa-na-na", tune: "G:2 P D S':2 S' S' S' S':2 D S':3-P", means: "who take away whatever's in the way:" },
      { words: "paa-da na-ma-ste ga-jaa-na-na", tune: "P-D S' S' D:2 P:2 P G:2 R S:4", means: "at your feet I bow, Gajanana." },
    ] },
  { id: "shyamale", name: "Shyamale Meenakshi", to: "Meenakshi", icon: "🪷", raga: SHANKARA, bar: 4, beat: 0.62, level: 1,
    by: "Muthuswami Dikshitar (1775–1835)", about: "To the goddess of Madurai. Dikshitar heard the tune we call Twinkle Twinkle from a European band, and grew this out of it.",
    from: "musicmaster.in, bhmurali.com, breathemusicacademy.com",
    lines: [
      { words: "shyaa-ma-Le mee-naa-kShi", tune: "S:1.5 R:0.5 G M P:2 P:2", means: "Dark-hued Meenakshi, whose eyes are like fish," },
      { words: "sun-da-re-shwa-ra saa-kShi", tune: "D:1.5 N:0.5 S' S':0.5 N:0.5 D-P M-G", means: "on whom Sundareshwara always looks," },
      { words: "shan-ka-ri gu-ru gu-ha sa-", tune: "M D M R G P G S", means: "Shankari, mother of Guruguha," },
      { words: "-mu-dbha-ve shi-ve va", tune: "R M R N. S:2 S:2", means: "auspicious one, protect me." },
      { words: "paa-ma-ra mo-cha-ni", tune: "P:2 P P M:2 M M", means: "You set the unknowing free," },
      { words: "pan-ka-ja lo-cha-ni", tune: "G:2 G G R:2 R R", means: "with eyes like the lotus." },
      { words: "pa-dmaa-sa-na vaa-Nee ha-ri", tune: "P:2 P D:0.5 P:0.5 M:2 M P:0.5 M:0.5", means: "Brahma, Saraswati, Vishnu" },
      { words: "la-kShmee vi-nu-te shaam-bha-vi", tune: "G:2 G M:0.5 G:0.5 R:2 R G:0.5 R:0.5", means: "and Lakshmi praise you, Shambhavi." },
    ], order: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3] },
  { id: "gananatha", name: "Sri Gananatha", to: "Ganesha", icon: "🐘", raga: MALAHARI, bar: 6, beat: 0.56, level: 2,
    by: "Purandara Dasa (1484–1564)", about: "The first song of every Carnatic student for some five hundred years. Rupaka tala: six beats to the cycle.",
    from: "Ganamrutha Bodhini, by way of karnatik.com, shivkumar.org and dhanyasy.org",
    lines: [
      { words: "shree ga-Na-naa-tha sin-dhoo-ra va-rNa", tune: "M-P D S' S' R' R' S'-D P M P", means: "Lord of the ganas, red as vermilion," },
      { words: "ka-ru-Naa saa-ga-ra ka-ri va-da-na", tune: "R M P D M P D P M G-R S", means: "ocean of kindness, with an elephant's face," },
      { words: "lam-bo-da-ra la-ku-mi-ka-raa", tune: "S:2 R-M G R S R G R S:2", means: "big of belly, who bring good fortune," },
      { words: "am-baa su-ta a-ma-ra vi-nu-ta", tune: "R-M P-D M P D P M G R S", means: "son of Amba, praised by the gods." },
      { words: "si-ddha chaa-ra-Na ga-Na se-vi-ta", tune: "M P D-S' S' R' R' S' D-P M P", means: "The siddhas and the ganas serve you." },
      { words: "si-ddhi vi-naa-ya-ka te na-mo na-mo", tune: "R M P D M P D-P M G R S", means: "Vinayaka, giver of success, I bow to you." },
      { words: "sa-ka-la vi-dyaa-di poo-ji-ta", tune: "M P D S' S'-R'-R' S' D-P M P", means: "Honoured before any learning begins," },
      { words: "sa-rvo-tta-ma te na-mo na-mo", tune: "R-M P-D M P D-P M G R S", means: "best of all, I bow to you." },
    ], order: [0, 1, 2, 3, 2, 4, 5, 2, 3, 2, 6, 7, 2, 3, 2] },
  { id: "santatam", name: "Santatam Pahimam", to: "Shyamala, goddess of music", icon: "🦜", raga: SHANKARA, bar: 3, beat: 0.6, level: 2,
    by: "Muthuswami Dikshitar (1775–1835)", about: "A prayer to the goddess of music, on the tune of God Save the King. Three beats to the bar.",
    from: "breathemusicacademy.com, samskriti.com, guru-guha.blogspot.com",
    lines: [
      { words: "san-ta-tam paa-hi maam", tune: "S S R N.:1.5 S:0.5 R", means: "Protect me always," },
      { words: "san-gee-ta shyaa-ma-Le", tune: "G G M G:1.5 R:0.5 S", means: "Shyamala, who are music itself," },
      { words: "sa-rvaa-dhaa-re ja-na-ni", tune: "R S N. S:1.5 P.:0.5 D.:0.5 N.:0.5", means: "mother, on whom everything rests," },
      { words: "sa-rvaa-dhaa-re", tune: "R S N. S:3", means: "on whom everything rests." },
      { words: "chin-ti-taa-rtha pra-de", tune: "P P P P:1.5 M:0.5 G", means: "You give what is wished for," },
      { words: "chi-droo-pi-Ni shi-ve", tune: "M M M M:1.5 G:0.5 R", means: "awareness itself, auspicious one," },
      { words: "shree gu-ru gu-ha se-vi-te", tune: "G M:0.5 G:0.5 R:0.5 S:0.5 G:1.5 M:0.5 P", means: "whom Guruguha serves," },
      { words: "shi-va mo-haa-kaa-re", tune: "D:0.5 P:0.5 M G R S:2", means: "whose beauty enchants Shiva." },
    ], order: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3] },
  { id: "shakti", name: "Shakti Sahita Ganapatim", to: "Ganesha", icon: "🐘", raga: SHANKARA, bar: 3, beat: 0.42, level: 2,
    by: "Muthuswami Dikshitar (1775–1835)", about: "Ganesha beside his mother. A quick swing in threes, from a French dance tune.",
    from: "musicmaster.in, bhmurali.com, breathemusicacademy.com",
    lines: [
      { words: "sha-kti sa-hi-ta ga-Na-pa-tim", tune: "G:2 G G M G R S R S:3", means: "On Ganapati, with Shakti beside him," },
      { words: "shan-ka-raa-di se-vi-tam vi-", tune: "N.:2 S R:2 N. S:2 R G:2 S", means: "whom Shiva and the others honour," },
      { words: "-ra-kta sa-ka-la mu-ni-va-ra su-ra", tune: "G:2 G G M G R S R S R G", means: "whom sages free of all wanting," },
      { words: "raa-ja vi-nu-ta gu-ru-gu-ham", tune: "M:2 G R G S P. S N. S:3", means: "Indra and Guruguha praise," },
      { words: "bha-ktaa-Li po-Sha-kam", tune: "R:3 N.:2 P. S:2 G R:3", means: "who looks after all his devotees," },
      { words: "bha-va-su-tam vi-naa-ya-kam", tune: "R G R N.:2 P. S:2 G R:3", means: "Vinayaka, Shiva's son," },
      { words: "bhu-kti mu-kti pra-dam bhoo-Shi-taan-gam", tune: "P D P M P M G M G R:3", means: "giver of joy and of freedom, richly adorned," },
      { words: "ra-kta paa-daam-bu-jam bhaa-va-yaa-mi", tune: "S R S N. S N. P. D. N. S:3", means: "with feet like red lotuses, I meditate." },
    ], order: [0, 1, 2, 3, 4, 5, 6, 7, 4, 5, 6, 7, 0, 1, 2, 3] },
  { id: "vaishnava", name: "Vaishnava Janato", to: "Vishnu", icon: "🪈", raga: KHAMAJ, bar: 4, lead: 3, beat: 0.6, level: 3, hindi: true,
    by: "Narsinh Mehta (15th century), in Gujarati", about: "What makes a good person, by a poet who left out temples and rituals altogether. Gandhi's favourite. Both Nis are in it: listen for the lower one coming down.",
    from: "sharda.org, sarasbhajan.com, bansurisargam.blogspot.com",
    lines: [
      { words: "vai-ShNa-va ja-na to te-ne ka-hi-ye je", tune: "S-R S:0.5 G:0.5 G G G:0.5-M:0.5-R:0.5-G:1.5 G-M P P:0.5-D:0.5 D M G:2", means: "Call them people of God" },
      { words: "pee-Da pa-raa-yee jaa-Ne re", tune: "G-M P:0.5 P:0.5 P:0.5-D-P:0.5 D:0.5-N#:0.5-S'-N N:0.5-D:0.5-P:0.5-D:0.5 P G-P-M-G:2", means: "who feel another's pain." },
      { words: "pa-ra du-kkhe u-pa-kaa-ra ka-re to-ye", tune: "G:0.5 M:0.5 D:2 D:2 D D D-N D N P-D P P:2", means: "They help those who suffer," },
      { words: "ma-na a-bhi-maa-na na aa-Ne re", tune: "G M P:0.5 P:0.5 P:0.5-D-P:0.5 D:0.5-N#:0.5 S'-N N:0.5-D:0.5-P:0.5-D:0.5 P G-P-M-G:2", means: "and let no pride into their minds." },
      { words: "sa-ka-la lo-ka maan sa-hu-ne van-de", tune: "N#:0.5 N#:0.5 N# N#:2 N# N#-D:2 N#:0.5 S':0.5 S':2 N#:2 S':3", means: "They bow to everyone in the world" },
      { words: "nin-daa na ka-re ke-nee re", tune: "D-N D:0.5-P:0.5 P:0.5-D-P:0.5 D:0.5 N#:0.5-S'-N N:0.5-D:0.5-P:0.5-D:0.5 P G-P-M-G:2", means: "and speak ill of no one." },
      { words: "vaa-cha kaa-chha ma-na ni-shcha-la raa-khe", tune: "S-R S G:2 G G G G M P P-P:0.5-D:0.5 M-G:2", means: "Their words, deeds and thoughts are steady:" },
      { words: "dha-na dha-na ja-na-nee te-nee re", tune: "G M P:0.5 P:0.5 P:0.5 D-P:0.5 D:0.5-N#:0.5-S'-N N:0.5-D:0.5-P:0.5-D:0.5 P G-P-M-G:2", means: "blessed is the mother who bore them." },
    ], order: [0, 1, 2, 3, 0, 1, 4, 5, 6, 7, 0, 1] },
];

// Each line gets its notes, and for every syllable which of them are its own.
for (const s of SONGS) {
  s.order ||= s.lines.map((_, i) => i);
  for (const l of s.lines) {
    l.notes = [];
    l.syl = [];
    const groups = l.tune.split(" ").map((g) => parse(g.replace(/-/g, " ")));
    l.words.split(" ").forEach((w) => w.split("-").filter(Boolean).forEach((text, k, all) => {
      const g = groups[l.syl.length] || [];
      l.syl.push({ text, first: k === 0 && !w.startsWith("-"), last: k === all.length - 1 && !w.endsWith("-"), at: l.notes.length, n: g.length });
      l.notes.push(...g);
    }));
    l.groups = groups.length;
    l.beats = l.notes.reduce((t, n) => t + n.d, 0);
  }
}
export const songById = (id) => SONGS.find((s) => s.id === id);
