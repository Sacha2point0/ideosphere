import type { Activity } from "./agenda";
export type SheetInfo = Pick<
  Activity,
  "fields" | "hints" | "subjects" | "groups" | "audio" | "text" | "title" | "prompt" | "template"
> & {
  activity: string;
  linkId: string;
  run: string;
  open: boolean;
  people: number[];
  until: number | null;
};
export type Entry = { text: string; source?: string; author: string; at: number };
export type Cell = Entry & { version: number; undo: boolean; redo: boolean };
export type Proposal = { id: string; field: number; text: string; source: string; version: number };
export type SheetTopic = {
  key: string;
  name: string;
  title: string;
  ideas: string[];
  pops: string[];
  rank?: number;
  result?: string;
};
export type TopicSet = { source?: string; id: string; label: string; items: SheetTopic[] };
export type GroupSheet = {
  description?: string;
  set?: string;
  topics?: SheetTopic[];
  cells: Cell[];
  suggestions: Proposal[];
};
export type SheetSnapshot = {
  channel: string;
  sharing: string | null;
  removed?: string;
  planRevision: number;
  sets?: TopicSet[];
  now: number;
  revision: number;
  info: SheetInfo;
  groups: GroupSheet[];
};
export function subject(info: SheetInfo, i: number) {
  return info.subjects?.[i]?.trim() || "Groupe " + String(i + 1).padStart(2, "0");
}

// The fragment stays in the browser so the workshop invitation route is unchanged.
export function sheetLink(url: string, run: string, index: number) {
  return url + "#fiche=" + run + "&groupe=" + (index + 1);
}
export function linkedGroup(hash: string, run: string, groups: number) {
  const params = new URLSearchParams(hash.slice(1));
  const n = Number(params.get("groupe"));
  if (params.get("fiche") === run && Number.isInteger(n) && n >= 1 && n <= groups) return n - 1;
}
