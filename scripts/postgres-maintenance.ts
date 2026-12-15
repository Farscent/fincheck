import { readFile } from "node:fs/promises";
import { Client } from "pg";
import { PRIVATE_DATABASE_LOCK, SCHEMA_VERSION, postgresOptions } from "../server/postgres-config.ts";

export async function withMaintenance<T>(run: (client: Client) => Promise<T>) {
  const client = new Client(postgresOptions());
  try {
    await client.connect();
    const acquired = await client.query("SELECT pg_try_advisory_lock($1::bigint) AS acquired", [PRIVATE_DATABASE_LOCK]);
    if (!acquired.rows[0].acquired) throw new Error("Stop the FinCheck PostgreSQL API before database maintenance.");
    return await run(client);
  } finally { await client.end(); }
}

export async function transaction<T>(client: Client, run: () => Promise<T>) {
  await client.query("BEGIN");
  try {
    const result = await run();
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

export async function applySchema(client: Client) {
  const check = await client.query("SELECT to_regclass('fincheck_private.schema_versions') AS existing");
  if (!check.rows[0].existing) {
    const sql = await readFile(new URL("../supabase/migrations/20261216000100_fincheck_private.sql", import.meta.url), "utf8");
    await transaction(client, async () => { await client.query(sql); });
  }
  await client.query("SET search_path TO fincheck_private, pg_catalog");
  if ((await client.query("SELECT version FROM schema_versions ORDER BY version DESC LIMIT 1")).rows[0]?.version !== SCHEMA_VERSION)
    throw new Error("Unexpected FinCheck PostgreSQL schema version.");
}

export function maintenanceFailure(error: unknown) {
  // PostgreSQL errors may include a connection value or financial data.
  if (error && typeof error === "object" && "code" in error) {
    const code = String(error.code);
    console.error(`FinCheck database maintenance failed (${/^[A-Z0-9_]{2,24}$/.test(code) ? code : "UNKNOWN"}).`);
  } else {
    console.error(error instanceof Error ? error.message : "FinCheck database maintenance failed.");
  }
  process.exitCode = 1;
}
