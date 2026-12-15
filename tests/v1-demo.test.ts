import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import express from "express";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import { installDemo } from "../server/demo.ts";
import { financialPeriod } from "../server/copilot/financial-query.ts";
import { copilotDisclosureVersion } from "../shared/copilot.ts";

test("structured periods resolve Jakarta-relative weeks and complete months", () => {
  assert.deepEqual(financialPeriod("last week", "2026-01-01"), {
    start: "2025-12-22",
    end: "2025-12-28",
  });
  assert.deepEqual(financialPeriod("past three months", "2026-01-01"), {
    start: "2025-10-01",
    end: "2025-12-31",
  });
  assert.deepEqual(financialPeriod("bulan November", "2026-01-01"), {
    start: "2025-11-01",
    end: "2025-11-30",
  });
  assert.equal(financialPeriod("2026-02-29", "2026-12-01"), undefined);
  assert.equal(
    financialPeriod("2026-03-01 to 2026-02-28", "2026-12-01"),
    undefined,
  );
});

test("demo workspaces isolate writes, supported follow-ups, sessions and reset", async () => {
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
  async function request(
    path: string,
    cookie = "",
    body?: unknown,
    origin = base,
  ) {
    const res = await fetch(base + "/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Cookie: cookie,
        Origin: origin,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json();
    const setCookies = res.headers.getSetCookie();
    return {
      ...json,
      status: res.status,
      setCookies,
      cache: res.headers.get("cache-control"),
    } as {
      status: number;
      data: any;
      error: any;
      setCookies: string[];
      cache: string | null;
    };
  }
  async function start(cookie = "") {
    const response = await request("/demo/start", cookie, { locale: "en-US" });
    assert.equal(response.status, 201);
    const token = response.setCookies.find((value) =>
      value.startsWith("fincheck_demo="),
    );
    assert.ok(token);
    assert.match(token, /HttpOnly/i);
    return token.split(";")[0];
  }
  function ask(cookie: string, question: string, personalContext = true) {
    return request("/copilot/answer", cookie, {
      question,
      locale: "en-US",
      consent: { personalContext, disclosureVersion: copilotDisclosureVersion },
    });
  }
  try {
    assert.equal(
      (
        await request(
          "/demo/start",
          "",
          { locale: "en-US" },
          "https://other.invalid",
        )
      ).status,
      403,
    );
    assert.equal(
      (await request("/auth/register", "", {})).error.code,
      "REGISTRATION_CLOSED",
    );
    const one = await start();
    const two = await start();
    const initial = (await request("/state", one)).data;
    assert.equal(initial.demo, true);
    assert.notEqual(
      initial.accountId,
      (await request("/state", two)).data.accountId,
    );
    assert.equal((await request("/state")).status, 401);
    assert.equal((await request("/auth/register", one, {})).status, 403);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM users").get()?.n, 0);
    const result = await request("/movements", one, {
      amount: 40000,
      envelope: "flexible",
      note: "Only in first demo",
      category: "food",
      revision: initial.revision,
      commandId: crypto.randomUUID(),
      adaptive: true,
      acceptUncovered: true,
    });
    assert.equal(result.status, 200, JSON.stringify(result));
    const current = await ask(one, "How much did I spend on food this month?");
    assert.equal(current.cache, "no-store");
    assert.equal(current.data.result.metrics[0].value, 40000);
    const previous = await ask(one, "What about last month?");
    assert.equal(previous.data.result.metrics[0].value, 300000);
    const transit = await ask(one, "And transportation?");
    assert.equal(transit.data.result.metrics[0].value, 150000);
    assert.deepEqual(
      (await ask(one, "What about this month?", false)).data.unknowns,
      ["personalOff"],
    );
    assert.equal(
      (await ask(two, "What about last month?")).data.result,
      undefined,
    );
    assert.ok(
      (
        await ask(two, "Berapa pengeluaran makan saya bulan ini?")
      ).data.unknowns.includes("emptyRange"),
    );
    assert.equal((await request("/insights", two)).data[0].kind, "cardDue");
    assert.equal(
      (await ask(two, "What is deposit insurance?", false)).data.sources[0].id,
      "lps-3t-overview",
    );
    const newGoal = await request("/goals", one, {
      name: "Travel",
      target: 750000,
      deadline: "",
      priority: 2,
      commandId: crypto.randomUUID(),
    });
    assert.equal(newGoal.status, 201);
    assert.match(
      (await ask(one, "How is my goal Laptop progressing?")).data.fragments[0]
        .text,
      /Laptop/,
    );
    assert.match(
      (await ask(one, "What about my other goal?")).data.fragments[0].text,
      /Travel/,
    );
    const comparison = await ask(
      one,
      "Average recorded income for the last three months?",
    );
    assert.ok(comparison.data.unknowns.includes("incomeHistoryNeeded"));
    const reset = await start(one);
    assert.equal((await request("/state", one)).status, 401);
    assert.equal((await request("/state", reset)).data.revision, 0);
    assert.equal((await request("/auth/logout", reset, {})).status, 200);
    assert.equal((await request("/state", reset)).status, 401);
    assert.equal((await request("/state", two)).status, 200);
  } finally {
    await new Promise<void>((resolve) => listener.close(() => resolve()));
    demo.close();
    db.close();
  }
});
