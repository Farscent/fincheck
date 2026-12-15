import type { Express, Request } from "express";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { cashFlowYear } from "./analytics.ts";
import { randomUUID } from "node:crypto";
import type { State } from "./app.ts";
import { MAX_MONEY, explain } from "../shared/finance.ts";
import { validDate, today, period, addDays } from "../shared/dates.ts";
import { DomainError } from "./domain.ts";
import {
  transactions,
  monthlySummary,
  applyDeltas,
  vector,
  difference,
  sum,
  type Transaction,
  insertTransaction,
} from "./ledger.ts";
import {
  allocationWarnings,
  expenseFunding,
  fundingCategory,
  restoreExpense,
  reverseIncome,
} from "./autonomy.ts";
import { findAccount, resolveAccount } from "./account-store.ts";
import {
  bills,
  instance,
  reservedTotal,
  ensureReservations,
  payment,
  planContext,
} from "./obligations.ts";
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
  id = z.string().uuid(),
  date = z.string().refine(validDate),
  actualDate = date.refine((v) => v <= today());
const category = z.enum([
  "income",
  "salary",
  "freelance",
  "business",
  "gift",
  "essentials",
  "emergency",
  "goal",
  "flexible",
  "rent",
  "food",
  "transport",
  "utilities",
  "education",
  "debt",
  "family",
  "subscription",
  "medical",
  "entertainment",
  "shopping",
  "other",
  "transfer",
  "opening_balance",
]);
const edit = z
  .object({
    transactionId: id,
    revision: z.number().int().min(0),
    version: z.number().int().min(1),
    description: z.string().trim().max(160),
    transactionDate: actualDate,
    category,
    amount: money.optional(),
    kind: z.enum(["income", "expense"]).optional(),
    envelope: fundingCategory.optional(),
    goalId: id.optional(),
    accountId: id.optional(),
    days: z.number().int().min(1).max(365).optional(),
    void: z.boolean().default(false),
    adaptive: z.boolean().optional(),
    approveProtected: z.boolean().optional(),
    acceptUncovered: z.boolean().optional(),
    acceptImpact: z.boolean().optional(),
  })
  .strict();
