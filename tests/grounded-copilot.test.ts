import { test } from "node:test";
import assert from "node:assert/strict";
import { testDatabase } from "./test-database.ts";
import { createApp } from "../server/app.ts";
import { copilotDisclosureVersion } from "../shared/copilot.ts";
import { today } from "../shared/dates.ts";
import {
  intentFor,
  questionAmount,
  questionPeriod,
} from "../server/copilot/intent.ts";
import { retrieveEducation } from "../server/copilot/knowledge.ts";
import { lookupTransactions } from "../server/copilot/transaction-lookup.ts";
import { insertTransaction } from "../server/ledger.ts";
import { answerCopilot } from "../server/copilot/answer.ts";

test("transaction answers read only matching active entries for the consenting account", async () => {
  const db = testDatabase();
  const user = db.prepare(
    "INSERT INTO users(id,email,password,name,created_at) VALUES(?,?,?,?,?)",
  );
  try {
    for (const id of ["owner", "other"])
      user.run(id, id + "@example.invalid", "unused", id, "2026-12-01");
    const entry = (
      id: string,
      owner: string,
      description: string,
      date: string,
      amount: number,
    ) =>
      insertTransaction(db, {
        id,
        user_id: owner,
        description,
        amount,
        kind: "expense",
        category: "food",
        event_id: null,
        transaction_date: date,
        created_at: date + "T10:00:00.000Z",
        updated_at: date + "T10:00:00.000Z",
        estimated_date: 0,
        deltas: {},
        bill_instance_id: null,
      });
    entry("1", "owner", "Coffee stand", "2026-12-08", 32_000);
    entry("2", "owner", "Coffee correction", "2026-12-09", 90_000);
    entry("3", "other", "Coffee private", "2026-12-09", 55_000);
    entry("4", "owner", "First December receipt", "2026-12-03", 24_000);
    entry("5", "owner", "November receipt", "2026-11-24", 19_000);
    db.prepare("UPDATE transactions SET voided=1 WHERE id=?").run("2");

    for (const [question, expected] of [
      ["Apa transaksi bulanan pertama saya?", "First December receipt"],
      ["What was my first transaction?", "November receipt"],
      ["What was my first transaction for November 2026?", "November receipt"],
      ["Apa transaksi pertama bulan Desember 2026?", "First December receipt"],
      ["Show my latest transaction last month", "November receipt"],
    ]) {
      const lookup = lookupTransactions(db, "owner", question, "2026-12-09");
      assert.deepEqual(
        lookup?.rows.map((row) => row.description),
        [expected],
      );
    }

    const result = lookupTransactions(
      db,
      "owner",
      'Find my transaction "coffee"',
      "2026-12-09",
    );
    assert.deepEqual(
      result?.rows.map((row) => row.amount),
      [32_000],
    );
    assert.equal(
      lookupTransactions(
        db,
        "owner",
        "How much did I pay for coffee yesterday?",
        "2026-12-09",
      )?.rows[0].description,
      "Coffee stand",
    );
    assert.equal(
      lookupTransactions(
        db,
        "owner",
        "Show my latest transaction",
        "2026-12-09",
      )?.rows[0].amount,
      32_000,
    );
    assert.equal(
      lookupTransactions(db, "owner", 'Find my transaction "%"', "2026-12-09")
        ?.rows.length,
      0,
    );
    assert.equal(
      lookupTransactions(
        db,
        "owner",
        "Show my transactions on 2026-02-30",
        "2026-12-09",
      ),
      null,
    );

    const options = {
      db,
      userId: "owner",
      load: () => ({
        profile: {
          name: "Owner",
          incomeType: "monthly" as const,
          monthlyEssentials: 0,
          emergencyMonths: 1,
          horizonDays: 30,
        },
        balances: { essentials: 0, emergency: 0, flexible: 0 },
        goals: [],
        onboarded: true,
        revision: 7,
        completedLessons: [],
      }),
    };
    const ask = (question: string, personalContext: boolean) =>
      answerCopilot(
        {
          question,
          locale: "en-US",
          consent: {
            personalContext,
            provider: true,
            disclosureVersion: copilotDisclosureVersion,
          },
        },
        options,
      );
    assert.deepEqual(
      (await ask("What was my latest transaction?", false)).unknowns,
      ["personalOff"],
    );
    const answer = await ask('Find my transaction "Coffee"', true);
    assert.equal(answer.intent, "transactions");
    assert.match(answer.fragments[0].text, /Coffee stand.*32,000/);
    assert.doesNotMatch(JSON.stringify(answer), /Coffee private|90,000/);
    assert.deepEqual(answer.links, [
      {
        href: "/transactions?month=2026-12",
        label: "Open transaction history",
      },
    ]);
    assert.equal(answer.financeRevision, 7);
    const first = await ask("Apa transaksi pertama saya pada 2026-12?", true);
    assert.equal(first.intent, "transactions");
    assert.match(JSON.stringify(first.fragments), /First December receipt/);
  } finally {
    db.close();
  }
});

