import assert from "node:assert/strict";
import { test } from "node:test";
import { studentHistory } from "../scripts/student-history.ts";

test("student demo supplies sixty completed months with plausible daily entries and the requested spending pattern", () => {
  const months = studentHistory();
  assert.equal(months.length, 60);
  assert.equal(months[0].month, "2021-12");
  assert.deepEqual(
    months.slice(-6).map(({ month, target }) => [month, target]),
    [
      ["2026-06", 2_480_000],
      ["2026-07", 2_610_000],
      ["2026-08", 2_390_000],
      ["2026-09", 3_180_000],
      ["2026-10", 2_960_000],
      ["2026-11", 2_520_000],
    ],
  );
  for (const { month, expenses } of months) {
    assert.ok(expenses.length + 1 >= 60 && expenses.length + 1 <= 78, month);
    const monthStart = new Date(`${month}-01T00:00:00Z`);
    const lastDay = new Date(
      Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0),
    ).getUTCDate();
    assert.deepEqual(
      [
        ...new Set(
          expenses.filter((e) => e.category === "food").map((e) => e.day),
        ),
      ],
      Array.from({ length: lastDay }, (_, i) => i + 1),
      month,
    );
    const gojek = expenses.filter((expense) =>
      expense.note.startsWith("Gojek"),
    );
    assert.ok(
      gojek.length >= 16 &&
        gojek.every(
          (expense) => expense.amount >= 12000 && expense.amount <= 15000,
        ),
    );
    assert.equal(expenses.filter((expense) => expense.internet).length, 1);
  }
});
