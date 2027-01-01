import { StudioAudio, instruments, hasInstrument, noteName, pads, validNote } from "./audio.js";
import { JamRoom, roomCode } from "./room.js";
import { Take, allTakes, writeTake, deleteTake, timeLabel, maxDuration, maxNotes } from "./takes.js";
import { icon, addIcons } from "./icons.js";

const $ = (id) => document.getElementById(id);
const audio = new StudioAudio();
const local = new Map();
const peerNotes = new Map();
const remoteLights = new Map();
const playable = new Map();
const labels = new Map();
const storedTakes = new Map();
const urls = new Map();
const keyCodes = new Map();
const urlsToRevoke = () => { for (const url of urls.values()) URL.revokeObjectURL(url); };

const keyboard = ["a", "w", "s", "e", "d", "f", "t", "g", "y", "h", "u", "j", "k", "o", "l", "p", ";", "'", "]"];
const whites = [0, 2, 4, 5, 7, 9, 11];
const blacks = [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]];

let instrument = localStorage.getItem("jam.instrument");
if (!hasInstrument(instrument)) instrument = "piano";
let octave = 4;
let audioOn = false;
let enabling = null;
let sequence = 0;
let currentTake = null;
let busy = false;
let tempo = 96;
let soloOrigin = performance.now();
let click = false;
let lastBeat = null;
let playing = null;
let roomBusy = false;
let midiAccess = null;


const room = new JamRoom({
  change: showRoom,
  announce: (to) => room.send({ type: "instrument", instrument, ready: ready(), recording: !!currentTake && !busy }, to),
  resetPeers: () => {
    if (currentTake && room.room) currentTake.gap = true;
    for (const id of [...peerNotes.keys()]) releasePeer(id);
  },
  releasePeer,
  gone: () => roomMessage("This room closed. You can keep playing solo."),
  validInstrument: hasInstrument,
  note: hear,
});

function ready() {
  return audioOn && audio.banks.has(instrument);
}

function showBank() {
  $("instrument-name").textContent = instruments[instrument].name;
  const loaded = ready();
  $("instrument-led").classList.toggle("on", loaded);
  $("bank-status").textContent = loaded ? "Ready" : enabling || audio.pending.has(instrument) ? "Loading…" : "Audio off";
  $("enable").disabled = Boolean(enabling) || (audioOn && loaded);
  $("enable").innerHTML = loaded ? icon("check") + "Audio enabled" : icon("volume") + (enabling ? "Loading…" : "Enable audio");
  $("click").disabled = !audioOn;
  $("midi").disabled = !navigator.requestMIDIAccess;
  showTransport();
}

function audioMessage(text, symbol = "headphones") {
  $("audio-status").replaceChildren();
  const graphic = document.createElement("span");
  graphic.innerHTML = icon(symbol);
  $("audio-status").append(graphic, document.createTextNode(" " + text));
}

async function enable() {
  if (enabling) return enabling;
  enabling = (async () => {
    try {
      await audio.open();
      await audio.load(instrument);
      audioOn = true;
      audioMessage("Headphones keep live monitoring clear.");
      room.events.announce();
      if (room.room) loadRoomBanks();
    } catch {
      audioMessage("Audio could not start. Tap Enable audio to try again.");
    } finally {
      enabling = null;
      showBank();
      showRoom();
    }
  })();
  showBank();
  return enabling;
}

function loadRoomBanks() {
  return Promise.all(Object.keys(instruments).map((id) => audio.load(id))).then(() => {
    showTransport();
  }).catch(() => audioMessage("Some room instruments could not load. Reconnect to try again."));
}

function drawInstrumentChoices() {
  const dest = $("instruments");
  for (const [id, spec] of Object.entries(instruments)) {
    const button = document.createElement("button");
    button.className = "instrument";
    button.dataset.instrument = id;
    button.innerHTML = '<span class="instrument-icon">' + icon(spec.icon) + '</span><strong>' + spec.name + '</strong><small>' + spec.detail + '</small>';
    button.addEventListener("click", () => choose(id));
    dest.append(button);
  }
}

