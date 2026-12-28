// Songs to play and sing along with, besides the bhajans (songs.js): all old
// enough to belong to everybody. Written the same way: words has a line's
// syllables, joined by hyphens, and tune one group of notes for each; a
// hyphen joins notes sung on the same syllable. lead is how many beats come
// before the first bar line, for the song or for one line.

import { dress } from "./songs.js";

const MAJOR = { id: "shankarabharanam", name: "Shankarabharanam", tamil: "சங்கராபரணம்", notes: { S: 0, R: 2, G: 4, M: 5, P: 7, D: 9, N: 11 }, mood: "bright and settled" };

export const TUNEBOOK = [
  { id: "t-buns", name: "Hot Cross Buns", icon: "🥐", kind: "First songs", by: "Traditional, England", bar: 4, beat: 0.6, level: 1, lines: [
    ["hot cross buns", "G R S:2"],
    ["hot cross buns", "G R S:2"],
    ["one a pen-ny two a pen-ny", "S:0.5 S:0.5 S:0.5 S:0.5 R:0.5 R:0.5 R:0.5 R:0.5"],
    ["hot cross buns", "G R S:2"]] },
  { id: "t-mary", name: "Mary Had a Little Lamb", icon: "🐑", kind: "First songs", by: "Traditional tune; words by Sarah Josepha Hale, 1830", bar: 4, beat: 0.55, level: 1, lines: [
    ["Ma-ry had a lit-tle lamb", "G R S R G G G:2"],
    ["lit-tle lamb lit-tle lamb", "R R R:2 G P P:2"],
    ["Ma-ry had a lit-tle lamb its", "G R S R G G G G"],
    ["fleece was white as snow", "R R G R S:4"]] },
  { id: "t-twinkle", name: "Twinkle Twinkle Little Star", icon: "⭐", kind: "First songs", by: "French tune, 1761; words by Jane Taylor, 1806", bar: 4, beat: 0.58, level: 1, lines: [
    ["twin-kle twin-kle lit-tle star", "S S P P D D P:2"],
    ["how I won-der what you are", "M M G G R R S:2"],
    ["up a-bove the world so high", "P P M M G G R:2"],
    ["like a dia-mond in the sky", "P P M M G G R:2"]], order: [0, 1, 2, 3, 0, 1] },
  { id: "t-lightly", name: "Lightly Row", icon: "🚣", kind: "First songs", by: "Traditional, Germany", bar: 4, beat: 0.52, level: 1, lines: [
    ["light-ly row light-ly row", "P G G:2 M R R:2"],
    ["o'er the glas-sy waves we go", "S R G M P P P:2"],
    ["smooth-ly glide smooth-ly glide", "P G G:2 M R R:2"],
    ["on the si-lent tide", "S G P P S:4"]] },
  { id: "t-jacques", name: "Frère Jacques", icon: "🔔", kind: "First songs", by: "Traditional, France", bar: 4, beat: 0.52, level: 1, lines: [
    ["Frè-re Jac-ques Frè-re Jac-ques", "S R G S S R G S"],
    ["dor-mez vous dor-mez vous", "G M P:2 G M P:2"],
    ["son-nez les ma-ti-nes", "P:0.5 D:0.5 P:0.5 M:0.5 G S"],
    ["son-nez les ma-ti-nes", "P:0.5 D:0.5 P:0.5 M:0.5 G S"],
    ["din dan don din dan don", "S P. S:2 S P. S:2"]] },
  { id: "t-clair", name: "Au clair de la lune", icon: "🌙", kind: "First songs", by: "Traditional, France", bar: 4, beat: 0.52, level: 1, lines: [
    ["Au clair de la lu-ne", "S S S R G:2 R:2"],
    ["mon a-mi Pier-rot", "S G R R S:4"],
    ["prê-te moi ta plu-me", "S S S R G:2 R:2"],
    ["pour é-crire un mot", "S G R R S:4"],
    ["ma chan-delle est mor-te", "R R R R D.:2 D.:2"],
    ["je n'ai plus de feu", "R S N. D. P.:4"],
    ["ou-vre moi ta por-te", "S S S R G:2 R:2"],
    ["pour l'a-mour de Dieu", "S G R R S:4"]] },
  { id: "t-london", name: "London Bridge", icon: "🌉", kind: "First songs", by: "Traditional, England", bar: 4, beat: 0.5, level: 1, lines: [
    ["Lon-don Bridge is fall-ing down", "P:1.5 D:0.5 P M G M P:2"],
    ["fall-ing down fall-ing down", "R G M:2 G M P:2"],
    ["Lon-don Bridge is fall-ing down", "P:1.5 D:0.5 P M G M P:2"],
    ["my fair la-dy", "R:2 P:2 G S:3"]] },
  { id: "t-row", name: "Row, Row, Row Your Boat", icon: "🛶", kind: "First songs", by: "Traditional, United States", bar: 6, beat: 0.3, level: 1, lines: [
    ["row row row your boat", "S:3 S:3 S:2 R G:3"],
    ["gen-tly down the stream", "G:2 R G:2 M P:6"],
    ["mer-ri-ly mer-ri-ly mer-ri-ly mer-ri-ly", "S' S' S' P P P G G G S S S"],
    ["life is but a dream", "P:2 M G:2 R S:6"]] },
  { id: "t-baa", name: "Baa Baa Black Sheep", icon: "🐏", kind: "First songs", by: "Traditional, England", bar: 4, beat: 0.6, level: 1, lines: [
    ["baa baa black sheep have you a-ny wool", "S S P P D:0.5 D:0.5 D:0.5 D:0.5 P:2"],
    ["yes sir yes sir three bags full", "M M G G R R S:2"],
    ["one for my mas-ter one for my dame", "P P:0.5 P:0.5 M M G G:0.5 G:0.5 R:2"],
    ["one for the lit-tle boy who lives down the lane", "P P:0.5 P:0.5 M:0.5 M:0.5 M:0.5 M:0.5 G G:0.5 G:0.5 R:2"]], order: [0, 1, 2, 3, 0, 1] },
  { id: "t-macdonald", name: "Old MacDonald Had a Farm", icon: "🚜", kind: "First songs", by: "Traditional", bar: 4, beat: 0.48, level: 2, lines: [
    ["Old Mac-Don-ald had a farm", "S S S P. D. D. P.:2"],
    ["E I E I O and", "G G R R S:3 P."],
    ["on that farm he had a cow", "S S S P. D. D. P.:2"],
    ["E I E I O with a", "G G R R S:3 P.:0.5 P.:0.5"],
    ["moo moo here and a moo moo there", "S S S P.:0.5 P.:0.5 S S S:2"],
    ["here a moo there a moo ev-ery-where a moo moo", "S:0.5 S:0.5 S S:0.5 S:0.5 S S:0.5 S:0.5 S:0.5 S:0.5 S S"],
    ["Old Mac-Don-ald had a farm", "S S S P. D. D. P.:2"],
    ["E I E I O", "G G R R S:4"]] },
  { id: "t-yankee", name: "Yankee Doodle", icon: "🎩", kind: "Old favourites", by: "Traditional, United States", bar: 4, beat: 0.44, level: 2, lines: [
    ["Yan-kee Doo-dle went to town a", "S S R G S G R P."],
    ["rid-ing on a po-ny", "S S R G S:2 N.:2"],
    ["stuck a fea-ther in his cap and", "S S R G M G R S"],
    ["called it mac-a-ro-ni", "N. P. D. N. S:2 S:2"]] },
  { id: "t-susanna", name: "Oh! Susanna", icon: "🪕", kind: "Old favourites", by: "Stephen Foster, 1848", bar: 4, beat: 0.42, level: 2, lines: [
    ["Oh I come from A-la-ba-ma with a ban-jo on my knee", "S:0.5 R:0.5 G P P:1.5 D:0.5 P G S:1.5 R:0.5 G G R S R:3", 1],
    ["I'm a go-ing to Loui-si-an-a my true love for to see", "S:0.5 R:0.5 G P P:1.5 D:0.5 P G S:1.5 R:0.5 G G R R S:4", 1],
    ["Oh Su-san-na oh don't you cry for me for I", "M:2 M:2 D D:2 D P P G S R:3 S:0.5 R:0.5"],
    ["come from A-la-ba-ma with my ban-jo on my knee", "G P P:1.5 D:0.5 P G S:1.5 R:0.5 G G R R S:4"]] },
  { id: "t-saints", name: "When the Saints Go Marching In", icon: "🎺", kind: "Old favourites", by: "Traditional, United States", bar: 4, beat: 0.4, level: 2, lead: 3, lines: [
    ["Oh when the saints", "S G M P:5"],
    ["go march-ing in", "S G M P:5"],
    ["oh when the saints go march-ing in", "S G M P:2 G:2 S:2 G:2 R:5"],
    ["oh Lord I want to be in that num-ber", "G G R S:3 S G:2 P P P M:5"],
    ["when the saints go march-ing in", "G M P:2 G:2 S:2 R:2 S:5", 2]] },
  { id: "t-ode", name: "Ode to Joy", icon: "🎻", kind: "Old favourites", by: "Beethoven, 1824; words by Henry van Dyke, 1907", bar: 4, beat: 0.52, level: 2, lines: [
    ["Joy-ful joy-ful we a-dore thee", "G G M P P M G R"],
    ["God of glo-ry Lord of love", "S S R G G:1.5 R:0.5 R:2"],
    ["hearts un-fold like flowers be-fore thee", "G G M P P M G R"],
    ["ope-ning to the sun a-bove", "S S R G R:1.5 S:0.5 S:2"]] },
  { id: "t-auld", name: "Auld Lang Syne", icon: "🥂", kind: "Old favourites", by: "Traditional, Scotland; words by Robert Burns, 1788", bar: 4, beat: 0.6, level: 2, lead: 1, lines: [
    ["Should auld ac-quain-tance be for-got", "P. S:1.5 S:0.5 S G R:1.5 S:0.5 R"],
    ["and ne-ver brought to mind", "G S:1.5 S:0.5 G P D:3"],
    ["should auld ac-quain-tance be for-got", "D P:1.5 G:0.5 G S R:1.5 S:0.5 R"],
    ["and days of auld lang syne", "G S:1.5 D.:0.5 D. P. S:3"]] },
  { id: "t-amazing", name: "Amazing Grace", icon: "🕊️", kind: "Old favourites", by: "Traditional tune; words by John Newton, 1779", bar: 3, beat: 0.62, level: 2, lead: 1, lines: [
    ["A-ma-zing grace how sweet the sound", "P. S:2 G:0.5-S:0.5 G:2 R S:2 D. P.:2"],
    ["that saved a wretch like me", "P. S:2 G:0.5-S:0.5 G:2 R P:5"],
    ["I once was lost but now am found", "G P:1.5-G:0.5 P:0.5-G:0.5 S:2 P. D.:1.5-S:0.5 S:0.5-D.:0.5 P.:2"],
    ["was blind but now I see", "P. S:2 G:0.5-S:0.5 G:2 R S:5"]] },
  { id: "t-birthday", name: "Happy Birthday", icon: "🎂", kind: "Celebrations", by: "Mildred and Patty Hill, 1893", bar: 3, beat: 0.55, level: 1, lead: 1, lines: [
    ["Hap-py birth-day to you", "P.:0.5 P.:0.5 D. P. S N.:2"],
    ["hap-py birth-day to you", "P.:0.5 P.:0.5 D. P. R S:2"],
    ["hap-py birth-day dear friend", "P.:0.5 P.:0.5 P G S N.-D."],
    ["hap-py birth-day to you", "M:0.5 M:0.5 G S R S:2"]] },
  { id: "t-jingle", name: "Jingle Bells", icon: "🛷", kind: "Celebrations", by: "James Pierpont, 1857", bar: 4, beat: 0.4, level: 1, lines: [
    ["jin-gle bells jin-gle bells", "G G G:2 G G G:2"],
    ["jin-gle all the way", "G P S:1.5 R:0.5 G:4"],
    ["oh what fun it is to ride in a", "M M M:1.5 M:0.5 M G G G:0.5 G:0.5"],
    ["one horse o-pen sleigh hey", "G R R G R:2 P:2"],
    ["one horse o-pen sleigh", "P P M R S:4"]], order: [0, 1, 2, 3, 0, 1, 2, 4] },
  { id: "t-wish", name: "We Wish You a Merry Christmas", icon: "🎄", kind: "Celebrations", by: "Traditional, England", bar: 3, beat: 0.45, level: 2, lead: 1, lines: [
    ["We wish you a mer-ry Christ-mas", "P. S S:0.5 R:0.5 S:0.5 N.:0.5 D. D."],
    ["we wish you a mer-ry Christ-mas", "D. R R:0.5 G:0.5 R:0.5 S:0.5 N. P."],
    ["we wish you a mer-ry Christ-mas", "P. G G:0.5 M:0.5 G:0.5 R:0.5 S D."],
    ["and a hap-py new year", "P.:0.5 P.:0.5 D. R N. S:2"]] },
  { id: "t-deck", name: "Deck the Halls", icon: "🎁", kind: "Celebrations", by: "Welsh tune; words by Thomas Oliphant, 1862", bar: 4, beat: 0.45, level: 3, lines: [
    ["Deck the halls with boughs of hol-ly", "P:1.5 M:0.5 G R S R G S"],
    ["fa la la la la la la la la", "R:0.5 G:0.5 M:0.5 R:0.5 G:1.5 R:0.5 S N. S:2"],
    ["'tis the sea-son to be jol-ly", "P:1.5 M:0.5 G R S R G S"],
    ["fa la la la la la la la la", "R:0.5 G:0.5 M:0.5 R:0.5 G:1.5 R:0.5 S N. S:2"],
    ["don we now our gay ap-pa-rel", "R:1.5 G:0.5 M R G:1.5 M:0.5 P R"],
    ["fa la la la la la la la la", "G:0.5 M#:0.5 P D:0.5 N:0.5 S' N D P:2"],
    ["troll the an-cient yule-tide ca-rol", "P:1.5 M:0.5 G R S R G S"],
    ["fa la la la la la la la la", "D:0.5 D:0.5 D:0.5 D:0.5 P:1.5 M:0.5 G R S:2"]] },
  { id: "t-silent", name: "Silent Night", icon: "🌟", kind: "Celebrations", by: "Franz Gruber, 1818; English words by John Freeman Young, 1859", bar: 3, beat: 0.62, level: 3, lines: [
    ["Si-lent night ho-ly night", "P:1.5-D:0.5 P G:3 P:1.5-D:0.5 P G:3"],
    ["all is calm all is bright", "R':2 R' N:3 S':2 S' P:3"],
    ["round yon vir-gin mo-ther and child", "D:2 D S':1.5-N:0.5 D P:1.5 D:0.5 P G:3"],
    ["ho-ly in-fant so ten-der and mild", "D:2 D S':1.5-N:0.5 D P P:0.5 D:0.5 P G:3"],
    ["sleep in hea-ven-ly peace", "R':2 R' M':1.5 R':0.5 N S':3-G':3"],
    ["sleep in hea-ven-ly peace", "S':1.5-P:0.5 G P:1.5 M:0.5 R S:6"]] },
  { id: "t-janagana", name: "Jana Gana Mana", icon: "🇮🇳", kind: "Celebrations", by: "Rabindranath Tagore, 1911", bar: 4, beat: 0.42, level: 3, lines: [
    ["Ja-na ga-na ma-na a-dhi-naa-ya-ka ja-ya he", "S R G G G G G G G:2 G G R G M:2"],
    ["Bhaa-ra-ta bhaa-gya vi-dhaa-taa", "G:2 G G R:2 R R N.:2 R-S:5"],
    ["Pan-jaa-ba Sin-dhu Gu-ja-raa-ta Ma-raa-thaa", "S P:2 P P:2 P P P P:2 P P M# D-P"],
    ["Draa-vi-da Ut-ka-la Ban-ga", "M:2 M M M:2 M G R-M G:6"],
    ["Vin-dhya Hi-maa-cha-la Ya-mu-naa Gan-gaa", "G:2 G G G:2 G R P P P:2 M:2 M:2"],
    ["uch-cha-la ja-la-dhi ta-ran-ga", "G:2 G G R R R R N.:2 R-S:5"],
    ["ta-va shu-bha naa-me jaa-ge", "S R G G G:2 G:2 R-G M:6"],
    ["ta-va shu-bha aa-shi-sha maa-ge", "G M P P P:2 M G R-M G:6"],
    ["gaa-he ta-va ja-ya gaa-thaa", "G:2 G:2 R R R R N.:2 R-S:5"],
    ["ja-na ga-na man-ga-la daa-ya-ka ja-ya he", "P P P P P:2 P P P:2 P P M# D P:2"],
    ["Bhaa-ra-ta bhaa-gya vi-dhaa-taa", "M:2 M M G:2 G G R-M G:6"],
    ["ja-ya he", "N N S':6"],
    ["ja-ya he", "N D N:6"],
    ["ja-ya he", "D P D:6"],
    ["ja-ya ja-ya ja-ya ja-ya he", "S S R R G G R G M:8"]] },
].map((s) => dress({ raga: MAJOR, plain: true, ...s, lines: s.lines.map(([words, tune, lead]) => ({ words, tune, lead: lead ?? (s.lead || 0) })) }));
