import type { Express, Request } from "express";
import type { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  ACCOUNT_KINDS,
  ACCOUNT_THEMES,
  EXPENSE_CATEGORIES,
  MAX_ACTIVE_ACCOUNTS,
  accountFigures,
  cardDue,
  dailyTotals,
  isCredit,
  limitPace,
  monthDays,
  netWorth,
  safeToSpendPerDay,
  type MoneyAccount,
} from "../shared/accounts.ts";
import { MAX_MONEY, spendingRoom } from "../shared/finance.ts";
import { period, today, validDate } from "../shared/dates.ts";
import type { State } from "./app.ts";
import { DomainError } from "./domain.ts";
import { applyDeltas, monthlySummary, transactions } from "./ledger.ts";
import { planContext } from "./obligations.ts";
import {
  accountMovements,
  findAccount,
  insertAccount,
  listAccounts,
  primaryAccountId,
} from "./account-store.ts";

type Req = Request & { userId?: string };
type Dependencies = {
  load: (id: string) => State;
  command: (
    req: Req,
    kind: string,
    id: string,
    mutate: (state: State) => unknown,
  ) => unknown;
};

const money = z.number().int().min(1).max(MAX_MONEY),
  moneyOrZero = z.number().int().min(0).max(MAX_MONEY),
  id = z.string().uuid(),
  monthKey = z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .refine((v) => validDate(v + "-01")),
  actualDate = z.string().refine((v) => validDate(v) && v <= today()),
  day = z.number().int().min(1).max(31);

const accountFields = {
  name: z.string().trim().min(1).max(40),
  institution: z.string().trim().max(40).default(""),
  last4: z.union([z.literal(""), z.string().regex(/^\d{4}$/)]).default(""),
  theme: z.enum(ACCOUNT_THEMES).optional(),
  creditLimit: moneyOrZero.optional(),
  statementDay: day.nullable().optional(),
  dueDay: day.nullable().optional(),
};
const createAccount = z
  .object({
    kind: z.enum(ACCOUNT_KINDS),
    ...accountFields,
    openingBalance: moneyOrZero.optional(),
    openingOwed: moneyOrZero.optional(),
    transactionDate: actualDate.optional(),
    commandId: id,
  })
  .strict()
  .superRefine((v, ctx) => {
    const card = v.kind === "credit";
    const bad = (path: string) =>
      ctx.addIssue({ code: "custom", path: [path], message: "not allowed" });
    if (card) {
      if (v.openingBalance !== undefined) bad("openingBalance");
      if (!v.creditLimit) bad("creditLimit");
    } else {
      for (const key of [
        "openingOwed",
        "creditLimit",
        "statementDay",
        "dueDay",
      ] as const)
        if (v[key] !== undefined && v[key] !== null) bad(key);
    }
  });
const updateAccount = z.object({ accountId: id, ...accountFields }).strict();
const transferFields = {
  amount: money,
  note: z.string().trim().max(160).default(""),
  transactionDate: actualDate.optional(),
  commandId: id,
};

