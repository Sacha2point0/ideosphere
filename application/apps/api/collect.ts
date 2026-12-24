import {
  Body,
  Req,
  Controller,
  Post,
  Put,
  Get,
  Param,
  ParseUUIDPipe,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  BadGatewayException,
} from "@nestjs/common";
import type { Request } from "express";
import { finishRecording, inbox, loadRecording, readPart, receive } from "./mobile-audio";
import { Recordings } from "./audio";
import { AudioPool } from "./audio-pool";
import { DirectAudio } from "./direct-audio";
import { AutomaticAudio } from "./automatic-audio";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  createSession,
  identify,
  submission,
  command,
  type Command,
  type PublicSession,
  type HostSession,
  type SessionItem,
} from "../../packages/contracts/collect";
import { extractKeywords } from "./structured";
import {
  apply,
  publishKeywords,
  initialSession,
  workshopContext,
  type Actor,
  type SessionData,
} from "./collect-domain";
import { assistSheet, bookFor, info, parseEdit } from "./sheet";
import { games } from "../../packages/contracts/agenda";
import { weatherFor, weatherAnswer, recordWeather } from "./weather";
import { activePoll, publicPoll, recordVote, ballot } from "./poll";
import { LiveHub } from "./live";
import { Store } from "./store";
import { AIRouter, ModelError } from "../../packages/ai";
import { localModels, providers } from "../../packages/contracts";
import { vectorProximity } from "../../packages/contracts/proximity";
import { symbolScores } from "../../packages/contracts/illustrations";
import { blankBoard, hostBoard } from "./groups";
import { membership } from "../../packages/contracts/groups";
import { Rewrites } from "./rewrite";
import {
  manualTheme,
  type ThemeVersion,
  rewriteRequest,
  rewriteThemeRequest,
  themeRequest,
} from "../../packages/contracts/themes";
import { availableSymbols, makeTheme, themeBasis } from "./themes";

type Row = {
  id: string;
  code: string;
  charter_id: string;
  revision: number;
  data: SessionData;
};
function check<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException("Vérifiez les champs et la longueur du texte.");
  return result.data;
}
type Collection = Pick<Row, "id" | "data" | "revision">;
function channel(row: Collection) {
  // A non-secret draft key, never the invitation code or a host URL.
  return row.data.parentId ? createHash("sha256").update(row.id).digest("hex").slice(0, 32) : "initial";
}
function participantView(row: Collection): PublicSession {
  const { theme, title, question, minutes, timer, status } = row.data;
  return {
    channel: channel(row),
    mobileText: row.data.mobileText ?? true,
    mobileAudio: row.data.mobileAudio ?? false,
    mobileLive: row.data.mobileLive ?? false,
    theme,
    title,
    question,
    minutes,
    timer,
    status,
    now: Date.now(),
    revision: row.revision,
  };
}
@Controller("api")
export class CollectController {
  constructor(
    private store: Store,
    private live: LiveHub,
    private ai: AIRouter,
  ) {
    this.pool = new AudioPool(store, ai, (id) => live.notify(id, "", false));
    this.direct = new DirectAudio(store, this.pool, (id) => live.notify(id, "", false));
    this.automatic = new AutomaticAudio(
      store,
      this.pool,
      (id) => live.notify(id, "", false),
      (id, ticket, indices, drafts) => this.publishDraft(id, ticket, indices, drafts),
    );
  }
  private pool: AudioPool;
  @Get("models/audio-parallel")
  audioCapacity() {
    return this.pool.settings();
  }
  @Put("models/audio-parallel")
  setAudioCapacity(@Body() body: unknown) {
    const { limit } = check(z.strictObject({ limit: z.number().int().min(1).max(10) }), body);
    return this.pool.configure(limit);
  }
  private direct: DirectAudio;
  private automatic: AutomaticAudio;
  private async find(value: string) {
    const [row] = await this.store.query<Row>("SELECT * FROM collect_sessions WHERE id=$1", [value]);
    if (!row) throw new NotFoundException("Atelier introuvable. Vérifiez le lien.");
    return row;
  }

