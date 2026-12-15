import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { createKnowledgeSearch } from "../server/copilot/knowledge-search.ts";
import { parseFinancialQuery } from "../server/copilot/financial-query.ts";
import { questionAmount } from "../server/copilot/intent.ts";

// Release holdout. Preserve misses when revising the ranker; score a fresh set afterwards.
const education = [
  [
    "en",
    "How should I build a financial buffer if my paycheck is unpredictable?",
    "ojk9-variable-income-2019",
  ],
  [
    "en",
    "Which protections apply to deposit insurance at a conventional bank?",
    "lps-3t-overview",
  ],
  [
    "en",
    "Why should I check a digital lender before accepting their offer?",
    "ojk-illegal-lending-safety",
  ],
  [
    "en",
    "Could a BI FAST transfer go through outside branch hours?",
    "bi-fast-overview",
  ],
  [
    "en",
    "How can I spread investments across different kinds of assets?",
    "ojk9-diversification-2019",
  ],
  [
    "en",
    "Should I tell my bank my one-time passcode over a call?",
    "ojk-account-credential-safety",
  ],
  [
    "id",
    "Membedakan uang untuk kebutuhan dan belanja yang bisa ditunda",
    "ojk9-cashflow-2019",
  ],
  [
    "id",
    "Gimana supaya kebiasaan menabung bertahan sampai akhir tahun?",
    "ojk9-saving-habit-2019",
  ],
  [
    "id",
    "Apa risiko kalau semua dana saya masuk satu jenis investasi?",
    "ojk9-diversification-2019",
  ],
  ["id", "Apa yang dicek dalam syarat 3T untuk deposito?", "lps-3t-overview"],
  [
    "id",
    "Ada pesan tawaran pinjaman tanpa jaminan, harus cek apa?",
    "ojk-illegal-lending-safety",
  ],
  ["id", "Sewa naik, apa artinya inflasi?", "bi-inflation-definition"],
  ["en", "What's the release date of the next console?", null],
  ["en", "Can you fix the camera on my phone?", null],
  ["en", "How do I schedule a weekly backup?", null],
  ["en", "Help me train for a 5k run", null],
  ["id", "Apa resep tempe goreng buat makan malam?", null],
  ["id", "Di mana terminal bus antarkota?", null],
  ["id", "Kenapa layar ponsel saya berkedip?", null],
  ["id", "Bagaimana merawat kucing yang baru diadopsi?", null],
] as const;
const releaseEducation = [
  [
    "en",
    "If my client pays irregularly, how do I plan with variable income?",
    "ojk9-variable-income-2019",
  ],
  [
    "en",
    "Could spreading my money across different investments reduce concentration risk?",
    "ojk9-diversification-2019",
  ],
  [
    "en",
    "Someone asked for my banking PIN on a call. What should I do?",
    "ojk-account-credential-safety",
  ],
  [
    "en",
    "Can I use an emergency cash buffer when a household appliance fails?",
    "ojk9-liquidity-2019",
  ],
  [
    "en",
    "What happens to purchasing power when prices increase broadly?",
    "bi-inflation-definition",
  ],
  [
    "en",
    "Could I start saving even on a tight budget?",
    "ojk9-saving-habit-2019",
  ],
  [
    "id",
    "Bagaimana cara membiasakan diri sisihkan sedikit uang tiap gajian?",
    "ojk9-saving-habit-2019",
  ],
  [
    "id",
    "Bagaimana cek legalitas pinjol yang dikirim teman?",
    "ojk-illegal-lending-safety",
  ],
  [
    "id",
    "Kalau pindahkan dana lewat BI-FAST malam hari bisa?",
    "bi-fast-overview",
  ],
  [
    "id",
    "Apa maksud daya beli uang jadi berkurang?",
    "bi-inflation-definition",
  ],
  [
    "id",
    "Apa yang perlu saya cek soal penjaminan simpanan?",
    "lps-3t-overview",
  ],
  [
    "id",
    "Dapat gaji naik turun, bagaimana menentukan kebutuhan pokok?",
    "ojk9-variable-income-2019",
  ],
  ["en", "What's the best time to water an indoor plant?", null],
  ["en", "How do I lower inflation pressure in a tire?", null],
  ["en", "Can you help design a phone case?", null],
  ["en", "When does the next train arrive?", null],
  ["id", "Bagaimana mengencangkan rem sepeda?", null],
  ["id", "Tolong buat jadwal latihan renang pemula", null],
  ["id", "Apa ibu kota Kanada?", null],
  ["id", "Bagaimana membuat pupuk dari daun kering?", null],
] as const;

