import { addDays, period } from "./dates.ts";

export const ACCOUNT_KINDS = ["cash", "savings", "debit", "credit"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];
/** Generic card finishes. Real issuer artwork is intentionally not modelled. */
export const ACCOUNT_THEMES = [
  "forest",
  "sage",
  "sand",
  "peach",
  "slate",
  "ink",
] as const;
export type AccountTheme = (typeof ACCOUNT_THEMES)[number];
export const MAX_ACTIVE_ACCOUNTS = 20;
export const EXPENSE_CATEGORIES = [
  "food",
  "rent",
  "transport",
  "utilities",
  "medical",
  "education",
  "debt",
  "family",
  "entertainment",
  "shopping",
  "subscription",
  "other",
] as const;

export type MoneyAccount = {
  id: string;
  kind: AccountKind;
  /** Empty for the automatically created default; the UI supplies the label. */
  name: string;
  institution: string;
  last4: string;
  theme: AccountTheme;
  creditLimit: number;
  statementDay: number | null;
  dueDay: number | null;
  /** Debt carried in before tracking began. It is never part of planning funds. */
  openingOwed: number;
  archived: boolean;
  createdAt: string;
};

/**
 * One signed effect on one account. Income and top-ups are positive, spending
 * is negative. Transfers produce two movements that cancel out.
 */
export type AccountMovement = {
  accountId: string;
  date: string;
  delta: number;
  type:
    | "income"
    | "expense"
    | "adjustment"
    | "transfer-in"
    | "transfer-out"
    | "card-payment";
};

export const isCredit = (account: Pick<MoneyAccount, "kind">) =>
  account.kind === "credit";

export type AccountFigures = {
  /** Signed: a credit card is negative while money is owed. */
  balance: number;
  owed: number;
  available: number | null;
  startOfMonth: number;
  moneyIn: number;
  used: number;
  spent: number;
};

/** Figures for one account in one month. `asOf` caps the balance (defaults to everything). */
export function accountFigures(
  account: MoneyAccount,
  movements: AccountMovement[],
  month: string,
  asOf?: string,
): AccountFigures {
  const { start, end } = period(month);
  const opening = isCredit(account) ? -account.openingOwed : 0;
  const mine = movements.filter((m) => m.accountId === account.id);
  const cap = asOf ?? "9999-12-31";
  const balance =
    opening +
    mine.filter((m) => m.date <= cap).reduce((s, m) => s + m.delta, 0);
  const startOfMonth =
    opening +
    mine.filter((m) => m.date < start).reduce((s, m) => s + m.delta, 0);
  const inMonth = mine.filter((m) => m.date >= start && m.date <= end);
  const owed = isCredit(account) ? Math.max(0, -balance) : 0;
  return {
    balance,
    owed,
    available: isCredit(account)
      ? Math.max(0, account.creditLimit - owed)
      : null,
    startOfMonth,
    moneyIn: inMonth
      .filter((m) => m.delta > 0)
      .reduce((s, m) => s + m.delta, 0),
    used: inMonth.filter((m) => m.delta < 0).reduce((s, m) => s - m.delta, 0),
    spent: inMonth
      .filter((m) => m.type === "expense")
      .reduce((s, m) => s - m.delta, 0),
  };
}

/**
 * Assets minus card debt. `previous` is null until the account book has
 * recorded activity before the month, so a first month never shows a fake change.
 */
export function netWorth(
  accounts: MoneyAccount[],
  movements: AccountMovement[],
  month: string,
  asOf?: string,
) {
  const at = (cap?: string) => {
    let assets = 0,
      owed = 0;
    for (const account of accounts) {
      const figures = accountFigures(account, movements, month, cap);
      if (isCredit(account)) owed += figures.owed;
      else assets += figures.balance;
    }
    return { assets, owed, total: assets - owed };
  };
  const { start } = period(month);
  const before = addDays(start, -1);
  const current = at(asOf);
  const hadHistory = movements.some((m) => m.date <= before);
  const previous = hadHistory ? at(before).total : null;
  return {
    ...current,
    previous,
    change: previous === null ? null : current.total - previous,
  };
}

function clampedDay(year: number, monthIndex: number, day: number) {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, monthIndex, Math.min(day, last)))
    .toISOString()
    .slice(0, 10);
}
/** The next calendar date on or after `from` that falls on `day`. Short months use their last day. */
export function nextDayOfMonth(day: number, from: string) {
  const year = Number(from.slice(0, 4)),
    month = Number(from.slice(5, 7)) - 1;
  const here = clampedDay(year, month, day);
  return here >= from ? here : clampedDay(year, month + 1, day);
}
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function cardDue(
  account: Pick<MoneyAccount, "dueDay" | "kind">,
  owed: number,
  from: string,
) {
  if (account.kind !== "credit" || !account.dueDay || owed <= 0) return null;
  const date = nextDayOfMonth(account.dueDay, from);
  return { date, daysLeft: daysBetween(from, date) };
}

export function monthDays(month: string) {
  return Number(period(month).end.slice(8, 10));
}
/** Whole days remaining in the month, counting today. Past months have none. */
export function daysLeft(month: string, date: string) {
  const { start, end } = period(month);
  if (date < start) return monthDays(month);
  if (date > end) return 0;
  return daysBetween(date, end) + 1;
}
export function safeToSpendPerDay(safe: number, month: string, date: string) {
  const left = daysLeft(month, date);
  return { perDay: left > 0 ? Math.floor(safe / left) : 0, daysLeft: left };
}

export type LimitStatus = "within" | "ahead" | "exceeded";
/**
 * Compares spending with an even daily pace through the month. "ahead" means
 * spending is faster than the pace, not that the limit is broken.
 */
export function limitPace(
  limit: number,
  spent: number,
  month: string,
  date: string,
) {
  const { start, end } = period(month);
  const total = monthDays(month);
  const elapsed =
    date < start ? 0 : date > end ? total : Number(date.slice(8, 10));
  const expected = Math.floor((limit * elapsed) / total);
  const status: LimitStatus =
    spent > limit ? "exceeded" : spent > expected ? "ahead" : "within";
  return {
    remaining: limit - spent,
    ratio: limit > 0 ? Math.min(1, spent / limit) : 0,
    expected,
    status,
  };
}

/** Per-day expense totals for a month, ready for a calendar grid. */
export function dailyTotals(
  rows: { date: string; amount: number }[],
  month: string,
) {
  const { start } = period(month);
  const days = Array.from({ length: monthDays(month) }, (_, i) => ({
    date: addDays(start, i),
    amount: 0,
    count: 0,
  }));
  for (const row of rows) {
    const slot = days[Number(row.date.slice(8, 10)) - 1];
    if (slot && row.date.startsWith(month)) {
      slot.amount += row.amount;
      slot.count++;
    }
  }
  return days;
}