async function choose(id) {
  if (id === instrument) return;
  releaseLocal();
  instrument = id;
  localStorage.setItem("jam.instrument", id);
  drawSurface();
  showRoom();
  room.events.announce();
  if (audioOn) {
    const load = audio.load(id);
    showBank();
    try { await load; }
    catch { audioMessage("This instrument could not load. Tap Enable audio to try again."); }
    if (instrument === id) room.events.announce();
    showBank();
    showRoom();
  } else if (enabling) {
    await enabling;
    if (instrument === id && !ready()) await enable();
  }
}

function drawSurface() {
  $("instrument-caption").textContent = instrument === "drums" ? "Tap a pad or play A through K." : "Play with your keyboard or tap the keys.";
  for (const button of $("instruments").children) button.setAttribute("aria-pressed", String(button.dataset.instrument === instrument));
  const area = $("playing-surface");
  area.replaceChildren();
  area.className = instrument === "drums" ? "pads" : "keys";
  playable.clear();
  keyCodes.clear();
  $("octave-controls").hidden = instrument === "drums";
  $("octave-down").disabled = octave <= 2;
  $("octave-up").disabled = octave >= 5;
  const base = 12 * (octave + 1);
  $("octave-label").textContent = noteName(base) + " – " + noteName(base + 23);
  function make(note, label, key, cls, position) {
    const button = document.createElement("button");
    button.className = cls;
    button.setAttribute("aria-label", label + (key ? ", key " + key.toUpperCase() : ""));
    button.dataset.note = note;
    if (position !== undefined) button.style.setProperty("--key-position", position);
    const name = document.createElement("span");
    name.textContent = label;
    button.append(name);
    if (key) {
      const hint = document.createElement("kbd");
      hint.textContent = key.toUpperCase();
      button.append(hint);
      keyCodes.set(key, note);
    }
    // Keyboard and assistive activation use click; pointer contacts use note-on and note-off.
    button.addEventListener("click", (event) => {
      if (event.detail !== 0) return;
      strike("access-" + note, note, 0.77, true);
    });
    area.append(button);
    playable.set(note, button);
  }
  if (instrument === "drums") {
    for (const [note, label, key] of pads) make(note, label, key, "pad");
  } else {
    for (let block = 0; block < 2; block++) {
      for (const step of whites) {
        const index = block * 12 + step;
        make(base + index, noteName(base + index), keyboard[index], "key white");
      }
      for (const [step, boundary] of blacks) {
        const index = block * 12 + step;
        make(base + index, noteName(base + index), keyboard[index], "key black", block * 7 + boundary);
      }
    }
  }
  showBank();
}

function setOctave(delta) {
  const next = Math.min(5, Math.max(2, octave + delta));
  if (octave === next) return;
  releaseLocal();
  octave = next;
  drawSurface();
}

function highlight(note) {
  playable.get(note)?.classList.toggle("pressed", [...local.values()].some((held) => held.note === note));
}

async function strike(input, note, velocity, tap = false) {
  if (local.has(input) || local.size >= 24 || !validNote(instrument, note)) return;
  const held = { note, instrument, velocity, id: ++sequence, cancelled: false };
  local.set(input, held);
  highlight(note);
  if (!ready()) await enable();
  else if (audio.context.state !== "running") {
    try { await audio.open(); }
    catch { release(input); return; }
  }
  if (held.cancelled || !ready() || held.instrument !== instrument) {
    if (local.get(input) === held) release(input);
    return;
  }
  const now = performance.now();
  held.voice = audio.start(held, audio.context.currentTime);
  if (!held.voice) return;
  const key = "local:" + held.id;
  currentTake?.on(key, held, now);
  if (room.connected && room.clock.offset !== null) {
    held.sent = true;
    room.send({ type: "on", id: held.id, instrument, note, velocity, at: now + room.clock.offset });
  }
  if (tap) setTimeout(() => { if (local.get(input) === held) release(input); }, 155);
}

