import { PopSounds } from "./sounds.js";
import type { Options } from "./arrival";

export type MotionCue = {
  kind: "move" | "group" | "cloud";
  count: number;
  x?: number;
  reduced?: boolean;
};

export function soundMovement(options: Options, cue: MotionCue) {
  if (!options.enabled || options.volume <= 0 || cue.count < 1 || document.hidden) return;
  try {
    if (PopSounds.prepare().state !== "running") return;
    // One instance of the supplied preset, regardless of the selection size.
    // Lower it by one semitone per doubling, capped at five semitones.
    const semitones = Math.min(5, Math.log2(cue.count));
    PopSounds.play(options.tone, {
      volume: options.volume / 100,
      pitchMultiplier: 2 ** (-semitones / 12),
      pan: (Math.min(1, Math.max(0, cue.x ?? 0.5)) - 0.5) * 1.1,
      delay: cue.kind === "group" && !cue.reduced ? 0.52 : 0,
    });
  } catch {
    // A missing audio output must never prevent a drop or a group.
  }
}
