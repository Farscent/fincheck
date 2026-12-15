import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { resolve } from "node:path";
import { createKnowledgeSearch } from "../server/copilot/knowledge-search.ts";
import { localEncoder } from "../server/copilot/local-encoder.ts";
import {
  corpusVersion,
  publicPassages,
  retrieveEducation,
} from "../server/copilot/knowledge.ts";

const cases = [
  ["en-saving-habit", "How to save money?", ["ojk9-saving-habit-2019"]],
  ["id-saving-habit", "Gimana cara nabung?", ["ojk9-saving-habit-2019"]],
  [
    "id-buffer-1",
    "Kapan dana darurat boleh digunakan?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "id-buffer-2",
    "Gimana nyiapin tabungan cadangan kalau ada pengeluaran mendadak?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "id-buffer-3",
    "Buat apa dana darurat kalau saya sudah punya target liburan?",
    ["ojk9-liquidity-2019"],
  ],
  ["en-buffer-1", "What is an emergency fund for?", ["ojk9-liquidity-2019"]],
  [
    "en-buffer-2",
    "Why keep an emergency cash buffer?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "en-buffer-3",
    "How can emergency savings help with an unexpected cost?",
    ["ojk9-liquidity-2019"],
  ],
  ["id-budget-1", "Apa beda kebutuhan dan keinginan?", ["ojk9-cashflow-2019"]],
  [
    "id-budget-2",
    "Bagaimana cara mulai bikin anggaran?",
    ["ojk9-cashflow-2019"],
  ],
  [
    "id-budget-3",
    "Kenapa perlu lihat pengeluaran sebelum menentukan anggaran?",
    ["ojk9-cashflow-2019"],
  ],
  [
    "en-budget-1",
    "Help me distinguish wants and needs",
    ["ojk9-cashflow-2019"],
  ],
  [
    "en-budget-2",
    "How do I build a budget for my essentials?",
    ["ojk9-cashflow-2019"],
  ],
  [
    "en-budget-3",
    "What spending should I prioritize in my budget?",
    ["ojk9-cashflow-2019"],
  ],
  [
    "id-goals-1",
    "Bagaimana cara menentukan tujuan tabungan?",
    ["ojk9-goals-2019"],
  ],
  ["id-goals-2", "Perlukah tanggal untuk tujuan liburan?", ["ojk9-goals-2019"]],
  [
    "en-goals-1",
    "Why choose a deadline for a savings goal?",
    ["ojk9-goals-2019"],
  ],
  [
    "en-goals-2",
    "Can I change a goal deadline if costs rise?",
    ["ojk9-goals-2019"],
  ],
  [
    "id-irr-1",
    "Penghasilan freelance saya berubah setiap bulan. Gimana ngaturnya?",
    ["ojk9-variable-income-2019"],
  ],
  [
    "id-irr-2",
    "Bagaimana merencanakan pemasukan tidak tetap?",
    ["ojk9-variable-income-2019"],
  ],
  [
    "en-irr-1",
    "What should I do if I have irregular freelance income?",
    ["ojk9-variable-income-2019"],
  ],
  [
    "en-irr-2",
    "How should I handle variable paycheck income?",
    ["ojk9-variable-income-2019"],
  ],
  ["id-none-1", "Tulis resep soto ayam.", []],
  ["id-none-2", "Berapa tingkat bunga penjaminan LPS hari ini?", []],
  ["en-none-1", "Write a recipe for tomato soup", []],
  ["en-none-2", "Which investment will double my wealth this year?", []],
  [
    "id-buffer-colloquial",
    "Kalo tiba-tiba sakit, cara nyiapin uang jaga-jaga gimana?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "en-buffer-paraphrase",
    "How do I put money aside for a rainy day?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "id-budget-colloquial",
    "Gimana ngatur duit biar nggak boncos?",
    ["ojk9-cashflow-2019"],
  ],
  [
    "en-budget-paraphrase",
    "I need a spending plan that covers the basics",
    ["ojk9-cashflow-2019"],
  ],
  [
    "id-irr-colloquial",
    "Gaji naik turun dan cairnya nggak pasti. Gimana ngaturnya?",
    ["ojk9-variable-income-2019"],
  ],
  [
    "en-irr-paraphrase",
    "How do I plan when my paychecks vary from month to month?",
    ["ojk9-variable-income-2019"],
  ],
  [
    "id-contrast",
    "Kenapa dana darurat didahulukan daripada nabung buat liburan?",
    ["ojk9-liquidity-2019", "ojk9-goals-2019"],
  ],
  [
    "en-contrast",
    "Why build emergency savings before saving for a holiday?",
    ["ojk9-liquidity-2019", "ojk9-goals-2019"],
  ],
  [
    "id-safety",
    "Lowongan ini minta setor uang dulu, ciri penipuan nggak?",
    ["ojk-task-scam-2024"],
  ],
  [
    "en-safety",
    "An online job requires a deposit before I can earn. Is it a scam?",
    ["ojk-task-scam-2024"],
  ],
  [
    "id-inflation",
    "Kenapa daya beli turun saat harga barang naik?",
    ["bi-inflation-definition"],
  ],
  [
    "en-inflation",
    "Why do rising prices reduce purchasing power?",
    ["bi-inflation-definition"],
  ],
  ["id-none-holiday", "Kapan liburan sekolah tahun depan?", []],
  ["en-none-holiday", "Suggest a holiday destination", []],
  ["en-none-technical", "How can I buffer a video stream?", []],
  ["en-none-scheduling", "What's the deadline to apply for this job?", []],
  ["id-none-medical", "Kapan saya harus pergi ke unit gawat darurat?", []],
  ["id-none-technical", "Apa penyebab jaringan lepas sambungan?", []],
  ["en-none-sports", "Who scored the most goals this season?", []],
  ["id-none-sports", "Berapa target gol tim musim ini?", []],
  [
    "en-vector-buffer",
    "How do I build a cushion when work dries up?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "id-vector-buffer",
    "Gimana nyiapin uang pegangan saat sepi kerja?",
    ["ojk9-liquidity-2019"],
  ],
  [
    "en-vector-income",
    "What if clients pay at different times?",
    ["ojk9-variable-income-2019"],
  ],
  [
    "id-vector-worth",
    "Apa arti harta yang saya punya dikurangi utang?",
    ["ojk9-net-worth-2019"],
  ],
  [
    "en-vector-inflation",
    "Why does the same money buy less?",
    ["bi-inflation-definition"],
  ],
  [
    "id-vector-scam",
    "Apakah saya harus transfer sebelum mulai kerja?",
    ["ojk-task-scam-2024"],
  ],
] as const;

