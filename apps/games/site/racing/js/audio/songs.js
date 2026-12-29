// The soundtrack, written out: one piece for each place and one for the garage.
// Notes are steps of the scale (0 = home, 7 = an octave up in seven-note
// scales); "." is silence and "-" holds the last note. Sixteen steps a bar.

const MIN = [0, 2, 3, 5, 7, 8, 10], MAJ = [0, 2, 4, 5, 7, 9, 11], DOR = [0, 2, 3, 5, 7, 9, 10], HIJ = [0, 1, 4, 5, 7, 8, 10], HAM = [0, 2, 4, 7, 11];

export const SONGS = {
  // Berlin techno for the Green Hell: relentless, dark, a squelching line that never settles.
  nordschleife: {
    name: "Grüne Hölle", bpm: 138, root: 45, scale: MIN, swing: 0,
    chords: [[0, 2, 4], [0, 2, 4], [5, 7, 9], [3, 5, 7], [0, 2, 4], [0, 2, 4], [5, 7, 9], [6, 8, 10]], stab: "...x..x....x..x.", pad: 0.6, stabV: "dark",
    kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", hat2: "xxxxxxxxxxxxxxxx", perc: ["rim", "...x..x...x...x."],
    bass: ["..0..00..00..00.", "..0..00..07..03."], bassV: "roll", arp: "0 . 7 0 3 . 0 10 . 0 7 . 4 0 . 6", arpV: "acid",
    lead: ["7 - - . 6 - 7 - . . 4 - - - . .", "7 - - . 8 - 9 - . . 11 - - - 9 -", "12 - - . 11 - 9 - . . 7 - - - . .", "8 - - . 7 - 6 - . . 4 - 3 - 4 -"], leadV: "saw",
  },
  // French house by the harbour: filtered disco chords, slap bass, champagne.
  monaco: {
    name: "Port Hercule", bpm: 123, root: 50, scale: DOR, swing: 0.12,
    chords: [[0, 2, 4, 6, 8], [3, 5, 7, 9], [6, 8, 10, 12], [4, 6, 8, 10]], stab: "x..x..x..x.x..x.", pad: 0.3, stabV: "piano",
    kick: "x...x...x...x...", snare: "....x.......x..x", hat: "..x...x...x...x.", hat2: "x.xxx.xxx.xxx.xx", perc: ["clap", "....x.......x..."],
    bass: ["0..0..70..0.4.56", "0..0..70..7.6.4."], bassV: "slap", arp: "7 . 9 11 . 9 . 7 . 6 . 7 9 . 6 .", arpV: "bell",
    lead: ["11 - 9 11 - . 13 - 11 - 9 - 7 - . .", "8 - 9 - 11 - . 9 - - . . 7 8 9 -", "13 - 11 13 - . 14 - 13 - 11 - 9 - . .", "11 - 10 - 8 - . 6 - - - - . . . ."], leadV: "vox",
  },
  // Italo disco for the hairpins: galloping octaves and big romantic strings.
  stelvio: {
    name: "Quarantotto Tornanti", bpm: 128, root: 42, scale: MIN, swing: 0,
    chords: [[0, 2, 4], [5, 7, 9], [2, 4, 6], [6, 8, 10], [0, 2, 4], [5, 7, 9], [3, 5, 7], [4, 6, 8]], stab: "..x...x...x...x.", pad: 1, stabV: "poly",
    kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", hat2: "x.x.x.x.x.x.x.xx", perc: ["tom", "..............xx"],
    bass: ["0.7.0.7.0.7.0.7.", "0.7.0.7.0.770.77"], bassV: "italo", arp: "0 2 4 7 4 2 7 9 11 9 7 4 7 4 2 4", arpV: "pulse",
    lead: ["7 - - - 9 - 11 - - - 9 - 7 - 9 -", "12 - - - 11 - 9 - - - - - 7 - 8 -", "9 - - - 11 - 13 - - - 11 - 9 - 7 -", "8 - - - 7 - 6 - 8 - - - - - . ."], leadV: "strings",
  },
  // Synthwave with the top down: wide chords, big gated drums, an electric guitar.
  bigsur: {
    name: "Bixby at Dusk", bpm: 112, root: 45, scale: MAJ, swing: 0,
    chords: [[0, 2, 4, 8], [4, 6, 8], [5, 7, 9, 13], [3, 5, 7, 11]], stab: "................", pad: 1.2, stabV: "poly",
    kick: "x.....x.x.......", snare: "....X.......X...", hat: "x.x.x.x.x.x.x.x.", hat2: "..x...x...x...x.", perc: ["tom", ".............xxx"],
    bass: ["0.0.0.0.0.0.0.0.", "0.0.0.0.0.0.0.4."], bassV: "drive", arp: "0 4 7 9 11 9 7 4 0 4 7 11 14 11 9 7", arpV: "pulse",
    lead: ["11 - - - - - 9 - 11 - 13 - - - 11 -", "8 - - - - - - - . . 9 - 11 - 9 -", "7 - - - - - 9 - 11 - 9 - - - 7 -", "5 - - - 7 - - - 9 - - - - - . ."], leadV: "guitar",
  },
  // Desert electronica: Hijaz scale, darbuka, an oud over a deep pulse.
  jais: {
    name: "Empty Quarter", bpm: 116, root: 50, scale: HIJ, swing: 0.06,
    chords: [[0, 4, 7], [0, 4, 7], [1, 5, 8], [0, 4, 7], [3, 7, 10], [3, 7, 10], [1, 5, 8], [0, 4, 7]], stab: "................", pad: 1, stabV: "dark",
    kick: "x.....x...x.....", snare: "............x...", hat: "..x...x...x...x.", hat2: "xxxxxxxxxxxxxxxx", perc: ["doum", "D..TT.K.D.T.T.KK"],
    bass: ["0..0..0...0.1.0.", "0..0..0...4.3.1."], bassV: "roll", arp: "7 . . 8 . . 7 . 4 . . 5 . . 4 .", arpV: "oud",
    lead: ["7 - 8 9 - 8 7 - 8 - 7 5 - - 4 -", "5 - 4 3 - 4 5 - 4 - - - . . . .", "11 - - 10 9 - 8 - 9 8 7 - 8 - 7 -", "9 8 7 5 4 - 3 1 0 - - - . . . ."], leadV: "oud",
  },
  // Eurobeat for the touge. There was never any other choice.
  haruna: {
    name: "Midnight Downhill", bpm: 156, root: 45, scale: MIN, swing: 0,
    chords: [[5, 7, 9], [6, 8, 10], [4, 6, 8], [0, 2, 4], [5, 7, 9], [6, 8, 10], [0, 2, 4], [0, 2, 4]], stab: "x..x..x...x.x...", pad: 0.5, stabV: "brass",
    kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x.", hat2: "x.xxx.xxx.xxx.xx", perc: ["clap", "....x.......x..."],
    bass: ["0.70.70.0.70.77.", "0.70.70.0.70.77."], bassV: "euro", arp: "7 9 11 14 11 9 7 9 11 14 11 9 7 9 11 9", arpV: "pulse",
    lead: ["12 - 11 12 - 11 9 - 7 - 9 - 11 - 9 -", "13 - 12 13 - 12 10 - 8 - 10 - 12 - 13 -", "11 - 10 11 - 13 - 11 10 - 8 - 6 - 8 -", "9 - 11 - 14 - 13 14 - 13 11 - 9 - 7 -"], leadV: "euro",
  },
  // Northern drum and bass: glassy, wide and fast over ice.
  lofoten: {
    name: "Moskstraumen", bpm: 172, root: 47, scale: MIN, swing: 0,
    chords: [[0, 2, 4, 8], [0, 2, 4, 8], [5, 7, 9, 11], [5, 7, 9, 11], [2, 4, 6, 9], [2, 4, 6, 9], [6, 8, 10, 13], [6, 8, 10, 13]], stab: "................", pad: 1.3, stabV: "poly",
    kick: "x.........x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", hat2: "xxxxxxxxxxxxxxxx", perc: ["ghost", ".......x.x.....x"],
    bass: ["0-----..0---..4-", "0-----..0-2-4---"], bassV: "reese", arp: "7 . . 11 . . 9 . 14 . . 11 . . 9 .", arpV: "bell",
    lead: ["11 - - - - - - - 9 - - - 8 - - -", "7 - - - - - - - - - - - 8 - 9 -", "13 - - - - - - - 11 - - - 9 - - -", "10 - - - - - - - - - - - . . . ."], leadV: "glass",
  },
  // Carnatic percussion and bamboo flute (raga Hamsadhwani) over a warm club pulse.
  kolli: {
    name: "Kolli Malai", bpm: 124, root: 50, scale: HAM, swing: 0,
    chords: [[0, 2, 3], [0, 2, 3], [1, 3, 4], [0, 2, 3]], stab: "................", pad: 0.7, stabV: "poly", drone: true,
    kick: "x...x...x...x...", snare: "................", hat: "..x...x...x...x.", hat2: "x..xx..xx..xx.x.", perc: ["mridangam", "D.tkT.kD.tT.D.tk"], perc2: "D.tkD.tkT.kTtkDt",
    bass: ["0..0..0...0.0.3.", "0..0..0...5.3.0."], bassV: "roll", arp: "5 . 7 8 . 7 5 . 3 . 5 7 . 5 3 .", arpV: "veena",
    lead: ["5 - - 6 7 - 8 - - 7 8 - 10 - - -", "10 - 9 8 - 7 8 7 5 - - - . . . .", "8 - 10 - 11 - 12 - 11 10 - 8 - - 10 -", "8 7 5 - 7 5 3 - 5 - - - - - . ."], leadV: "flute",
  },
  // Late evening in the showroom.
  garage: {
    name: "Showroom", bpm: 98, root: 48, scale: DOR, swing: 0.16,
    chords: [[0, 2, 4, 6, 8], [3, 5, 7, 9], [5, 7, 9, 11], [4, 6, 8, 10]], stab: "...x......x..x..", pad: 1, stabV: "piano",
    kick: "x......xx.......", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.x.", hat2: "..x...x...x...x.", perc: ["rim", "..........x....x"],
    bass: ["0--..0-.4-..3-2-", "0--..0-.7-..4---"], bassV: "slap", arp: "7 . . 11 . 9 . . 8 . . 9 . 7 . .", arpV: "bell",
    lead: ["11 - - - . . 9 - 8 - - - . . . .", "7 - 8 - 9 - - - - - . . . . . .", "13 - - - . . 11 - 9 - - - 8 - - -", "7 - - - - - - - . . . . . . . ."], leadV: "glass",
  },
};
