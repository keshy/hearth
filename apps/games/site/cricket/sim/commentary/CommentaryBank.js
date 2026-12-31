import { makeEnum } from "../core/Enum.js";
import { pad2 } from "../core/MathUtil.js";

export const Voice = makeEnum("PlayByPlay", "Colour");

export class CommentaryTemplate {
  constructor(id, situation, voice, text) {
    this.id = id;
    this.situation = situation;
    this.voice = voice;
    this.text = text;
  }

  static fromJSON(o) { return new CommentaryTemplate(o.id, o.situation, o.voice, o.text); }
}

function add(list, situation, voice, lines) {
  for (let i = 0; i < lines.length; i++) {
    list.push(new CommentaryTemplate(`${situation}_${pad2(i + 1)}`, situation, voice, lines[i]));
  }
}

/**
 * Built-in stock lines. Tokens in {braces} are filled at runtime; every other span is a fixed phrase
 * that ships as a pre-generated voice clip. Can be replaced or extended by JSON voice packs.
 */
export class CommentaryBank {
  /** @returns {CommentaryTemplate[]} */
  static default() {
    const t = [];
    const P = (situation, ...lines) => add(t, situation, Voice.PlayByPlay, lines);
    const C = (situation, ...lines) => add(t, situation, Voice.Colour, lines);

    P("four",
      "{quality} {shot} from {batter}, and that's four!",
      "{batter} finds the gap, races away to the boundary.",
      "Four more! {batter} is in the mood today.",
      "Pierces the field! No stopping that one.",
      "That's crunched! Four runs.",
      "{batter} puts that one away for four.",
      "Beautiful timing from {batter}, the fielder doesn't even move.");
    P("four_edge",
      "Off the edge and away for four! {bowler} can't believe it.",
      "Thick edge, through the vacant slip area, four runs.",
      "Streaky, but they all count. Four.");
    P("six",
      "That's huge! {batter} sends it into the stands!",
      "Six! Right out of the middle of the bat.",
      "Up, up and away! That's a maximum.",
      "{batter} clears the rope with ease. Six runs.",
      "Massive hit! That one's gone into the crowd.",
      "{quality} {shot}, and it sails over for six!");
    P("dot_defended",
      "Solidly defended.",
      "Dead bat from {batter}.",
      "Played back to the bowler.",
      "Kept out by {batter}.",
      "Nothing doing there.");
    P("dot_left",
      "Left alone.",
      "{batter} shoulders arms.",
      "Good leave, knows where his off stump is.",
      "Let it go through to the keeper.");
    P("dot_fielded",
      "Straight to the fielder. No run.",
      "Well stopped in the field.",
      "Good fielding, saves a certain run.");
    P("beaten",
      "Beaten! Lovely delivery from {bowler}.",
      "Past the outside edge! {batter} had no idea.",
      "Oh, that's a beauty. Just missed the edge.",
      "Play and a miss. {bowler} has his hands on his head.");
    P("near_miss",
      "Just over the top of the stumps!",
      "That was close! Shaved the off stump.",
      "Inches away from the stumps there.");
    P("single",
      "Pushed into the gap for a single.",
      "Quick single, good running.",
      "Worked away for one.",
      "Just the one taken.");
    P("runs",
      "They come back for {runs}.",
      "Good running, {runs} runs.",
      "Placed into the gap, and they'll take {runs}.");
    P("wicket_bowled",
      "Bowled him! The stumps are shattered!",
      "Clean bowled! {bowler} has knocked him over.",
      "Through the gate, and {batter} has to go.",
      "Timber! {batter} is bowled.");
    P("wicket_played_on",
      "Played on! {batter} drags it back onto the stumps.",
      "Inside edge and onto the stumps. Unlucky for {batter}.");
    P("wicket_caught",
      "In the air... and taken! {fielder} makes no mistake.",
      "Caught! {batter} has picked out {fielder}.",
      "That's gone straight down the throat of {fielder}.",
      "{batter} goes for it, and {fielder} takes a fine catch.");
    P("wicket_caught_hard",
      "What a catch! {fielder} at full stretch!",
      "Stunning! {fielder} plucks it out of thin air!",
      "Unbelievable catch from {fielder}!");
    P("wicket_caught_behind",
      "Edged and taken! {fielder} behind the stumps.",
      "Nicked off! {bowler} gets his man.",
      "Thin edge, and the keeper does the rest.");
    P("wicket_caught_slip",
      "Edged, and taken at slip! {fielder} holds on.",
      "Nicked to the cordon, and {fielder} swallows it!",
      "That's why you keep a slip in. {batter} is gone.");
    P("wicket_lbw",
      "Huge appeal... and given! {batter} is out leg before.",
      "Trapped in front! That's plumb.",
      "Up goes the finger. {batter} is LBW.");
    P("wicket_runout",
      "Run out! Terrible mix-up there.",
      "Direct hit... and he's short! Run out.",
      "Brilliant work from {fielder}, and {batter} is run out.");
    P("wicket_stumped",
      "Stumped! Lightning work from {fielder}.",
      "{batter} danced down, missed it, and he's stumped.");
    P("not_out_lbw",
      "Big shout for LBW, but not given.",
      "The umpire says no. Going down leg perhaps.");
    P("dropped",
      "Dropped! {fielder} has put down a sitter.",
      "Oh no, that's gone down! {batter} survives.",
      "Chance goes begging. {fielder} can't hold on.");
    P("edge_safe",
      "Edged, but it falls short.",
      "In the air... but safe.",
      "Top edge, and it lands in no man's land.");
    P("wide",
      "Wide called.",
      "Too far down the leg side. Wide.",
      "Strays outside off, and that's a wide.");
    P("noball",
      "No ball! The umpire's arm goes out.",
      "Overstepped. That's a no ball.");
    P("freehit",
      "Free hit coming up.",
      "Free hit. {batter} can swing freely here.");
    P("over_complete",
      "End of the over. {team} are {score}.",
      "That's the over. {team} {score} after {overs} overs.");
    P("maiden",
      "Maiden over from {bowler}. Excellent control.",
      "Six dots. {bowler} has been superb.");
    P("milestone_50",
      "That's fifty for {batter}! Raises the bat to the crowd.",
      "Half century for {batter}, and what a knock it's been.");
    P("milestone_100",
      "Century! {batter} has reached three figures!",
      "A hundred for {batter}! The crowd is on its feet.");
    P("bowler_5",
      "Five wickets for {bowler}! What a spell.");
    P("new_batter",
      "{batter} walks out to the middle.",
      "Here comes {batter}.");
    P("innings_end",
      "That's the end of the innings. {team} finish on {score}.");
    P("sledge_rattled",
      "{bowler} has a few words for {batter} on the follow-through. That's got under his skin.",
      "A long stare and a word from {bowler}. {batter} doesn't like it one bit.",
      "{bowler} is in {batter}'s ear, and he's chuntering away to himself now.");
    P("sledge_shrug",
      "{bowler} has a go at {batter}, who just smiles and looks away.",
      "Some chat from {bowler}. {batter} isn't interested.");
    P("sledge_fired",
      "{bowler} has woken {batter} up there. He looks even more determined now.",
      "Words from {bowler}, and {batter} bristles. That might have fired him up.");
    P("chirp_rattled",
      "{batter} answers back! {bowler} stomps back to his mark, steam coming out of his ears.",
      "{batter} gives {bowler} a few words of his own. The bowler's lost his cool.");
    P("chirp_shrug",
      "{batter} has a word with {bowler}, who simply turns and walks back.",
      "A little chat from {batter}. {bowler} ignores it.");
    P("chirp_fired",
      "{batter} says something to {bowler}, and he's charging in even harder now.",
      "Careful what you wish for, {batter}. {bowler} is fired up.");
    P("chirp_stopped",
      "The umpire steps in between {batter} and {bowler}. Enough of that.");
    P("umpire_warning",
      "The umpire calls the {side} captain over. That's a formal warning for their conduct.",
      "That's a warning from the umpire. {side} need to cool it.");
    P("penalty_runs",
      "Five penalty runs! The umpire has had enough of the chat.",
      "The umpire signals five penalty runs to {team}. That's what happens after a warning.");
    P("match_end",
      "{result}. What a game of cricket.",
      "And that's it. {result}.");

    C("stats_batter",
      "{batter} has {batterRuns} from {batterBalls} balls.",
      "{batterRuns} for {batter} now, off just {batterBalls} deliveries.");
    C("stats_bowler",
      "{bowler} has figures of {figures}.");
    C("chase",
      "{team} need {required} from {ballsLeft} balls.",
      "The equation: {required} runs needed off {ballsLeft}.");
    C("boundaries_over",
      "That's {count} boundaries in the over. {bowler} is under pressure.");
    C("partnership",
      "This partnership is worth {partnership} now.");
    C("pressure_dots",
      "That's {count} dot balls in a row. The pressure is building.");
    C("line_length_scoring",
      "{batter} is scoring freely off {zone}. That's {zoneRuns} from {zoneBalls} there.",
      "That area has been good for {batter}. {zoneRuns} from {zoneBalls} against {zone}.");
    C("line_length_shot",
      "The {scoringShot} is working for {batter} against {zone}. That's {zoneRuns} from {zoneBalls} in that area.",
      "{batter} keeps finding runs with the {scoringShot} against {zone}.");
    C("line_length_beaten",
      "{batter} has played and missed {misses} times at {zone}. That area has been a test.",
      "That's {misses} times {batter} has been beaten by {zone}.");
    C("line_length_defence",
      "{batter} keeps defending {zone}. That's {batterDots} dots from {batterZoneBalls} there.",
      "The bowlers are drawing the defensive shot from {batter} with {zone}.");
    C("line_length_fielded",
      "{batter} keeps finding fielders off {zone}. That's {batterDots} dots from {batterZoneBalls} there.",
      "The fielders are closing off the runs when {batter} plays at {zone}.");
    C("line_length_leaving",
      "{batter} has let a few of those {zone} go through. That's {batterDots} dots from {batterZoneBalls} there.",
      "The bowlers keep coming back to {zone}, and {batter} keeps letting them go.");
    C("line_length_control",
      "{bowlingTeam} are keeping it tight with {zone}. {zoneDots} dots from {zoneBalls} in that area.",
      "That's where {bowlingTeam} are building pressure. {zoneDots} dots from {zoneBalls} against {zone}.");
    C("run_rate",
      "The run rate is {runRate} an over.");

    return t;
  }
}
