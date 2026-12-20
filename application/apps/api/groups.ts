import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Pop } from "../../packages/contracts/collect";
import { validProposals } from "../../packages/contracts/group-proposals";
import {
  isLink,
  mergeGroups,
  membership,
  type Group,
  type Link,
  type Board,
  type BoardAction,
} from "../../packages/contracts/groups";

type History = {
  label: string;
  groups: Group[];
  positions: Record<string, Pop["position"] | null>;
  repaired: Link[];
};
export type StoredBoard = { version: number; serial: number; groups: Group[]; history: History[] };
export function blankBoard(): StoredBoard {
  return { version: 0, serial: 0, groups: [], history: [] };
}
export function hostBoard(board = blankBoard()): Board {
  const last = board.history.at(-1);
  return {
    version: board.version,
    groups: board.groups,
    undo: last?.label ?? null,
    repaired: last?.repaired ?? [],
  };
}

function requireValid(value: unknown): asserts value {
  if (!value) throw new BadRequestException("Vérifiez les pops et la destination de cette action.");
}
function components(ids: string[], links: Link[]) {
  const adj = new Map(ids.map((id) => [id, [] as string[]]));
  for (const [a, b] of links) {
    adj.get(a)!.push(b);
    adj.get(b)!.push(a);
  }
  const seen = new Set<string>();
  const result: Group[] = [];
  for (const start of ids) {
    if (seen.has(start)) continue;
    const pending = [start],
      part = new Set<string>(pending);
    seen.add(start);
    for (const id of pending)
      for (const other of adj.get(id)!)
        if (!seen.has(other)) {
          pending.push(other);
          part.add(other);
          seen.add(other);
        }
    result.push({
      number: 0,
      ids: ids.filter((id) => part.has(id)),
      links: links.filter(([a]) => part.has(a)),
    });
  }
  return result;
}

// Removing members is different from explicitly cutting a link. Preserve the
// surviving component with exactly one new edge per disconnected branch.
function extract(groups: Group[], removed: Set<string>, repaired: Link[]) {
  return groups.flatMap((group) => {
    const ids = group.ids.filter((id) => !removed.has(id));
    if (ids.length === group.ids.length) return [group];
    if (ids.length < 2) return [];
    const links = group.links.filter(([a, b]) => !removed.has(a) && !removed.has(b));
    for (const part of components(ids, links).slice(1)) {
      const bridge: Link = [ids[0]!, part.ids[0]!];
      links.push(bridge);
      repaired.push(bridge);
    }
    return [{ ...group, ids, links }];
  });
}

export function forgetMember(board: StoredBoard, id: string) {
  const removed = new Set([id]);
  board.groups = extract(board.groups, removed, []);
  for (const before of board.history) {
    before.groups = extract(before.groups, removed, []);
    before.repaired = before.repaired.filter((edge) => !edge.includes(id));
    delete before.positions[id];
  }
  board.version++;
}

