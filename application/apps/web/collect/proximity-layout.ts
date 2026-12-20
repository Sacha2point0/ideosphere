import type { CloudWord, Placed } from "./word-cloud";

type Area = { words: CloudWord[]; mass: number; seed: number };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

// Fit an ordered sequence in the available rectangle. Successive lines
// alternate direction so a close pair stays adjacent across a line break.
function fit(area: Area, width: number, height: number, cap: number, x0: number, y0: number) {
  const { words, seed } = area;
  const sizes = words.map((word, i) =>
    words.length > 2 && i === Math.floor(words.length / 2)
      ? 1.13
      : 0.96 + 0.055 * Math.cos(1.7 * word.ordinal),
  );
  const units = words.map((word, i) => (word.em + 0.1) * sizes[i]!);
  const gap = 0.46;
  const total = units.reduce((s, n) => s + n + gap, 0);
  let best = 0;
  let plan: Placed[] = [];
  for (let rows = 1; rows <= Math.min(words.length, Math.ceil(height / 13)); rows++) {
    let left = total,
      i = 0;
    const lines = [];
    for (let r = 0; r < rows; r++) {
      const target = (left / (rows - r)) * (1 + 0.075 * Math.sin(seed * 6.79 + r * 0.75));
      const line: number[] = [];
      let sum = 0;
      while (i < words.length - (rows - r - 1)) {
        const size = units[i]! + gap;
        if (line.length && r < rows - 1 && Math.abs(sum - target) < Math.abs(sum + size - target)) break;
        line.push(i++);
        sum += size;
      }
      left -= sum;
      lines.push({ line, total: sum - gap, h: Math.max(...line.map((j) => sizes[j]!)) * 1.04 + 0.15 });
    }
    const max = Math.max(...lines.map((l) => l.total)),
      length = lines.reduce((s, l) => s + l.h, 0);
    const base = Math.min((width - 4) / (max * 0.79), height / length, cap);
    const penalty = lines.reduce((s, l) => s + (1 - l.total / max) ** 2, 0) / rows;
    const merit = base * (1 - 0.09 * penalty);
    if (merit <= best) continue;
    best = merit;
    const squeeze = Math.min((width - 4) / (base * max), 0.97);
    plan = [];
    let y = y0 + (height - base * length) * (0.5 + 0.21 * Math.cos(seed * 3.1));
    lines.forEach(({ line, total, h }, r) => {
      let x = x0 + (width - total * base * squeeze) * (0.5 + 0.19 * Math.sin(seed * 2.7 + r * 1.9));
      for (const j of r % 2 ? line.reverse() : line) {
        const font = base * sizes[j]!,
          w = units[j]! * base * squeeze;
        plan.push({
          id: words[j]!.id,
          x: x + w / 2,
          y: y + (h * base) / 2,
          font,
          w,
          h: font * 1.02,
          squeeze,
        });
        x += w + gap * base * squeeze;
      }
      y += h * base;
    });
  }
  return plan;
}

export function proximityLayout(
  words: CloudWord[],
  areas: string[][],
  width: number,
  height: number,
  phone: boolean,
) {
  const byId = new Map(words.map((w) => [w.id, w]));
  const parts: Area[] = [];
  function area(ids: string[]) {
    const list: CloudWord[] = [];
    for (const id of ids) {
      const item = byId.get(id);
      if (item) {
        list.push(item);
        byId.delete(id);
      }
    }
    if (!list.length) return;
    const mass = list.reduce((s, word) => s + 0.52 + word.em, 0) ** 0.76;
    parts.push({ words: list, mass, seed: parts.length + 1 });
  }
  areas.forEach(area);
  // New contributions stay independent until the facilitator refreshes.
  for (const id of byId.keys()) area([id]);
  const narrow = phone || height > width * 1.6;
  const floor = phone ? 17 : clamp(width * 0.013, 13, 16);
  let count = narrow
    ? parts.length
    : Math.min(
        parts.length,
        Math.max(1, Math.round(Math.sqrt(((parts.length * height) / width) * 1.2))),
      );
  parts.sort((a, b) => b.mass - a.mass);
  // Narrow rectangles can make long labels illegible. Add rows before
  // shrinking further, allowing a vertical scroll for unusually dense boards.
  for (;;) {
    const result = spread(parts, count, width, height, phone, narrow, words.length);
    if (result.plan.length === words.length && result.plan.every((p) => p.font >= floor)) return result;
    if (count === parts.length) return result;
    count = Math.min(parts.length, Math.ceil(count * 1.35));
    height = Math.max(height, count * 70);
  }
}

function spread(
  parts: Area[],
  count: number,
  width: number,
  height: number,
  phone: boolean,
  narrow: boolean,
  size: number,
) {
  const bands = Array.from({ length: count }, () => ({ parts: [] as Area[], mass: 0 }));
  for (const part of parts) {
    const row = bands.reduce((a, b) => (a.mass <= b.mass ? a : b));
    row.parts.push(part);
    row.mass += part.mass;
  }
  const cap = phone ? 34 : clamp(width * (size < 25 ? 0.051 : 0.033), 31, 80);
  const gutterY = narrow ? 25 : clamp(height * 0.064, 14, 55);
  const total = bands.reduce((s, row) => s + row.mass ** 0.68, 0);
  let y = 0;
  const plan: Placed[] = [];
  for (const row of bands) {
    const gap = Math.min(
      clamp(width * (row.parts.length > 4 ? 0.026 : 0.038), 14, 78),
      width / (3 * row.parts.length),
    );
    const space = width - gap * (row.parts.length - 1);
    const available = Math.max(1, height - (count - 1) * gutterY);
    const bandHeight = available * (0.25 / count + (0.75 * row.mass ** 0.68) / total);
    const h = narrow
      ? Math.max(bandHeight, 42, Math.ceil(row.parts[0]!.words.length / 2.5) * 34)
      : Math.max(40, bandHeight);
    let x = 0;
    for (const part of row.parts) {
      const w = space * (0.16 / row.parts.length + (0.84 * part.mass) / row.mass);
      plan.push(...fit(part, w, h, cap, x, y));
      x += w + gap;
    }
    y += h + gutterY;
  }
  return { plan, height: Math.max(height, Math.round(y - gutterY)) };
}