function release(input) {
  const held = local.get(input);
  if (!held) return;
  held.cancelled = true;
  local.delete(input);
  highlight(held.note);
  if (!held.voice) return;
  const now = performance.now();
  held.voice.release(audio.context.currentTime);
  currentTake?.off("local:" + held.id, now);
  if (held.sent && room.clock.offset !== null) room.send({ type: "off", id: held.id, at: now + room.clock.offset });
}

function releaseLocal() {
  for (const id of [...local.keys()]) release(id);
}

function releasePeer(id) {
  const notes = peerNotes.get(id);
  if (!notes) return;
  peerNotes.delete(id);
  for (const [key, note] of notes) {
    clearTimeout(note.expiry);
    note.voice?.silence(audio.context.currentTime);
    currentTake?.off(id + ":" + key, performance.now());
  }
}

function hear(from, event) {
  if (!audioOn || room.clock.offset === null || !Number.isSafeInteger(event.id) || event.id < 1 || !Number.isFinite(event.at)) return;
  const now = performance.now();
  const at = event.at - room.clock.offset;
  if (at < now - 3000 || at > now + 250) return;
  let notes = peerNotes.get(from);
  const key = from + ":" + event.id;
  if (event.type === "off") {
    const held = notes?.get(event.id);
    if (!held) return;
    notes.delete(event.id);
    clearTimeout(held.expiry);
    if (held.voice) {
      const releaseAt = held.startTime + Math.max(0, (event.at - held.remoteAt) / 1000);
      held.voice.release(Math.max(audio.context.currentTime, releaseAt));
    }
    currentTake?.off(key, at);
    return;
  }
  if (event.type !== "on" || !hasInstrument(event.instrument) || !validNote(event.instrument, event.note) ||
      !Number.isFinite(event.velocity) || event.velocity < 0.01 || event.velocity > 1 ||
      !audio.banks.has(event.instrument) || notes?.has(event.id) || notes?.size >= 28) return;
  if (!notes) {
    notes = new Map();
    peerNotes.set(from, notes);
  }
  const startTime = audio.context.currentTime + room.clock.shift(event.at) / 1000;
  const voice = at > now - 250 && audio.context.state === "running" ? audio.start(event, startTime) : null;
  const expiry = setTimeout(() => notes.delete(event.id), 8100);
  notes.set(event.id, { voice, startTime, remoteAt: event.at, expiry });
  currentTake?.on(key, event, at);
  if (voice) {
    remoteLights.set(from, now + 170);
    labels.get(from)?.classList.add("playing");
  }
}

function roomMessage(text) {
  $("room-status").textContent = text;
  $("room-status").hidden = !text;
}

