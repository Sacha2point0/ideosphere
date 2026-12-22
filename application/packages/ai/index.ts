import { Whisper } from "./whisper";
import { z } from "zod";
import {
  aiSchema,
  providers,
  providerIds,
  tasks,
  type AI,
  remoteProviderSchema,
  type RemoteProvider,
  type Connections,
  type KeyChange,
  type Catalog,
  type Provider,
  type Task,
} from "../contracts";

type Endpoint = { base: string; key?: string };
type Targets = Partial<Record<Provider, Endpoint>>;
export type Input =
  | { kind: "chat"; instructions: string; text: string; outputSchema?: Record<string, unknown> }
  | { kind: "embedding"; texts: string[] }
  | { kind: "audio"; audio: Blob; filename: string };

export class ModelError extends Error {
  constructor(
    public readonly code: "disabled" | "unconfigured" | "incompatible" | "unavailable" | "invalid",
  ) {
    super(code);
  }
}

export class RateLimitError extends ModelError {
  readonly retryMs: number;
  constructor(value: string | null) {
    super("unavailable");
    const duration =
      value && /^\d+(?:\.\d+)?$/.test(value)
        ? Number(value) * 1000
        : value
          ? Date.parse(value) - Date.now()
          : 0;
    this.retryMs = Number.isFinite(duration) ? Math.max(0, duration) : 0;
  }
}

// Only server configuration defines destinations. Never accept a URL from a browser or model.
function endpoint(
  base: string | undefined,
  key: string | undefined,
  local: boolean,
): Endpoint | undefined {
  if (!base) return;
  const url = new URL(base);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (local
      ? !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) ||
        !["http:", "https:"].includes(url.protocol)
      : url.protocol !== "https:")
  ) {
    throw new Error("Adresse IA interdite. Utiliser une boucle locale ou une API HTTPS.");
  }
  return { base: url.href.replace(/\/+$/, ""), key };
}
function targets(env: NodeJS.ProcessEnv): Targets {
  return {
    ollama: endpoint(env.OLLAMA_BASE_URL || "http://127.0.0.1:11434/v1", undefined, true),
    local: endpoint(env.LOCAL_AI_BASE_URL, env.LOCAL_AI_KEY, true),
    anthropic: endpoint("https://api.anthropic.com/v1", env.ANTHROPIC_API_KEY, false),
    gemini: endpoint("https://generativelanguage.googleapis.com/v1beta", env.GEMINI_API_KEY, false),
    openai: endpoint("https://api.openai.com/v1", env.OPENAI_API_KEY, false),
    mistral: endpoint("https://api.mistral.ai/v1", env.MISTRAL_API_KEY, false),
    kimi: endpoint("https://api.moonshot.ai/v1", env.MOONSHOT_API_KEY, false),
    custom: endpoint(env.CUSTOM_AI_BASE_URL, env.CUSTOM_AI_KEY, false),
  };
}
function compatibleRequest(input: Input, model: string, provider: Provider) {
  switch (input.kind) {
    case "audio": {
      const body = new FormData();
      body.set("file", input.audio, input.filename);
      body.set("model", model);
      body.set(provider === "openai" && model === "gpt-transcribe" ? "languages[]" : "language", "fr");
      return { path: "audio/transcriptions", body };
    }
    case "embedding":
      return { path: "embeddings", body: JSON.stringify({ model, input: input.texts }) };
    case "chat":
      if (provider === "openai" && model === "gpt-6.2-sol") {
        return {
          path: "responses",
          body: JSON.stringify({
            model,
            store: false,
            instructions: input.instructions,
            input: input.text,
            reasoning: { effort: "low" },
            max_output_tokens: 12000,
            ...(input.outputSchema
              ? {
                  text: {
                    format: {
                      type: "json_schema",
                      name: "atelier",
                      strict: true,
                      schema: input.outputSchema,
                    },
                  },
                }
              : {}),
          }),
        };
      }
      return {
        path: "chat/completions",
        body: JSON.stringify({
          model,
          ...(provider === "ollama" && input.outputSchema
            ? {
                temperature: 0,
                presence_penalty: 0,
                reasoning_effort: "none",
                response_format: {
                  type: "json_schema",
                  json_schema: { name: "result", schema: input.outputSchema, strict: true },
                },
              }
            : {}),
          messages: [
            { role: "system", content: input.instructions },
            { role: "user", content: input.text },
          ],
        }),
      };
  }
}
async function request(provider: Provider, input: Input, model: string) {
  if (provider === "anthropic") {
    if (input.kind !== "chat") throw new ModelError("incompatible");
    return {
      path: "messages",
      body: JSON.stringify({
        model,
        max_tokens: 4096,
        system: input.instructions,
        messages: [{ role: "user", content: input.text }],
      }),
    };
  }
  if (provider !== "gemini") return compatibleRequest(input, model, provider);
  const name = "models/" + model.replace(/^models\//, "");
  if (input.kind === "embedding") {
    return {
      path: name + ":batchEmbedContents",
      body: JSON.stringify({
        requests: input.texts.map((text) => ({ model: name, content: { parts: [{ text }] } })),
      }),
    };
  }
  const content =
    input.kind === "chat"
      ? {
          systemInstruction: { parts: [{ text: input.instructions }] },
          contents: [{ role: "user", parts: [{ text: input.text }] }],
        }
      : {
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "Transcris fidèlement les propos en français sans commentaire, sans résumer ni compléter.",
                },
                { inlineData: await inlineAudio(input.audio) },
              ],
            },
          ],
        };
  return { path: name + ":generateContent", body: JSON.stringify(content) };
}

