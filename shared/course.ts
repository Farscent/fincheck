import id from "./locales/id/course.json";
import en from "./locales/en/course.json";
import type { Locale } from "./locale.ts";
import { educationDefinitions } from "./education.ts";
import { MAX_MONEY } from "./finance.ts";

export const COURSE_ID = "last-the-month";
export const COURSE_STEPS = [
  "explain",
  "demonstrate",
  "practice",
  "feedback",
  "apply",
] as const;
export type CourseStep = (typeof COURSE_STEPS)[number];
export const PRACTICE_CHOICES = ["skip-event", "cut-meals", "wait"] as const;
export type PracticeChoice = (typeof PRACTICE_CHOICES)[number];
export const SUGGESTION_REASONS = [
  "recent-shortfall",
  "unfunded-bill",
  "low-reserve",
  "irregular-income",
  "start",
  "review",
] as const;
export type SuggestionReason = (typeof SUGGESTION_REASONS)[number];
export type Suggestion = {
  id: string;
  reason: SuggestionReason;
  review: boolean;
};

// Frozen from the labeled Test scenario for September 2026.
// A test checks these totals against scripts/student-history.ts.
export const septemberExample = {
  id: "test-scenario-2026-09",
  month: "2026-09",
  income: 3_000_000,
  expenses: 3_180_000,
  repeat: [
    { id: "meals", amount: 1_439_000 },
    { id: "rides", amount: 423_000 },
    { id: "laundry", amount: 116_000 },
    { id: "internet", amount: 100_000 },
    { id: "staples", amount: 270_000 },
  ],
  occasional: [
    { id: "mall-rides", amount: 54_000 },
    { id: "mall", amount: 365_000 },
    { id: "coffee", amount: 159_000 },
    { id: "event", amount: 254_000 },
  ],
} as const;

const PRACTICE = {
  "skip-event": { cut: 254_000, repeats: false },
  "cut-meals": { cut: 180_000, repeats: true },
  wait: { cut: 0, repeats: false },
} as const;

export type PracticeState = {
  source: "example" | "own";
  choice?: PracticeChoice;
  cut?: number;
  repeats?: boolean;
};

export type SandboxResult = {
  adjustedExpenses: number;
  net: number;
  uncovered: number;
  surplus: number;
  nextIncome: number;
  nextIfRepeatOnly: number;
  nextIfPatternReturns: number;
  posted: false;
};

export function coursePath(step?: CourseStep) {
  const base = `/learn/course/${COURSE_ID}`;
  return step ? `${base}/${step}` : base;
}

export function isCourseStep(value: string | undefined): value is CourseStep {
  return COURSE_STEPS.some((step) => step === value);
}

export function suggestionHref(id: string) {
  if (id === COURSE_ID) return coursePath();
  if (educationDefinitions.some((lesson) => lesson.id === id))
    return `/learn/${id}`;
  return "/learn";
}

export function courseCopy(locale: Locale = "id-ID") {
  return locale === "en-US" ? en : id;
}

function moneyAmount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_MONEY)
    throw new Error("VALIDATION_ERROR");
}

function sum(rows: readonly { amount: number }[]) {
  return rows.reduce((total, row) => total + row.amount, 0);
}

export function courseSandbox(choice: PracticeChoice): SandboxResult {
  const action = PRACTICE[choice];
  const repeat = sum(septemberExample.repeat);
  const adjustedExpenses = septemberExample.expenses - action.cut;
  const net = septemberExample.income - adjustedExpenses;
  const lastingCut = action.repeats ? action.cut : 0;
  const nextIncome = septemberExample.income;
  return {
    adjustedExpenses,
    net,
    uncovered: Math.max(0, -net),
    surplus: Math.max(0, net),
    nextIncome,
    nextIfRepeatOnly: nextIncome - (repeat - lastingCut),
    nextIfPatternReturns: nextIncome - (septemberExample.expenses - action.cut),
    posted: false,
  };
}

export function ownFigureSandbox(input: {
  income: number;
  expenses: number;
  cut: number;
  repeats: boolean;
}): SandboxResult {
  moneyAmount(input.income);
  moneyAmount(input.expenses);
  moneyAmount(input.cut);
  if (input.cut > input.expenses) throw new Error("VALIDATION_ERROR");
  const adjustedExpenses = input.expenses - input.cut;
  const net = input.income - adjustedExpenses;
  const nextExpenses = input.repeats ? adjustedExpenses : input.expenses;
  const nextRoom = input.income - nextExpenses;
  return {
    adjustedExpenses,
    net,
    uncovered: Math.max(0, -net),
    surplus: Math.max(0, net),
    nextIncome: input.income,
    nextIfRepeatOnly: nextRoom,
    nextIfPatternReturns: nextRoom,
    posted: false,
  };
}

export function learningSuggestions(input: {
  completedLessons: string[];
  completedCourses: string[];
  recentShortfall: boolean;
  unfundedBills: number;
  emergency: number;
  monthlyEssentials: number;
  irregular: boolean;
  hasHistory: boolean;
}): Suggestion[] {
  const done = new Set([...input.completedLessons, ...input.completedCourses]);
  const items: Suggestion[] = [];
  const push = (id: string, reason: SuggestionReason) => {
    if (!done.has(id) && !items.some((item) => item.id === id))
      items.push({ id, reason, review: false });
  };
  if (!input.hasHistory) push(COURSE_ID, "start");
  if (input.recentShortfall) push(COURSE_ID, "recent-shortfall");
  if (input.unfundedBills > 0) push("bills", "unfunded-bill");
  if (input.monthlyEssentials > 0 && input.emergency < input.monthlyEssentials)
    push("buffer", "low-reserve");
  if (input.hasHistory && input.irregular)
    push("irregular", "irregular-income");
  if (!done.has(COURSE_ID)) push(COURSE_ID, "start");
  if (items.length) return items;
  return [
    {
      id: done.has(COURSE_ID) ? COURSE_ID : "needs",
      reason: "review",
      review: true,
    },
  ];
}
