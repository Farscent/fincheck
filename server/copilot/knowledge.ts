import { createHash } from "node:crypto";
import type { CopilotSource } from "../../shared/copilot.ts";
import type { Locale } from "../../shared/locale.ts";
import { educationSources, ojkPlanningBook } from "../../shared/education.ts";
import { bookNinePassages } from "./ojk-book9.ts";

type Topic =
  | "budget"
  | "emergency"
  | "irregular"
  | "goal"
  | "fraud"
  | "inflation"
  | "planning"
  | "debt"
  | "investment"
  | "protection"
  | "digital";
export type Passage = {
  id: string;
  topic: Topic;
  cues: readonly string[];
  text: Record<Locale, string>;
  source: Omit<CopilotSource, "id">;
  lesson: string;
};

const { institution, title, published, url: book } = ojkPlanningBook;
const publication = { institution, title, published };

function lessonSource(id: "ojk-2l" | "bi-inflation", section: string) {
  const source = educationSources.find((entry) => entry.id === id);
  if (!source || source.status !== "verified")
    throw new Error("Missing verified lesson source: " + id);
  return {
    institution: source.institution,
    title: source.title,
    url: source.url,
    ...(source.published ? { published: source.published } : {}),
    section,
  };
}

// Original FinCheck explanations about the verified sections. No publisher text,
// tables or images are bundled. Keep externally authored material out of this index.
export const publicPassages: readonly Passage[] = [
  {
    id: "ojk9-liquidity-2019",
    topic: "emergency",
    cues: [
      "dana darurat",
      "dana daruratku",
      "tabungan cadangan",
      "uang cadangan",
      "uang jaga jaga",
      "dana jaga jaga",
      "pengeluaran mendadak",
      "biaya tak terduga",
      "emergency fund",
      "emergency savings",
      "emergency cash",
      "rainy day",
      "unexpected expense",
      "unexpected expenses",
      "unexpected cost",
    ],
    lesson: "buffer",
    source: {
      ...publication,
      url: book + "#page=34",
      section: "Rasio Likuiditas",
      page: "34–35",
    },
    text: {
      "en-US":
        "Emergency savings give you room to cover an unexpected essential cost or a break in income. Compare money you can access quickly with your own essential expenses. Choose a target that fits your obligations and how steady your income is.",
      "id-ID":
        "Dana darurat memberi ruang untuk membayar kebutuhan mendadak atau menghadapi jeda pemasukan. Bandingkan dana yang bisa segera digunakan dengan kebutuhan pokokmu. Pilih target sesuai kewajiban dan kestabilan pemasukanmu.",
    },
  },
  {
    id: "ojk9-cashflow-2019",
    topic: "budget",
    cues: [
      "anggaran",
      "budget",
      "budgeting",
      "arus kas",
      "cash flow",
      "cashflow",
      "kebutuhan dan keinginan",
      "belanja yang bisa ditunda",
      "kebutuhan pokok",
      "needs and wants",
      "wants and needs",
      "spending plan",
      "cover essentials",
      "boncos",
      "atur pengeluaran",
      "ngatur pengeluaran",
      "ngatur duit",
      "atur duit",
    ],
    lesson: "needs",
    source: {
      ...publication,
      url: book + "#page=19",
      section: "Kebutuhan dan Keinginan",
      page: "19–22",
    },
    text: {
      "en-US":
        "Start with income already received and expenses you need to cover. Food, housing and required payments leave less room for optional purchases. Reviewing actual spending helps you decide what you can delay and spot a gap that requires more than rearranging the budget.",
      "id-ID":
        "Mulai dari pemasukan yang sudah diterima dan pengeluaran yang harus dibayar. Makan, tempat tinggal, dan kewajiban mengurangi ruang untuk belanja pilihan. Meninjau pengeluaran yang tercatat membantu melihat apa yang bisa ditunda dan kapan mengubah anggaran saja belum cukup.",
    },
  },
  {
    id: "ojk9-goals-2019",
    topic: "goal",
    cues: [
      "tujuan tabungan",
      "target tabungan",
      "target menabung",
      "tujuan liburan",
      "target liburan",
      "nabung buat liburan",
      "menabung untuk liburan",
      "saving for a holiday",
      "save for a holiday",
      "savings goal",
      "savings goals",
      "goal deadline",
      "financial goal",
      "financial goals",
    ],
    lesson: "goals",
    source: {
      ...publication,
      url: book + "#page=39",
      section: "Tabungan dan tujuan keuangan",
      page: "39",
    },
    text: {
      "en-US":
        "A savings goal becomes easier to plan when you know what it will cost and when you need it. Set aside money as you can and update the date or amount if essential spending changes.",
      "id-ID":
        "Tujuan tabungan lebih mudah direncanakan saat biaya dan waktunya jelas. Sisihkan uang sesuai kemampuan dan sesuaikan tanggal atau nominal bila kebutuhan pokok berubah.",
    },
  },
  {
    id: "ojk9-variable-income-2019",
    topic: "irregular",
    cues: [
      "pemasukan tidak tetap",
      "penghasilan tidak tetap",
      "pemasukan nggak tetap",
      "gaji naik turun",
      "penghasilan naik turun",
      "pemasukan naik turun",
      "penghasilan freelance",
      "penghasilan lepas",
      "cairnya nggak pasti",
      "irregular income",
      "freelance income",
      "variable income",
      "volatile income",
      "variable paycheck",
      "paycheck is unpredictable",
      "paychecks vary",
      "income varies",
      "irregular freelance",
    ],
    lesson: "irregular",
    source: {
      ...publication,
      url: book + "#page=34",
      section: "Arus kas dan likuiditas",
      page: "34–35",
    },
    text: {
      "en-US":
        "FinCheck applies cash-flow and liquidity principles to irregular income by planning with money already received and considering a lower-income scenario. Repeat the plan as income arrives. Past income can help you compare scenarios, but future income can differ.",
      "id-ID":
        "FinCheck menerapkan prinsip arus kas dan likuiditas untuk pemasukan tidak tetap dengan merencanakan uang yang sudah masuk dan mencoba skenario pemasukan lebih rendah. Sesuaikan rencana setiap kali dibayar. Catatan sebelumnya bisa membantu membandingkan skenario, tetapi pemasukan berikutnya bisa berbeda.",
    },
  },
  {
    id: "ojk-task-scam-2024",
    topic: "fraud",
    cues: [
      "job scam",
      "task scam",
      "is it a scam",
      "is this a scam",
      "scam warning",
      "online job requires a deposit",
      "ciri penipuan",
      "modus penipuan",
      "lowongan minta deposit",
      "setor uang dulu",
    ],
    lesson: "safety",
    source: lessonSource("ojk-2l", "Modus penipuan kerja paruh waktu"),
    text: {
      "en-US":
        "An online job that asks you to pay to unlock tasks or rewards is a warning sign. Satgas PASTI describes schemes where a small initial payout is followed by requests for larger deposits. Pause and check both the operator's legitimacy and whether the promised return makes sense.",
      "id-ID":
        "Lowongan daring yang meminta uang untuk membuka tugas atau imbalan patut diwaspadai. Satgas PASTI menjelaskan modus yang dimulai dengan bayaran kecil, lalu meminta setoran lebih besar. Tunda pembayaran dan periksa legalitas penyedia serta kewajaran imbalan yang dijanjikan.",
    },
  },
  {
    id: "bi-inflation-definition",
    topic: "inflation",
    cues: [
      "inflasi",
      "inflation",
      "daya beli",
      "purchasing power",
      "kenaikan harga umum",
      "rising prices broadly",
    ],
    lesson: "inflation",
    source: lessonSource("bi-inflation", "Definisi Inflasi"),
    text: {
      "en-US":
        "Inflation means prices rise across many goods and services over time. When that happens, the same amount of money buys less. For your own budget, check which of your usual expenses changed. A price increase for one item can affect your budget even if it says little about overall inflation.",
      "id-ID":
        "Inflasi terjadi ketika harga berbagai barang dan jasa terus meningkat. Akibatnya, uang dengan nominal yang sama bisa membeli lebih sedikit. Untuk anggaranmu, cek pengeluaran rutin mana yang naik. Kenaikan harga satu barang dapat memengaruhi anggaranmu meski belum menggambarkan inflasi secara umum.",
    },
  },
  {
    id: "ojk-account-credential-safety",
    topic: "fraud",
    cues: [
      "kode otp",
      "otp bank",
      "one time passcode",
      "one time password",
      "banking pin",
      "password bank",
    ],
    lesson: "safety",
    source: {
      institution: "OJK · Satgas PASTI",
      title:
        "Satgas PASTI Tindak Aktivitas Keuangan Ilegal, Penipuan Transaksi Keuangan, dan Pergadaian Ilegal",
      url: "https://ojk.go.id/id/berita-dan-kegiatan/info-terkini/Pages/Satgas-PASTI-Tindak-Aktivitas-Keuangan-Ilegal,-Penipuan-Transaksi-Keuangan,-dan-Pergadaian-Ilegal.aspx",
      published: "2026-10-27",
      section: "Satgas PASTI Imbau Masyarakat Waspadai Modus Penipuan",
    },
    text: {
      "en-US":
        "Keep your one-time passcode, banking PIN and password private. If someone contacts you claiming to represent your bank, end the conversation and contact the bank using a number you have verified yourself.",
      "id-ID":
        "Rahasiakan kode OTP, PIN, dan kata sandi perbankanmu. Jika seseorang menghubungi dan mengaku dari bank, akhiri percakapan lalu hubungi bank melalui nomor yang kamu verifikasi sendiri.",
    },
  },
  {
    id: "ojk-illegal-lending-safety",
    topic: "fraud",
    cues: [
      "illegal online loan",
      "check a digital lender",
      "check loan provider",
      "pinjol ilegal",
      "cek legalitas pinjol",
      "pesan tawaran pinjaman",
    ],
    lesson: "safety",
    source: {
      institution: "OJK",
      title:
        "Infografis OJK Bersama Kementerian atau Lembaga Terkait Berkomitmen Berantas Pinjol Ilegal",
      url: "https://ojk.go.id/id/berita-dan-kegiatan/info-terkini/Pages/Infografis-OJK-Bersama-Kementerian-atau-Lembaga-Terkait-Berkomitmen-Berantas-Pinjol-Ilegal.aspx",
      section: "Tips menghindari pinjaman online ilegal",
    },
    text: {
      "en-US":
        "If a loan offer arrives by text, avoid its link and contact details. Verify the lender independently through OJK before applying, then check whether repayment fits your income and other obligations.",
      "id-ID":
        "Jika menerima tawaran pinjaman lewat pesan, hindari tautan dan kontak di pesan itu. Cek sendiri legalitas pemberi pinjaman melalui OJK sebelum mengajukan, lalu pastikan cicilannya sesuai dengan pemasukan dan kewajibanmu.",
    },
  },
  {
    id: "bi-fast-overview",
    topic: "digital",
    cues: ["bi fast", "bi fast transfer", "transfer bi fast"],
    lesson: "safety",
    source: {
      institution: "Bank Indonesia",
      title: "Retail Payment Infrastructure",
      url: "https://www.bi.go.id/en/fungsi-utama/sistem-pembayaran/ritel/infrastruktur/default.aspx",
      section: "BI FAST",
    },
    text: {
      "en-US":
        "BI-FAST is Bank Indonesia’s retail payment infrastructure. It processes eligible transfers in real time and operates every day. Check your own provider’s terms for applicable transfer options and fees.",
      "id-ID":
        "BI-FAST adalah infrastruktur pembayaran ritel dari Bank Indonesia. Transfer yang memenuhi ketentuan diproses secara langsung dan layanannya berjalan setiap hari. Cek pilihan dan biaya transfer pada penyedia yang kamu gunakan.",
    },
  },
  {
    id: "lps-3t-overview",
    topic: "protection",
    cues: [
      "deposit insurance",
      "lps 3t",
      "syarat 3t",
      "penjaminan simpanan",
      "simpanan dijamin lps",
    ],
    lesson: "safety",
    source: {
      institution: "LPS",
      title: "Laporan Tahunan 2023",
      url: "https://lps.go.id/konten/unggahan/2024/06/AR-LPS-2023.pdf#page=31",
      published: "2023",
      section: "Kalkulator 3T LPS",
      page: "60–61",
    },
    text: {
      "en-US":
        "LPS explains three checks for eligible deposits. The bank must have the deposit in its records. For conventional deposits, the interest received must stay within the applicable LPS limit. Eligibility also considers unlawful conduct that causes a loss to the bank. Check LPS directly for current terms or a specific deposit.",
      "id-ID":
        "LPS menjelaskan tiga pemeriksaan kelayakan simpanan. Simpanan perlu tercatat di bank. Untuk simpanan konvensional, bunga yang diterima perlu sesuai batas LPS yang berlaku. Kelayakan juga mempertimbangkan perbuatan melanggar hukum yang merugikan bank. Cek ketentuan terbaru atau simpanan tertentu langsung melalui LPS.",
    },
  },
  ...bookNinePassages,
];

