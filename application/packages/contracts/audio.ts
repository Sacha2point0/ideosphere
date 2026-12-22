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
