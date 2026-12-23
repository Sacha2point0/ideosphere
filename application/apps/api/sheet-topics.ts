import { BadRequestException, ConflictException } from "@nestjs/common";
import { z } from "zod";
import type { Activity } from "../../packages/contracts/agenda";
import { majority } from "../../packages/contracts/majority";
import { ranking, type Option } from "../../packages/contracts/poll";
import type { TopicSet, SheetTopic } from "../../packages/contracts/sheet";
import type { SessionData } from "./collect-domain";
import { available, hostRound } from "./poll";

type Row = { id: string; data: SessionData };
export const assignment = z.strictObject({
  set: z.string().max(80),
  groups: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(240),
        keys: z.array(z.string().max(100)).min(1).max(5000),
      }),
    )
    .min(1)
    .max(60),
});

function topic(data: SessionData | undefined, o: Option): SheetTopic {
  const v = data?.themes?.[o.group]?.find((v) => v.version === o.version);
  const bullet = o.idea === undefined ? undefined : v?.bullets[o.idea];
  // Old ballots may predate the collection reference. Only attach matching evidence.
  const matches =
    v &&
    v.title === (o.parent ?? o.title) &&
    (o.idea === undefined
      ? JSON.stringify(v.bullets.map((b) => b.text)) === JSON.stringify(o.bullets)
      : bullet?.text === o.title);
  const active = new Set(data?.pops.filter((p) => !p.deleted).map((p) => p.id));
  const cited = bullet && new Set(bullet.ids);
  return {
    key: [o.group, o.version, o.idea ?? "all"].join("-"),
    title: o.parent ?? o.title,
    ideas: o.idea === undefined ? o.bullets : [o.title],
    name: o.title,
    pops: matches
      ? v.sources.filter((s) => active.has(s.id) && (!cited || cited.has(s.id))).map((s) => s.text)
      : [],
  };
}
export function topicSets(root: Row, rows: Row[], a: Activity): TopicSet[] {
  const source = root.data.agenda?.plan.items.find((x) => x.id === a.source);
  const collection = (id: string) => rows.find((r) => (r.data.activityId ?? r.id) === id)?.data;
  if (source?.kind === "collect") {
    const d = collection(source.id);
    return [
      {
        id: source.id,
        label: source.title,
        items: available(d)
          .filter((o) => o.availability !== "archived")
          .map((o) => topic(d, o)),
      },
    ];
  }
  if (source?.kind !== "vote") return [];
  return (root.data.polls ?? [])
    .filter((p) => p.activity === source.id)
    .flatMap((p, i) => {
      const r = hostRound(p);
      if (r.state === "open" || !r.count || (!r.scores && !r.distributions)) return [];
      const d = collection(p.collection ?? source.source);
      const items = r.distributions
        ? majority(r.distributions)
            .map((m, j) => ({
              ...topic(d, r.options[j]!),
              rank: m.rank,
              result: r.scale![m.grade!]!,
            }))
            .sort((x, y) => x.rank - y.rank)
        : ranking(r).map(({ option, rank, score }) => ({
            ...topic(d, option),
            rank,
            result: score + " pt" + (score > 1 ? "s" : ""),
          }));
      return [{ id: p.id, label: "Tour " + (i + 1) + " · " + p.question, items }];
    })
    .reverse();
}
export function resolveSubjects(
  sets: TopicSet[],
  input: z.infer<typeof assignment> | undefined,
  n: number,
) {
  const set = sets.find((x) => x.id === input?.set);
  if (!input || !set || input.groups.length !== n)
    throw new BadRequestException("Choisissez une source et un sujet par groupe.");
  const byKey = new Map(set.items.map((t) => [t.key, t]));
  return input.groups.map((g) => {
    if (new Set(g.keys).size !== g.keys.length) throw new BadRequestException("Sujet en double.");
    return {
      title: g.title,
      topics: g.keys.map((k) => {
        const t = byKey.get(k);
        if (!t) throw new ConflictException("La sélection a changé. Vérifiez les sujets des groupes.");
        const { rank, result, ...evidence } = t;
        return evidence;
      }),
    };
  });
}
