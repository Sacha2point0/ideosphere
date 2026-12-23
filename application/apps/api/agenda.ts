import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from "@nestjs/common";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { activePoll, available, control, hostRound, startPoll } from "./poll";
import type { Voting } from "../../packages/contracts/poll";
import { activity, issue, type AgendaState, type Plan } from "../../packages/contracts/agenda";
import { initialSession, apply, workshopContext, type SessionData } from "./collect-domain";
import { Store } from "./store";
import { LiveHub } from "./live";

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => !s.includes("\0"));
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const item = z
  .strictObject({
    id: key,
    kind: z.enum(["collect", "ice", "sheet", "vote"]),
    title: text(100),
    minutes: z.number().int().min(1).max(240),
    prompt: text(500),
    context: text(3000),
    timer: z.boolean(),
    text: z.boolean(),
    audio: z.enum(["later", "live", "off"]),
    game: text(120),
    method: z.enum(["points", "mentions"]),
    points: z.number().int().min(1).max(100),
    scale: text(1200),
    source: z.union([key, z.literal("")]),
    groups: z.number().int().min(1).max(60),
    fields: z.array(text(240)).min(1).max(50),
  })
  .refine((a) => a.text || a.audio !== "off");
const version = z.number().int().nonnegative();
const update = z.strictObject({
  revision: version,
  plan: z
    .strictObject({
      title: text(100).refine((s) => !!s.trim()),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      context: text(3000),
      theme: text(120),
      items: z.array(item).max(100),
    })
    .refine((p) => new Set(p.items.map((a) => a.id)).size === p.items.length),
});
const launch = z.strictObject({ revision: version, activity: key, replace: z.uuid().optional() });
type Row = {
  recordings?: boolean;
  id: string;
  code: string;
  charter_id: string;
  data: SessionData;
  revision: number;
};
function protectedData(data: SessionData) {
  return !!(
    data.pops.length ||
    data.inbox?.length ||
    data.board?.groups.length ||
    Object.keys(data.themes ?? {}).length ||
    data.status === "open"
  );
}
function original(root: Row): Plan {
  const d = root.data;
  const first = {
    ...activity("collect", root.id),
    title: d.title,
    prompt: d.question,
    minutes: d.minutes || 10,
    timer: d.minutes > 0,
  };
  return {
    title: d.title,
    start: "09:00",
    theme: d.charterName,
    context: workshopContext(d).context,
    items: [first],
  };
}
function state(root: Row, rows: Row[], shared?: string): AgendaState {
  const agenda = root.data.agenda;
  const active = agenda ? agenda.active : root.id;
  const isShared = (r: Row) => shared === root.id && active === (r.data.activityId ?? r.id);
  const { background, ink, highlight } = root.data.theme;
  return {
    revision: agenda?.revision ?? 0,
    colors: { background, ink, highlight },
    plan: { ...(agenda?.plan ?? original(root)), theme: root.data.charterName },
    active,
    pollActivities: [...new Set(root.data.polls?.map((p) => p.activity))],
    voting: activePoll(root.data)?.state === "open" ? active : undefined,
    sessions: rows.map((r) => ({
      id: r.id,
      activity: r.data.activityId ?? r.id,
      shared: isShared(r),
      status: r.data.status,
      protected: protectedData(r.data) || !!r.recordings || isShared(r),
      count: r.data.pops.filter((p) => !p.deleted).length + (r.data.inbox?.length ?? 0),
    })),
  };
}
async function group(query: Store["query"], id: string, lock = false) {
  const rows = await query<Row>(
    `SELECT id,code,charter_id,data,revision,
 EXISTS(SELECT 1 FROM mobile_recordings m WHERE m.session=collect_sessions.id AND m.state IN ('ready','uploading') AND m.received>now()-interval '24 hours') AS recordings FROM collect_sessions
 WHERE id=$1::uuid OR data->>'parentId'=($1::uuid)::text ORDER BY id${lock ? " FOR UPDATE" : ""}`,
    [id],
  );
  const root = rows.find((r) => r.id === id && !r.data.parentId);
  if (!root) throw new NotFoundException("Atelier introuvable.");
  return { root, rows };
}
function verify(root: Row, revision: number) {
  if ((root.data.agenda?.revision ?? 0) !== revision)
    throw new ConflictException(
      "Le déroulé a changé dans une autre fenêtre. Rechargez-le avant de continuer.",
    );
}
const operator = { id: "host", name: "Facilitateur" };
@Controller("api/workshops/:id/agenda")
export class AgendaController {
  constructor(
    private store: Store,
    private live: LiveHub,
  ) {}
  @Get()
  async read(@Param("id", ParseUUIDPipe) id: string) {
    const { root, rows } = await group(this.store.query.bind(this.store), id);
    return state(root, rows, this.live.sharedWorkshop?.id);
  }
  @Post("remove")
  async remove(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const confirmation = z
      .strictObject({ confirm: z.literal(true), title: text(100), shared: z.boolean() })
      .safeParse(body);
    if (!confirmation.success) throw new BadRequestException("Confirmez la suppression de l’atelier.");
    const removed = await this.store.transaction(async (q) => {
      const { root, rows } = await group(q, id, true);
      if (
        (root.data.agenda?.plan.title ?? root.data.title) !== confirmation.data.title ||
        (this.live.sharedWorkshop?.id === id) !== confirmation.data.shared
      )
        throw new ConflictException("L’atelier ou son partage a changé. Actualisez la liste.");
      for (const row of rows) await q("DELETE FROM collect_participants WHERE session_id=$1", [row.id]);
      await q("DELETE FROM collect_sessions WHERE id=$1::uuid OR data->>'parentId'=($1::uuid)::text", [
        id,
      ]);
      return { code: root.code, ids: rows.map((r) => r.id) };
    });
    for (const key of removed.ids) this.live.notify(key, removed.code, key === id);
    if (this.live.sharedWorkshop?.id === id) await this.live.share(id, removed.code, false);
    return { ok: true };
  }
  @Put()
  async save(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = update.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException("Vérifiez le titre, la durée et les champs du déroulé.");
    const { revision, plan } = parsed.data;
    if (
      plan.items.some(
        (a) =>
          a.kind === "collect" && [plan.context, a.context].filter(Boolean).join("\n\n").length > 3000,
      )
    )
      throw new BadRequestException(
        "Le contexte de l’atelier et celui de chaque collecte doivent tenir ensemble en 3 000 caractères.",
      );
    return this.store.transaction(async (query) => {
      const { root, rows } = await group(query, id, true);
      verify(root, revision);
      const old = state(root, rows, this.live.sharedWorkshop?.id);
      for (const poll of root.data.polls ?? []) {
        if (
          !plan.items.some((x) => x.id === poll.activity && x.kind === "vote" && x.method === "points")
        )
          throw new ConflictException("Conservez les activités de vote qui ont déjà des résultats.");
      }
      for (const session of old.sessions) {
        const next = plan.items.find((a) => a.id === session.activity);
        if ((next && next.kind !== "collect") || (!next && session.protected))
          throw new ConflictException(
            "Conservez les collectes ouvertes, partagées ou contenant des contributions.",
          );
      }
      const active = plan.items.some((a) => a.id === old.active) ? old.active : undefined;
      for (const row of rows) {
        if (row !== root && row.data.activityId !== active && !row.data.inactive) {
          row.data.inactive = true;
          await query("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
            row.id,
            JSON.stringify(row.data),
          ]);
        }
      }
      root.data.agenda = { plan, revision: revision + 1, active };
      root.data.inactive = active !== id;
      await query("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
        id,
        JSON.stringify(root.data),
      ]);
      return state(root, rows, this.live.sharedWorkshop?.id);
    });
  }
  @Get("vote/:activity")
  async poll(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("activity") activity: string,
  ): Promise<Voting> {
    const { root, rows } = await group(this.store.query.bind(this.store), id);
    const agenda = root.data.agenda;
    const a = agenda?.plan.items.find((x) => x.id === activity);
    if (!agenda || !a || a.kind !== "vote" || a.method !== "points")
      throw new NotFoundException("Vote par gommettes introuvable.");
    const source = rows.find((r) => (r.data.activityId ?? r.id) === a.source);
    const other = activePoll(root.data);
    return {
      channel: activity,
      revision: root.revision,
      now: Date.now(),
      theme: root.data.theme,
      planRevision: agenda.revision,
      problem:
        other?.state === "open" && other.activity !== activity
          ? "Clôturez le vote en cours avant de lancer un autre tour."
          : issue(a, agenda.plan.items),
      openCollection: rows.find((r) => r.data.status === "open")?.id,
      options: available(source?.data),
      rounds: (root.data.polls ?? []).filter((p) => p.activity === activity).map(hostRound),
    };
  }
  @Post("vote/:activity")
  async changePoll(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("activity") activity: string,
    @Body() body: unknown,
  ) {
    const parsed = control.safeParse(body);
    if (!parsed.success) throw new BadRequestException("Vérifiez la sélection et la commande de vote.");
    const request = parsed.data;
    const result = await this.store.transaction(async (q) => {
      const { root, rows } = await group(q, id, true);
      const agenda = root.data.agenda;
      const a = agenda?.plan.items.find((x) => x.id === activity);
      if (!agenda || !a || a.kind !== "vote" || a.method !== "points")
        throw new NotFoundException("Vote par gommettes introuvable.");
      const rounds = (root.data.polls ??= []);
      const latest = rounds.filter((p) => p.activity === activity).at(-1);
      const changed = new Set([root]);
      if (request.action === "open") {
        verify(root, request.revision);
        const problem = issue(a, agenda.plan.items);
        if (problem) throw new BadRequestException(problem);
        if (rounds.some((p) => p.state === "open"))
          throw new ConflictException("Terminez le tour précédent avant de relancer un vote.");
        const source = rows.find((r) => (r.data.activityId ?? r.id) === a.source);
        const poll = startPoll(a, available(source?.data), request.options, request.budget);
        for (const row of rows) {
          if (row.data.status === "open") {
            if (request.replace !== row.id)
              throw new ConflictException("Une collecte est en cours. Confirmez sa clôture.");
            apply(row.data, { type: "status", open: false }, operator);
            changed.add(row);
          }
          if (!row.data.inactive) {
            row.data.inactive = true;
            changed.add(row);
          }
        }
        rounds.push(poll);
        agenda.active = activity;
        agenda.revision++;
      } else {
        const target = rounds.find((p) => p.activity === activity && p.id === request.id);
        if (!target || (request.action === "close" && (target !== latest || target.state !== "open")))
          throw new ConflictException("Le tour a changé. Vérifiez son état.");
        if (request.action === "close") target.state = "closed";
        else target.visible = request.action === "reveal";
      }
      for (const row of changed)
        await q("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
          row.id,
          JSON.stringify(row.data),
        ]);
      return { code: root.code, changed: [...changed].map((r) => r.id) };
    });
    for (const changed of result.changed)
      this.live.notify(
        changed,
        result.code,
        changed === id && (request.action === "open" || request.action === "close"),
      );
    return { ok: true };
  }
  @Post("open")
  async open(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const parsed = launch.safeParse(body);
    if (!parsed.success) throw new BadRequestException("Vérifiez l’activité à ouvrir.");
    const request = parsed.data;
    const result = await this.store.transaction(async (query) => {
      const { root, rows } = await group(query, id, true);
      verify(root, request.revision);
      if (activePoll(root.data)?.state === "open")
        throw new ConflictException("Clôturez le vote en cours avant de lancer une collecte.");
      const previous = root.data.agenda;
      const plan = previous?.plan ?? original(root);
      const a = plan.items.find((x) => x.id === request.activity);
      if (!a || a.kind !== "collect" || (!a.text && a.audio === "off") || !a.title.trim())
        throw new BadRequestException(
          "Choisissez une collecte avec un titre et activez le texte ou l’audio.",
        );
      const context = [plan.context.trim(), a.context.trim()].filter(Boolean).join("\n\n");
      const fields = {
        title: a.title.trim(),
        question: a.prompt.trim(),
        minutes: a.timer ? a.minutes : 0,
        context,
      };
      const charter = {
        id: root.charter_id,
        revision: root.data.charterRevision,
        theme: root.data.theme,
        name: root.data.charterName,
      };
      let target = rows.find((r) => (r.data.activityId ?? r.id) === a.id);
      const changed = new Set<Row>([root]);
      for (const row of rows) {
        if (row === target) continue;
        if (row.data.status === "open") {
          if (row.id !== request.replace)
            throw new ConflictException(
              "Une autre collecte est ouverte. Actualisez le déroulé avant de la clôturer.",
            );
          apply(row.data, { type: "status", open: false }, operator);
          changed.add(row);
        }
        if (!row.data.inactive) {
          row.data.inactive = true;
          changed.add(row);
        }
      }
      const modes = {
        mobileText: a.text,
        mobileAudio: a.audio === "later",
        mobileLive: a.audio === "live",
      };
      if (!target) {
        target = {
          id: randomUUID(),
          code: randomBytes(12).toString("base64url"),
          charter_id: root.charter_id,
          revision: 1,
          data: { ...initialSession(charter, fields, true), ...modes, parentId: id, activityId: a.id },
        };
        await query("INSERT INTO collect_sessions(id,code,charter_id,data) VALUES ($1,$2,$3,$4)", [
          target.id,
          target.code,
          target.charter_id,
          JSON.stringify(target.data),
        ]);
      } else {
        apply(
          target.data,
          { type: "configure", ...fields, contextRevision: workshopContext(target.data).revision },
          operator,
        );
        apply(target.data, { type: "status", open: true }, operator);
        Object.assign(target.data, modes);
        target.data.inactive = false;
        changed.add(target);
      }
      root.data.agenda = { plan, revision: request.revision + 1, active: a.id };
      for (const row of changed)
        await query("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
          row.id,
          JSON.stringify(row.data),
        ]);
      return { id: target.id, code: root.code, changed: [...changed].map((r) => r.id) };
    });
    for (const changedId of result.changed) this.live.notify(changedId, result.code, changedId === id);
    return { id: result.id };
  }
}
