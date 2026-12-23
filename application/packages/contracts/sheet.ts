import type { Activity } from "./agenda";
export type SheetInfo = Pick<
  Activity,
  "fields" | "hints" | "subjects" | "groups" | "audio" | "text" | "title" | "prompt" | "template"
> & { run: string; open: boolean; people: number[]; until: number | null };
export type Entry = { text: string; source?: string; author: string; at: number };
export type Cell = Entry & { version: number; undo: boolean; redo: boolean };
export type Proposal = { id: string; field: number; text: string; source: string; version: number };
export type GroupSheet = { cells: Cell[]; suggestions: Proposal[] };
export type SheetSnapshot = {
  channel: string;
  now: number;
  revision: number;
  info: SheetInfo;
  groups: GroupSheet[];
};
export function subject(info: SheetInfo, i: number) {
  return info.subjects?.[i]?.trim() || "Groupe " + String(i + 1).padStart(2, "0");
}
