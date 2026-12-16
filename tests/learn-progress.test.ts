import { test } from "node:test";
import assert from "node:assert/strict";
import { testDatabase } from "./test-database.ts";
import { createApp } from "../server/app.ts";
import { getEducationCatalog } from "../shared/education.ts";
import { period, today } from "../shared/dates.ts";

test("course progress and a lower retake do not touch money or erase completion", async () => {
  const db = testDatabase(),
    app = createApp(db, { publicOrigin: "http://127.0.0.1" }).listen(
      0,
      "127.0.0.1",
    );
  await new Promise<void>((resolve) => app.on("listening", resolve));
  const base = `http://127.0.0.1:${(app.address() as { port: number }).port}/api`;
  let cookie = "";
  async function request(path: string, body?: unknown, locale = "id-ID") {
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
      email: "course@example.com",
      name: "Course",
      password: "LongPassword123",
    });
    const before = (await request("/state")).data;
    const empty = (await request("/education")).data;
    assert.equal(empty.suggestions[0].id, "last-the-month");
    assert.equal(empty.suggestions[0].reason, "start");
    assert.equal(empty.suggestions[0].review, false);
    assert.equal(empty.ownMonth, null);
    const saved = (
      await request("/education/progress", {
        courseId: "last-the-month",
        step: "explain",
      })
    ).data;
    assert.equal(saved.status, "started");
    assert.equal(saved.currentStep, "explain");
    await request("/preferences", { locale: "en-US" });
    const english = (await request("/education", undefined, "en-US")).data;
    assert.equal(english.progress[0].currentStep, "explain");
    assert.equal(english.progress[0].status, "started");
    const moved = (
      await request("/education/progress", {
        courseId: "last-the-month",
        step: "practice",
        practice: { source: "example", choice: "skip-event" },
      })
    ).data;
    assert.equal(moved.status, "in_progress");
    assert.equal(moved.practice.choice, "skip-event");
    const after = (await request("/state")).data;
    assert.equal(after.revision, before.revision);
    assert.deepEqual(after.balances, before.balances);
    const lesson = getEducationCatalog()[0];
    const correct = Object.fromEntries(
      lesson.questions.map((question) => [question.id, question.answer]),
    );
    assert.equal(
      (
        await request("/education/quiz", {
          lessonId: lesson.id,
          answers: correct,
        })
      ).data.completed,
      true,
    );
    const wrong = Object.fromEntries(
      lesson.questions.map((question) => [
        question.id,
        question.answer === 0 ? 1 : 0,
      ]),
    );
    const retry = (
      await request("/education/quiz", { lessonId: lesson.id, answers: wrong })
    ).data;
    assert.equal(retry.completed, false);
    assert.equal(retry.previouslyCompleted, true);
    assert.equal(retry.score < retry.total, true);
    assert.equal(retry.bestScore, lesson.questions.length);
    const kept = (await request("/education")).data;
    assert.ok(kept.completedLessons.includes(lesson.id));
    assert.equal(kept.results[0].best_score, lesson.questions.length);
    assert.ok(kept.results[0].score < kept.results[0].best_score);
    assert.equal(kept.results[0].completed_at !== null, true);
    assert.equal((await request("/state")).data.revision, before.revision);
    const firstCookie = cookie;
    await request("/auth/register", {
      email: "other-course@example.com",
      name: "Other",
      password: "LongPassword123",
    });
    assert.equal((await request("/education")).data.progress.length, 0);
    cookie = firstCookie;
    assert.equal((await request("/education")).data.progress.length, 1);
    let month = today().slice(0, 7);
    for (let i = 0; i < 3; i++) month = period(month).previous;
    const user = db
      .prepare("SELECT id FROM users WHERE email=?")
      .get("course@example.com") as { id: string };
    const now = new Date().toISOString();
    const insert = db.prepare(
      `INSERT INTO transactions (id,user_id,event_id,kind,amount,description,category,transaction_date,created_at,updated_at,estimated_date,voided,version,deltas,plan,bill_instance_id,reservation_used)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    );
    insert.run(
      "income-short",
      user.id,
      "income-short",
      "income",
      3_000_000,
      "Allowance",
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
    insert.run(
      "expense-short",
      user.id,
      "expense-short",
      "expense",
      3_180_000,
      "September pattern",
      "other",
      `${month}-03`,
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
    const suggested = (await request("/education")).data;
    assert.equal(suggested.suggestions[0].id, "last-the-month");
    assert.equal(suggested.suggestions[0].reason, "recent-shortfall");
    assert.equal(suggested.recentShortfall.month, month);
    assert.equal(suggested.recentShortfall.netCashFlow, -180_000);
    assert.equal(suggested.ownMonth.month, month);
    assert.equal((await request("/state")).data.revision, before.revision);
    const finished = (
      await request("/education/progress", {
        courseId: "last-the-month",
        step: "apply",
        complete: true,
      })
    ).data;
    assert.equal(finished.status, "completed");
    const revisit = (
      await request("/education/progress", {
        courseId: "last-the-month",
        step: "explain",
      })
    ).data;
    assert.equal(revisit.status, "completed");
    assert.equal(revisit.practice.choice, "skip-event");
    assert.ok(revisit.completedAt);
    assert.equal((await request("/state")).data.revision, before.revision);
  } finally {
    await new Promise<void>((resolve) => app.close(() => resolve()));
    db.close();
  }
});