const financial = [
  [
    "How much did I spend on groceries last week?",
    "spending",
    "food",
    "2026-11-30",
  ],
  [
    "Pengeluaran jajan saya minggu ini berapa?",
    "spending",
    "food",
    "2026-12-07",
  ],
  ["What was my income in 2025?", "incomeHistory", null, "2025-01-01"],
  ["Hitung arus kas bulan November 2026", "cashflow", null, "2026-11-01"],
  [
    "How much did I earn over the past three months?",
    "incomeHistory",
    null,
    "2026-09-01",
  ],
  ["Berapa biaya kos saya kemarin?", "spending", "rent", "2026-12-08"],
  [
    "What went to transportation from 2026-10-01 to 2026-10-15?",
    "spending",
    "transport",
    "2026-10-01",
  ],
  [
    "Berapa pengeluaran listrik saya bulan lalu?",
    "spending",
    "utilities",
    "2026-11-01",
  ],
  [
    "Did I spend more than I earned this month?",
    "cashflow",
    null,
    "2026-12-01",
  ],
  [
    "Pendapatan yang saya terima sejak awal tahun ini",
    "incomeHistory",
    null,
    "2026-01-01",
  ],
] as const;
const amounts = [
  ["Could I buy it for one billion rupiah?", 1_000_000_000],
  ["Beli dengan Rp1,5 juta?", 1_500_000],
  ["Harganya Rp500rb", 500_000],
  ["Can I afford USD 500?", null],
  ["Rp1 juta atau Rp2 juta?", null],
] as const;

const directory = mkdtempSync(join(tmpdir(), "fincheck-v1-holdout-"));
const educationSet = process.argv.includes("--release")
  ? releaseEducation
  : education;
try {
  const search = createKnowledgeSearch(directory);
  const times: number[] = [];
  const misses: string[] = [];
  let recall = 0;
  let rejected = 0;
  for (const [, prompt, expected] of educationSet) {
    const start = performance.now();
    const actual = search(prompt).map(({ id }) => id);
    times.push(performance.now() - start);
    if (expected === null ? actual.length === 0 : actual.includes(expected)) {
      if (expected === null) rejected++;
      else recall++;
    } else misses.push(prompt);
  }
  let intents = 0;
  let parameters = 0;
  for (const [prompt, intent, category, start] of financial) {
    const actual = parseFinancialQuery(prompt, "2026-12-09");
    if (actual?.intent === intent) intents++;
    if (
      (actual?.category ?? null) === category &&
      actual?.range?.start === start
    )
      parameters++;
    if (
      actual?.intent !== intent ||
      (actual?.category ?? null) !== category ||
      actual?.range?.start !== start
    )
      misses.push(prompt);
  }
  const matchingAmounts = amounts.filter(
    ([prompt, expected]) => questionAmount(prompt) === expected,
  ).length;
  times.sort((a, b) => a - b);
  console.log(
    JSON.stringify(
      {
        educationRecallAt3: {
          passed: recall,
          total: educationSet.filter((item) => item[2]).length,
        },
        unsupportedQueryRejection: {
          passed: rejected,
          total: educationSet.filter((item) => !item[2]).length,
        },
        structuredIntents: { passed: intents, total: financial.length },
        dateAndCategoryPairs: { passed: parameters, total: financial.length },
        monetaryInputs: { passed: matchingAmounts, total: amounts.length },
        localRetrievalP50Ms: times[Math.ceil(times.length * 0.5) - 1],
        localRetrievalP95Ms: times[Math.ceil(times.length * 0.95) - 1],
        misses,
      },
      null,
      2,
    ),
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
