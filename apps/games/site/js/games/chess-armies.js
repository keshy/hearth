// Piece sets. Each side picks an army, so it can be Indian vs English or
// jungle animals vs outer space. "classic" draws the usual chess glyphs;
// the rest are emoji on a coloured disc that shows whose piece it is.

export const ARMIES = {
  classic: { name: "Classic", pieces: { k: ["♚", "King"], q: ["♛", "Queen"], r: ["♜", "Rook"], b: ["♝", "Bishop"], n: ["♞", "Knight"], p: ["♟", "Pawn"] } },
  english: { name: "English court", pieces: { k: ["🤴", "King"], q: ["👸", "Queen"], r: ["🏰", "Castle"], b: ["⛪", "Bishop"], n: ["🏇", "Knight"], p: ["💂", "Guard"] } },
  indian: { name: "Indian (Chaturanga)", pieces: { k: ["🤴🏽", "Raja"], q: ["👳🏽‍♂️", "Mantri"], r: ["🐘", "Hathi"], b: ["🐪", "Oont"], n: ["🐎", "Ghoda"], p: ["🗡️", "Pyada"] } },
  plains: { name: "Plains Nations", pieces: { k: ["🦅", "Eagle Chief"], q: ["🦬", "Buffalo"], r: ["⛺", "Tipi"], b: ["🐺", "Wolf"], n: ["🐎", "Mustang"], p: ["🏹", "Archer"] } },
  hawaiian: { name: "Hawaiian islands", pieces: { k: ["🌋", "Aliʻi"], q: ["🌺", "Mōʻī wahine"], r: ["🛖", "Hale"], b: ["🐢", "Honu"], n: ["🦈", "Manō"], p: ["🏄", "Surfer"] } },
  jungle: { name: "Jungle animals", pieces: { k: ["🦁", "Lion"], q: ["🐯", "Tiger"], r: ["🦏", "Rhino"], b: ["🦒", "Giraffe"], n: ["🦓", "Zebra"], p: ["🐒", "Monkey"] } },
  space: { name: "Outer space", pieces: { k: ["🌞", "Sun"], q: ["🪐", "Planet"], r: ["🛸", "UFO"], b: ["🌙", "Moon"], n: ["🚀", "Rocket"], p: ["⭐", "Star"] } },
};

export const ARMY_CHOICES = Object.entries(ARMIES).map(([id, a]) => [id, a.name]);

export const armyOf = (id) => ARMIES[id] || ARMIES.classic;

// What a piece looks like: {glyph, name, emoji} for piece letter p ("K", "n"...).
export function look(armyId, p) {
  const a = armyOf(armyId);
  const [glyph, name] = a.pieces[p.toLowerCase()];
  return { glyph, name, emoji: a !== ARMIES.classic };
}
