import { test } from "node:test";
import assert from "node:assert/strict";
import id from "../shared/locales/id/course.json";
import en from "../shared/locales/en/course.json";
import {
  COURSE_STEPS,
  courseSandbox,
  learningSuggestions,
  ownFigureSandbox,
  septemberExample,
} from "../shared/course.ts";
import { ALLOWANCE, studentHistory } from "../scripts/student-history.ts";

test("the September example matches the labeled student history and does not post", () => {
  const month = studentHistory().find((item) => item.month === "2026-09");
  assert.ok(month);
  assert.equal(septemberExample.income, ALLOWANCE);
  assert.equal(septemberExample.expenses, month.target);
  assert.equal(septemberExample.income - septemberExample.expenses, -180_000);
  const repeat = month.expenses
    .filter((item) => item.envelope === "essentials")
    .reduce((sum, item) => sum + item.amount, 0);
  const occasional = month.expenses
    .filter((item) => item.envelope === "flexible")
    .reduce((sum, item) => sum + item.amount, 0);
  assert.equal(
    septemberExample.repeat.reduce((sum, item) => sum + item.amount, 0),
    repeat,
  );
  assert.equal(
    septemberExample.occasional.reduce((sum, item) => sum + item.amount, 0),
    occasional,
  );
  assert.equal(
    month.expenses.find(
      (item) => item.note === "Tiket acara kampus dan makan bersama",
    )?.amount,
    254_000,
  );
  const skipped = courseSandbox("skip-event");
  assert.equal(skipped.posted, false);
  assert.equal(skipped.uncovered, 0);
  assert.equal(skipped.surplus, 74_000);
  assert.ok(skipped.nextIfRepeatOnly > 0);
  const meals = courseSandbox("cut-meals");
  assert.equal(meals.uncovered, 0);
  assert.equal(meals.nextIfPatternReturns, 0);
  const waiting = courseSandbox("wait");
  assert.equal(waiting.uncovered, 180_000);
  assert.equal(waiting.nextIfPatternReturns, -180_000);
  assert.throws(() =>
    ownFigureSandbox({ income: 1, expenses: 1, cut: 2, repeats: false }),
  );
});

test("course copy stays in parity and suggestions exclude completed work", () => {
  assert.deepEqual(Object.keys(id), Object.keys(en));
  assert.deepEqual(Object.keys(id.steps), [...COURSE_STEPS]);
  assert.deepEqual(Object.keys(id.groups), Object.keys(en.groups));
  const start = learningSuggestions({
    completedLessons: [],
    completedCourses: [],
    recentShortfall: false,
    unfundedBills: 0,
    emergency: 0,
    monthlyEssentials: 0,
    irregular: true,
    hasHistory: false,
  });
  assert.equal(start[0].id, "last-the-month");
  assert.equal(start[0].reason, "start");
  assert.equal(start[0].review, false);
  const demo = learningSuggestions({
    completedLessons: ["needs"],
    completedCourses: [],
    recentShortfall: true,
    unfundedBills: 0,
    emergency: 500_000,
    monthlyEssentials: 2_000_000,
    irregular: true,
    hasHistory: true,
  });
  assert.equal(demo[0].reason, "recent-shortfall");
  assert.equal(
    demo.some((item) => item.id === "needs"),
    false,
  );
  const done = learningSuggestions({
    completedLessons: ["needs", "bills", "buffer", "irregular"],
    completedCourses: ["last-the-month"],
    recentShortfall: true,
    unfundedBills: 1,
    emergency: 0,
    monthlyEssentials: 1,
    irregular: true,
    hasHistory: true,
  });
  assert.equal(done.length, 1);
  assert.equal(done[0].review, true);
  assert.equal(done[0].id, "last-the-month");
});
