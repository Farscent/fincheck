import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import { today, addDays, occurrences, period } from "../shared/dates.ts";
import { transactions, vector, sum } from "../server/ledger.ts";
async function fixture(initial = 0) {
  const db = openDb(":memory:"),
    server = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.on("listening", r));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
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
    name: "V2",
    email: randomUUID() + "@example.com",
    password: "LongPassword123",
  });
  await call("/profile", {
    profile: {
      name: "V2",
      incomeType: "irregular",
      monthlyEssentials: 1000,
      emergencyMonths: 1,
      horizonDays: 30,
    },
    initialEmergency: initial,
    revision: 0,
    commandId: randomUUID(),
  });
  return {
    db,
    call,
    state: async () => (await call("/state")).data,
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      db.close();
    },
  };
}

test("year analytics use recorded transaction dates and exclude allocation changes, deleted expenses, and other accounts", async () => {
  const f = await fixture(200);
  try {
    const month = period(today().slice(0, 7)).previous;
    const year = month.slice(0, 4);
    const commandId = randomUUID;
    const receipt = {
      amount: 3000,
      days: 30,
      source: "Contract",
      transactionDate: `${month}-01`,
      revision: (await f.state()).revision,
      commandId: commandId(),
    };
    assert.equal((await f.call("/income/confirm", receipt)).status, 200);
    assert.equal(
      (
        await f.call("/transfers", {
          from: "emergency",
          to: "flexible",
          amount: 50,
          note: "Adjust reserves",
          transactionDate: `${month}-02`,
          commandId: commandId(),
        })
      ).status,
      200,
    );
    for (const [amount, note] of [
      [200, "Lunch"],
      [100, "Duplicate lunch"],
    ] as const) {
      assert.equal(
        (
          await f.call("/movements", {
            amount,
            note,
            envelope: "essentials",
            category: "food",
            transactionDate: `${month}-03`,
            commandId: commandId(),
          })
        ).status,
        200,
      );
    }
    const duplicates = transactions(f.db, (await f.state()).accountId).find(
      (row) => row.description === "Duplicate lunch",
    )!;
    assert.equal(
      (
        await f.call("/transactions/confirm", {
          transactionId: duplicates.id,
          version: duplicates.version,
          revision: (await f.state()).revision,
          description: duplicates.description,
          transactionDate: duplicates.transaction_date,
          category: "food",
          void: true,
          confirm: true,
          commandId: commandId(),
        })
      ).status,
      200,
    );
    const report = (await f.call(`/analytics?year=${year}`)).data;
    assert.deepEqual(
      report.months.find((row: { month: string }) => row.month === month),
      { month, income: 3000, expense: 200 },
    );
    assert.deepEqual(report.categories, [{ category: "food", amount: 200 }]);
    assert.equal(report.recent.length, 2);
    assert.equal((await f.call("/analytics?year=2500")).status, 400);
    await f.call("/auth/logout", {});
    assert.equal((await f.call(`/analytics?year=${year}`)).status, 401);
    assert.equal(
      (
        await f.call("/auth/register", {
          name: "Other",
          email: `${randomUUID()}@example.com`,
          password: "LongPassword123",
        })
      ).status,
      201,
    );
    assert.deepEqual((await f.call(`/analytics?year=${year}`)).data.recent, []);
  } finally {
    await f.close();
  }
});

