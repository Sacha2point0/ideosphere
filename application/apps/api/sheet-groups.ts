import { BadRequestException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Activity } from "../../packages/contracts/agenda";
import type { TopicSet } from "../../packages/contracts/sheet";
import { makeBook, type Book } from "./sheet";
import { resolveSubjects } from "./sheet-topics";
const index = z.number().int().min(0).max(59);
export const groupEdit = z.strictObject({
  revision: z.number().int().nonnegative(),
  change: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("remove"), index }),
    z.strictObject({ action: z.literal("restore") }),
    z.strictObject({
      action: z.literal("save"),
      index: index.optional(),
      title: z.string().trim().max(240),
      description: z.string().trim().max(2000),
      selection: z
        .strictObject({ set: z.string().max(80), keys: z.array(z.string().max(100)).max(5000) })
        .optional(),
    }),
  ]),
});
export function modifyGroup(
  a: Activity,
  b: Book,
  change: z.infer<typeof groupEdit>["change"],
  sets: TopicSet[],
) {
  const titles = Array.from({ length: a.groups }, (_, i) => a.subjects?.[i] ?? "");
  const archived = (b.archived ??= []);
  if (change.action === "remove") {
    const i = change.index;
    if (!b.groups[i] || b.groups.length === 1) throw new BadRequestException("Gardez au moins un groupe.");
    archived.push({ group: b.groups.splice(i, 1)[0]!, title: titles.splice(i, 1)[0]! });
    // Numeric slots changed. Invalidate old QR links and pending writes before reusing a slot.
    b.linkId = randomUUID();
    b.run = randomUUID();
    b.members = {};
  } else {
    const i = change.action === "save" ? change.index : undefined;
    if (i === undefined && b.groups.length >= 60) throw new BadRequestException("Maximum de 60 groupes.");
    if (change.action === "restore") {
      const last = archived.pop();
      if (!last) throw new BadRequestException("Aucun groupe à rétablir.");
      b.groups.push(last.group);
      titles.push(last.title);
    } else {
      const g = i === undefined ? makeBook({ ...a, groups: 1 }).groups[0]! : b.groups[i];
      if (!g) throw new BadRequestException("Groupe introuvable.");
      if (change.selection) {
        const { set, keys } = change.selection;
        g.topics = keys.length
          ? resolveSubjects(sets, { set, groups: [{ title: change.title, keys }] }, 1)[0]!.topics
          : [];
        g.set = set;
      }
      g.description = change.description;
      titles[i ?? b.groups.length] = change.title;
      if (i === undefined) b.groups.push(g);
    }
  }
  a.groups = b.groups.length;
  a.subjects = titles;
}

// Preserve history and pending suggestions by field name, including removed groups.
export function changeTemplate(b: Book, prev: Activity, next: Activity) {
  if (JSON.stringify(prev.fields) === JSON.stringify(next.fields)) return;
  for (const g of [...b.groups, ...(b.archived ?? []).map((x) => x.group)]) {
    const pool = g.fields.map((field, i) => ({
      name: prev.fields[i]!,
      field,
      suggestions: g.suggestions.filter((p) => p.field === i),
    }));
    pool.push(...(g.retired ?? []));
    const empty = makeBook({ ...next, groups: 1 }).groups[0]!;
    g.suggestions = [];
    g.fields = next.fields.map((name, i) => {
      const j = pool.findIndex((x) => x.name === name);
      if (j < 0) return empty.fields[i]!;
      const old = pool.splice(j, 1)[0]!;
      g.suggestions.push(...old.suggestions.map((p) => ({ ...p, field: i })));
      return old.field;
    });
    g.retired = pool.filter((x) => x.field.version || x.suggestions.length);
  }
  b.linkId = randomUUID();
  b.run = randomUUID();
  b.members = {};
}