export function installAccounts(
  app: Express,
  db: DatabaseSync,
  { load, command }: Dependencies,
) {
  /** Zero-sum history written before accounts existed belongs to the default account. */
  function backfill(userId: string) {
    const primary = primaryAccountId(db, userId);
    for (const row of db
      .prepare(
        "SELECT id,deltas FROM transactions WHERE user_id=? AND account_id IS NULL AND kind IN ('income','expense','adjustment')",
      )
      .all(userId) as { id: string; deltas: string }[]) {
      const net = Object.values(
        JSON.parse(row.deltas) as Record<string, number>,
      ).reduce((s, n) => s + n, 0);
      if (net)
        db.prepare(
          "UPDATE transactions SET account_id=? WHERE id=? AND user_id=?",
        ).run(primary, row.id, userId);
    }
  }
  function view(
    account: MoneyAccount,
    movements: ReturnType<typeof accountMovements>,
    month: string,
    date: string,
  ) {
    const current = date.slice(0, 7);
    const figures = accountFigures(
      account,
      movements,
      month,
      month < current ? period(month).end : undefined,
    );
    return {
      ...account,
      ...figures,
      due: cardDue(
        account,
        figures.owed,
        month < current ? period(month).end : date,
      ),
    };
  }

  app.get("/api/accounts", (req: Req, res) => {
    const userId = req.userId!;
    const { month = today().slice(0, 7), archived } = z
      .object({
        month: monthKey.optional(),
        archived: z.enum(["0", "1"]).optional(),
      })
      .parse(req.query);
    backfill(userId);
    const date = today(),
      movements = accountMovements(db, userId),
      active = listAccounts(db, userId),
      primary = primaryAccountId(db, userId),
      cap = month < date.slice(0, 7) ? period(month).end : undefined;
    res.json({
      month,
      primaryId: primary,
      accounts: (archived === "1"
        ? listAccounts(db, userId, true)
        : active
      ).map((a) => view(a, movements, month, date)),
      summary: netWorth(active, movements, month, cap),
      revision: load(userId).revision,
    });
  });

  app.get("/api/accounts/:id", (req: Req, res) => {
    const userId = req.userId!;
    const { month = today().slice(0, 7) } = z
      .object({ month: monthKey.optional() })
      .parse(req.query);
    backfill(userId);
    const account = findAccount(db, userId, String(req.params.id));
    if (!account) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
    const primary = primaryAccountId(db, userId),
      { start, end } = period(month),
      movements = accountMovements(db, userId);
    const items: Record<string, unknown>[] = [];
    for (const t of transactions(db, userId)) {
      const net = Object.values(t.deltas).reduce((s, n) => s + n, 0);
      if (
        t.voided ||
        !net ||
        (t.account_id ?? primary) !== account.id ||
        t.transaction_date < start ||
        t.transaction_date > end
      )
        continue;
      items.push({
        source: "transaction",
        id: t.id,
        kind: t.kind,
        amount: t.amount,
        description: t.description,
        category: t.category,
        date: t.transaction_date,
        createdAt: t.created_at,
      });
    }
    for (const t of db
      .prepare(
        "SELECT * FROM account_transfers WHERE user_id=? AND voided=0 AND (from_account=? OR to_account=?) AND transaction_date>=? AND transaction_date<=?",
      )
      .all(userId, account.id, account.id, start, end) as {
      id: string;
      kind: string;
      from_account: string;
      to_account: string;
      amount: number;
      note: string;
      transaction_date: string;
      created_at: string;
    }[])
      items.push({
        source: "transfer",
        id: t.id,
        kind: t.kind,
        amount: t.amount,
        description: t.note,
        category: t.kind,
        date: t.transaction_date,
        createdAt: t.created_at,
        direction: t.to_account === account.id ? "in" : "out",
        fromAccount: t.from_account,
        toAccount: t.to_account,
      });
    items.sort(
      (a, b) =>
        String(b.date).localeCompare(String(a.date)) ||
        String(b.createdAt).localeCompare(String(a.createdAt)),
    );
    res.json({
      month,
      account: view(account, movements, month, today()),
      items,
    });
  });

  app.post("/api/accounts", (req: Req, res) => {
    const input = createAccount.parse(req.body);
    res.json(
      command(req, "account-open", input.commandId, (state) => {
        const userId = req.userId!;
        if (listAccounts(db, userId).length >= MAX_ACTIVE_ACCOUNTS)
          throw new DomainError("ACCOUNT_LIMIT", 409);
        backfill(userId);
        const accountId = insertAccount(db, userId, {
          kind: input.kind,
          name: input.name,
          institution: input.institution,
          last4: input.last4,
          theme: input.theme,
          creditLimit: input.creditLimit,
          statementDay: input.statementDay,
          dueDay: input.dueDay,
          openingOwed: input.openingOwed,
        });
        const opening = input.openingBalance ?? 0;
        if (opening > 0) applyDeltas(state, { unallocated: opening });
        return { accountId, kind: input.kind, openingBalance: opening };
      }),
    );
  });

  app.post("/api/accounts/update", (req: Req, res) => {
    const input = updateAccount.parse(req.body);
    const userId = req.userId!;
    const account = findAccount(db, userId, input.accountId);
    if (!account) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
    if (
      !isCredit(account) &&
      (input.creditLimit || input.statementDay || input.dueDay)
    )
      throw new DomainError("VALIDATION_ERROR");
    db.prepare(
      "UPDATE money_accounts SET name=?,institution=?,last4=?,theme=?,credit_limit=?,statement_day=?,due_day=? WHERE id=? AND user_id=?",
    ).run(
      input.name,
      input.institution,
      input.last4,
      input.theme ?? account.theme,
      isCredit(account) ? (input.creditLimit ?? account.creditLimit) : 0,
      isCredit(account) ? (input.statementDay ?? null) : null,
      isCredit(account) ? (input.dueDay ?? null) : null,
      account.id,
      userId,
    );
    res.json({ accountId: account.id });
  });

  app.post("/api/accounts/archive", (req: Req, res) => {
    const input = z
      .object({ accountId: id, archived: z.boolean() })
      .strict()
      .parse(req.body);
    const userId = req.userId!;
    const account = findAccount(db, userId, input.accountId);
    if (!account) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
    if (input.archived && !account.archived) {
      backfill(userId);
      const figures = accountFigures(
        account,
        accountMovements(db, userId),
        today().slice(0, 7),
      );
      if (figures.balance !== 0 && !(isCredit(account) && figures.owed === 0))
        throw new DomainError("ACCOUNT_NOT_EMPTY", 409);
      const others = listAccounts(db, userId).filter(
        (a) => a.id !== account.id && !isCredit(a),
      );
      if (!isCredit(account) && !others.length)
        throw new DomainError("ACCOUNT_LAST", 409);
    }
    db.prepare(
      "UPDATE money_accounts SET archived=? WHERE id=? AND user_id=?",
    ).run(input.archived ? 1 : 0, account.id, userId);
    res.json({ accountId: account.id, archived: input.archived });
  });

  /** Validates and returns the kind of movement. Pots never change: only where money sits does. */
  function checkTransfer(
    userId: string,
    from: string,
    to: string,
    amount: number,
  ) {
    const source = findAccount(db, userId, from),
      target = findAccount(db, userId, to);
    if (!source || !target) throw new DomainError("ACCOUNT_NOT_FOUND", 404);
    if (source.archived || target.archived)
      throw new DomainError("ACCOUNT_ARCHIVED", 409);
    if (source.id === target.id || isCredit(source))
      throw new DomainError("TRANSFER_INVALID");
    const movements = accountMovements(db, userId),
      month = today().slice(0, 7);
    if (accountFigures(source, movements, month).balance < amount)
      throw new DomainError("ACCOUNT_INSUFFICIENT", 409);
    if (
      isCredit(target) &&
      accountFigures(target, movements, month).owed < amount
    )
      throw new DomainError("CARD_PAYMENT_EXCEEDS", 409);
    return isCredit(target) ? ("card_payment" as const) : ("transfer" as const);
  }

  app.post("/api/accounts/transfer", (req: Req, res) => {
    const input = z
      .object({ from: id, to: id, ...transferFields })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "account-transfer", input.commandId, () => {
        const userId = req.userId!;
        backfill(userId);
        const kind = checkTransfer(userId, input.from, input.to, input.amount),
          transferId = randomUUID(),
          at = new Date().toISOString();
        db.prepare(
          "INSERT INTO account_transfers(id,user_id,kind,from_account,to_account,amount,note,transaction_date,created_at,updated_at,voided) VALUES (?,?,?,?,?,?,?,?,?,?,0)",
        ).run(
          transferId,
          userId,
          kind,
          input.from,
          input.to,
          input.amount,
          input.note,
          input.transactionDate ?? today(),
          at,
          at,
        );
        return {
          transferId,
          kind,
          from: input.from,
          to: input.to,
          amount: input.amount,
        };
      }),
    );
  });

  app.post("/api/accounts/transfers/delete", (req: Req, res) => {
    const input = z
      .object({ transferId: id, commandId: id })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "account-transfer-delete", input.commandId, () => {
        const result = db
          .prepare(
            "UPDATE account_transfers SET voided=1,updated_at=? WHERE id=? AND user_id=? AND voided=0",
          )
          .run(new Date().toISOString(), input.transferId, req.userId!);
        if (!Number(result.changes))
          throw new DomainError("TRANSFER_NOT_FOUND", 404);
        return { transferId: input.transferId };
      }),
    );
  });

  app.get("/api/limits", (req: Req, res) => {
    const userId = req.userId!;
    const { month = today().slice(0, 7) } = z
      .object({ month: monthKey.optional() })
      .parse(req.query);
    const state = load(userId),
      date = today(),
      spent = monthlySummary(db, userId, month).categories;
    const shortfall = state.onboarded
      ? planContext(db, userId, state, 0, state.profile.horizonDays).plan
          .shortfall
      : 0;
    const safe = spendingRoom(
      state.balances.flexible,
      shortfall,
      state.uncovered,
    );
    res.json({
      month,
      limits: (
        db
          .prepare(
            "SELECT category,amount FROM category_limits WHERE user_id=? ORDER BY category",
          )
          .all(userId) as { category: string; amount: number }[]
      ).map((row) => ({
        category: row.category,
        amount: row.amount,
        spent: spent[row.category] ?? 0,
        ...limitPace(row.amount, spent[row.category] ?? 0, month, date),
      })),
      daily: { safe, ...safeToSpendPerDay(safe, month, date) },
    });
  });

  app.post("/api/limits", (req: Req, res) => {
    const input = z
      .object({
        category: z.enum(EXPENSE_CATEGORIES),
        amount: moneyOrZero,
      })
      .strict()
      .parse(req.body);
    if (input.amount === 0)
      db.prepare(
        "DELETE FROM category_limits WHERE user_id=? AND category=?",
      ).run(req.userId!, input.category);
    else
      db.prepare(
        "INSERT INTO category_limits VALUES (?,?,?) ON CONFLICT(user_id,category) DO UPDATE SET amount=excluded.amount",
      ).run(req.userId!, input.category, input.amount);
    res.json(input);
  });

  app.get("/api/spending", (req: Req, res) => {
    const userId = req.userId!;
    const { month = today().slice(0, 7), accountId } = z
      .object({ month: monthKey.optional(), accountId: id.optional() })
      .parse(req.query);
    if (accountId && !findAccount(db, userId, accountId))
      throw new DomainError("ACCOUNT_NOT_FOUND", 404);
    backfill(userId);
    const primary = primaryAccountId(db, userId),
      date = today(),
      all = transactions(db, userId).filter(
        (t) =>
          !t.voided && (!accountId || (t.account_id ?? primary) === accountId),
      );
    const inMonth = (m: string, kind: "expense" | "income", upTo?: number) => {
      const { start, end } = period(m);
      const last = upTo ? `${m}-${String(upTo).padStart(2, "0")}` : end;
      return all.filter(
        (t) =>
          t.kind === kind &&
          t.transaction_date >= start &&
          t.transaction_date <= last,
      );
    };
    const expenses = inMonth(month, "expense"),
      total = expenses.reduce((s, t) => s + t.amount, 0),
      // An unfinished month is compared with the same days of the month before.
      partial = month === date.slice(0, 7),
      previousTotal = inMonth(
        period(month).previous,
        "expense",
        partial
          ? Math.min(
              Number(date.slice(8, 10)),
              monthDays(period(month).previous),
            )
          : undefined,
      ).reduce((s, t) => s + t.amount, 0),
      categories = new Map<string, number>();
    for (const t of expenses)
      categories.set(t.category, (categories.get(t.category) ?? 0) + t.amount);
    const ranked = [...categories]
        .map(([category, amount]) => ({ category, amount }))
        .sort((a, b) => b.amount - a.amount),
      isCurrent = month === date.slice(0, 7),
      elapsed = isCurrent
        ? Number(date.slice(8, 10))
        : month > date.slice(0, 7)
          ? 0
          : monthDays(month),
      todays = isCurrent
        ? expenses.filter((t) => t.transaction_date === date)
        : [];
    res.json({
      month,
      total,
      income: inMonth(month, "income").reduce((s, t) => s + t.amount, 0),
      categories: ranked,
      days: dailyTotals(
        expenses.map((t) => ({ date: t.transaction_date, amount: t.amount })),
        month,
      ),
      dailyAverage: elapsed ? Math.floor(total / elapsed) : 0,
      elapsedDays: elapsed,
      today: {
        amount: todays.reduce((s, t) => s + t.amount, 0),
        count: todays.length,
      },
      previousTotal,
      previousPartial: partial,
      change:
        previousTotal > 0
          ? Math.round(((total - previousTotal) / previousTotal) * 1000) / 10
          : null,
    });
  });
}
