import { scanAudio, transcribeFrames } from "./transcription.js";

self.onmessage = ({ data: { channels, rate } }) => {
  try {
    self.postMessage({ notes: transcribeFrames(scanAudio(channels, rate)) });
  } catch {
    self.postMessage({ error: "I could not hear notes in that audio file." });
  }
};
