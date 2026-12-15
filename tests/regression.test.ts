import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
async function start(config: Parameters<typeof createApp>[1] = {}) {
  const db = openDb(":memory:");
  const server = createApp(db, config).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.on("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  async function request(
    path: string,
    body?: unknown,
    cookie = "",
    locale = "id-ID",
  ) {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "X-FinCheck-Locale": locale,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    assert.match(
      response.headers.get("content-type") ?? "",
      /application\/json/,
    );
    const envelope = (await response.json()) as any;
    assert.equal(typeof envelope.success, "boolean");
    return {
      status: response.status,
      data: envelope.success ? envelope.data : envelope,
      cookie: response.headers.get("set-cookie")?.split(";")[0] ?? "",
    };
  }
  return {
    db,
    base,
    request,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      db.close();
    },
  };
}
test("locale preferences, simulations and goal updates preserve financial data and existing session identifiers", async () => {
  const app = await start();
  try {
    const a = await app.request("/api/auth/register", {
      name: "Ayu",
      email: "locale@example.com",
      password: "LongPassword123",
      locale: "en-US",
    });
    const cookie = a.cookie;
    assert.ok(cookie.startsWith("ruang_session="));
    assert.equal(
      (await app.request("/api/state", undefined, cookie)).data.locale,
      "en-US",
    );
    await app.request(
      "/api/profile",
      {
        profile: {
          name: "Ayu",
          incomeType: "monthly",
          monthlyEssentials: 3_000_000,
          emergencyMonths: 3,
          horizonDays: 30,
        },
        initialEmergency: 1_000_000,
        revision: 0,
        commandId: randomUUID(),
      },
      cookie,
    );
    const before = (await app.request("/api/state", undefined, cookie)).data;
    await app.request("/api/preferences", { locale: "id-ID" }, cookie);
    const after = (await app.request("/api/state", undefined, cookie)).data;
    assert.equal(after.locale, "id-ID");
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.balances, before.balances);
    assert.deepEqual(after.events, before.events);
    const input = { amount: 5_000_000, days: 30, monthlyEssentials: 2_000_000 };
    const id = await app.request("/api/simulations", input, cookie, "id-ID"),
      en = await app.request("/api/simulations", input, cookie, "en-US");
    assert.equal(id.data.readOnly, true);
    assert.deepEqual(id.data.plan, en.data.plan);
    assert.notEqual(id.data.explanation, en.data.explanation);
    assert.equal(
      (await app.request("/api/state", undefined, cookie)).data.revision,
      before.revision,
    );
    const goal = (
      await app.request(
        "/api/goals",
        {
          name: "Laptop",
          target: 5_000_000,
          deadline: "2099-12-31",
          priority: 1,
          commandId: randomUUID(),
        },
        cookie,
      )
    ).data.payload;
    const s = (await app.request("/api/state", undefined, cookie)).data;
    const update = {
      id: goal.id,
      name: "Work laptop",
      target: 6_000_000,
      deadline: "2099-12-31",
      priority: 2,
      revision: s.revision,
      commandId: randomUUID(),
    };
    assert.equal(
      (await app.request("/api/goals/update", update, cookie)).status,
      200,
    );
    const updated = (await app.request("/api/state", undefined, cookie)).data;
    assert.equal(updated.goals[0].target, 6_000_000);
    assert.deepEqual(updated.balances, s.balances);
    assert.equal(
      (
        await app.request(
          "/api/goals/update",
          { ...update, commandId: randomUUID() },
          cookie,
        )
      ).status,
      409,
    );
    const denied = await app.request(
      "/api/copilot",
      { question: "Why?", consent: false },
      cookie,
      "en-US",
    );
    assert.equal(denied.data.error.code, "PERSONAL_CONTEXT_REQUIRED");
    assert.match(
      denied.data.error.message,
      /Allow access to your account records/,
    );
    const fallback = await app.request(
      "/api/copilot",
      { question: "What should I do?", consent: true, locale: "en-US" },
      cookie,
    );
    assert.equal(fallback.data.mode, "local");
    assert.equal(fallback.data.noticeKey, "suggestionNotice");
    assert.match(fallback.data.answer, /Make Rp3 million last the month/);
    assert.ok(
      fallback.data.links.some(
        (link: { href: string }) =>
          link.href === "/learn/course/last-the-month",
      ),
    );
    const unavailable = await app.request(
      "/api/entries/interpret",
      { text: "Dapat 5 juta", consent: true },
      cookie,
    );
    assert.equal(unavailable.status, 410);
    assert.equal(unavailable.data.error.code, "FEATURE_RETIRED");
    const missing = await app.request(
      "/api/missing",
      undefined,
      cookie,
      "en-US",
    );
    assert.equal(missing.status, 404);
    assert.equal(missing.data.error.code, "NOT_FOUND");
    const preview = (
      await app.request(
        "/api/income/preview",
        { amount: 50_000_000, days: 30, source: "Funding test" },
        cookie,
      )
    ).data;
    await app.request(
      "/api/income/confirm",
      {
        amount: 50_000_000,
        days: 30,
        source: "Funding test",
        revision: preview.revision,
        commandId: randomUUID(),
      },
      cookie,
    );
    const funded = (await app.request("/api/state", undefined, cookie)).data;
    const below = await app.request(
      "/api/goals/update",
      {
        ...update,
        target: funded.goals[0].saved - 1,
        revision: funded.revision,
        commandId: randomUUID(),
      },
      cookie,
    );
    assert.equal(below.status, 400);
    assert.equal(below.data.error.code, "GOAL_BELOW_SAVED");
    assert.deepEqual(
      (await app.request("/api/state", undefined, cookie)).data,
      funded,
      "rejected goal edit is atomic",
    );
  } finally {
    await app.close();
  }
});
test("malformed requests, oversized bodies and unexpected backend exceptions always return safe JSON", async () => {
  const app = await start();
  try {
    const bad = await fetch(app.base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, "INVALID_REQUEST_JSON");
    const large = await fetch(app.base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "a".repeat(25000) }),
    });
    assert.equal(large.status, 413);
    assert.equal((await large.json()).error.code, "PAYLOAD_TOO_LARGE");
    const mime = await fetch(app.base + "/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "x",
    });
    assert.equal(mime.status, 415);
    assert.equal((await mime.json()).error.code, "JSON_REQUIRED");
    app.db.exec("DROP TABLE sessions");
    const crashed = await app.request("/api/state", undefined, "", "en-US");
    assert.equal(crashed.status, 500);
    assert.equal(crashed.data.error.code, "INTERNAL_SERVER_ERROR");
    assert.ok(!JSON.stringify(crashed.data).includes("SQLITE"));
    assert.ok(crashed.data.error.requestId);
  } finally {
    await app.close();
  }
});
test("legacy assistant remains local and leaves account records intact", async () => {
  const app = await start();
  try {
    const user = await app.request("/api/auth/register", {
      name: "Legacy User",
      email: "legacy@example.invalid",
      password: "OnlyDisposable123!",
    });
    assert.equal(user.status, 201);
    const before = (await app.request("/api/state", undefined, user.cookie))
      .data;
    const answer = await app.request(
      "/api/copilot",
      {
        question: "Can I afford a purchase?",
        consent: true,
        locale: "en-US",
      },
      user.cookie,
    );
    assert.equal(answer.status, 200);
    assert.equal(answer.data.mode, "local");
    assert.deepEqual(
      (await app.request("/api/state", undefined, user.cookie)).data,
      before,
    );
  } finally {
    await app.close();
  }
});