// Leave room for base64 expansion and the prompt within a 20 MB inline request.
async function inlineAudio(audio: Blob) {
  const format = audio.type.split(";")[0]?.trim();
  const mimeType = format === "audio/mp4" ? "audio/m4a" : format;
  if (
    !mimeType ||
    !/^audio\/(wav|webm|mpeg|mp3|m4a|ogg|flac|aac|aiff|opus)$/.test(mimeType) ||
    audio.size === 0 ||
    audio.size > 14_000_000
  )
    throw new ModelError("incompatible");
  return { mimeType, data: Buffer.from(await audio.arrayBuffer()).toString("base64") };
}

function parse(provider: Provider, input: Input, data: unknown) {
  const text = z.string().trim().min(1);
  if (provider === "anthropic") {
    const { content, stop_reason } = z
      .object({
        content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
        stop_reason: z.string().nullish(),
      })
      .parse(data);
    if (stop_reason && !["end_turn", "stop_sequence"].includes(stop_reason))
      throw new ModelError("invalid");
    return text.parse(
      content
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join(""),
    );
  }
  if (provider === "gemini") {
    if (input.kind === "embedding") {
      const { embeddings } = z
        .object({
          embeddings: z
            .array(z.object({ values: z.array(z.number().finite()).min(1) }))
            .length(input.texts.length),
        })
        .parse(data);
      if (!embeddings.length || embeddings.some((e) => e.values.length !== embeddings[0]!.values.length))
        throw new ModelError("invalid");
      return embeddings.map((e) => e.values);
    }
    const candidate = z
      .object({
        candidates: z
          .array(
            z.object({
              finishReason: z.string().optional(),
              content: z.object({
                parts: z.array(
                  z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
                ),
              }),
            }),
          )
          .min(1),
      })
      .parse(data).candidates[0]!;
    if (candidate.finishReason && candidate.finishReason !== "STOP") throw new ModelError("invalid");
    return text.parse(
      candidate.content.parts
        .filter((p) => !p.thought)
        .map((p) => p.text)
        .join(""),
    );
  }
  if (input.kind === "embedding") {
    const { data: rows } = z
      .object({
        data: z
          .array(
            z.object({
              index: z.number().int().nonnegative(),
              embedding: z.array(z.number().finite()).min(1),
            }),
          )
          .length(input.texts.length),
      })
      .parse(data);
    rows.sort((a, b) => a.index - b.index);
    if (
      !rows.length ||
      rows.some((row, i) => row.index !== i || row.embedding.length !== rows[0]!.embedding.length)
    )
      throw new ModelError("invalid");
    return rows.map((row) => row.embedding);
  }
  if (input.kind === "audio") return z.object({ text }).parse(data).text;
  return z
    .object({ choices: z.array(z.object({ message: z.object({ content: text }) })).min(1) })
    .parse(data).choices[0]!.message.content;
}
export type KeyStore = (
  operation: "list" | "read" | "save" | "forget",
  provider?: RemoteProvider,
  key?: string,
) => Promise<string>;

