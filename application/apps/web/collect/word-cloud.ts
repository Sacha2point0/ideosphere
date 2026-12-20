import type { Pop } from "../../../packages/contracts/collect";
import { proximityLayout } from "./proximity-layout.ts";

export type CloudWord = Pick<Pop, "id" | "position"> & {
  ordinal: number;
  em: number;
  note?: { w: number; h: number };
};
type Block = {
  id: string;
  w: number;
  h: number;
  font: number;
  squeeze: number;
  // The padded box participates in collisions. The button occupies only w × h.
  bw: number;
  bh: number;
  tx: number;
  ty: number;
  bias: number;
};
export type Placed = Pick<Block, "id" | "w" | "h" | "font" | "squeeze"> & { x: number; y: number };
type Bounds = { left: number; right: number; top: number; bottom: number };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));

// Reproduce the composition of Collect v0.4. The number assigned on arrival
// is stable across edits and removals. A repeated keyword never gets a weight.
function variation(ordinal: number, channel: number) {
  const value = Math.sin(ordinal * 127.1 + channel * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}
export function toneIndex(ordinal: number) {
  return Math.floor(variation(ordinal, 42) * 7);
}

// Scan horizontal gaps closest to each word's target. In the initial cloud
// the two edges curve inwards towards the top and bottom of the projection.
function pack(items: Block[], width: number, height: number, round: boolean, step: number) {
  const placed: Placed[] = [];
  const rows: Bounds[] = [];
  for (const item of items) {
    if (item.bw > width || item.bh > height) return null;
    const hw = item.bw / 2,
      hh = item.bh / 2;
    let best = Infinity,
      bx = 0,
      by = 0;
    function scan(y: number) {
      if (y < hh - 0.001 || y > height - hh + 0.001) return;
      const dy = (y - item.ty) * item.bias,
        dy2 = dy * dy;
      if (dy2 >= best) return;
      const v = Math.min(1, ((Math.abs(y - height / 2) + hh) * 2) / height);
      const inset = round
        ? (width / 2) * (1 - Math.pow(Math.max(0, 1 - Math.pow(v, 2.38)), 0.34)) * 0.89
        : 0;
      const limit = width - inset - hw;
      let start = inset + hw;
      if (start > limit) return;
      function gap(end: number) {
        if (end < start) return;
        const x = clamp(item.tx, start, end),
          dx = x - item.tx,
          score = dx * dx + dy2;
        if (score < best) {
          best = score;
          bx = x;
          by = y;
        }
      }
      for (const box of rows) {
        if (box.right <= start - hw || box.bottom <= y - hh + 0.001 || box.top >= y + hh - 0.001)
          continue;
        if (box.left > limit + hw) break;
        gap(box.left - hw);
        start = Math.max(start, box.right + hw);
        if (start > limit) return;
      }
      gap(limit);
    }
    scan(clamp(item.ty, hh, height - hh));
    if (best > 0.01) {
      for (let y = hh; y <= height - hh; y += step) scan(y);
      scan(height - hh);
      if (best === Infinity)
        for (const box of rows) {
          scan(box.bottom + hh);
          scan(box.top - hh);
        }
    }
    if (best === Infinity) return null;
    const entry = { left: bx - hw, right: bx + hw, top: by - hh, bottom: by + hh };
    let i = 0;
    while (i < rows.length && rows[i]!.left < entry.left) i++;
    rows.splice(i, 0, entry);
    placed.push({ ...item, x: bx, y: by });
  }
  return placed;
}

function compose(words: CloudWord[], width: number, height: number, phone: boolean) {
  const specs = words.map(({ ordinal: n, id, em }) => {
    const size = 0.74 + 0.52 * variation(n, 9) + 0.055 * variation(n, 67);
    const squeeze = 0.91 + 0.105 * variation(n, 44);
    const angle = variation(n, 12) * Math.PI * 2;
    const radius = Math.sqrt(variation(n, 13)) * (1.16 - 0.5 * size);
    return {
      id,
      n,
      em,
      size,
      squeeze,
      tx: width * (0.5 + 0.47 * radius * Math.cos(angle)),
      ty: height * (0.5 + 0.48 * radius * Math.sin(angle)),
    };
  });
  const total = specs.reduce((sum, a) => sum + (a.em * a.squeeze * a.size + 0.49) * (a.size + 0.24), 0);
  const max = Math.min(
    phone ? 34 : Math.max(32, Math.min(width * 0.051, height * 0.17)),
    Math.sqrt((width * height * (phone ? 0.72 : 0.686)) / total),
  );
  const bias = clamp(width / height, 0.7, 1.95);
  for (let pass = 0; pass < 15; pass++) {
    const base = max * 0.964 ** pass;
    const items = specs
      .map(({ id, n, em, size, squeeze, tx, ty }) => {
        const font = Math.min(base * size, (width - 14) / Math.max(1, em * 0.77));
        const scale = Math.min(squeeze, (width - 11) / (em * font));
        const w = em * font * scale + 0.095 * font,
          h = 1.02 * font;
        return {
          id,
          font,
          w,
          h,
          squeeze: scale,
          bw: w + base * (0.32 + 0.24 * variation(n, 4)),
          bh: h + base * (0.16 + 0.2 * variation(n, 14)),
          tx,
          ty,
          bias,
          priority: w ** 0.68 * font ** 0.8 * (0.91 + 0.14 * variation(n, 8)),
        };
      })
      .sort((a, b) => b.priority - a.priority);
    const result = pack(items, width, height, !phone && words.length >= 8, Math.max(2, base * 0.12));
    if (result) return result;
  }
  return null;
}

// Honour existing drag coordinates, expressed as fractions of the movable
// range of each button. The rest of the cloud yields only where necessary.
function respectMoves(words: CloudWord[], plan: Placed[], width: number, height: number) {
  const moved = new Map(words.filter((w) => w.position).map((w) => [w.id, w.position!]));
  if (!moved.size) return plan;
  const ordered = plan
    .slice()
    .sort((a, b) => Number(moved.has(b.id)) - Number(moved.has(a.id)) || b.w * b.h - a.w * a.h);
  for (const scale of [1, 0.963, 0.923, 0.87, 0.82, 0.77, 0.71]) {
    const batch = ordered.map((item) => {
      const position = moved.get(item.id),
        w = item.w * scale,
        h = item.h * scale;
      const gap = Math.min(5, item.font * 0.145) * scale;
      return {
        ...item,
        w,
        h,
        font: item.font * scale,
        bw: w + gap,
        bh: h + gap * 0.56,
        bias: 1.04,
        tx: position ? 6 + position.x * (width - w - 12) + w / 2 : item.x,
        ty: position ? 6 + position.y * (height - h - 12) + h / 2 : item.y,
      };
    });
    const result = pack(batch, width, height, false, Math.max(2, Math.min(5, height / 160)));
    if (result) return result;
  }
  return plan;
}

// Keep the initial type sizes and target coordinates when reading a few
// contributions. Reserve the actual rendered space for the open sentences.
function fitNotes(words: CloudWord[], plan: Placed[], width: number, height: number) {
  const byId = new Map(words.map((word) => [word.id, word]));
  const blocks = plan
    .map((item) => {
      const { note, position } = byId.get(item.id)!;
      const { w, h } = note ?? item;
      return {
        ...item,
        w,
        h,
        tx: position ? 6 + position.x * (width - w - 12) + w / 2 : item.x,
        ty: item.y,
        bw: w + (note ? 8 : Math.min(7, item.font * 0.24)),
        bh: h + (note ? 8 : Math.min(6, item.font * 0.17)),
        priority: (position ? 1e8 : note ? 1e6 : 0) + w * h,
        bias: 1.04,
      };
    })
    .sort((a, b) => b.priority - a.priority);
  const area = blocks.reduce((sum, b) => sum + b.bw * b.bh, 0);
  let bottom = Math.max(height, Math.ceil(area / (width * 0.81)), ...blocks.map((b) => b.bh));
  for (let pass = 0; pass < 8; pass++) {
    for (const block of blocks) {
      const position = byId.get(block.id)!.position;
      block.ty = position
        ? 6 + position.y * (bottom - block.h - 12) + block.h / 2
        : (block.y * bottom) / height;
    }
    const items = pack(blocks, width, bottom, false, clamp(bottom / 260, 3, 8));
    if (items) return { bottom, items };
    bottom += Math.max(50, Math.round(bottom * 0.13));
  }
  return null;
}

export function cloudLayout(
  words: CloudWord[],
  stageWidth: number,
  stageHeight: number,
  phone: boolean,
  areas?: string[][],
  basePlan?: Placed[],
) {
  const width = stageWidth - 4;
  if (width < 32 || stageHeight <= 0 || !words.length) return null;
  let height = basePlan
    ? stageHeight
    : phone
      ? Math.max(stageHeight, Math.ceil(words.length / 3.15) * 37)
      : Math.max(
          stageHeight,
          stageHeight < 385 ? Math.ceil(words.length / 8) * 35 : 0,
          Math.ceil((words.length * 1840) / width),
        );
  const near = areas && proximityLayout(words, areas, width, height, phone);
  if (near) height = near.height;
  const plan = near ? near.plan : (basePlan ?? compose(words, width, height, phone));
  if (!plan || plan.length !== words.length) return null;
  const moved = respectMoves(words, plan, width, height);
  const result = words.some((w) => w.note)
    ? fitNotes(words, moved, width, height)
    : { items: moved, bottom: height };
  if (!result) return null;
  return {
    bottom: result.bottom,
    positions: new Map(
      result.items.map(({ id, x, y, w, h, font, squeeze }) => [
        id,
        { x: x - w / 2, y: y - h / 2, w, h, font, squeeze },
      ]),
    ),
  };
}

export function measureWords(words: (Pop & { ordinal: number })[], nodes: HTMLElement[]) {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return null;
  const style = getComputedStyle(nodes[0]!);
  context.font = style.fontWeight + " 100px " + style.fontFamily;
  context.letterSpacing = ".6px";
  return words.map(({ ordinal, id, keyword, position, detail }, i) => {
    const m = context.measureText(keyword.toUpperCase());
    const em =
      (Math.max(m.width, m.actualBoundingBoxRight) + Math.max(0, m.actualBoundingBoxLeft)) / 100;
    // A repeated snapshot may arrive during a flight. A transformed card's
    // visual bounds are transient, its computed layout dimensions are stable.
    const box = detail ? getComputedStyle(nodes[i]!) : undefined;
    const note = box
      ? { w: Math.ceil(parseFloat(box.width)), h: Math.ceil(parseFloat(box.height)) }
      : undefined;
    return { ordinal, id, position, em, note };
  });
}
