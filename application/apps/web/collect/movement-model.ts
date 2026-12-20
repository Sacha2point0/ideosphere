import type { Group } from "../../../packages/contracts/groups";
import type { Pop } from "../../../packages/contracts/collect";

type Slot = { group?: number; index?: number; x?: number; y?: number };
export function boardState(
  pops: Pick<Pop, "id" | "position">[],
  groups: Group[],
  generation: number,
  onlyGroups: boolean,
) {
  const members = new Map<string, Slot>();
  for (const group of groups)
    group.ids.forEach((id, index) => members.set(id, { group: group.number, index }));
  const slots = new Map<string, Slot>(pops.map((p) => [p.id, members.get(p.id) ?? p.position ?? {}]));
  return { slots, generation, onlyGroups };
}
type State = ReturnType<typeof boardState>;
export type Change = { kind: "move" | "group" | "cloud"; focus: Set<string> };

// Keep the last pop in step with the last word, even on a large selection.
export function groupDelayMs(index: number, count: number) {
  return Math.min(index * 38, (100 * index) / Math.max(1, count - 1));
}

// Ignore fresh snapshots, text corrections, formatting and arrivals. Compare
// identities, never labels. Neighbours making space aren't part of a gesture.
export function changeOfBoard(before: State | undefined, now: State): Change | undefined {
  if (!before) return;
  const joined = new Set<string>(),
    left = new Set<string>();
  const ordered = new Set<string>(),
    moved = new Set<string>();
  for (const [id, slot] of now.slots) {
    const old = before.slots.get(id);
    if (!old) continue;
    if (slot.group !== old.group) (slot.group ? joined : left).add(id);
    else if (slot.index !== old.index) ordered.add(id);
    else if (slot.x !== old.x || slot.y !== old.y) moved.add(id);
  }
  if (joined.size) return { kind: "group", focus: joined };
  if (left.size) return { kind: "move", focus: left };
  if (before.generation !== now.generation || before.onlyGroups !== now.onlyGroups)
    return { kind: "cloud", focus: new Set() };
  if (moved.size || ordered.size) return { kind: "move", focus: moved.size ? moved : ordered };
}

export type Momentum = { vx: number; vy: number };
export type Delta = { dx: number; dy: number; sx: number; sy: number };
export function delta(a: DOMRect, b: DOMRect): Delta {
  return {
    dx: a.left + a.width / 2 - b.left - b.width / 2,
    dy: a.top + a.height / 2 - b.top - b.height / 2,
    sx: b.width ? a.width / b.width : 1,
    sy: b.height ? a.height / b.height : 1,
  };
}

// Closed form of the supplied flick's x'' = -190 x - 17 x'. Only the
// last few pixels use the spring, so a long crossing doesn't overshoot a tile.
const damping = 17 / 2;
const omega = Math.sqrt(190 - damping ** 2);
const clamp = (x: number, max: number) => Math.max(-max, Math.min(max, x));
export function landingFrames({ dx, dy, sx, sy }: Delta, n: number, momentum?: Momentum): Keyframe[] {
  const distance = Math.max(1, Math.hypot(dx, dy));
  const bow = Math.min(42, distance * 0.09) * Math.sin(n * 1.73);
  const last = Math.min(1, 23 / distance);
  const frames: Keyframe[] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24,
      u = Math.min(1, t / 0.79);
    const glide = 1 - u * u * (3 - 2 * u);
    const time = 0.56 * t;
    const decay = Math.exp(-damping * time) * (1 - t);
    const carry = (decay * Math.sin(omega * time)) / omega;
    const spring = decay * Math.cos(omega * time) + damping * carry;
    const arc = bow * 4 * glide * (1 - glide);
    const progress = glide * (1 - last) + last * spring;
    const x = dx * progress - (dy / distance) * arc + clamp(momentum?.vx ?? 0, 720) * carry;
    const y = dy * progress + (dx / distance) * arc + clamp(momentum?.vy ?? 0, 720) * carry;
    // Keep a small label compact while it crosses its neighbours. Let it
    // expand only once the gap for the larger title has opened in the tile.
    const blend = (size: number) => {
      const travel = size < 1 ? 1 - (1 - glide) ** 2.3 : glide ** 2;
      return (1 + (size - 1) * travel) * (1 - 0.42 * glide * (1 - glide));
    };
    frames.push({
      transform: "translate3d(" + x + "px," + y + "px,0) scale(" + blend(sx) + "," + blend(sy) + ")",
    });
  }
  return frames;
}
