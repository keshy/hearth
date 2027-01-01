const pitchNames = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
export const noteName = (note) => pitchNames[note % 12] + (Math.floor(note / 12) - 1);

export const pads = [
  [36, "Kick", "a"], [38, "Snare", "s"], [42, "Closed hat", "d"], [46, "Open hat", "f"],
  [45, "Low tom", "g"], [50, "High tom", "h"], [49, "Crash", "j"], [39, "Clap", "k"],
];

export const instruments = {
  piano: { name: "Grand piano", detail: "Kawai concert grand", icon: "piano", roots: [36, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96], level: 0.85, release: 0.23 },
  harp: { name: "Concert harp", detail: "Plucked nylon strings", icon: "harp", roots: [38, 41, 45, 52, 55, 59, 62, 65, 69, 72, 76, 79, 83, 86, 89, 93, 95], level: 0.78, release: 0.32 },
  marimba: { name: "Marimba", detail: "Mallets on wooden bars", icon: "marimba", roots: [48, 55, 59, 65, 72, 79, 83, 89, 96], level: 0.81, release: 0.14 },
  drums: { name: "Acoustic drums", detail: "Eight percussion pads", icon: "drums", roots: pads.map(([note]) => note), level: 0.93, release: 0 },
};
export const hasInstrument = (id) => Object.hasOwn(instruments, id);
export const validNote = (id, note) => Number.isInteger(note) && (id === "drums" ? instruments.drums.roots.includes(note) : note >= 36 && note <= 95);

function filenames(id, root) {
  const base = '/samples/' + id + '-' + root;
  return id === "piano" ? [base + "-v1.mp3", base + "-v3.mp3"] : [base + ".mp3"];
}

function makeBus(context, destination = context.destination) {
  const input = context.createGain();
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -16;
  compressor.knee.value = 12;
  compressor.ratio.value = 5;
  compressor.attack.value = 0.004;
  compressor.release.value = 0.16;
  input.gain.value = 0.52;
  input.connect(compressor).connect(destination);
  return input;
}

// Remove recording pre-roll while keeping a few milliseconds of the attack.
function prepare(buffer) {
  const frames = Math.min(buffer.length, Math.floor(buffer.sampleRate * 0.3));
  const mono = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(mono[i]));
  const threshold = Math.max(0.002, peak * 0.024);
  let frame = 0;
  while (frame < frames && Math.abs(mono[frame]) < threshold) frame++;
  return { buffer, offset: frame < frames ? Math.max(0, frame / buffer.sampleRate - 0.004) : 0 };
}

export class StudioAudio {
  pending = new Map();
  banks = new Map();

  async open() {
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      this.context = new Audio({ latencyHint: "interactive" });
      this.bus = makeBus(this.context);
      this.clickGain = this.context.createGain();
      this.clickGain.gain.value = 0;
      this.clickGain.connect(this.bus);
    }
    await this.context.resume();
  }

  load(id) {
    if (this.banks.has(id)) return Promise.resolve();
    if (this.pending.has(id)) return this.pending.get(id);
    const task = Promise.all(instruments[id].roots.map(async (root) => {
      const layers = await Promise.all(filenames(id, root).map(async (url) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error("Instrument samples could not load.");
        return prepare(await this.context.decodeAudioData(await response.arrayBuffer()));
      }));
      return { root, layers };
    })).then((bank) => { this.banks.set(id, bank); }).finally(() => this.pending.delete(id));
    this.pending.set(id, task);
    return task;
  }

  start(event, time) {
    return startVoice(this.context, this.bus, this.banks.get(event.instrument), event, time);
  }

  setClick(enabled) {
    if (this.clickGain) this.clickGain.gain.setValueAtTime(enabled ? 1 : 0, this.context.currentTime);
  }

  click(time, accent) {
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.frequency.value = accent ? 1350 : 950;
    envelope.gain.setValueAtTime(0, time);
    envelope.gain.linearRampToValueAtTime(accent ? 0.2 : 0.13, time + 0.002);
    envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.052);
    oscillator.connect(envelope).connect(this.clickGain);
    oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); };
    oscillator.start(time);
    oscillator.stop(time + 0.055);
  }

  async render(notes, duration) {
    const rate = 44100;
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const context = new Offline(2, Math.ceil((duration + 1.1) * rate), rate);
    const tail = context.createGain();
    tail.connect(context.destination);
    const bus = makeBus(context, tail);
    tail.gain.setValueAtTime(1, duration + 0.76);
    tail.gain.linearRampToValueAtTime(0, duration + 1.08);
    for (const note of notes) {
      const voice = startVoice(context, bus, this.banks.get(note.instrument), note, note.start);
      voice?.release(note.end);
    }
    return wave(await context.startRendering());
  }
}

function startVoice(context, bus, bank, event, time) {
  if (!bank) return null;
  const { instrument, note, velocity } = event;
  const spec = instruments[instrument];
  const nearest = bank.reduce((best, sample) => Math.abs(sample.root - note) < Math.abs(best.root - note) ? sample : best);
  const source = context.createBufferSource();
  const envelope = context.createGain();
  const sample = nearest.layers[velocity < 0.54 || nearest.layers.length === 1 ? 0 : 1];
  source.buffer = sample.buffer;
  source.playbackRate.value = 2 ** ((note - nearest.root) / 12);
  const level = spec.level * velocity ** 0.75;
  envelope.gain.setValueAtTime(level, time);
  source.connect(envelope).connect(bus);
  let ended = false;
  source.onended = () => { ended = true; source.disconnect(); envelope.disconnect(); };
  source.start(time, sample.offset);
  function finish(at, fade) {
    if (ended) return;
    const releaseAt = Math.max(time + 0.005, at);
    envelope.gain.cancelScheduledValues(releaseAt);
    envelope.gain.setValueAtTime(level, releaseAt);
    envelope.gain.linearRampToValueAtTime(0, releaseAt + fade);
    source.stop(releaseAt + fade);
  }
  return {
    release: (at) => { if (spec.release) finish(at, spec.release); },
    silence: (at) => finish(at, 0.045),
  };
}

function wave(buffer) {
  const data = new ArrayBuffer(44 + buffer.length * 4);
  const view = new DataView(data);
  function tag(offset, text) {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  }
  tag(0, "RIFF"); view.setUint32(4, data.byteLength - 8, true);
  tag(8, "WAVE"); tag(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, data.byteLength - 44, true);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  const peaks = Array(40).fill(0);
  function pcm(value) { return Math.round(Math.max(-1, Math.min(1, value)) * (value < 0 ? 32768 : 32767)); }
  for (let i = 0, offset = 44; i < buffer.length; i++, offset += 4) {
    view.setInt16(offset, pcm(left[i]), true);
    view.setInt16(offset + 2, pcm(right[i]), true);
    const bin = Math.floor(i * peaks.length / buffer.length);
    peaks[bin] = Math.max(peaks[bin], Math.abs(left[i]), Math.abs(right[i]));
  }
  return { blob: new Blob([data], { type: "audio/wav" }), peaks: peaks.map((peak) => Math.min(1, Math.sqrt(peak))) };
}