export const corpusVersion = createHash("sha256")
  .update(JSON.stringify(publicPassages))
  .digest("hex")
  .slice(0, 16);

export function tokens(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

const index = publicPassages.map((passage) => ({
  passage,
  cues: passage.cues.map((cue) => {
    const words = tokens(cue);
    return { phrase: " " + words.join(" ") + " ", length: words.length };
  }),
}));

export function retrieveEducation(query: string, topic?: Topic) {
  // Require a full topical cue. Body words such as "buffer", "deadline" and
  // "liburan" also occur in unrelated queries and cannot establish relevance.
  const normalized = " " + tokens(query).join(" ") + " ";
  const contrast = normalized.search(
    /\b(?:before|rather than|daripada|ketimbang)\b/,
  );
  return index
    .filter(({ passage }) => !topic || passage.topic === topic)
    .filter(
      ({ passage }) =>
        passage.topic !== "inflation" ||
        !/\b(?:tyres?|tires?|tyre pressure|tire pressure|tekanan ban|pompa ban)\b/i.test(
          query,
        ),
    )
    .map(({ passage, cues }) => {
      const matches = cues.filter(({ phrase }) => normalized.includes(phrase));
      return {
        passage,
        score:
          Math.max(0, ...matches.map(({ length }) => length)) + matches.length,
        firstMatch: Math.min(
          ...matches.map(({ phrase }) => normalized.indexOf(phrase)),
        ),
      };
    })
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        Number(b.firstMatch < contrast) - Number(a.firstMatch < contrast) ||
        b.score - a.score ||
        a.firstMatch - b.firstMatch,
    )
    .slice(0, 3)
    .map(({ passage }) => passage);
}