test("editable allocations protect bill reservations, validate totals and record no extra cash flow", async () => {
  const f = await fixture();
  try {
    const income = { amount: 5000, source: "", category: "salary", days: 30 };
    const rev = (await f.state()).revision;
    assert.equal(
      (
        await f.call("/income/confirm", {
          ...income,
          revision: rev,
          allocations: {},
          commandId: randomUUID(),
        })
      ).error.code,
      "ACKNOWLEDGE_PLAN",
    );
    const receipt = {
      ...income,
      revision: rev,
      allocations: { essentials: 1600, emergency: 400 },
      commandId: randomUUID(),
    };
    assert.equal((await f.call("/income/confirm", receipt)).status, 200);
    assert.equal(
      (await f.call("/income/confirm", receipt)).data.duplicate,
      true,
    );
    const bill = (
      await f.call("/bills", {
        name: "Rent",
        category: "rent",
        amount: 500,
        startDate: today(),
        frequency: "once",
        priority: 1,
        commandId: randomUUID(),
      })
    ).data.payload;
    assert.equal(
      (
        await f.call("/bills/reserve", {
          instanceId: `${bill.id}:${today()}`,
          amount: 500,
          revision: (await f.state()).revision,
          commandId: randomUUID(),
        })
      ).status,
      200,
    );
    const state = await f.state();
    const change = (amounts: Record<string, number>, acknowledge = false) =>
      f.call("/allocations", {
        amounts,
        revision: state.revision,
        commandId: randomUUID(),
        acknowledge,
      });
    assert.equal(
      (await change({ flexible: 9000 }, true)).error.code,
      "ALLOCATION_EXCEEDS_FUNDS",
    );
    assert.equal(
      (await change({ essentials: 499 }, true)).error.code,
      "RESERVED_FUNDS",
    );
    assert.equal(
      (await change({ essentials: 500, emergency: 0 })).error.code,
      "ACKNOWLEDGE_PLAN",
    );
    assert.equal(
      (await change({ essentials: 500, emergency: 0 }, true)).status,
      200,
    );
    assert.equal((await f.state()).balances.unallocated, 4500);
    const month = today().slice(0, 7);
    const history = (await f.call(`/transactions?month=${month}&type=cash`))
      .data;
    assert.equal(history.summary.income, 5000);
    assert.equal(history.summary.expenses, 0);
    assert.equal(history.transactions.length, 1);
  } finally {
    await f.close();
  }
});

test("real expenses, uncovered spending, income and corrections conserve money without touching unrelated reserves", async () => {
  const f = await fixture(600);
  try {
    const receipt = async (amount: number) =>
      f.call("/income/confirm", {
        amount,
        source: "",
        category: "salary",
        days: 30,
        revision: (await f.state()).revision,
        allocations: {},
        acknowledge: true,
        commandId: randomUUID(),
      });
    await receipt(400);
    const month = today().slice(0, 7),
      past = period(month).previous;
    const spend = {
      adaptive: true,
      amount: 900,
      envelope: "essentials",
      note: "Food",
      category: "food",
      transactionDate: today(),
      revision: (await f.state()).revision,
    };
    assert.equal(
      (
        await f.call("/movements", {
          ...spend,
          envelope: "emergency",
          commandId: randomUUID(),
        })
      ).error.code,
      "APPROVE_PROTECTED",
    );
    assert.equal(
      (await f.call("/movements", { ...spend, commandId: randomUUID() })).error
        .code,
      "ACCEPT_UNCOVERED",
    );
    assert.equal(
      (
        await f.call("/movements", {
          ...spend,
          acceptUncovered: true,
          commandId: randomUUID(),
        })
      ).status,
      200,
    );
    assert.equal((await f.state()).uncovered, 500);
    assert.equal((await f.state()).balances.emergency, 600);
    assert.equal((await f.state()).safeToSpend, 0);
    await receipt(600);
    assert.equal((await f.state()).uncovered, 0);
    const rows = (await f.call(`/transactions?month=${month}&type=cash`)).data
      .transactions;
    const revisedReceipt = rows.find(
      (r: { kind: string; amount: number }) =>
        r.kind === "income" && r.amount === 600,
    );
    const remove = {
      category: "salary",
      description: "",
      transactionDate: today(),
      adaptive: true,
      transactionId: revisedReceipt.id,
      version: revisedReceipt.version,
      revision: (await f.state()).revision,
      void: true,
    };
    const preview = await f.call("/transactions/preview", remove);
    assert.equal(preview.data.recordedFundsChange, -600);
    assert.equal(preview.data.change.uncovered, -500);
    assert.equal(
      (
        await f.call("/transactions/confirm", {
          ...remove,
          commandId: randomUUID(),
          confirm: true,
        })
      ).error.code,
      "ACKNOWLEDGE_PLAN",
    );
    assert.equal(
      (
        await f.call("/transactions/confirm", {
          ...remove,
          commandId: randomUUID(),
          confirm: true,
          acceptImpact: true,
        })
      ).status,
      200,
    );
    assert.equal((await f.state()).uncovered, 500);
    await receipt(600);
    const expense = rows.find((r: { kind: string }) => r.kind === "expense");
    const edit = {
      transactionId: expense.id,
      version: expense.version,
      revision: (await f.state()).revision,
      adaptive: true,
      category: "food",
      description: "Market",
      transactionDate: `${past}-03`,
      amount: 200,
      envelope: "unallocated",
    };
    assert.equal((await f.call("/transactions/preview", edit)).status, 200);
    assert.equal((await f.state()).balances.unallocated, 100);
    assert.equal(
      (
        await f.call("/transactions/confirm", {
          ...edit,
          commandId: randomUUID(),
          confirm: true,
        })
      ).status,
      200,
    );
    assert.equal(
      (await f.call(`/transactions?month=${month}`)).data.summary.expenses,
      0,
    );
    const pastResult = (await f.call(`/transactions?month=${past}`)).data;
    assert.equal(pastResult.summary.expenses, 200);
    const corrected = pastResult.transactions.find(
      (r: { kind: string }) => r.kind === "expense",
    );
    assert.equal(
      (
        await f.call("/transactions/confirm", {
          ...edit,
          version: corrected.version,
          revision: (await f.state()).revision,
          void: true,
          commandId: randomUUID(),
          confirm: true,
        })
      ).status,
      200,
    );
    assert.equal((await f.state()).balances.unallocated, 1000);
    const end = await f.state();
    assert.equal(end.balances.emergency, 600);
    assert.equal(sum(vector(end)), 1600);
    assert.equal(
      (await f.call(`/transactions?month=${month}`)).data.summary
        .closingBalance,
      1600,
    );
  } finally {
    await f.close();
  }
});

