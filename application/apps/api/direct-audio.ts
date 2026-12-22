import { BadRequestException, ConflictException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type { Request } from "express";
import type { Store } from "./store";
import type { AIRouter } from "../../packages/ai";
import type { SessionData } from "./collect-domain";
import type { HostSession } from "../../packages/contracts/collect";
import { instructions, outputSchema, verifyPops } from "./audio";

type Block = {
  take_id: string;
  n: number;
  session: string;
  participant: string;
  model_revision: number;
  final: boolean;
  digest: string;
  pcm: Uint8Array | null;
  transcript: string | null;
  transcriber: string | null;
};
const active =
  "data->>'status'='open' AND data->>'mobileLive'='true' AND coalesce(data->>'inactive','false')='false'";
const size = 30 * 16000 * 2;

function wav(pcm: Uint8Array) {
  const b = Buffer.alloc(44 + pcm.length);
  b.write("RIFF");
  b.writeUInt32LE(36 + pcm.length, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(pcm.length, 40);
  b.set(pcm, 44);
  return new Blob([b], { type: "audio/wav" });
}

// Anchor the exact evidence to immutable transcript offsets, never to the keyword.
// A later occurrence of the very same words has a different position.
function locate(text: string, quotes: string[], offset: number) {
  return quotes.map((quote): [number, number] => {
    const i = text.lastIndexOf(quote);
    if (i < 0) throw Error();
    return [offset + i, offset + i + quote.length];
  });
}
function covered([a, b]: [number, number], seen: [number, number][]) {
  return seen.some(([c, d]) => Math.min(b, d) - Math.max(a, c) >= 0.8 * Math.min(b - a, d - c));
}
export class DirectAudio {
  private timer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private running = false;
  private again = false;
  constructor(
    private store: Store,
    private ai: AIRouter,
    private refresh: (id: string) => void,
  ) {}
  async start() {
    await this.store.query(
      "UPDATE direct_blocks SET stage='queued' WHERE stage IN ('transcribing','extracting')",
    );
    this.schedule();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
  expire() {
    return this.store.query(`DELETE FROM direct_blocks WHERE take_id IN (
      SELECT take_id FROM direct_blocks GROUP BY take_id HAVING max(received)<=now()-interval '24 hours')`);
  }
  async status(session: string) {
    return this.store.query<NonNullable<HostSession["direct"]>[number]>(
      `
      SELECT take_id AS id, sum(duration)::int AS seconds,
        coalesce((array_agg(stage ORDER BY n) FILTER (WHERE stage<>'done'))[1],'waiting') AS stage
      FROM direct_blocks WHERE session=$1 GROUP BY take_id
      HAVING NOT bool_or(final AND stage='done') ORDER BY min(received)`,
      [session],
    );
  }
  async retry(session: string, id: string) {
    const rows = await this.store.query(
      `UPDATE direct_blocks SET stage='queued',
      model_revision=(SELECT revision FROM model_settings WHERE singleton)
      WHERE session=$1 AND take_id=$2 AND stage IN ('failed','settings','queued')
      AND EXISTS(SELECT 1 FROM direct_blocks WHERE take_id=$2 AND stage IN ('failed','settings'))
      AND EXISTS(SELECT 1 FROM collect_sessions WHERE id=$1 AND ${active}) RETURNING n`,
      [session, id],
    );
    if (!rows.length)
      throw new ConflictException("Rouvrez cette collecte en direct pour relancer le traitement.");
    this.refresh(session);
    this.schedule();
    return { ok: true };
  }
  async receive(req: Request, session: string, participant: string) {
    const id = req.get("x-recording-id") ?? "",
      n = Number(req.get("x-live-index"));
    if (
      !/^[a-f0-9]{32}$/.test(id) ||
      !Number.isInteger(n) ||
      n < 0 ||
      n > 120 ||
      !req.is("application/octet-stream")
    )
      throw new BadRequestException("Lot audio non reconnu.");
    // One byte of framing makes even an empty end-of-stream marker unambiguous.
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const part of req) {
      total += part.length;
      if (total > size + 1) throw new BadRequestException("Lot trop long.");
      chunks.push(part);
    }
    const body = Buffer.concat(chunks),
      final = body[0] === 1,
      bytes = body.subarray(1);
    if (
      (!final && (body[0] !== 0 || bytes.length !== size)) ||
      bytes.length % 2 ||
      (n === 120 && (!final || bytes.length))
    )
      throw new BadRequestException("Lot audio incomplet.");
    const digest = createHash("sha256").update(body).digest("hex");
    await this.store.transaction(async (q) => {
      const [row] = await q(`SELECT id FROM collect_sessions WHERE id=$1 AND ${active} FOR UPDATE`, [
        session,
      ]);
      if (!row) throw new ConflictException("Le direct est fermé.");
      const [last] = await q<Block>(
        `SELECT session,participant,n,final,digest,model_revision FROM direct_blocks
        WHERE take_id=$1 AND n<=$2 ORDER BY n DESC LIMIT 1`,
        [id, n],
      );
      if (last && (last.session !== session || last.participant !== participant))
        throw new ConflictException();
      if (last?.n === n && last.digest === digest) return;
      if (last?.final || n !== (last?.n ?? -1) + 1)
        throw new ConflictException("Ordre des lots incorrect.");
      const [quota] = await q<{ count: number }>(
        `SELECT count(*)::int AS count FROM direct_blocks WHERE session=$1`,
        [session],
      );
      if (!quota || quota.count >= 1500)
        throw new ConflictException("Limite de la collecte audio atteinte.");
      await q(
        `INSERT INTO direct_blocks(take_id,n,session,participant,model_revision,final,duration,digest,pcm)
        VALUES($1,$2,$3,$4,coalesce(nullif($5::int,-1),(SELECT revision FROM model_settings WHERE singleton)),
        $6::int=1,$7,$8,decode($9,'hex'))`,
        [
          id,
          n,
          session,
          participant,
          last?.model_revision ?? -1,
          Number(final),
          Math.round(bytes.length / 32000),
          digest,
          bytes.toString("hex"),
        ],
      );
    });
    this.refresh(session);
    this.schedule();
    return { id, index: n, final };
  }
  private schedule() {
    if (this.stopped || this.timer) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.running = true;
      this.drain()
        .catch(() => {
          if (!this.stopped) console.error("Traitement du direct interrompu.");
        })
        .finally(() => {
          this.running = false;
          if (this.again) {
            this.again = false;
            this.schedule();
          }
        });
    }, 100);
    this.timer.unref();
  }
  private async drain() {
    while (!this.stopped) {
      const [job] = await this.store.query<Block>(`UPDATE direct_blocks SET stage='transcribing'
        WHERE (take_id,n)=(SELECT b.take_id,b.n FROM direct_blocks b WHERE b.stage='queued'
          AND NOT EXISTS(SELECT 1 FROM direct_blocks p WHERE p.take_id=b.take_id AND p.n<b.n AND p.stage<>'done')
          ORDER BY b.received LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`);
      if (!job) return;
      this.refresh(job.session);
      try {
        await this.process(job);
      } catch (e) {
        if (!this.stopped)
          await this.store.query("UPDATE direct_blocks SET stage=$3 WHERE take_id=$1 AND n=$2", [
            job.take_id,
            job.n,
            e instanceof BadRequestException ? "settings" : "failed",
          ]);
      }
      this.refresh(job.session);
    }
  }
  private async current(job: Block) {
    const [row] = await this.store.query<{ data: SessionData; alias: string }>(
      `
      SELECT data,alias FROM collect_sessions s JOIN collect_participants p ON p.id=$2
      WHERE s.id=$1 AND ${active}`,
      [job.session, job.participant],
    );
    if (!row || this.stopped) throw Error();
    const settings = await this.store.getModels();
    const { transcribe, extract_pops } = settings.ai.routes;
    if (settings.revision !== job.model_revision || !transcribe || !extract_pops)
      throw new BadRequestException();
    return { ...row, ai: settings.ai, transcribe, extract_pops };
  }
  private async process(job: Block) {
    const { take_id: id, n, session, final } = job;
    const initial = await this.current(job);
    if (job.transcript === null) {
      const pcm = job.pcm!;
      const value = pcm.some((x) => x !== 0)
        ? await this.ai.run(initial.ai, "transcribe", {
            kind: "audio",
            filename: "direct.wav",
            audio: wav(pcm),
          })
        : "";
      if (typeof value !== "string" || value.includes("\0")) throw Error();
      await this.store.query(
        "UPDATE direct_blocks SET transcript=$3,transcriber=$4,pcm=NULL WHERE take_id=$1 AND n=$2",
        [id, n, value.trim(), initial.transcribe.model],
      );
    }
    const { data, alias, ai, transcribe, extract_pops } = await this.current(job);
    const rows = await this.store.query<{ transcript: string }>(
      "SELECT transcript FROM direct_blocks WHERE take_id=$1 AND n<=$2 ORDER BY n",
      [id, n],
    );
    if (rows.length !== n + 1) throw Error();
    const parts = rows.map((r) => r.transcript);
    const starts: number[] = [];
    let length = 0;
    for (const part of parts) {
      starts.push(length);
      length += part.length + 1;
    }
    const first = final ? 0 : Math.max(0, n - 2),
      offset = starts[first]!;
    const text = parts.slice(first).join(" ");
    const prior = data.pops
      .filter((p) => p.recording?.id === id)
      .flatMap((p) => p.recording?.spans ?? []);
    const additions: SessionData["pops"] = [];
    if (text.trim() && (final || parts[n])) {
      await this.store.query("UPDATE direct_blocks SET stage='extracting' WHERE take_id=$1 AND n=$2", [
        id,
        n,
      ]);
      this.refresh(session);
      const raw = await this.ai.run(ai, "extract_pops", {
        kind: "chat",
        instructions:
          instructions +
          "\n" +
          (final
            ? "Relis toute la prise et ajoute seulement les idées complètes manquantes."
            : "Reporte les idées inachevées. Seules les idées nouvelles ou terminées dans le dernier lot sont attendues.") +
          " Conserve les occurrences distinctes. Les données JSON contiennent la transcription, le début du dernier lot en caractères et les extraits déjà traités avec leur position. Ignore ces extraits à leur emplacement uniquement. Ne cite que la transcription.",
        text: JSON.stringify({
          transcription: text,
          debutDernierLot: starts[n]! - offset,
          extraitsTraites: prior
            .filter(([a]) => a >= offset)
            .map(([a, b]) => [a - offset, text.slice(a - offset, b - offset)]),
        }),
        outputSchema,
      });
      if (typeof raw !== "string") throw Error();
      for (const p of verifyPops(raw, text)) {
        if (!p.verified) throw Error();
        const spans = locate(text, p.sources, offset);
        if (!spans.some((s) => (final || s[1] > starts[n]!) && !covered(s, prior))) continue;
        const start = Math.min(...spans.map((s) => s[0]));
        const seconds = 30 * (starts.filter((x) => x <= start).length - 1);
        additions.push({
          id: randomUUID(),
          requestId: id + "." + n,
          authorId: job.participant,
          author: alias,
          at: Date.now(),
          text: p.text,
          keyword: p.keyword,
          source: p.sources.join(" […] "),
          recording: {
            id,
            quotes: p.sources,
            spans,
            seconds,
            transcriber: job.transcriber ?? transcribe.model,
            extractor: extract_pops.model,
          },
          detail: false,
          deleted: false,
          version: 1,
          history: [],
        });
        prior.push(...spans);
      }
    }
    if (this.stopped) return;
    await this.store.transaction(async (q) => {
      const [row] = await q<{ data: SessionData }>(
        `SELECT data FROM collect_sessions WHERE id=$1 AND ${active} FOR UPDATE`,
        [session],
      );
      if (!row) throw Error();
      const done = await q(
        `UPDATE direct_blocks SET stage='done' WHERE take_id=$1 AND n=$2
        AND stage IN ('transcribing','extracting') AND model_revision=(SELECT revision FROM model_settings WHERE singleton)
        RETURNING n`,
        [id, n],
      );
      if (!done.length) throw new BadRequestException();
      if (additions.length) {
        row.data.pops.push(...additions);
        await q("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
          session,
          JSON.stringify(row.data),
        ]);
      }
      if (final) await q("UPDATE direct_blocks SET transcript=NULL WHERE take_id=$1", [id]);
    });
  }
}
