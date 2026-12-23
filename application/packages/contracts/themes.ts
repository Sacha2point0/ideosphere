import { z } from "zod";
import type { Group } from "./groups";
import type { Pop } from "./collect";

export const symbols = [
  "Savoir-faire",
  "Temps",
  "Énergie",
  "Vérification",
  "Protection",
  "Métiers",
  "Échanges",
  "Connexions",
  "Budget",
  "Règles",
  "Bureautique",
  "Animation",
  "Planification",
  "Objectifs",
  "Coopération",
  "Créativité",
  "Supports visuels",
  "Décision",
  "Progression",
] as const;
export const themeContent = z.strictObject({
  title: z.string().trim().min(1).max(120),
  symbol: z
    .number()
    .int()
    .min(0)
    .max(symbols.length - 1),
  bullets: z
    .array(
      z.strictObject({
        text: z.string().trim().min(1).max(3000),
        ids: z.array(z.uuid()).min(1).max(5000),
      }),
    )
    .min(1)
    .max(5000),
  prose: z.string().trim().min(1).max(2000000),
});
export type Content = z.infer<typeof themeContent>;
const field = z.enum(["title", "bullet", "prose"]);
const contextRevision = z.number().int().nonnegative();
export const actions = {
  shorten: "Plus synthétique",
  expand: "Plus détaillé",
  rewrite: "Reformuler",
  instruct: "Consigne libre",
} as const;
const action = z.enum(["shorten", "expand", "rewrite", "instruct"]);
export type Action = z.infer<typeof action>;
export type EditField = z.infer<typeof field>;
export type EditOrigin = {
  field: EditField;
  index?: number;
  action: Action | "dictation";
  at: number;
  model?: string;
  modelRevision?: number;
  contextRevision?: number;
  prompt?: string;
  references?: string[];
  adjusted?: boolean;
};
export const manualTheme = z.strictObject({
  target: z
    .strictObject({ group: z.number().int().positive(), version: z.number().int().positive() })
    .optional(),
  title: themeContent.shape.title,
  prose: z.string().trim().max(2000000),
  bullets: z.array(z.string().trim().min(1).max(3000)).max(5000),
});
export type ThemeVersion = Content & {
  manual?: true;
  group: number;
  version: number;
  at: number;
  method: "draft" | "model" | "edit" | "restore" | "illustrate" | "undo" | "redo";
  restoredFrom?: number;
  edits?: EditOrigin[];
  contextRevision?: number;
  prompt?: string;
  modelRevision?: number;
  sourceVersions?: Record<string, number>;
  model?: string;
  illustrationModel?: string;
  sources: { id: string; text: string }[];
};
export type Themes = Record<number, ThemeVersion[]>;
// Manual themes share the numbering of groups, but never participate in board operations.
export function themeGroups(groups: Group[], themes: Themes = {}) {
  return groups.concat(
    Object.values(themes).flatMap((versions) => {
      const t = versions.at(-1);
      return t?.manual ? [{ number: t.group, ids: [], links: [] }] : [];
    }),
  );
}
// Undo and redo copy an existing step, whereas an explicit restore starts a new branch.
export function themeStep(version: ThemeVersion) {
  return version.method === "undo" || version.method === "redo"
    ? (version.restoredFrom ?? version.version)
    : version.version;
}

// The version log is append-only. Replay cursor movements without treating them
// as new edits, including after a restart or a change of facilitator.
export function themeHistory(versions: readonly ThemeVersion[]) {
  const steps: ThemeVersion[] = [];
  let cursor = -1;
  for (const version of versions) {
    if (version.method === "undo") cursor--;
    else if (version.method === "redo") cursor++;
    else {
      steps.length = ++cursor;
      steps.push(version);
    }
  }
  return { undo: steps[cursor - 1], redo: steps[cursor + 1] };
}
const base = {
  group: z.number().int().positive(),
  version: z.number().int().nonnegative(),
};
const basis = {
  ...base,
  contextRevision: contextRevision.optional(),
  members: z.record(z.uuid(), z.number().int().positive()),
  title: z.string().max(100),
  question: z.string().max(500),
};
const edit = z
  .strictObject({
    field,
    index: z.number().int().nonnegative().optional(),
    origin: z.union([z.literal("dictation"), z.string().uuid()]),
  })
  .refine((e) => (e.field === "bullet") === (e.index !== undefined));
export type AppliedEdit = z.infer<typeof edit>;
export const rewriteRequest = z
  .strictObject({
    ...base,
    field,
    action,
    version: z.number().int().positive(),
    contextRevision,
    modelRevision: z.number().int().positive(),
    confirmRemote: z.boolean(),
    ids: z.array(z.uuid()).min(1).max(5000).optional(),
    text: z.string().trim().min(1).max(16000),
    instruction: z.string().trim().min(1).max(600).optional(),
  })
  .refine(
    (r) =>
      (r.field === "bullet") === (r.ids !== undefined) &&
      (r.action === "instruct") === (r.instruction !== undefined) &&
      (r.field !== "title" || r.text.length <= 120) &&
      (r.field !== "bullet" || r.text.length <= 3000),
  );
export type RewriteRequest = z.infer<typeof rewriteRequest>;
export type Proposal = { text: string; origin: string; references: string[] };
export const rewriteThemeRequest = z
  .strictObject({
    ...base,
    version: z.number().int().positive(),
    action,
    contextRevision,
    modelRevision: z.number().int().positive(),
    confirmRemote: z.boolean(),
    instruction: z.string().trim().min(1).max(600).optional(),
  })
  .refine((r) => (r.action === "instruct") === (r.instruction !== undefined));
export type RewriteThemeRequest = z.infer<typeof rewriteThemeRequest>;
export type ThemeProposal = { content: Content; edits: AppliedEdit[] };
export const themeRequest = z.discriminatedUnion("method", [
  z.strictObject({
    ...basis,
    method: z.literal("model"),
    modelRevision: z.number().int().positive(),
    confirmRemote: z.boolean(),
  }),
  z.strictObject({
    ...base,
    method: z.literal("edit"),
    content: themeContent,
    edits: z.array(edit).max(5002).optional(),
  }),
  z.strictObject({
    ...base,
    method: z.literal("illustrate"),
    modelRevision: z.number().int().positive(),
    confirmRemote: z.boolean(),
  }),
  z.strictObject({ ...base, method: z.literal("restore"), from: z.number().int().positive() }),
  z.strictObject({ ...base, method: z.literal("undo") }),
  z.strictObject({ ...base, method: z.literal("redo") }),
]);
export type ThemeRequest = z.infer<typeof themeRequest>;
export function outdated(theme: ThemeVersion, group: Group, byId: ReadonlyMap<string, Pop>) {
  const ids = new Set(group.ids);
  return (
    ids.size !== theme.sources.length ||
    theme.sources.some((s) => !ids.has(s.id) || byId.get(s.id)?.text !== s.text)
  );
}
