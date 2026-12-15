import { formatMoney, interpolate, type Locale } from "./locale.ts";
import idFinance from "./locales/id/finance.json";
import enFinance from "./locales/en/finance.json";
export function financialText(
  key: keyof typeof idFinance,
  locale: Locale = "id-ID",
) {
  return (locale === "en-US" ? enFinance : idFinance)[key];
}
export const MAX_MONEY = 1_000_000_000_000;
export const suggestFunding = (category: string) =>
  [
    "food",
    "rent",
    "transport",
    "utilities",
    "education",
    "debt",
    "family",
    "essentials",
  ].includes(category)
    ? "essentials"
    : category === "medical"
      ? "emergency"
      : "flexible";
export type Profile = {
  name: string;
  incomeType: "irregular" | "monthly";
  monthlyEssentials: number;
  emergencyMonths: number;
  horizonDays: number;
};
export type Goal = {
  id: string;
  name: string;
  target: number;
  saved: number;
  deadline: string;
  priority: number;
  description?: string;
  status?: "active" | "completed" | "archived" | "deleted";
};
export type Balances = {
  essentials: number;
  emergency: number;
  flexible: number;
  unallocated?: number;
};
export type Snapshot = {
  profile: Profile;
  balances: Balances;
  goals: Goal[];
  uncovered?: number;
};
export type Allocation = {
  essentials: number;
  emergency: number;
  flexible: number;
  goals: { id: string; name: string; amount: number }[];
  essentialNeed: number;
  shortfall: number;
  emergencyTarget: number;
  starterTarget: number;
  days: number;
  total: number;
  unallocated?: number;
  covered?: number;
};
export function spendingRoom(
  flexible: number,
  essentialShortfall: number,
  uncovered = 0,
) {
  return Math.max(0, flexible - essentialShortfall - uncovered);
}
export function goalFundingPace(
  goal: Pick<Goal, "target" | "saved" | "deadline">,
  asOf: string,
  last?: { days: number; amount: number },
) {
  const remainingMonths =
    (Date.parse(goal.deadline) - Date.parse(asOf)) / (30 * 86_400_000);
  return {
    needed:
      remainingMonths >= 0 && goal.saved < goal.target
        ? Math.ceil((goal.target - goal.saved) / Math.max(1, remainingMonths))
        : null,
    planned: last ? Math.floor((last.amount / last.days) * 30) : null,
  };
}
export const rupiah = (n: number) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(n);
export function money(n: number) {
  if (!Number.isSafeInteger(n) || n < 0 || n > MAX_MONEY)
    throw new Error("Nominal rupiah tidak valid.");
  return n;
}
export function allocate(
  state: Snapshot,
  income: number,
  days: number,
  options?: {
    essentialNeed?: number;
    emergencyPercent?: number;
    goalPercent?: number;
  },
): Allocation {
  money(income);
  money(state.profile.monthlyEssentials);
  Object.values(state.balances).forEach(money);
  if (!Number.isInteger(days) || days < 1 || days > 365)
    throw new Error("Jangka waktu harus 1–365 hari.");
  const { monthlyEssentials, emergencyMonths } = state.profile;
  if (
    !Number.isInteger(emergencyMonths) ||
    emergencyMonths < 1 ||
    emergencyMonths > 12
  )
    throw new Error("Target dana darurat tidak valid.");
  const essentialNeed =
    options?.essentialNeed ??
    Math.max(
      0,
      Math.ceil((monthlyEssentials * days) / 30) - state.balances.essentials,
    );
  if (!Number.isSafeInteger(essentialNeed) || essentialNeed < 0)
    throw new Error("INVALID_REQUIREMENTS");
  const emergencyPercent = options?.emergencyPercent ?? 40,
    goalPercent = options?.goalPercent ?? 70;
  if (
    !Number.isInteger(emergencyPercent) ||
    !Number.isInteger(goalPercent) ||
    emergencyPercent < 0 ||
    emergencyPercent > 100 ||
    goalPercent < 0 ||
    goalPercent > 100
  )
    throw new Error("INVALID_PREFERENCES");
  let remaining = income;
  const essentials = Math.min(remaining, essentialNeed);
  remaining -= essentials;
  const emergencyTarget = monthlyEssentials * emergencyMonths;
  const starterTarget = monthlyEssentials;
  const emergencyGap = Math.max(0, emergencyTarget - state.balances.emergency);
  const starterGap = Math.max(0, starterTarget - state.balances.emergency);
  // A first month's buffer precedes goals. After it, 40% of surplus grows the full reserve.
  const emergency = Math.min(
    remaining,
    emergencyGap,
    Math.max(
      Math.min(starterGap, remaining),
      Math.floor((remaining * emergencyPercent) / 100),
    ),
  );
  remaining -= emergency;
  const goalBudget = Math.floor((remaining * goalPercent) / 100);
  let goalRemaining = goalBudget;
  const goals = [...state.goals]
    .filter((g) => !g.status || g.status === "active")
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        (a.deadline || "9999").localeCompare(b.deadline || "9999") ||
        a.id.localeCompare(b.id),
    )
    .map((g) => {
      money(g.target);
      money(g.saved);
      const amount = Math.min(goalRemaining, Math.max(0, g.target - g.saved));
      goalRemaining -= amount;
      return { id: g.id, name: g.name, amount };
    });
  const allocatedToGoals = goals.reduce((sum, g) => sum + g.amount, 0);
  const flexible = remaining - allocatedToGoals;
  return {
    essentials,
    emergency,
    flexible,
    goals,
    essentialNeed,
    shortfall: essentialNeed - essentials,
    emergencyTarget,
    starterTarget,
    days,
    total: income,
  };
}
export function explain(plan: Allocation, locale: Locale = "id-ID"): string {
  return interpolate(
    financialText(plan.shortfall > 0 ? "shortfall" : "allocated", locale),
    {
      days: plan.days,
      shortfall: formatMoney(plan.shortfall, locale),
      essentials: formatMoney(plan.essentials, locale),
      emergency: formatMoney(plan.emergency, locale),
      goals: formatMoney(
        plan.goals.reduce((sum, g) => sum + g.amount, 0),
        locale,
      ),
      flexible: formatMoney(plan.flexible, locale),
    },
  );
}
