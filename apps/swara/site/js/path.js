// The way through: lessons and tunes, in order. Each teaches one new thing
// about reading and one about ragas. low and high are semitones above Sa.
// cards are shown before the first go: text, and notes to see and hear.

export const STEPS = [
  { id: "three", name: "Sa Ri Ga", icon: "🌱", raga: "shankarabharanam", low: 0, high: 4,
    about: "Your first three notes, and where they sit on the page.",
    tip: "Sing it with them the first few times. Raise your hand higher as the notes climb.",
    cards: [
      { text: "This is **Sa**, home. Indian music calls it Sa wherever you choose to put it. When home is the note C, sheet music draws it here: just under five lines, on a little line of its own.", notes: "S:2" },
      { text: "**Higher on the page is higher in sound.** Ri hangs under the bottom line. Ga sits on it. Tap each note to hear it.", notes: "S R G" },
      { text: "I'll sing a few notes. **You sing or play them back.** That's how music has been taught in South India for centuries: by ear first, page second." , notes: "S R G:2" },
    ] },
  { id: "buns", name: "Hot Cross Buns", icon: "🥐", tune: "buns", about: "A whole tune from three notes. Meet the long note.",
    tip: "Clap the beat together: the hollow notes get two claps.",
    cards: [{ text: "**A filled note lasts one beat. A hollow note lasts two.** Under it, the swara has a comma: “Ga ,” means hold Ga one beat more. Two ways to write the same thing.", notes: "G R S:2" }, { text: "The two 4s mean **four beats in every bar**, and the upright lines mark where each bar ends. Carnatic music counts in cycles too, called **tala**. Its commonest, Adi tala, has eight beats: two of these bars.", notes: "G R S:2 G R S:2" }] },
  { id: "five", name: "Up to Pa", icon: "🪜", raga: "shankarabharanam", low: 0, high: 7, about: "Five notes. Lines and spaces take turns.",
    tip: "Pa is a resting place, like Sa. Hum the two together and hear how well they fit.",
    cards: [
      { text: "Notes climb **line, space, line, space**. Ga on a line, Ma in the space above, Pa on the next line.", notes: "S R G M P" },
      { text: "**Sa and Pa** are the two notes the tanpura keeps sounding behind you. They never change in any raga. Everything else can.", notes: "S P S:2" },
    ] },
  { id: "ode", name: "Ode to Joy", icon: "🎻", tune: "ode", about: "Beethoven, in swaras.",
    tip: "Little ones can do just the first line. That's plenty.",
    cards: [{ text: "Beethoven's melody moves almost entirely by neighbours, like a singer's exercise. **A dot after a note makes it half as long again**, so one beat and a half, and the quick note after it has a tail.", notes: "G:1.5 R:0.5 R:2" }] },
  { id: "octave", name: "Sa to high Sa", icon: "⛰️", raga: "shankarabharanam", low: 0, high: 12, about: "The whole ladder. One scale, two names.",
    tip: "If the top is too high, choose a lower Sa in settings.",
    cards: [
      { text: "Seven swaras, then Sa again, higher. A **dot above** a swara means the higher one. In the West this ladder is called **C major**. In the South it's the raga **Shankarabharanam**. The notes are the same.", notes: "S R G M P D N S'" },
      { text: "So what's different? A scale is a set of notes. **A raga is a way of moving among them**: which to lean on, how to slide between them. You'll hear that later on, in Gamakas.", notes: "S' N D P M G R S" },
    ] },
  { id: "twinkle", name: "Twinkle Twinkle", icon: "⭐", tune: "twinkle", about: "A tune both worlds share.",
    tip: "They'll know the words. Sing words once, then swaras.",
    cards: [{ text: "About two hundred years ago **Muthuswami Dikshitar**, one of the three great Carnatic composers, heard European bands in Madras and wrote Sanskrit words to their tunes, called *nottuswara*. One of them, *Shyamale Meenakshi*, grew out of this tune. You'll find it in Bhajans.", notes: "S S P P D D P:2" }] },
  { id: "jumps", name: "Jumps", icon: "🐸", raga: "shankarabharanam", low: 0, high: 12, jumps: true, about: "Skipping over notes, by eye and by ear.",
    tip: "Hum the notes in between quietly to find the far one.",
    cards: [{ text: "Notes that skip go **line to line**, or **space to space**. Sa, Ga, Pa together make the C major chord, which Western music is built on. Carnatic music has no chords. It has the melody and the drone.", notes: "S G P S':2" }] },
  { id: "quick", name: "Two speeds", icon: "🐎", raga: "shankarabharanam", low: 0, high: 7, quick: true, about: "Two notes in one beat.",
    tip: "Tap the beat on your knee and don't let it speed up.",
    cards: [{ text: "Join two notes with a **beam** and each takes half a beat. In swaras it's a **line above** them. Carnatic students practise everything at two and then three speeds while the hand keeps the same beat.", notes: "S:0.5 R:0.5 G:0.5 M:0.5 P:2" }] },
  { id: "maya", name: "The beginner's raga", icon: "🪔", raga: "mayamalavagowla", low: 0, high: 12, about: "Mayamalavagowla, where Carnatic lessons begin.",
    tip: "Ri is right next to Sa now. Listen for how close it is.",
    cards: [
      { text: "Every Carnatic student starts here, in **Mayamalavagowla**. Purandara Dasa chose it some five hundred years ago. Ri and Da come down until they almost touch Sa and Pa.", notes: "S R G M P D N S'" },
      { text: "Sheet music writes the lowered notes with a **flat ♭**. Carnatic music gives them another name: this is Ri 1, the earlier one was Ri 2. On a keyboard they're **black keys**.", notes: "S R S:2 P D P:2" },
    ] },
  { id: "sarali", name: "Sarali Varisai", icon: "📿", tune: "sarali", about: "The first real exercises.",
    tip: "Keep Adi tala with your hand: a clap and three fingers, then clap, wave, clap, wave.",
    cards: [{ text: "These are the very exercises every Carnatic student sings first. They're in **Adi tala**, a cycle of eight beats. Sheet music writes the same thing as two bars of four.", notes: "S R G M P D N S'" }] },
  { id: "janta", name: "Janta Varisai", icon: "👯", tune: "janta", about: "Every note twice, the second one firmer.",
    tip: "Give the second of each pair a little push from the belly.",
    cards: [{ text: "*Janta* means pair. Say each swara twice and **lean on the second**. It's how the voice learns to touch the same note cleanly again.", notes: "S S R R G G M M" }] },
  { id: "gananatha", name: "Sri Gananatha", icon: "🐘", tune: "gananatha", about: "Your first Carnatic song, by Purandara Dasa.",
    tip: "Once the swaras are easy, sing it with its words in Bhajans.",
    cards: [{ text: "The first song most students learn, to Ganesha, in raga **Malahari**. It goes up without Ga and Ni, and comes down with Ga: **a raga can climb and descend by different roads**, which a Western scale rarely does. Its words are in Bhajans.", notes: "S R M P D S'" }] },
  { id: "mohanam", name: "Mohanam", icon: "🌸", raga: "mohanam", low: 0, high: 12, about: "Five notes that belong to the whole world.",
    tip: "Any order sounds good in this one, so let them make things up.",
    cards: [{ text: "Leave out Ma and Ni and you get **Mohanam**. The West calls it the major pentatonic. It's in Chinese folk songs, *Amazing Grace* and *My Girl*. On the page, look for the gaps.", notes: "S R G P D S'" }] },
  { id: "hamsa", name: "Hamsadhwani", icon: "🦢", raga: "hamsadhwani", low: 0, high: 12, about: "The call of the swan. Concerts often open with it.",
    tip: "Ni pulls hard towards high Sa. Let it.",
    cards: [{ text: "Swap Mohanam's Da for **Ni** and everything brightens. *Vatapi Ganapatim*, which opens so many concerts, is in Hamsadhwani.", notes: "S R G P N S'" }] },
  { id: "kalyani", name: "Kalyani", icon: "👑", raga: "kalyani", low: 0, high: 12, about: "One note raised, and the room changes.",
    tip: "Compare Ma here with Ma in Up to Pa. It's a black key now.",
    cards: [{ text: "Take C major and **raise Ma**. Sheet music puts a **sharp ♯** in front of it. The West calls this Lydian, and film composers use it for wonder. In the South it's **Kalyani**, grand and glowing.", notes: "S R G M P:2 M G R S" }] },
  { id: "gamaka", name: "Gamakas", icon: "🌊", raga: "mohanam", low: 0, high: 12, gamaka: true, about: "What sheet music can't write down.",
    tip: "Trace the curve in the air with a finger while it plays.",
    cards: [
      { text: "Listen: the note doesn't sit still. That's a **gamaka**. Staff notes are steps, but this is a curve. The little hook means **slide** into the note, the wave means **shake** it. The line below the staff shows what's really sung.", notes: "S R /G:2 R~:2 S:2" },
      { text: "A piano can't do this, because its strings can't bend. A voice, a violin and a veena can. **On a keyboard, play the slide as a quick note before.** To hear it properly, choose singing or violin.", notes: "G /P:2 D~:2 P:2" },
    ] },
  { id: "khara", name: "Kharaharapriya", icon: "🌙", raga: "kharaharapriya", low: 0, high: 12, about: "Tender: the West's Dorian.",
    tip: "Ga and Ni have both come down. It's the sound of missing someone.",
    cards: [{ text: "Lower **Ga and Ni** and it turns wistful. The West calls it Dorian: *Scarborough Fair* lives there.", notes: "S R G M P D N S'" }] },
  { id: "hindolam", name: "Hindolam", icon: "🌌", raga: "hindolam", low: 0, high: 12, about: "Night music, without Pa.",
    tip: "The tanpura plays Ma now, as there's no Pa.",
    cards: [{ text: "No Ri and **no Pa**, so the tanpura tunes to Ma instead. Every note but Sa and Ma is a flat. Slow and deep.", notes: "S G M D N S'" }] },
];
export const stepById = (id) => STEPS.find((s) => s.id === id) || STEPS[0];

