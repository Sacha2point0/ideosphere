import { z } from "zod";

export type Link = [string, string];
export type Group = { number: number; ids: string[]; links: Link[] };
export type Board = { version: number; groups: Group[]; undo: string | null; repaired: Link[] };
export const emptyBoard: Board = { version: 0, groups: [], undo: null, repaired: [] };
export const groupName = (n: number) => "Groupe " + String(n).padStart(2, "0");
export function membership(groups: Group[]) {
  return new Map(groups.flatMap((group) => group.ids.map((id) => [id, group] as const)));
}
const id = z.uuid();
const ids = z.array(id).min(1).max(5000);
const target = z.number().int().positive();
const point = z.strictObject({ id, x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
export type Move = z.infer<typeof point>;
const positions = z.array(point).min(1).max(5000);
// With an anchor, join an existing member. Otherwise the first id is the
// centre of a new group. The browser never supplies links between old members.
const proposal = z.strictObject({ ids, anchor: id.optional() });
export type Proposal = z.infer<typeof proposal>;
const action = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("accept-groups"),
    proposals: z.array(proposal).min(1).max(5000),
    versions: z.record(id, z.number().int().positive()),
    title: z.string().max(100),
    question: z.string().max(500),
  }),
  z.strictObject({ kind: z.literal("group"), ids: ids.min(2) }),
  z.strictObject({ kind: z.literal("transfer"), ids, target, anchor: id.optional() }),
  z.strictObject({ kind: z.literal("detach"), ids, positions: positions.optional() }),
  z.strictObject({ kind: z.literal("move"), positions }),
  z.strictObject({ kind: z.literal("order"), target, ids, anchor: id, after: z.boolean() }),
  z.strictObject({ kind: z.literal("dissolve"), target }),
  z.strictObject({ kind: z.literal("link"), ids: z.tuple([id, id]) }),
  z.strictObject({ kind: z.literal("unlink"), ids: z.tuple([id, id]) }),
  z.strictObject({ kind: z.literal("undo") }),
]);
export const structureCommand = z.strictObject({
  type: z.literal("structure"),
  version: z.number().int().nonnegative(),
  action,
  confirmed: z.boolean().optional(),
  archive: z.array(z.number().int().positive()).optional(),
});
export type BoardAction = z.infer<typeof action>;
export function isLink(link: Link, a: string, b: string) {
  return (link[0] === a && link[1] === b) || (link[1] === a && link[0] === b);
}
// A bridge joins two whole components. Transferring a subset only moves that subset.
export function mergeGroups(groups: Group[], change: BoardAction) {
  if (change.kind !== "link" && change.kind !== "transfer" && change.kind !== "group") return [];
  const selected = new Set(change.ids);
  const from = groups.filter((g) => g.ids.some((id) => selected.has(id)));
  if (change.kind === "link") return from.length === 2 ? from : [];
  if (change.kind === "transfer") {
    const dest = groups.find((g) => g.number === change.target);
    const entire = from.filter((g) => g !== dest && g.ids.every((id) => selected.has(id)));
    return dest && entire.length ? [...entire, dest] : [];
  }
  return from.length >= 2 && from.some((g) => g.ids.every((id) => selected.has(id))) ? from : [];
}