test("essential spending paid from another allocation still counts toward the current needs estimate", async () => {
  const f = await fixture();
  try {
    const initial = await f.state();
    const receipt = await f.call("/income/confirm", {
      amount: 2000,
      source: "Pay",
      days: 30,
      allocations: { flexible: 2000 },
      acknowledge: true,
      commandId: randomUUID(),
      revision: initial.revision,
    });
    assert.equal(receipt.status, 200);
    const before = await f.state();
    const expense = await f.call("/movements", {
      amount: 250,
      envelope: "flexible",
      category: "food",
      note: "Food",
      adaptive: true,
      commandId: randomUUID(),
      revision: before.revision,
    });
    assert.equal(expense.status, 200);
    const after = await f.state();
    assert.equal(after.balances.essentials, before.balances.essentials);
    assert.equal(
      after.essentialFundingShortfall,
      before.essentialFundingShortfall - 250,
    );
  } finally {
    await f.close();
  }
});

test("goal lifecycle releases savings atomically and leaves historical and pending plans safe", async () => {
  const f = await fixture();
  try {
    const add = async (name: string) =>
      (
        await f.call("/goals", {
          name,
          target: 2000,
          deadline: "",
          priority: 1,
          commandId: randomUUID(),
        })
      ).data.payload.id as string;
    const status = async (id: string, status: string) =>
      f.call("/goals/status", {
        id,
        status,
        revision: (await f.state()).revision,
        commandId: randomUUID(),
      });
    const empty = await add("Empty");
    assert.equal((await status(empty, "deleted")).data.payload.released, 0);
    const goal = await add("Study");
    const income = { amount: 10000, days: 30, source: "Pay" };
    const first = await f.call("/income/confirm", {
      ...income,
      revision: (await f.state()).revision,
      allocations: { [`goal:${goal}`]: 1200 },
      acknowledge: true,
      commandId: randomUUID(),
    });
    assert.equal(first.status, 200);
    const funds = (direction: string, amount: number, revision: number) =>
      f.call("/goals/funds", {
        id: goal,
        direction,
        amount,
        revision,
        commandId: randomUUID(),
      });
    assert.equal(
      (await funds("add", 300, (await f.state()).revision)).status,
      200,
    );
    assert.equal(
      (await funds("release", 100, (await f.state()).revision)).status,
      200,
    );
    const update = await f.call("/goals/update", {
      id: goal,
      name: "Class",
      description: "Course fees",
      target: 1000,
      deadline: "",
      priority: 2,
      allowBelowSaved: true,
      revision: (await f.state()).revision,
      commandId: randomUUID(),
    });
    assert.equal(update.data.payload.saved, 1400);
    await status(goal, "completed");
    assert.equal(
      (await status(goal, "archived")).data.payload.goal.saved,
      1400,
    );
    assert.equal(
      (await funds("add", 100, (await f.state()).revision)).error.code,
      "GOAL_NOT_FOUND",
    );
    await status(goal, "active");
    await status(goal, "completed");
    const pending = await f.state();
    assert.equal((await status(goal, "deleted")).data.payload.released, 1400);
    assert.equal(
      (await funds("release", 50, pending.revision)).error.code,
      "STALE_STATE",
    );
    assert.equal(
      (
        await f.call("/income/confirm", {
          ...income,
          revision: pending.revision,
          commandId: randomUUID(),
        })
      ).error.code,
      "STALE_PLAN",
    );
    const end = await f.state();
    assert.equal(end.balances.unallocated, 10000);
    const history = (
      await f.call(`/transactions?month=${today().slice(0, 7)}&type=cash`)
    ).data;
    assert.equal(history.summary.income, 10000);
    assert.equal(history.transactions[0].plan.goals[0].amount, 1200);
    assert.equal((await f.call("/guide", { finished: true })).status, 200);
    assert.equal((await f.state()).guideFinished, true);
    assert.equal((await f.state()).revision, end.revision);
    await f.call("/auth/register", {
      name: "Other",
      email: randomUUID() + "@example.invalid",
      password: "LongPassword123",
    });
    assert.equal((await status(goal, "deleted")).error.code, "GOAL_NOT_FOUND");
    assert.equal((await f.state()).guideFinished, undefined);
  } finally {
    await f.close();
  }
});
test("month-end, leap year and yearly recurrence retain anchor dates without duplicate instances", () => {
  assert.deepEqual(
    occurrences("2024-01-31", "monthly", "2024-01-01", "2024-04-30"),
    ["2024-01-31", "2024-02-29", "2024-03-31", "2024-04-30"],
  );
  assert.deepEqual(
    occurrences("2024-02-29", "yearly", "2025-01-01", "2028-12-31"),
    ["2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29"],
  );
  assert.equal(period("2026-01").previous, "2025-12");
  assert.equal(today(new Date("2026-11-30T18:00:00Z")), "2026-12-01");
});
test("continuous ledger reconciles external flows, opening adjustments and internal transfers by actual date", async () => {
  const f = await fixture(300);
  try {
    const month = period(today().slice(0, 7)).previous,
      date = month + "-01";
    const preview = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Past income",
        transactionDate: date,
      })
    ).data;
    const command = {
      amount: 10000,
      days: 30,
      source: "Past income",
      transactionDate: date,
      revision: preview.revision,
      commandId: randomUUID(),
    };
    assert.equal((await f.call("/income/confirm", command)).status, 200);
    assert.equal(
      (await f.call("/income/confirm", command)).data.duplicate,
      true,
    );
    assert.equal(
      (await f.call("/income/confirm", { ...command, amount: 9999 })).status,
      409,
    );
    await f.call("/movements", {
      envelope: "essentials",
      amount: 200,
      note: "Past groceries",
      transactionDate: month + "-02",
      category: "food",
      commandId: randomUUID(),
    });
    await f.call("/transfers", {
      from: "flexible",
      to: "emergency",
      amount: 500,
      note: "Internal reserve",
      transactionDate: month + "-03",
      commandId: randomUUID(),
    });
    const before = await f.state();
    const result = (await f.call("/transactions?month=" + month)).data;
    assert.equal(result.summary.income, 10000);
    assert.equal(result.summary.expenses, 200);
    assert.equal(result.summary.netCashFlow, 9800);
    assert.equal(result.summary.closingBalance, 9800);
    assert.equal(result.summary.emergencyContributions, 1200);
    assert.equal(result.summary.categories.food, 200);
    assert.equal(result.summary.comparison.income.percentage, null);
    assert.equal(
      (await f.call("/transactions?month=2020-01")).data.transactions.length,
      0,
    );
    assert.deepEqual(await f.state(), before, "period navigation is read-only");
    const current = (await f.call("/transactions?month=" + today().slice(0, 7)))
      .data;
    assert.equal(current.summary.openingBalance, 9800);
    assert.equal(current.summary.adjustments, 300);
    assert.equal(current.summary.closingBalance, sum(vector(before)));
    assert.equal(
      (
        await f.call("/income/preview", {
          amount: 100,
          days: 30,
          source: "Future",
          transactionDate: addDays(today(), 1),
        })
      ).status,
      400,
    );
  } finally {
    await f.close();
  }
});
test("correction previews do not write; amount/date corrections and voids are atomic and audited", async () => {
  const f = await fixture();
  try {
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    await f.call("/movements", {
      envelope: "essentials",
      amount: 200,
      note: "Food",
      commandId: randomUUID(),
    });
    const state = await f.state(),
      rows = (await f.call("/transactions?month=" + today().slice(0, 7))).data
        .transactions;
    const expense = rows.find((t: any) => t.kind === "expense"),
      income = rows.find((t: any) => t.kind === "income");
    const edit = {
      transactionId: expense.id,
      revision: state.revision,
      version: expense.version,
      description: "Corrected food",
      transactionDate: addDays(today(), -1),
      category: "food",
      amount: 300,
    };
    assert.equal((await f.call("/transactions/preview", edit)).status, 200);
    assert.deepEqual(await f.state(), state);
    const confirm = { ...edit, confirm: true, commandId: randomUUID() };
    assert.equal((await f.call("/transactions/confirm", confirm)).status, 200);
    assert.equal((await f.state()).balances.essentials, 700);
    assert.equal(
      (await f.call("/transactions/" + expense.id)).data.revisions.length,
      1,
    );
    assert.equal(
      (await f.call("/transactions/confirm", confirm)).data.duplicate,
      true,
    );
    const s = await f.state();
    const voidIncome = {
      transactionId: income.id,
      revision: s.revision,
      version: income.version,
      description: "Void",
      transactionDate: today(),
      category: "income",
      void: true,
    };
    assert.equal(
      (await f.call("/transactions/preview", voidIncome)).status,
      409,
    );
    assert.deepEqual(await f.state(), s);
    const revised = (await f.call("/transactions/" + expense.id)).data
      .transaction;
    assert.equal(
      (
        await f.call("/transactions/confirm", {
          ...edit,
          version: revised.version,
          revision: s.revision,
          void: true,
          confirm: true,
          commandId: randomUUID(),
        })
      ).status,
      200,
    );
    assert.equal((await f.state()).balances.essentials, 1000);
  } finally {
    await f.close();
  }
});
test("bill funding is separate from payment; linked expenses and repeat income do not double count", async () => {
  const f = await fixture();
  try {
    const b = (
      await f.call("/bills", {
        name: "Kos",
        category: "rent",
        amount: 500,
        startDate: today(),
        frequency: "once",
        priority: 1,
        commandId: randomUUID(),
      })
    ).data.payload;
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    const state = await f.state(),
      instanceId = b.id + ":" + today();
    await f.call("/bills/reserve", {
      instanceId,
      amount: 500,
      revision: state.revision,
      commandId: randomUUID(),
    });
    assert.equal(
      (
        await f.call("/movements", {
          envelope: "essentials",
          amount: 600,
          note: "Other",
          commandId: randomUUID(),
        })
      ).status,
      409,
    );
    await f.call("/movements", {
      envelope: "essentials",
      amount: 200,
      note: "Partial rent",
      billInstanceId: instanceId,
      category: "rent",
      commandId: randomUUID(),
    });
    const bills = (await f.call("/bills")).data.instances;
    assert.equal(bills[0].paid, 200);
    assert.equal(bills[0].reserved, 300);
    assert.equal(bills[0].remaining, 300);
    assert.equal(bills[0].paymentStatus, "partial");
    assert.equal(bills[0].fundingStatus, "funded");
    const again = (
      await f.call("/income/preview", {
        amount: 1000,
        days: 30,
        source: "Second income",
      })
    ).data;
    assert.equal(again.plan.essentials, 0);
    const before = await f.state();
    await f.call("/planning/preferences", {
      expectedIncome: 999999,
      nextIncomeDate: null,
      emergencyPercent: 40,
      goalPercent: 70,
      commandId: randomUUID(),
    });
    assert.deepEqual((await f.state()).balances, before.balances);
    const monthly = (await f.call("/transactions?month=" + today().slice(0, 7)))
      .data.summary;
    assert.equal(monthly.expenses, 200);
    assert.equal(monthly.income, 10000);
  } finally {
    await f.close();
  }
});

