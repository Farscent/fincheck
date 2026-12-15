import assert from "node:assert/strict";
import { test } from "node:test";
import { matchRoute, nextDestination } from "../src/routes.tsx";

test("routed sign-in returns to valid private paths and ignores unsafe or circular destinations", () => {
  assert.equal(
    nextDestination("/transactions?month=2026-04"),
    "/transactions?month=2026-04",
  );
  assert.equal(nextDestination("/learn/buffer"), "/learn/buffer");
  assert.equal(
    nextDestination("/learn/course/last-the-month/practice"),
    "/learn/course/last-the-month/practice",
  );
  assert.equal(matchRoute("/learn").page, "learn");
  assert.equal(matchRoute("/learn/cashflow").page, "lesson");
  assert.equal(matchRoute("/learn/not-a-lesson").page, "missing");
  assert.equal(matchRoute("/learn/course/last-the-month").page, "course");
  assert.equal(matchRoute("/learn/course/last-the-month/apply").step, "apply");
  assert.equal(matchRoute("/learn/course/other").page, "missing");
  assert.equal(nextDestination("/learn/not-a-lesson"), "/dashboard");
  for (const target of [
    "https://example.invalid",
    "//example.invalid",
    "/\\example.invalid",
    "/recover?token=hidden",
    "/login",
    "/onboarding",
    "/unknown",
  ]) {
    assert.equal(nextDestination(target), "/dashboard");
  }
  assert.equal(matchRoute("/transactions/not-a-record/edit").page, "missing");
});
test("account pages are addressable and only match real account ids", () => {
  const id = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
  assert.equal(matchRoute("/accounts").page, "accounts");
  assert.equal(matchRoute("/accounts/new").page, "newAccount");
  assert.equal(matchRoute("/accounts/transfer").page, "transfer");
  assert.equal(matchRoute("/plan/limits").page, "limits");
  assert.deepEqual(matchRoute(`/accounts/${id}`), {
    page: "accountDetail",
    value: id,
  });
  assert.deepEqual(matchRoute(`/accounts/${id}/edit`), {
    page: "editAccount",
    value: id,
  });
  assert.equal(matchRoute("/accounts/not-an-id").page, "missing");
  assert.equal(
    nextDestination(`/accounts/${id}?month=2026-11`),
    `/accounts/${id}?month=2026-11`,
  );
});
