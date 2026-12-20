import { PopSounds } from "./sounds.js";
import type { Options } from "./arrival";
import { groupDelayMs, type Change } from "./movement-model.ts";

export type MotionCue = {
  kind: Change["kind"];
  count: number;
  x?: number;
  reduced?: boolean;
};

// One hit per word up to five. Beyond that, each doubling adds about 2½ hits.
function density(count: number) {
  return count <= 5 ? count : Math.min(16, 5 + Math.round(2.5 * Math.log2(count / 5)));
}

export function soundMovement(options: Options, cue: MotionCue) {
  if (!options.enabled || options.volume <= 0 || cue.count < 1 || document.hidden) return;
  try {
    if (PopSounds.prepare().state !== "running") return;
    const hits = density(cue.count);
    const spanMs = (hits - 1) * (25 + 65 / Math.sqrt(hits));
    // A group lands late in its 640 ms flight. Other gestures start on contact.
    const landingMs =
      cue.kind === "group" && !cue.reduced ? 520 + groupDelayMs(cue.count - 1, cue.count) : 0;
    const startMs = Math.max(0, landingMs - spanMs);
    const pan = (Math.min(1, Math.max(0, cue.x ?? 0.5)) - 0.5) * 1.1;
    const volume = options.volume / 100 / Math.sqrt(1 + 0.12 * (hits - 1));
    const range = Math.min(2.4, (hits - 1) * 0.55);
    for (let i = 0; i < hits; i++) {
      const progress = i / Math.max(1, hits - 1);
      // The reference's gently accelerating rhythm, played with the selected preset.
      PopSounds.play(options.tone, {
        volume,
        pan,
        pitchMultiplier: 2 ** (((progress - 0.5) * range) / 12),
        delay: (startMs + spanMs * progress ** 0.92) / 1000,
      });
    }
  } catch {
    // A missing audio output must never prevent a drop or a group.
  }
}
