import type { Point } from "./layout";

type Bounds = Pick<DOMRectReadOnly, "left" | "top" | "width" | "height">;
const clamp = (n: number) => Math.max(0, Math.min(1, n));

// Coordinates run from 0 to 1 within the projection or its miniature preview.
export function relativePoint(area: Bounds, x: number, y: number): Point {
  return {
    x: area.width ? clamp((x - area.left) / area.width) : 0.5,
    y: area.height ? clamp((y - area.top) / area.height) : 0.5,
  };
}

// Each visible contribution has the same weight regardless of label length.
export function waveCenter(area: Bounds, words: Bounds[]): Point | undefined {
  let x = 0,
    y = 0,
    count = 0;
  for (const word of words) {
    if (
      word.width <= 0 ||
      word.height <= 0 ||
      word.left + word.width <= area.left ||
      word.top + word.height <= area.top ||
      word.left >= area.left + area.width ||
      word.top >= area.top + area.height
    )
      continue;
    const center = relativePoint(area, word.left + word.width / 2, word.top + word.height / 2);
    x += center.x;
    y += center.y;
    count++;
  }
  return count ? { x: x / count, y: y / count } : undefined;
}

// A small independent detuning keeps nearby pops distinct. Limit pan so even
// listeners sitting close to one speaker can hear the opposite side.
export function spatialSound(position?: Point, variation = Math.random()) {
  if (!position) return { pitchMultiplier: 1, pan: 0 };
  const semitones = (0.5 - clamp(position.y)) * 8 + (variation - 0.5) * 1.2;
  return { pitchMultiplier: 2 ** (semitones / 12), pan: (clamp(position.x) - 0.5) * 1.1 };
}
