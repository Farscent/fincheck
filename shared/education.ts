import id from "./locales/id/education-v2.json";
import en from "./locales/en/education-v2.json";
import type { Locale } from "./locale.ts";
import type { Snapshot } from "./finance.ts";

export const ojkPlanningBook = {
  institution: "Otoritas Jasa Keuangan",
  title: "Buku 9 – Perencanaan Keuangan",
  url: "https://sikapiuangmu.ojk.go.id/FrontEnd/LiterasiPerguruanTinggi/assets/pdf/Buku%209%20-%20Perencanaan%20Keuangan.pdf",
  published: "2019",
  accessed: "2026-12-08",
  status: "verified",
} as const;

export const educationDefinitions = [
  {
    id: "cashflow",
    path: "foundations",
    minutes: 5,
    next: "needs",
    sources: ["ojk-book9-cashflow", "wb-capability", "ojk-household"],
  },
  {
    id: "needs",
    path: "foundations",
    minutes: 4,
    next: "buffer",
    sources: ["ojk-book9-needs", "wb-capability", "ojk-household"],
  },
  {
    id: "buffer",
    path: "resilience",
    minutes: 5,
    next: "irregular",
    sources: ["ojk-book9-liquidity", "wb-capability", "ojk-household"],
  },
  {
    id: "irregular",
    path: "resilience",
    minutes: 5,
    next: "bills",
    sources: ["wb-capability", "ojk-household"],
  },
  {
    id: "bills",
    path: "resilience",
    minutes: 5,
    next: "goals",
    sources: ["wb-capability", "ojk-household"],
  },
  {
    id: "goals",
    path: "wealth",
    minutes: 5,
    next: "inflation",
    sources: ["wb-capability", "ojk-household"],
  },
  {
    id: "inflation",
    path: "wealth",
    minutes: 4,
    next: "growth",
    sources: ["bi-inflation"],
  },
  {
    id: "growth",
    path: "wealth",
    minutes: 5,
    next: "debt",
    sources: ["ojk-pocket", "wb-capability"],
  },
  {
    id: "debt",
    path: "decisions",
    minutes: 5,
    next: "safety",
    sources: ["ojk-pocket", "wb-capability"],
  },
  {
    id: "safety",
    path: "decisions",
    minutes: 4,
    next: "cashflow",
    sources: ["ojk-2l"],
  },
] as const;
export const educationSources = [
  {
    ...ojkPlanningBook,
    id: "ojk-book9-cashflow",
    url: ojkPlanningBook.url + "#page=31",
    scope: "Printed pages 31–32, recording and reviewing cash flow.",
  },
  {
    ...ojkPlanningBook,
    id: "ojk-book9-needs",
    url: ojkPlanningBook.url + "#page=19",
    scope: "Printed pages 19–22, needs and wants.",
  },
  {
    ...ojkPlanningBook,
    id: "ojk-book9-liquidity",
    url: ojkPlanningBook.url + "#page=34",
    scope: "Printed pages 34–35, liquidity and emergency reserves.",
  },
  {
    id: "wb-capability",
    institution: "World Bank",
    title: "Financial Capability",
    url: "https://responsiblefinance.worldbank.org/en/responsible-finance/financial-capability",
    published: null,
    accessed: "2026-12-01",
    status: "verified",
    scope:
      "Framework for capability, behavior and socioeconomic constraints; not attribution for FinCheck numerical examples.",
  },
  {
    id: "bi-inflation",
    institution: "Bank Indonesia",
    title: "Inflasi",
    url: "https://www.bi.go.id/id/fungsi-utama/moneter/inflasi/default.aspx",
    published: null,
    accessed: "2026-12-01",
    status: "verified",
    scope:
      "Definition of inflation and purchasing power; illustrative rates are FinCheck assumptions.",
  },
  {
    id: "ojk-2l",
    institution: "OJK / Satgas PASTI",
    title: "Satgas PASTI Blokir 311 Pinjol Ilegal dan Pinpri",
    url: "https://ojk.go.id/id/berita-dan-kegiatan/info-terkini/Pages/Satgas-PASTI-Blokir-311-Pinjol-Ilegal-dan-Pinpri.aspx",
    published: "2024-02-13",
    accessed: "2026-12-01",
    status: "verified",
    scope: "Legal and Logical checks and fraud warning signs.",
  },
  {
    id: "ojk-household",
    institution: "OJK",
    title: "Perencanaan Keuangan Ibu Rumah Tangga",
    url: "https://sikapiuangmu.ojk.go.id/FrontEnd/images/FileDownload/17_Combined%20Buku%20Perencanaan%20IRT.pdf",
    published: null,
    accessed: "2026-12-01",
    status: "pending",
    scope: "Access returned 403; not used as verified evidence.",
  },
  {
    id: "ojk-pocket",
    institution: "OJK",
    title: "Buku Saku OJK",
    url: "https://www.ojk.go.id/Files/box/BukuSakuOJK.pdf",
    published: null,
    accessed: "2026-12-01",
    status: "pending",
    scope: "Document fetch exceeded retrieval size; content not verified.",
  },
] as const;
export function getEducationCatalog(locale: Locale = "id-ID") {
  const resource = locale === "en-US" ? en : id;
  return educationDefinitions.map((d) => ({
    ...d,
    ...resource[d.id],
    questions: resource[d.id].questions.map((q, index) => {
      const shift = index % q.options.length;
      return {
        ...q,
        options: [...q.options.slice(shift), ...q.options.slice(0, shift)],
        id: d.id + "-q" + (index + 1),
        answer: (q.options.length - shift) % q.options.length,
      };
    }),
  }));
}
export function recommendations(
  state: Snapshot,
  context: {
    negativeCashFlow?: boolean;
    unfundedBills?: number;
    completed?: string[];
  } = {},
) {
  const done = new Set(context.completed ?? []);
  const result: string[] = [];
  if (context.negativeCashFlow) result.push("cashflow");
  if (context.unfundedBills) result.push("bills");
  if (
    state.profile.monthlyEssentials > 0 &&
    state.balances.emergency < state.profile.monthlyEssentials
  )
    result.push("buffer");
  if (state.profile.incomeType === "irregular") result.push("irregular");
  if (state.goals.some((g) => g.saved < g.target)) result.push("goals");
  result.push("needs", "safety");
  return [...new Set(result)].filter((id) => !done.has(id));
}
// Illustrative calculations, never account mutations or investment forecasts.
export function educationCalculation(kind: string, a: number, b: number) {
  if (kind === "budget") {
    if (
      !Number.isSafeInteger(a) ||
      a < 0 ||
      a > 1e12 ||
      !Number.isSafeInteger(b) ||
      b < 0 ||
      b > 1e12
    )
      throw new Error("VALIDATION_ERROR");
    return a - b;
  }
  if (
    !Number.isSafeInteger(a) ||
    a < 0 ||
    a > 1e12 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 120
  )
    throw new Error("VALIDATION_ERROR");
  if (kind === "target") return a * b;
  if (kind === "goal") return Math.ceil(a / b);
  if (kind === "inflation") return Math.round(a * (1 + b / 100));
  if (kind === "growth") return Math.round(a * Math.pow(1.05, b));
  throw new Error("VALIDATION_ERROR");
}
