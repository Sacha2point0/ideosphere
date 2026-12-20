import { PopSounds } from "./sounds.js";
import type { Options } from "./arrival";

export type MotionCue = {
  kind: "move" | "group" | "cloud";
  count: number;
  speed?: number;
  from?: number;
  to?: number;
  reduced?: boolean;
};

// A single mono voice per gesture. Synthesising at 24 kHz keeps the work
// bounded even for a whole room's contributions, on a 96 kHz output too.
export const sampleRate = 24000;
const tau = Math.PI * 2;
const clamp = (x: number) => Math.min(1, Math.max(0, x));

export function score({ kind, count, speed = 600, reduced }: MotionCue) {
  const size = clamp(Math.log2(Math.max(count, 1)) / 7);
  const energy = clamp(speed / 1700);
  const flight =
    kind === "group"
      ? reduced
        ? 0.14
        : 0.52
      : kind === "cloud" && !reduced
        ? 0.36 + size * 0.38
        : 0.125 + size * 0.29;
  return {
    flight,
    length: flight + (kind === "group" ? 0.31 : 0.075),
    voices: Math.min(7, Math.max(0, Math.floor(count))),
    pitch: 392 * 2 ** (-size + (energy - 0.35) * 0.3),
    energy,
  };
}

export function renderMotion(cue: MotionCue) {
  const { flight, length, voices, pitch, energy } = score(cue);
  if (!voices) return new Float32Array(0);
  const samples = new Float32Array(Math.ceil(sampleRate * length));
  // Filtered air crosses the same register as the little wooden transients.
  let low = 0,
    high = 0;
  const air = (0.25 + 0.1 * energy) * (1 + voices * 0.06);
  const frames = Math.round(flight * sampleRate);
  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    const pass = Math.sin(Math.PI * t);
    const cutoff = (pitch / sampleRate) * (4 + 16 * pass + 4 * energy);
    low += (Math.random() * 2 - 1 - low) * cutoff;
    high += (low - high) * (cutoff * 0.4);
    samples[i] = (low - high) * pass * pass * air;
  }
  function note(start: number, hz: number, level: number, duration: number) {
    const offset = Math.round(start * sampleRate);
    const n = Math.min(samples.length - offset, Math.round(sampleRate * duration));
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const phase = tau * hz * (t + 0.0026 * (1 - Math.exp(-t * 95)));
      const envelope = Math.min(t / 0.004, 1) * (1 - i / n) ** 4;
      samples[i + offset]! += (Math.sin(phase) + 0.14 * Math.sin(2.01 * phase)) * level * envelope;
    }
  }
  const intervals = [0, 7, 4, 12, 9, 16, 19];
  for (let i = 0; i < voices; i++) {
    const at = flight * (0.09 + (0.73 * i) / Math.max(1, voices - 1));
    note(at, pitch * 2 ** (intervals[i]! / 12), 0.3 / voices ** 0.36, Math.min(0.13, flight * 0.62));
  }
  if (cue.kind === "group") {
    // A soft open fifth resolves precisely when the words land in the tile.
    note(flight, 293.66, 0.27, 0.295);
    note(flight + 0.047, 440, 0.22, 0.25);
  }
  return samples;
}

export function soundMovement(options: Options, cue: MotionCue) {
  if (!options.enabled || options.volume <= 0 || !cue.count || document.hidden) return;
  try {
    if (PopSounds.prepare().state !== "running") return;
    const pan = (x = 0.5) => (clamp(x) - 0.5) * 1.1;
    PopSounds.movement(renderMotion(cue), sampleRate, options.volume / 100, pan(cue.from), pan(cue.to));
  } catch {
    // A missing audio output must never prevent a drop or a group.
  }
}
