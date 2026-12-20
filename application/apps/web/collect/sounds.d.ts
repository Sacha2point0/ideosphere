export declare const PopSounds: {
  presets: string[];
  prepare(): AudioContext;
  stop(): void;
  movement(samples: Float32Array, rate: number, volume: number, from: number, to: number): void;
  label(name: string): string;
  play(name: string, options: { volume: number; pitchMultiplier?: number; pan?: number }): void;
};