export class AIRouter {
  private store?: KeyStore;
  private saved = new Set<RemoteProvider>();
  private updating = new Set<RemoteProvider>();
  private keyStorage?: Connections["keyStorage"];

  private legacy?: KeyStore;
  async attachKeyStore(store: KeyStore, legacy?: KeyStore) {
    this.legacy = legacy;
    try {
      const accounts = (await store("list")).split(",");
      this.saved = new Set(
        remoteProviderSchema.options.filter((id) => id !== "custom" && accounts.includes(id)),
      );
      this.store = store;
      this.keyStorage = "available";
    } catch {
      this.keyStorage = "unavailable";
    }
  }

  async changeKey(change: KeyChange) {
    const id = change.provider;
    if (this.updating.has(id)) throw new ModelError("incompatible");
    if (!("action" in change)) return this.setTemporaryKey(id, change.key);
    const status = this.connections()[id];
    if (!this.store || id === "custom" || status === "server" || status === "noEndpoint")
      throw new ModelError("incompatible");
    this.updating.add(id);
    try {
      if (change.action === "forget") {
        if (status !== "saved") throw new ModelError("incompatible");
        await this.store("forget", id);
        this.saved.delete(id);
      } else {
        if (change.action === "import" && (status !== "missing" || !this.legacy))
          throw new ModelError("incompatible");
        const key =
          change.action === "save"
            ? change.key
            : change.action === "import"
              ? await this.legacy!("read", id)
              : this.temporaryKeys.get(id);
        if (!key) throw new ModelError("incompatible");
        await this.store("save", id, key);
        this.saved.add(id);
        this.temporaryKeys.delete(id);
      }
      return this.connections();
    } finally {
      this.updating.delete(id);
    }
  }

  private readonly endpoints: Targets;
  private readonly whisper: Whisper;
  // Temporary keys never enter the settings, DB, browser storage or the provider catalog.
  private readonly temporaryKeys = new Map<string, string>();
  constructor(
    env: NodeJS.ProcessEnv = process.env,
    private readonly transport: typeof fetch = fetch,
  ) {
    this.endpoints = targets(env);
    this.whisper = new Whisper(env);
  }
  catalog(): Catalog {
    return Object.fromEntries(
      providerIds.map((id) => [
        id,
        id === "whisper"
          ? this.whisper.ready()
          : !!this.endpoints[id] && (providers[id].local || !!this.endpoints[id]?.key),
      ]),
    ) as Catalog;
  }
  connections(): Connections {
    const states = {} as Connections;
    for (const id of remoteProviderSchema.options) {
      const endpoint = this.endpoints[id];
      if (!endpoint) states[id] = "noEndpoint";
      else if (endpoint.key) states[id] = "server";
      else if (this.saved.has(id)) states[id] = "saved";
      else if (this.temporaryKeys.has(id)) states[id] = "temporary";
      else states[id] = "missing";
    }
    if (this.keyStorage) states.keyStorage = this.keyStorage;
    if (this.legacy) states.canImport = true;
    return states;
  }
  setTemporaryKey(id: RemoteProvider, key: string | null) {
    const status = this.connections()[id];
    if (status !== "temporary" && status !== "missing") throw new ModelError("incompatible");
    if (key === null) this.temporaryKeys.delete(id);
    else this.temporaryKeys.set(id, key);
    return this.connections();
  }
  private async connection(settings: AI, task: Task) {
    const parsed = aiSchema.safeParse(settings);
    if (!parsed.success) throw new ModelError("incompatible");
    const route = parsed.data.routes[task];
    if (!route) throw new ModelError("disabled");
    const { provider, model } = route;
    const target = this.endpoints[provider];
    if (!target) throw new ModelError("unconfigured");
    const headers: Record<string, string> = {};
    let key = target.key;
    if (!key && !providers[provider].local) {
      const id = provider as RemoteProvider;
      key = this.temporaryKeys.get(id);
      if (this.saved.has(id)) {
        try {
          key = await this.store!("read", id);
        } catch {
          throw new ModelError("unconfigured");
        }
      }
    }
    if (!providers[provider].local && !key) throw new ModelError("unconfigured");
    if (key && provider === "anthropic") {
      headers["x-api-key"] = key;
      headers["anthropic-version"] = "2023-06-01";
    } else if (key && provider === "gemini") headers["x-goog-api-key"] = key;
    else if (key) headers.Authorization = "Bearer " + key;
    return { base: target.base, provider, model, headers };
  }

