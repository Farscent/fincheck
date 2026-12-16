import type { DatabaseSync } from "node:sqlite";
import type { AppDatabase } from "./database.ts";
import { randomUUID } from "node:crypto";
import {
  MAX_MONEY,
  type Snapshot,
  type Allocation,
} from "../shared/finance.ts";
import { period, today } from "../shared/dates.ts";
import { DomainError } from "./domain.ts";
import { accountsConsistent, primaryAccountId } from "./account-store.ts";
export type Deltas = Record<string, number>;
export type Transaction = {
  id: string;
  user_id: string;
  event_id: string | null;
  kind: "income" | "expense" | "transfer" | "adjustment";
  amount: number;
  description: string;
  category: string;
  transaction_date: string;
  created_at: string;
  updated_at: string;
  estimated_date: number;
  voided: number;
  version: number;
  deltas: Deltas;
  plan?: Allocation;
  bill_instance_id: string | null;
  reservation_used?: number;
  /** Where the money physically sits. Null only for zero-sum internal activity. */
  account_id?: string | null;
};
export function vector(state: Snapshot): Deltas {
  return {
    ...state.balances,
    uncovered: -(state.uncovered ?? 0),
    ...Object.fromEntries(state.goals.map((g) => ["goal:" + g.id, g.saved])),
  };
}
export const sum = (d: Deltas) => Object.values(d).reduce((s, n) => s + n, 0);
export function difference(after: Deltas, before: Deltas): Deltas {
  return Object.fromEntries(
    [...new Set([...Object.keys(after), ...Object.keys(before)])]
      .map((k) => [k, (after[k] ?? 0) - (before[k] ?? 0)])
      .filter(([, v]) => v !== 0),
  );
}
export function applyDeltas(state: Snapshot, deltas: Deltas) {
  for (const [key, value] of Object.entries(deltas)) {
    if (!Number.isSafeInteger(value)) throw new DomainError("VALIDATION_ERROR");
    if (value === 0) continue;
    if (key === "uncovered") {
      const amount = (state.uncovered ?? 0) - value;
      if (!Number.isSafeInteger(amount) || amount < 0)
        throw new DomainError("RECONCILIATION_REQUIRED", 409);
      state.uncovered = amount;
    } else if (key.startsWith("goal:")) {
      const goal = state.goals.find((g) => g.id === key.slice(5));
      if (!goal || (value > 0 && goal.status === "deleted"))
        throw new DomainError("GOAL_NOT_FOUND", 404);
      if (goal.saved + value < 0)
        throw new DomainError("RECONCILIATION_REQUIRED", 409);
      if (goal.saved + value > MAX_MONEY)
        throw new DomainError("BALANCE_LIMIT");
      goal.saved += value;
    } else {
      if (!["essentials", "emergency", "flexible", "unallocated"].includes(key))
        throw new DomainError("VALIDATION_ERROR");
      const envelope = key as keyof Snapshot["balances"];
      const balance = state.balances[envelope] ?? 0;
      if (balance + value < 0)
        throw new DomainError("RECONCILIATION_REQUIRED", 409);
      if (balance + value > MAX_MONEY) throw new DomainError("BALANCE_LIMIT");
      state.balances[envelope] = balance + value;
    }
  }
}
export function insertTransaction(
  db: AppDatabase,
  transaction: Omit<Transaction, "version" | "voided">,
) {
  db.prepare(
    "INSERT INTO transactions(id,user_id,event_id,kind,amount,description,category,transaction_date,created_at,updated_at,estimated_date,voided,version,deltas,plan,bill_instance_id,reservation_used,account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,0,1,?,?,?,?,?)",
  ).run(
    transaction.id,
    transaction.user_id,
    transaction.event_id,
    transaction.kind,
    transaction.amount,
    transaction.description,
    transaction.category,
    transaction.transaction_date,
    transaction.created_at,
    transaction.updated_at,
    transaction.estimated_date,
    JSON.stringify(transaction.deltas),
    transaction.plan ? JSON.stringify(transaction.plan) : null,
    transaction.bill_instance_id,
    transaction.reservation_used ?? 0,
    transaction.account_id ?? null,
  );
}
export function transactions(db: AppDatabase, userId: string): Transaction[] {
  return (
    db
      .prepare(
        "SELECT * FROM transactions WHERE user_id=? ORDER BY transaction_date,created_at,id",
      )
      .all(userId) as unknown as (Omit<Transaction, "deltas" | "plan"> & {
      deltas: string;
      plan: string | null;
    })[]
  ).map((row) => ({
    ...row,
    deltas: JSON.parse(row.deltas),
    plan: row.plan ? JSON.parse(row.plan) : undefined,
  }));
}
export function migrateLedger(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS transactions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),event_id TEXT,kind TEXT NOT NULL,amount INTEGER NOT NULL,description TEXT NOT NULL,category TEXT NOT NULL,transaction_date TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,estimated_date INTEGER NOT NULL DEFAULT 0,voided INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,deltas TEXT NOT NULL,plan TEXT,bill_instance_id TEXT,UNIQUE(user_id,event_id));
 CREATE INDEX IF NOT EXISTS transactions_period ON transactions(user_id,transaction_date);
 CREATE TABLE IF NOT EXISTS ledger_origins(user_id TEXT PRIMARY KEY REFERENCES users(id),recording_start TEXT NOT NULL,legacy INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS transaction_revisions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,transaction_id TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS command_fingerprints(user_id TEXT NOT NULL,command_id TEXT NOT NULL,hash TEXT NOT NULL,PRIMARY KEY(user_id,command_id));`);
  if (
    !(
      db.prepare("PRAGMA table_info(transactions)").all() as { name: string }[]
    ).some((column) => column.name === "reservation_used")
  )
    db.exec(
      "ALTER TABLE transactions ADD COLUMN reservation_used INTEGER NOT NULL DEFAULT 0",
    );
  if (
    !(
      db.prepare("PRAGMA table_info(transactions)").all() as { name: string }[]
    ).some((column) => column.name === "account_id")
  )
    db.exec("ALTER TABLE transactions ADD COLUMN account_id TEXT");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const account of db
      .prepare(
        "SELECT accounts.user_id,state,users.created_at FROM accounts JOIN users ON users.id=accounts.user_id",
      )
      .all() as { user_id: string; state: string; created_at: string }[]) {
      if (
        db
          .prepare("SELECT 1 FROM ledger_origins WHERE user_id=?")
          .get(account.user_id)
      )
        continue;
      const state = JSON.parse(account.state) as Snapshot,
        net: Deltas = {};
      const history = db
        .prepare("SELECT * FROM events WHERE user_id=? ORDER BY rowid")
        .all(account.user_id) as {
        id: string;
        kind: string;
        payload: string;
        created_at: string;
      }[];
      for (const event of history) {
        const payload = JSON.parse(event.payload);
        let deltas: Deltas = {},
          kind: Transaction["kind"],
          description: string,
          category: string,
          amount: number;
        if (event.kind === "income") {
          const p = payload.plan as Allocation;
          deltas = {
            essentials: p.essentials,
            emergency: p.emergency,
            flexible: p.flexible,
            ...Object.fromEntries(
              p.goals.map((g) => ["goal:" + g.id, g.amount]),
            ),
          };
          kind = "income";
          amount = payload.amount;
          description = payload.source;
          category = "income";
        } else if (event.kind === "movement") {
          deltas = {
            [payload.envelope === "goal"
              ? "goal:" + payload.goalId
              : payload.envelope]: -payload.amount,
          };
          kind = "expense";
          amount = payload.amount;
          description = payload.note;
          category = payload.envelope;
        } else continue;
        for (const [key, n] of Object.entries(deltas))
          net[key] = (net[key] ?? 0) + n;
        insertTransaction(db, {
          id: event.id,
          user_id: account.user_id,
          event_id: event.id,
          kind,
          amount,
          description,
          category,
          deltas,
          transaction_date: today(new Date(event.created_at)),
          created_at: event.created_at,
          updated_at: event.created_at,
          estimated_date: 1,
          plan: payload.plan,
          bill_instance_id: null,
        });
      }
      const residual = difference(vector(state), net);
      if (Object.values(residual).some((n) => n !== 0))
        insertTransaction(db, {
          id: randomUUID(),
          user_id: account.user_id,
          event_id: null,
          kind: "adjustment",
          amount: sum(residual),
          description: "",
          category: "opening_balance",
          deltas: residual,
          transaction_date: today(new Date(account.created_at)),
          created_at: account.created_at,
          updated_at: account.created_at,
          estimated_date: 1,
          bill_instance_id: null,
        });
      db.prepare("INSERT INTO ledger_origins VALUES (?,?,1)").run(
        account.user_id,
        today(new Date(account.created_at)),
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function recordFinancialCommand(
  db: AppDatabase,
  userId: string,
  eventId: string,
  kind: string,
  payload: any,
  before: Snapshot,
  after: Snapshot,
  body: any,
  at: string,
) {
  const deltas = difference(vector(after), vector(before));
  if (
    ![
      "income",
      "movement",
      "transfer",
      "profile",
      "allocation",
      "goal-funds",
      "goal-status",
      "account-open",
    ].includes(kind)
  )
    return;
  const total = sum(deltas);
  if (!Object.keys(deltas).length) return;
  const type =
    kind === "income"
      ? "income"
      : kind === "movement"
        ? "expense"
        : kind !== "profile" && kind !== "account-open"
          ? "transfer"
          : "adjustment";
  const transactionDate = body.transactionDate ?? today();
  insertTransaction(db, {
    id: eventId,
    user_id: userId,
    event_id: eventId,
    kind: type,
    amount:
      type === "expense"
        ? -total
        : type === "transfer"
          ? sum(
              Object.fromEntries(
                Object.entries(deltas).filter(([, n]) => n > 0),
              ),
            )
          : total,
    description: payload.source ?? payload.note ?? "",
    category:
      body.category ??
      (type === "income"
        ? "income"
        : type === "adjustment"
          ? "opening_balance"
          : (payload.envelope ?? "transfer")),
    transaction_date: transactionDate,
    created_at: at,
    updated_at: at,
    estimated_date: 0,
    deltas:
      type === "expense" && payload.funding
        ? { [payload.funding]: deltas[payload.funding] ?? 0, ...deltas }
        : deltas,
    plan: payload.plan,
    bill_instance_id: body.billInstanceId ?? null,
    reservation_used: payload.reservationUsed ?? 0,
    account_id:
      payload.accountId ?? (total !== 0 ? primaryAccountId(db, userId) : null),
  });
}
export function monthlySummary(
  db: AppDatabase,
  userId: string,
  month: string,
) {
  const { start, end, previous } = period(month),
    all = transactions(db, userId).filter((t) => !t.voided),
    selected = all.filter(
      (t) => t.transaction_date >= start && t.transaction_date <= end,
    );
  const origin = db
    .prepare(
      "SELECT recording_start,legacy FROM ledger_origins WHERE user_id=?",
    )
    .get(userId) as { recording_start: string; legacy: number } | undefined;
  const totals = (rows: Transaction[]) => {
    const income = rows
        .filter((t) => t.kind === "income")
        .reduce((s, t) => s + t.amount, 0),
      expenses = rows
        .filter((t) => t.kind === "expense")
        .reduce((s, t) => s + t.amount, 0),
      adjustments = rows
        .filter((t) => t.kind === "adjustment")
        .reduce((s, t) => s + sum(t.deltas), 0),
      categories: Record<string, number> = {};
    let emergency = 0,
      goals = 0,
      essentialExpenses = 0,
      flexibleExpenses = 0;
    for (const t of rows) {
      if (t.kind === "expense") {
        categories[t.category] = (categories[t.category] ?? 0) + t.amount;
        essentialExpenses -= Math.min(0, t.deltas.essentials ?? 0);
        flexibleExpenses -= Math.min(0, t.deltas.flexible ?? 0);
      }
      if (t.kind === "income" || t.kind === "transfer") {
        emergency += t.deltas.emergency ?? 0;
        goals += Object.entries(t.deltas)
          .filter(([k]) => k.startsWith("goal:"))
          .reduce((s, [, v]) => s + v, 0);
      }
    }
    return {
      income,
      expenses,
      netCashFlow: income - expenses,
      adjustments,
      categories,
      emergencyContributions: emergency,
      goalContributions: goals,
      savingsAllocations: emergency + goals,
      essentialExpenses,
      flexibleExpenses,
    };
  };
  const current = totals(selected),
    previousRange = period(previous),
    prior = totals(
      all.filter(
        (t) =>
          t.transaction_date >= previousRange.start &&
          t.transaction_date <= previousRange.end,
      ),
    );
  const opening = all
      .filter((t) => t.transaction_date < start)
      .reduce((s, t) => s + sum(t.deltas), 0),
    closing = opening + current.netCashFlow + current.adjustments;
  const incomplete =
    !origin ||
    !!origin.legacy ||
    origin.recording_start > start ||
    selected.some((t) => t.estimated_date);
  const previousIncomplete =
    !origin || !!origin.legacy || origin.recording_start > previousRange.start;
  const comparison = Object.fromEntries(
    ["income", "expenses", "netCashFlow", "savingsAllocations"].map((key) => {
      const k = key as keyof Pick<
        typeof current,
        "income" | "expenses" | "netCashFlow" | "savingsAllocations"
      >;
      return [
        key,
        {
          change: current[k] - prior[k],
          percentage:
            prior[k] > 0 && !incomplete && !previousIncomplete
              ? Math.round(((current[k] - prior[k]) / prior[k]) * 1000) / 10
              : null,
        },
      ];
    }),
  );
  return {
    month,
    ...current,
    openingBalance: opening,
    closingBalance: closing,
    incomplete,
    previousMonth: previous,
    previous: prior,
    comparison,
    transactions: selected,
  };
}

export function assertLedger(
  db: AppDatabase,
  userId: string,
  state: Snapshot,
) {
  const net: Deltas = {};
  for (const row of transactions(db, userId).filter((t) => !t.voided))
    for (const [key, n] of Object.entries(row.deltas))
      net[key] = (net[key] ?? 0) + n;
  if (Object.keys(difference(vector(state), net)).length)
    throw new DomainError("LEDGER_MISMATCH", 409);
  if (!accountsConsistent(db, userId))
    throw new DomainError("LEDGER_MISMATCH", 409);
}
