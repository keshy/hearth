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
const MADHYAMAVATI = { id: "madhyamavati", name: "Madhyamavati", tamil: "மத்யமாவதி", notes: { S: 0, R: 2, M: 5, P: 7, N: 10 }, mood: "peaceful, the raga for ending on" };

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
  { id: "janardana", name: "Rama Janardana", to: "Rama", icon: "🏹", raga: SHANKARA, bar: 3, beat: 0.46, level: 1,
    by: "Muthuswami Dikshitar (1775–1835)", about: "Every line swings in threes and nearly every syllable gets one note of its own, so it's a good one to learn by reading.",
    from: "Subbarama Dikshitar's 1905 primer, samskriti.com, bhmurali.com, breathemusicacademy.com",
    lines: [
      { words: "raa-ma ja-naa-rda-na raa-va-Na ma-rda-na", tune: "P P G P M R M G M P D N", means: "Rama, Janardana, who struck down Ravana," },
      { words: "raa-maa-nu-jaa-gra-ja raa-ja vi-bho", tune: "S' P D P M G R G R R:3", means: "Lakshmana's elder brother, lord and king," },
      { words: "paa-ma-ra mo-cha-na pan-ka-ja lo-cha-na", tune: "P P G P M R M G M P D N", means: "who set the unknowing free, lotus-eyed," },
      { words: "bha-kta ja-na pri-ya paa-la-ya maam", tune: "S' P D P M G R G S S:3", means: "dear to your devotees, look after me." },
      { words: "bhoo-mi-jaa naa-ya-ka bhu-kti pra-daa-ya-ka", tune: "G G S G G S M M R M M R", means: "Husband of Sita, the earth's daughter, giver of joy," },
      { words: "bhoo-su-ra paa-la-na bhoo-mi pa-te", tune: "M P D P M G R G R R:3", means: "protector of the wise, lord of the earth," },
      { words: "shyaa-ma-La vi-gra-ha shaan-ta gu-ru gu-ha", tune: "G G S G G S M M R M M R", means: "dark of form, praised by the calm" },
      { words: "san-nu-ta shree raa-ma chan-dra pra-bho", tune: "M P D P M G R G S S:3", means: "Guruguha: lord Ramachandra." },
    ], order: [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3] },
  { id: "varashiva", name: "Varashiva Balam", to: "Subrahmanya", icon: "🦚", raga: SHANKARA, bar: 4, beat: 0.44, level: 1,
    by: "Muthuswami Dikshitar (1775–1835)", about: "Short phrases with a rest at the end of each, to Shiva's young son. The first half stays low and the second goes up to the high Ga.",
    from: "breathemusicacademy.com, carnatic-circle.com, startupcooking.net and Subbarama Dikshitar's 1905 primer",
    lines: [
      { words: "va-ra-shi-va baa-lam va-llee lo-lam", tune: "G M G M D:2 P:2 G:2 P:2 M:2 R:2", means: "On Shiva's splendid child, Valli's beloved," },
      { words: "van-de nan-dam", tune: "M:2 G:2 S:2 S:2", means: "on the joyful one, I bow." },
      { words: "ha-ri-ha-ra mo-dam ham-saa-nan-dam", tune: "G M G M D:2 P:2 G:2 P:2 M:2 R:2", means: "The delight of Vishnu and Shiva, bliss itself," },
      { words: "ha-sa-su-mu-kham", tune: "S G S G S:4", means: "with a lovely, laughing face." },
      { words: "gu-ru-gu-ha roo-pam gu-ptaa-kaa-ram", tune: "N S' N S' G':2 R':2 N:2 R':2 S':2 D:2", means: "Who is Guruguha, whose true form is hidden," },
      { words: "go-ra-kShan-tam", tune: "S':2 N:2 P:2 P:2", means: "who watches over the world," },
      { words: "su-ra-pa-ti se-nam su-bra-hma-Nyam", tune: "N S' N S' G':2 R':2 N:2 R':2 S':2 D:2", means: "Subrahmanya, who leads Indra's army," },
      { words: "su-ra-vi-nu-tam", tune: "P D P D S':4", means: "praised by the gods." },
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
  { id: "varaveena", name: "Vara Veena", to: "Lakshmi", icon: "🪕", raga: MOHANAM, bar: 6, beat: 0.48, level: 2,
    by: "Usually credited to Appayya Dikshitar", about: "The geetham everyone learns after the Malahari ones: Mohanam's five notes, all the way up and back.",
    from: "shivkumar.org, eviolinguru.com, madhuraswarangal.com, ponnu.co.uk",
    lines: [
      { words: "va-ra vee-Naa mR-du paa-Ni", tune: "G G P:2 P:2 D P S':2 S':2", means: "With the fine veena in your gentle hands," },
      { words: "va-na-ru-ha lo-cha-na raa-Nee", tune: "R' S' D D P:2 D P G:2 R:2", means: "queen with eyes like the lotus," },
      { words: "su-ru-chi-ra bam-bha-ra ve-Nee", tune: "G P D S' D:2 D P G:2 R:2", means: "with beautiful hair, dark as bees," },
      { words: "su-ra-nu-ta ka-lyaa-Nee", tune: "G G D P G:2 P-G-G-R S:2", means: "praised by the gods, bringer of good:" },
      { words: "ni-ru-pa-ma shu-bha gu-Na lo-laa", tune: "G G G G R G P G P:2 P:2", means: "your goodness has no equal," },
      { words: "ni-ra-ta ja-ya pra-da shee-laa", tune: "G G D P D:2 D P S':2 S':2", means: "and it's your nature to give success." },
      { words: "va-ra-daa pri-ya ran-ga-naa-ya-kee", tune: "D G' R':2 S' S' D S' D:2 D P", means: "Ranganayaki, dear to Vishnu," },
      { words: "vaan-chhi-ta pha-la daa-ya-kee", tune: "G-P D S' D P D-P-G-G R S", means: "who grant what's longed for," },
      { words: "sa-ra-see-jaa-sa-na ja-na-nee", tune: "S R G:2 G:2 G R P G R:2", means: "mother of Brahma on his lotus:" },
      { words: "ja-ya ja-ya ja-ya", tune: "S R S G R S", means: "victory, victory, victory!" },
    ] },
  { id: "kundagaura", name: "Kunda Gaura", to: "Shiva", icon: "🔱", raga: MALAHARI, bar: 6, beat: 0.52, level: 2,
    by: "Purandara Dasa (1484–1564)", about: "The second geetham, after Sri Gananatha. The three verses share their tunes, so there are only four to learn.",
    from: "Ganamrutha Bodhini, by way of dhanyasy.org, shivkumar.org and eviolinguru.com",
    lines: [
      { words: "kun-da gau-ra gau-ree va-ra", tune: "D P M-G-R S R-M P-D M P", means: "White as jasmine, Gauri's husband," },
      { words: "man-di-raa-ya maa-na ma-ku-Ta", tune: "D R' R'-S'-D P D-P M G R S", means: "whose crown is like a palace," },
      { words: "man-daa-ra ku-su-maa-ka-ra", tune: "S:2 R:2 R:2 D P M-G R S", means: "rich in mandara flowers," },
      { words: "ma-ka-ran-dam vaa-si-tu-vaa", tune: "S R M:2 G-R S-R G R S:2", means: "sweet with their honey." },
      { words: "he-ma-koo-Ta sim-haa-sa-na", tune: "D P M-G-R S R-M P-D M P", means: "Enthroned on Hemakuta hill," },
      { words: "vi-roo-paa-kSha ka-ru-Naa-ka-ra", tune: "D R' R'-S'-D P D P M-G R S", means: "Virupaksha, full of mercy," },
      { words: "chan-da maa-ma man-daa-ki-ni", tune: "D P M-G-R S R-M P-D M P", means: "with the moon and the Ganga" },
    ], order: [0, 1, 2, 3, 4, 5, 2, 3, 6, 1, 2, 3] },
  { id: "kereya", name: "Kereya Neeranu", to: "Vishnu", icon: "🌊", raga: MALAHARI, bar: 7, beat: 0.46, level: 2,
    by: "Purandara Dasa (1484–1564), in Kannada", about: "Pour the lake's water back into the lake: what we give was given to us first. Triputa tala, counted three, two and two.",
    from: "Ganamrutha Bodhini, by way of karnatik.com, dhanyasy.org and shivkumar.org",
    lines: [
      { words: "kE-rE-ya nee-ra-nu kE-rE-gE chE-lli", tune: "D S' S' D-P M P D D P M:2 P:2", means: "Pour the lake's water into the lake," },
      { words: "va-ra-va pa-DE-da-va-ran-tE kaa-Ni-ro", tune: "D D S' D P M P D:2 P M-G R S", means: "and see, you're like the blessed." },
      { words: "ha-ri-ya ka-ru-Na-dO-Laa-da bhaa-gya-va", tune: "S R R S R S R D:2 P M-G R S", means: "The good that came by Hari's grace," },
      { words: "ha-ri sa-ma-rpa-NE maa-Di ba-du-ki-ro", tune: "D P D S':2 D P D:2 P M G R S", means: "offer it to Hari, and live well." },
      { words: "shree pu-ran-da-ra vi-TTha-la raa-ya", tune: "D-S' S' D-P M P D D P M:2 P:2", means: "The lord Purandara Vitthala:" },
      { words: "cha-ra-Na ka-ma-la-va no-Di ba-du-ki-ro", tune: "D D S' D P M P D:2 P M G R S", means: "see his lotus feet, and live well." },
    ], order: [0, 1, 2, 3, 2, 4, 5, 2, 3, 2] },
  { id: "meenakshi", name: "Vande Meenakshi", to: "Meenakshi", icon: "🐟", raga: SHANKARA, bar: 4, beat: 0.4, level: 2,
    by: "Muthuswami Dikshitar (1775–1835)", about: "To the goddess of Madurai, on a lively Irish dance tune. The quick runs come at the ends of the lines.",
    from: "Subbarama Dikshitar's 1905 primer, samskriti.com, breathemusicacademy.com",
    lines: [
      { words: "van-de mee-naa-kShi twaam sa-ra-si-ja-", tune: "S:2 G:2 S:2 G:2 S:2 G:2 M G R S", means: "Meenakshi, I bow to you, with a face" },
      { words: "-va-ktre pa-rNe du-rge na-ta-su-ra-", tune: "N.:2 R:2 N.:2 R:2 N.:2 R:2 G R S N.", means: "like a lotus: Aparna, Durga," },
      { words: "-vRn-de sha-kte gu-ru-gu-ha paa-", tune: "S:2 G:2 S:2 G:2 S R G M P:4", means: "Shakti, to whom all the gods bow," },
      { words: "-li-ni ja-la-ru-ha cha-ra-Ne", tune: "M G R S G R S N. S:8", means: "Guruguha's protector, with lotus feet." },
      { words: "sun-da-ra paa-NDyaa-nan-de maa-ye", tune: "S':2 N D P:2 M:2 G:2 M:2 P:2 D:2", means: "Joy of the Pandya king, Maya," },
      { words: "soo-ri-ja-naa-dhaa-re", tune: "S':2 N D P:2 M:2 P:8", means: "on whom the wise rely," },
      { words: "sun-da-ra raa-ja-sa-ho-da-ri gau-ri", tune: "S':2 N D P:2 P M G:2 M M P:2 D:2", means: "sister of handsome Vishnu, Gauri," },
      { words: "shu-bha-ka-ri sa-ta-ta-ma-ham", tune: "M G R S G R S N. S:8", means: "bringer of good: always I bow." },
    ] },
  { id: "omjai", name: "Om Jai Jagdish Hare", to: "Vishnu", icon: "🪔", raga: SHANKARA, bar: 4, beat: 0.44, level: 2, hindi: true,
    by: "Shraddha Ram Phillauri, about 1870", about: "The aarti sung in homes and temples all over North India while the lamps go round. Clap, or ring a bell.",
    from: "sangeetbook.com, sargamnotes.in, web-harmonium.app, notationsworld.com",
    lines: [
      { words: "om jay ja-ga-dee-sha ha-re", tune: "S:2 S:2 S S S:2 N. S R:6", means: "Om, victory to you, lord of the world." },
      { words: "swaa-mee jay ja-ga-dee-sha ha-re", tune: "R-G M:2 P P D P M G-M-G R:4", means: "Master, victory to you, lord of the world." },
      { words: "bha-kta ja-no ke san-kaT", tune: "R G-R G M:2 M-G R-G-R S:5", means: "The troubles of your devotees," },
      { words: "daa-sa ja-no ke san-kaT", tune: "R G-R G M:2 M-G R-G-R S:5", means: "the troubles of those who serve you," },
      { words: "kSha-Na meM doo-ra ka-re", tune: "N. S R:2 G-R S N.-S-N. D.:6", means: "you take away in a moment." },
      { words: "om jay ja-ga-dee-sha ha-re", tune: "R:2 R:2 R R G-R S N. S:6", means: "Om, victory to you, lord of the world." },
      { words: "jo dhyaa-ve phal paa-ve", tune: "R-S S-N. R-S S-N. R-S S:6", means: "Whoever thinks of you is rewarded," },
      { words: "du-kha bi-na-se ma-na kaa swaa-mee", tune: "P D P M G:2 R S R:6 P P", means: "the mind's sorrow is gone, master," },
      { words: "du-kha bi-na-se ma-na kaa", tune: "P D P M G:2 R S R:8", means: "the mind's sorrow is gone." },
      { words: "su-kha sam-pa-ti gha-ra aa-ve", tune: "R G R G M:2 M G R-G-R S:5", means: "Joy and plenty come home," },
      { words: "ka-ShTa mi-Te ta-na kaa", tune: "N.-S R R G-R S N. S-N.-D.:6", means: "and the body's pain is wiped away." },
    ], order: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 5] },
  { id: "padumanabha", name: "Padumanabha", to: "Vishnu", icon: "🐚", raga: MALAHARI, bar: 7, beat: 0.44, level: 3,
    by: "Purandara Dasa (1484–1564)", about: "Vishnu's names, one after another, in sevens: three, two and two. The longest of the Malahari geethams, and the best practice for holding a tala.",
    from: "karnatik.com, shivkumar.org and Subbarama Dikshitar's 1905 primer",
    lines: [
      { words: "pa-du-ma-naa-bha pa-ra-ma pu-ru-Shaa", tune: "R S D. S:2 S:2 M G R M M P:2", means: "With a lotus at your navel, highest of all," },
      { words: "pa-ram jyo-ti swa-roo-paa", tune: "S D:2 D-P M-P D D-P M-G-R-S", means: "the highest light itself," },
      { words: "vi-du-ra van-dya vi-ma-la cha-ri-ta", tune: "R S D. S:2 S:2 M G R M M P:2", means: "honoured by Vidura, pure in all you've done," },
      { words: "vi-han-gaa-dhi ro-ha-Na", tune: "S D:2 D-P M-P D:2 P M-G-R-S", means: "who ride on the great bird Garuda." },
      { words: "u-da-dhi ni-vaa-sa u-ra-ga sha-ya-na", tune: "P M P D S'-D S' R' S' D D S' D-P", means: "You live in the ocean, asleep on the serpent," },
      { words: "un-na-to-nna-ta ma-hi-maa", tune: "D:2 P P:2 P M R M:2 P:4", means: "great beyond the greatest," },
      { words: "ya-du-ku-lo-tta-ma ya-jna ra-kSha-ka", tune: "D D P P:2 P M R:2 M M-G R S", means: "best of the Yadus, guardian of the yajna," },
      { words: "ya-jna shi-kSha-ka raa-ma naa-ma", tune: "S:2 S D:2 D P P:2 P M-G-R S", means: "who taught it too: Rama is your name." },
      { words: "vi-bhee-Sha-Na paa-la-ka na-mo na-mo", tune: "D S':2 D P M-P D D-P M G R S", means: "Protector of Vibhishana, I bow, I bow." },
      { words: "i-bha va-ra daa-ya-ka na-mo na-mo", tune: "D S':2 D P M-P D D-P M G R S", means: "You who blessed the elephant, I bow, I bow." },
      { words: "shu-bha pra-da su-ma-no-ra-da su-", tune: "P M-P D S' D S' R'-S' D D-S'-D P", means: "Giver of good and of the heart's wish," },
      { words: "-ren-dra ma-no-ran-ja-naa", tune: "D:2 P P:2 P-M R-M M P:4", means: "who gladden Indra's mind," },
      { words: "a-bhi-na-va pu-ran-da-ra vi-", tune: "D D P P:3 M R:2 M M-G-R S", means: "ever new, Purandara" },
      { words: "-TTha-la bha-lla-re raa-ma naa-ma", tune: "S:2 S D:2 D P P:2 P M-G-R S", means: "Vitthala, wonderful: Rama is your name." },
    ], order: [0, 1, 2, 3, 4, 5, 6, 7, 0, 8, 9, 10, 11, 12, 13, 0] },
  { id: "bhagyada", name: "Bhagyada Lakshmi Baramma", to: "Lakshmi", icon: "🪷", raga: MADHYAMAVATI, bar: 4, beat: 0.76, level: 3,
    by: "Purandara Dasa (1484–1564), in Kannada", about: "Come home, Lakshmi, anklets ringing. Singers decorate this one freely; here is the plain tune, ready for your own turns.",
    from: "ponnu.co.uk, with myoozic.com and karnatik.com",
    lines: [
      { words: "bhaa-gya-da la-kShmee baa-ra-mma na-mma-mma nee sau-", tune: "S R:0.5-R:0.5-S:0.5-N.:0.5 S R P:0.5-M:0.5 R:0.5-M:0.5 R:0.5-S:0.5 S:3 R:0.5-M:0.5 P P:0.5-M:0.5 R:0.5-M:0.5 R:0.5-S:0.5", means: "Come, Lakshmi of good fortune, our own mother," },
      { words: "-bhaa-gya-da la-kShmee baa-ra-mma", tune: "S R:0.5-R:0.5-S:0.5-N.:0.5 S R P:0.5-M:0.5 R:0.5-M:0.5 R:0.5-S:0.5 S:8", means: "you who bring all that is good, come." },
      { words: "hE-jjE-ya me-lE hE-jjE-ya-ni-kku-ta", tune: "R M:0.5 M:0.5 R:0.5-M:0.5 R:0.5-S:0.5 R P:0.5 M:0.5 P:0.5 P:0.5 P", means: "Setting step after step," },
      { words: "gE-jjE kaal-ga-La dhva-ni-ya maa-Du-ta", tune: "P P:0.5 P N:0.5 M P:0.5 P:0.5 S':0.5-N:0.5 S' S':0.5 S':0.5", means: "with your anklets ringing," },
      { words: "sa-jja-na saa-dhu poo-jE-ya ve-LE-gE", tune: "P R':0.5 R':0.5 R':0.5-M':0.5 R':0.5-S':0.5 S':0.5-R':0.5 S':0.5 N:0.5 P:0.5-N:0.5 S':0.5 S':0.5", means: "come when good people are at their prayers," },
      { words: "ma-jji-gE yO-La-gi-na bE-NNE-yan-tE", tune: "P R':0.5 S':0.5 N:0.5 N:0.5 P:0.5 M:0.5 P:0.5-N:0.5 P:0.5-M:0.5 R:0.5-M:0.5 R:0.5-S:0.5", means: "like butter rising out of buttermilk." },
      { words: "ka-na-ka vR-ShTi-ya ka-rE-yu-ta baa-rE", tune: "R M:0.5 M:0.5 R:0.5-M:0.5 R:0.5 S:0.5 R P:0.5 M:0.5 P:0.5 P:0.5 P", means: "Come, bringing down a rain of gold," },
      { words: "ma-na kaa-ma-nE-ya si-ddhi-ya to-rE", tune: "P P:0.5 P N:0.5 M:0.5 M:0.5 P:0.5 P:0.5 S':0.5-N:0.5 S' S'", means: "and let the heart's wishes come true." },
      { words: "di-na-ka-ra ko-Ti te-ja-di hO-LE-yu-va", tune: "P:0.5 P:0.5 R':0.5 R':0.5 R':0.5-M':0.5 R':0.5-S':0.5 S':0.5-R':0.5 S':0.5 N:0.5 P:0.5 N:0.5 S':0.5 S':0.5", means: "Shining like ten million suns," },
      { words: "ja-na-ka raa-ya-na ku-maa-ri be-ga", tune: "P R':0.5 S':0.5 N P:0.5 M:0.5 P:0.5 N:0.5-P:0.5 M:0.5 R:0.5-M:0.5 R:0.5-S:0.5", means: "daughter of king Janaka, come soon." },
    ], order: [0, 1, 2, 3, 4, 5, 0, 1, 6, 7, 8, 9, 0, 1] },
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

// dress gives each line its notes, and for every syllable which of them are
// its own.
export function dress(s) {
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
  return s;
}
SONGS.forEach(dress);
export const songById = (id) => SONGS.find((s) => s.id === id);