  private async invitation(row: Row) {
    if (!row.data.parentId)
      return { id: row.id, code: row.code, title: row.data.agenda?.plan.title ?? row.data.title };
    const [root] = await this.store.query<{ id: string; code: string; title: string }>(
      `SELECT id,code,coalesce(data#>>'{agenda,plan,title}',data->>'title') AS title
       FROM collect_sessions WHERE id=$1`,
      [row.data.parentId],
    );
    if (!root) throw new NotFoundException("Atelier introuvable.");
    return root;
  }
  // Resolve the invitation and its current activity in one database snapshot.
  // Never accept a collection ID from the phone as a destination for a write.
  private async participating(code: string) {
    const [row] = await this.store.query<Collection & { workshop: string }>(
      `SELECT w.id AS workshop, coalesce(c.id,w.id) AS id,
              coalesce(c.data,w.data) AS data, coalesce(c.revision,w.revision) AS revision
       FROM collect_sessions w LEFT JOIN collect_sessions c
         ON c.data->>'parentId'=w.id::text AND c.data->>'activityId'=w.data#>>'{agenda,active}'
       WHERE w.code=$1 AND w.data->>'parentId' IS NULL`,
      [code],
    );
    if (!row) throw new NotFoundException("Atelier introuvable. Vérifiez le lien.");
    return row;
  }

  // One short batch per workshop at a time, outside the write queue. The
  // durable inbox survives a server restart and an unavailable inference service.
  private jobs = new Map<string, ReturnType<typeof setTimeout>>();
  private running = new Set<string>();
  private closing = false;
  private cleanup?: ReturnType<typeof setInterval>;
  async onApplicationBootstrap() {
    const expire = async () => {
      await this.direct.expire();
      await this.store.query("DELETE FROM mobile_recordings WHERE received<=now()-interval '24 hours'");
    };
    await expire();
    await this.direct.start();
    await this.automatic.start();
    this.pool.start(this.direct, this.automatic, { claim: async () => this.sheetJobs.shift() });
    this.cleanup = setInterval(
      () => void expire().catch(() => console.error("Nettoyage des audios différé.")),
      15 * 60000,
    );
    this.cleanup.unref();
    const rows = await this.store.query<{ id: string }>(
      "SELECT id FROM collect_sessions WHERE jsonb_array_length(data->'inbox')>0",
    );
    for (const { id } of rows) this.schedule(id);
  }
  onModuleDestroy() {
    this.pool.stop();
    clearInterval(this.cleanup);
    this.closing = true;
    for (const timer of this.jobs.values()) clearTimeout(timer);
    this.jobs.clear();
  }
  private schedule(id: string) {
    if (this.closing || this.jobs.has(id) || this.running.has(id)) return;
    this.jobs.set(
      id,
      setTimeout(() => {
        this.jobs.delete(id);
        this.running.add(id);
        this.processKeywords(id)
          .catch(() => {
            // A DB failure leaves the original inbox untouched.
            if (!this.closing) console.error("Lecture des contributions en attente impossible.");
          })
          .finally(() => this.nextBatch(id));
      }, 120),
    );
  }
  private async nextBatch(id: string) {
    this.running.delete(id);
    if (this.closing) return;
    try {
      if ((await this.find(id)).data.inbox?.some((item) => !item.issue)) this.schedule(id);
    } catch {
      /* The durable inbox is also checked after a restart. */
    }
  }
  private async processKeywords(
    id: string,
    approved?: { ids: string[]; modelRevision: number; confirmRemote: boolean },
  ) {
    const { data } = await this.find(id);
    const batch = (data.inbox ?? [])
      .filter((p) => (approved ? !!p.issue && approved.ids.includes(p.id) : !p.issue))
      .slice(0, 8);
    if (!batch.length) {
      if (approved) throw new ConflictException("Ces idées ont déjà été traitées. Actualisez la collecte.");
      return;
    }
    const models = await this.store.getModels();
    const route = models?.ai.routes.suggest_keyword;
    const external = !!route && !providers[route.provider].local;
    if (approved && (approved.ids.length !== batch.length || approved.modelRevision !== models?.revision))
      throw new ConflictException("La collecte ou les réglages IA ont changé. Réessayez.");
    if (approved && external && !approved.confirmRemote)
      throw new BadRequestException("Confirmez l’envoi externe.");
    const ids = new Set(batch.map((p) => p.id));
    let labels: string[] | undefined;
    const needsConsent = external && !approved;
    if (models && route && !needsConsent) {
      try {
        labels = await extractKeywords(
          this.ai,
          models,
          batch.map((p) => p.source),
        );
      } catch {
        /* Never replace a failed inference with a rule-based keyword. */
      }
    }
    if (this.closing) return;
    await this.persist(id, false, async (current) => {
      if (labels && (await this.store.getModels())?.revision === models?.revision) {
        publishKeywords(current.data, new Map(batch.map((idea, i) => [idea.id, labels![i]!])));
      } else {
        labels = undefined;
        for (const entry of current.data.inbox ?? [])
          if (ids.has(entry.id)) entry.issue = needsConsent ? "remote" : "failed";
      }
      return undefined;
    });
    if (approved && !labels)
      throw new BadGatewayException(
        "Extraction impossible. Les idées sont enregistrées. Vérifiez le modèle de mots-clés puis réessayez.",
      );
  }
  @Post("workshops/:id/keywords")
  async retryKeywords(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(
      z.strictObject({
        ids: z.array(z.uuid()).min(1).max(8),
        modelRevision: z.number().int().positive(),
        confirmRemote: z.boolean(),
      }),
      body,
    );
    if (this.running.has(id) || this.jobs.has(id))
      throw new ConflictException("Le traitement des autres idées est en cours.");
    this.running.add(id);
    try {
      await this.processKeywords(id, request);
      return { ok: true };
    } finally {
      await this.nextBatch(id);
    }
  }

