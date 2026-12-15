import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { MAX_MONEY, spendingRoom, type Snapshot } from "../shared/finance.ts";
import { DomainError } from "./domain.ts";
import { applyDeltas, difference, sum, vector, type Deltas } from "./ledger.ts";
import { planContext, reservedTotal } from "./obligations.ts";

export const allocationAmounts = z.record(
  z.string().regex(/^(essentials|emergency|flexible|goal:[0-9a-f-]{36})$/i),
  z.number().int().min(0).max(MAX_MONEY),
);
export const fundingCategory = z.enum([
  "essentials",
  "flexible",
  "emergency",
  "goal",
  "unallocated",
]);

export function incomeRecommendation(
  db: DatabaseSync,
  userId: string,
  state: Snapshot,
  amount: number,
  days: number,
  date?: string,
) {
  const covered = Math.min(state.uncovered ?? 0, amount);
  const { plan, context } = planContext(
    db,
    userId,
    state,
    amount - covered,
    days,
    date,
  );
  return {
    plan: { ...plan, total: amount, ...(covered ? { covered } : {}) },
    context,
    covered,
  };
}

export function simulateIncome(
  db: DatabaseSync,
  userId: string,
  state: Snapshot,
  input: { amount: number; days: number; monthlyEssentials?: number },
) {
  const scenario = {
    ...state,
    profile: {
      ...state.profile,
      monthlyEssentials:
        input.monthlyEssentials ?? state.profile.monthlyEssentials,
    },
  };
  return incomeRecommendation(db, userId, scenario, input.amount, input.days);
}

export function simulatePurchase(
  db: DatabaseSync,
  userId: string,
  state: Snapshot,
  amount: number,
) {
  const essentialFundingShortfall = planContext(
    db,
    userId,
    state,
    0,
    state.profile.horizonDays,
  ).plan.shortfall;
  const availableForPurchase = spendingRoom(
    state.balances.flexible,
    essentialFundingShortfall,
    state.uncovered,
  );
  return {
    cost: amount,
    availableFlexible: state.balances.flexible,
    availableForPurchase,
    essentialFundingShortfall,
    shortfall: Math.max(0, amount - availableForPurchase),
  };
}

export function expenseFunding(
  db: DatabaseSync,
  userId: string,
  state: Snapshot,
  key: string,
  amount: number,
) {
  const values = vector(state);
  if (
    key.startsWith("goal:") &&
    !state.goals.some(
      (g) =>
        `goal:${g.id}` === key &&
        g.status !== "deleted" &&
        g.status !== "archived",
    )
  )
    throw new DomainError("GOAL_NOT_FOUND", 404);
  const available = Math.max(
    0,
    (values[key] ?? 0) - (key === "essentials" ? reservedTotal(db, userId) : 0),
  );
  const funded = Math.min(amount, available);
  const unallocated =
    key === "unallocated"
      ? 0
      : Math.min(amount - funded, state.balances.unallocated ?? 0);
  const uncovered = amount - funded - unallocated;
  const deltas: Deltas = { [key]: -funded };
  if (unallocated) deltas.unallocated = -unallocated;
  if (uncovered) deltas.uncovered = -uncovered;
  return { deltas, funded, unallocated, uncovered };
}

export function allocationDeltas(
  state: Snapshot,
  amounts: Deltas,
  budget: number,
  additions: boolean,
): Deltas {
  const current = vector(state);
  for (const key of Object.keys(amounts)) {
    if (
      key.startsWith("goal:") &&
      !state.goals.some(
        (g) =>
          `goal:${g.id}` === key &&
          (additions
            ? !g.status || g.status === "active"
            : g.status !== "archived" && g.status !== "deleted"),
      )
    )
      throw new DomainError("GOAL_NOT_FOUND", 404);
  }
  const next = additions
    ? { ...amounts }
    : Object.fromEntries(
        Object.keys(amounts).map((key) => [
          key,
          amounts[key] - (current[key] ?? 0),
        ]),
      );
  const remaining = additions
    ? budget - sum(amounts)
    : (current.unallocated ?? 0) - sum(next);
  if (remaining < 0) throw new DomainError("ALLOCATION_EXCEEDS_FUNDS", 409);
  if (
    !additions &&
    remaining < Math.min(state.uncovered ?? 0, current.unallocated ?? 0)
  )
    throw new DomainError("ALLOCATION_EXCEEDS_FUNDS", 409);
  return {
    ...next,
    unallocated: additions ? remaining : remaining - (current.unallocated ?? 0),
  };
}

