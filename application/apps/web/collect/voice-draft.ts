import { audioPartSize } from "../../../packages/contracts/audio";

export type Clip = { id: string; seconds: number; format: "webm" | "mp4"; blob: Blob };
type Piece = Omit<Clip, "blob"> & { scope: string; index: number; bytes: ArrayBuffer; at: number };

let opening: Promise<IDBDatabase> | undefined;
function storage() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open("ideosphere-voice", 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore("parts", { keyPath: ["scope", "index"] });
      store.createIndex("at", "at");
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  }));
}
async function run<T>(action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await storage();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("parts", "readwrite");
    const req = action(tx.objectStore("parts"));
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
const key = (scope: string) => IDBKeyRange.bound([scope, 0], [scope, Number.MAX_SAFE_INTEGER]);
export async function recover(scope: string): Promise<Clip | undefined> {
  await run((store) => {
    const cursor = store.index("at").openKeyCursor(IDBKeyRange.upperBound(Date.now() - 86400000));
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (c) {
        store.delete(c.primaryKey);
        c.continue();
      }
    };
    return cursor;
  });
  const parts: Piece[] = await run((store) => store.getAll(key(scope)));
  const last = parts.at(-1);
  if (!last) return;
  if (parts.some((v, i) => v.id !== last.id || v.index !== i))
    throw Error("Sauvegarde audio incomplète.");
  return {
    id: last.id,
    format: last.format,
    seconds: last.seconds,
    blob: new Blob(
      parts.map((p) => p.bytes),
      { type: "audio/" + last.format },
    ),
  };
}
export function savePiece(piece: Piece) {
  return run((store) => store.put(piece));
}
export function erase(scope: string) {
  return run((store) => store.delete(key(scope)));
}

export async function sendClip(
  base: string,
  token: string,
  channel: string,
  clip: Clip,
  progress: (value: number) => void,
) {
  const { blob, id, seconds, format } = clip;
  if (!blob.size) throw Error("Aucun son enregistré. Recommencez la prise.");
  for (let offset = 0; offset < blob.size;) {
    const res = await fetch("/api/" + base + "/audio", {
      method: "POST",
      signal: AbortSignal.timeout(60000),
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Participant-Token": token,
        "X-Collection": channel,
        "X-Recording-Id": id,
        "X-Audio-Size": String(blob.size),
        "X-Audio-Seconds": String(seconds),
        "X-Audio-Format": format,
        "X-Audio-Offset": String(offset),
      },
      body: blob.slice(offset, offset + audioPartSize),
    }).catch(() => {
      throw Error("Envoi interrompu. Retrouvez le réseau de l’atelier puis réessayez.");
    });
    const result = await res.json().catch(() => null);
    if (!res.ok) throw Error(result?.message || "Envoi interrompu. Vérifiez le partage de l’atelier.");
    if (
      !Number.isInteger(result?.written) ||
      result.written <= offset ||
      result.written > blob.size ||
      result.complete !== (result.written === blob.size)
    )
      throw Error("Réception non confirmée. Réessayez.");
    offset = result.written;
    progress(Math.round((100 * offset) / blob.size));
  }
}

// Keep the last acknowledged batch until its successor arrives. It supplies
// the take ID and sequence number after a reload, even with no unsent audio.
export type LivePart = {
  scope: string;
  id: string;
  index: number;
  at: number;
  bytes: ArrayBuffer;
  final: boolean;
};
export const saveLive = (part: LivePart) => run((store) => store.add(part));
export const liveBatch = (scope: string, start = 0): Promise<LivePart[]> =>
  run((store) => store.getAll(IDBKeyRange.bound([scope, start], [scope, Number.MAX_SAFE_INTEGER]), 6));
export const trimLive = (scope: string, before: number) =>
  run((store) => store.delete(IDBKeyRange.bound([scope, 0], [scope, before], false, true)));