export function changeBoard(
  board: StoredBoard,
  pops: Pop[],
  version: number,
  action: BoardAction,
  confirmed = false,
) {
  if (board.version !== version)
    throw new ConflictException("La disposition a changé. Vérifiez la sélection et réessayez.");
  const active = new Map(pops.filter((p) => !p.deleted).map((p) => [p.id, p]));
  if (action.kind === "undo") {
    const last = board.history.pop();
    if (!last) throw new ConflictException("Aucune modification à annuler.");
    board.groups = last.groups;
    for (const [id, position] of Object.entries(last.positions)) {
      const item = active.get(id);
      if (item) item.position = position ?? undefined;
    }
    board.version++;
    return;
  }
  const current = board.groups;
  const owner = membership(current);
  const ids =
    "ids" in action ? action.ids : action.kind === "move" ? action.positions.map((p) => p.id) : [];
  const selected = new Set(ids);
  requireValid(selected.size === ids.length && ids.every((id) => active.has(id)));
  if (mergeGroups(current, action).length && !confirmed)
    throw new ConflictException("Confirmez la fusion des groupes.");
  let serial = board.serial;
  let groups = structuredClone(current);
  const target = "target" in action ? groups.find((g) => g.number === action.target) : undefined;
  if ("target" in action) requireValid(target);
  const labels = {
    "accept-groups": "les suggestions validées",
    move: "le déplacement",
    group: "le regroupement",
    transfer: "le transfert",
    detach: "le détachement",
    dissolve: "la dissolution",
    order: "le changement d’ordre",
    link: "la liaison",
    unlink: "la suppression du lien",
  };
  const before: History = { label: labels[action.kind], groups: current, positions: {}, repaired: [] };
  function create(members: string[]) {
    const anchor = members[0]!;
    groups.push({ number: ++serial, ids: members, links: members.slice(1).map((id) => [anchor, id]) });
  }
  switch (action.kind) {
    case "accept-groups": {
      requireValid(validProposals(action.proposals, new Set(active.keys()), owner));
      const versions = action.versions;
      const reviewed = action.proposals.flatMap((p) => (p.anchor ? [...p.ids, p.anchor] : p.ids));
      if (
        reviewed.some((id) => !versions[id]) ||
        Object.entries(versions).some(([id, version]) => active.get(id)?.version !== version)
      )
        throw new ConflictException("Une idée a changé. Relancez les suggestions.");
      const destinations = membership(groups);
      for (const { ids, anchor } of action.proposals) {
        if (!anchor) create(ids);
        else {
          const group = destinations.get(anchor)!;
          for (const id of ids) {
            group.ids.push(id);
            group.links.push([anchor, id]);
          }
        }
      }
      break;
    }
    case "group": {
      if (current.some((g) => g.ids.length === ids.length && g.ids.every((id) => selected.has(id))))
        return;
      groups = extract(groups, selected, before.repaired);
      create(ids);
      break;
    }
    case "transfer": {
      requireValid(target);
      const anchor = action.anchor ?? target.ids[0]!;
      requireValid(target.ids.includes(anchor));
      const incoming = ids.filter((id) => !target.ids.includes(id));
      if (!incoming.length) return;
      groups = extract(groups, new Set(incoming), before.repaired);
      for (const id of incoming) {
        target.ids.push(id);
        target.links.push([anchor, id]);
      }
      break;
    }
    case "detach":
      groups = extract(groups, selected, before.repaired);
      break;
    case "move":
      requireValid(ids.every((id) => !owner.has(id)));
      break;
    case "order": {
      requireValid(
        target && ids.every((id) => target.ids.includes(id)) && target.ids.includes(action.anchor),
      );
      if (selected.has(action.anchor)) return;
      const rest = target.ids.filter((id) => !selected.has(id));
      rest.splice(
        rest.indexOf(action.anchor) + Number(action.after),
        0,
        ...target.ids.filter((id) => selected.has(id)),
      );
      if (rest.every((id, i) => id === target.ids[i])) return;
      target.ids = rest;
      break;
    }
    case "dissolve":
      groups = groups.filter((g) => g !== target);
      break;
    case "link": {
      const [a, b] = action.ids;
      const first = groups.find((g) => g.ids.includes(a)),
        second = groups.find((g) => g.ids.includes(b));
      const kept = first ?? second;
      if (!kept) {
        create([a, b]);
        break;
      }
      if (first && second && first !== second) {
        kept.ids.push(...second.ids);
        kept.links.push(...second.links);
        groups = groups.filter((g) => g !== second);
      } else if (!first || !second) kept.ids.push(!first ? a : b);
      if (kept.links.some((link) => isLink(link, a, b))) return;
      kept.links.push([a, b]);
      break;
    }
    case "unlink": {
      const [a, b] = action.ids;
      const source = groups.find((g) => g.links.some((edge) => isLink(edge, a, b)));
      requireValid(source);
      const pieces = components(
        source.ids,
        source.links.filter((edge) => !isLink(edge, a, b)),
      ).filter((c) => c.ids.length > 1);
      pieces.forEach((g, i) => (g.number = i ? ++serial : source.number));
      groups.splice(groups.indexOf(source), 1, ...pieces);
      break;
    }
  }
  if ("positions" in action && action.positions) {
    const moves = action.positions;
    requireValid(
      new Set(moves.map((p) => p.id)).size === moves.length && moves.every((p) => selected.has(p.id)),
    );
    for (const { id, x, y } of moves) {
      const item = active.get(id)!;
      before.positions[id] = item.position ?? null;
      item.position = { x, y };
    }
  }
  board.history.push(before);
  if (board.history.length > 30) board.history.shift();
  board.serial = serial;
  board.groups = groups;
  board.version++;
}
