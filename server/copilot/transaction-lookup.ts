import type { AppDatabase } from "../database.ts";
import { addDays, period, validDate } from "../../shared/dates.ts";
import type { Transaction } from "../ledger.ts";
import {
  hasMonthReference,
  questionPeriod,
  transactionOrder,
} from "./intent.ts";

export function lookupTransactions(
  db: AppDatabase,
  userId: string,
  question: string,
  asOf: string,
  suppliedPeriod?: string,
) {
  const date = question.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  const yesterday = /\b(yesterday|kemarin)\b/i.test(question);
  const today = /\b(today|hari ini)\b/i.test(question);
  const day =
    date[0] ?? (yesterday ? addDays(asOf, -1) : today ? asOf : undefined);
  if (
    date.length > 1 ||
    (yesterday && today) ||
    (date[0] && (today || yesterday)) ||
    (day && (!validDate(day) || day > asOf))
  )
    return null;

  const monthMarker = suppliedPeriod || hasMonthReference(question);
  const month =
    !day && monthMarker
      ? questionPeriod(question, asOf, suppliedPeriod)
      : undefined;
  if (!day && monthMarker && !month) return null;
  const range = day
    ? { start: day, end: day }
    : month
      ? period(month)
      : undefined;
  const quotedTerm = question.match(/["“]([^"”]+)["”]/)?.[1];
  const inferredTerm = question.match(
    /\b(?:called|named|bernama|dengan catatan|pay for|bayar untuk|for|untuk|did i buy|(?:aku|saya) beli)\s+(.+?)(?=\s+(?:on|pada|yesterday|kemarin|today|hari ini|this month|last month|bulan ini|bulan lalu)\b|[?!.]|$)/i,
  )?.[1];
  const term = (
    quotedTerm ??
    (inferredTerm && !hasMonthReference(inferredTerm)
      ? inferredTerm
      : undefined)
  )?.trim();
  const order = transactionOrder(question);
  const recent = /\b(recent|terbaru)\b/i.test(question);
  if (!range && !term && !order && !recent) return null;
  const direction = order === "first" ? "ASC" : "DESC";

  const kind =
    /\b(expense|pengeluaran|payment|pembayaran|pay|spend|bayar|kubayar|habiskan)\b/i.test(
      question,
    )
      ? "expense"
      : /\b(income|pemasukan)\b/i.test(question)
        ? "income"
        : null;
  const matches = db
    .prepare(
      `SELECT kind, amount, description, category, transaction_date, estimated_date
     FROM transactions
     WHERE user_id = ? AND voided = 0 AND kind IN ('income','expense')
       AND transaction_date BETWEEN ? AND ? AND transaction_date <= ?
        AND (CAST(? AS TEXT) IS NULL OR kind = ?)
        AND (CAST(? AS TEXT) IS NULL OR ${db.dialect === "postgres" ? "strpos" : "instr"}(lower(description), lower(?)) > 0 OR lower(category) = lower(?))
     ORDER BY transaction_date ${direction}, created_at ${direction}, id ${direction}
     LIMIT ?`,
    )
    .all(
      userId,
      range?.start ?? "1900-01-01",
      range?.end ?? asOf,
      asOf,
      kind,
      kind,
      term || null,
      term || null,
      term || null,
      order ? 1 : 6,
    ) as Pick<
    Transaction,
    | "kind"
    | "amount"
    | "description"
    | "category"
    | "transaction_date"
    | "estimated_date"
  >[];
  return {
    month: day?.slice(0, 7) ?? month,
    day,
    order,
    rows: matches.slice(0, 5),
    more: matches.length > 5,
  };
}