test("new resources enforce ownership and detect ledger divergence without changing balances", async () => {
  const f = await fixture();
  try {
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    const row = (await f.call("/transactions?month=" + today().slice(0, 7)))
      .data.transactions[0];
    await f.call("/auth/register", {
      name: "Other",
      email: randomUUID() + "@example.com",
      password: "LongPassword123",
    });
    assert.equal((await f.call("/transactions/" + row.id)).status, 404);
    const before = await f.state();
    assert.equal(
      (
        await f.call("/transactions/preview", {
          transactionId: row.id,
          revision: before.revision,
          version: row.version,
          description: "attempt",
          transactionDate: today(),
          category: "income",
          amount: 1,
        })
      ).status,
      404,
    );
    assert.deepEqual(await f.state(), before);
    const user = (
      f.db
        .prepare("SELECT id FROM users ORDER BY rowid DESC LIMIT 1")
        .get() as { id: string }
    ).id;
    const corrupt = structuredClone(before);
    corrupt.balances.flexible = 999;
    f.db
      .prepare("UPDATE accounts SET state=? WHERE user_id=?")
      .run(JSON.stringify(corrupt), user);
    const rejected = await f.call("/transfers", {
      from: "flexible",
      to: "emergency",
      amount: 1,
      note: "blocked divergence",
      transactionDate: today(),
      commandId: randomUUID(),
    });
    assert.equal(rejected.status, 409);
    assert.equal(rejected.error.code, "LEDGER_MISMATCH");
    assert.equal((await f.state()).balances.flexible, 999);
  } finally {
    await f.close();
  }
});

