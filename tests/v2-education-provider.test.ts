import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { openDb } from "../server/db.ts";
import { createApp } from "../server/app.ts";
import {
  getEducationCatalog,
  educationCalculation,
  educationSources,
} from "../shared/education.ts";
import { backupDatabase, inspectBackup } from "../server/backups.ts";
import { transactions, vector, sum } from "../server/ledger.ts";
import { DatabaseSync } from "node:sqlite";
import id from "../src/i18n/locales/id/ui.json";
import en from "../src/i18n/locales/en/ui.json";

test("complete bilingual catalog has stable questions, answers, sources and deterministic exercises", () => {
  const a = getEducationCatalog("id-ID"),
    b = getEducationCatalog("en-US");
  assert.ok(a.length >= 8);
  assert.deepEqual(Object.keys(id).sort(), Object.keys(en).sort());
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].id, b[i].id);
    assert.equal(a[i].questions.length, 3);
    assert.deepEqual(
      a[i].questions.map((q) => [q.id, q.answer]),
      b[i].questions.map((q) => [q.id, q.answer]),
    );
    assert.notEqual(a[i].body, b[i].body);
    assert.ok(a[i].example && a[i].exercise && a[i].objectives.length);
    for (const source of a[i].sources)
      assert.ok(educationSources.some((s) => s.id === source));
  }
  assert.equal(educationCalculation("budget", 1500000, 1400000), 100000);
  assert.equal(educationCalculation("budget", 500000, 800000), -300000);
  assert.equal(educationCalculation("target", 2000000, 3), 6000000);
  assert.equal(educationCalculation("goal", 4800000, 12), 400000);
  assert.equal(educationCalculation("inflation", 1000000, 5), 1050000);
  assert.equal(educationCalculation("growth", 1000000, 2), 1102500);
  assert.throws(() => educationCalculation("target", -1, 3));
});
test("learning progress, email verification and one-time recovery remain isolated and survive locale changes", async () => {
  const db = openDb(":memory:"),
    mail: { to: string; text: string }[] = [],
    app = createApp(db, {
      publicOrigin: "http://127.0.0.1",
      sendMail: async (to, _subject, text) => {
        mail.push({ to, text });
      },
    }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => app.on("listening", r));
  const base = `http://127.0.0.1:${(app.address() as { port: number }).port}/api`;
  let cookie = "";
  async function request(path: string, body?: unknown, locale = "id-ID") {
    const r = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "x-fincheck-locale": locale,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const value = await r.json();
    if (r.headers.get("set-cookie"))
      cookie = r.headers.get("set-cookie")!.split(";")[0];
    return { status: r.status, ...value };
  }
  try {
    await request("/auth/register", {
      email: "learn@example.com",
      name: "Learn",
      password: "LongPassword123",
    });
    const before = (await request("/state")).data;
    const lesson = getEducationCatalog()[0];
    const answers = Object.fromEntries(
      lesson.questions.map((q) => [q.id, q.answer]),
    );
    assert.equal(
      (await request("/education/quiz", { lessonId: lesson.id, answers })).data
        .completed,
      true,
    );
    await request("/preferences", { locale: "en-US" });
    const english = (await request("/education", undefined, "en-US")).data;
    assert.ok(english.completedLessons.includes(lesson.id));
    assert.equal(english.results[0].score, 3);
    assert.equal((await request("/state")).data.revision, before.revision);
    assert.deepEqual((await request("/state")).data.balances, before.balances);
    await request("/auth/request-verification", { email: "learn@example.com" });
    for (let tries = 0; !mail.length && tries < 100; tries++)
      await new Promise((r) => setTimeout(r, 5));
    const token = new URL(
      mail.at(-1)!.text.split("\n")[0].replace("Open / Buka: ", ""),
    ).searchParams.get("token");
    assert.equal((await request("/auth/verify-email", { token })).status, 200);
    assert.equal((await request("/auth/verify-email", { token })).status, 400);
    await request("/auth/forgot-password", { email: "learn@example.com" });
    for (let tries = 0; mail.length < 2 && tries < 100; tries++)
      await new Promise((r) => setTimeout(r, 5));
    const reset = new URL(
      mail.at(-1)!.text.split("\n")[0].replace("Open / Buka: ", ""),
    ).searchParams.get("token");
    assert.equal(
      (
        await request("/auth/reset-password", {
          token: reset,
          password: "NewPassword1234",
        })
      ).status,
      200,
    );
    assert.equal((await request("/state")).status, 401);
    assert.equal(
      (
        await request("/auth/reset-password", {
          token: reset,
          password: "NewPassword5678",
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await request("/auth/login", {
          email: "learn@example.com",
          password: "NewPassword1234",
        })
      ).status,
      200,
    );
    const oldCookie = cookie;
    await request("/auth/register", {
      email: "other@example.com",
      name: "Other",
      password: "LongPassword123",
    });
    assert.equal((await request("/education")).data.results.length, 0);
    cookie = oldCookie;
    assert.ok(
      (await request("/education")).data.completedLessons.includes(lesson.id),
    );
  } finally {
    await new Promise<void>((r) => app.close(() => r()));
    db.close();
  }
});
test("consistent SQLite backup restores only to a disposable test file", () => {
  const directory = mkdtempSync(join(tmpdir(), "fincheck-restore-")),
    db = openDb(":memory:");
  try {
    const user = randomUUID();
    db.prepare("INSERT INTO users VALUES (?,?,?,?,?)").run(
      user,
      "backup@example.invalid",
      "hash",
      "Backup",
      new Date().toISOString(),
    );
    const path = backupDatabase(db, join(directory, "backup.sqlite"));
    assert.equal(inspectBackup(path).users, 1);
    const restored = new DatabaseSync(path);
    try {
      assert.equal(
        (restored.prepare("SELECT id FROM users").get() as { id: string }).id,
        user,
      );
    } finally {
      restored.close();
    }
    assert.throws(() => backupDatabase(db, path));
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("V2 migration backs up and reconciles legacy events without erasing reserves or duplicating records", () => {
  const directory = mkdtempSync(join(tmpdir(), "fincheck-v2-migration-")),
    path = join(directory, "legacy.sqlite"),
    user = randomUUID(),
    goalId = randomUUID();
  let db = openDb(path);
  try {
    const state = {
      profile: {
        name: "Legacy",
        incomeType: "irregular",
        monthlyEssentials: 100,
        emergencyMonths: 3,
        horizonDays: 30,
      },
      balances: { essentials: 100, emergency: 300, flexible: 600 },
      goals: [
        {
          id: goalId,
          name: "Legacy goal",
          target: 1000,
          saved: 500,
          priority: 1,
          deadline: "2027-01-01",
        },
      ],
      completedLessons: ["buffer"],
      onboarded: true,
      revision: 7,
    };
    db.prepare("INSERT INTO users VALUES (?,?,?,?,?)").run(
      user,
      "legacy-migration@example.invalid",
      "hash",
      "Legacy",
      "2026-11-01T00:00:00Z",
    );
    db.prepare("INSERT INTO accounts VALUES (?,?)").run(
      user,
      JSON.stringify(state),
    );
    const eventId = randomUUID();
    db.prepare("INSERT INTO events VALUES (?,?,?,?,?,?)").run(
      eventId,
      user,
      "income",
      JSON.stringify({
        source: "Legacy income",
        amount: 1000,
        plan: {
          essentials: 100,
          emergency: 300,
          flexible: 600,
          goals: [],
          essentialNeed: 100,
          shortfall: 0,
          emergencyTarget: 300,
          starterTarget: 100,
          days: 30,
          total: 1000,
        },
      }),
      "2026-11-30T18:30:00Z",
      randomUUID(),
    );
    db.exec(
      "DROP TABLE transactions;DROP TABLE ledger_origins;DROP TABLE transaction_revisions;DROP TABLE command_fingerprints",
    );
    db.close();
    db = openDb(path);
    const rows = transactions(db, user);
    assert.equal(rows.length, 2);
    assert.equal(
      rows.find((r) => r.kind === "income")!.transaction_date,
      "2026-12-01",
    );
    assert.equal(rows.find((r) => r.kind === "income")!.estimated_date, 1);
    assert.equal(
      rows.reduce((n, r) => n + sum(r.deltas), 0),
      sum(vector(state as any)),
    );
    assert.deepEqual(
      JSON.parse(
        (
          db
            .prepare("SELECT state FROM accounts WHERE user_id=?")
            .get(user) as { state: string }
        ).state,
      ),
      state,
    );
    const backup = readdirSync(directory).find(
      (name) => name.includes(".pre-v2-") && name.endsWith(".sqlite"),
    );
    assert.ok(backup);
    assert.equal(inspectBackup(join(directory, backup)).users, 1);
    db.close();
    db = openDb(path);
    assert.equal(transactions(db, user).length, 2);
  } finally {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("recovery acceptance does not reveal account existence when a configured mail transport fails", async () => {
  const db = openDb(":memory:");
  let attempted = 0;
  const app = createApp(db, {
    publicOrigin: "http://127.0.0.1",
    sendMail: async () => {
      attempted++;
      throw new Error("mail fixture outage");
    },
  }).listen(0, "127.0.0.1");
  await new Promise<void>((r) => app.on("listening", r));
  const base = `http://127.0.0.1:${(app.address() as { port: number }).port}/api`;
  const post = async (path: string, body: unknown) => {
    const r = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() };
  };
  try {
    await post("/auth/register", {
      name: "Recovery",
      email: "recovery@example.invalid",
      password: "LongPassword123",
    });
    const known = await post("/auth/forgot-password", {
        email: "recovery@example.invalid",
      }),
      unknown = await post("/auth/forgot-password", {
        email: "unknown@example.invalid",
      });
    assert.equal(known.status, 200);
    assert.equal(unknown.status, 200);
    assert.deepEqual(known.body, unknown.body);
    for (let tries = 0; attempted === 0 && tries < 100; tries++)
      await new Promise((r) => setTimeout(r, 5));
    assert.equal(attempted, 1);
    assert.equal(
      Number(
        (
          db.prepare("SELECT COUNT(*) AS n FROM account_tokens").get() as {
            n: number;
          }
        ).n,
      ),
      0,
    );
  } finally {
    await new Promise<void>((r) => app.close(() => r()));
    db.close();
  }
});
