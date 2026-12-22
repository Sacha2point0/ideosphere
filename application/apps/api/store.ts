import { PGlite } from "@electric-sql/pglite";
import { suggestion } from "../../packages/contracts/suggestions";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  localCollect,
  collectTasks,
  original,
  modelSettingsSchema,
  type ModelSettings,
  type Charter,
} from "../../packages/contracts";

type Row = { id: string; revision: number; settings: Pick<Charter, "name" | "theme"> };
function charter(row: Row): Charter {
  const { name, theme } = row.settings;
  return { id: row.id, revision: row.revision, name, theme };
}

// Keep the existing IDs and foreign keys. Migrate the visual snapshot, never
// regenerate a workshop's palette from a newer version of its charter.
const upgrade = `DO $$
BEGIN
 IF to_regclass('charters') IS NULL AND to_regclass('profiles') IS NOT NULL THEN
   ALTER TABLE profiles RENAME TO charters;
   IF to_regclass('collect_sessions') IS NOT NULL THEN
     ALTER TABLE collect_sessions RENAME COLUMN profile_id TO charter_id;
     UPDATE collect_sessions SET data=(data-'client'-'profileRevision') || jsonb_build_object(
       'charterName',data->'client','charterRevision',data->'profileRevision');
   END IF;
 END IF;
END $$`;

function initialModels(
  legacy: { ai: ModelSettings["ai"]; revision: number }[],
  kvm: boolean,
): ModelSettings {
  const fallback = { ai: localCollect(), revision: 1 };
  if (kvm && !legacy.length) {
    // MLX is specific to the facilitator’s Mac. The VPS runs the CPU build.
    for (const task of [
      "suggest_keyword",
      "summarize_group",
      "choose_illustration",
      "edit_content",
    ] as const)
      fallback.ai.routes[task] = { provider: "ollama", model: "qwen3.5:4b" };
    fallback.ai.routes.transcribe = { provider: "local", model: "whisper-base" };
  }
  // Different former permissions must never grant external access across workshops.
  if (legacy.length !== 1) return fallback;
  const { ai, revision } = legacy[0]!;
  if (!ai?.routes) return fallback;
  if ("suggest_groups" in ai.routes) delete ai.routes.suggest_groups;
  for (const key of collectTasks) ai.routes[key] ??= fallback.ai.routes[key];
  const saved = modelSettingsSchema.safeParse({ ai, revision });
  return saved.success ? saved.data : fallback;
}

