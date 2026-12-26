// The guru talking (not singing). Common lines are ready-made; others come
// from the house's voice, or the device's own if that's slow or missing.

export class Talk {
  constructor(sound) { this.sound = sound; this.clips = {}; this.run = 0; }

  async clip(name) {
    this.clips[name] ||= fetch(`assets/talk/${name}.mp3`).then((r) => { if (!r.ok) throw new Error(name); return r.arrayBuffer(); })
      .then((raw) => new Promise((ok, no) => this.sound.ctx.decodeAudioData(raw, ok, no)));
    return this.clips[name];
  }

  async make(text) {
    const res = await fetch("/_api/speech", { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(6000), body: JSON.stringify({ text, voice: "Aoede", style: "in a warm, clear voice, like a kind Indian music teacher, at a natural pace" }) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = await res.arrayBuffer();
    return new Promise((ok, no) => this.sound.ctx.decodeAudioData(raw, ok, no));
  }

  // say resolves when it's been said (or stopped).
  async say(text, clip) {
    const my = ++this.run;
    this.src?.stop();
    this.sound.wake();
    let buffer = null;
    try { buffer = clip ? await this.clip(clip) : await this.make(text); } catch { /* the device's voice, then */ }
    if (my !== this.run) return;
    if (!buffer) return this.device(text, my);
    const c = this.sound.ctx, src = c.createBufferSource();
    src.buffer = buffer;
    src.connect(this.sound.out);
    this.src = src;
    await new Promise((ok) => { src.onended = ok; src.start(); setTimeout(ok, buffer.duration * 1000 + 400); });
  }

  device(text, my) {
    return new Promise((ok) => {
      if (!window.speechSynthesis) return ok();
      const u = new SpeechSynthesisUtterance(text);
      const v = speechSynthesis.getVoices();
      u.voice = v.find((x) => x.lang === "en-IN") || v.find((x) => /Samantha|Google US English/.test(x.name)) || null;
      u.rate = 0.95;
      u.onend = u.onerror = ok;
      setTimeout(ok, 1500 + text.length * 90);
      if (my === this.run) speechSynthesis.speak(u); else ok();
    });
  }

  stop() {
    this.run++;
    try { this.src?.stop(); } catch { /* ended */ }
    this.src = null;
    window.speechSynthesis?.cancel();
  }
}
