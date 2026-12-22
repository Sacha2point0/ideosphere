export const audioTypes = {
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  webm: "audio/webm",
  ogg: "audio/ogg",
};
export const audioLimit = 25_000_000;
export type AudioPop = { keyword: string; text: string; sources: string[]; verified: boolean };
export type AudioPreview = { pops: AudioPop[] };
export type Transcript = { ticket: string; transcript: string };

// A transport chunk is not an independently playable media segment.
export const audioPartSize = 512 * 1024;
export type AudioStage =
  "queued" | "transcribing" | "extracting" | "failed" | "empty" | "unverified" | "settings";
export function inProgress(stage?: AudioStage | null) {
  return stage === "queued" || stage === "transcribing" || stage === "extracting";
}
export type MobileRecording = {
  processing?: AudioStage | null;
  paused?:boolean;
  id: string;
  author: string;
  received: number;
  seconds: number;
  size: number;
  format: "webm" | "mp4";
};
