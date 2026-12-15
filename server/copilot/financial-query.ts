import { addDays, period, validDate } from "../../shared/dates.ts";
import { hasMonthReference, questionPeriod } from "./intent.ts";

const categories = {
  food: /\b(food|groceries|makan|makanan|jajan)\b/i,
  transport: /\b(transport(?:ation|asi)?|commuting|ojek)\b/i,
  rent: /\b(rent|housing|kos|sewa)\b/i,
  shopping: /\b(shopping|belanja)\b/i,
  utilities: /\b(utilities|electricity|listrik|internet)\b/i,
  entertainment: /\b(entertainment|hiburan)\b/i,
  family: /\b(family|keluarga)\b/i,
  education: /\b(tuition|education|pendidikan)\b/i,
  debt: /\b(debt|utang|hutang)\b/i,
  medical: /\b(medical|obat|kesehatan)\b/i,
  subscription: /\b(subscriptions?|langganan)\b/i,
};

export type FinancialQuery = {
  intent: "spending" | "incomeHistory" | "cashflow";
  category?: keyof typeof categories;
  range?: { start: string; end: string };
  comparison?: { start: string; end: string };
  compare: boolean;
  incomeBreakdown?: boolean;
  incomeAverage?: boolean;
};
export type AssistantContext =
  FinancialQuery | { intent: "goals"; goalId: string };

export function financialPeriod(
  question: string,
  asOf: string,
  supplied?: string,
) {
  const dates = question.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  if (dates.length) {
    if (
      dates.length > 2 ||
      dates.some((date) => !validDate(date) || date > asOf)
    )
      return;
    const start = dates[0]!;
    const end = dates[1] ?? start;
    return start <= end ? { start, end } : undefined;
  }
  if (/\b(today|hari ini)\b/i.test(question)) return { start: asOf, end: asOf };
  if (/\b(yesterday|kemarin)\b/i.test(question)) {
    const date = addDays(asOf, -1);
    return { start: date, end: date };
  }
  const week = /\b(this week|last week|minggu ini|minggu lalu)\b/i.exec(
    question,
  )?.[0];
  if (week) {
    const weekday = new Date(asOf + "T00:00:00Z").getUTCDay();
    const monday = addDays(asOf, -((weekday + 6) % 7));
    return /last|lalu/i.test(week)
      ? { start: addDays(monday, -7), end: addDays(monday, -1) }
      : { start: monday, end: asOf };
  }
  const month = asOf.slice(0, 7);
  const year = asOf.slice(0, 4);
  if (
    /\b((?:last|past) (?:3|three) months|(?:3|tiga) bulan terakhir)\b/i.test(
      question,
    )
  ) {
    const last = period(month).previous;
    return {
      start: period(period(last).previous).previous + "-01",
      end: period(last).end,
    };
  }
  const specificYear = /\b(?:in|tahun|during) ((?:19|20)\d\d|2100)\b/i.exec(
    question,
  )?.[1];
  const selectedYear = /\b(this year|tahun ini)\b/i.test(question)
    ? year
    : /\b(last year|tahun lalu)\b/i.test(question)
      ? String(Number(year) - 1)
      : specificYear;
  if (selectedYear)
    return selectedYear <= year
      ? {
          start: selectedYear + "-01-01",
          end: selectedYear === year ? asOf : selectedYear + "-12-31",
        }
      : undefined;
  const names =
    "january|february|march|april|may|june|july|august|september|october|november|december|januari|februari|maret|mei|juni|juli|agustus|oktober|desember";
  const name = new RegExp(`\\b(?:in|bulan) (${names})\\b(?!\\s+\\d)`, "i").exec(
    question,
  )?.[1];
  if (!supplied && !name && !hasMonthReference(question)) return;
  const selectedMonth = name
    ? (questionPeriod(name + " " + year, asOf) ??
      questionPeriod(name + " " + (Number(year) - 1), asOf))
    : questionPeriod(question, asOf, supplied);
  if (!selectedMonth) return;
  const { start, end } = period(selectedMonth);
  return { start, end: end < asOf ? end : asOf };
}

export function parseFinancialQuery(
  question: string,
  asOf: string,
  supplied?: string,
  previous?: FinancialQuery,
  selectedRange?: FinancialQuery["range"],
): FinancialQuery | undefined {
  const matches = Object.entries(categories)
    .filter(([, cue]) => cue.test(question))
    .map(([category]) => category as keyof typeof categories);
  // Groceries may be phrased as "belanja makanan".
  const named = matches.includes("food")
    ? matches.filter((key) => key !== "shopping")
    : matches;
  const category = named.length === 1 ? named[0] : undefined;
  const range = selectedRange
    ? selectedRange.start <= selectedRange.end && selectedRange.end <= asOf
      ? selectedRange
      : undefined
    : financialPeriod(question, asOf, supplied);
  if (
    previous &&
    /^(?:what about|how about|and |kalau |bagaimana dengan|dan |bandingkan dengan|compare with)/i.test(
      question.trim(),
    )
  ) {
    if (!range && !category) return;
    if (/^(?:bandingkan|compare)/i.test(question) && range)
      return { ...previous, compare: true, comparison: range };
    return {
      ...previous,
      ...(range ? { range } : {}),
      ...(category ? { category, intent: "spending" as const } : {}),
      compare: false,
      comparison: undefined,
    };
  }
  if (named.length > 1) return;
  if (
    /\b(?:spend more than (?:i |we )?(?:earned|made)|pengeluaran lebih besar dari pemasukan)\b/i.test(
      question,
    ) &&
    range
  )
    return { intent: "cashflow", range, compare: false };
  if (
    (/\b(?:spend|spent|spending|expenses?|pengeluaran|habis|belanja|keluar)\b/i.test(
      question,
    ) ||
      (category &&
        /\b(?:berapa biaya|what went to|how much for)\b/i.test(question))) &&
    (category || range)
  )
    return {
      intent: "spending",
      category,
      range,
      compare: /\b(compare|vs|bandingkan)\b/i.test(question),
    };
  if (
    /\b(?:income|earn|earned|pemasukan|pendapatan|penghasilan|gaji)\b/i.test(
      question,
    ) &&
    range
  )
    return {
      intent: "incomeHistory",
      range,
      compare: /\b(compare|vs|bandingkan)\b/i.test(question),
      incomeBreakdown:
        /\b(by category|by source|sources|per kategori|sumber)\b/i.test(
          question,
        ),
      incomeAverage: /\b(average|rata rata|rata-rata)\b/i.test(question),
    };
  if (/\b(?:cash flow|arus kas)\b/i.test(question) && range)
    return {
      intent: "cashflow",
      range,
      compare: /\b(compare|vs|bandingkan)\b/i.test(question),
    };
}
