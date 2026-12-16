import { openDb } from "../server/db.ts";
import { openPostgresDb } from "../server/postgres.ts";

export function testDatabase() {
  const url = process.env.FINCHECK_TEST_POSTGRES_URL;
  if (!url) return openDb(":memory:");
  const parsed = new URL(url);
  // The parity suite writes synthetic accounts. Reject any URL that could be a hosted project.
  if (!["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname) || parsed.pathname !== "/fincheck_test")
    throw new Error("Use a disposable loopback PostgreSQL database named fincheck_test.");
  return openPostgresDb({ SUPABASE_DB_URL: url, SUPABASE_DB_TLS: "local" });
}
