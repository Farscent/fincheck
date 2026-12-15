import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import express from "express";
import { createApp } from "../server/app.ts";
import { installDemo } from "../server/demo.ts";
import { openDb } from "../server/db.ts";
import { accountMovements } from "../server/account-store.ts";
import { sum, vector } from "../server/ledger.ts";
import {
  accountFigures,
  cardDue,
  dailyTotals,
  daysLeft,
  limitPace,
  nextDayOfMonth,
  safeToSpendPerDay,
  type MoneyAccount,
} from "../shared/accounts.ts";
import { today } from "../shared/dates.ts";
import { testDatabase } from "./test-database.ts";

async function fixture() {
  const db = testDatabase(),
    server = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.on("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  async function user(initial = 0) {
    let cookie = "";
    async function call(path: string, body?: unknown) {
      const r = await fetch(base + "/api" + path, {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await r.json();
      if (r.headers.get("set-cookie"))
        cookie = r.headers.get("set-cookie")!.split(";")[0];
      return { status: r.status, ...result, data: result.data };
    }
    await call("/auth/register", {
      name: "Accounts",
      email: randomUUID() + "@example.com",
      password: "LongPassword123",
    });
    await call("/profile", {
      profile: {
        name: "Accounts",
        incomeType: "irregular",
        monthlyEssentials: 1000,
        emergencyMonths: 1,
        horizonDays: 30,
      },
      initialFunds: initial,
      revision: 0,
      commandId: randomUUID(),
    });
    const state = async () => (await call("/state")).data;
    const open = async (input: Record<string, unknown>) => {
      const r = await call("/accounts", { commandId: randomUUID(), ...input });
      return { ...r, id: r.data?.payload?.accountId as string };
    };
    const spend = (accountId: string | undefined, amount: number, note = "x") =>
      call("/movements", {
        amount,
        note,
        envelope: "flexible",
        category: "food",
        transactionDate: today(),
        accountId,
        commandId: randomUUID(),
      });
    /** The book must always close: money sitting in accounts equals the money in the pots. */
    const reconciled = async () => {
      const s = await state();
      assert.equal(
        accountMovements(db, s.accountId).reduce((n, m) => n + m.delta, 0),
        sum(vector(s)),
      );
      return s;
    };
    const find = async (id: string) =>
      (await call("/accounts")).data.accounts.find(
        (a: { id: string }) => a.id === id,
      );
    return { call, state, open, spend, reconciled, find };
  }
  return {
    db,
    user,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      db.close();
    },
  };
}

test("every user has one default account and starting funds land in it", async () => {
  const f = await fixture();
  try {
    const u = await f.user(500_000);
    const { data } = await u.call("/accounts");
    assert.equal(data.accounts.length, 1);
    assert.equal(data.accounts[0].kind, "cash");
    assert.equal(data.accounts[0].name, "");
    assert.equal(data.accounts[0].balance, 500_000);
    assert.equal(data.summary.total, 500_000);
    assert.equal(data.primaryId, data.accounts[0].id);
    await u.reconciled();
    const empty = await f.user(0);
    assert.equal((await empty.call("/accounts")).data.summary.total, 0);
  } finally {
    await f.close();
  }
});

test("an opening balance adds unallocated funds once, and repeating the command is harmless", async () => {
  const f = await fixture();
  try {
    const u = await f.user(0);
    const before = await u.state();
    const command = {
      commandId: randomUUID(),
      kind: "debit",
      name: "Daily debit",
      institution: "Local bank",
      last4: "4821",
      openingBalance: 5_000_000,
    };
    const first = await u.call("/accounts", command);
    assert.equal(first.status, 200);
    const again = await u.call("/accounts", command);
    assert.equal(again.data.duplicate, true);
    const { data } = await u.call("/accounts");
    assert.equal(data.accounts.length, 2, "no duplicate account");
    const after = await u.reconciled();
    assert.equal(
      (after.balances.unallocated ?? 0) - (before.balances.unallocated ?? 0),
      5_000_000,
    );
    assert.equal(data.summary.assets, 5_000_000);
    const rejected = await u.call("/accounts", {
      ...command,
      commandId: randomUUID(),
      kind: "credit",
      creditLimit: 1000,
      openingBalance: 5,
    });
    assert.equal(rejected.status, 400);
  } finally {
    await f.close();
  }
});

test("card spending reduces planning funds at once, and paying the card changes no pot", async () => {
  const f = await fixture();
  try {
    const u = await f.user(0);
    const debit = await u.open({
      kind: "debit",
      name: "Debit",
      openingBalance: 3_000_000,
    });
    // Money for a flexible spending pot.
    const s0 = await u.state();
    assert.equal(
      (
        await u.call("/transfers", {
          from: "unallocated",
          to: "flexible",
          amount: 2_000_000,
          note: "Spending money",
          transactionDate: today(),
          commandId: randomUUID(),
        })
      ).status,
      200,
    );
    const card = await u.open({
      kind: "credit",
      name: "Visa",
      creditLimit: 10_000_000,
      statementDay: 5,
      dueDay: 25,
      openingOwed: 1_000_000,
    });
    assert.equal(card.status, 200);
    const flexible0 = (await u.state()).balances.flexible;
    assert.equal((await u.spend(card.id, 200_000, "Groceries")).status, 200);
    const afterSpend = await u.reconciled();
    assert.equal(afterSpend.balances.flexible, flexible0 - 200_000);
    const visa = await u.find(card.id);
    assert.equal(visa.owed, 1_200_000);
    assert.equal(visa.balance, -1_200_000);
    assert.equal(visa.available, 8_800_000);
    assert.equal(visa.due.date.slice(8), "25");
    const worthBefore = (await u.call("/accounts")).data.summary.total;
    // Pay 700k of the card from the debit account.
    const pots = (await u.state()).balances;
    const pay = await u.call("/accounts/transfer", {
      from: debit.id,
      to: card.id,
      amount: 700_000,
      transactionDate: today(),
      commandId: randomUUID(),
    });
    assert.equal(pay.status, 200);
    assert.equal(pay.data.payload.kind, "card_payment");
    assert.deepEqual((await u.reconciled()).balances, pots);
    assert.equal((await u.find(card.id)).owed, 500_000);
    assert.equal((await u.find(debit.id)).balance, 2_300_000);
    assert.equal(
      (await u.call("/accounts")).data.summary.total,
      worthBefore,
      "a payment moves money between accounts without changing net worth",
    );
    assert.equal(s0.revision < (await u.state()).revision, true);
  } finally {
    await f.close();
  }
});

test("accounts reject impossible moves and keep their own rules", async () => {
  const f = await fixture();
  try {
    const u = await f.user(1_000_000);
    const debit = await u.open({
      kind: "debit",
      name: "Debit",
      openingBalance: 100_000,
    });
    const card = await u.open({
      kind: "credit",
      name: "Card",
      creditLimit: 1_000_000,
      openingOwed: 50_000,
    });
    const transfer = (from: string, to: string, amount: number) =>
      u.call("/accounts/transfer", {
        from,
        to,
        amount,
        commandId: randomUUID(),
      });
    assert.equal(
      (await transfer(debit.id, card.id, 60_000)).error.code,
      "CARD_PAYMENT_EXCEEDS",
    );
    assert.equal(
      (await transfer(debit.id, debit.id, 1)).error.code,
      "TRANSFER_INVALID",
    );
    assert.equal(
      (await transfer(card.id, debit.id, 1)).error.code,
      "TRANSFER_INVALID",
    );
    assert.equal(
      (
        await transfer(
          debit.id,
          (await u.call("/accounts")).data.primaryId,
          100_001,
        )
      ).error.code,
      "ACCOUNT_INSUFFICIENT",
    );
    // Income cannot be received by a card.
    const preview = await u.state();
    const income = await u.call("/income/confirm", {
      amount: 1_000,
      days: 30,
      source: "Pay",
      revision: preview.revision,
      accountId: card.id,
      commandId: randomUUID(),
    });
    assert.equal(income.error.code, "CARD_NO_INCOME");
    // Archiving needs an empty account and at least one other money account.
    assert.equal(
      (
        await u.call("/accounts/archive", {
          accountId: debit.id,
          archived: true,
        })
      ).error.code,
      "ACCOUNT_NOT_EMPTY",
    );
    assert.equal(
      (
        await u.call("/accounts/archive", {
          accountId: card.id,
          archived: true,
        })
      ).error.code,
      "ACCOUNT_NOT_EMPTY",
    );
    await transfer(
      debit.id,
      (await u.call("/accounts")).data.primaryId,
      100_000,
    );
    assert.equal(
      (
        await u.call("/accounts/archive", {
          accountId: debit.id,
          archived: true,
        })
      ).status,
      200,
    );
    assert.equal((await u.spend(debit.id, 1)).error.code, "ACCOUNT_ARCHIVED");
    await u.reconciled();
    // The only money account cannot be archived, even when it is empty.
    const solo = await f.user(0);
    const only = (await solo.call("/accounts")).data.primaryId;
    assert.equal(
      (
        await solo.call("/accounts/archive", {
          accountId: only,
          archived: true,
        })
      ).error.code,
      "ACCOUNT_LAST",
    );
  } finally {
    await f.close();
  }
});

test("one person can never read or use another person's accounts", async () => {
  const f = await fixture();
  try {
    const a = await f.user(1_000_000);
    const b = await f.user(1_000_000);
    const owned = await a.open({
      kind: "savings",
      name: "Private",
      openingBalance: 1000,
    });
    const mine = await b.open({ kind: "debit", name: "Mine" });
    assert.equal((await b.call("/accounts/" + owned.id)).status, 404);
    assert.equal((await b.spend(owned.id, 1)).error.code, "ACCOUNT_NOT_FOUND");
    assert.equal(
      (
        await b.call("/accounts/transfer", {
          from: mine.id,
          to: owned.id,
          amount: 1,
          commandId: randomUUID(),
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await b.call("/accounts/update", {
          accountId: owned.id,
          name: "Mine now",
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await b.call("/accounts/archive", {
          accountId: owned.id,
          archived: true,
        })
      ).status,
      404,
    );
    assert.equal((await b.call("/spending?accountId=" + owned.id)).status, 404);
    assert.equal(
      (await b.call("/accounts")).data.accounts.some(
        (x: { id: string }) => x.id === owned.id,
      ),
      false,
    );
    assert.equal((await a.find(owned.id)).name, "Private");
  } finally {
    await f.close();
  }
});

test("editing or deleting a record moves its account balance with it", async () => {
  const f = await fixture();
  try {
    const u = await f.user(0);
    const wallet = await u.open({
      kind: "cash",
      name: "Wallet",
      openingBalance: 500_000,
    });
    await u.call("/transfers", {
      from: "unallocated",
      to: "flexible",
      amount: 500_000,
      note: "x",
      transactionDate: today(),
      commandId: randomUUID(),
    });
    const bank = await u.open({
      kind: "debit",
      name: "Bank",
      openingBalance: 0,
    });
    await u.spend(wallet.id, 100_000, "Lunch");
    assert.equal((await u.find(wallet.id)).balance, 400_000);
    const list = (await u.call("/transactions?month=" + today().slice(0, 7)))
      .data;
    const row = list.transactions.find(
      (t: { description: string }) => t.description === "Lunch",
    );
    assert.equal(row.account_id, wallet.id);
    const edit = {
      transactionId: row.id,
      revision: list.revision,
      version: row.version,
      description: "Lunch",
      transactionDate: today(),
      category: "food",
      accountId: bank.id,
    };
    const moved = await u.call("/transactions/confirm", {
      ...edit,
      confirm: true,
      commandId: randomUUID(),
    });
    assert.equal(moved.status, 200);
    assert.equal((await u.find(wallet.id)).balance, 500_000);
    assert.equal((await u.find(bank.id)).balance, -100_000);
    await u.reconciled();
    const next = (await u.call("/transactions/" + row.id)).data.transaction;
    const removed = await u.call("/transactions/confirm", {
      ...edit,
      revision: (await u.state()).revision,
      version: next.version,
      void: true,
      confirm: true,
      commandId: randomUUID(),
    });
    assert.equal(removed.status, 200);
    assert.equal((await u.find(bank.id)).balance, 0);
    await u.reconciled();
  } finally {
    await f.close();
  }
});

test("spending summary and category limits use recorded expenses only", async () => {
  const f = await fixture();
  try {
    const u = await f.user(0);
    const bank = await u.open({
      kind: "debit",
      name: "Bank",
      openingBalance: 2_000_000,
    });
    await u.call("/transfers", {
      from: "unallocated",
      to: "flexible",
      amount: 1_500_000,
      note: "x",
      transactionDate: today(),
      commandId: randomUUID(),
    });
    await u.spend(bank.id, 120_000);
    await u.spend(undefined, 30_000);
    const month = today().slice(0, 7);
    assert.equal(
      (await u.call("/spending?month=" + month)).data.total,
      150_000,
    );
    const only = (await u.call(`/spending?month=${month}&accountId=${bank.id}`))
      .data;
    assert.equal(only.total, 120_000);
    assert.equal(only.categories[0].category, "food");
    assert.equal(
      only.days.reduce((n: number, d: { amount: number }) => n + d.amount, 0),
      120_000,
    );
    assert.equal(
      (await u.call("/limits", { category: "food", amount: 100_000 })).status,
      200,
    );
    assert.equal(
      (await u.call("/limits", { category: "income", amount: 1 })).status,
      400,
    );
    const limits = (await u.call("/limits?month=" + month)).data;
    assert.equal(limits.limits[0].spent, 150_000);
    assert.equal(limits.limits[0].status, "exceeded");
    assert.equal(limits.limits[0].remaining, -50_000);
    await u.call("/limits", { category: "food", amount: 0 });
    assert.equal(
      (await u.call("/limits?month=" + month)).data.limits.length,
      0,
    );
  } finally {
    await f.close();
  }
});

test("a database from before accounts migrates with a backup and the same balances", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fincheck-accounts-"));
  const path = join(dir, "legacy.sqlite");
  try {
    let db = openDb(path);
    let server = createApp(db).listen(0, "127.0.0.1");
    await new Promise<void>((r) => server.on("listening", r));
    let cookie = "";
    const call = async (url: string, body?: unknown) => {
      const r = await fetch(
        `http://127.0.0.1:${(server.address() as { port: number }).port}/api${url}`,
        {
          method: body === undefined ? "GET" : "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: body === undefined ? undefined : JSON.stringify(body),
        },
      );
      const result = await r.json();
      if (r.headers.get("set-cookie"))
        cookie = r.headers.get("set-cookie")!.split(";")[0];
      return result;
    };
    await call("/auth/register", {
      name: "Old",
      email: randomUUID() + "@example.com",
      password: "LongPassword123",
    });
    await call("/profile", {
      profile: {
        name: "Old",
        incomeType: "monthly",
        monthlyEssentials: 1000,
        emergencyMonths: 1,
        horizonDays: 30,
      },
      initialFunds: 800_000,
      revision: 0,
      commandId: randomUUID(),
    });
    const funds = sum(vector((await call("/state")).data));
    // Rewind the schema to the previous release.
    await new Promise<void>((r) => server.close(() => r()));
    db.exec("DROP INDEX transactions_account");
    db.exec("ALTER TABLE transactions DROP COLUMN account_id");
    db.exec(
      "DROP TABLE account_transfers; DROP TABLE category_limits; DROP TABLE money_accounts",
    );
    db.close();
    db = openDb(path);
    assert.ok(
      readdirSync(dir).some((name) => name.includes(".pre-accounts-")),
      "backed up before migrating",
    );
    server = createApp(db).listen(0, "127.0.0.1");
    await new Promise<void>((r) => server.on("listening", r));
    const accounts = (await call("/accounts")).data;
    assert.equal(accounts.accounts.length, 1);
    assert.equal(accounts.accounts[0].balance, funds);
    assert.equal(accounts.summary.total, funds);
    const state = (await call("/state")).data;
    assert.equal(
      accountMovements(db, state.accountId).reduce((n, m) => n + m.delta, 0),
      sum(vector(state)),
    );
    await new Promise<void>((r) => server.close(() => r()));
    db.close();
    assert.ok(existsSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pure account figures: balances, card due dates, pace and safe-to-spend", () => {
  const card: MoneyAccount = {
    id: "c",
    kind: "credit",
    name: "Card",
    institution: "",
    last4: "",
    theme: "ink",
    creditLimit: 1000,
    statementDay: 5,
    dueDay: 31,
    openingOwed: 100,
    archived: false,
    createdAt: "",
  };
  const movements = [
    {
      accountId: "c",
      date: "2026-11-20",
      delta: -300,
      type: "expense" as const,
    },
    {
      accountId: "c",
      date: "2026-12-02",
      delta: -50,
      type: "expense" as const,
    },
    {
      accountId: "c",
      date: "2026-12-03",
      delta: 200,
      type: "card-payment" as const,
    },
    {
      accountId: "other",
      date: "2026-12-03",
      delta: 9,
      type: "income" as const,
    },
  ];
  const f = accountFigures(card, movements, "2026-12");
  assert.equal(f.balance, -250);
  assert.equal(f.owed, 250);
  assert.equal(f.available, 750);
  assert.equal(f.startOfMonth, -400);
  assert.equal(f.moneyIn, 200);
  assert.equal(f.used, 50);
  assert.equal(f.spent, 50);
  assert.equal(
    accountFigures(card, movements, "2026-11", "2026-11-30").balance,
    -400,
  );
  assert.equal(nextDayOfMonth(31, "2026-02-10"), "2026-02-28");
  assert.equal(nextDayOfMonth(5, "2026-12-06"), "2027-01-05");
  assert.deepEqual(cardDue(card, 250, "2026-12-12"), {
    date: "2026-12-31",
    daysLeft: 19,
  });
  assert.equal(cardDue(card, 0, "2026-12-12"), null);
  assert.equal(daysLeft("2026-12", "2026-12-12"), 20);
  assert.equal(daysLeft("2026-11", "2026-12-12"), 0);
  assert.deepEqual(safeToSpendPerDay(1999, "2026-12", "2026-12-12"), {
    perDay: 99,
    daysLeft: 20,
  });
  assert.equal(limitPace(3100, 1001, "2026-12", "2026-12-10").status, "ahead");
  assert.equal(limitPace(3100, 1000, "2026-12", "2026-12-10").status, "within");
  assert.equal(limitPace(3100, 1000, "2026-12", "2026-12-20").status, "within");
  assert.equal(
    limitPace(3100, 3200, "2026-12", "2026-12-20").status,
    "exceeded",
  );
  const calendar = dailyTotals(
    [
      { date: "2026-12-02", amount: 5 },
      { date: "2026-12-02", amount: 7 },
      { date: "2026-11-30", amount: 99 },
    ],
    "2026-12",
  );
  assert.equal(calendar.length, 31);
  assert.deepEqual(calendar[1], { date: "2026-12-02", amount: 12, count: 2 });
});

test("the sample workspace shows accounts that add up to its recorded funds", async () => {
  const db = openDb(":memory:");
  const app = express();
  const demo = installDemo(app, {});
  app.use(
    createApp(db, { startDemo: demo.startDemo, registrationDisabled: true }),
  );
  const listener = app.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const base =
    "http://127.0.0.1:" + (listener.address() as { port: number }).port;
  try {
    const started = await fetch(base + "/api/demo/start", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: base },
      body: JSON.stringify({ locale: "en-US" }),
    });
    assert.equal(started.status, 201);
    const cookie = started.headers
      .getSetCookie()
      .find((value) => value.startsWith("fincheck_demo="))!
      .split(";")[0];
    const get = async (path: string) => {
      const response = await fetch(base + "/api" + path, {
        headers: { Cookie: cookie },
      });
      const body = await response.json();
      assert.equal(response.status, 200, JSON.stringify(body));
      return body.data;
    };
    const accounts = await get("/accounts");
    const state = await get("/state");
    assert.deepEqual(
      accounts.accounts.map((a: { kind: string }) => a.kind).sort(),
      ["cash", "credit", "debit", "savings"],
    );
    const card = accounts.accounts.find(
      (a: { kind: string }) => a.kind === "credit",
    );
    assert.equal(card.owed, 300_000);
    assert.ok(card.due.daysLeft >= 0);
    assert.equal(
      accounts.summary.total,
      sum(vector(state)),
      "net worth matches recorded funds",
    );
    assert.ok(accounts.accounts.every((a: { balance: number }) => a !== null));
  } finally {
    listener.close();
    demo.close();
    db.close();
  }
});