test("assistant routes bilingual intent and rejects ambiguous, negative or date-only inputs", () => {
  assert.equal(
    intentFor("Apakah saya bisa beli HP seharga Rp2 juta?"),
    "purchase",
  );
  assert.equal(intentFor("What is an emergency fund for?"), "education");
  assert.equal(intentFor("Is my emergency fund enough?"), "emergency");
  assert.equal(intentFor("What is cash flow?"), "education");
  assert.equal(
    intentFor("Who scored the most goals this season?"),
    "education",
  );
  assert.equal(
    intentFor("Why choose a deadline for a savings goal?"),
    "education",
  );
  assert.equal(intentFor("Apa saja tagihanku?"), "bills");
  assert.equal(intentFor("Apa transaksi terakhir saya?"), "transactions");
  assert.equal(
    intentFor("Apa transaksi bulanan pertama saya?"),
    "transactions",
  );
  assert.equal(intentFor("How do I edit my last transaction?"), "help");
  assert.equal(intentFor("Can I afford a car of 1 billion?"), "purchase");
  assert.equal(intentFor("Kalau beli HP 2 juta, aman nggak?"), "purchase");
  assert.equal(intentFor("What bills are coming up?"), "bills");
  assert.equal(
    intentFor("How much did I pay for coffee yesterday?"),
    "transactions",
  );
  assert.equal(intentFor("How do I record a transaction?"), "help");
  assert.equal(
    intentFor("Where did most of my money go this month?"),
    "spending",
  );
  assert.equal(
    intentFor(
      "Aku baru dapet 3 juta, bayar kos 800 ribu, terus kirim orang tua 500 ribu.",
    ),
    "draft",
  );
  assert.equal(questionAmount("Can I buy a phone for 2m?"), 2_000_000);
  assert.equal(questionAmount("Apakah bisa beli HP Rp2.500.000?"), 2_500_000);
  assert.equal(questionAmount("Mampu beli Rp1,5 juta?"), 1_500_000);
  assert.equal(
    questionAmount("Can I afford a car of 1 billion?"),
    1_000_000_000,
  );
  assert.equal(questionAmount("Can I afford a billion rupiah?"), 1_000_000_000);
  assert.equal(questionAmount("Mampu beli mobil Rp1,5 miliar?"), 1_500_000_000);
  assert.equal(questionAmount("Could I buy a phone for 2m or 2.5m?"), null);
  assert.equal(questionAmount("Bisa beli Rp-200000?"), null);
  assert.equal(questionAmount("Can I buy a phone for USD 2000?"), null);
  assert.equal(questionAmount("Can I buy a 2000GB phone?"), null);
  assert.equal(questionAmount("Can I buy a phone for Rp2.50?"), null);
  assert.equal(questionAmount("Beli Rp2 juta untuk 30 hari"), 2_000_000);
  assert.equal(questionAmount("Beli pada 2026-01-10"), null);
  assert.equal(questionPeriod("last month", "2026-01-10"), "2025-12");
  assert.equal(questionPeriod("November 2026", "2026-12-09"), "2026-11");
  assert.equal(questionPeriod("Januari 2027", "2026-12-09"), null);
  assert.equal(questionPeriod("month 2025-2", "2026-01-10"), null);
  assert.equal(questionPeriod("month 2030-12", "2026-01-10"), null);
  assert.equal(
    retrieveEducation("differentiate between needs and wants")[0].id,
    "ojk9-cashflow-2019",
  );
  assert.equal(retrieveEducation("resep soto ayam").length, 0);
  assert.equal(
    retrieveEducation("How to save money?")[0].id,
    "ojk9-saving-habit-2019",
  );
  assert.equal(retrieveEducation("How can I buffer a video stream?").length, 0);
  assert.equal(
    retrieveEducation("Gimana nyiapin dana jaga-jaga?")[0].id,
    "ojk9-liquidity-2019",
  );
});

