import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb } from "../server/db.ts";
import { createApp } from "../server/app.ts";
import { period, today } from "../shared/dates.ts";
import { isNextStepQuestion, productAnswer } from "../server/product-help.ts";

test("product help names real pages and leaves unknown how-to questions unanswered", () => {
  assert.match(productAnswer("How do I open Learn?", "en-US") ?? "", /\/learn/);
  assert.match(productAnswer("Di mana tagihan?", "id-ID") ?? "", /\/bills/);
  assert.match(
    productAnswer("Where is analytics?", "en-US") ?? "",
    /\/analytics/,
  );
  assert.equal(productAnswer("How do I wire my bank?", "en-US"), null);
  assert.equal(isNextStepQuestion("What should I do next?"), true);
  assert.equal(isNextStepQuestion("How do I open Learn?"), false);
});

test("a next-step question uses the Learn suggestion and does not call a provider or move money", async () => {
  const db = openDb(":memory:"),
    app = createApp(db, {
      publicOrigin: "http://127.0.0.1",
    }).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => app.on("listening", resolve));
  const base = `http://127.0.0.1:${(app.address() as { port: number }).port}/api`;
  let cookie = "";
  async function request(path: string, body?: unknown, locale = "en-US") {
    const response = await fetch(base + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookie,
        "x-fincheck-locale": locale,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.headers.get("set-cookie"))
      cookie = response.headers.get("set-cookie")!.split(";")[0];
    return { status: response.status, ...(await response.json()) };
  }
  try {
    await request("/auth/register", {
      email: "guide@example.com",
      name: "Guide",
      password: "LongPassword123",
    });
    const before = (await request("/state")).data;
    const next = (
      await request("/copilot", {
        question: "What should I do next?",
        consent: true,
        locale: "en-US",
      })
    ).data;
    assert.equal(next.mode, "local");
    assert.equal(next.noticeKey, "suggestionNotice");
    assert.match(next.answer, /Make Rp3 million last the month/);
    assert.match(next.answer, /labeled example/);
    assert.deepEqual(
      next.links.map((link: { href: string }) => link.href),
      [
        "/learn/course/last-the-month",
        "/transactions/new?type=income&from=/assistant",
      ],
    );
    assert.equal((await request("/state")).data.revision, before.revision);
    let month = today().slice(0, 7);
    for (let i = 0; i < 3; i++) month = period(month).previous;
    const user = db
      .prepare("SELECT id FROM users WHERE email=?")
      .get("guide@example.com") as { id: string };
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO transactions (id,user_id,event_id,kind,amount,description,category,transaction_date,created_at,updated_at,estimated_date,voided,version,deltas,plan,bill_instance_id,reservation_used)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      "short-expense",
      user.id,
      "short-expense",
      "expense",
      100_000,
      "Over",
      "other",
      `${month}-02`,
      now,
      now,
      0,
      0,
      1,
      "{}",
      null,
      null,
      0,
    );
    const tight = (
      await request("/copilot", {
        question: "Why is this month tight?",
        consent: true,
        locale: "en-US",
      })
    ).data;
    assert.equal(tight.noticeKey, "suggestionNotice");
    assert.match(tight.answer, /spent more than it received/);
    assert.match(tight.answer, new RegExp(month));
    assert.equal((await request("/state")).data.revision, before.revision);
  } finally {
    await new Promise<void>((resolve) => app.close(() => resolve()));
    db.close();
  }
});
