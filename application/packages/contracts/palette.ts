import { contrast, original, type Theme } from "./index";

export const standardPaints = [
  "#50E0A7",
  "#FFA34D",
  "#AF8AFF",
  "#3754CD",
  "#FFDB50",
  "#FF7297",
  "#56CEFC",
  "#F48CE5",
  "#FF805E",
  "#42D8D5",
  "#8FA8FF",
];
export const sameBase = (t: Theme) =>
  (["ink", "background", "words", "highlight"] as const).every(
    (k) => t[k].toUpperCase() === original[k],
  );

function mix(a: string, b: string, t: number) {
  return (
    "#" +
    [1, 3, 5]
      .map((k) =>
        Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - t) + parseInt(b.slice(k, k + 2), 16) * t)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
      .toUpperCase()
  );
}
// The automatic mode preserves the colours of workshops created before the editor.
export function groupColors(theme: Theme): string[] {
  if (theme.groups) return theme.groups;
  if (sameBase(theme)) return standardPaints;
  const colors = [theme.highlight, theme.words, theme.ink];
  return standardPaints.map((_, i) => {
    const a = colors[i % 3]!;
    const shade = mix(a, colors[(i + 1) % 3]!, Math.floor(i / 3) * 0.21);
    return contrast(shade, theme.background) >= 4.5 ? shade : a;
  });
}
export function groupPaint(theme: Theme, fill: string) {
  const preferred = sameBase(theme) ? "#2B1533" : theme.background;
  const ink = [preferred, "#2B1533", "#FFF9F2", "#000000", "#FFFFFF"].find(
    (color) => contrast(color, fill) >= 4.5,
  )!;
  const selected =
    contrast(ink, theme.ink) >= 4.5 && !sameBase(theme)
      ? theme.ink
      : contrast(ink, "#FFF9F2") >= 4.5
        ? "#FFF9F2"
        : contrast(ink, "#2B1533") >= 4.5
          ? "#2B1533"
          : fill;
  return { fill, ink, selected };
}
export function tones(theme: Theme) {
  if (
    theme.words.toUpperCase() === original.words &&
    theme.background.toUpperCase() === original.background
  )
    return ["#EBB0FF", "#E796FF", "#F2CAFF", "#D989F4", "#F8DDFF", "#E894FF", "#DF92F9"];
  const toward =
    contrast("#FFFFFF", theme.background) > contrast("#000000", theme.background)
      ? "#FFFFFF"
      : "#000000";
  return [16, 3, 33, 0, 49, 6, 10].map((percent) => mix(theme.words, toward, percent / 100));
}