function showRoom() {
  const r = room.room;
  $("room-entry").hidden = !!r;
  $("room-active").hidden = !r;
  $("connection-label").textContent = r ? room.connected ? "Live on Wi-Fi" : "Connecting…" : "Solo mode";
  document.querySelector(".connection").classList.toggle("live", !!r && room.connected);
  $("room-caption").textContent = r ? (room.peers.size + 1) + " in the room" : "Play with up to six people.";
  if (r) {
    $("room-code").textContent = r.id;
    if (!room.connected) $("latency").textContent = "Reconnecting…";
    else if (room.clock.offset === null) $("latency").textContent = "Syncing clock…";
    else if (room.clock.rtt === null) $("latency").textContent = "Host clock";
    else $("latency").textContent = Math.round(room.clock.rtt) + (room.serverClock ? " ms to Hearth" : " ms to host");
    const signature = JSON.stringify([r.players, [...room.peers], instrument, r.me, ready(), [...remoteLights.keys()]]);
    if ($("players").dataset.signature !== signature) {
      $("players").dataset.signature = signature;
      labels.clear();
      $("players").replaceChildren();
      for (const player of r.players) {
        if (player.id !== r.me && !room.peers.has(player.id)) continue;
        const isMe = player.id === r.me;
        const peer = isMe ? { instrument, ready: ready() } : room.peers.get(player.id);
        const li = document.createElement("li");
        const badge = document.createElement("span");
        badge.className = "avatar";
        badge.textContent = Array.from(player.name)[0]?.toUpperCase() || "♫";
        const name = document.createElement("strong");
        name.textContent = player.name + (isMe ? " (you)" : "");
        const details = document.createElement("small");
        details.textContent = peer?.ready ? instruments[peer.instrument].name : "Audio off";
        if (peer?.recording) details.textContent += " · Recording";
        const info = document.createElement("span");
        info.append(name, details);
        const light = document.createElement("span");
        light.className = "player-activity";
        light.innerHTML = icon("wave");
        if ((remoteLights.get(player.id) || 0) > performance.now()) light.classList.add("playing");
        labels.set(player.id, light);
        li.append(badge, info, light);
        $("players").append(li);
      }
    }
  }
  const locked = r && (r.host !== r.me || !room.connected || room.clock.offset === null);
  $("tempo").disabled = Boolean(locked);
  $("tempo").title = locked ? "The room host sets the tempo" : "";
  if (document.activeElement !== $("tempo") || locked) $("tempo").value = getTempo();
  showTransport();
}

function inviteFromPage() { return roomCode(new URL(location.href).searchParams.get("room") || ""); }

async function enter(code) {
  if (roomBusy || room.room) return;
  const name = $("player-name").value.trim() || "Musician";
  localStorage.setItem("jam.name", name);
  $("player-name").value = name;
  roomBusy = true;
  $("create-room").disabled = $("join-form").querySelector("button").disabled = true;
  roomMessage(code ? "Joining " + code + "…" : "Creating room…");
  try {
    await room.enter(code, name, tempo);
    if (audioOn) loadRoomBanks();
    const url = new URL(location.href);
    url.searchParams.set("room", room.room.id);
    history.replaceState(null, "", url);
    roomMessage("");
  } catch (error) {
    roomMessage(error.status === 404 ? "Room " + code + " is closed or the code is incorrect." : error.message);
  } finally {
    $("create-room").disabled = $("join-form").querySelector("button").disabled = false;
    roomBusy = false;
  }
}

async function leaveRoom() {
  if (roomBusy) return;
  roomBusy = true;
  try {
    if (currentTake && !currentTake.stop) await endTake();
    releaseLocal();
    await room.leave();
    roomMessage("");
  } catch {
    roomMessage("The server could not confirm that you left the room.");
  } finally {
    const url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url);
    $("join-code").value = "";
    roomBusy = false;
  }
}

async function copyInvite() {
  if (!room.room) return;
  const link = new URL("/", location.href);
  link.searchParams.set("room", room.room.id);
  try {
    await navigator.clipboard.writeText(link.href);
    roomMessage("Invite copied. Send it to someone on your Wi-Fi.");
  } catch {
    roomMessage("Share this page address or have your player enter " + room.room.id + ".");
  }
}

function getTempo() {
  const value = room.room?.state?.tempo ?? tempo;
  return Number.isFinite(value) ? Math.min(220, Math.max(40, value)) : 96;
}

function tickClick() {
  if (!click || audio.context.state !== "running") return;
  if (room.room && room.clock.offset === null) return;
  const origin = room.room?.state?.origin ?? soloOrigin;
  if (!Number.isFinite(origin)) return;
  const speed = getTempo();
  const now = room.room ? room.clock.now() : performance.now();
  const beat = 60000 / speed;
  const n = Math.max(0, Math.ceil((now + 7 - origin) / beat));
  const delay = origin + n * beat - now;
  const id = origin + ":" + speed + ":" + n;
  if (delay < 60 && id !== lastBeat) {
    audio.click(audio.context.currentTime + delay / 1000, n % 4 === 0);
    lastBeat = id;
  }
}

