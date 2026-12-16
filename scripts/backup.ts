import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { backupDatabase, inspectBackup } from "../server/backups.ts";
if (existsSync(".env")) process.loadEnvFile(".env");
if (process.env.SUPABASE_DB_URL?.trim() || process.env.FINCHECK_DATABASE === "supabase")
  throw new Error("This command backs up SQLite. For PostgreSQL follow the Supabase backup and restore steps in docs/DEPLOYMENT.md.");
const source = process.env.DATABASE_PATH || "./data/ruang.sqlite";
if (!existsSync(source)) throw new Error("Database file does not exist.");
const destination = process.argv[2];
if (!destination)
  throw new Error("Usage: npm run backup -- <new-backup-file.sqlite>");
const db = new DatabaseSync(source);
db.exec("PRAGMA busy_timeout=5000");
try {
  console.log(
    JSON.stringify({
      backup: backupDatabase(db, destination),
      ...inspectBackup(destination),
    }),
  );
} finally {
  db.close();
}