test("future bill reservations do not falsely cover current period essentials", async () => {
  const f = await fixture();
  try {
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    const due = addDays(today(), 60);
    const bill = (
      await f.call("/bills", {
        name: "Future rent",
        category: "rent",
        amount: 500,
        startDate: due,
        frequency: "once",
        priority: 1,
        commandId: randomUUID(),
      })
    ).data.payload;
    const current = await f.state();
    await f.call("/bills/reserve", {
      instanceId: bill.id + ":" + due,
      amount: 500,
      revision: current.revision,
      commandId: randomUUID(),
    });
    const next = (
      await f.call("/income/preview", {
        amount: 1000,
        days: 30,
        source: "Second income",
      })
    ).data;
    assert.equal(next.plan.essentials, 500);
    assert.equal(next.context.outsideReservations, 500);
  } finally {
    await f.close();
  }
});

test("overdue obligations add to current needs; prepayments never consume the current living estimate twice", async () => {
  const f = await fixture();
  try {
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    const oldDate = addDays(today(), -1);
    const old = (
      await f.call("/bills", {
        name: "Overdue",
        category: "rent",
        amount: 500,
        startDate: oldDate,
        frequency: "once",
        priority: 1,
        commandId: randomUUID(),
      })
    ).data.payload;
    let next = (
      await f.call("/income/preview", {
        amount: 1000,
        days: 30,
        source: "Second income",
      })
    ).data;
    assert.equal(next.plan.essentials, 500);
    assert.equal(next.context.overdueBeforePeriod, 500);
    await f.call("/movements", {
      envelope: "essentials",
      billInstanceId: old.id + ":" + oldDate,
      amount: 500,
      note: "Old obligation paid",
      commandId: randomUUID(),
    });
    next = (
      await f.call("/income/preview", {
        amount: 1000,
        days: 30,
        source: "Second income",
      })
    ).data;
    assert.equal(next.plan.essentials, 500);
    const futureDate = addDays(today(), 60),
      future = (
        await f.call("/bills", {
          name: "Future",
          category: "rent",
          amount: 500,
          startDate: futureDate,
          frequency: "once",
          priority: 1,
          commandId: randomUUID(),
        })
      ).data.payload;
    await f.call("/movements", {
      envelope: "essentials",
      billInstanceId: future.id + ":" + futureDate,
      amount: 500,
      note: "Prepaid future bill",
      commandId: randomUUID(),
    });
    next = (
      await f.call("/income/preview", {
        amount: 1000,
        days: 30,
        source: "Second income",
      })
    ).data;
    assert.equal(next.plan.essentials, 1000);
    assert.equal(next.context.essentialSpent, 0);
    assert.equal((await f.state()).balances.essentials, 0);
  } finally {
    await f.close();
  }
});

