import { membership, type Group, type Proposal } from "./groups";
import { vocabularySimilarity } from "./proximity";

type Idea = { id: string; text: string };

export function validProposals(
  proposals: Proposal[],
  active: ReadonlySet<string>,
  grouped: ReadonlyMap<string, Group>,
) {
  const claimed = new Set<string>();
  for (const { ids, anchor } of proposals) {
    if (anchor !== undefined && (!active.has(anchor) || !grouped.has(anchor))) return false;
    if (ids.length < (anchor ? 1 : 2)) return false;
    for (const id of ids) {
      if (!active.has(id) || grouped.has(id) || claimed.has(id)) return false;
      claimed.add(id);
    }
  }
  return true;
}

// The same weighted vocabulary as the projection, with a stricter threshold.
// Only close neighbours of the centre can enter a group. A chain of weak
// matches mustn't absorb an entire area of the board.
export function localProposals(ideas: Idea[], groups: Group[], context: string, includeGroups: boolean) {
  const owner = membership(groups);
  const items = ideas.filter((p) => includeGroups || !owner.has(p.id));
  const score = vocabularySimilarity(items, context);
  const minimum = 0.31;
  const edges: { a: number; b: number; weight: number }[] = [];
  for (let a = 0; a < items.length; a++) {
    if (owner.has(items[a]!.id)) continue;
    let best = minimum,
      match = -1;
    for (let b = 0; b < items.length; b++) {
      if (a === b) continue;
      const weight = score(a, b);
      if (weight > best) {
        best = weight;
        match = b;
      }
    }
    if (match >= 0) edges.push({ a, b: match, weight: best });
  }
  const result: Proposal[] = [];
  const occupied = new Map<number, { center: number; proposal: Proposal }>();
  for (const { a, b } of edges.sort((x, y) => y.weight - x.weight)) {
    if (occupied.has(a)) continue;
    const id = items[a]!.id,
      other = items[b]!.id;
    const existing = occupied.get(b);
    if (existing) {
      if (score(a, existing.center) < minimum) continue;
      existing.proposal.ids.push(id);
      occupied.set(a, existing);
      continue;
    }
    const proposal: Proposal = owner.has(other) ? { anchor: other, ids: [id] } : { ids: [other, id] };
    const pair = { center: b, proposal };
    result.push(proposal);
    occupied.set(a, pair);
    occupied.set(b, pair);
  }
  return result;
}