function canRecord() {
  if (!ready()) return false;
  return !room.room || (room.connected && room.clock.offset !== null && audio.banks.size === Object.keys(instruments).length);
}

function showTransport() {
  $("record").disabled = busy || (!currentTake && !canRecord());
  $("record").classList.toggle("active", !!currentTake && !busy);
  $("record-light").classList.toggle("on", !!currentTake && !busy);
  const title = currentTake ? busy ? "Rendering your take…" : "Recording" : "Ready to record";
  if ($("record-title").textContent !== title) $("record-title").textContent = title;
  const label = currentTake ? busy ? "Saving…" : "Stop recording" : "Record take";
  if ($("record").lastElementChild.textContent !== label) {
    $("record").firstElementChild.innerHTML = icon(currentTake ? "stop" : "record");
    $("record").lastElementChild.textContent = label;
  }
  const caption = currentTake ? currentTake.gap ? "The room connection dropped during this take." : "Recording up to 5 minutes." :
    room.room && !canRecord() && ready() ? "Waiting for room sync and samples." : "Your take captures everyone playing in the room.";
  $("record-caption").textContent = caption;
}

function startTake() {
  if (!canRecord() || busy) return;
  currentTake = new Take(performance.now());
  currentTake.room = room.room?.id;
  currentTake.created = Date.now();
  $("time").value = "00:00";
  room.events.announce();
  showTransport();
}

async function endTake() {
  if (!currentTake || busy) return;
  const take = currentTake;
  busy = true;
  take.stop = Math.min(performance.now(), take.start + maxDuration);
  room.events.announce();
  showTransport();
  if (take.room) await new Promise((resolve) => setTimeout(resolve, 220));
  const notes = take.finish(take.stop);
  try {
    if (notes.length === 0) {
      audioMessage("Play a few notes while recording to save a take.");
      return;
    }
    const duration = (take.stop - take.start) / 1000;
    const { blob, peaks } = await audio.render(notes, duration);
    const saved = {
      id: take.created + "-" + crypto.getRandomValues(new Uint32Array(1))[0],
      date: take.created, blob, peaks, seconds: duration + 1.1,
      room: take.room, gap: !!take.gap, instruments: [...new Set(notes.map((note) => note.instrument))],
    };
    storedTakes.set(saved.id, saved);
    try {
      await writeTake(saved);
      audioMessage("Take saved. Listen or download it below.", "check");
    } catch {
      saved.temporary = true;
      audioMessage("Browser storage is full or unavailable. Download this take before closing.");
    }
    showTakes();
  } catch {
    audioMessage("This take could not be rendered. Try a shorter take.");
  } finally {
    currentTake = null;
    busy = false;
    showTransport();
  }
}

function urlFor(take) {
  if (!urls.has(take.id)) urls.set(take.id, URL.createObjectURL(take.blob));
  return urls.get(take.id);
}

