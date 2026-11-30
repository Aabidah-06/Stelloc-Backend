import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Pool } from "pg";

const migrationDirectory = join(process.cwd(), "db", "migrations");

export async function requiredMigrations(): Promise<string[]> {
  return (await readdir(migrationDirectory))
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort();
}

export async function applyMigrations(pool: Pool): Promise<string[]> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  const applied = await appliedMigrations(pool);
  const newlyApplied: string[] = [];
  for (const filename of await requiredMigrations()) {
    if (applied.has(filename)) continue;
    const sql = await readFile(join(migrationDirectory, filename), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (filename) VALUES ($1)",
        [filename],
      );
      await client.query("COMMIT");
      newlyApplied.push(filename);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return newlyApplied;
}

export async function verifyMigrations(pool: Pool): Promise<void> {
  const applied = await appliedMigrations(pool);
  const missing = (await requiredMigrations()).filter(
    (name) => !applied.has(name),
  );
  if (missing.length)
    throw new Error(`Database migrations are missing: ${missing.join(", ")}`);
}

async function appliedMigrations(pool: Pool): Promise<Set<string>> {
  const exists = await pool.query<{ exists: boolean }>(
    "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists",
  );
  if (!exists.rows[0]?.exists) return new Set();
  const result = await pool.query<{ filename: string }>(
    "SELECT filename FROM schema_migrations",
  );
  return new Set(result.rows.map((row) => row.filename));
}
