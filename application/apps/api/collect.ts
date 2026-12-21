import {
  Body,
  Controller,
  Post,
  Get,
  Param,
  ParseUUIDPipe,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
  BadGatewayException,
} from "@nestjs/common";
import { randomUUID, randomBytes } from "node:crypto";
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
import { apply, publishKeywords, initialSession, type Actor, type SessionData } from "./collect-domain";
import { LiveHub } from "./live";
import { Store } from "./store";
import { AIRouter, ModelError } from "../../packages/ai";
import { localModels, providers } from "../../packages/contracts";
import { vectorProximity } from "../../packages/contracts/proximity";
import { hostBoard } from "./groups";
import { membership } from "../../packages/contracts/groups";
import { themeRequest } from "../../packages/contracts/themes";
import { makeTheme, themeBasis } from "./themes";

type Row = { id: string; code: string; profile_id: string; revision: number; data: SessionData };
function check<T>(schema: z.ZodType<T>, body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException("Vérifiez les champs et la longueur du texte.");
  return result.data;
}
function participantView(row: Row): PublicSession {
  const { client, theme, title, question, minutes, timer, status } = row.data;
  return {
    client,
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
  ) {}
  private async find(value: string, column: "code" | "id" = "id") {
    const [row] = await this.store.query<Row>("SELECT * FROM collect_sessions WHERE " + column + "=$1", [
      value,
    ]);
    if (!row) throw new NotFoundException("Atelier introuvable. Vérifiez le lien.");
    return row;
  }

  // One short batch per workshop at a time, outside the write queue. The
  // durable inbox survives a server restart and an unavailable inference service.
  private jobs = new Map<string, ReturnType<typeof setTimeout>>();
  private running = new Set<string>();
  private closing = false;
  async onApplicationBootstrap() {
    const rows = await this.store.query<{ id: string }>(
      "SELECT id FROM collect_sessions WHERE jsonb_array_length(data->'inbox')>0",
    );
    for (const { id } of rows) this.schedule(id);
  }
  onModuleDestroy() {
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
    approved?: { ids: string[]; profileRevision: number; confirmRemote: boolean },
  ) {
    const { data, profile_id } = await this.find(id);
    const batch = (data.inbox ?? [])
      .filter((p) => (approved ? !!p.issue && approved.ids.includes(p.id) : !p.issue))
      .slice(0, 8);
    if (!batch.length) {
      if (approved)
        throw new ConflictException("Ces idées ont déjà été traitées. Actualisez la collecte.");
      return;
    }
    const profile = await this.store.get(profile_id);
    const route = profile?.ai.routes.suggest_keyword;
    const external = !!route && !providers[route.provider].local;
    if (
      approved &&
      (approved.ids.length !== batch.length || approved.profileRevision !== profile?.revision)
    )
      throw new ConflictException("La collecte ou le profil a changé. Réessayez.");
    if (approved && external && !approved.confirmRemote)
      throw new BadRequestException("Confirmez l’envoi externe.");
    const ids = new Set(batch.map((p) => p.id));
    let labels: string[] | undefined;
    const needsConsent = external && !approved;
    if (profile && route && !needsConsent) {
      try {
        labels = await extractKeywords(
          this.ai,
          profile,
          batch.map((p) => p.source),
        );
      } catch {
        /* Never replace a failed inference with a rule-based keyword. */
      }
    }
    if (this.closing) return;
    await this.persist(id, false, async (current) => {
      if (labels && (await this.store.get(current.profile_id))?.revision === profile?.revision) {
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
        profileRevision: z.number().int().positive(),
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
      (row) => {
        const { data } = row;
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
          "UPDATE collect_sessions SET data=$1, revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING revision",
          [JSON.stringify(row.data), id, row.revision],
        );
        if (saved.length) {
          this.live.notify(id, row.code, everyone);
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
    const sessions = await this.store.query<
      Omit<SessionItem, "shared">
    >(`SELECT id, profile_id AS "profileId", data->>'title' AS title, data->>'question' AS question,
      data->>'status' AS status, (data->'created') AS created,
      jsonb_array_length(jsonb_path_query_array(data,'$.pops[*] ? (@.deleted == false)'))+coalesce(jsonb_array_length(data->'inbox'),0) AS count
      FROM collect_sessions ORDER BY created_at DESC`);
    const active = this.live.sharedWorkshop;
    return sessions.map((session) => ({ ...session, shared: active?.id === session.id }));
  }
  @Post("workshops")
  async create(@Body() body: unknown) {
    const fields = check(createSession, body);
    const profile = await this.store.get(fields.profileId);
    if (!profile) throw new NotFoundException("Profil client introuvable.");
    const id = randomUUID(),
      code = randomBytes(12).toString("base64url");
    await this.store.query(
      "INSERT INTO collect_sessions(id,code,profile_id,data) VALUES ($1,$2,$3,$4)",
      [id, code, profile.id, JSON.stringify(initialSession(profile, fields, fields.open))],
    );
    return { id };
  }
  @Get("workshops/:id")
  async host(@Param("id", ParseUUIDPipe) id: string): Promise<HostSession> {
    const row = await this.find(id);
    const [count] = await this.store.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM collect_participants WHERE session_id=$1",
      [id],
    );
    const pops = row.data.pops.map(({ requestId, history, authorId, ...pop }) => pop);
    const active = this.live.sharedWorkshop;
    let otherShare = null;
    if (active && active.id !== id) {
      const [other] = await this.store.query<{ title: string }>(
        "SELECT data->>'title' AS title FROM collect_sessions WHERE id=$1",
        [active.id],
      );
      if (other) otherShare = { title: other.title, version: active.version };
    }
    return {
      ...participantView(row),
      board: hostBoard(row.data.board),
      keywords: {
        waiting: row.data.inbox?.filter((p) => !p.issue).length ?? 0,
        retry: row.data.inbox?.filter((p) => p.issue === "failed").map((p) => p.id) ?? [],
        confirmation: row.data.inbox?.filter((p) => p.issue === "remote").map((p) => p.id) ?? [],
      },
      themes: row.data.themes ?? {},
      pops,
      id,
      profileId: row.profile_id,
      code: row.code,
      created: row.data.created,
      participants: count?.n || 0,
      sharing: this.live.url(row.code),
      otherShare,
      hasNetwork: !!this.live.address(),
    };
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
        profileRevision: z.number().int().positive(),
        confirmRemote: z.boolean(),
      }),
      body,
    );
    // Neither the provider nor the sentences are supplied by the browser.
    // Check both snapshots again between batches, before sending more text.
    const snapshot = async () => {
      const row = await this.find(id);
      const profile = await this.store.get(row.profile_id);
      if (!profile || profile.revision !== request.profileRevision || row.revision !== request.revision)
        throw new ConflictException("L’atelier ou le modèle a changé. Relancez le rapprochement.");
      return { data: row.data, profile };
    };
    const { data, profile } = await snapshot();
    const route = profile.ai.routes.embed_pops;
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
        const batch = await this.ai.run(
          profile.ai,
          "embed_pops",
          { kind: "embedding", texts },
          profile.id,
        );
        if (typeof batch === "string" || batch.length !== texts.length) throw new ModelError("invalid");
        vectors.push(...batch);
      } catch (error) {
        if (error instanceof ModelError)
          throw new BadGatewayException(
            error.code === "unconfigured"
              ? "Vérifiez la connexion du modèle dans les réglages du client."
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
  @Post("workshops/:id/themes")
  async theme(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const request = check(themeRequest, body);
    const row = await this.find(id);
    const profile = request.method === "model" ? await this.store.get(row.profile_id) : undefined;
    // Inference runs outside the write queue. Recheck the relevant snapshot
    // under the lock without ever repeating a model call on a database retry.
    const result = await makeTheme(row.data, request, this.ai, profile, async () => {
      if ((await this.store.get(row.profile_id))?.revision !== profile?.revision)
        throw new ConflictException("Le modèle a changé pendant le calcul. Relancez la synthèse.");
      themeBasis((await this.find(id)).data, request);
    });
    await this.persist(id, false, async (current) => {
      if (profile && (await this.store.get(current.profile_id))?.revision !== profile.revision)
        throw new ConflictException("Le modèle a changé pendant le calcul. Relancez la synthèse.");
      themeBasis(current.data, request);
      const themes = (current.data.themes ??= {});
      (themes[request.group] ??= []).push(result);
      return undefined;
    });
    return result;
  }
  @Post("workshops/:id/share")
  async share(@Param("id", ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { enabled, replace } = check(
      z.strictObject({ enabled: z.boolean(), replace: z.uuid().optional() }),
      body,
    );
    const row = await this.find(id);
    if (enabled && row.data.status !== "open")
      throw new ConflictException("Ouvrez d’abord la collecte.");
    await this.live.share(id, row.code, enabled, replace);
    return { url: this.live.url(row.code) };
  }
  @Get("participate/:code")
  async participant(@Param("code") code: string) {
    return participantView(await this.find(code, "code"));
  }
  @Post("participate/:code/identity")
  async register(@Param("code") code: string, @Body() body: unknown) {
    const { alias } = check(identify, body);
    const row = await this.find(code, "code");
    if (row.data.status !== "open") throw new ConflictException("La collecte n’est pas ouverte.");
    const token = randomBytes(24).toString("hex");
    await this.store.query(
      "INSERT INTO collect_participants(id,session_id,alias,token) VALUES ($1,$2,$3,$4)",
      [randomUUID(), row.id, alias, token],
    );
    this.live.notify(row.id, code, false);
    return { alias, token };
  }
  @Post("participate/:code/ideas")
  async contribute(@Param("code") code: string, @Body() body: unknown) {
    const { token, text, requestId } = check(submission, body);
    const [actor] = await this.store.query<Actor & { session: string }>(
      `SELECT p.id, p.alias AS name, p.session_id AS session
      FROM collect_participants p JOIN collect_sessions s ON p.session_id=s.id WHERE s.code=$1 AND p.token=$2`,
      [code, token],
    );
    if (!actor) throw new ForbiddenException("Identifiez-vous à nouveau pour cet atelier.");
    return this.change(actor.session, { type: "write", text, requestId }, actor);
  }
}
