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
];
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
export type ThemeVersion = Content & {
  group: number;
  version: number;
  at: number;
  method: "draft" | "model" | "edit";
  model?: string;
  sources: { id: string; text: string }[];
};
export type Themes = Record<number, ThemeVersion[]>;
const base = {
  group: z.number().int().positive(),
  version: z.number().int().nonnegative(),
};
const basis = {
  ...base,
  members: z.record(z.uuid(), z.number().int().positive()),
  title: z.string().max(100),
  question: z.string().max(500),
};
export const themeRequest = z.discriminatedUnion("method", [
  z.strictObject({ ...basis, method: z.literal("draft") }),
  z.strictObject({
    ...basis,
    method: z.literal("model"),
    profileRevision: z.number().int().positive(),
    confirmRemote: z.boolean(),
  }),
  z.strictObject({ ...base, method: z.literal("edit"), content: themeContent }),
]);
export type ThemeRequest = z.infer<typeof themeRequest>;
export function outdated(theme: ThemeVersion, group: Group, byId: ReadonlyMap<string, Pop>) {
  const ids = new Set(group.ids);
  return (
    ids.size !== theme.sources.length ||
    theme.sources.some((s) => !ids.has(s.id) || byId.get(s.id)?.text !== s.text)
  );
}
