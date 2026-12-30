import { scanAudio, transcribeFrames } from "./transcription.js";

let frames = [];
self.onmessage = ({ data: { channels, rate, offset, seconds, final, tempo } }) => {
  try {
    frames.push(...scanAudio(channels, rate, { offset, seconds }));
    if (final) {
      self.postMessage({ notes: transcribeFrames(frames, tempo) });
      frames = [];
    } else {
      self.postMessage({ more: true });
    }
  } catch {
    self.postMessage({ error: "I could not hear notes in that audio file." });
  }
};
