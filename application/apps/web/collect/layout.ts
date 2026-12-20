import type { Pop } from "../../../packages/contracts/collect";
export type Point = { x: number; y: number };
type Rect = Point & { w: number; h: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
function fits(r: Rect, others: Rect[]) {
  return others.every(
    (b) => r.x + r.w + 9 <= b.x || b.x + b.w + 9 <= r.x || r.y + r.h + 8 <= b.y || b.y + b.h + 8 <= r.y,
  );
}
// A deterministic sequence spreads unranked ideas in two dimensions. If the
// projection fills up, use a measured, scrollable flow instead of hiding a pop.
export function arrange(items: { pop: Pop; w: number; h: number }[], width: number, height: number) {
  const boxes: Rect[] = [];
  const positions = new Map<string, Rect>();
  const ordered = items
    .map((item, index) => ({ ...item, index }))
    .sort((a, b) => Number(!!b.pop.position) - Number(!!a.pop.position));
  let bottom = height;
  for (const { pop, w, h, index } of ordered) {
    if (h > height - 12 || w > width - 12) return null;
    const u =
      pop.position?.x ?? (index === 0 ? 0.5 : ((0.51 + index * 0.75487766624) % 1) * 0.92 + 0.04);
    const v =
      pop.position?.y ?? (index === 0 ? 0.46 : ((0.45 + index * 0.56984029099) % 1) * 0.88 + 0.06);
    const targetX = u * (width - w - 12) + 6,
      targetY = v * (height - h - 12) + 6;
    let rect: Rect | undefined;
    for (let n = 0; n < 115; n++) {
      const angle = n * 2.39996323;
      const distance = Math.sqrt(n) * Math.max(14, Math.min(width, height) * 0.062);
      const candidate = {
        w,
        h,
        x: clamp(targetX + Math.cos(angle) * distance, 6, width - w - 6),
        y: clamp(targetY + Math.sin(angle) * distance, 6, height - h - 6),
      };
      if (fits(candidate, boxes)) {
        rect = candidate;
        break;
      }
    }
    if (!rect) {
      // A spiral can miss a narrow gap. Try the remaining horizontal bands.
      let best = Infinity;
      for (const y of [6, ...boxes.map((b) => b.y + b.h + 9)]) {
        if (y + h > height - 6) continue;
        const row = boxes.filter((b) => b.y + b.h + 8 > y && b.y < y + h + 8).sort((a, b) => a.x - b.x);
        let start = 6;
        for (let i = 0; i <= row.length; i++) {
          const end = row[i] ? row[i]!.x - 10 : width - 6;
          if (end - start >= w) {
            const x = clamp(targetX, start, end - w),
              distance = Math.hypot(x - targetX, y - targetY);
            if (distance < best) {
              best = distance;
              rect = { x, y, w, h };
            }
          }
          if (row[i]) start = row[i]!.x + row[i]!.w + 10;
        }
      }
      if (!rect) return null;
    }
    bottom = Math.max(bottom, rect.y + rect.h + 6);
    boxes.push(rect);
    positions.set(pop.id, rect);
  }
  return { positions, bottom };
}
export function flow(items: { pop: Pop; w: number; h: number }[], width: number, height: number) {
  const positions = new Map<string, Rect>();
  let x = 6,
    y = 8,
    largest = 0;
  const row: Rect[] = [];
  function finish() {
    if (!row.length) return;
    const shift = Math.max(0, (width - (x - 15) - 6) / 2);
    for (const rect of row) rect.x += shift;
    row.length = 0;
  }
  for (const { pop, w, h } of items) {
    if (x > 6 && x + w > width - 6) {
      finish();
      x = 6;
      y += largest + 15;
      largest = 0;
    }
    const rect = { x, y, w, h };
    row.push(rect);
    positions.set(pop.id, rect);
    x += w + 15;
    largest = Math.max(h, largest);
  }
  finish();
  return { positions, bottom: Math.max(height, y + largest + 12) };
}
export function inside(p: Point, path: Point[]) {
  let contained = false;
  for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
    const a = path[i]!,
      b = path[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      contained = !contained;
  }
  return contained;
}
