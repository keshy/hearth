import { keys, load, save } from "../lib/data.js";
import { staff } from "./draw.js";
import { Mic } from "./pitch.js";
import { ragaById } from "./theory.js";
import { DEFAULT_TEMPO, LIMIT_NOTES, LIMIT_SECONDS, MIN_NOTE, MAX_NOTE, readPitch, swaraFor, transcribeFrames, westernName, writtenNotes } from "./transcription.js";

export function transcribe(app) {
  const { main, player, sound } = app;
  const prefix = `transcription-${player.id}-`;
  const defaultSa = Number.isInteger(player.sa) && player.sa >= MIN_NOTE && player.sa <= MAX_NOTE ? player.sa : 60;
  let tune = null, active = true, recording = null, timeout, worker, loading = false, saving = false;
  let preview = [], playTimer, playID = 0;

  main.onclick = null;
  main.innerHTML = `<div class="page transcription">
    <section class="card stack">
      <h2>Transcribe a tune</h2>
      <p>Hum or play one melody into the microphone, or choose an audio clip up to 3 minutes. Audio stays in your browser. Save the edited notes to keep them on Hearth.</p>
      <div class="row capture">
        <button data-record>Record melody</button>
        <label>Audio file<input data-audio type="file" accept="audio/*,.m4a,.wav,.mp3,.ogg"></label>
        <label class="saved-tunes">Saved tunes<select data-saved><option value="">Choose a tune</option></select></label>
      </div>
      <p class="muted" data-capture role="status"></p>
      <p class="muted" role="status" data-library-status></p>
    </section>
    <section class="card stack" data-editor hidden>
      <div class="row tune-fields">
        <label>Tune name<input data-title maxlength="80" autocomplete="off" placeholder="Name this tune" required></label>
        <label>Sa (tonic)<select data-sa></select></label>
        <label>Tempo (BPM)<input data-tempo type="number" min="40" max="240" step="1" required></label>
      </div>
      <div class="row tune-actions"><button data-play class="quiet">Play notes</button><button data-save>Save tune</button><span class="muted" data-edit-status role="status"></span></div>
      <details class="tune-score" open><summary>Western sheet music</summary><div data-sheet></div></details>
      <p class="muted">Edit each pitch or its length in beats. Sa sets the Carnatic swaras. Dots mark lower octaves and primes mark higher octaves.</p>
      <div class="note-scroll"><table class="transcribed-notes">
        <thead><tr><th scope="col">Note</th><th scope="col">Western pitch</th><th scope="col">Carnatic swara</th><th scope="col">Beats</th><th scope="col">Edit</th></tr></thead>
        <tbody data-notes></tbody>
      </table></div>
      <button class="quiet" data-add>Add note</button>
      <datalist id="transcription-pitches"></datalist>
    </section></div>`;

  const $ = (selector) => main.querySelector(selector);
  const tab = $(".transcription"), record = $("[data-record]"), file = $("[data-audio]"), saved = $("[data-saved]");
  const editor = $("[data-editor]"), title = $("[data-title]"), sa = $("[data-sa]"), tempo = $("[data-tempo]");
  const captureStatus = $("[data-capture]"), editStatus = $("[data-edit-status]"), libraryStatus = $("[data-library-status]");
  const score = $("[data-sheet]"), rows = $("[data-notes]"), play = $("[data-play]"), saveTune = $("[data-save]");
  const allPitches = Array.from({ length: MAX_NOTE - MIN_NOTE + 1 }, (_, i) => MIN_NOTE + i);
  sa.append(...allPitches.map((midi) => new Option(westernName(midi), midi)));
  const datalist = $("#transcription-pitches");
  datalist.append(new Option("", "Rest"), ...allPitches.map((midi) => new Option("", westernName(midi))));

  async function refreshSaved(selected = "") {
    libraryStatus.textContent = "Loading saved tunes…";
    try {
      const names = (await keys()).filter((key) => key.startsWith(prefix));
      const tunes = await Promise.all(names.map(async (key) => ({ key, tune: await load(key) })));
      if (!active) return;
      tunes.sort((a, b) => (b.tune?.updated || 0) - (a.tune?.updated || 0));
      const options = tunes.filter((item) => item.tune?.title).map((item) => new Option(item.tune.title, item.key));
      saved.replaceChildren(new Option(options.length ? "Choose a tune" : "No saved tunes yet", ""), ...options);
      saved.value = selected;
      libraryStatus.textContent = "";
    } catch {
      if (active) libraryStatus.textContent = "Saved tunes are unavailable right now.";
    }
  }

  function drawScore() {
    if (!tune || !score.parentNode.open) return;
    score.innerHTML = tune.notes.length ? staff(ragaById("shankarabharanam"), writtenNotes(tune.notes), {
      sa: 60, bar: 4, plain: true, ties: true, script: "none", letters: true, cancelAccidentals: true, across: Math.min(910, tab.clientWidth - 42),
    }) : "";
  }

  function swaras() {
    for (const [i, cell] of [...rows.querySelectorAll("[data-swara]")].entries()) cell.textContent = swaraFor(tune.notes[i].midi, tune.sa);
  }

  function drawNotes() {
    rows.innerHTML = tune.notes.map((note, i) => `<tr data-i="${i}">
      <th scope="row">${i + 1}${note.review ? '<small>Check pitch</small>' : ""}</th>
      <td><input data-pitch list="transcription-pitches" aria-label="Pitch for note ${i + 1}" value="${westernName(note.midi)}" required></td>
      <td data-swara></td>
      <td><input data-beats type="number" min="0.25" max="512" step="0.25" aria-label="Beats for note ${i + 1}" value="${note.beats}" required></td>
      <td><button class="quiet" data-audition aria-label="Play note ${i + 1}" ${note.midi === null ? "disabled" : ""}>Play</button>
      <button class="quiet" data-insert aria-label="Insert a note after note ${i + 1}">Insert</button>
      <button class="quiet" data-remove aria-label="Remove note ${i + 1}">Remove</button></td></tr>`).join("");
    swaras();
    drawScore();
    saveTune.disabled = saving || !tune.notes.some((note) => note.midi !== null);
    play.disabled = !tune.notes.some((note) => note.midi !== null);
  }

  function openTune(next) {
    stopPlaying();
    tune = next;
    title.value = next.title;
    sa.value = next.sa;
    tempo.value = next.tempo;
    editor.hidden = false;
    editStatus.textContent = "";
    drawNotes();
  }

  function heard(notes, name = "") {
    if (!notes.length) {
      captureStatus.textContent = "I couldn’t find a clear melody. Try a closer recording or a clip with one instrument or voice.";
      return;
    }
    if (notes.length > LIMIT_NOTES) {
      captureStatus.textContent = "That clip has too many note changes for one tune. Try a shorter section.";
      return;
    }
    saved.value = "";
    openTune({ title: name.slice(0, 80), sa: defaultSa, tempo: DEFAULT_TEMPO, notes });
    captureStatus.textContent = "Review the detected pitches and lengths, then save your tune.";
    title.focus();
  }

  function captureControls() {
    record.textContent = recording ? "Stop recording" : "Record melody";
    record.disabled = loading;
    file.disabled = loading || !!recording;
    saved.disabled = loading || !!recording;
  }

  function finishRecording(review) {
    if (!recording) return;
    const rec = recording;
    recording = null;
    clearTimeout(timeout);
    rec.mic.onFrame = null;
    rec.mic.close();
    captureControls();
    if (review) heard(transcribeFrames(rec.frames));
  }

  record.onclick = async () => {
    if (recording) return finishRecording(true);
    stopPlaying();
    sound.stopAll();
    let rec;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone unavailable");
      rec = { mic: new Mic(sound.wake()), frames: [] };
      recording = rec;
      rec.mic.onFrame = (frame) => rec.frames.push(frame);
      captureStatus.textContent = "Waiting for the microphone…";
      captureControls();
      await rec.mic.open();
      if (!active || recording !== rec) return rec.mic.close();
      captureStatus.textContent = "Listening. Stop recording when you finish the tune.";
      timeout = setTimeout(() => finishRecording(true), LIMIT_SECONDS * 1000);
    } catch {
      if (!active || (rec && recording !== rec)) return;
      finishRecording(false);
      captureStatus.textContent = "I couldn’t open the microphone. Check microphone permissions or choose an audio file.";
    }
  };

  file.onchange = async () => {
    const clip = file.files?.[0];
    file.value = "";
    if (!clip) return;
    stopPlaying();
    loading = true;
    captureControls();
    captureStatus.textContent = "Listening to the audio file…";
    try {
      if (clip.size > 32 * 1024 * 1024) throw new Error("Choose an audio file under 32 MB.");
      const audio = await sound.wake().decodeAudioData(await clip.arrayBuffer());
      if (!active) return;
      if (audio.duration > LIMIT_SECONDS) throw new Error("Choose an audio clip up to 3 minutes long.");
      const channels = Array.from({ length: Math.min(2, audio.numberOfChannels) }, (_, i) => audio.getChannelData(i).slice());
      worker = new Worker(new URL("./transcribe-worker.js", import.meta.url), { type: "module" });
      await new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.notes);
        worker.onerror = () => reject(new Error("I could not analyze that audio file."));
        worker.postMessage({ channels, rate: audio.sampleRate }, channels.map((channel) => channel.buffer));
      }).then((notes) => { if (active) heard(notes, clip.name.replace(/\.[^.]+$/, "")); });
    } catch (error) {
      if (active) captureStatus.textContent = error.name === "EncodingError" ? "That audio format couldn’t be opened. Try a WAV or MP3 file." : error.message || "That audio file couldn’t be opened.";
    } finally {
      worker?.terminate();
      worker = null;
      loading = false;
      if (active) captureControls();
    }
  };

  function stopPlaying() {
    playID++;
    clearTimeout(playTimer);
    for (const node of preview) { try { node.stop(); } catch { /* already ended */ } }
    preview = [];
    play.textContent = "Play notes";
  }

  async function playNotes(notes, all = false) {
    const wasPlaying = play.textContent === "Stop playback";
    stopPlaying();
    if ((all && wasPlaying) || recording) return;
    const id = playID;
    const seconds = 60 / tune.tempo;
    try {
      const ctx = sound.wake(), piano = await sound.load("piano");
      if (!active || id !== playID || recording) return;
      let at = ctx.currentTime + 0.08;
      for (const { midi, beats } of notes) {
        const length = seconds * beats;
        if (midi !== null) preview.push(sound.strike(piano, "piano", midi, at, length, sound.dry));
        at += length;
      }
      if (all) play.textContent = "Stop playback";
      playTimer = setTimeout(() => { preview = []; play.textContent = "Play notes"; }, (at - ctx.currentTime + 0.75) * 1000);
    } catch {
      if (active && id === playID) editStatus.textContent = "The piano preview is unavailable right now.";
    }
  }

  editor.onchange = (event) => {
    const field = event.target;
    if (field === sa) {
      tune.sa = Number(sa.value);
      swaras();
    } else if (field === tempo) {
      if (!tempo.reportValidity()) return;
      tune.tempo = Number(tempo.value);
    } else if (field.matches("[data-pitch], [data-beats]")) {
      const row = field.closest("tr"), note = tune.notes[Number(row.dataset.i)];
      if (field.matches("[data-pitch]")) {
        const midi = readPitch(field.value);
        field.setCustomValidity(midi === undefined ? "Enter a pitch such as C4 or F#4, or enter Rest." : "");
        if (!field.reportValidity()) return;
        note.midi = midi;
        note.review = false;
        field.value = westernName(midi);
        row.querySelector("small")?.remove();
        row.querySelector("[data-swara]").textContent = swaraFor(midi, tune.sa);
        row.querySelector("[data-audition]").disabled = midi === null;
        saveTune.disabled = saving || !tune.notes.some((n) => n.midi !== null);
        play.disabled = !tune.notes.some((n) => n.midi !== null);
      } else {
        if (!field.reportValidity()) return;
        note.beats = Number(field.value);
      }
      drawScore();
    }
    stopPlaying();
    editStatus.textContent = "";
  };

  editor.onclick = (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const row = button.closest("tr");
    const i = row ? Number(row.dataset.i) : tune.notes.length - 1;
    if (button.matches("[data-play]")) return playNotes(tune.notes, true);
    if (button.matches("[data-audition]")) return playNotes([tune.notes[i]]);
    if (button.matches("[data-save]")) return keepTune();
    stopPlaying();
    if (button.matches("[data-remove]")) tune.notes.splice(i, 1);
    else if (tune.notes.length < LIMIT_NOTES) tune.notes.splice(i + 1, 0, { midi: tune.notes[i]?.midi ?? tune.sa, beats: 1 });
    else { editStatus.textContent = "This tune has reached its note limit."; return; }
    editStatus.textContent = "";
    drawNotes();
    rows.querySelector(`tr[data-i="${Math.min(i + 1, tune.notes.length - 1)}"] [data-pitch]`)?.focus();
  };

  async function keepTune() {
    if (saving || !title.reportValidity() || !tempo.reportValidity()) return;
    for (const field of rows.querySelectorAll("input")) if (!field.reportValidity()) return;
    if (!title.value.trim()) { editStatus.textContent = "Give this tune a name before saving."; title.focus(); return; }
    const current = tune;
    current.title = title.value.trim();
    const key = (current.key ??= `${prefix}${crypto.randomUUID().slice(0, 18)}`);
    const { title: name, notes, sa: tonic, tempo: bpm } = current;
    saving = true;
    saveTune.disabled = true;
    editStatus.textContent = "Saving…";
    try {
      await save(key, { title: name, notes, sa: tonic, tempo: bpm, updated: Date.now() });
      if (!active) return;
      if (tune === current) editStatus.textContent = "Tune saved.";
      await refreshSaved(tune === current ? key : "");
    } catch {
      if (active && tune === current) editStatus.textContent = "I couldn’t save this tune. Your edits are still here.";
    } finally {
      saving = false;
      if (active && tune) saveTune.disabled = !tune.notes.some((note) => note.midi !== null);
    }
  }

  saved.onchange = async () => {
    const key = saved.value;
    if (!key) return;
    try {
      const entry = await load(key);
      if (!active || saved.value !== key) return;
      const notes = Array.isArray(entry?.notes) ? entry.notes.filter((n) => n && (n.midi === null || allPitches.includes(n.midi)) && Number.isFinite(n.beats) && n.beats >= 0.25 && n.beats <= 512).slice(0, LIMIT_NOTES) : [];
      if (!notes?.length) throw new Error("Empty tune");
      openTune({ key, title: String(entry.title).slice(0, 80), sa: allPitches.includes(entry.sa) ? entry.sa : defaultSa,
        tempo: Number.isInteger(entry.tempo) && entry.tempo >= 40 && entry.tempo <= 240 ? entry.tempo : DEFAULT_TEMPO, notes });
      captureStatus.textContent = "";
    } catch {
      if (active) libraryStatus.textContent = "I couldn’t open this saved tune.";
    }
  };

  score.parentNode.ontoggle = drawScore;
  app.resize = drawScore;
  app.pause = () => { if (recording) finishRecording(true); stopPlaying(); };
  app.stop = () => {
    active = false;
    finishRecording(false);
    worker?.terminate();
    stopPlaying();
    app.pause = app.resize = null;
  };
  refreshSaved();
}