// Tunes: all old enough to belong to everybody.
export const TUNES = {
  buns: { raga: "shankarabharanam", lines: ["G R S:2", "G R S:2", "S:0.5 S:0.5 S:0.5 S:0.5 R:0.5 R:0.5 R:0.5 R:0.5", "G R S:2"], easy: ["G R S:2", "G R S:2", "S S R R", "G R S:2"] },
  ode: { raga: "shankarabharanam", lines: ["G G M P P M G R", "S S R G G:1.5 R:0.5 R:2", "G G M P P M G R", "S S R G R:1.5 S:0.5 S:2"], easy: ["G G M P", "P M G R", "S S R G", "R S S:2"] },
  twinkle: { raga: "shankarabharanam", lines: ["S S P P D D P:2", "M M G G R R S:2", "P P M M G G R:2", "P P M M G G R:2", "S S P P D D P:2", "M M G G R R S:2"], easy: ["S S P P", "D D P:2", "M M G G", "R R S:2"] },
  sarali: { raga: "mayamalavagowla", lines: ["S R G M P D N S'", "S' N D P M G R S", "S R S R S R G M", "S R G M P D N S'", "S' N S' N S' N D P", "S' N D P M G R S"] },
  janta: { raga: "mayamalavagowla", lines: ["S S R R G G M M", "P P D D N N S' S'", "S' S' N N D D P P", "M M G G R R S S"] },
  // Malahari's swaras are all Mayamalavagowla's.
  gananatha: { raga: "mayamalavagowla", lines: ["M P D S' S' R'", "R' S' D P M P", "R M P D M P", "D P M G R S"] },
};
