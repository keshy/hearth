// Words for what just happened: a line for the ticker, read aloud if the voice is on.

const last = (p) => p.data.name.replace(/ (Jr\.|Sr\.|II|III|IV)$/, "").split(" ").slice(1).join(" ") || p.data.name;

export class Commentary {
  constructor(game, say) { this.g = game; this.say = say; this.run = [0, 0]; this.hot = new Map(); this.used = new Map(); }

  /** Picks a line that hasn't been heard lately. */
  pick(key, lines) { const n = this.used.get(key) ?? Math.floor(Math.random() * lines.length); this.used.set(key, n + 1); return lines[n % lines.length]; }

  on(e) {
    const g = this.g, name = e.player ? last(e.player) : "", line = this.line(e, g, name);
    if (line) this.say(line.text, line.keen);
  }

  line(e, g, name) {
    if (e.type === "score") {
      if (!e.player) return null;
      this.run[e.team] += e.points; this.run[1 - e.team] = 0;
      if (e.kind === "free") return null;
      const streak = (this.hot.get(e.player.data.name) ?? 0) + 1; this.hot.set(e.player.data.name, streak);
      const lead = g.score[e.team] - g.score[1 - e.team], team = g.teams[e.team].name, s = g.clock;
      if (e.late) return { text: `${name} at the buzzer! It counts!`, keen: true };
      if (s < 30 && g.period >= g.quarters && lead > 0 && lead <= e.points) return { text: `${name} puts the ${team} in front with ${Math.ceil(s)} seconds left!`, keen: true };
      if (e.foul) return { text: `${name} scores through the contact, and there's a free throw to come.`, keen: true };
      if (e.kind === "dunk") return { text: this.pick("dunk", [`${name} throws it down!`, `Oh my! ${name} with the slam!`, `${name} hammers it home!`, `Nobody was stopping ${name} there!`]), keen: true };
      if (streak >= 4) return { text: `${name} can't miss. That's ${streak} in a row.`, keen: true };
      if (this.run[e.team] >= 9) return { text: `The ${team} are on a ${this.run[e.team]} to nothing run.`, keen: true };
      if (e.points === 3) return { text: e.distance > 8.2 ? `${name} from way downtown!` : this.pick("three", [`${name} for three. Good!`, `Splash! ${name} from deep.`, `${name} knocks down the three.`, e.assist ? `${last(e.assist)} finds ${name}, and it's three.` : `${name} pulls up from three, and it drops.`]), keen: e.contest > 0.5 };
      if (e.kind === "layup") return { text: this.pick("layup", [`${name} lays it in.`, `${name} gets to the rim and finishes.`, e.assist ? `Lovely pass from ${last(e.assist)}, and ${name} finishes.` : `${name} goes all the way.`, `Too easy for ${name}.`]) };
      return { text: this.pick("mid", [`${name} hits the jumper.`, `Nice touch from ${name}.`, `${name} from ${Math.round(e.distance * 3.28)} feet. Good.`, `${name} rises and scores.`]) };
    }
    if (e.type === "miss" && e.shot.kind !== "free") { this.hot.set(e.player.data.name, 0); return null; }
    if (e.type === "block") return { text: this.pick("block", [`Blocked by ${name}!`, `${name} says no!`, `Get that out of here! ${name} with the block.`]), keen: true };
    if (e.type === "steal") return { text: this.pick("steal", [`Stolen by ${name}!`, `${name} picks his pocket.`, `${name} reads it, and it's a steal.`]), keen: true };
    if (e.type === "ankles") return { text: `${name} leaves ${last(e.on)} standing!`, keen: true };
    if (e.type === "rebound" && e.offence) return { text: `Second chance, ${name} with the offensive board.` };
    if (e.type === "foul") return { text: e.shooting ? `Foul on ${name}. ${last(e.on)} goes to the line.` : `Reaching foul on ${name}, his ${["first", "second", "third", "fourth", "fifth", "sixth"][Math.min(5, e.player.stats.pf - 1)]}.` };
    if (e.type === "fouledOut") return { text: `That's six on ${name}. He's fouled out.`, keen: true };
    if (e.type === "violation") return { text: { "shot clock": "Shot clock violation!", "eight seconds": "Too long in the back court. Eight seconds.", backcourt: "Back court violation.", "out of bounds": `Out of bounds. ${g.teams[1 - e.team].name} ball.` }[e.kind] };
    if (e.type === "horn") {
      const [a, b] = g.score, up = a > b ? 0 : 1;
      if (e.final) return { text: `That's the game! The ${g.teams[up].name} win it, ${Math.max(a, b)} to ${Math.min(a, b)}.`, keen: true };
      return { text: a === b ? `All square at ${a} after ${e.period >= g.quarters ? "regulation. We're going to overtime!" : e.period === g.quarters / 2 ? "the half" : "the quarter"}.` : `${g.teams[up].name} lead by ${Math.abs(a - b)} ${e.period === g.quarters / 2 ? "at the half" : "at the end of the quarter"}.` };
    }
    if (e.type === "tip") return { text: `${g.teams[1].name} at ${g.teams[0].name}. Here we go!` };
    return null;
  }
}
