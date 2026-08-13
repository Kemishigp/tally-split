import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { Pool } from "pg";

const SCHEMA_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "schema.sql");

async function applySchema(pool: Pool): Promise<void> {
  const sql = readFileSync(SCHEMA_PATH, "utf-8");
  const statements = sql
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const statement of statements) {
    await pool.query(statement);
  }
}

/**
 * Zero-setup path: pg-mem is a real (if partial) in-process SQL engine,
 * not a hand-rolled JS mock, so this runs exactly the same SQL as
 * production Postgres would -- just without needing a database server
 * running anywhere. This is also what the test suite uses.
 */
export async function connectMemory(): Promise<Pool> {
  const { newDb } = await import("pg-mem");
  const db = newDb();
  db.public.registerFunction({
    name: "now",
    returns: "timestamp" as any,
    implementation: () => new Date(),
  });
  const adapter = db.adapters.createPg();
  const pool = new adapter.Pool() as unknown as Pool;
  await applySchema(pool);
  return pool;
}

/** Real path: an actual Postgres connection, via DATABASE_URL. */
export async function connectReal(): Promise<Pool> {
  const { Pool } = await import("pg");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL must be set when DB_SOURCE=real");
  }
  const pool = new Pool({ connectionString });
  await applySchema(pool);
  return pool;
}
