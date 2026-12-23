import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import {
  remaining,
  type Pop,
  type Command,
  type PublicSession,
  type Fields,
} from "../../packages/contracts/collect";
import type { Charter } from "../../packages/contracts";
import type { Themes } from "../../packages/contracts/themes";
import { blankBoard, changeBoard, forgetMember, type StoredBoard } from "./groups";

type StoredPop = Pop & {
  authorId: string;
  requestId: string;
  history: { at: number; text: string; keyword: string }[];
};
export type WaitingIdea = Pick<
  StoredPop,
  "id" | "requestId" | "authorId" | "author" | "source" | "at"
> & { issue?: "failed" | "remote" };
export type SessionData = Omit<PublicSession, "revision" | "now" | "channel"> & {
  contexts?: { revision: number; title: string; question: string; context: string; at: number }[];
  polls?: import("./poll").StoredPoll[];
  agenda?: { revision: number; plan: import("../../packages/contracts/agenda").Plan; active?: string };
  parentId?: string;
  activityId?: string;
  inactive?: boolean;
  created: number;
  charterRevision: number;
  charterName: string;
  pops: StoredPop[];
  inbox?: WaitingIdea[];
  board?: StoredBoard;
  themes?: Themes;
};
export type Actor = { id: string; name: string };
export function workshopContext(data: SessionData) {
  return (
    data.contexts?.at(-1) ?? {
      revision: 0,
      title: data.title,
      question: data.question,
      context: "",
      at: data.created,
    }
  );
}
export function initialSession(charter: Charter, fields: Fields, open: boolean): SessionData {
  const created = Date.now();
  return {
    contexts: [
      {
        revision: fields.context ? 1 : 0,
        at: created,
        title: fields.title,
        question: fields.question,
        context: fields.context ?? "",
      },
    ],
    title: fields.title,
    question: fields.question,
    minutes: fields.minutes,
    theme: charter.theme,
    charterName: charter.name,
    charterRevision: charter.revision,
    status: open ? "open" : "ready",
    timer: { remaining: fields.minutes * 60000, until: null },
    created,
    pops: [],
  };
}
// The inbox is persisted before we acknowledge a phone. An entry only becomes
// visible on the projection after its AI label has been validated.
export function publishKeywords(data: SessionData, results: Map<string, string>) {
  data.inbox = data.inbox?.filter(({ issue, ...idea }) => {
    const keyword = results.get(idea.id);
    if (!keyword) return true;
    data.pops.push({
      ...idea,
      text: idea.source,
      keyword,
      detail: false,
      deleted: false,
      history: [],
      version: 1,
    });
    return false;
  });
}
export function apply(data: SessionData, cmd: Command, actor: Actor, now = Date.now()) {
  const clock = data.timer;
  const left = remaining(clock, now);
  switch (cmd.type) {
    case "structure":
      changeBoard((data.board ??= blankBoard()), data.pops, cmd.version, cmd.action, cmd.confirmed);
      return;
    case "status":
      data.status = cmd.open ? "open" : "closed";
      if (!cmd.open) data.timer = { remaining: left, until: null };
      return;
    case "configure": {
      const current = workshopContext(data);
      if ((cmd.contextRevision ?? 0) !== current.revision)
        throw new ConflictException("Le contexte de l’atelier a changé. Rouvrez les réglages.");
      const context = cmd.context ?? current.context;
      if (context !== current.context || cmd.title !== data.title || cmd.question !== data.question) {
        (data.contexts ??= [current]).push({
          revision: current.revision + 1,
          at: now,
          title: cmd.title,
          question: cmd.question,
          context,
        });
      }
      data.title = cmd.title;
      data.question = cmd.question;
      if (data.minutes !== cmd.minutes) {
        data.minutes = cmd.minutes;
        data.timer = { remaining: cmd.minutes * 60000, until: null };
      }
      return;
    }
    case "timer": {
      if (!data.minutes || data.status !== "open")
        throw new BadRequestException("Ouvrez une collecte avec minuteur.");
      if (cmd.action === "pause") data.timer = { remaining: left, until: null };
      else if (cmd.action === "reset") data.timer = { remaining: data.minutes * 60000, until: null };
      else if (cmd.action === "start") {
        if (!left) throw new BadRequestException("Prolongez ou réinitialisez le minuteur.");
        data.timer = { remaining: left, until: now + left };
      } else {
        const amount = Math.max(
          0,
          Math.min(24 * 3600000, left + (cmd.action === "plus" ? 60000 : -60000)),
        );
        data.timer = {
          remaining: amount,
          until: clock.until !== null && left > 0 && amount > 0 ? now + amount : null,
        };
      }
      return;
    }
    case "write": {
      const previous = [...data.pops, ...(data.inbox ?? [])].find(
        (p) => p.authorId === actor.id && p.requestId === cmd.requestId,
      );
      if (previous) {
        if (previous.source !== cmd.text)
          throw new ConflictException("Cette contribution a déjà été reçue avec un autre texte.");
        return { id: previous.id, duplicate: true };
      }
      if (data.status !== "open")
        throw new ConflictException("La collecte n’est pas ouverte. Votre idée reste en attente.");
      const id = randomUUID();
      (data.inbox ??= []).push({
        id,
        requestId: cmd.requestId,
        authorId: actor.id,
        author: actor.name,
        source: cmd.text,
        at: now,
      });
      return { id, duplicate: false };
    }
    case "read": {
      const selected = new Set(cmd.ids);
      const targets = data.pops.filter((p) => !p.deleted && selected.has(p.id));
      // Resolve against the latest saved view, including when two clicks precede a refresh.
      const show = cmd.detail === "toggle" ? targets.some((p) => !p.detail) : cmd.detail;
      for (const p of targets) p.detail = show;
      return;
    }
    default: {
      const pop = data.pops.find((p) => p.id === cmd.id);
      if (!pop) throw new NotFoundException("Pop introuvable.");
      if (cmd.type === "remove") {
        if (cmd.deleted && !pop.deleted && data.board) forgetMember(data.board, pop.id);
        pop.deleted = cmd.deleted;
        return;
      }
      if (pop.deleted) throw new ConflictException("Ce pop a été retiré.");
      if (cmd.type === "position") {
        const board = (data.board ??= blankBoard());
        changeBoard(board, data.pops, board.version, {
          kind: "move",
          positions: [{ id: pop.id, x: cmd.x, y: cmd.y }],
        });
        return;
      }
      if (pop.version !== cmd.version) throw new ConflictException("Ce pop a changé. Rouvrez sa fiche.");
      pop.history.push({ at: now, text: pop.text, keyword: pop.keyword });
      pop.keyword = cmd.keyword;
      pop.text = cmd.text;
      pop.version++;
    }
  }
}
