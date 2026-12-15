import { DatabaseSync } from "node:sqlite";
import { backupDatabase } from "./backups.ts";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { migrateRecovery } from "./account-recovery.ts";
import { migrateEducation } from "./education.ts";
import { migrateAccounts } from "./account-store.ts";
import { migrateLedger } from "./ledger.ts";
import { migrateObligations } from "./obligations.ts";
export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password TEXT NOT NULL,name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS accounts(user_id TEXT PRIMARY KEY REFERENCES users(id),state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL,payload TEXT NOT NULL,created_at TEXT NOT NULL,command_id TEXT NOT NULL,UNIQUE(user_id,command_id));
    CREATE INDEX IF NOT EXISTS events_user ON events(user_id,created_at);
    CREATE TABLE IF NOT EXISTS preferences(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,locale TEXT NOT NULL CHECK(locale IN ('id-ID','en-US')));
  `);
  const ledgerExists = !!db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='ledger_origins'",
    )
    .get();
  const reservationColumn =
    ledgerExists &&
    (
      db.prepare("PRAGMA table_info(transactions)").all() as { name: string }[]
    ).some((column) => column.name === "reservation_used");
  const accountColumn =
    ledgerExists &&
    (
      db.prepare("PRAGMA table_info(transactions)").all() as { name: string }[]
    ).some((column) => column.name === "account_id");
  if (
    path !== ":memory:" &&
    (!ledgerExists || !reservationColumn || !accountColumn) &&
    Number(
      (db.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number }).n,
    ) > 0
  )
    backupDatabase(
      db,
      path +
        (ledgerExists && reservationColumn ? ".pre-accounts-" : ".pre-v2-") +
        Date.now() +
        ".sqlite",
    );
  migrateLedger(db);
  migrateAccounts(db);
  migrateObligations(db);
  migrateEducation(db);
  migrateRecovery(db);
  return db;
}
