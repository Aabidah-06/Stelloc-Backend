import "dotenv/config";
import { Pool } from "pg";
import { readConfig } from "./config.js";
import { applyMigrations } from "./migrations.js";

const config = readConfig();
if (!config.DATABASE_URL)
  throw new Error("DATABASE_URL is required to run migrations");
const pool = new Pool({ connectionString: config.DATABASE_URL });
try {
  console.log(JSON.stringify({ applied: await applyMigrations(pool) }));
} finally {
  await pool.end();
}