function showTakes() {
  const dest = $("take-list");
  dest.replaceChildren();
  $("take-count").textContent = storedTakes.size;
  if (!storedTakes.size) {
    dest.append($("empty-takes").content.cloneNode(true));
    addIcons(dest);
    return;
  }
  const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const takes = [...storedTakes.values()].sort((a, b) => b.date - a.date);
  for (const take of takes) {
    const row = document.createElement("article");
    row.className = "take";
    const title = date.format(new Date(take.date));
    const play = document.createElement("button");
    play.className = "button subtle take-play";
    play.type = "button";
    if (playing?.id === take.id) playing.button = play;
    paintPlayback(play, title, playing?.id === take.id && !playing.player.paused);
    const info = document.createElement("div");
    const heading = document.createElement("h3");
    heading.textContent = (take.room ? "Room " + take.room : "Solo take") + " · " + title;
    const summary = document.createElement("p");
    summary.textContent = take.instruments.map((id) => instruments[id].name).join(", ") +
      (take.gap ? " · Connection interrupted" : "") + (take.temporary ? " · Download to keep" : "");
    info.append(heading, summary);
    const waveform = document.createElement("div");
    waveform.className = "waveform";
    waveform.setAttribute("aria-hidden", "true");
    for (const peak of take.peaks || []) {
      const line = document.createElement("i");
      line.style.height = Math.round(10 + peak * 90) + "%";
      waveform.append(line);
    }
    const duration = document.createElement("time");
    duration.textContent = timeLabel(take.seconds);
    const download = document.createElement("a");
    download.className = "button subtle";
    download.href = urlFor(take);
    download.download = "jam-" + (take.room || "solo").toLowerCase() + "-" + new Date(take.date).toISOString().replace(/[:.]/g, "-") + ".wav";
    download.innerHTML = icon("download") + '<span>WAV</span>';
    download.setAttribute("aria-label", "Download WAV from " + title);
    const remove = document.createElement("button");
    remove.className = "button subtle delete";
    remove.innerHTML = icon("trash");
    remove.setAttribute("aria-label", "Delete take from " + title);
    remove.addEventListener("click", async () => {
      if (!confirm("Delete this saved take from this browser?")) return;
      try {
        if (!take.temporary) await deleteTake(take.id);
        if (playing?.id === take.id) stopPlayback();
        URL.revokeObjectURL(urls.get(take.id));
        urls.delete(take.id);
        storedTakes.delete(take.id);
        showTakes();
      } catch {
        audioMessage("Could not delete this take.");
      }
    });
    play.addEventListener("click", async () => {
      if (playing?.id !== take.id) {
        stopPlayback();
        const player = new Audio(urlFor(take));
        playing = { id: take.id, player, button: play, label: title };
        player.onended = () => { if (playing?.player === player) stopPlayback(); };
      }
      const { player } = playing;
      if (!player.paused) {
        player.pause();
        paintPlayback(play, title, false);
        return;
      }
      paintPlayback(play, title, true);
      try { await player.play(); }
      catch {
        if (playing?.player === player) {
          stopPlayback();
          audioMessage("This take could not be played.");
        }
      }
    });
    row.append(play, info, waveform, duration, download, remove);
    dest.append(row);
  }
}

function paintPlayback(button, label, active) {
  button.innerHTML = icon(active ? "pause" : "play");
  button.setAttribute("aria-label", (active ? "Pause take from " : "Play take from ") + label);
}

function stopPlayback() {
  if (!playing) return;
  playing.player.pause();
  paintPlayback(playing.button, playing.label, false);
  playing = null;
}

function midiMessage(event) {
  const [command, rawNote, velocity = 0] = event.data;
  const kind = command & 0xf0;
  const channel = command & 0x0f;
  const key = "midi-" + event.currentTarget.id + "-" + channel + "-" + rawNote;
  if (kind === 0x80 || (kind === 0x90 && velocity === 0)) release(key);
  else if (kind === 0x90) strike(key, instrument === "drums" && rawNote === 35 ? 36 : rawNote, velocity / 127);
}

async function connectMidi() {
  if (!navigator.requestMIDIAccess) return;
  const unlock = enable();
  try {
    midiAccess ||= await navigator.requestMIDIAccess();
    function wire() {
      const attached = new Set();
      for (const port of midiAccess.inputs.values()) {
        attached.add("midi-" + port.id + "-");
        port.onmidimessage = midiMessage;
      }
      for (const key of [...local.keys()]) {
        if (key.startsWith("midi-") && ![...attached].some((prefix) => key.startsWith(prefix))) release(key);
      }
      $("midi").setAttribute("aria-pressed", String(attached.size > 0));
      audioMessage(attached.size ? "MIDI input connected." : "Connect a MIDI keyboard or controller.");
    }
    midiAccess.onstatechange = wire;
    await unlock;
    wire();
  } catch { audioMessage("MIDI access is unavailable or was declined."); }
}

