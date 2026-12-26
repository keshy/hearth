// Who the computer players are. Every name has a way of playing that it keeps
// from match to match, so you get to know them, and small quirks of its own
// on top. How sharp they are still comes from the skill you pick.
//
// reaction, turn, error, head, burst, stop: multiply the skill's numbers;
// strafe: how much they sidestep in a fight; jump: hops a second while they
// do; crouch: how often they shoot from a crouch; wait: seconds they may hang
// back at the start; hunt: chance in a round that they go after gunfire;
// around: chance of a roundabout way; nades: how freely they throw; back:
// health (0 to 1) at which they pull out of a fight; quiet: walk when near
// trouble; spam: keep shooting where someone just was; topUp: how full the
// magazine must be for them to leave it alone; perch: watch from a distance;
// buddy: stick with a teammate; guns: what they like to buy.

const base = {
  reaction: 1, turn: 1, error: 1, head: 1, burst: 1, stop: 1, strafe: 0.4, jump: 0, crouch: 0.3, wait: 0, hunt: 0.9, around: 0.6, nades: 0.4,
  back: 0, quiet: false, spam: 0, topUp: 0.5, perch: false, buddy: false, guns: [], taste: 0, say: {},
};
const style = (o) => ({ ...base, ...o });

export const STYLES = {
  rusher: style({
    name: "Rusher", about: "first through the door, up close",
    reaction: 0.85, turn: 1.2, error: 1.15, head: 0.7, burst: 2, stop: 0.6, strafe: 0.8, jump: 0.15, crouch: 0, hunt: 1, around: 0.05, nades: 0.2, topUp: 0.3,
    guns: ["p90", "xm1014", "mp9", "mac10", "nova"], taste: 0.6,
    say: { kill: ["Too slow!", "Go go go!", "Who's next?"], die: ["Worth it.", "Almost had them!"], win: ["That's how you do it!"] },
  }),
  sniper: style({
    name: "Sniper", about: "watches the long lines with a scope",
    reaction: 0.85, turn: 1, error: 0.6, head: 1.2, stop: 1.3, strafe: 0.2, crouch: 0.4, wait: 2, hunt: 0.25, around: 0.5, nades: 0.2, back: 0.35, perch: true,
    guns: ["awp", "ssg08"], taste: 0.9,
    say: { kill: ["One shot.", "Saw you a mile off."], die: ["They got too close."], win: ["Nice and quiet."] },
  }),
  anchor: style({
    name: "Anchor", about: "digs in and doesn't move",
    reaction: 0.9, error: 0.9, burst: 1.2, stop: 1.4, strafe: 0.1, crouch: 0.8, hunt: 0.1, around: 0.3, nades: 0.5,
    say: { kill: ["Not on my watch.", "Holding."], die: ["They're through!"], win: ["Solid as a rock."] },
  }),
  flanker: style({
    name: "Flanker", about: "comes from where you're not looking",
    turn: 1.1, strafe: 0.5, wait: 1, hunt: 0.6, around: 1, nades: 0.3, quiet: true, topUp: 0.6,
    guns: ["mp5", "mp9", "mac10"], taste: 0.35,
    say: { kill: ["Behind you!", "Surprise."], die: ["They heard me coming."], win: ["Never saw us coming."] },
  }),
  lurker: style({
    name: "Lurker", about: "waits, listens, turns up late",
    reaction: 0.9, stop: 1.2, strafe: 0.2, crouch: 0.5, wait: 9, hunt: 0.35, around: 0.8, nades: 0.2, back: 0.3, quiet: true,
    say: { kill: ["Shh.", "Been waiting for you."], die: ["Hmm."], win: ["Patience."] },
  }),
  marksman: style({
    name: "Marksman", about: "short bursts, straight for the head",
    reaction: 1.1, error: 0.8, head: 2, burst: 0.6, stop: 1.5, strafe: 0.4, crouch: 0.3, nades: 0.3,
    guns: ["deagle", "m4a1s", "aug", "sg553"], taste: 0.5,
    say: { kill: ["Click.", "Clean."], die: ["Good shot."], win: ["Tidy."] },
  }),
  gunner: style({
    name: "Gunner", about: "holds the trigger down and hopes",
    reaction: 0.9, error: 1.3, head: 0.5, burst: 3, stop: 0.8, strafe: 0.3, spam: 1, nades: 0.3, topUp: 0.8, guns: ["galil", "famas", "p90"], taste: 0.5,
    say: { kill: ["Got one! I think!", "More bullets!"], die: ["I was reloading!"], win: ["Ha ha! Yes!"] },
  }),
  bomber: style({
    name: "Grenadier", about: "throws everything they can carry",
    burst: 1.1, strafe: 0.3, hunt: 0.7, nades: 2.5, back: 0.25,
    say: { kill: ["Boom.", "Fire in the hole!"], die: ["Out of grenades…"], win: ["What a bang."] },
  }),
  buddy: style({
    name: "Wingman", about: "sticks with a teammate and covers them",
    reaction: 0.95, strafe: 0.4, hunt: 1, around: 0, nades: 0.4, buddy: true,
    say: { kill: ["Got your back.", "Covering you."], die: ["Sorry, partner."], win: ["Good team!"] },
  }),
  jumpy: style({
    name: "Jumpy", about: "never stands still, shoots at every noise",
    reaction: 0.75, turn: 1.4, error: 1.3, head: 0.8, burst: 1.2, stop: 0.4, strafe: 1, jump: 0.35, crouch: 0.1, spam: 0.6, nades: 0.7, back: 0.45, topUp: 0.9,
    say: { kill: ["Aah! Oh. Got them.", "What was that?!"], die: ["I knew it!"], win: ["We did it? We did it!"] },
  }),
  wildcard: style({
    name: "Wildcard", about: "someone different every round",
    say: { kill: ["Bet you didn't expect that.", "Improvising!"], die: ["New plan."], win: ["Totally planned."] },
  }),
};

