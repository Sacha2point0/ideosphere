// Bundle the local recording when supplied. No request or fallback sound if absent.
const clips = import.meta.glob<string>("./confetti-samba.{wav,mp3,m4a}", {
  eager: true,
  query: "?url",
  import: "default",
});
const source = Object.values(clips)[0];
let audio: HTMLAudioElement | undefined;
let gain = 0;

export function confettiVolume(enabled: boolean, volume: number) {
  gain = enabled ? Math.max(0, Math.min(1, volume / 100)) : 0;
  if (!audio) return;
  if (!gain) audio.pause();
  audio.volume = gain;
}

export function celebrate() {
  if (!source || !gain) return;
  audio ??= new Audio(source);
  audio.volume = gain;
  audio.currentTime = 0;
  void audio.play().catch(() => {
    // A second launch can interrupt the first play request.
  });
}
