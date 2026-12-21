import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import { Store } from "./store";

const pack = promisify(gzip),
  unpack = promisify(gunzip);
const tables = ["charters", "model_settings", "collect_sessions", "collect_participants"] as const;
const pattern = /^atelier-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-[a-f0-9]{12}\.json\.gz$/;
// One statement, one consistent snapshot, even during a burst of submissions.
// Keys configured on the server or held by AIRouter never enter the database.
const statement =
  "SELECT " +
  tables
    .map(
      (t) =>
        "COALESCE((SELECT json_agg(t ORDER BY " +
        (t === "model_settings" ? "singleton" : "id") +
        ") FROM " +
        t +
        " t),'[]'::json) AS " +
        t,
    )
    .join(", ");
async function snapshot(db: Store) {
  const [data] = await db.query<Record<string, unknown[]>>(statement);
  if (!data || data.model_settings?.length !== 1 || !data.charters?.length)
    throw Error("Base incomplète.");
  return data;
}
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
export class Snapshots {
  last?: string;
  failed = false;
  private previous?: string;
  private pending?: Promise<void>;
  constructor(
    private readonly db: Store,
    readonly directory: string,
  ) {}
  async save(force = false) {
    if (this.pending) {
      await this.pending;
      if (!force) return;
    }
    const task = this.write(force).then(
      () => {
        this.failed = false;
      },
      () => {
        this.failed = true;
      },
    );
    this.pending = task;
    await task;
    if (this.pending === task) this.pending = undefined;
  }
  private async write(force: boolean) {
    const payload = await snapshot(this.db);
    const hash = digest(JSON.stringify(payload));
    if (!force && hash === this.previous) return;
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const now = new Date().toISOString();
    const file = "atelier-" + now.replace(/[:.]/g, "-") + "-" + hash.slice(0, 12) + ".json.gz";
    const temp = join(this.directory, "." + randomUUID() + ".partial");
    try {
      const bytes = await pack(JSON.stringify({ version: 1, created: now, hash, payload }));
      await writeFile(temp, bytes, { mode: 0o600, flag: "wx", flush: true });
      await rename(temp, join(this.directory, file));
    } finally {
      await rm(temp, { force: true });
    }
    this.last = now;
    this.previous = hash;
    // Only prune this tool's own snapshots. Keep 12 recent saves plus a
    // daily copy for the 14 latest distinct days with activity.
    const files = (await readdir(this.directory))
      .filter((n) => pattern.test(n))
      .sort()
      .reverse();
    const days = new Set<string>();
    for (const [index, name] of files.entries()) {
      const day = name.slice(8, 18);
      if (!days.has(day) && days.size < 14) {
        days.add(day);
        continue;
      }
      if (index >= 12) await rm(join(this.directory, name), { force: true });
    }
  }
}

// Recovery always targets a new directory. No in-place overwrite is possible.
export async function restoreSnapshot(filename: string, destination: string) {
  const archive = JSON.parse((await unpack(await readFile(filename))).toString("utf8"));
  if (
    archive.version !== 1 ||
    !archive.payload ||
    !tables.every((t) => Array.isArray(archive.payload[t])) ||
    digest(JSON.stringify(archive.payload)) !== archive.hash
  )
    throw Error("Fichier incomplet ou modifié.");
  const directory = resolve(destination);
  await mkdir(directory, { mode: 0o700 });
  const db = await Store.connect({ PGLITE_DIR: directory });
  try {
    await db.query("BEGIN");
    for (const t of [...tables].reverse()) await db.query("DELETE FROM " + t);
    for (const t of tables)
      await db.query(
        "INSERT INTO " + t + " SELECT * FROM json_populate_recordset(NULL::" + t + ", $1::json)",
        [JSON.stringify(archive.payload[t])],
      );
    const check = await snapshot(db);
    for (const t of tables)
      if (check[t]!.length !== archive.payload[t].length) throw Error("Restauration incomplète.");
    await db.query("COMMIT");
    return check.collect_sessions!.length;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    await db.onApplicationShutdown();
  }
}
if (require.main === module) {
  const [, , filename, destination] = process.argv;
  if (!filename || !destination) throw Error("Indiquez le fichier de sauvegarde et un nouveau dossier.");
  restoreSnapshot(filename, destination)
    .then((n) => console.log(n + " atelier(s) restauré(s)."))
    .catch(() => {
      console.error("Restauration impossible. Vérifiez le fichier et choisissez un dossier inexistant.");
      process.exitCode = 1;
    });
}
