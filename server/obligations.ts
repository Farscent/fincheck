import type { DatabaseSync } from "node:sqlite";
import type { AppDatabase } from "./database.ts";
import { occurrences, today, addDays, period } from "../shared/dates.ts";
import {
  allocate,
  suggestFunding,
  type Snapshot,
  type Allocation,
} from "../shared/finance.ts";
import { DomainError } from "./domain.ts";
export type Bill = {
  id: string;
  user_id: string;
  name: string;
  category: string;
  amount: number;
  start_date: string;
  end_date: string | null;
  frequency: "once" | "weekly" | "monthly" | "yearly";
  priority: number;
  active: number;
};
export function migrateObligations(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS bills(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),name TEXT NOT NULL,category TEXT NOT NULL,amount INTEGER NOT NULL,start_date TEXT NOT NULL,end_date TEXT,frequency TEXT NOT NULL,priority INTEGER NOT NULL,active INTEGER NOT NULL DEFAULT 1);
 CREATE TABLE IF NOT EXISTS bill_reservations(user_id TEXT NOT NULL,bill_instance_id TEXT NOT NULL,reserved INTEGER NOT NULL,PRIMARY KEY(user_id,bill_instance_id));
 CREATE TABLE IF NOT EXISTS planning_preferences(user_id TEXT PRIMARY KEY,expected_income INTEGER NOT NULL DEFAULT 0,next_income_date TEXT,emergency_percent INTEGER NOT NULL DEFAULT 40,goal_percent INTEGER NOT NULL DEFAULT 70);
 CREATE TABLE IF NOT EXISTS planning_windows(user_id TEXT PRIMARY KEY,start_date TEXT NOT NULL,end_date TEXT NOT NULL,days INTEGER NOT NULL);`);
}
export function bills(
  db: AppDatabase,
  userId: string,
  from: string,
  to: string,
) {
  const definitions = db
    .prepare("SELECT * FROM bills WHERE user_id=?")
    .all(userId) as unknown as Bill[];
  const paid = new Map<string, number>();
  for (const row of db
    .prepare(
      "SELECT bill_instance_id,amount FROM transactions WHERE user_id=? AND kind='expense' AND voided=0 AND bill_instance_id IS NOT NULL",
    )
    .all(userId) as { bill_instance_id: string; amount: number }[])
    paid.set(
      row.bill_instance_id,
      (paid.get(row.bill_instance_id) ?? 0) + row.amount,
    );
  const reserves = new Map(
    (
      db
        .prepare("SELECT * FROM bill_reservations WHERE user_id=?")
        .all(userId) as { bill_instance_id: string; reserved: number }[]
    ).map((r) => [r.bill_instance_id, r.reserved]),
  );
  return definitions
    .flatMap((b) =>
      occurrences(
        b.start_date,
        b.frequency,
        from,
        to,
        b.end_date ?? undefined,
      ).map((dueDate) => {
        const instanceId = b.id + ":" + dueDate,
          amountPaid = paid.get(instanceId) ?? 0,
          remaining = Math.max(0, b.amount - amountPaid),
          reserved = reserves.get(instanceId) ?? 0;
        const fundingStatus =
          remaining === 0
            ? "not_needed"
            : reserved === 0
              ? "unfunded"
              : reserved >= remaining
                ? "funded"
                : "partial";
        const paymentStatus =
          remaining === 0
            ? "paid"
            : amountPaid > 0
              ? "partial"
              : dueDate < today()
                ? "overdue"
                : "upcoming";
        return {
          ...b,
          instanceId,
          dueDate,
          paid: amountPaid,
          remaining,
          reserved,
          unfunded: Math.max(0, remaining - reserved),
          fundingStatus,
          paymentStatus,
        };
      }),
    )
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        a.dueDate.localeCompare(b.dueDate) ||
        a.id.localeCompare(b.id),
    );
}
export function instance(db: AppDatabase, userId: string, instanceId: string) {
  const date = instanceId.slice(-10);
  return bills(db, userId, date, date).find((b) => b.instanceId === instanceId);
}
export function reservedTotal(db: AppDatabase, userId: string) {
  return Number(
    (
      db
        .prepare(
          "SELECT COALESCE(SUM(reserved),0) AS n FROM bill_reservations WHERE user_id=?",
        )
        .get(userId) as { n: number }
    ).n,
  );
}
export function ensureReservations(
  db: AppDatabase,
  userId: string,
  state: Snapshot,
) {
  if (state.balances.essentials < reservedTotal(db, userId))
    throw new DomainError("RESERVED_FUNDS", 409);
}
export function payment(
  db: AppDatabase,
  userId: string,
  billId: string,
  amount: number,
) {
  const bill = instance(db, userId, billId);
  if (!bill) throw new DomainError("BILL_NOT_FOUND", 404);
  if (amount > bill.remaining) throw new DomainError("BILL_OVERPAYMENT");
  db.prepare(
    "INSERT INTO bill_reservations VALUES (?,?,?) ON CONFLICT(user_id,bill_instance_id) DO UPDATE SET reserved=excluded.reserved",
  ).run(userId, billId, Math.max(0, bill.reserved - amount));
  return bill;
}
export function planContext(
  db: AppDatabase,
  userId: string,
  state: Snapshot,
  amount: number,
  days: number,
  reference = today(),
) {
  const pref = db
    .prepare("SELECT * FROM planning_preferences WHERE user_id=?")
    .get(userId) as
    | {
        next_income_date: string | null;
        expected_income: number;
        emergency_percent: number;
        goal_percent: number;
      }
    | undefined;
  const next =
    pref?.next_income_date && pref.next_income_date > reference
      ? pref.next_income_date
      : null;
  const window = db
    .prepare("SELECT * FROM planning_windows WHERE user_id=?")
    .get(userId) as
    { start_date: string; end_date: string; days: number } | undefined;
  const continuing =
    !next &&
    window &&
    window.days === days &&
    window.start_date <= reference &&
    window.end_date >= reference;
  const start = continuing ? window.start_date : reference;
  const end = next
    ? addDays(next, -1)
    : continuing
      ? window.end_date
      : addDays(reference, days - 1);
  const horizon = Math.max(
    1,
    Math.min(
      365,
      Math.ceil((Date.parse(end) - Date.parse(start)) / 86400000) + 1,
    ),
  );
  // Include overdue unpaid obligations from each template start (dates supported 1900?2100).
  const oldest = (
    db
      .prepare("SELECT MIN(start_date) AS d FROM bills WHERE user_id=?")
      .get(userId) as { d: string | null }
  ).d;
  const due = bills(
    db,
    userId,
    oldest && oldest < reference ? oldest : start,
    end,
  ).filter((b) => b.remaining > 0);
  const paid = bills(db, userId, start, end).reduce((s, b) => s + b.paid, 0);
  const spent = (
    db
      .prepare(
        "SELECT amount,category,deltas FROM transactions WHERE user_id=? AND kind='expense' AND voided=0 AND bill_instance_id IS NULL AND transaction_date>=? AND transaction_date<=?",
      )
      .all(userId, start, reference) as {
      amount: number;
      category: string;
      deltas: string;
    }[]
  ).reduce(
    (s, row) =>
      s +
      (suggestFunding(row.category) === "essentials"
        ? row.amount
        : -Math.min(0, JSON.parse(row.deltas).essentials ?? 0)),
    paid,
  );
  const outstanding = due.reduce((s, b) => s + b.remaining, 0);
  const livingEstimate = Math.ceil(
    (state.profile.monthlyEssentials * horizon) / 30,
  );
  // Bills are included in the user's total essential estimate, not automatically added a second time.
  const overdueBeforePeriod = due
    .filter((b) => b.dueDate < start)
    .reduce((sum, b) => sum + b.remaining, 0);
  const dueInPeriod = due
    .filter((b) => b.dueDate >= start)
    .reduce((sum, b) => sum + b.remaining, 0);
  const grossNeed =
    Math.max(Math.max(0, livingEstimate - spent), dueInPeriod) +
    overdueBeforePeriod;
  const periodReservations = due.reduce((sum, bill) => sum + bill.reserved, 0);
  const outsideReservations = Math.max(
    0,
    reservedTotal(db, userId) - periodReservations,
  );
  const availableForPeriod = Math.max(
    0,
    state.balances.essentials - outsideReservations,
  );
  const missing = Math.max(0, grossNeed - availableForPeriod);
  const adjusted = {
    ...state,
    profile: {
      ...state.profile,
      monthlyEssentials: state.profile.monthlyEssentials,
    },
  };
  const allocation = allocate(adjusted, amount, horizon, {
    essentialNeed: missing,
    emergencyPercent: pref?.emergency_percent ?? 40,
    goalPercent: pref?.goal_percent ?? 70,
  });
  return {
    plan: allocation,
    context: {
      start,
      end,
      days: horizon,
      nextIncomeDate: next,
      assumption: next
        ? "next_income"
        : continuing
          ? "existing_period"
          : "horizon",
      livingEstimate,
      essentialSpent: spent,
      paidBills: paid,
      overdueBeforePeriod,
      outstandingBills: outstanding,
      existingEssentials: state.balances.essentials,
      availableForPeriod,
      outsideReservations,
      essentialTarget: grossNeed + outsideReservations,
      reservedBills: reservedTotal(db, userId),
      unfundedBills: due.reduce((s, b) => s + b.unfunded, 0),
      expectedIncome: pref?.expected_income ?? 0,
      bills: due,
    },
  };
}