  // Serialise concurrent contributions within this process. A conditional UPDATE
  // also protects against a stale snapshot written by a different process.
  private pending = new Map<string, Promise<void>>();
  private async change(id: string, cmd: Command, actor: Actor) {
    const receipt = await this.persist(
      id,
      ["timer", "status", "configure"].includes(cmd.type),
      async (row) => {
        const { data } = row;
        if (cmd.type === "write" && actor.id !== "host" && data.mobileText === false)
          throw new ConflictException("Cette collecte accepte uniquement les enregistrements.");
        if (cmd.type === "status" && cmd.open && data.inactive)
          throw new ConflictException("Passez par le déroulé pour rouvrir cette collecte.");
        if (
          cmd.type === "configure" &&
          (data.agenda || data.parentId) &&
          (cmd.title !== data.title ||
            cmd.question !== data.question ||
            cmd.minutes !== data.minutes ||
            (cmd.context !== undefined && cmd.context !== workshopContext(data).context))
        )
          throw new ConflictException("Modifiez la question, le contexte et la durée depuis le déroulé.");
        if (cmd.type === "configure" && cmd.charter) {
          const charter = await this.store.get(cmd.charter.id);
          if (!charter || charter.revision !== cmd.charter.revision)
            throw new ConflictException("La charte a changé. Rouvrez les réglages de l’atelier.");
          row.charter_id = charter.id;
          data.charterName = charter.name;
          data.charterRevision = charter.revision;
          data.theme = charter.theme;
        }
        const before = (data.board?.groups ?? []).filter((g) => data.themes?.[g.number]?.length);
        const result = apply(data, cmd, actor);
        if (before.length && (cmd.type === "structure" || cmd.type === "remove")) {
          const archived = before
            .filter((g) => !data.board?.groups.some((now) => now.number === g.number))
            .map((g) => g.number);
          if (archived.some((n) => !cmd.archive?.includes(n)))
            throw new ConflictException({
              code: "archive_themes",
              archive: archived,
              message:
                "Cette action archivera " +
                (archived.length === 1 ? "le thème du groupe " : "les thèmes des groupes ") +
                archived.join(", ") +
                ". Continuer ?",
            });
        }
        return result;
      },
    );
    if (cmd.type === "write" && !("duplicate" in receipt && receipt.duplicate)) this.schedule(id);
    return receipt;
  }
  private async persist(
    id: string,
    everyone: boolean,
    modify: (row: Row) => ReturnType<typeof apply> | Promise<ReturnType<typeof apply>>,
  ) {
    const previous = this.pending.get(id) ?? Promise.resolve();
    let done!: () => void;
    const slot = new Promise<void>((resolve) => {
      done = resolve;
    });
    this.pending.set(id, slot);
    await previous;
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const row = await this.find(id);
        const receipt = await modify(row);
        if (receipt?.duplicate) return receipt;
        const saved = await this.store.query(
          "UPDATE collect_sessions SET data=$1, charter_id=$4, revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING revision",
          [JSON.stringify(row.data), id, row.revision, row.charter_id],
        );
        if (saved.length) {
          this.live.notify(id, everyone ? (await this.invitation(row)).code : row.code, everyone);
          return receipt ?? { ok: true };
        }
      }
      throw new ConflictException("L’atelier a changé. Réessayez.");
    } finally {
      done();
      if (this.pending.get(id) === slot) this.pending.delete(id);
    }
  }

  @Get("workshops")
  async list(): Promise<SessionItem[]> {
    const rows = await this.store.query<
      SessionItem & { parent: string | null; active: string | null; activity: string | null }
    >(
      `SELECT id, charter_id AS "charterId",data->>'charterName' AS "charterName",
      coalesce(data#>>'{agenda,plan,title}',data->>'title') AS title, data->>'question' AS question,
      CASE WHEN data->'polls' @> '[{"state":"open"}]'::jsonb OR data->'weatherRuns' @> '[{"open":true}]'::jsonb OR data->'books' @> '[{"open":true}]'::jsonb THEN 'open' ELSE data->>'status' END AS status, (data->'created') AS created,data->>'parentId' AS parent,
      data#>>'{agenda,active}' AS active,data->>'activityId' AS activity,
      jsonb_array_length(data#>'{agenda,plan,items}') AS activities,
      jsonb_array_length(jsonb_path_query_array(data,'$.pops[*] ? (@.deleted == false)'))+coalesce(jsonb_array_length(data->'inbox'),0) AS count
      FROM collect_sessions ORDER BY created_at DESC`,
    );
    const shared = this.live.sharedWorkshop?.id;
    const roots = new Map<string, SessionItem>();
    for (const { parent, active, activity, activities, ...row } of rows) {
      if (!parent)
        roots.set(row.id, {
          ...row,
          shared: row.id === shared,
          ...(activities != null ? { activities } : {}),
        });
    }
    const selected = new Map(rows.filter((r) => !r.parent).map((r) => [r.id, r.active]));
    for (const child of rows) {
      if (!child.parent) continue;
      const root = roots.get(child.parent);
      if (!root) continue;
      root.count += child.count;
      if (child.activity === selected.get(child.parent)) root.status = child.status;
    }
    return [...roots.values()];
  }
  @Post("workshops")
  async create(@Body() body: unknown) {
    const fields = check(createSession, body);
    const charter = await this.store.get(fields.charterId);
    if (!charter) throw new NotFoundException("Charte graphique introuvable.");
    if (fields.charterRevision && fields.charterRevision !== charter.revision)
      throw new ConflictException("La charte a changé. Rechargez la page pour voir ses couleurs.");
    const id = randomUUID(),
      code = randomBytes(12).toString("base64url");
    await this.store.query("INSERT INTO collect_sessions(id,code,charter_id,data) VALUES ($1,$2,$3,$4)", [
      id,
      code,
      charter.id,
      JSON.stringify(initialSession(charter, fields, fields.open)),
    ]);
    return { id };
  }
  @Get("workshops/:id")
  async host(@Param("id", ParseUUIDPipe) id: string): Promise<HostSession> {
    const row = await this.find(id);
    const workshop = await this.invitation(row);
    const [count] = await this.store.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM collect_participants WHERE session_id=$1",
      [workshop.id],
    );
    // Keep device identifiers private. Only the host sees the number in this collection.
    const phones = new Map<string, number>();
    const pops = row.data.pops.map(({ requestId, history, authorId, ...pop }) => {
      if (!authorId || authorId === "host" || authorId === "audio") return pop;
      if (!phones.has(authorId)) phones.set(authorId, phones.size + 1);
      return { ...pop, phone: phones.get(authorId) };
    });
    const active = this.live.sharedWorkshop;
    let otherShare = null;
    if (active && active.id !== workshop.id) {
      const [other] = await this.store.query<{ title: string }>(
        "SELECT coalesce(data#>>'{agenda,plan,title}',data->>'title') AS title FROM collect_sessions WHERE id=$1",
        [active.id],
      );
      if (other) otherShare = { title: other.title, version: active.version };
    }
    return {
      ...participantView(row),
      ...(row.data.parentId || row.data.agenda
        ? { agendaId: row.data.parentId ?? row.id, activityId: row.data.activityId ?? row.id }
        : {}),
      context: workshopContext(row.data).context,
      contextRevision: workshopContext(row.data).revision,
      board: hostBoard(row.data.board),
      keywords: {
        waiting: row.data.inbox?.filter((p) => !p.issue).length ?? 0,
        retry: row.data.inbox?.filter((p) => p.issue === "failed").map((p) => p.id) ?? [],
        confirmation: row.data.inbox?.filter((p) => p.issue === "remote").map((p) => p.id) ?? [],
      },
      themes: row.data.themes ?? {},
      pops,
      id,
      charterId: row.charter_id,
      charterRevision: row.data.charterRevision,
      charterName: row.data.charterName,
      code: workshop.code,
      workshopTitle: workshop.title,
      direct: await this.direct.status(id),
      recordings: (await inbox(this.store, id)).map((r) => ({
        ...r,
        paused: this.pool.isPaused(r.id),
      })),
      created: row.data.created,
      participants: count?.n || 0,
      sharing: this.live.url(workshop.code),
      lan: this.live.lan,
      otherShare,
      hasNetwork: !!this.live.address(),
      ...(this.live.onlineHost ? { online: true } : {}),
    };
  }
  private recordings = new Recordings();
  @Post("workshops/:id/audio/remove")
  async removeRecording(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { recording } = check(z.strictObject({ recording: z.string().regex(/^[a-f0-9]{32}$/) }), body);
    await this.store.transaction((q) => finishRecording(q, id, recording, "removed"));
    this.live.notify(id, "", false);
    return { ok: true };
  }
  @Post("workshops/:id/audio/direct/retry")
  async retryDirect(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { recording } = check(z.strictObject({ recording: z.string().regex(/^[a-f0-9]{32}$/) }), body);
    return this.direct.retry(id, recording);
  }
  @Post("workshops/:id/audio/retry")
  async retryRecording(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { recording } = check(z.strictObject({ recording: z.string().regex(/^[a-f0-9]{32}$/) }), body);
    const [queued] = await this.store.query(
      `UPDATE mobile_recordings SET processing='queued',
      model_revision=(SELECT revision FROM model_settings WHERE singleton)
      WHERE id=$1 AND session=$2 AND state='ready' AND received>now()-interval '24 hours'
      AND (processing IS NULL OR processing IN ('failed','empty','unverified','settings'))
      AND EXISTS(SELECT 1 FROM collect_sessions WHERE id=$2 AND data->>'status'='open')
      RETURNING id`,
      [recording, id],
    );
    if (!queued) throw new ConflictException("Cette prise ne peut plus être relancée.");
    this.live.notify(id, "", false);
    this.pool.schedule();
    return { ok: true };
  }
  @Post("workshops/:id/audio/transcribe")
  async transcribe(@Param("id", ParseUUIDPipe) id: string, @Req() req: Request) {
    if ((await this.find(id)).data.status !== "open") throw new ConflictException("Ouvrez la collecte.");
    const mobile = req.is("application/json")
      ? check(z.strictObject({ recording: z.string().regex(/^[a-f0-9]{32}$/) }), req.body)
      : undefined;
    if (mobile) {
      const [busy] = await this.store.query(
        `SELECT 1 FROM mobile_recordings WHERE id=$1 AND session=$2
        AND processing IN ('queued','transcribing','extracting')`,
        [mobile.recording, id],
      );
      if (busy) throw new ConflictException("Traitement automatique en cours.");
    }
    return this.recordings.transcribe(
      this.ai,
      await this.store.getModels(),
      id,
      req,
      mobile ? await loadRecording(this.store, id, mobile.recording) : undefined,
    );
  }
  @Post("workshops/:id/audio/extract")
  async extract(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(
      z.strictObject({
        ticket: z.uuid(),
        revision: z.number().int().positive(),
        confirmRemote: z.boolean(),
      }),
      body,
    );
    if ((await this.find(id)).data.status !== "open") throw new ConflictException("Ouvrez la collecte.");
    return this.recordings.extract(this.ai, await this.store.getModels(), id, request);
  }
  @Post("workshops/:id/audio/discard")
  discard(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    this.recordings.discard(id, check(z.strictObject({ ticket: z.uuid() }), body).ticket);
    return { ok: true };
  }
  @Post("workshops/:id/audio/publish")
  async publish(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { ticket, indices } = check(
      z.strictObject({
        ticket: z.uuid(),
        indices: z.array(z.number().int().min(0).max(499)).min(1).max(500),
      }),
      body,
    );
    return this.publishDraft(id, ticket, indices, this.recordings);
  }
  private async publishDraft(id: string, ticket: string, indices: number[], drafts: Recordings) {
    const source = drafts.source(id, ticket);
    const result = await this.store.transaction(async (q) => {
      const [row] = await q<Row>("SELECT * FROM collect_sessions WHERE id=$1 FOR UPDATE", [id]);
      if (!row) throw new NotFoundException("Collecte introuvable.");
      if (row.data.inactive) throw new ConflictException("Cette collecte n’est plus active.");
      const receipt = drafts.publish(id, row.data, ticket, indices);
      if (receipt?.duplicate) return receipt;
      if (source) await finishRecording(q, id, source.id, "published");
      await q("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
        id,
        JSON.stringify(row.data),
      ]);
      return { ok: true };
    });
    this.live.notify(id, "", false);
    drafts.discard(id, ticket);
    return result;
  }

  @Post("workshops/:id/commands")
  command(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.change(id, check(command, body), { id: "host", name: "Facilitateur" });
  }
  @Post("workshops/:id/proximity")
  async proximity(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(
      z.strictObject({
        revision: z.number().int().nonnegative(),
        modelRevision: z.number().int().positive(),
        confirmRemote: z.boolean(),
      }),
      body,
    );
    // Neither the provider nor the sentences are supplied by the browser.
    // Check both snapshots again between batches, before sending more text.
    const snapshot = async () => {
      const row = await this.find(id);
      const models = await this.store.getModels();
      if (!models || models.revision !== request.modelRevision || row.revision !== request.revision)
        throw new ConflictException("L’atelier ou le modèle a changé. Relancez le rapprochement.");
      return { data: row.data, models };
    };
    const { data, models } = await snapshot();
    const route = models.ai.routes.embed_pops;
    if (!route) throw new BadRequestException("Le modèle de rapprochement est désactivé.");
    if (!providers[route.provider].local && !request.confirmRemote)
      throw new BadRequestException("Confirmez l’envoi externe.");
    const grouped = membership(data.board?.groups ?? []);
    const ideas = data.pops.filter((p) => !p.deleted && !grouped.has(p.id));
    if (ideas.length < 2) throw new BadRequestException("Il faut au moins deux pops.");
    const vectors: number[][] = [];
    for (let start = 0; start < ideas.length; start += 64) {
      if (start) await snapshot();
      // Shared prompts artificially raise similarity between unrelated ideas.
      const texts = ideas.slice(start, start + 64).map((p) => p.text);
      try {
        const batch = await this.ai.run(models.ai, "embed_pops", { kind: "embedding", texts });
        if (typeof batch === "string" || batch.length !== texts.length) throw new ModelError("invalid");
        vectors.push(...batch);
      } catch (error) {
        if (error instanceof ModelError)
          throw new BadGatewayException(
            error.code === "unconfigured"
              ? "Vérifiez la connexion du modèle dans les réglages IA."
              : "Le modèle n’a pas pu rapprocher ces idées. Vérifiez le modèle et ses accès.",
          );
        throw error;
      }
    }
    await snapshot();
    try {
      return vectorProximity(
        ideas.map((p) => p.id),
        vectors,
        // On the French workshop examples Qwen's unrelated pairs often exceed 0.4.
        route.provider === "ollama" && route.model === localModels.embedding
          ? { minimum: 0.53, mutual: 0.48 }
          : undefined,
      );
    } catch {
      throw new BadGatewayException("Le modèle a renvoyé des données incompatibles.");
    }
  }
  private readonly rewrites = new Rewrites();
  @Post("workshops/:id/rewrite")
  async rewrite(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(rewriteRequest, body);
    return this.rewrites.propose(id, request, this.ai, async () =>
      this.rewrites.basis((await this.find(id)).data, await this.store.getModels(), request),
    );
  }
  @Post("workshops/:id/rewrite-theme")
  async rewriteTheme(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(rewriteThemeRequest, body);
    return this.rewrites.proposeTheme(id, request, this.ai, async () =>
      this.rewrites.basis((await this.find(id)).data, await this.store.getModels(), request),
    );
  }
  @Post("workshops/:id/themes/manual")
  async manual(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { target, title, bullets, prose } = check(manualTheme, body);
    let result!: ThemeVersion;
    await this.persist(id, false, ({ data }) => {
      const themes = (data.themes ??= {});
      const previous = target && themes[target.group]?.at(-1);
      if (target && (!previous?.manual || previous.version !== target.version))
        throw new ConflictException("Le thème a changé. Rouvrez-le avant de le modifier.");
      const group = target?.group ?? ++(data.board ??= blankBoard()).serial;
      const scores = symbolScores(title, bullets.join(" ") + " " + prose);
      result = {
        group,
        manual: true,
        title,
        prose,
        bullets: bullets.map((text) => ({ text, ids: [] })),
        version: (previous?.version ?? 0) + 1,
        method: "edit",
        at: Date.now(),
        symbol:
          previous?.symbol ?? availableSymbols(data, group).sort((a, b) => scores[b]! - scores[a]!)[0]!,
        sources: [],
      };
      (themes[group] ??= []).push(result);
      return undefined;
    });
    return result;
  }

  @Post("workshops/:id/themes")
  async theme(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(themeRequest, body);
    const row = await this.find(id);
    const models =
      request.method === "model" || request.method === "illustrate"
        ? await this.store.getModels()
        : undefined;
    // Inference runs outside the write queue. Recheck the relevant snapshot
    // under the lock without ever repeating a model call on a database retry.
    const result = await makeTheme(row.data, request, this.ai, models, async () => {
      if ((await this.store.getModels())?.revision !== models?.revision)
        throw new ConflictException("Le modèle a changé pendant le calcul. Relancez la synthèse.");
      themeBasis((await this.find(id)).data, request);
    });
    await this.persist(id, false, async (current) => {
      if (models && (await this.store.getModels())?.revision !== models.revision)
        throw new ConflictException("Le modèle a changé pendant le calcul. Relancez la synthèse.");
      themeBasis(current.data, request);
      if (
        models &&
        !availableSymbols(current.data, request.group, request.method === "illustrate").includes(
          result.symbol,
        )
      )
        throw new ConflictException("Un autre thème vient de prendre cette illustration. Réessayez.");
      if (request.method === "edit" && request.edits?.length)
        result.edits = this.rewrites.origins(id, current.data, request);
      const themes = (current.data.themes ??= {});
      (themes[request.group] ??= []).push(result);
      return undefined;
    });
    return result;
  }
  @Post("workshops/:id/share")
  async share(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { enabled, replace, address } = check(
      z.strictObject({
        enabled: z.boolean(),
        replace: z.uuid().optional(),
        address: z.ipv4().optional(),
      }),
      body,
    );
    const row = await this.find(id);
    if (
      enabled &&
      row.data.status !== "open" &&
      activePoll(row.data)?.state !== "open" &&
      !weatherFor(row.data)?.open &&
      !bookFor(row.data)?.open &&
      !row.data.agenda?.plan.items.some(
        (a) => a.kind === "sheet" || (a.kind === "ice" && a.game === games[0]),
      )
    )
      throw new ConflictException("Ouvrez d’abord la collecte.");
    const workshop = await this.invitation(row);
    await this.live.share(workshop.id, workshop.code, enabled, replace, { address });
    return { url: this.live.url(workshop.code) };
  }
  @Get("participate/:code")
  async participant(@Param("code") code: string) {
    const row = await this.participating(code);
    const game = weatherFor(row.data);
    const ice = row.data.agenda?.plan.items.find((x) => x.id === game?.activity);
    if (game && ice)
      return {
        ...participantView(row),
        weather: true,
        channel: game.run,
        title: ice.title,
        question: ice.prompt,
        status: game.open ? "open" : "closed",
        mobileText: false,
        mobileAudio: false,
        mobileLive: false,
        minutes: game.open && ice.timer ? ice.minutes : 0,
        timer: { remaining: 0, until: game.until },
      };
    const b = bookFor(row.data),
      a = row.data.agenda?.plan.items.find((x) => x.id === b?.activity);
    if (b && a)
      return {
        ...participantView(row),
        channel: b.run,
        sheet: info(a, b),
        title: a.title,
        question: a.prompt,
        status: b.open ? "open" : "closed",
        mobileText: false,
        mobileAudio: false,
        mobileLive: false,
        minutes: b.open && a.timer ? a.minutes : 0,
        timer: { remaining: 0, until: b.until },
      };
    const poll = activePoll(row.data);
    if (!poll) return participantView(row);
    return {
      ...participantView(row),
      channel: poll.id,
      poll: publicPoll(poll),
      title: poll.title,
      question: poll.question,
      status: poll.state === "open" ? "open" : "closed",
      mobileText: false,
      mobileLive: false,
      mobileAudio: false,
      minutes: poll.state === "open" ? poll.minutes : 0,
      timer: { remaining: 0, until: poll.until },
    };
  }
  private sheetJobs: (() => Promise<void>)[] = [];
  private async updateSheet(ref: { id: string } | { code: string }, body: unknown, req?: Request) {
    const e = parseEdit(body);
    if ((e.action === "audio") !== !!req) throw new BadRequestException();
    const process = () => assistSheet(this.store, this.ai, ref, e, req);
    if (req && this.sheetJobs.length >= 60)
      throw new ConflictException("Trop de prises en attente. Réessayez.");
    const result = req
      ? await new Promise<Awaited<ReturnType<typeof process>>>((resolve, reject) => {
          const task = async () => {
            clearTimeout(timer);
            try {
              resolve(await process());
            } catch (err) {
              reject(err);
            }
          };
          const timer = setTimeout(() => {
            const i = this.sheetJobs.indexOf(task);
            if (i !== -1) {
              this.sheetJobs.splice(i, 1);
              reject(new ConflictException("File audio occupée. Réessayez."));
            }
          }, 60000);
          this.sheetJobs.push(task);
          this.pool.schedule(0);
        })
      : await process();
    if (result.changed) this.live.notify(result.row.id, result.row.code, true);
    return result.group;
  }
  @Post("workshops/:id/sheet")
  hostSheet(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.updateSheet({ id }, body);
  }
  @Post("participate/:code/sheet")
  guestSheet(@Param("code") code: string, @Body() body: unknown) {
    return this.updateSheet({ code }, body);
  }
  @Post("participate/:code/weather")
  async weather(@Param("code") code: string, @Body() body: unknown) {
    const result = await recordWeather(this.store, code, check(weatherAnswer, body));
    if (result.changed) this.live.notify(result.changed, code, false);
    return { choice: result.choice };
  }
  @Post("participate/:code/ballot")
  async vote(@Param("code") code: string, @Body() body: unknown) {
    const result = await recordVote(this.store, code, check(ballot, body));
    if (result.changed) this.live.notify(result.changed, code, false);
    return { recorded: result.recorded };
  }
  @Post("participate/:code/identity")
  async register(@Param("code") code: string, @Body() body: unknown) {
    const { alias } = check(identify, body);
    const row = await this.participating(code);
    if (
      row.data.status !== "open" &&
      activePoll(row.data)?.state !== "open" &&
      !bookFor(row.data)?.open &&
      !weatherFor(row.data)?.open
    )
      throw new ConflictException("Cette activité n’est pas ouverte.");
    const token = randomBytes(24).toString("hex");
    await this.store.query(
      "INSERT INTO collect_participants(id,session_id,alias,token) VALUES ($1,$2,$3,$4)",
      [randomUUID(), row.workshop, alias, token],
    );
    this.live.notify(row.id, code, false);
    return { alias, token };
  }
  private async sender(code: string, token: string, expected: string) {
    const [actor] = await this.store.query<Actor & { session: string }>(
      `SELECT p.id, p.alias AS name, p.session_id AS session
      FROM collect_participants p JOIN collect_sessions s ON p.session_id=s.id WHERE s.code=$1 AND p.token=$2`,
      [code, token],
    );
    if (!actor) throw new ForbiddenException("Identifiez-vous à nouveau pour cet atelier.");
    const row = await this.participating(code);
    if (row.workshop !== actor.session || expected !== channel(row))
      throw new ConflictException(
        "La collecte a changé. Revenez à la collecte d’origine pour envoyer votre contribution.",
      );
    return { actor, row };
  }
  @Post("participate/:code/audio")
  async mobileAudio(@Param("code") code: string, @Req() req: Request) {
    const token = check(z.string().regex(/^[a-f0-9]{48}$/), req.get("x-participant-token"));
    if (req.get("x-sheet-run"))
      return this.updateSheet(
        { code },
        {
          action: "audio",
          token,
          field: req.get("x-sheet-field") === undefined ? undefined : Number(req.get("x-sheet-field")),
          run: req.get("x-sheet-run"),
          group: Number(req.get("x-sheet-group")),
        },
        req,
      );
    const { actor, row } = await this.sender(code, token, req.get("x-collection") ?? "");
    if (row.data.mobileLive && row.data.status === "open")
      return this.direct.receive(req, row.id, actor.id);
    if (!row.data.mobileAudio || row.data.status !== "open")
      throw new ConflictException("L’audio est fermé pour cette collecte.");
    const part = await readPart(req);
    const final = part.offset + part.bytes.length === part.size;
    const revision = final ? (await this.store.getModels()).revision : undefined;
    const receipt = await receive(this.store, row.id, actor.id, part, revision);
    if (receipt.complete) {
      this.live.notify(row.id, code, false);
      this.pool.schedule();
    }
    return receipt;
  }
  @Post("participate/:code/ideas")
  async contribute(@Param("code") code: string, @Body() body: unknown) {
    const { token, text, requestId, channel: expected } = check(submission, body);
    const { actor, row } = await this.sender(code, token, expected);
    // change() checks open status again on every optimistic write retry.
    return this.change(row.id, { type: "write", text, requestId }, actor);
  }
}
