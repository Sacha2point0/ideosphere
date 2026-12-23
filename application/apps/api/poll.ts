import { BadRequestException, ConflictException, ForbiddenException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Candidate, Poll, Option, Round } from "../../packages/contracts/poll";
import { displaySymbols } from "../../packages/contracts/illustrations";
import { outdated } from "../../packages/contracts/themes";
import type { SessionData } from "./collect-domain";
import type { Store } from "./store";
import type { Activity } from "../../packages/contracts/agenda";

// Store a participation list and aggregate counts, never individual allocations.
export type StoredPoll = Poll & {
  activity: string;
  visible?: boolean;
  voters: string[];
  totals: number[];
};
export function activePoll(data: SessionData) {
  const latest = data.polls?.at(-1);
  return latest && latest.activity === data.agenda?.active ? latest : undefined;
}
export function available(data?: SessionData): Candidate[] {
  if (!data) return [];
  const pops = new Map(data.pops.filter((p) => !p.deleted).map((p) => [p.id, p]));
  const groups = data.board?.groups ?? [];
  const drawings = displaySymbols(groups, data.themes ?? {});
  const active = new Map(groups.map((g) => [g.number, g]));
  const numbers = new Set([...active.keys(), ...Object.keys(data.themes ?? {}).map(Number)]);
  return [...numbers].flatMap<Candidate>((number) => {
    const theme = data.themes?.[number]?.at(-1);
    if (!theme) return [];
    const group = active.get(number);
    return [
      {
        group: number,
        availability: !group ? "archived" : outdated(theme, group, pops) ? "outdated" : undefined,
        symbol: drawings.get(number) ?? theme.symbol,
        version: theme.version,
        title: theme.title,
        bullets: theme.bullets.map((b) => b.text),
      },
    ];
  });
}
export function publicPoll({
  id,
  title,
  question,
  points,
  minutes,
  options,
  state,
  until,
}: StoredPoll): Poll {
  // An older round may have opened with a cumulative budget larger than its choices.
  return {
    id,
    title,
    question,
    points: state === "open" ? Math.min(points, options.length) : points,
    minutes,
    options,
    state,
    until,
  };
}
export function hostRound(p: StoredPoll): Round {
  return {
    ...publicPoll(p),
    count: p.voters.length,
    ...((p.visible ?? p.state === "revealed") ? { scores: p.totals } : {}),
  };
}
const ref = z.strictObject({
  availability: z.enum(["archived", "outdated"]).optional(),
  group: z.number().int().positive(),
  version: z.number().int().positive(),
  ideas: z.array(z.number().int().nonnegative()).min(1).optional(),
});
export const control = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("open"),
    revision: z.number().int().nonnegative(),
    options: z.array(ref).min(1),
    replace: z.uuid().optional(),
    budget: z.number().int().min(1).max(100).optional(),
  }),
  z.strictObject({ action: z.enum(["close", "reveal", "hide"]), id: z.uuid() }),
]);
export function startPoll(
  activity: Activity,
  available: Candidate[],
  selected: z.infer<typeof ref>[],
  budget?: number,
): StoredPoll {
  if (!available.length)
    throw new BadRequestException("Créez ou actualisez les thèmes de la collecte avant de voter.");
  const byGroup = new Map(available.map((o) => [o.group, o]));
  const options: Option[] = [];
  for (const ref of selected) {
    const candidate = byGroup.get(ref.group);
    if (!candidate || candidate.version !== ref.version || candidate.availability !== ref.availability)
      throw new ConflictException("La sélection a changé. Vérifiez les thèmes avant de lancer le vote.");
    const { availability, ...theme } = candidate;
    byGroup.delete(ref.group);
    if (!ref.ideas) {
      options.push(theme);
      continue;
    }
    const indices = new Set(ref.ideas);
    if (indices.size !== ref.ideas.length || ref.ideas.some((i) => i >= theme.bullets.length))
      throw new BadRequestException("Vérifiez les idées clés sélectionnées.");
    theme.bullets.forEach((text, idea) => {
      if (indices.has(idea))
        options.push({
          group: theme.group,
          symbol: theme.symbol,
          version: theme.version,
          parent: theme.title,
          idea,
          title: text,
          bullets: [],
        });
    });
  }
  const maximum = Math.min(options.length, activity.points);
  if (budget !== undefined && budget > maximum)
    throw new BadRequestException("Vérifiez le nombre de points du tour.");
  return {
    id: randomUUID(),
    activity: activity.id,
    title: activity.title,
    question: activity.prompt,
    points: budget ?? maximum,
    visible: false,
    minutes: activity.timer ? activity.minutes : 0,
    options,
    state: "open",
    until: activity.timer ? Date.now() + activity.minutes * 60000 : null,
    voters: [],
    totals: options.map(() => 0),
  };
}
export const ballot = z.strictObject({
  token: z.string().regex(/^[a-f0-9]{48}$/),
  id: z.uuid(),
  points: z.array(z.number().int().min(0).max(100)).optional(),
});
export async function recordVote(store: Store, code: string, body: z.infer<typeof ballot>) {
  return store.transaction(async (q) => {
    const [row] = await q<{ id: string; data: SessionData; actor: string }>(
      `SELECT s.id,s.data,p.id AS actor FROM collect_sessions s JOIN collect_participants p ON p.session_id=s.id WHERE s.code=$1 AND p.token=$2 FOR UPDATE OF s`,
      [code, body.token],
    );
    if (!row) throw new ForbiddenException("Identifiez-vous à nouveau pour cet atelier.");
    const poll = activePoll(row.data);
    if (!poll || poll.id !== body.id || poll.state !== "open")
      throw new ConflictException("Ce vote n’est plus ouvert.");
    const points = body.points;
    if (!points || poll.voters.includes(row.actor)) return { recorded: poll.voters.includes(row.actor) };
    const budget = publicPoll(poll).points;
    if (points.some((n) => n > 1))
      throw new BadRequestException("Un seul point par choix est autorisé.");
    if (points.length !== poll.options.length || points.reduce((n, p) => n + p, 0) !== budget)
      throw new BadRequestException(
        "Répartissez exactement " + budget + " point(s) entre les choix proposés.",
      );
    poll.voters.push(row.actor);
    poll.totals = poll.totals.map((n, i) => n + points[i]!);
    await q("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
      row.id,
      JSON.stringify(row.data),
    ]);
    return { recorded: true, changed: row.id };
  });
}
