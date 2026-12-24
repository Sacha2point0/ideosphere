import { z } from "zod";
import { nameSchema, type Theme } from "./index";
import { structureCommand, type Board } from "./groups";
import type { Themes } from "./themes";

export const sessionFields = z.strictObject({
  title: z.string().trim().min(1).max(100),
  question: z.string().trim().max(500),
  minutes: z.number().int().min(0).max(240),
  context: z
    .string()
    .trim()
    .max(3000)
    .refine((t) => !t.includes("\0"))
    .optional(),
});
export type Fields = z.infer<typeof sessionFields>;
const charterRef = z.strictObject({ id: z.uuid(), revision: z.number().int().positive() });
export const createSession = sessionFields.extend({
  charterId: z.uuid(),
  charterRevision: charterRef.shape.revision.optional(),
  open: z.boolean(),
});
export const identify = z.strictObject({ alias: nameSchema });
const writing = z
  .string()
  .max(400)
  .refine((value) => value.trim().length > 0 && !value.includes("\0"));
const requestId = z.string().regex(/^[a-f0-9]{32}$/);
export const submission = z.strictObject({
  // Older phones can submit only to the original collection.
  channel: z
    .string()
    .regex(/^(initial|[a-f0-9]{32})$/)
    .default("initial"),
  token: z.string().regex(/^[a-f0-9]{48}$/),
  requestId,
  text: writing,
});
const keyword = z.string().trim().min(1).max(36);
const id = z.uuid();
export const command = z.discriminatedUnion("type", [
  structureCommand,
  z.strictObject({ type: z.literal("status"), open: z.boolean() }),
  z.strictObject({
    type: z.literal("configure"),
    ...sessionFields.shape,
    charter: charterRef.optional(),
    contextRevision: z.number().int().nonnegative().optional(),
  }),
  z.strictObject({
    type: z.literal("timer"),
    action: z.enum(["start", "pause", "reset", "plus", "minus"]),
  }),
  z.strictObject({ type: z.literal("write"), requestId, text: writing }),
  z.strictObject({
    type: z.literal("edit"),
    id,
    text: writing,
    keyword,
    version: z.number().int().positive(),
  }),
  z.strictObject({
    type: z.literal("remove"),
    id,
    deleted: z.boolean(),
    archive: z.array(z.number().int().positive()).optional(),
  }),
  z.strictObject({
    type: z.literal("read"),
    ids: z.array(id).min(1).max(5000),
    detail: z.union([z.boolean(), z.literal("toggle")]),
  }),
  z.strictObject({
    type: z.literal("position"),
    id,
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
]);
export type Command = z.infer<typeof command>;
export type Timer = { remaining: number; until: number | null };
export type PublicSession = Omit<Fields, "context"> & {
  channel: string;
  weather?: boolean;
  sheet?: import("./sheet").SheetInfo;
  poll?: import("./poll").Poll;
  mobileAudio?: boolean;
  mobileLive?: boolean;
  mobileText?: boolean;
  theme: Theme;
  status: "ready" | "open" | "closed";
  timer: Timer;
  revision: number;
  now: number;
};
export type Pop = {
  id: string;
  keyword: string;
  text: string;
  phone?: number;
  author: string;
  source: string;
  recording?: {
    id: string;
    transcriber: string;
    extractor: string;
    quotes: string[];
    spans?: [number, number][];
    seconds?: number;
  };
  at: number;
  version: number;
  detail: boolean;
  deleted: boolean;
  position?: { x: number; y: number };
};
export type HostSession = PublicSession & {
  workshopTitle: string;
  direct?: {
    id: string;
    author: string;
    pending: number;
    paused?: boolean;
    seconds: number;
    stage: "queued" | "transcribing" | "extracting" | "waiting" | "failed" | "settings";
  }[];
  recordings: import("./audio").MobileRecording[];
  agendaId?: string;
  activityId?: string;
  context: string;
  contextRevision: number;
  keywords: { waiting: number; retry: string[]; confirmation: string[] };
  themes: Themes;
  board: Board;
  id: string;
  code: string;
  charterId: string;
  charterName: string;
  charterRevision: number;
  pops: Pop[];
  created: number;
  participants: number;
  sharing: string | null;
  otherShare: { title: string; version: string } | null;
  hasNetwork: boolean;
  online?: boolean;
  lan?: { addresses: string[]; address?: string };
};
export type SessionItem = Pick<
  HostSession,
  "id" | "title" | "status" | "created" | "question" | "charterId" | "charterName"
> & { count: number; shared: boolean; activities?: number };
export function remaining(timer: Timer, now: number) {
  return Math.max(0, timer.until === null ? timer.remaining : timer.until - now);
}
export function adjustTimer(timer:Timer, minutes:number, action:Extract<Command,{type:"timer"}>["action"], now:number):Timer {
  const left=remaining(timer,now);
  if(action==="reset")return {remaining:minutes*60000,until:null}
  if(action==="pause")return {remaining:left,until:null}
  if(action==="start")return {remaining:left,until:left?now+left:null}
  const amount=Math.max(0,Math.min(24*3600000,left+(action==="plus"?60000:-60000)))
  return {remaining:amount,until:timer.until!==null&&left>0&&amount>0?now+amount:null}
}
export function timeLabel(ms: number) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  if (!seconds) return "Temps écoulé";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    (seconds >= 3600 ? pad(Math.floor(seconds / 3600)) + ":" : "") +
    pad(Math.floor(seconds / 60) % 60) +
    ":" +
    pad(seconds % 60)
  );
}
