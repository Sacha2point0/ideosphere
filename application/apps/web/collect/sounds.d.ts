export declare const PopSounds: {
  presets: string[];
  prepare(): AudioContext;
  stop(): void;
  label(name: string): string;
  play(
    name: string,
    options: { volume: number; pitchMultiplier?: number; pan?: number; delay?: number },
  ): void;
};