export function allocationWarnings(
  db: DatabaseSync,
  userId: string,
  before: Snapshot,
  after: Snapshot,
) {
  const need = (state: Snapshot) =>
    planContext(db, userId, state, 0, state.profile.horizonDays).plan.shortfall;
  return {
    essentials: Math.max(0, need(after) - need(before)),
    emergency: Math.max(
      0,
      before.balances.emergency - after.balances.emergency,
    ),
    goals: before.goals
      .filter(
        (g) =>
          g.saved > (after.goals.find((next) => next.id === g.id)?.saved ?? 0),
      )
      .map((g) => g.name),
  };
}

export function currentAllocation(
  db: DatabaseSync,
  userId: string,
  state: Snapshot,
) {
  const current = vector(state);
  const reserved = reservedTotal(db, userId);
  const baseline = structuredClone(state);
  baseline.balances = { essentials: reserved, emergency: 0, flexible: 0 };
  for (const goal of baseline.goals)
    if (!goal.status || goal.status === "active") goal.saved = 0;
  const available =
    sum(difference(current, vector(baseline))) -
    Math.min(state.uncovered ?? 0, current.unallocated ?? 0);
  const base = {
    essentials: baseline.balances.essentials,
    emergency: 0,
    flexible: 0,
    ...Object.fromEntries(
      baseline.goals
        .filter((g) => g.status !== "archived" && g.status !== "deleted")
        .map((g) => [`goal:${g.id}`, g.saved]),
    ),
  };
  const { context } = planContext(
    db,
    userId,
    state,
    0,
    state.profile.horizonDays,
  );
  // The engine caps each modeled receipt; leave any excess unallocated in the proposal.
  const proposal = planContext(
    db,
    userId,
    baseline,
    Math.min(MAX_MONEY, available),
    state.profile.horizonDays,
  ).plan;
  const recommended = {
    ...base,
    essentials: Math.min(MAX_MONEY, reserved + proposal.essentials),
    emergency: proposal.emergency,
    flexible: proposal.flexible,
    ...Object.fromEntries(
      proposal.goals.map((g) => [`goal:${g.id}`, g.amount]),
    ),
  };
  return {
    current,
    reserved,
    recommended,
    essentialTarget: context.essentialTarget,
    bills: context.bills.slice(0, 3),
  };
}

// Reverse the original credits where they still exist; fall back only to non-protected funds.
// Report any remainder as uncovered, rather than taking unrelated savings or dropping history.
export function reverseIncome(
  db: DatabaseSync,
  userId: string,
  state: Snapshot,
  original: Deltas,
  reduction: number,
) {
  const current = vector(state),
    used: Deltas = {};
  let remaining = reduction;
  const reserved = reservedTotal(db, userId);
  function take(key: string, limit: number) {
    const room =
      key === "uncovered"
        ? limit
        : (current[key] ?? 0) -
          (used[key] ?? 0) -
          (key === "essentials" ? reserved : 0);
    const taken = Math.max(0, Math.min(remaining, room, limit));
    if (taken) used[key] = (used[key] ?? 0) + taken;
    remaining -= taken;
  }
  for (const [key, value] of Object.entries(original).reverse()) {
    if (key === "uncovered") continue; // Use available funds before reviving a shortfall already covered.
    // An archived reserve stays locked even while its original receipt is corrected.
    if (
      key.startsWith("goal:") &&
      state.goals.some((g) => `goal:${g.id}` === key && g.status === "archived")
    )
      continue;
    if (value > 0) take(key, value);
  }
  for (const key of ["unallocated", "flexible", "essentials"])
    take(key, remaining);
  take("uncovered", remaining);
  return Object.fromEntries(Object.entries(used).map(([k, n]) => [k, -n]));
}

export function restoreExpense(state: Snapshot, original: Deltas) {
  const restored: Deltas = {};
  for (const [key, value] of Object.entries(original)) {
    if (value >= 0) continue;
    if (key === "uncovered") {
      const settled = Math.min(state.uncovered ?? 0, -value);
      restored.uncovered = settled;
      restored.unallocated = (restored.unallocated ?? 0) - value - settled;
    } else if (
      key.startsWith("goal:") &&
      state.goals.some((g) => `goal:${g.id}` === key && g.status === "deleted")
    ) {
      restored.unallocated = (restored.unallocated ?? 0) - value;
    } else restored[key] = (restored[key] ?? 0) - value;
  }
  applyDeltas(state, restored);
}
