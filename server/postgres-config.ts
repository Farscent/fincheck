import { readFileSync } from "node:fs";
import type { ClientConfig } from "pg";

export const SCHEMA_VERSION = 1;
export const PROJECT_URL = "https://slvtoscpwkyzffgthfry.supabase.co";
// Shared by the single private runtime and the maintenance commands.
export const PRIVATE_DATABASE_LOCK = 851992317;

export function postgresOptions(env: NodeJS.ProcessEnv = process.env): ClientConfig {
  let url: URL;
  try {
    url = new URL(env.SUPABASE_DB_URL ?? "");
  } catch {
    throw new Error("Set SUPABASE_DB_URL to the server-side PostgreSQL connection URL.");
  }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.port === "6543") {
    throw new Error("Use the direct or session-pooler PostgreSQL connection (port 5432), not the transaction pooler.");
  }
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (!local) {
    const project = /^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/.exec(env.SUPABASE_URL?.trim() || PROJECT_URL)?.[1];
    const direct = url.hostname === `db.${project}.supabase.co`;
    const pooler = url.hostname.endsWith(".pooler.supabase.com") && url.username.endsWith(`.${project}`);
    if (!project || (!direct && !pooler) || (url.port && url.port !== "5432"))
      throw new Error("The database connection must belong to the configured Supabase project on port 5432.");
  }
  const plaintext = env.SUPABASE_DB_TLS === "local";
  if (plaintext && (!local || env.NODE_ENV === "production"))
    throw new Error("Unencrypted PostgreSQL is allowed only on loopback for local development.");
  // pg also accepts host, port, TLS and startup options as query parameters.
  // Only the validated authority is used for the connection.
  url.search = "";
  if (url.hash) throw new Error("URL-encode special characters in the database password.");
  const file = env.SUPABASE_DB_CA_FILE?.trim();
  const ca = env.SUPABASE_DB_CA?.replaceAll("\\n", "\n") || (file && readFileSync(file, "utf8"));
  return {
    connectionString: url.href,
    ssl: plaintext ? false : { rejectUnauthorized: true, ...(ca ? { ca } : {}) },
    application_name: "fincheck",
    connectionTimeoutMillis: 5000,
    statement_timeout: 14000,
    lock_timeout: 5000,
    keepAlive: true,
  };
}
