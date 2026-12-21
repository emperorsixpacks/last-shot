import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __lsPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __lsSchema: Promise<void> | undefined;
}

export const dbConfigured = () => !!process.env.DATABASE_URL;

/** One small pool per server instance. Neon's pooled connection string is recommended. */
export function pool(): Pool {
  if (!globalThis.__lsPool) {
    globalThis.__lsPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000 });
  }
  return globalThis.__lsPool;
}

/** Creates the tables on first use (idempotent), so a fresh database needs no manual step. */
export async function db(): Promise<Pool> {
  const p = pool();
  globalThis.__lsSchema ??= p
    .query(readFileSync(join(process.cwd(), "db", "schema.sql"), "utf8"))
    .then(() => undefined)
    .catch((e) => {
      globalThis.__lsSchema = undefined;
      throw e;
    });
  await globalThis.__lsSchema;
  return p;
}
