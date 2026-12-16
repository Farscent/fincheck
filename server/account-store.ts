import type { DatabaseSync } from "node:sqlite";
import type { AppDatabase } from "./database.ts";
import { randomUUID } from "node:crypto";
import {
  isCredit,
  type AccountKind,
  type AccountMovement,
  type AccountTheme,
  type MoneyAccount,
} from "../shared/accounts.ts";
import { DomainError } from "./domain.ts";

type Row = {
  id: string;
  kind: AccountKind;
  name: string;
  institution: string;
  last4: string;
  theme: AccountTheme;
  credit_limit: number;
  statement_day: number | null;
  due_day: number | null;
  opening_owed: number;
  archived: number;
  created_at: string;
};
const toAccount = (row: Row): MoneyAccount => ({
  id: row.id,
  kind: row.kind,
  name: row.name,
  institution: row.institution,
  last4: row.last4,
  theme: row.theme,
  creditLimit: row.credit_limit,
  statementDay: row.statement_day,
  dueDay: row.due_day,
  openingOwed: row.opening_owed,
  archived: !!row.archived,
  createdAt: row.created_at,
});

export function migrateAccounts(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS money_accounts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('cash','savings','debit','credit')),name TEXT NOT NULL,institution TEXT NOT NULL DEFAULT '',last4 TEXT NOT NULL DEFAULT '',theme TEXT NOT NULL DEFAULT 'forest',credit_limit INTEGER NOT NULL DEFAULT 0,statement_day INTEGER,due_day INTEGER,opening_owed INTEGER NOT NULL DEFAULT 0,archived INTEGER NOT NULL DEFAULT 0,sort INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS money_accounts_user ON money_accounts(user_id,archived,sort);
 CREATE TABLE IF NOT EXISTS account_transfers(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('transfer','card_payment')),from_account TEXT NOT NULL REFERENCES money_accounts(id),to_account TEXT NOT NULL REFERENCES money_accounts(id),amount INTEGER NOT NULL CHECK(amount>0),note TEXT NOT NULL DEFAULT '',transaction_date TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,voided INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX IF NOT EXISTS account_transfers_user ON account_transfers(user_id,transaction_date);
 CREATE TABLE IF NOT EXISTS category_limits(user_id TEXT NOT NULL REFERENCES users(id),category TEXT NOT NULL,amount INTEGER NOT NULL CHECK(amount>0),PRIMARY KEY(user_id,category));`);
  if (
    !(
      db.prepare("PRAGMA table_info(transactions)").all() as { name: string }[]
    ).some((column) => column.name === "account_id")
  )
    db.exec("ALTER TABLE transactions ADD COLUMN account_id TEXT");
  db.exec(
    "CREATE INDEX IF NOT EXISTS transactions_account ON transactions(user_id,account_id)",
  );
}

export function listAccounts(
  db: AppDatabase,
  userId: string,
  includeArchived = false,
): MoneyAccount[] {
  return (
    db
      .prepare(
        `SELECT * FROM money_accounts WHERE user_id=? ${includeArchived ? "" : "AND archived=0"} ORDER BY sort,created_at,id`,
      )
      .all(userId) as unknown as Row[]
  ).map(toAccount);
}

export function findAccount(
  db: AppDatabase,
  userId: string,
  accountId: string,
): MoneyAccount | undefined {
  const row = db
    .prepare("SELECT * FROM money_accounts WHERE user_id=? AND id=?")
    .get(userId, accountId) as Row | undefined;
  return row ? toAccount(row) : undefined;
}

export type NewAccount = {
  kind: AccountKind;
  name: string;
  institution?: string;
  last4?: string;
  theme?: AccountTheme;
  creditLimit?: number;
  statementDay?: number | null;
  dueDay?: number | null;
  openingOwed?: number;
};
export function insertAccount(
  db: AppDatabase,
  userId: string,
  input: NewAccount,
  at = new Date().toISOString(),
) {
  const id = randomUUID();
  const sort = Number(
    (
      db
        .prepare(
          "SELECT COALESCE(MAX(sort),-1)+1 AS n FROM money_accounts WHERE user_id=?",
        )
        .get(userId) as { n: number }
    ).n,
  );
  db.prepare(
    "INSERT INTO money_accounts(id,user_id,kind,name,institution,last4,theme,credit_limit,statement_day,due_day,opening_owed,archived,sort,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?,?)",
  ).run(
    id,
    userId,
    input.kind,
    input.name,
    input.institution ?? "",
    input.last4 ?? "",
    input.theme ?? (input.kind === "credit" ? "ink" : "forest"),
    input.kind === "credit" ? (input.creditLimit ?? 0) : 0,
    input.kind === "credit" ? (input.statementDay ?? null) : null,
    input.kind === "credit" ? (input.dueDay ?? null) : null,
    input.kind === "credit" ? (input.openingOwed ?? 0) : 0,
    sort,
    at,
  );
  return id;
}

/**
 * The account that receives anything recorded without an explicit account.
 * Every user always has one, so an old client or a seed never leaves money
 * unassigned. The default starts empty: it is a place, not a balance.
 */
export function primaryAccountId(db: AppDatabase, userId: string) {
  const row = db
    .prepare(
      "SELECT id FROM money_accounts WHERE user_id=? AND archived=0 AND kind<>'credit' ORDER BY sort,created_at,id LIMIT 1",
    )
    .get(userId) as { id: string } | undefined;
  return row?.id ?? insertAccount(db, userId, { kind: "cash", name: "" });
}

/** Resolve a client-supplied account for a new record, or fall back to the default. */
export function resolveAccount(
  db: AppDatabase,
  userId: string,
  accountId: string | undefined,
  purpose: "income" | "expense",
) {
  if (!accountId) return primaryAccountId(db, userId);
  const account = findAccount(db, userId, accountId);
  if (!account) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
  if (account.archived) throw new DomainError("ACCOUNT_ARCHIVED", 409);
  if (purpose === "income" && isCredit(account))
    throw new DomainError("CARD_NO_INCOME", 400);
  return account.id;
}

/** Every dated effect on any account, derived only from the ledger and transfers. */
export function accountMovements(
  db: AppDatabase,
  userId: string,
): AccountMovement[] {
  const primary = primaryAccountId(db, userId);
  const rows = db
    .prepare(
      "SELECT kind,transaction_date,account_id,deltas FROM transactions WHERE user_id=? AND voided=0",
    )
    .all(userId) as {
    kind: string;
    transaction_date: string;
    account_id: string | null;
    deltas: string;
  }[];
  const movements: AccountMovement[] = [];
  for (const row of rows) {
    const net = Object.values(
      JSON.parse(row.deltas) as Record<string, number>,
    ).reduce((s, n) => s + n, 0);
    if (!net) continue;
    movements.push({
      accountId: row.account_id ?? primary,
      date: row.transaction_date,
      delta: net,
      type:
        row.kind === "income"
          ? "income"
          : row.kind === "expense"
            ? "expense"
            : "adjustment",
    });
  }
  for (const t of db
    .prepare(
      "SELECT kind,from_account,to_account,amount,transaction_date FROM account_transfers WHERE user_id=? AND voided=0",
    )
    .all(userId) as {
    kind: string;
    from_account: string;
    to_account: string;
    amount: number;
    transaction_date: string;
  }[]) {
    movements.push(
      {
        accountId: t.from_account,
        date: t.transaction_date,
        delta: -t.amount,
        type: "transfer-out",
      },
      {
        accountId: t.to_account,
        date: t.transaction_date,
        delta: t.amount,
        type: t.kind === "card_payment" ? "card-payment" : "transfer-in",
      },
    );
  }
  return movements;
}

/** Records must point at the user's own accounts; anything else is a reconciliation failure. */
export function accountsConsistent(db: AppDatabase, userId: string) {
  const stray = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM transactions t LEFT JOIN money_accounts a ON a.id=t.account_id AND a.user_id=t.user_id WHERE t.user_id=? AND t.account_id IS NOT NULL AND a.id IS NULL) +
        (SELECT COUNT(*) FROM account_transfers x WHERE x.user_id=? AND ((SELECT COUNT(*) FROM money_accounts a WHERE a.id=x.from_account AND a.user_id=x.user_id)=0 OR (SELECT COUNT(*) FROM money_accounts a WHERE a.id=x.to_account AND a.user_id=x.user_id)=0)) AS n`,
    )
    .get(userId, userId) as { n: number };
  return Number(stray.n) === 0;
}