test("income simulations and safe discretionary funds honor outstanding bills without changing recorded funds", async () => {
  const f = await fixture();
  try {
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    await f.call("/bills", {
      name: "Underestimated rent",
      category: "rent",
      amount: 2000,
      startDate: today(),
      frequency: "once",
      priority: 1,
      commandId: randomUUID(),
    });
    const before = await f.state();
    assert.equal(before.essentialFundingShortfall, 1000);
    assert.equal(before.safeToSpend, before.balances.flexible - 1000);
    const result = (await f.call("/simulations", { amount: 1000, days: 30 }))
      .data;
    const preview = (
      await f.call("/income/preview", {
        amount: 1000,
        days: 30,
        source: "Hypothetical",
      })
    ).data;
    assert.equal(result.plan.essentials, 1000);
    assert.deepEqual(result.plan, preview.plan);
    assert.deepEqual(await f.state(), before);
  } finally {
    await f.close();
  }
});

test("linked payment corrections restore only the original consumed reservation before applying the replacement", async () => {
  const f = await fixture();
  try {
    const p = (
      await f.call("/income/preview", {
        amount: 10000,
        days: 30,
        source: "Income",
      })
    ).data;
    await f.call("/income/confirm", {
      amount: 10000,
      days: 30,
      source: "Income",
      revision: p.revision,
      commandId: randomUUID(),
    });
    const b = (
        await f.call("/bills", {
          name: "Rent",
          category: "rent",
          amount: 800,
          startDate: today(),
          frequency: "once",
          priority: 1,
          commandId: randomUUID(),
        })
      ).data.payload,
      instanceId = b.id + ":" + today();
    await f.call("/bills/reserve", {
      instanceId,
      amount: 500,
      revision: (await f.state()).revision,
      commandId: randomUUID(),
    });
    await f.call("/movements", {
      envelope: "essentials",
      amount: 200,
      note: "Rent payment",
      billInstanceId: instanceId,
      commandId: randomUUID(),
    });
    let row = (
      await f.call("/transactions?month=" + today().slice(0, 7))
    ).data.transactions.find((t: any) => t.kind === "expense");
    assert.equal(row.reservation_used, 200);
    const edit = {
      transactionId: row.id,
      revision: (await f.state()).revision,
      version: row.version,
      description: "Corrected rent",
      transactionDate: today(),
      category: "rent",
      amount: 300,
    };
    const preview = (await f.call("/transactions/preview", edit)).data;
    assert.equal(preview.billImpact.before.reserved, 300);
    assert.equal(preview.billImpact.after.reserved, 200);
    assert.equal(
      (await f.call("/bills")).data.instances[0].reserved,
      300,
      "preview restores reservation state",
    );
    await f.call("/transactions/confirm", {
      ...edit,
      confirm: true,
      commandId: randomUUID(),
    });
    let bill = (await f.call("/bills")).data.instances[0];
    assert.equal(bill.reserved, 200);
    assert.equal(bill.paid, 300);
    row = (await f.call("/transactions/" + row.id)).data.transaction;
    await f.call("/transactions/confirm", {
      ...edit,
      revision: (await f.state()).revision,
      version: row.version,
      void: true,
      confirm: true,
      commandId: randomUUID(),
    });
    bill = (await f.call("/bills")).data.instances[0];
    assert.equal(bill.reserved, 500);
    assert.equal(bill.paid, 0);
    assert.equal((await f.state()).balances.essentials, 1000);
  } finally {
    await f.close();
  }
});
