import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import type { Server } from "node:http";
async function start(
  db: ReturnType<typeof openDb>,
  config: Parameters<typeof createApp>[1] = {},
) {
  const server = await new Promise<Server>((r) => {
    const s = createApp(db, config).listen(0, "127.0.0.1", () => r(s));
  });
  const address = server.address() as { port: number };
  const base = `http://127.0.0.1:${address.port}`;
  async function request(path: string, body?: unknown, cookie = "") {
    const res = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const envelope = (await res.json()) as any;
    assert.equal(typeof envelope.success, "boolean");
    return {
      status: res.status,
      data: envelope.success ? envelope.data : envelope,
      cookie: res.headers.get("set-cookie")?.split(";")[0] ?? "",
    };
  }
  return {
    server,
    base,
    request,
    close: () =>
      new Promise<void>((r, j) => server.close((e) => (e ? j(e) : r()))),
  };
}
test("authenticated persisted workflow, isolation, idempotency, validation, spending and logout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "ruang-"));
  const path = join(dir, "test.sqlite");
  let db = openDb(path);
  const app = await start(db);
  try {
    assert.equal((await app.request("/api/state")).status, 401);
    assert.equal(
      (
        await app.request("/api/auth/register", {
          name: "A",
          email: "a@example.com",
          password: "short",
        })
      ).status,
      400,
    );
    const a = await app.request("/api/auth/register", {
      name: "Ayu",
      email: "a@example.com",
      password: "LongPassword123",
    });
    assert.equal(a.status, 201);
    const b = await app.request("/api/auth/register", {
      name: "Budi",
      email: "b@example.com",
      password: "LongPassword123",
    });
    const cookie = a.cookie;
    assert.ok(cookie);
    const initial = (await app.request("/api/state", undefined, cookie)).data;
    assert.equal(initial.events.length, 0);
    assert.equal(
      (
        await app.request(
          "/api/profile",
          {
            profile: {
              name: "Ayu",
              incomeType: "irregular",
              monthlyEssentials: 3_000_000,
              emergencyMonths: 3,
              horizonDays: 30,
            },
            initialEmergency: 500_000,
            revision: 0,
            commandId: randomUUID(),
          },
          cookie,
        )
      ).status,
      200,
    );
    const goal = await app.request(
      "/api/goals",
      {
        name: "Laptop",
        target: 5_000_000,
        deadline: "2099-12-31",
        priority: 1,
        commandId: randomUUID(),
      },
      cookie,
    );
    assert.equal(goal.status, 201);
    const preview = await app.request(
      "/api/income/preview",
      { amount: 10_000_000, days: 30, source: "Proyek" },
      cookie,
    );
    assert.equal(preview.status, 200);
    const input = {
      amount: 10_000_000,
      days: 30,
      source: "Proyek",
      revision: preview.data.revision,
      commandId: randomUUID(),
    };
    assert.equal(
      (await app.request("/api/income/confirm", input, cookie)).status,
      200,
    );
    assert.equal(
      (await app.request("/api/income/confirm", input, cookie)).data.duplicate,
      true,
    );
    assert.equal(
      (
        await app.request(
          "/api/income/confirm",
          { ...input, commandId: randomUUID() },
          cookie,
        )
      ).status,
      409,
    );
    const state = (await app.request("/api/state", undefined, cookie)).data;
    assert.equal(
      state.events.filter((e: any) => e.kind === "income").length,
      1,
    );
    assert.equal(state.balances.essentials, 3_000_000);
    const isolated = (await app.request("/api/state", undefined, b.cookie))
      .data;
    assert.equal(isolated.balances.essentials, 0);
    assert.equal(isolated.goals.length, 0);
    assert.equal(
      (
        await app.request(
          "/api/movements",
          {
            envelope: "goal",
            goalId: goal.data.payload.id,
            amount: 1,
            note: "x",
            commandId: randomUUID(),
          },
          b.cookie,
        )
      ).status,
      404,
    );
    assert.equal(
      (
        await app.request(
          "/api/movements",
          {
            envelope: "essentials",
            amount: 4_000_000,
            note: "Too much",
            commandId: randomUUID(),
          },
          cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await app.request(
          "/api/movements",
          {
            envelope: "essentials",
            amount: 100_000,
            note: "Belanja",
            commandId: randomUUID(),
          },
          cookie,
        )
      ).status,
      200,
    );
    const after = (await app.request("/api/state", undefined, cookie)).data;
    assert.equal(after.balances.essentials, 2_900_000);
    const invalid = await app.request(
      "/api/lessons",
      { lessonId: "buffer", answer: 0, commandId: randomUUID() },
      cookie,
    );
    assert.equal(invalid.status, 400);
    assert.equal(
      (
        await app.request(
          "/api/lessons",
          { lessonId: "buffer", answer: 1, commandId: randomUUID() },
          cookie,
        )
      ).status,
      200,
    );
    const csrf = await fetch(app.base + "/api/movements", {
      method: "POST",
      headers: {
        Origin: "https://evil.example",
        "Content-Type": "application/json",
        Cookie: cookie,
      },
      body: "{}",
    });
    assert.equal(csrf.status, 403);
    assert.equal(
      (
        await app.request(
          "/api/copilot",
          { question: "Kenapa?", consent: false },
          cookie,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await app.request(
          "/api/copilot",
          { question: "Kenapa?", consent: true },
          cookie,
        )
      ).data.mode,
      "local",
    );
    assert.equal(
      (await app.request("/api/export", undefined, cookie)).data.state.balances
        .essentials,
      2_900_000,
    );
    const user = db
      .prepare("SELECT password FROM users WHERE email=?")
      .get("a@example.com") as { password: string };
    assert.ok(!user.password.includes("LongPassword123"));
    assert.equal(
      (await app.request("/api/auth/logout", {}, cookie)).status,
      200,
    );
    assert.equal(
      (await app.request("/api/state", undefined, cookie)).status,
      401,
    );
    assert.equal(
      (
        await app.request("/api/auth/login", {
          email: "a@example.com",
          password: "WrongPassword123",
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await app.request("/api/auth/login", {
          email: "a@example.com",
          password: "LongPassword123",
        })
      ).status,
      200,
    );
  } finally {
    await app.close();
    db.close();
  }
  db = openDb(path);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get()!.n, 2);
  assert.equal(
    JSON.parse(
      (
        db
          .prepare(
            "SELECT state FROM accounts JOIN users ON users.id=accounts.user_id WHERE email=?",
          )
          .get("a@example.com") as { state: string }
      ).state,
    ).balances.essentials,
    2_900_000,
  );
  db.close();
  rmSync(dir, { recursive: true });
});
test("retired provider endpoints are authenticated and never accept a draft", async () => {
  const db = openDb(":memory:");
  const server = await start(db);
  try {
    const routes = ["/api/entries/interpret", "/api/entries/interpret-batch"];
    for (const route of routes)
      assert.equal((await server.request(route, {})).status, 401);
    const owner = await server.request("/api/auth/register", {
      name: "Provider retirement",
      email: "retirement@example.invalid",
      password: "OnlyDisposable123!",
    });
    assert.equal(owner.status, 201);
    const before = (await server.request("/api/state", undefined, owner.cookie))
      .data;
    for (const route of routes) {
      const result = await server.request(
        route,
        { text: "Paid Rp40,000" },
        owner.cookie,
      );
      assert.equal(result.status, 410);
      assert.equal(result.data.error.code, "FEATURE_RETIRED");
    }
    assert.equal(
      (await server.request("/api/ai/status", undefined, owner.cookie)).status,
      410,
    );
    assert.deepEqual(
      (await server.request("/api/state", undefined, owner.cookie)).data,
      before,
    );
  } finally {
    await server.close();
    db.close();
  }
});
