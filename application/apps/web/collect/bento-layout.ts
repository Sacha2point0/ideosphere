import type { Group } from "../../../packages/contracts/groups";
import { cloudLayout, type CloudWord, type Placed } from "./word-cloud.ts";

export type Tile = {
  group: Group;
  x: number;
  y: number;
  w: number;
  h: number;
  bar: number;
  pad: number;
  capsule: boolean;
};
type Box = { x: number; y: number; w: number; h: number; font: number; squeeze: number; dot?: boolean };
export type Bento = {
  tiles: Tile[];
  looseY: number;
  looseCount: number;
  bottom: number;
  positions: Map<string, Box>;
};

// Patterns from the Collect prototype. A letter always covers one rectangle.
// Groups get stable numbers independently of the size and position of their slot.
const patterns = [
  [],
  ["A"],
  ["AAABB"],
  ["AABBB", "AACCC"],
  ["AAABB", "AAACC", "DDDCC"],
  ["AABBB", "AACCD", "EECCD"],
  ["AAABB", "AAACC", "DDECC", "DDEFF"],
  ["AABBB", "AACCD", "EECCD", "EEFFF", "GGFFF"],
  ["HBBFF", "HBBEE", "DDGEE", "DDGAA", "DDGAA", "DDCCC"],
  ["HBBFF", "IBBEE", "DDGEE", "DDGAA", "DDGAA", "DDCCC"],
  ["HBBFF", "IBBEE", "DDJEE", "DDAAG", "DDAAG", "DDCCG"],
  ["HBBFF", "IBBEE", "DDJEE", "DDAAG", "DDAAG", "DDCCK"],
];
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
type TextRow = { items: CloudWord[]; span: number };
function lines(words: CloudWord[], w: number, h: number, cap: number, gap = 0.64) {
  const total = words.reduce((sum, item) => sum + item.em + gap + 0.09, 0);
  let score = -1,
    best = { font: 0, squeeze: 1, rows: [] as TextRow[] };
  for (let k = 1; k <= Math.min(words.length, Math.max(1, Math.ceil(h / 13) + 1)); k++) {
    const rows: TextRow[] = [];
    let left = total,
      i = 0;
    for (let r = 0; r < k; r++) {
      const target = left / (k - r),
        items: CloudWord[] = [];
      let sum = 0;
      while (i < words.length - (k - r - 1)) {
        const word = words[i]!,
          size = word.em + gap + 0.09;
        if (items.length && r + 1 < k && Math.abs(sum - target) < Math.abs(sum + size - target)) break;
        items.push(word);
        sum += size;
        i++;
      }
      rows.push({ items, span: sum - gap });
      left -= sum;
    }
    const max = Math.max(...rows.map((l) => l.span));
    const font = Math.min(h / (k * 1.215 + 0.04), w / (max * 0.83), cap);
    const squeeze = Math.min(w / (font * max), 1);
    const merit = (font * squeeze ** 0.48) / (1 + 0.012 * (k - 1));
    if (merit > score) {
      score = merit;
      best = { font, squeeze, rows };
    }
    if (font === cap && squeeze === 1) break;
  }
  return best;
}
function typeset(
  words: CloudWord[],
  x: number,
  y: number,
  w: number,
  h: number,
  cap: number,
  gap = 0.64,
) {
  const { font, squeeze, rows } = lines(words, w, h, cap, gap);
  const result: Placed[] = [];
  const dots = new Set<string>();
  const pitch = font * 1.215;
  rows.forEach((row, r) => {
    let at = x + (w - row.span * font * squeeze) / 2;
    for (const [j, item] of row.items.entries()) {
      const width = (item.em + 0.09) * font * squeeze;
      if (j) dots.add(item.id);
      result.push({
        id: item.id,
        x: at + width / 2,
        y: y + h / 2 + (r - (rows.length - 1) / 2) * pitch,
        w: width,
        h: font * 1.06,
        font,
        squeeze,
      });
      at += width + gap * font * squeeze;
    }
  });
  return { result, dots, font };
}
function notes(words: CloudWord[], w: number, measure: (id: string, width: number) => number) {
  const gap = 9;
  const cols = Math.max(1, Math.floor((w + gap) / 269));
  const noteWidth = (w + gap) / cols - gap;
  let x = 0,
    y = 0,
    lineHeight = 0;
  const boxes = new Map<string, Box>();
  for (const word of words) {
    const font = Math.min(27, w / (word.em + 0.25)),
      width = word.note ? noteWidth : (word.em + 0.14) * font;
    const height = word.note ? measure(word.id, width) : font * 1.16;
    if (x && x + width > w + 0.01) {
      y += lineHeight + gap;
      x = 0;
      lineHeight = 0;
    }
    boxes.set(word.id, { x, y, w: width, h: height, font, squeeze: 1 });
    x += width + gap;
    lineHeight = Math.max(lineHeight, height);
  }
  return { height: y + lineHeight, boxes };
}
export function bentoLayout(
  groups: Group[],
  words: CloudWord[],
  stageWidth: number,
  height: number,
  phone: boolean,
  areas: string[][] | undefined,
  measure: (id: string, w: number) => number,
): Bento {
  const width = stageWidth - 4;
  const members = new Map(words.map((w) => [w.id, w]));
  const blocks = groups.map((group) => {
    const list = group.ids.map((id) => members.get(id)!);
    const detail = list.some((w) => w.note);
    return { group, list, detail, mass: list.reduce((s, w) => s + (w.note ? 40 : w.em + 0.64), 0) };
  });
  const grouped = new Set(groups.flatMap((g) => g.ids));
  const loose = words.filter((w) => !grouped.has(w.id));
  const tight = loose.length > 0 && groups.length >= 6;
  const gap = phone ? 9 : clamp(Math.min(width * 0.009, height * (tight ? 0.013 : 0.021)), 7, 18);
  const divider = loose.length ? clamp(height * 0.068, 33, 49) : 0;
  const reserve = phone
    ? Math.ceil(loose.length / 3) * 36
    : Math.ceil(loose.length / Math.max(1, Math.floor(width / 84))) * (width > 1100 ? 23 : 21);
  const fraction = clamp(
    0.25 + 0.082 * Math.min(4, groups.length) + (0.5 * grouped.size) / words.length,
    0.31,
    0.86,
  );
  const target = loose.length
    ? Math.max(0, Math.min(height * fraction, height - reserve - divider))
    : height;
  const tiles: Tile[] = [],
    positions = new Map<string, Box>();
  let y = 0,
    index = 0;
  const bands = Math.ceil(groups.length / (phone ? 1 : 11));
  for (let band = 0; band < bands; band++) {
    const take = Math.ceil((groups.length - index) / (bands - band));
    const pack = blocks.slice(index, index + take);
    index += take;
    const pattern = patterns[pack.length]!,
      rows = pattern.length,
      cols = pattern[0]!.length;
    const slots = pack.map((block, i) => {
      const letter = String.fromCharCode(65 + i);
      const row = pattern.findIndex((l) => l.includes(letter)),
        col = pattern[row]!.indexOf(letter);
      const across = pattern[row]!.split(letter).length - 1,
        down = pattern.filter((l) => l.includes(letter)).length;
      return { block, row, col, across, down, area: across * down };
    });
    for (const a of slots)
      for (const b of slots) {
        if (
          a.area > b.area &&
          (b.block.mass > a.block.mass * 1.44 ||
            (b.area === 1 && a.block.list.length === 2 && b.block.list.length > 2))
        )
          [a.block, b.block] = [b.block, a.block];
      }
    const unit = (width + gap) / cols;
    const minimum = phone ? 105 : take <= 2 ? 120 : rows <= 3 ? 80 : rows <= 4 ? 68 : tight ? 47 : 62;
    const heights = pattern.map(() => Math.max(minimum + gap, (target + gap) / bands / rows));
    const offset = (row: number) => heights.slice(0, row).reduce((a, b) => a + b, 0);
    const shapes = slots.map(({ block, row, col, across, down, area }) => {
      const w = across * unit - gap;
      const capsule = !block.detail && block.list.length === 2 && area === 1 && (take > 3 || phone);
      const pad = capsule ? w * 0.09 : clamp(w * 0.046, 10, 26);
      const initialHeight = offset(row + down) - offset(row) - gap;
      const compact = tight && !block.detail && initialHeight < 61;
      const bar = compact
        ? clamp(initialHeight * 0.4, 20, 24)
        : clamp(initialHeight * 0.26, 25, Math.min(46, Math.max(29, width * 0.032)));
      const inner = w - 2 * pad;
      const cards = block.detail ? notes(block.list, inner, measure) : null;
      const bottom = clamp(initialHeight * 0.085, compact ? 4 : 6, 20);
      let needed = initialHeight;
      if (cards) needed = cards.height + bar + bottom + 4;
      else {
        const floor = phone ? 18 : tight ? 15 : 17;
        for (let i = 0; i < 9; i++) {
          const fit = lines(block.list, inner, Math.max(1, needed - bar - bottom), 96);
          if (fit.font >= floor || fit.rows.length === block.list.length) break;
          needed += Math.max(4, (needed - bar - bottom) * 0.16);
        }
      }
      if (needed > initialHeight)
        for (let j = row; j < row + down; j++) heights[j]! += (needed - initialHeight) / down;
      return { block, row, down, x: col * unit, w, pad, bar, capsule, cards, bottom };
    });
    for (const { block, row, down, x, w, pad, bar, capsule, cards, bottom } of shapes) {
      const top = y + offset(row),
        h = offset(row + down) - offset(row) - gap;
      tiles.push({ group: block.group, x, y: top, w, h, bar, pad, capsule });
      const innerHeight = h - bar - bottom;
      if (cards) {
        for (const [id, b] of cards.boxes)
          positions.set(id, {
            ...b,
            x: b.x + x + pad,
            y: b.y + top + bar + (innerHeight - cards.height) / 2,
          });
      } else {
        const { result, dots } = typeset(
          block.list,
          x + pad,
          top + bar,
          w - pad * 2,
          innerHeight,
          clamp(width * 0.073, 42, 96),
        );
        for (const item of result)
          positions.set(item.id, {
            ...item,
            x: item.x - item.w / 2,
            y: item.y - item.h / 2,
            dot: dots.has(item.id),
          });
      }
    }
    y += offset(rows);
  }
  const looseY = y - gap + divider;
  let bottom = Math.max(height, looseY);
  if (loose.length) {
    let available = Math.max(phone ? reserve : 82, height - looseY - 4);
    let plan: Placed[] | undefined;
    if (!areas) {
      for (let i = 0; i < 8; i++) {
        const fit = typeset(
          loose,
          0,
          0,
          width - 4,
          available,
          phone ? 33 : clamp(width * 0.034, 32, 55),
          0.52,
        );
        plan = fit.result;
        if (fit.font >= (phone ? 18 : 16)) break;
        available = Math.ceil(available * 1.19);
      }
    }
    const cloud = cloudLayout(loose, width, available, phone, areas, plan);
    if (cloud) {
      for (const [id, b] of cloud.positions) positions.set(id, { ...b, y: b.y + looseY });
      bottom = Math.max(bottom, looseY + cloud.bottom);
    } else {
      const layout = notes(loose, width, measure);
      for (const [id, b] of layout.boxes) positions.set(id, { ...b, y: b.y + looseY });
      bottom = Math.max(bottom, looseY + layout.height);
    }
  }
  return { tiles, positions, looseY, looseCount: loose.length, bottom };
}