export function installV2(
  app: Express,
  db: DatabaseSync,
  { load, command }: Dependencies,
) {
  function correction(
    userId: string,
    input: z.infer<typeof edit>,
    state: State,
    preview = false,
  ) {
    const old = transactions(db, userId).find(
      (t) => t.id === input.transactionId,
    );
    if (!old) throw new DomainError("NOT_FOUND", 404);
    if (
      old.voided ||
      old.version !== input.version ||
      state.revision !== input.revision
    )
      throw new DomainError("STALE_STATE", 409);
    const billBefore = old.bill_instance_id
      ? instance(db, userId, old.bill_instance_id)
      : undefined;
    const before = vector(state);
    const baseline = input.adaptive ? structuredClone(state) : null;
    const kind = input.kind ?? old.kind,
      amount = input.amount ?? old.amount;
    if (
      ["adjustment", "transfer"].includes(old.kind) &&
      (kind !== old.kind || amount !== old.amount)
    )
      throw new DomainError("RECONCILIATION_REQUIRED", 409);
    const oldEnvelope =
      Object.keys(old.deltas).find(
        (k) => k !== "uncovered" && old.deltas[k] <= 0,
      ) ?? "essentials";
    const nextEnvelope =
      input.envelope === "goal"
        ? "goal:" + input.goalId
        : (input.envelope ?? oldEnvelope);
    const financial =
      input.void ||
      amount !== old.amount ||
      kind !== old.kind ||
      (old.kind === "expense" &&
        input.envelope &&
        nextEnvelope !== oldEnvelope);
    // Where money sits can change without touching the pots.
    let accountId = old.account_id ?? null;
    if (["income", "expense"].includes(kind)) {
      const purpose = kind === "income" ? "income" : "expense";
      if (input.accountId && input.accountId !== accountId)
        accountId = resolveAccount(db, userId, input.accountId, purpose);
      else if (
        purpose === "income" &&
        accountId &&
        findAccount(db, userId, accountId)?.kind === "credit"
      )
        throw new DomainError("CARD_NO_INCOME", 400);
    }
    let next = {
      ...old,
      account_id: accountId,
      description: input.description,
      transaction_date: input.transactionDate,
      category: input.category,
      updated_at: new Date().toISOString(),
      estimated_date: 0,
      version: old.version + 1,
      voided: input.void ? 1 : 0,
    };
    if (financial) {
      const adaptiveIncome =
        input.adaptive && old.kind === "income" && kind === "income";
      const covered =
        adaptiveIncome && !input.void && amount > old.amount
          ? Math.min(state.uncovered ?? 0, amount - old.amount)
          : 0;
      if (adaptiveIncome) {
        if (input.void || amount < old.amount)
          applyDeltas(
            state,
            reverseIncome(
              db,
              userId,
              state,
              old.deltas,
              old.amount - (input.void ? 0 : amount),
            ),
          );
        else
          applyDeltas(state, {
            unallocated: amount - old.amount - covered,
            uncovered: covered,
          });
      } else if (old.kind === "expense") {
        restoreExpense(state, old.deltas);
      } else
        applyDeltas(
          state,
          Object.fromEntries(
            Object.entries(old.deltas).map(([key, value]) => [key, -value]),
          ),
        );
      db.prepare(
        "UPDATE transactions SET voided=1 WHERE id=? AND user_id=?",
      ).run(old.id, userId);
      if (old.bill_instance_id && (old.reservation_used ?? 0) > 0) {
        const original = instance(db, userId, old.bill_instance_id);
        if (!original) throw new DomainError("BILL_NOT_FOUND", 404);
        db.prepare(
          "INSERT INTO bill_reservations VALUES (?,?,?) ON CONFLICT(user_id,bill_instance_id) DO UPDATE SET reserved=excluded.reserved",
        ).run(
          userId,
          old.bill_instance_id,
          Math.min(
            original.remaining,
            original.reserved + (old.reservation_used ?? 0),
          ),
        );
      }
      let reservationUsed = 0;
      let deltas: Record<string, number> = {},
        plan = old.plan;
      if (!input.void) {
        if (adaptiveIncome) {
          deltas = { ...old.deltas };
          if (amount > old.amount) {
            deltas.unallocated =
              (deltas.unallocated ?? 0) + amount - old.amount - covered;
            if (covered) deltas.uncovered = (deltas.uncovered ?? 0) + covered;
          } else {
            let reduction = old.amount - amount;
            for (const key of Object.keys(deltas).reverse()) {
              const removed = Math.min(reduction, Math.max(0, deltas[key]));
              deltas[key] -= removed;
              reduction -= removed;
            }
          }
        } else if (kind === "income") {
          const result = planContext(
            db,
            userId,
            state,
            amount,
            input.days ?? old.plan?.days ?? state.profile.horizonDays,
            input.transactionDate,
          );
          plan = result.plan;
          deltas = {
            essentials: plan.essentials,
            emergency: plan.emergency,
            flexible: plan.flexible,
            ...Object.fromEntries(
              plan.goals.map((g) => ["goal:" + g.id, g.amount]),
            ),
          };
        } else if (kind === "expense") {
          deltas = { [nextEnvelope]: -amount };
          if (old.bill_instance_id) {
            if (nextEnvelope !== "essentials")
              throw new DomainError("RESERVED_FUNDS", 409);
            const original = payment(db, userId, old.bill_instance_id, amount);
            reservationUsed = Math.min(original.reserved, amount);
          } else if (input.adaptive) {
            const funding = expenseFunding(
              db,
              userId,
              state,
              nextEnvelope,
              amount,
            );
            if (
              !preview &&
              (nextEnvelope === "emergency" ||
                nextEnvelope.startsWith("goal:")) &&
              !input.approveProtected
            )
              throw new DomainError("APPROVE_PROTECTED", 409);
            if (!preview && funding.uncovered > 0 && !input.acceptUncovered)
              throw new DomainError("ACCEPT_UNCOVERED", 409);
            deltas = funding.deltas;
          }
        } else throw new DomainError("RECONCILIATION_REQUIRED", 409);
        if (!adaptiveIncome) applyDeltas(state, deltas);
      }
      next = {
        ...next,
        kind,
        amount,
        deltas: input.void ? old.deltas : deltas,
        plan: kind === "income" ? plan : undefined,
        reservation_used: input.void ? old.reservation_used : reservationUsed,
        bill_instance_id: kind === "income" ? null : old.bill_instance_id,
      };
    }
    ensureReservations(db, userId, state);
    const change = difference(vector(state), before);
    const warnings = baseline
      ? allocationWarnings(db, userId, baseline, state)
      : null;
    if (
      input.adaptive &&
      old.kind === "income" &&
      !preview &&
      !input.acceptImpact &&
      ((change.uncovered ?? 0) < 0 ||
        (warnings &&
          (warnings.emergency || warnings.essentials || warnings.goals.length)))
    )
      throw new DomainError("ACKNOWLEDGE_PLAN", 409);
    const expected = difference(next.voided ? {} : next.deltas, old.deltas);
    const adjustment = difference(change, expected);
    if (sum(adjustment) !== 0) throw new DomainError("LEDGER_MISMATCH", 409);
    if (Object.keys(adjustment).length)
      insertTransaction(db, {
        id: randomUUID(),
        user_id: userId,
        event_id: null,
        kind: "transfer",
        category: "transfer",
        description: "",
        amount: Object.values(adjustment)
          .filter((n) => n > 0)
          .reduce((s, n) => s + n, 0),
        deltas: adjustment,
        transaction_date: today(),
        created_at: next.updated_at,
        updated_at: next.updated_at,
        estimated_date: 0,
        bill_instance_id: null,
      });
    db.prepare(
      "UPDATE transactions SET kind=?,amount=?,description=?,category=?,transaction_date=?,updated_at=?,estimated_date=0,version=?,voided=?,deltas=?,plan=?,reservation_used=?,bill_instance_id=?,account_id=? WHERE id=? AND user_id=?",
    ).run(
      next.kind,
      next.amount,
      next.description,
      next.category,
      next.transaction_date,
      next.updated_at,
      next.version,
      next.voided,
      JSON.stringify(next.deltas),
      next.plan ? JSON.stringify(next.plan) : null,
      next.reservation_used ?? 0,
      next.bill_instance_id,
      next.account_id ?? null,
      old.id,
      userId,
    );
    return {
      old,
      next,
      before,
      after: vector(state),
      change,
      warnings,
      recordedFundsChange: sum(vector(state)) - sum(before),
      outstandingBills: bills(db, userId, today(), addDays(today(), 365)),
      billImpact: billBefore
        ? {
            before: billBefore,
            after: instance(db, userId, old.bill_instance_id!),
          }
        : null,
      requiresNewPlan: true,
    };
  }
  app.get("/api/analytics", (req: Req, res) => {
    const year = z.coerce
      .number()
      .int()
      .min(1900)
      .max(2100)
      .parse(req.query.year ?? today().slice(0, 4));
    res.json(cashFlowYear(db, req.userId!, year));
  });
  app.get("/api/transactions", (req: Req, res) => {
    const query = z
      .object({
        month: z
          .string()
          .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
          .refine((v) => validDate(v + "-01")),
        type: z
          .enum([
            "all",
            "income",
            "expense",
            "transfer",
            "adjustment",
            "cash",
            "activity",
          ])
          .default("all"),
        category: z.string().max(40).optional(),
        search: z.string().max(160).default(""),
        from: date.optional(),
        to: date.optional(),
        min: z.coerce.number().min(0).optional(),
        max: z.coerce.number().max(MAX_MONEY).optional(),
        sort: z
          .enum(["newest", "oldest", "highest", "lowest"])
          .default("newest"),
        offset: z.coerce.number().int().min(0).default(0),
      })
      .parse(req.query);
    const summary = monthlySummary(db, req.userId!, query.month);
    let selected = summary.transactions.filter(
      (t) =>
        (query.type === "all" ||
          t.kind === query.type ||
          (query.type === "cash" &&
            (t.kind === "income" || t.kind === "expense")) ||
          (query.type === "activity" &&
            (t.kind === "transfer" || t.kind === "adjustment"))) &&
        (!query.category || t.category === query.category) &&
        (!query.from || t.transaction_date >= query.from) &&
        (!query.to || t.transaction_date <= query.to) &&
        (query.min === undefined || t.amount >= query.min) &&
        (query.max === undefined || t.amount <= query.max) &&
        t.description
          .toLocaleLowerCase()
          .includes(query.search.toLocaleLowerCase()),
    );
    selected.sort((a, b) =>
      query.sort === "highest"
        ? b.amount - a.amount
        : query.sort === "lowest"
          ? a.amount - b.amount
          : query.sort === "oldest"
            ? a.transaction_date.localeCompare(b.transaction_date) ||
              a.created_at.localeCompare(b.created_at)
            : b.transaction_date.localeCompare(a.transaction_date) ||
              b.created_at.localeCompare(a.created_at),
    );
    const { transactions: _, ...totals } = summary;
    res.json({
      summary: totals,
      transactions: selected.slice(query.offset, query.offset + 100),
      total: selected.length,
      revision: load(req.userId!).revision,
      years: [
        ...new Set([
          Number(today().slice(0, 4)),
          ...transactions(db, req.userId!).map((t) =>
            Number(t.transaction_date.slice(0, 4)),
          ),
        ]),
      ].sort((a, b) => b - a),
    });
  });
  app.get("/api/transactions/:id", (req: Req, res) => {
    const transaction = transactions(db, req.userId!).find(
      (t) => t.id === req.params.id,
    );
    if (!transaction) throw new DomainError("NOT_FOUND", 404);
    const revisions = db
      .prepare(
        "SELECT before_json,after_json,created_at FROM transaction_revisions WHERE user_id=? AND transaction_id=? ORDER BY created_at",
      )
      .all(req.userId!, transaction.id)
      .map((r) => ({
        before: JSON.parse(r.before_json as string),
        after: JSON.parse(r.after_json as string),
        created_at: r.created_at,
      }));
    res.json({ transaction, revisions });
  });
  app.post("/api/transactions/preview", (req: Req, res) => {
    const input = edit.parse(req.body);
    db.exec("SAVEPOINT correction_preview");
    try {
      res.json(correction(req.userId!, input, load(req.userId!), true));
    } finally {
      db.exec("ROLLBACK TO correction_preview");
      db.exec("RELEASE correction_preview");
    }
  });
  app.post("/api/transactions/confirm", (req: Req, res) => {
    const input = edit
      .extend({ commandId: id, confirm: z.literal(true) })
      .parse(req.body);
    res.json(
      command(req, "correction", input.commandId, (state) => {
        const result = correction(req.userId!, input, state);
        db.prepare(
          "INSERT INTO transaction_revisions VALUES (?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          req.userId!,
          input.transactionId,
          JSON.stringify(result.old),
          JSON.stringify(result.next),
          new Date().toISOString(),
        );
        return result;
      }),
    );
  });
  app.post("/api/transfers", (req: Req, res) => {
    const input = z
      .object({
        from: z.string().min(1).max(50),
        to: z.string().min(1).max(50),
        amount: money,
        note: z.string().trim().min(1).max(160),
        transactionDate: actualDate,
        commandId: id,
      })
      .strict()
      .refine((v) => v.from !== v.to)
      .parse(req.body);
    res.json(
      command(req, "transfer", input.commandId, (state) => {
        applyDeltas(state, {
          [input.from]: -input.amount,
          [input.to]: input.amount,
        });
        ensureReservations(db, req.userId!, state);
        return input;
      }),
    );
  });
  app.get("/api/bills", (req: Req, res) => {
    const month = z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .refine((v) => validDate(v + "-01"))
      .parse(req.query.month ?? today().slice(0, 7));
    const { start, end } = period(month);
    res.json({
      definitions: db
        .prepare("SELECT * FROM bills WHERE user_id=? ORDER BY start_date")
        .all(req.userId!),
      instances: bills(db, req.userId!, start, end),
      availableEssentials:
        load(req.userId!).balances.essentials - reservedTotal(db, req.userId!),
      revision: load(req.userId!).revision,
    });
  });
  app.post("/api/bills", (req: Req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(1).max(80),
        category: z.enum([
          "rent",
          "utilities",
          "transport",
          "education",
          "debt",
          "family",
          "subscription",
          "other",
        ]),
        amount: money,
        startDate: date,
        endDate: date.optional(),
        frequency: z.enum(["once", "weekly", "monthly", "yearly"]),
        priority: z.number().int().min(1).max(3),
        commandId: id,
      })
      .strict()
      .refine((v) => !v.endDate || v.endDate >= v.startDate)
      .parse(req.body);
    res.json(
      command(req, "bill", input.commandId, () => {
        const billId = randomUUID();
        db.prepare("INSERT INTO bills VALUES (?,?,?,?,?,?,?,?,?,1)").run(
          billId,
          req.userId!,
          input.name,
          input.category,
          input.amount,
          input.startDate,
          input.endDate ?? null,
          input.frequency,
          input.priority,
        );
        return { id: billId, ...input };
      }),
    );
  });
  app.post("/api/bills/reserve", (req: Req, res) => {
    const input = z
      .object({
        instanceId: z.string().max(80),
        amount: z.number().int().min(0).max(MAX_MONEY),
        revision: z.number().int().min(0),
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "bill-reserve", input.commandId, (state) => {
        if (state.revision !== input.revision)
          throw new DomainError("STALE_STATE", 409);
        const bill = instance(db, req.userId!, input.instanceId);
        if (!bill) throw new DomainError("BILL_NOT_FOUND", 404);
        if (input.amount > bill.remaining)
          throw new DomainError("BILL_OVERPAYMENT");
        db.prepare(
          "INSERT INTO bill_reservations VALUES (?,?,?) ON CONFLICT(user_id,bill_instance_id) DO UPDATE SET reserved=excluded.reserved",
        ).run(req.userId!, input.instanceId, input.amount);
        ensureReservations(db, req.userId!, state);
        return input;
      }),
    );
  });
  app.post("/api/bills/end", (req: Req, res) => {
    const input = z
      .object({ id, endDate: date, commandId: id })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "bill-end", input.commandId, () => {
        const bill = db
          .prepare("SELECT * FROM bills WHERE id=? AND user_id=?")
          .get(input.id, req.userId!) as { start_date: string } | undefined;
        if (!bill) throw new DomainError("BILL_NOT_FOUND", 404);
        if (input.endDate < bill.start_date)
          throw new DomainError("VALIDATION_ERROR");
        const records = transactions(db, req.userId!).some(
          (t) =>
            t.bill_instance_id?.startsWith(input.id + ":") &&
            t.bill_instance_id.slice(-10) > input.endDate &&
            !t.voided,
        );
        const reserves = (
          db
            .prepare(
              "SELECT bill_instance_id,reserved FROM bill_reservations WHERE user_id=?",
            )
            .all(req.userId!) as {
            bill_instance_id: string;
            reserved: number;
          }[]
        ).some(
          (r) =>
            r.bill_instance_id.startsWith(input.id + ":") &&
            r.bill_instance_id.slice(-10) > input.endDate &&
            r.reserved > 0,
        );
        if (records || reserves)
          throw new DomainError("RECONCILIATION_REQUIRED", 409);
        db.prepare("UPDATE bills SET end_date=? WHERE id=? AND user_id=?").run(
          input.endDate,
          input.id,
          req.userId!,
        );
        return input;
      }),
    );
  });
  app.get("/api/planning", (req: Req, res) => {
    const state = load(req.userId!),
      month = z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .refine((v) => validDate(v + "-01"))
        .parse(req.query.month ?? today().slice(0, 7)),
      range = period(month);
    res.json({
      ...planContext(db, req.userId!, state, 0, state.profile.horizonDays),
      summary: monthlySummary(db, req.userId!, month),
      monthlyBills: bills(db, req.userId!, range.start, range.end),
      preferences: db
        .prepare("SELECT * FROM planning_preferences WHERE user_id=?")
        .get(req.userId!) ?? {
        expected_income: 0,
        next_income_date: null,
        emergency_percent: 40,
        goal_percent: 70,
      },
      revision: state.revision,
    });
  });
  app.post("/api/planning/preferences", (req: Req, res) => {
    const input = z
      .object({
        expectedIncome: z.number().int().min(0).max(MAX_MONEY),
        nextIncomeDate: date.refine((v) => v > today()).nullable(),
        emergencyPercent: z.number().int().min(0).max(100),
        goalPercent: z.number().int().min(0).max(100),
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "planning-preferences", input.commandId, () => {
        db.prepare(
          "INSERT INTO planning_preferences VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET expected_income=excluded.expected_income,next_income_date=excluded.next_income_date,emergency_percent=excluded.emergency_percent,goal_percent=excluded.goal_percent",
        ).run(
          req.userId!,
          input.expectedIncome,
          input.nextIncomeDate,
          input.emergencyPercent,
          input.goalPercent,
        );
        return input;
      }),
    );
  });
}
