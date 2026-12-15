/** Opt-in local demo maintenance. Build the ledger in isolation, then install it atomically. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createApp, type State } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import { backupDatabase } from "../server/backups.ts";
import { allocationDeltas, incomeRecommendation } from "../server/autonomy.ts";
import {
  applyDeltas,
  assertLedger,
  monthlySummary,
  recordFinancialCommand,
  sum,
  vector,
  type Deltas,
} from "../server/ledger.ts";
import { ensureReservations, payment } from "../server/obligations.ts";
import { today } from "../shared/dates.ts";
import {
  ALLOWANCE,
  STUDENT_CUTOFF,
  studentHistory,
} from "./student-history.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
assert.ok(
  process.env.NODE_ENV !== "production" && process.env.COOKIE_SECURE !== "true",
  "Local demo only",
);
assert.ok(
  today() >= STUDENT_CUTOFF,
  "The scenario cannot post future transactions",
);
const email = "test@gmail.com",
  password = process.env.FINCHECK_DEMO_PASSWORD;
assert.ok(
  password && password.length >= 10,
  "Set FINCHECK_DEMO_PASSWORD before seeding",
);
const path = process.env.DATABASE_PATH?.trim() || "./data/ruang.sqlite";
const db = openDb(path);
const tables = [
  "ledger_origins",
  "account_transfers",
  "category_limits",
  "money_accounts",
  "bills",
  "bill_reservations",
  "planning_windows",
  "transactions",
  "events",
  "command_fingerprints",
] as const;

async function seed() {
  const previous = db
    .prepare(
      "SELECT users.id, accounts.state FROM users JOIN accounts ON users.id=accounts.user_id WHERE email=?",
    )
    .get(email) as { id: string; state: string } | undefined;
  const replacing = process.argv.includes("--refresh-demo");
  if (previous && !replacing) {
    console.log(
      "Test account exists. Use --refresh-demo to replace its labeled demo history.",
    );
    return;
  }
  const old = previous
    ? (JSON.parse(previous.state) as State & { demoScenario?: string })
    : undefined;
  assert.ok(
    !previous || old?.demoScenario === "student",
    "The existing account is not a labeled student demo",
  );
  const history = studentHistory();
  const stage = openDb(":memory:");
  const server = createApp(stage).listen(0, "127.0.0.1");
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    let cookie = "";
    async function api(path: string, body?: Record<string, unknown>) {
      const response = await fetch(origin + "/api" + path, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", cookie },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await response.json();
      if (!response.ok || !json.success)
        throw new Error(
          `${path}: ${response.status} ${json.error?.code ?? "unknown"}`,
        );
      const session = response.headers.get("set-cookie");
      if (session) cookie = session.split(";")[0];
      return json.data;
    }
    const write = (path: string, body: Record<string, unknown>) =>
      api(path, { ...body, commandId: randomUUID() });
    await api("/auth/register", {
      email,
      password,
      name: "Test",
      locale: "id-ID",
    });
    const userId = (await api("/state")).accountId as string;
    await write("/profile", {
      revision: 0,
      profile: {
        name: "Test",
        incomeType: "monthly",
        monthlyEssentials: 2_050_000,
        emergencyMonths: 3,
        horizonDays: 30,
      },
    });
    const goal = (
      await write("/goals", {
        name: "Laptop untuk kuliah",
        description:
          "Tabungan untuk mengganti laptop sebelum semester berikutnya.",
        target: 4_800_000,
        priority: 1,
        deadline: "",
      })
    ).payload as { id: string; name: string };
    const bill = (
      await write("/bills", {
        name: "Paket internet mahasiswa",
        amount: 100_000,
        category: "utilities",
        startDate: `${history[0].month}-06`,
        frequency: "monthly",
        priority: 1,
      })
    ).payload as { id: string };
    const state = JSON.parse(
      stage.prepare("SELECT state FROM accounts WHERE user_id=?").get(userId)!
        .state as string,
    ) as State & { demoScenario?: "student" };
    state.demoScenario = "student";
    const event = stage.prepare(
      "INSERT INTO events(id,user_id,kind,payload,created_at,command_id) VALUES(?,?,?,?,?,?)",
    );
    function apply(
      kind: "income" | "movement",
      payload: Record<string, unknown>,
      delta: Deltas,
      date: string,
      hour: number,
      minute: number,
    ) {
      const at = new Date(
        `${date}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+07:00`,
      ).toISOString();
      const before = structuredClone(state),
        id = randomUUID();
      applyDeltas(state, delta);
      ensureReservations(stage, userId, state);
      recordFinancialCommand(
        stage,
        userId,
        id,
        kind,
        payload,
        before,
        state,
        { ...payload, transactionDate: date },
        at,
      );
      event.run(id, userId, kind, JSON.stringify(payload), at, randomUUID());
      state.revision++;
    }
    let spent = 0;
    for (const [index, { month, expenses, target }] of history.entries()) {
      const date = `${month}-01`;
      const essentials = expenses
        .filter((expense) => expense.envelope === "essentials")
        .reduce((total, expense) => total + expense.amount, 0);
      const surplus = Math.max(0, ALLOWANCE - target);
      const emergency = Math.min(
        Math.floor((surplus * 0.25) / 1000) * 1000,
        Math.max(0, 6_150_000 - state.balances.emergency),
      );
      const goalAmount =
        index >= 48
          ? Math.min(260_000, Math.floor((surplus * 0.5) / 1000) * 1000)
          : 0;
      const flexible = ALLOWANCE - essentials - emergency - goalAmount;
      assert.ok(
        flexible >= 0 &&
          state.balances.flexible + flexible >= target - essentials,
      );
      const recommended = incomeRecommendation(
        stage,
        userId,
        state,
        ALLOWANCE,
        30,
        date,
      ).plan;
      const delta = allocationDeltas(
        state,
        { essentials, flexible, emergency, [`goal:${goal.id}`]: goalAmount },
        ALLOWANCE,
        true,
      );
      assert.equal(sum(delta), ALLOWANCE);
      apply(
        "income",
        {
          source: "Uang saku bulanan",
          category: "gift",
          amount: ALLOWANCE,
          days: 30,
          plan: {
            ...recommended,
            essentials,
            flexible,
            emergency,
            goals: goalAmount ? [{ ...goal, amount: goalAmount }] : [],
          },
        },
        delta,
        date,
        6,
        0,
      );
      for (const [i, entry] of expenses.entries()) {
        const transactionDate = `${month}-${String(entry.day).padStart(2, "0")}`;
        const billInstanceId = entry.internet
          ? `${bill.id}:${transactionDate}`
          : undefined;
        const reservationUsed = billInstanceId
          ? Math.min(
              entry.amount,
              payment(stage, userId, billInstanceId, entry.amount).reserved,
            )
          : 0;
        apply(
          "movement",
          {
            note: entry.note,
            category: entry.category,
            envelope: entry.envelope,
            amount: entry.amount,
            billInstanceId,
            reservationUsed,
          },
          { [entry.envelope]: -entry.amount },
          transactionDate,
          entry.time,
          i % 60,
        );
      }
      spent += target;
    }
    stage
      .prepare("UPDATE ledger_origins SET recording_start=? WHERE user_id=?")
      .run(`${history[0].month}-01`, userId);
    assertLedger(stage, userId, state);
    assert.equal(sum(vector(state)), 60 * ALLOWANCE - spent);
    for (const { month, expenses, target } of history) {
      const summary = monthlySummary(stage, userId, month);
      assert.equal(summary.income, ALLOWANCE);
      assert.equal(summary.expenses, target);
      assert.equal(summary.transactions.length, expenses.length + 1);
    }
    assert.equal(
      monthlySummary(stage, userId, STUDENT_CUTOFF.slice(0, 7)).transactions
        .length,
      0,
    );
    if (previous) {
      const backup = backupDatabase(
        db,
        `${path}.student-before-${Date.now()}.bak`,
      );
      console.log(`Backed up the local database to ${backup}`);
      state.revision += old!.revision;
      state.completedLessons = old!.completedLessons;
      state.guideFinished = old!.guideFinished;
    }
    stage
      .prepare("UPDATE accounts SET state=? WHERE user_id=?")
      .run(JSON.stringify(state), userId);
    const destination = previous?.id ?? userId;
    db.exec("BEGIN IMMEDIATE");
    try {
      if (previous) {
        assert.equal(
          db
            .prepare("SELECT state FROM accounts WHERE user_id=?")
            .get(destination)?.state,
          previous.state,
          "Demo account changed while its replacement was prepared",
        );
        for (const table of ["transaction_revisions", ...tables])
          db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(destination);
        db.prepare("UPDATE accounts SET state=? WHERE user_id=?").run(
          JSON.stringify(state),
          destination,
        );
      }
      for (const table of [
        ...(previous ? [] : ["users", "accounts", "preferences"]),
        ...tables,
      ]) {
        const owner = table === "users" ? "id" : "user_id";
        const rows = stage
          .prepare(`SELECT * FROM ${table} WHERE ${owner}=?`)
          .all(userId);
        if (!rows.length) continue;
        const columns = Object.keys(rows[0]);
        const insert = db.prepare(
          `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map(() => "?").join(",")})`,
        );
        for (const row of rows)
          insert.run(
            ...columns.map((column) =>
              column === owner ? destination : row[column],
            ),
          );
      }
      assertLedger(db, destination, state);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    const counts = history.map((month) => month.expenses.length + 1);
    console.log(
      `Test demo: ${counts.reduce((a, b) => a + b, 0)} transactions, ${history[0].month}–${history.at(-1)!.month}, ${Math.min(...counts)}–${Math.max(...counts)} per month. December has no transactions.`,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    stage.close();
  }
}

try {
  await seed();
} finally {
  db.close();
}