export class Store {
  private constructor(private readonly db: Pool | PGlite) {}
  static async connect(env: NodeJS.ProcessEnv = process.env) {
    if (env.NODE_ENV === "production" && !env.DATABASE_URL)
      throw new Error("DATABASE_URL obligatoire en production");
    const db = env.DATABASE_URL
      ? new Pool({ connectionString: env.DATABASE_URL, max: 5 })
      : new PGlite(env.PGLITE_DIR || ".data");
    const store = new Store(db);
    await store.query(upgrade);
    await store.query(`CREATE TABLE IF NOT EXISTS charters (
      id uuid PRIMARY KEY, settings jsonb NOT NULL,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await store.query(`CREATE TABLE IF NOT EXISTS model_settings (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
      ai jsonb NOT NULL, revision integer NOT NULL CHECK (revision > 0))`);
    await store.query(
      "ALTER TABLE model_settings ADD COLUMN IF NOT EXISTS audio_parallel integer CHECK (audio_parallel BETWEEN 1 AND 10)",
    );
    if (!(await store.query("SELECT singleton FROM model_settings")).length) {
      const legacy = await store.query<ModelSettings>(
        "SELECT settings->'ai' AS ai,revision FROM charters LIMIT 2",
      );
      const { ai, revision } = initialModels(legacy, env.IDEOSPHERE_PRESET === "kvm2");
      if (!legacy.length && env.IDEOSPHERE_PRESET === "mac") {
        ai.localOnly = false;
        ai.routes.transcribe = suggestion("transcribe");
        ai.routes.extract_pops = suggestion("extract_pops");
        ai.routes.summarize_group = suggestion("summarize_group");
        ai.routes.choose_illustration = suggestion("choose_illustration");
      }
      await store.query("INSERT INTO model_settings(ai,revision) VALUES($1,$2) ON CONFLICT DO NOTHING", [
        JSON.stringify(ai),
        revision,
      ]);
    }
    await store.query(
      `INSERT INTO charters(id, settings)
      VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      ["00000000-0000-4000-8000-000000000001", JSON.stringify({ name: "Idéosphère", theme: original })],
    );
    await store.query(`CREATE TABLE IF NOT EXISTS collect_sessions (
      id uuid PRIMARY KEY, code text UNIQUE NOT NULL, charter_id uuid NOT NULL REFERENCES charters(id),
      revision integer NOT NULL DEFAULT 1, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`);
    await store.query(`CREATE TABLE IF NOT EXISTS collect_participants (
      id uuid PRIMARY KEY, session_id uuid NOT NULL REFERENCES collect_sessions(id), alias text NOT NULL, token text NOT NULL UNIQUE)`);
    await store.query("CREATE INDEX IF NOT EXISTS collect_members ON collect_participants(session_id)");
    await store.query(`CREATE TABLE IF NOT EXISTS mobile_recordings(
      id text PRIMARY KEY, session uuid NOT NULL REFERENCES collect_sessions(id) ON DELETE CASCADE,
      participant uuid NOT NULL REFERENCES collect_participants(id) ON DELETE CASCADE,
      format text NOT NULL, size integer NOT NULL, seconds integer NOT NULL, written integer NOT NULL DEFAULT 0,
      state text NOT NULL DEFAULT 'uploading', received timestamptz NOT NULL DEFAULT now())`);
    // Existing receipts remain manual. Only newly completed phone uploads enter the queue.
    await store.query("ALTER TABLE mobile_recordings ADD COLUMN IF NOT EXISTS processing text");
    await store.query("ALTER TABLE mobile_recordings ADD COLUMN IF NOT EXISTS model_revision integer");
    await store.query(`CREATE TABLE IF NOT EXISTS mobile_parts(
      recording text NOT NULL REFERENCES mobile_recordings(id) ON DELETE CASCADE,
      start_byte integer NOT NULL, bytes bytea NOT NULL, PRIMARY KEY(recording,start_byte))`);
    await store.query(`CREATE TABLE IF NOT EXISTS direct_blocks(
      take_id text NOT NULL, n integer NOT NULL, PRIMARY KEY(take_id,n),
      session uuid NOT NULL REFERENCES collect_sessions(id) ON DELETE CASCADE,
      participant uuid NOT NULL REFERENCES collect_participants(id) ON DELETE CASCADE,
      model_revision integer NOT NULL, final boolean NOT NULL, duration integer NOT NULL,
      digest text NOT NULL, pcm bytea, transcript text, transcriber text, stage text NOT NULL DEFAULT 'queued',
      received timestamptz NOT NULL DEFAULT now())`);
    await store.query("CREATE INDEX IF NOT EXISTS direct_session ON direct_blocks(session)");
    await store.query(
      "CREATE INDEX IF NOT EXISTS direct_active ON direct_blocks(participant,stage) WHERE stage<>'done'",
    );
    return store;
  }
  async query<T extends Record<string, any> = Row>(
    sql: string,
    args: (string | number)[] = [],
  ): Promise<T[]> {
    if (this.db instanceof Pool) return (await this.db.query<T>(sql, args)).rows;
    return (await this.db.query<T>(sql, args)).rows;
  }
  // Use one physical connection for every step of a change of activity.
  async transaction<T>(work: (query: Store["query"]) => Promise<T>): Promise<T> {
    if (!(this.db instanceof Pool)) {
      return this.db.transaction(async (tx) =>
        work(
          async <R extends Record<string, any>>(sql: string, args: (string | number)[] = []) =>
            (await tx.query<R>(sql, args)).rows,
        ),
      );
    }
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const result = await work(
        async <R extends Record<string, any>>(sql: string, args: (string | number)[] = []) =>
          (await client.query<R>(sql, args)).rows,
      );
      await client.query("COMMIT");
      return result;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  }
  async list() {
    return (await this.query("SELECT * FROM charters ORDER BY created_at, id")).map(charter);
  }
  async get(id: string) {
    const [row] = await this.query("SELECT * FROM charters WHERE id=$1", [id]);
    return row && charter(row);
  }
  async create(settings: Row["settings"]) {
    const [row] = await this.query(
      `INSERT INTO charters(id, settings) SELECT $1,$2::jsonb
      WHERE NOT EXISTS (SELECT 1 FROM charters WHERE lower(settings->>'name')=lower($3)) RETURNING *`,
      [randomUUID(), JSON.stringify(settings), settings.name],
    );
    return row && charter(row);
  }
  async save(id: string, revision: number, settings: Row["settings"]) {
    const [row] = await this.query(
      `UPDATE charters SET settings=$3, revision=revision+1
      WHERE id=$1 AND revision=$2 AND NOT EXISTS (SELECT 1 FROM charters WHERE id<>$1 AND lower(settings->>'name')=lower($4)) RETURNING *`,
      [id, revision, JSON.stringify(settings), settings.name],
    );
    return row && charter(row);
  }
  async getModels(): Promise<ModelSettings> {
    const [record] = await this.query<ModelSettings>(
      "SELECT ai,revision FROM model_settings WHERE singleton",
    );
    if (!record) throw new Error("Réglages IA manquants.");
    return record;
  }
  async saveModels({ ai, revision }: ModelSettings) {
    const [record] = await this.query<ModelSettings>(
      "UPDATE model_settings SET ai=$1,revision=revision+1 WHERE singleton AND revision=$2 RETURNING ai,revision",
      [JSON.stringify(ai), revision],
    );
    return record;
  }
  async onApplicationShutdown() {
    if (this.db instanceof Pool) await this.db.end();
    else await this.db.close();
  }
}
