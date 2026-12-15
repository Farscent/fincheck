import type { DatabaseSync } from "node:sqlite";
import { today } from "../shared/dates.ts";

/** Cash flow only: internal allocations, opening adjustments and voided records are excluded. */
export function cashFlowYear(db: DatabaseSync, userId: string, year: number) {
  const cash = "user_id=? AND voided=0 AND kind IN ('income','expense')";
  const end = `${year + 1}-01-01`;
  const totals = db
    .prepare(
      `SELECT substr(transaction_date,1,7) AS month, kind, category, SUM(amount) AS amount FROM transactions WHERE ${cash} AND transaction_date>=? AND transaction_date<? GROUP BY month,kind,category`,
    )
    .all(userId, `${year}-01-01`, end) as {
    month: string;
    kind: "income" | "expense";
    category: string;
    amount: number;
  }[];
  const months = Array.from({ length: 12 }, (_, i) => ({
    month: `${year}-${String(i + 1).padStart(2, "0")}`,
    income: 0,
    expense: 0,
  }));
  const categories = new Map<string, number>();
  for (const row of totals) {
    const slot = months[Number(row.month.slice(5)) - 1];
    if (!slot) continue;
    slot[row.kind] += row.amount;
    if (row.kind === "expense")
      categories.set(
        row.category,
        (categories.get(row.category) ?? 0) + row.amount,
      );
  }
  const years = db
    .prepare(
      `SELECT DISTINCT substr(transaction_date,1,4) AS year FROM transactions WHERE ${cash}`,
    )
    .all(userId)
    .map((row) => Number(row.year));
  const recent = db
    .prepare(
      `SELECT id,kind,amount,description,category,transaction_date FROM transactions WHERE ${cash} ORDER BY transaction_date DESC,created_at DESC,id DESC LIMIT 5`,
    )
    .all(userId) as {
    id: string;
    kind: "income" | "expense";
    amount: number;
    description: string;
    category: string;
    transaction_date: string;
  }[];
  return {
    year,
    years: [...new Set([year, Number(today().slice(0, 4)), ...years])].sort(
      (a, b) => b - a,
    ),
    months,
    recent,
    categories: [...categories]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount),
  };
}