  // Check access to a transcription model without uploading or creating any recording.
  async checkAudioModel(settings: AI) {
    if (settings.routes.transcribe?.provider === "whisper") {
      if (!aiSchema.safeParse(settings).success) throw new ModelError("incompatible");
      if (!this.whisper.ready()) throw new ModelError("unconfigured");
      return;
    }
    const { base, provider, model, headers } = await this.connection(settings, "transcribe");
    if (provider !== "openai" && provider !== "gemini") throw new ModelError("incompatible");
    const id = provider === "gemini" ? model.replace(/^models\//, "") : model;
    const data = await this.send(
      base + "/models/" + encodeURIComponent(id),
      { method: "GET", headers },
      10000,
    );
    const schema =
      provider === "gemini"
        ? z.object({
            name: z.string().min(1),
            supportedGenerationMethods: z
              .array(z.string())
              .refine((methods) => methods.includes("generateContent")),
          })
        : z.object({ id: z.string().min(1) });
    if (!schema.safeParse(data).success) throw new ModelError("invalid");
  }

  async run(settings: AI, task: Task, input: Input): Promise<string | number[][]> {
    if (tasks[task].kind !== input.kind) throw new ModelError("incompatible");
    if (input.kind === "audio" && settings.routes.transcribe?.provider === "whisper") {
      await this.checkAudioModel(settings);
      try {
        return await this.whisper.transcribe(input.audio);
      } catch {
        throw new ModelError("unavailable");
      }
    }
    const { base, provider, model, headers } = await this.connection(settings, task);
    const { path, body } = await request(provider, input, model);
    if (typeof body === "string") headers["Content-Type"] = "application/json";
    const data = await this.send(
      base + "/" + path,
      { method: "POST", headers, body },
      input.kind === "audio" || task === "extract_pops"
        ? 420000
        : task === "suggest_keyword" ||
            task === "choose_illustration" ||
            task === "summarize_group" ||
            task === "edit_content"
          ? 90000
          : 30000,
    );
    try {
      if (path === "responses") {
        const response = z
          .object({
            status: z.literal("completed"),
            output: z.array(
              z.object({
                type: z.string(),
                content: z
                  .array(z.object({ type: z.literal("output_text"), text: z.string() }))
                  .optional(),
              }),
            ),
          })
          .parse(data);
        return z
          .string()
          .trim()
          .min(1)
          .parse(
            response.output
              .filter((x) => x.type === "message")
              .flatMap((x) => x.content ?? [])
              .map((x) => x.text)
              .join(""),
          );
      }
      return parse(provider, input, data);
    } catch {
      throw new ModelError("invalid");
    }
  }

  private async send(url: string, init: RequestInit, timeout: number): Promise<unknown> {
    let response: Response;
    try {
      response = await this.transport(url, {
        ...init,
        redirect: "error",
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new ModelError("unavailable");
    }
    // Never return a provider error message containing confidential payloads or credentials.
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      if (response.status === 429) throw new RateLimitError(response.headers.get("retry-after"));
      throw new ModelError("unavailable");
    }
    try {
      return await response.json();
    } catch {
      throw new ModelError("invalid");
    }
  }
}
