// Makes site/assets/talk/*.mp3, the guru's ready-made spoken lines, with the
// house's voice, so a small child never waits for them. Needs ffmpeg.
//   node tools/make-talk.mjs [names…]
import { writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
const LINES = {
  hello: "Hello! I'm your music guru. I sing, and then you sing. Let's play!",
  hellokeys: "Hello! I'm your music guru. I play, and then you play. Let's go!",
  listen: "Listen to me.",
  you: "Now you!",
  great1: "Beautiful!",
  great2: "Wonderful!",
  great3: "Yes! Just like that.",
  nearly: "Lovely! Nearly perfect.",
  again: "So close! Let's do it together once more.",
  higher: "Reach a little higher, like a bird flying up.",
  lower: "Come down a little lower, like a leaf falling.",
  quiet: "I couldn't hear you. Nice and loud!",
  ear: "Close your eyes, and listen.",
  free: "Now you make a tune, and I'll answer you!",
  answer: "Ooh, I like that! Here's my answer.",
  grown: "Now it's your grown-up's turn!",
  whole: "Now the whole song, all together!",
  hum: "Sing aaah, on any note that feels easy.",
  gotit: "Lovely. That's your Sa!",
  done: "You did it! What a lovely lesson.",
  S: "Sa, like the peacock.", R: "Ri, like the bull.", G: "Ga, like the goat.", M: "Ma, like the heron.",
  P: "Pa, like the cuckoo.", D: "Dha, like the horse.", N: "Ni, like the elephant.",
};
const dir = new URL("../site/assets/talk/", import.meta.url).pathname;
mkdirSync(dir, { recursive: true });
const only = process.argv.slice(2);
const todo = Object.entries(LINES).filter(([k]) => (only.length ? only.includes(k) : !existsSync(`${dir}${k}.mp3`)));
await Promise.all(Array.from({ length: 5 }, async () => {
  for (let j; (j = todo.shift());) {
    const [k, text] = j;
    const r = await fetch("https://chandramouli.apps.home/_api/speech", { method: "POST", signal: AbortSignal.timeout(60000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: "Aoede", style: "in a warm, smiling, gentle voice, like a kind Indian music teacher with a small child, clearly and not slowly" }) }).catch((e) => ({ ok: false, status: e.message }));
    if (!r.ok) { console.log(k, "failed", r.status); continue; }
    const tmp = `/tmp/talk-${k}.wav`;
    writeFileSync(tmp, Buffer.from(await r.arrayBuffer()));
    // Trim the silence at both ends and even out the loudness.
    const trim = "silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse";
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", tmp, "-af", `${trim},loudnorm=I=-18:TP=-2,aresample=24000`, "-ac", "1", "-b:a", "56k", `${dir}${k}.mp3`]);
    rmSync(tmp);
    console.log(k, execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", `${dir}${k}.mp3`]).toString().trim());
  }
}));