const CAST = {
  Arjun: "sniper", Maya: "flanker", Leo: "rusher", Zara: "wildcard", Kabir: "anchor", Nina: "marksman", Omar: "gunner", Ivy: "lurker", Ravi: "bomber", Sofia: "buddy",
  Jonas: "jumpy", Anika: "rusher", Marco: "gunner", Tara: "sniper", Felix: "wildcard", Lena: "anchor", Dev: "flanker", Ines: "marksman", Hugo: "buddy", Asha: "bomber",
  Rohan: "rusher", Freya: "sniper", Mateo: "jumpy", Priya: "marksman", Oscar: "anchor", Noor: "lurker", Viktor: "gunner", Leila: "flanker", Sami: "buddy", Greta: "wildcard",
  Nikhil: "bomber", Clara: "buddy", Tomas: "anchor", Meera: "rusher", Anton: "sniper", Yuki: "flanker", Bruno: "gunner", Isha: "marksman", Emil: "jumpy", Rosa: "lurker",
};
export const BOT_NAMES = Object.keys(CAST);

const hash = (s) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const ids = Object.keys(STYLES);
export const styleOf = (name) => CAST[name] || ids[hash(name) % ids.length];

// quirks are the small differences between two people of the same style: from
// 0.88 to 1.12, always the same for one name.
export const quirk = (name, what) => 0.88 + ((hash(name + what) >>> 8) % 1000) / 1000 * 0.24;

// playing is how someone plays this round: their own style, now and then
// somebody else's, on a good or a bad day. Returns [style, the skill's
// numbers made theirs].
export function playing(name, skill, rand) {
  let id = styleOf(name);
  if (id === "wildcard" || rand() < 0.1) id = ids[Math.floor(rand() * (ids.length - 1))]; // any but the last, wildcard
  const st = STYLES[id];
  const day = 0.88 + rand() * 0.24;
  const cap = (v, top) => Math.min(top, v);
  return [st, {
    reaction: skill.reaction * st.reaction * quirk(name, "reaction") * day,
    turn: skill.turn * st.turn * quirk(name, "turn"),
    error: skill.error * st.error * quirk(name, "error") * day,
    head: cap(skill.head * st.head * quirk(name, "head"), 0.8),
    burst: skill.burst * st.burst,
    stopToShoot: cap(skill.stopToShoot * st.stop, 0.95),
    view: skill.view,
  }];
}
