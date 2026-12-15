import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { openDb } from "../server/db.ts";
import { createAccountToken } from "../server/account-recovery.ts";
import { openPostgresDb } from "../server/postgres.ts";
if (existsSync(".env")) process.loadEnvFile(".env");
if (process.env.NODE_ENV === "production")
  throw new Error(
    "This local maintenance command is disabled in production. Use configured email recovery.",
  );
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { email: { type: "string" }, origin: { type: "string" } },
});
if (positionals.length > 1)
  throw new Error("Usage: npm run account:recover -- your-email@example.com");
const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .parse(values.email ?? positionals[0])
  .toLowerCase();
const origin = new URL(
  values.origin ??
    `http://127.0.0.1:${process.env.FRONTEND_PORT?.trim() || "5173"}`,
);
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
  !["http:", "https:"].includes(origin.protocol) ||
  origin.pathname !== "/" ||
  origin.username ||
  origin.password ||
  origin.search ||
  origin.hash
)
  throw new Error("Recovery origin must be a loopback application origin.");
const path = process.env.DATABASE_PATH?.trim() || "./data/ruang.sqlite";
const postgres = Boolean(process.env.SUPABASE_DB_URL?.trim());
if (process.env.FINCHECK_DATABASE === "supabase" && !postgres)
  throw new Error("SUPABASE_DB_URL is required for recovery on Supabase.");
if (!postgres && !existsSync(path))
  throw new Error(
    "Configured database does not exist; no database was created.",
  );
const db = postgres ? openPostgresDb() : openDb(path);
try {
  const user = db.prepare("SELECT id FROM users WHERE email=?").get(email) as
    { id: string } | undefined;
  if (!user)
    throw new Error("Account not found in the configured local database.");
  const token = createAccountToken(db, user.id, "reset");
  const link = new URL("/?accountAction=reset&token=" + token, origin);
  console.log(
    "Open this private, single-use link in your browser within 30 minutes. Do not share it. Your password has not been changed yet.",
  );
  console.log(link.href);
} finally {
  db.close();
}
