import { createHash } from "node:crypto";
import { publicPassages, tokens } from "./knowledge.ts";

// Phrases add the same feature in either language. Keep them specific enough
// that a finance word in an unrelated question does not trigger an answer.
const concepts = [
  {
    passage: "ojk9-liquidity-2019",
    phrases: [
      "rainy day fund",
      "cushion when work dries up",
      "cash cushion for a crisis",
      "unexpected medical bills",
      "when work dries up",
      "money set aside in case i lose my job",
      "uang pegangan saat sepi kerja",
      "tabungan kalau kerjaan sepi",
      "jaga jaga kalau sakit",
    ],
  },
  {
    passage: "ojk9-variable-income-2019",
    phrases: [
      "work comes in waves",
      "never know when i get paid",
      "income comes and goes",
      "clients pay at different times",
      "some months i earn nothing",
      "dibayar tidak menentu",
      "honor datangnya tidak pasti",
      "klien bayar beda waktu",
      "penghasilan kadang nol",
      "kerjaan kadang ramai kadang sepi",
    ],
  },
  {
    passage: "ojk9-cashflow-2019",
    phrases: [
      "separate must haves from nice to haves",
      "must haves and nice to haves",
      "what can i cut back on",
      "which spending can wait",
      "bedain yang wajib sama yang bisa ditunda",
      "bedain perlu sama pengin",
      "bedakan perlu dan ingin",
      "mana pengeluaran yang boleh ditunda",
    ],
  },
  {
    passage: "ojk9-cash-records-2019",
    phrases: [
      "keep track of what comes in and goes out",
      "money coming in and going out",
      "mencatat duit keluar masuk",
      "cara nyatet uang masuk sama keluar",
    ],
  },
  {
    passage: "ojk9-net-worth-2019",
    phrases: [
      "what i own minus what i owe",
      "what you own minus what you owe",
      "add up what i own and owe",
      "harta yang saya punya dikurangi utang",
      "kepemilikan dikurang utang",
      "harta bersih setelah utang",
    ],
  },
  {
    passage: "ojk9-debt-affordability-2019",
    phrases: [
      "how much of my pay goes to repayments",
      "share of income going to repayments",
      "berapa bagian gaji untuk bayar cicilan",
      "beban bayar pinjaman setiap bulan",
    ],
  },
  {
    passage: "ojk9-goals-2019",
    phrases: [
      "put money aside for something i want",
      "save towards a future purchase",
      "nabung buat beli sesuatu",
      "menyisihkan uang untuk membeli barang nanti",
    ],
  },
  {
    passage: "ojk9-insurance-2019",
    phrases: [
      "pay for protection against a loss",
      "apa yang saya bayar untuk perlindungan polis",
    ],
  },
  {
    passage: "ojk9-saving-habit-2019",
    phrases: [
      "payday savings habit",
      "saving a little each payday",
      "set aside money every payday",
      "sisihkan sedikit uang",
      "nabung setiap gajian",
      "menabung rutin saat gajian",
    ],
  },
  {
    passage: "ojk9-diversification-2019",
    phrases: [
      "concentration risk",
      "portfolio concentration",
      "risiko konsentrasi",
      "investasi di beberapa aset",
      "not put all my eggs in one basket",
      "spread my money across investments",
      "jangan taruh semua uang di satu investasi",
      "menyebar uang ke berbagai investasi",
    ],
  },
  {
    passage: "ojk9-digital-planning-2019",
    phrases: [
      "what happens to my data in a budget app",
      "what data does a money app collect",
      "data apa yang dikumpulkan aplikasi anggaran",
      "cara menjaga data di aplikasi pencatat uang",
    ],
  },
  {
    passage: "ojk-task-scam-2024",
    phrases: [
      "pay before i can start a job",
      "asked to pay to unlock work",
      "harus transfer sebelum mulai kerja",
      "bayar agar dapat tugas online",
    ],
  },
  {
    passage: "bi-inflation-definition",
    phrases: [
      "why does the same money buy less",
      "money buys fewer goods",
      "kenapa uang yang sama dapat barang lebih sedikit",
      "uang sama beli lebih sedikit",
    ],
  },
] as const;

const stopWords = new Set(
  tokens(
    "a an and are as at be can could do for from has have how i is it its me my of on or our should so than that the their them then there these they this to use was we were what when where which who why will with would you your " +
      "ada aja agar aku akan apa atau bisa buat cara dalam dan dari dengan di dia itu juga kalau ke kamu karena kok lagi mana masih mau mereka nih nggak gak ga oleh pada paling perlu saya sering sebagai semua sudah supaya tak tapi yang untuk",
  ),
);

function lexicalFeatures(text: string) {
  const terms = tokens(text).filter(
    (term) =>
      term.length > 1 && !stopWords.has(term) && !/^\p{N}+$/u.test(term),
  );
  const features = new Map<string, number>();
  for (let index = 0; index < terms.length; index++) {
    const term = "w:" + terms[index];
    features.set(term, (features.get(term) ?? 0) + 1);
    if (index > 0) {
      const bigram = "b:" + terms[index - 1] + " " + terms[index];
      features.set(bigram, (features.get(bigram) ?? 0) + 1);
    }
  }
  return features;
}

function conceptFeature(id: string) {
  return "c:" + id;
}

const indexedConcepts = concepts.map(({ passage, phrases }) => ({
  passage,
  phrases: phrases.map((phrase) => " " + tokens(phrase).join(" ") + " "),
}));

const texts = publicPassages.flatMap((passage) =>
  (["id-ID", "en-US"] as const).map((locale) => {
    const features = lexicalFeatures(
      passage.source.section +
        " " +
        passage.cues.join(" ") +
        " " +
        passage.text[locale],
    );
    if (indexedConcepts.some(({ passage: id }) => id === passage.id))
      features.set(conceptFeature(passage.id), 1);
    return features;
  }),
);

const frequencies = new Map<string, number>();
for (const document of texts)
  for (const feature of document.keys())
    frequencies.set(feature, (frequencies.get(feature) ?? 0) + 1);
const vocabulary = [...frequencies.keys()].sort();
const weights = vocabulary.map(
  (feature) =>
    1 + Math.log((texts.length + 1) / ((frequencies.get(feature) ?? 0) + 1)),
);

export const localEncoder = {
  model: "fincheck-bilingual-tfidf",
  digest: createHash("sha256")
    .update(
      JSON.stringify({
        version: 1,
        concepts,
        vocabulary,
        weights,
        stopWords: [...stopWords],
      }),
    )
    .digest("hex")
    .slice(0, 16),
};

function encode(features: Map<string, number>) {
  return vocabulary.map((feature, index) => {
    const frequency = features.get(feature);
    if (!frequency) return 0;
    // Hand-reviewed concept matches carry more evidence than a shared word.
    const boost = feature.startsWith("c:")
      ? 6
      : feature.startsWith("b:")
        ? 1.5
        : 1;
    return (1 + Math.log(frequency)) * weights[index] * boost;
  });
}

export function encodeKnowledgeCorpus() {
  return texts.map(encode);
}

export function encodeEducationQuery(question: string) {
  const features = lexicalFeatures(question);
  const normalized = " " + tokens(question).join(" ") + " ";
  const supportingPassages = new Set<string>();
  for (const { passage, phrases } of indexedConcepts) {
    if (phrases.some((phrase) => normalized.includes(phrase))) {
      supportingPassages.add(passage);
      features.set(conceptFeature(passage), 1);
    }
  }
  return { vector: encode(features), supportingPassages };
}
