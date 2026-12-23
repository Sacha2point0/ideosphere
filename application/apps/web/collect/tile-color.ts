import type { CSSProperties } from "react";
import { original, type Theme } from "../../../packages/contracts";
import { groupColors, groupPaint, sameBase, standardPaints } from "../../../packages/contracts/palette";
export function groupPaints(theme: Theme): CSSProperties {
  if (!theme.groups && sameBase(theme)) return {};
  const vars: Record<string, string> = {};
  groupColors(theme).forEach((fill, i) => {
    const { ink, selected } = groupPaint(theme, fill);
    vars["--bento-" + i] = fill;
    vars["--bento-text-" + i] = ink;
    vars["--bento-selected-" + i] = selected;
  });
  return vars as CSSProperties;
}
const defaultPaints = standardPaints.map((fill) => groupPaint(original, fill));
export function tileColor(number: number, capsule = false) {
  const i = (number - 1) % defaultPaints.length;
  const { fill, ink, selected } = defaultPaints[i]!;
  const fallback = capsule ? "color-mix(in srgb, " + fill + " 60%, #FFF8EE)" : fill;
  return {
    "--tile-fill": "var(--bento-" + i + ", " + fallback + ")",
    "--tile-ink": "var(--bento-text-" + i + ", " + (capsule ? "#2B1533" : ink) + ")",
    "--tile-selected": "var(--bento-selected-" + i + ", " + (capsule ? "#FFF9F2" : selected) + ")",
  } as CSSProperties;
}
