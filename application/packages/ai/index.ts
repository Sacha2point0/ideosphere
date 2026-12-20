import { z } from "zod";
import {
  aiSchema,
  providers,
  providerIds,
  tasks,
  type AI,
  type Catalog,
  type Provider,
  type Task,
} from "../contracts";

type Endpoint = { base: string; key?: string };
type Targets = Partial<Record<Provider, Endpoint>>;
export type Input =
  | { kind: "chat"; instructions: string; text: string }
  | { kind: "embedding"; texts: string[] }
  | { kind: "audio"; audio: Blob; filename: string };

export class ModelError extends Error {
  constructor(
    public readonly code: "disabled" | "unconfigured" | "incompatible" | "unavailable" | "invalid",
  ) {
    super(code);
  }
}

// Only server configuration defines destinations. Never accept a URL from a browser or model.
function endpoint(
  base: string | undefined,
  key: string | undefined,
  local: boolean,
): Endpoint | undefined {
  if (!base || (!local && !key)) return;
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
    openai: endpoint("https://api.openai.com/v1", env.OPENAI_API_KEY, false),
    mistral: endpoint("https://api.mistral.ai/v1", env.MISTRAL_API_KEY, false),
    custom: endpoint(env.CUSTOM_AI_BASE_URL, env.CUSTOM_AI_KEY, false),
  };
}
function request(input: Input, model: string) {
  switch (input.kind) {
    case "audio": {
      const body = new FormData();
      body.set("file", input.audio, input.filename);
      body.set("model", model);
      body.set("language", "fr");
      return { path: "audio/transcriptions", body };
    }
    case "embedding":
      return { path: "embeddings", body: JSON.stringify({ model, input: input.texts }) };
    case "chat":
      return {
        path: "chat/completions",
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: input.instructions },
            { role: "user", content: input.text },
          ],
        }),
      };
  }
}
function parse(input: Input, data: unknown) {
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
  const text = z.string().trim().min(1);
  if (input.kind === "audio") return z.object({ text }).parse(data).text;
  return z
    .object({ choices: z.array(z.object({ message: z.object({ content: text }) })).min(1) })
    .parse(data).choices[0]!.message.content;
}
export class AIRouter {
  private readonly endpoints: Targets;
  constructor(
    env: NodeJS.ProcessEnv = process.env,
    private readonly transport: typeof fetch = fetch,
  ) {
    this.endpoints = targets(env);
  }
  catalog(): Catalog {
    return Object.fromEntries(providerIds.map((id) => [id, !!this.endpoints[id]])) as Catalog;
  }
  async run(settings: AI, task: Task, input: Input): Promise<string | number[][]> {
    const parsed = aiSchema.safeParse(settings);
    if (!parsed.success || tasks[task].kind !== input.kind) throw new ModelError("incompatible");
    const route = parsed.data.routes[task];
    if (!route) throw new ModelError("disabled");
    const target = this.endpoints[route.provider];
    if (!target) throw new ModelError("unconfigured");
    if (parsed.data.localOnly && !providers[route.provider].local) throw new ModelError("incompatible");
    const { path, body } = request(input, route.model);
    const headers: Record<string, string> = {};
    if (target.key) headers.Authorization = "Bearer " + target.key;
    if (typeof body === "string") headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await this.transport(target.base + "/" + path, {
        method: "POST",
        headers,
        body,
        redirect: "error",
        signal: AbortSignal.timeout(input.kind === "audio" ? 120000 : 30000),
      });
    } catch {
      throw new ModelError("unavailable");
    }
    // Never return a provider error message containing confidential payloads or credentials.
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new ModelError("unavailable");
    }
    try {
      return parse(input, await response.json());
    } catch {
      throw new ModelError("invalid");
    }
  }
}
