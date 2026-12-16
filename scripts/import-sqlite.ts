import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { openDb } from "../server/db.ts";
import { primaryAccountId } from "../server/account-store.ts";
import { backupDatabase } from "../server/backups.ts";
import { assertLedger } from "../server/ledger.ts";
import { ensureReservations } from "../server/obligations.ts";
import { applySchema, maintenanceFailure, transaction, withMaintenance } from "./postgres-maintenance.ts";

const tables = [
  "users", "accounts", "preferences", "ledger_origins", "money_accounts", "events",
  "transactions", "transaction_revisions", "command_fingerprints", "account_transfers",
  "category_limits", "bills", "bill_reservations", "planning_preferences", "planning_windows",
  "learning_results", "learning_progress", "account_security",
] as const;

// Authentication hashes and verification carry forward. Sessions and reset tokens do not.
async function main() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const {values,positionals}=parseArgs({allowPositionals:true,options:{"student-only":{type:"boolean"},"all-users":{type:"boolean"}}});
  if (positionals.length>1 || Boolean(values["student-only"]) === Boolean(values["all-users"]))
    throw new Error("Choose exactly one scope: npm run db:import-sqlite -- --student-only [path] or --all-users [path].");
  const source = resolve(positionals[0] || process.env.DATABASE_PATH || "./data/ruang.sqlite");
  if (!existsSync(source)) throw new Error("SQLite source database does not exist.");
  const scratch = mkdtempSync(join(tmpdir(), "fincheck-postgres-import-"));
  try {
    const copy = join(scratch, "source.sqlite");
    const original = new DatabaseSync(source, { readOnly: true });
    try { backupDatabase(original, copy); } finally { original.close(); }
    // Upgrade a snapshot rather than modifying or locking the source for the import duration.
    const sqlite = openDb(copy);
    try {
      if (sqlite.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Source has invalid relationships; import aborted.");
      const demo = values["student-only"] ? sqlite.prepare(`SELECT u.id FROM users u JOIN accounts a ON a.user_id=u.id WHERE u.email=? AND json_extract(a.state, '$.demoScenario')='student'`).get("test@gmail.com") : undefined;
      if(values["student-only"] && !demo) throw new Error("No labeled Test student account found. Nothing imported.");
      const owner=demo?.id as string|undefined;
      if (values["student-only"] && !owner) throw new Error("Invalid student owner id.");
      const selected = (table:typeof tables[number])=> {
        const sql = table === "events" ? "SELECT *,rowid AS rowid FROM events" : `SELECT * FROM ${table}`;
        const scope=owner?` WHERE ${table==="users"?"id":"user_id"}=?`:"";
        return sqlite.prepare(sql+scope+(table==="events"?" ORDER BY rowid":"")).all(...(owner?[owner]:[]));
      };
      const accounts=selected("accounts") as { user_id: string; state: string }[];
      if (!accounts.length || accounts.length!==selected("users").length) throw new Error("Expected a profile for each selected user.");
      for (const account of accounts) {
        const state = JSON.parse(account.state);
        // Resolve pre-v5 history in the private snapshot, not on the first remote read.
        const primary=primaryAccountId(sqlite,account.user_id);
        sqlite.prepare("UPDATE transactions SET account_id=? WHERE user_id=? AND account_id IS NULL AND kind IN ('income','expense','adjustment')").run(primary,account.user_id);
        assertLedger(sqlite, account.user_id, state);
        ensureReservations(sqlite, account.user_id, state);
      }
      await withMaintenance(async (client) => {
        await applySchema(client);
        await transaction(client, async () => {
          if ((await client.query("SELECT 1 FROM users LIMIT 1")).rowCount) throw new Error("Destination already has users. Import requires an empty FinCheck database.");
          for (const table of tables) {
            const rows = selected(table);
            if (!rows.length) continue;
            const columns = Object.keys(rows[0]);
            if (columns.some(column => !/^[a-z_0-9]+$/i.test(column))) throw new Error(`Unexpected SQLite column in ${table}.`);
            for (let offset = 0; offset < rows.length; offset += 200) {
              const batch = rows.slice(offset, offset + 200);
              const params = batch.flatMap(row => columns.map(column => row[column]));
              const placeholders = batch.map((_, index) => `(${columns.map((_, j) => `$${index * columns.length + j + 1}`).join(",")})`);
              await client.query(`INSERT INTO ${table} (${columns.join(",")}) VALUES ${placeholders.join(",")}`, params);
            }
            const { rows: check } = await client.query(`SELECT count(*) AS count FROM ${table}`);
            if (Number(check[0].count) !== rows.length) throw new Error(`Row counts differ for ${table}; import rolled back.`);
          }
          await client.query("SELECT setval(pg_get_serial_sequence('events','rowid'), COALESCE(MAX(rowid),1), count(*)>0) FROM events");
        });
      });
      console.log(`Imported ${accounts.length} user(s) and ${selected("transactions").length} transactions. Existing passwords work; sign in again.`);
    } finally { sqlite.close(); }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
}

main().catch(maintenanceFailure);