function installInput() {
  const area = $("playing-surface");
  area.addEventListener("pointerdown", (event) => {
    const button = event.target.closest("[data-note]");
    if (!button || event.button !== 0) return;
    event.preventDefault();
    area.setPointerCapture(event.pointerId);
    strike("pointer-" + event.pointerId, Number(button.dataset.note), event.pointerType === "pen" && event.pressure ? Math.max(0.15, event.pressure) : 0.77);
  });
  area.addEventListener("pointermove", (event) => {
    const key = "pointer-" + event.pointerId;
    if (instrument === "drums" || !area.hasPointerCapture(event.pointerId) || !local.has(key)) return;
    const button = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-note]");
    if (!button || Number(button.dataset.note) === local.get(key).note) return;
    release(key);
    strike(key, Number(button.dataset.note), 0.75);
  });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    area.addEventListener(type, (event) => release("pointer-" + event.pointerId));
  }
  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target.closest("input, textarea, select, [contenteditable], audio")) return;
    const note = keyCodes.get(event.key.toLowerCase());
    if (note !== undefined) {
      event.preventDefault();
      strike("key-" + event.code, note, 0.78);
    }
  });
  window.addEventListener("keyup", (event) => release("key-" + event.code));
  window.addEventListener("blur", releaseLocal);
  window.addEventListener("pagehide", releaseLocal);
  window.addEventListener("pagehide", (event) => { if (!event.persisted) urlsToRevoke(); });
}

$("enable").addEventListener("click", enable);
$("octave-down").addEventListener("click", () => setOctave(-1));
$("octave-up").addEventListener("click", () => setOctave(1));
$("create-room").addEventListener("click", () => enter(null));
$("join-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const code = roomCode($("join-code").value);
  if (!code) return roomMessage("Enter the four-letter room code.");
  enter(code);
});
$("join-code").addEventListener("input", () => { $("join-code").value = $("join-code").value.toUpperCase(); });
$("leave-room").addEventListener("click", leaveRoom);
$("copy-invite").addEventListener("click", copyInvite);
$("record").addEventListener("click", () => currentTake ? endTake() : startTake());
$("midi").addEventListener("click", connectMidi);
$("click").addEventListener("click", () => {
  click = !click;
  audio.setClick(click);
  $("click").setAttribute("aria-pressed", String(click));
});
$("tempo").addEventListener("change", async () => {
  const value = $("tempo").valueAsNumber;
  const next = Number.isFinite(value) ? Math.min(220, Math.max(40, Math.round(value))) : getTempo();
  $("tempo").value = next;
  if (next === getTempo()) return;
  if (!room.room) {
    tempo = next;
    soloOrigin = performance.now() + 150;
  } else {
    try { await room.setTempo(next); }
    catch (error) { roomMessage(error.message); $("tempo").value = getTempo(); }
  }
});

$("player-name").value = localStorage.getItem("jam.name") || "";
$("join-code").value = inviteFromPage() || "";
addIcons();
drawInstrumentChoices();
drawSurface();
showRoom();
installInput();
showTakes();
document.addEventListener("DOMContentLoaded", () => {
  const control = document.querySelector("span[data-hearth-feedback]");
  if (control) {
    control.classList.remove("floating");
    $("studio-footer").append(control);
  }
});
allTakes().then((takes) => {
  for (const take of takes) storedTakes.set(take.id, take);
  showTakes();
}).catch(() => audioMessage("Browser storage is unavailable. Takes can still be downloaded."));

setInterval(tickClick, 24);
setInterval(() => {
  if (currentTake && !busy) {
    const duration = performance.now() - currentTake.start;
    $("time").value = timeLabel(duration / 1000);
    if (duration >= maxDuration || currentTake.notes.size >= maxNotes) endTake();
  }
  for (const [id, until] of remoteLights) {
    if (until < performance.now()) {
      remoteLights.delete(id);
      labels.get(id)?.classList.remove("playing");
    }
  }
}, 140);