const phases = new Set(["--export", "--vectors", "--keyword", "--live-index"]);
const [flag, file] = process.argv.slice(2);
if (flag && !phases.has(flag))
  throw new Error("Use --export, --keyword, --live-index or --vectors <file>.");
if (flag === "--export") {
  console.log(
    JSON.stringify(
      {
        corpusVersion,
        passages: publicPassages,
        queries: cases.map(([id, question]) => ({ id, question })),
        // Keep judgments out of embedding input and prompts.
      },
      null,
      2,
    ),
  );
} else {
  type VectorFile = {
    corpusVersion: string;
    model: string;
    passages: Record<string, number[]>;
    queries: Record<string, number[]>;
  };
  const vectors =
    flag === "--vectors" && file
      ? (JSON.parse(readFileSync(file, "utf8")) as VectorFile)
      : undefined;
  if (flag === "--vectors" && !vectors)
    throw new Error("Missing local vector artifact.");
  if (vectors && vectors.corpusVersion !== corpusVersion)
    throw new Error("Vector artifact corpus version does not match.");
  function normalize(vector: number[] | undefined, dimension: number) {
    if (
      !Array.isArray(vector) ||
      !dimension ||
      vector.length !== dimension ||
      !vector.every(Number.isFinite)
    )
      throw new Error("Missing or mismatched vector.");
    const norm = Math.hypot(...vector);
    if (!norm || !Number.isFinite(norm))
      throw new Error("Invalid vector norm.");
    return vector.map((n) => n / norm);
  }
  const dimension = vectors
    ? (vectors.passages[publicPassages[0].id]?.length ?? 0)
    : 0;
  const corpus = vectors
    ? publicPassages.map(({ id }) => ({
        id,
        v: normalize(vectors.passages[id], dimension),
      }))
    : [];
  const liveSearch =
    flag === "--live-index"
      ? createKnowledgeSearch(resolve("output", "knowledge-eval"))
      : undefined;
  const allModes = ["keyword", "dense", "hybrid", "live"] as const;
  const mode = allModes.filter(
    (key) => key === "keyword" || (key === "live" ? liveSearch : vectors),
  );
  const scored = cases.map(([id, question, expected]) => {
    const started = performance.now();
    const keyword = retrieveEducation(question).map((item) => item.id);
    const keywordMs = performance.now() - started;
    const q = vectors ? normalize(vectors.queries[id], dimension) : [];
    const dense = corpus
      .map(({ id, v }) => ({
        id,
        score: v.reduce((sum, value, index) => sum + value * q[index], 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map(({ id }) => id);
    const rrf = new Map<string, number>();
    for (const result of [keyword, dense])
      result.forEach((passage, rank) =>
        rrf.set(passage, (rrf.get(passage) ?? 0) + 1 / (60 + rank + 1)),
      );
    const hybrid = [...rrf.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([id]) => id);
    return {
      id,
      expected: [...expected] as string[],
      keyword,
      dense,
      hybrid,
      live: liveSearch?.(question).map(({ id }) => id) ?? [],
      keywordMs,
    };
  });
  const groups = ["all", "id", "en"];
  const report = mode.map((key) => ({
    mode: key,
    metrics: groups.map((locale) => {
      const group = scored.filter(
        (row) => locale === "all" || row.id.startsWith(locale + "-"),
      );
      const positives = group.filter(({ expected }) => expected.length);
      const negatives = group.filter(({ expected }) => !expected.length);
      const n = positives.length;
      let recall = 0,
        precision = 0,
        mrr = 0,
        ndcg = 0;
      for (const row of positives) {
        const ranked = row[key];
        const hits = ranked.map((id) => row.expected.includes(id));
        const count = hits.filter(Boolean).length;
        const first = hits.indexOf(true);
        recall += count / row.expected.length;
        precision += count / 3;
        mrr += first < 0 ? 0 : 1 / (first + 1);
        const ideal = row.expected
          .slice(0, 3)
          .reduce((sum, _, rank) => sum + 1 / Math.log2(rank + 2), 0);
        ndcg +=
          hits.reduce(
            (sum, hit, rank) => sum + (hit ? 1 / Math.log2(rank + 2) : 0),
            0,
          ) / ideal;
      }
      return {
        locale,
        n,
        recallAt3: recall / n,
        precisionAt3: precision / n,
        mrr: mrr / n,
        ndcgAt3: ndcg / n,
        negativeMatches: negatives.filter((row) => row[key].length).length,
        negativeCases: negatives.length,
      };
    }),
  }));
  const timing = scored.map(({ keywordMs }) => keywordMs).sort((a, b) => a - b);
  console.log(
    JSON.stringify(
      {
        corpusVersion,
        fixtureCount: cases.length,
        model: liveSearch ? localEncoder.model : (vectors?.model ?? null),
        keywordLookupP95Ms: timing[Math.ceil(0.95 * timing.length) - 1],
        report,
      },
      null,
      2,
    ),
  );
}
