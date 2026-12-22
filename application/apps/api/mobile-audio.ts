import {
  BadRequestException,
  ConflictException,
  PayloadTooLargeException,
  NotFoundException,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audioLimit, audioPartSize, type MobileRecording } from "../../packages/contracts/audio";
import type { Store } from "./store";

const headers = z.object({
  id: z.string().regex(/^[a-f0-9]{32}$/),
  format: z.enum(["webm", "mp4"]),
  offset: z.coerce
    .number()
    .int()
    .min(0)
    .max(audioLimit - 1)
    .multipleOf(audioPartSize),
  size: z.coerce.number().int().positive().max(audioLimit),
  seconds: z.coerce.number().int().min(0).max(86400),
});
type Part = z.infer<typeof headers>;
type Stored = Omit<Part, "offset"> & {
  participant: string;
  state: string;
  session: string;
  written: number;
};
export async function readPart(req: Request) {
  const result = headers.safeParse({
    id: req.get("x-recording-id"),
    format: req.get("x-audio-format"),
    offset: req.get("x-audio-offset"),
    size: req.get("x-audio-size"),
    seconds: req.get("x-audio-seconds"),
  });
  if (!result.success || !req.is("application/octet-stream"))
    throw new BadRequestException("Enregistrement non reconnu.");
  const part = result.data;
  const length = Math.min(audioPartSize, part.size - part.offset);
  if (length <= 0 || Number(req.get("content-length")) > length)
    throw new PayloadTooLargeException("Taille de fragment incorrecte.");
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const chunk of req) {
    n += chunk.length;
    if (n > length) throw new PayloadTooLargeException("Fragment trop volumineux.");
    chunks.push(chunk);
  }
  if (n !== length) throw new BadRequestException("Fragment incomplet. Réessayez.");
  const bytes = Buffer.concat(chunks);
  if (
    part.offset === 0 &&
    (part.format === "mp4"
      ? bytes.toString("ascii", 4, 8) !== "ftyp"
      : bytes.toString("hex", 0, 4) !== "1a45dfa3")
  )
    throw new BadRequestException("Format audio non reconnu. Conservez une copie sur votre téléphone.");
  return { ...part, bytes };
}

// Serialize receipt with closing or switching collections. Only complete recordings
// appear on the Mac. Raw bytes live outside workshop snapshots and the public API.
export async function receive(
  store: Store,
  session: string,
  participant: string,
  part: Part & { bytes: Buffer },
  modelRevision?: number,
) {
  return store.transaction(async (q) => {
    const [active] = await q(
      `SELECT id FROM collect_sessions WHERE id=$1 AND data->>'status'='open'
      AND data->>'mobileAudio'='true' AND coalesce(data->>'inactive','false')='false' FOR UPDATE`,
      [session],
    );
    if (!active) throw new ConflictException("Cette collecte n’accepte plus d’audio.");
    const [old] = await q<Stored>("SELECT * FROM mobile_recordings WHERE id=$1 FOR UPDATE", [part.id]);
    if (
      old &&
      (old.session !== session ||
        old.participant !== participant ||
        old.size !== part.size ||
        old.format !== part.format ||
        old.seconds !== part.seconds)
    )
      throw new ConflictException("Enregistrement incompatible.");
    if (old?.state === "removed")
      throw new ConflictException("Cet enregistrement a été écarté par le facilitateur.");
    if (old?.state === "published") return { written: old.size, complete: true };
    const written = old?.written ?? 0;
    if (part.offset > written) throw new ConflictException("Reprenez l’envoi depuis le début.");
    if (!old) {
      const [quota] = await q<{ n: number; total: number }>(
        `SELECT count(*)::int AS n,coalesce(sum(size),0)::int AS total FROM mobile_recordings
        WHERE session=$1 AND state IN ('uploading','ready')`,
        [session],
      );
      if (!quota || quota.n >= 100 || quota.total + part.size > 500000000)
        throw new PayloadTooLargeException("Boîte audio pleine. Prévenez le facilitateur.");
      await q(
        `INSERT INTO mobile_recordings(id,session,participant,format,size,seconds) VALUES ($1,$2,$3,$4,$5,$6)`,
        [part.id, session, participant, part.format, part.size, part.seconds],
      );
    }
    const hex = part.bytes.toString("hex");
    if (part.offset < written) {
      const [same] = await q(
        "SELECT start_byte FROM mobile_parts WHERE recording=$1 AND start_byte=$2 AND bytes=decode($3,'hex')",
        [part.id, part.offset, hex],
      );
      if (!same) throw new ConflictException("Fragment différent de celui reçu.");
      return { written, complete: written === part.size };
    }
    await q("INSERT INTO mobile_parts(recording,start_byte,bytes) VALUES($1,$2,decode($3,'hex'))", [
      part.id,
      part.offset,
      hex,
    ]);
    const next = written + part.bytes.length;
    const ready = next === part.size;
    await q(
      `UPDATE mobile_recordings SET written=$1,state=$2,received=now(),
      processing=CASE WHEN $4::integer>0 THEN 'queued' END,model_revision=nullif($4,0) WHERE id=$3`,
      [next, ready ? "ready" : "uploading", part.id, ready ? (modelRevision ?? 0) : 0],
    );
    return { written: next, complete: next === part.size };
  });
}
export async function inbox(store: Store, session: string) {
  return store.query<MobileRecording>(
    `SELECT r.id,r.processing,p.alias AS author, r.seconds,r.size,r.format,
    floor(extract(epoch from r.received)*1000)::float8 AS received
    FROM mobile_recordings r JOIN collect_participants p ON p.id=r.participant
    WHERE r.session=$1 AND state='ready' AND received>now()-interval '24 hours' ORDER BY received`,
    [session],
  );
}
export async function loadRecording(store: Store, session: string, id: string) {
  const parts = await store.query<{
    bytes: Uint8Array;
    format: MobileRecording["format"];
    size: number;
    author: string;
    participant: string;
  }>(
    `SELECT b.bytes,r.format,r.size,p.alias AS author,r.participant FROM mobile_recordings r
     JOIN collect_participants p ON r.participant=p.id JOIN mobile_parts b ON r.id=b.recording
     WHERE r.id=$1 AND r.session=$2 AND r.state='ready' AND r.received>now()-interval '24 hours' ORDER BY b.start_byte`,
    [id, session],
  );
  const first = parts[0];
  if (!first || parts.reduce((total, p) => total + p.bytes.byteLength, 0) !== first.size)
    throw new NotFoundException("Enregistrement indisponible ou expiré.");
  return {
    id,
    format: first.format,
    author: first.author,
    participant: first.participant,
    bytes: Buffer.concat(parts.map((p) => p.bytes)),
  };
}
export async function finishRecording(
  query: Store["query"],
  session: string,
  id: string,
  state: "removed" | "published",
) {
  const [changed] = await query(
    "UPDATE mobile_recordings SET state=$3,processing=NULL WHERE id=$1 AND session=$2 AND state='ready' RETURNING id",
    [id, session, state],
  );
  if (!changed) throw new ConflictException("Cet enregistrement a déjà été traité ou a expiré.");
  await query("DELETE FROM mobile_parts WHERE recording=$1", [id]);
}