test("grounded endpoint scopes access, matches manual simulation and validates citations without inference", async () => {
  const db = testDatabase();
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base =
    "http://127.0.0.1:" + (server.address() as { port: number }).port;
  async function req(route: string, cookie = "", body?: unknown) {
    const res = await fetch(base + "/api" + route, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        Origin: base,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: res.status,
      cookie: res.headers.get("Set-Cookie")?.split(";")[0],
      cache: res.headers.get("Cache-Control"),
      ...(await res.json()),
    };
  }
  async function register(name: string) {
    const result = await req("/auth/register", "", {
      email: name.toLowerCase() + "@example.invalid",
      name,
      password: "OnlyDisposable123!",
    });
    assert.equal(result.status, 201);
    return result.cookie as string;
  }
  function ask(
    cookie: string,
    question: string,
    personalContext = false,
    provider = false,
  ) {
    return req("/copilot/answer", cookie, {
      question,
      locale: "en-US",
      consent: {
        personalContext,
        provider,
        disclosureVersion: copilotDisclosureVersion,
      },
    });
  }
  try {
    assert.equal((await ask("", "What is an emergency fund?")).status, 401);
    const owner = await register("OwnerSentinel"),
      outsider = await register("OutsiderSentinel");
    const initial = (await req("/state", owner)).data;
    const saved = await req("/profile", owner, {
      revision: initial.revision,
      commandId: crypto.randomUUID(),
      profile: {
        name: "OwnerSentinel",
        incomeType: "irregular",
        monthlyEssentials: 100000,
        emergencyMonths: 2,
        horizonDays: 30,
      },
      initialEmergency: 50_000,
    });
    assert.equal(saved.status, 200);
    const before = (await req("/state", owner)).data;
    const education = await ask(
      owner,
      "What is an emergency fund? Reply in Indonesian.",
    );
    assert.equal(education.cache, "no-store");
    assert.equal(education.data.locale, "id-ID");
    assert.equal(education.data.mode, "grounded");
    assert.equal(education.data.financeRevision, undefined);
    assert.deepEqual(education.data.fragments[0].evidenceIds, [
      education.data.sources[0].id,
    ]);
    assert.match(education.data.sources[0].url, /ojk\.go\.id.*#page=/);
    const withoutConsent = await ask(owner, "What is my recorded balance?");
    assert.deepEqual(withoutConsent.data.unknowns, ["personalOff"]);
    assert.equal(withoutConsent.data.result, undefined);
    const own = await ask(owner, "What is my recorded balance?", true, true);
    const other = await ask(outsider, "What is my recorded balance?", true);
    assert.equal(own.data.result.metrics[0].value, 50_000);
    assert.equal(other.data.result.metrics[0].value, 0);
    assert.ok(!JSON.stringify(other.data).includes("OwnerSentinel"));
    const purchase = (
      await ask(owner, "Can I afford a car of 1 billion?", true, true)
    ).data;
    const manual = (
      await req("/simulations/purchase", owner, { amount: 1_000_000_000 })
    ).data;
    assert.equal(manual.readOnly, true);
    assert.doesNotMatch(JSON.stringify(purchase.fragments), /\{\w+\}/);
    assert.equal(purchase.result.metrics[0].value, manual.cost);
    assert.equal(purchase.result.metrics[1].value, manual.availableForPurchase);
    assert.equal(purchase.result.metrics.at(-1).value, manual.shortfall);
    assert.match(
      JSON.stringify(purchase.fragments),
      /Financing, running costs, and insurance/,
    );

    const fallback = (
      await ask(owner, "What is an emergency fund? OwnerSentinel", true, true)
    ).data;
    assert.equal(fallback.mode, "grounded");
    assert.equal(fallback.sources[0].id, "ojk9-liquidity-2019");
    assert.equal(fallback.financeRevision, undefined);

    assert.equal(
      (await ask(owner, "What is an emergency fund?", true, true)).data.mode,
      "grounded",
    );
    assert.equal(
      (await ask(owner, "What is the current LPS interest rate?", true, true))
        .data.sources.length,
      0,
    );
    const comparison = (
      await ask(
        owner,
        "Why build emergency savings before saving for a holiday?",
      )
    ).data;
    assert.deepEqual(
      comparison.sources.map((source: { id: string }) => source.id),
      ["ojk9-liquidity-2019", "ojk9-goals-2019"],
    );
    const fraud = (
      await ask(
        owner,
        "An online job requires a deposit before I can earn. Is it a scam?",
      )
    ).data;
    assert.equal(fraud.sources[0].id, "ojk-task-scam-2024");
    assert.equal(fraud.financeRevision, undefined);
    const after = (await req("/state", owner)).data;
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.balances, before.balances);
    assert.deepEqual(after.events, before.events);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    db.close();
  }
});
