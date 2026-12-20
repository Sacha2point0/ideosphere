import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { manual, original, type Profile, type Settings } from "../../packages/contracts";

type Row = { id: string; revision: number; settings: Settings };
function profile(row: Row): Profile {
  return { id: row.id, revision: row.revision, ...row.settings };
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
    await store.query(`CREATE TABLE IF NOT EXISTS profiles (
      id uuid PRIMARY KEY,
      settings jsonb NOT NULL,
      revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await store.query(
      `INSERT INTO profiles(id, settings)
      VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [
        "00000000-0000-4000-8000-000000000001",
        JSON.stringify({ name: "Idéosphère", theme: original, ai: manual() }),
      ],
    );
    return store;
  }
  private async query(sql: string, args: (string | number)[] = []) {
    if (this.db instanceof Pool) return (await this.db.query<Row>(sql, args)).rows;
    return (await this.db.query<Row>(sql, args)).rows;
  }
  async list() {
    return (await this.query("SELECT * FROM profiles ORDER BY created_at, id")).map(profile);
  }
  async get(id: string) {
    const [row] = await this.query("SELECT * FROM profiles WHERE id=$1", [id]);
    return row && profile(row);
  }
  async create(name: string) {
    const [row] = await this.query("INSERT INTO profiles(id, settings) VALUES ($1,$2) RETURNING *", [
      randomUUID(),
      JSON.stringify({ name, theme: original, ai: manual() }),
    ]);
    return profile(row!);
  }
  async save(id: string, revision: number, settings: Settings) {
    const [row] = await this.query(
      `UPDATE profiles SET settings=$3, revision=revision+1
      WHERE id=$1 AND revision=$2 RETURNING *`,
      [id, revision, JSON.stringify(settings)],
    );
    return row && profile(row);
  }
  async onApplicationShutdown() {
    if (this.db instanceof Pool) await this.db.end();
    else await this.db.close();
  }
}
