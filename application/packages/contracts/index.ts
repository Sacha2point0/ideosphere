import { z } from "zod";

export const fonts = {
  anton: "Anton",
  dm: "DM Sans",
  manrope: "Manrope",
  fraunces: "Fraunces",
} as const;

export const colors = {
  background: "Fond",
  words: "Mots-clés",
  highlight: "Sélection",
  ink: "Texte",
} as const;
export type Color = keyof typeof colors;
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const font = z.enum(["anton", "dm", "manrope", "fraunces"]);
export const groupColorCount = 11;
export const themeSchema = z.strictObject({
  background: hex,
  groups: z.array(hex).length(groupColorCount).optional(),
  words: hex,
  highlight: hex,
  ink: hex,
  heading: font,
  body: font.exclude(["anton"]),
});
export type Theme = z.infer<typeof themeSchema>;
export const original: Theme = {
  background: "#23002B",
  words: "#E894FF",
  highlight: "#93FFE4",
  ink: "#FFFFFF",
  heading: "anton",
  body: "dm",
};
function luminance(color: string) {
  const values = [1, 3, 5]
    .map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return values[0]! * 0.2126 + values[1]! * 0.7152 + values[2]! * 0.0722;
}
export function contrast(a: string, b: string) {
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function lowContrast(t: Theme) {
  return (["words", "highlight", "ink"] as const).filter((key) => contrast(t[key], t.background) < 4.5);
}

export const tasks = {
  transcribe: { label: "Transcrire l’audio", kind: "audio" },
  extract_pops: { label: "Extraire les pops", kind: "chat" },
  suggest_keyword: { label: "Extraire le mot-clé", kind: "chat" },
  embed_pops: { label: "Rapprocher les idées", kind: "embedding" },
  summarize_group: { label: "Synthétiser un groupe", kind: "chat" },
  choose_illustration: { label: "Choisir l’illustration", kind: "chat" },
  edit_content: { label: "Reformuler un texte", kind: "chat" },
  fill_form: { label: "Compléter une fiche", kind: "chat" },
} as const;
export type Task = keyof typeof tasks;
export const taskIds = Object.keys(tasks) as Task[];
export const whisperModel = "large-v3-turbo-q5_0";
export const providers = {
  whisper: { label: "Whisper local", local: true, kinds: ["audio"] },
  ollama: { label: "Ollama", local: true, kinds: ["chat", "embedding"] },
  local: { label: "Autre service local", local: true, kinds: ["chat", "embedding", "audio"] },
  anthropic: { label: "Anthropic (Claude)", local: false, kinds: ["chat"] },
  openai: { label: "OpenAI", local: false, kinds: ["chat", "embedding", "audio"] },
  gemini: { label: "Google Gemini", local: false, kinds: ["chat", "embedding", "audio"] },
  mistral: { label: "Mistral", local: false, kinds: ["chat", "embedding"] },
  kimi: { label: "Kimi (Moonshot)", local: false, kinds: ["chat"] },
  custom: { label: "Autre API compatible OpenAI", local: false, kinds: ["chat", "embedding", "audio"] },
} as const;
export type Provider = keyof typeof providers;
export const providerIds = Object.keys(providers) as Provider[];
export const taskSchema = z.enum(taskIds);
export const modelSchema = z
  .string()
  .trim()
  .min(1)
  .max(140)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]*$/);
const routeSchema = z.strictObject({ provider: z.enum(providerIds), model: modelSchema });
export type Route = z.infer<typeof routeSchema>;
export function allows(task: Task, provider: Provider, localOnly: boolean) {
  const item = providers[provider];
  return (!localOnly || item.local) && item.kinds.some((kind) => kind === tasks[task].kind);
}
export const aiSchema = z
  .strictObject({
    localOnly: z.boolean(),
    routes: z.record(taskSchema, routeSchema.nullable()),
  })
  .superRefine(({ routes, localOnly }, ctx) => {
    for (const task of taskIds) {
      const route = routes[task];
      if (!route) continue;
      if (
        !allows(task, route.provider, localOnly) ||
        (route.provider === "whisper" && route.model !== whisperModel) ||
        (route.provider === "gemini" &&
          !/^(?:models\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(route.model)) ||
        (providers[route.provider].local && /(?:^|[-:/])cloud(?:$|[-:/])/i.test(route.model))
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["routes", task],
          message: "Modèle ou fournisseur incompatible.",
        });
      }
    }
  });
export type AI = z.infer<typeof aiSchema>;
export function manual(): AI {
  return { localOnly: true, routes: Object.fromEntries(taskIds.map((t) => [t, null])) as AI["routes"] };
}
export const collectTasks: readonly Task[] = [
  "suggest_keyword",
  "embed_pops",
  "summarize_group",
  "choose_illustration",
];
export const localModels = { chat: "qwen3.5:4b-mlx", embedding: "qwen3-embedding:0.6b" };
export function localCollect(): AI {
  const ai = manual();
  for (const task of collectTasks) {
    ai.routes[task] = {
      provider: "ollama",
      model: tasks[task].kind === "embedding" ? localModels.embedding : localModels.chat,
    };
  }
  ai.routes.edit_content = { provider: "ollama", model: localModels.chat };
  return ai;
}
export const nameSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[^\u0000-\u001F\u007F]+$/);
const revision = z.number().int().positive();
export const charterSchema = z.strictObject({
  name: nameSchema,
  theme: themeSchema.refine((t) => !lowContrast(t).length),
});
export const updateCharterSchema = charterSchema.extend({ revision });
export type Charter = z.infer<typeof updateCharterSchema> & { id: string };
export const modelSettingsSchema = z.strictObject({
  revision,
  ai: aiSchema.refine(
    (ai) => collectTasks.every((task) => !!ai.routes[task]),
    "Choisissez un modèle pour chaque tâche de Collect.",
  ),
});
export type ModelSettings = z.infer<typeof modelSettingsSchema>;
export const primaryProviders = ["anthropic", "openai", "gemini"] as const;
export type PrimaryProvider = (typeof primaryProviders)[number];
export const remoteProviderSchema = z.enum([...primaryProviders, "mistral", "kimi", "custom"]);
export type RemoteProvider = z.infer<typeof remoteProviderSchema>;
const keyInput = z.strictObject({
  provider: remoteProviderSchema,
  key: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .regex(/^[!-~]+$/)
    .nullable(),
});
export const keyChangeSchema = z.union([
  keyInput,
  keyInput.extend({ key: keyInput.shape.key.unwrap(), action: z.literal("save") }),
  z.strictObject({ provider: remoteProviderSchema, action: z.enum(["remember", "forget", "import"]) }),
]);
export type KeyChange = z.infer<typeof keyChangeSchema>;
export type KeyStatus = "saved" | "server" | "temporary" | "missing" | "noEndpoint";
export type Connections = Record<RemoteProvider, KeyStatus> & {
  keyStorage?: "available" | "unavailable";
  canImport?: boolean;
};
export type Catalog = Record<Provider, boolean>;
export type Bootstrap = {
  desktop?: boolean;
  charters: Charter[];
  models: ModelSettings;
  configured: Catalog;
};
