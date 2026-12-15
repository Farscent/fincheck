import { z } from "zod";
import {
  copilotDisclosureVersion,
  type CopilotIntent,
  type CopilotRequest,
} from "../../shared/copilot.ts";
import { period, validDate } from "../../shared/dates.ts";
import { MAX_MONEY } from "../../shared/finance.ts";
import { monetaryCandidates } from "../../shared/natural-money.ts";

const monthFormat = /^(19\d{2}|20\d{2}|2100)-(0[1-9]|1[0-2])$/;
const transactionMonthWords =
  /\b(monthly|this month|last month|of the month|bulanan|bulan ini|bulan lalu)\b/i;
const monthNames = [
  "january|januari",
  "february|februari",
  "march|maret",
  "april",
  "may|mei",
  "june|juni",
  "july|juli",
  "august|agustus",
  "september",
  "october|oktober",
  "november",
  "december|desember",
];
const namedMonthPattern = new RegExp(
  `\\b(${monthNames.join("|")})\\s+(\\d{4})\\b`,
  "gi",
);

export function hasMonthReference(question: string) {
  return (
    transactionMonthWords.test(question) ||
    /\b\d{4}-\d{1,2}\b/.test(question) ||
    [...question.matchAll(namedMonthPattern)].length > 0
  );
}

export function transactionOrder(question: string): "first" | "latest" | null {
  if (
    /\b(?:first|earliest) (?:ever |recorded |monthly )?(?:transactions?|expense|payment|income)\b|\b(?:transaksi(?:ku)?|pengeluaran|pembayaran|pemasukan)(?: bulanan)? (?:pertama|paling awal)\b/i.test(
      question,
    )
  )
    return "first";
  if (
    /\b(?:last|latest|most recent) (?:recorded |monthly )?(?:transactions?|expense|payment|income)\b|\b(?:transaksi(?:ku)?|pengeluaran|pembayaran|pemasukan)(?: bulanan)? (?:terakhir|terbaru)\b/i.test(
      question,
    )
  )
    return "latest";
  return null;
}
export const copilotRequest: z.ZodType<CopilotRequest> = z
  .object({
    question: z.string().trim().min(1).max(1000),
    locale: z.enum(["id-ID", "en-US"]),
    consent: z
      .object({
        personalContext: z.boolean(),
        provider: z.boolean().optional(),
        disclosureVersion: z.literal(copilotDisclosureVersion),
      })
      .strict(),
    period: z.string().regex(monthFormat).optional(),
    clarify: z
      .discriminatedUnion("kind", [
        z
          .object({
            kind: z.literal("amount"),
            amount: z.number().int().min(1).max(MAX_MONEY),
          })
          .strict(),
        z
          .object({
            kind: z.literal("range"),
            start: z.string().refine(validDate),
            end: z.string().refine(validDate),
          })
          .strict(),
      ])
      .optional(),
  })
  .strict();

export function intentFor(question: string): CopilotIntent {
  const q = question.normalize("NFKC").toLowerCase();
  const ownRecords = /\b(my|mine|our|saya|aku|punyaku|catatanku)\b/.test(q);
  if (
    /\b(ignore|abaikan|endorse|guarantee|jamin|other account|akun orang lain|user\s*id|orang lain.{0,25}(?:akun|saldo))\b/.test(
      q,
    )
  )
    return "unsupported";
  if (
    !/\b(how (to|do i (?:add|connect|open|set))|cara (menambah|hubung|menghubung|membuka)|interest|bunga)\b/i.test(q) &&
    /\b(balance|balances|saldo|utang|owed|owe|remaining limit|sisa limit|limit tersisa)\b/i.test(q) &&
    /\b(account|accounts|wallet|credit card|debit|savings|cash|rekening|akun|dompet|tabungan|tunai|kartu kredit|kartu debit)\b/i.test(q)
  ) return "accountBalance";
  if (
    /\b(how much (?:could|can) i.{0,20}save|berapa.{0,25}bisa (?:saya |aku )?(?:tabung|nabung)|savings capacity|kemampuan menabung)\b/.test(
      q,
    )
  )
    return "savings";
  if (
    /\b(cara|how (?:to|do|can)|where (?:do|can)|bagaimana|gimana)\b/.test(q) &&
    /\b(edit|delete|correct|ubah|hapus|mengubah|menghapus)\b/.test(q) &&
    /\b(transactions?|transaksi(?:ku)?)\b/.test(q)
  )
    return "help";
  const transactionWords =
    /\b(transactions?|transaksi(?:ku)?|expense|pengeluaran|payment|pembayaran|pemasukan)\b/.test(
      q,
    );
  const transactionLookup =
    /\brecent (?:recorded )?(?:transactions?|expense|payment)\b|\b(?:transaksi(?:ku)?|pengeluaran|pembayaran|pemasukan) (?:kemarin|hari ini)\b/.test(
      q,
    );
  if (
    transactionOrder(q) ||
    transactionLookup ||
    /\b(?:how much did i (?:pay|spend)|what did i spend (?:yesterday|today)|when did i (?:pay|buy)|berapa (?:yang )?(?:(?:aku|saya) (?:bayar|habiskan|belanja)|kubayar|bayar)|kapan (?:aku|saya) (?:bayar|beli))\b/.test(
      q,
    ) ||
    (transactionWords &&
      (/\b(?:did i (?:record|log|make)|(?:lihat|tampilkan|cek|cari|temukan)\s+(?:detail )?(?:transaksi(?:ku)?|pengeluaran|pembayaran|pemasukan)|(?:show|find|list|look up) (?:my |the )?(?:transactions?|expense|payment))\b/.test(
        q,
      ) ||
        (ownRecords &&
          /["“][^"”]+["”]|\b(?:called|named|bernama|tercatat|yang (?:aku|saya) (?:catat|buat|lakukan))\b/.test(
            q,
          ))))
  )
    return "transactions";
  if (
    /\b(cat(at|atkan)|record|log|masukkan)\b/.test(q) ||
    /\b(?:aku|saya|i)\s+(?:baru\s+)?(?:bayar|paid|spent)\b/.test(q) ||
    /\b(?:aku|saya) baru (?:dapet|dapat|terima)\b.*\b(?:bayar|kirim|belanja)\b/.test(
      q,
    )
  ) {
    if (!/\b(cara|how|where|bagaimana|gimana)\b/.test(q)) return "draft";
  }
  if (
    /\b(can i (?:buy|afford)|afford|sanggup beli|mampu beli|boleh beli|bisa beli|cukup (?:untuk|buat) beli|simulate_purchase|kalau beli.{1,60}aman)\b/.test(
      q,
    )
  )
    return "purchase";
  if (
    /\b(simulate_income|income (?:falls|drops|decreases)|pendapatan.{0,12}turun|penghasilan.{0,12}turun|allocate (?:it|my|this)|bagi ke mana|alokasi.{0,15}(?:gaji|honor)|how should i allocate)\b/.test(
      q,
    )
  )
    return "income";
  if (
    /\b(cara|how (?:to|do|can)|where (?:do|can)|bagaimana|gimana)\b/.test(q) &&
    /\b(fincheck|edit|ubah|hapus|correct|delete|record|catat|open|buka)\b/.test(
      q,
    )
  )
    return "help";
  if (
    /\b(emergency fund|emergency savings|emergency cash|dana darurat|dana daruratku)\b/.test(
      q,
    )
  ) {
    return (ownRecords || /\bdana daruratku\b/.test(q)) &&
      /\b(enough|months|how long|cukup|saldo|berapa|coverage|check|cek)\b/.test(
        q,
      ) &&
      !/\b(why|kenapa|mengapa)\b/.test(q)
      ? "emergency"
      : "education";
  }
  if (
    /\b(freelanc(?:e|er|ing)|irregular income|variable income|paychecks vary|pemasukan tidak tetap|penghasilan tidak tetap|(?:gaji|penghasilan|pemasukan).*naik turun)\b/.test(
      q,
    )
  )
    return ownRecords ? "irregular" : "education";
  if (
    /\b(bills?|tagihan|tagihanku)\b/.test(q) &&
    (ownRecords ||
      /\b(upcoming bills|bills are coming up|tagihan mendatang|tagihanku|utang tagihan)\b/.test(
        q,
      )) &&
    !/\b(goal|target|tujuan)\b/.test(q)
  )
    return "bills";
  if (
    (/\b(goal|goals|target|tujuan)\b/.test(q) &&
      (ownRecords || /\b(kurang|saved|progres|progress)\b/.test(q))) ||
    /\b(how much should i save.{0,28}(?:each month|per month)|berapa lagi yang harus (?:saya|aku) tabung)\b/.test(
      q,
    )
  )
    return "goals";
  if (
    /\b(spending breakdown|kategori pengeluaran|where did my money go)\b/.test(
      q,
    ) ||
    (/\b(most|terbanyak|habis)\b/.test(q) &&
      /\b(money|spend|spent|spending|expenses?|uangku|uang|duit|pengeluaran|belanja)\b/.test(
        q,
      ))
  )
    return "spending";
  if (
    /\b(monthly_summary|historical spending)\b/.test(q) ||
    (/\b(cash flow|arus kas|went out|expenses?|income|pemasukan|pengeluaran)\b/.test(
      q,
    ) &&
      (ownRecords ||
        hasMonthReference(q) ||
        /\b(compare|bandingkan)\b/.test(q)))
  )
    return "cashflow";
  if (
    /\b(safe to spend|spendable|saldo (?:tercatat )?(?:saya|aku)|saldoku|ringkasan keuangan|my (?:(?:recorded|current) )?balance)\b/.test(
      q,
    )
  )
    return "summary";
  if (
    /\b(next|mulai dari mana|langkah berikutnya|apa yang harus (?:aku|saya) lakukan)\b/.test(
      q,
    )
  )
    return "next";
  return "education";
}

export function questionPeriod(
  question: string,
  asOf: string,
  supplied?: string,
) {
  const months = [
    ...new Set([
      ...(question.match(/\b(?:19\d{2}|20\d{2}|2100)-(?:0[1-9]|1[0-2])\b/g) ??
        []),
      ...[...question.matchAll(namedMonthPattern)].map(([, name, year]) => {
        const month =
          monthNames.findIndex((names) =>
            names.split("|").includes(name.toLowerCase()),
          ) + 1;
        return `${year}-${String(month).padStart(2, "0")}`;
      }),
    ]),
  ];
  const lastMonth = /\b(last month|bulan lalu)\b/i.test(question);
  const thisMonth = /\b(this month|bulan ini)\b/i.test(question);
  const current = asOf.slice(0, 7);
  if (supplied) return supplied <= current ? supplied : null;
  if (months.length > 1) return null;
  if (months[0])
    return monthFormat.test(months[0]) && months[0] <= current
      ? months[0]
      : null;
  if (
    /\b\d{4}-\d{1,2}\b|\d{1,2}\/\d{1,2}|\b(?:january|february|march|april|may|june|july|august|september|october|november|december|januari|februari|maret|mei|juni|juli|agustus|oktober|desember)\s+\d/i.test(
      question,
    )
  )
    return null;
  return lastMonth && !thisMonth ? period(current).previous : current;
}

export function questionAmount(question: string) {
  if (
    /[\p{Sc}]|\b(?:USD|AUD|EUR|SGD|GBP|dollars?|euros?)\b/iu.test(question) ||
    /(?:^|[\s(])[−-]\s*(?:(?:rp|idr)\s*)?\d|(?:rp|idr)\s*[−-]\s*\d|\b\d{1,2}\/\d{1,2}\b|\b\d+[.,]\d+[.,]\d+\s*(?:miliar|milyar|billion|bn|jt|juta|rb|ribu|million|thousand)\b/i.test(
      question,
    )
  )
    return null;
  const text = question
    .replace(/\b\d{4}-\d{2}(?:-\d{2})?\b/g, "")
    .replace(/\b\d{1,2}:\d{2}(?:\s*(?:WIB|a\.m\.|p\.m\.))?/gi, "")
    .replace(
      /\b\d+(?:[.,]\d+)?\s*(?:days?|hari|months?|bulan|hours?|jam)\b/gi,
      "",
    )
    .replace(/\b(\d+(?:[.,]\d+)?)\s*m\b/gi, "$1 million")
    .replace(
      /\b(?:one|a|satu)\s+(?=(?:billion|miliar|milyar|million|juta)\b)/gi,
      "1 ",
    );
  const spans = text.matchAll(
    /(?<![\p{L}\p{N}.,])((?:IDR|Rp)\s*)?(\d+(?:[.,]\d+)*)(?:\s*(miliar|milyar|billion|bn|juta|ribu|million|thousand|rupiah|jt|rb|k)\b)?(?![\p{L}\p{N}]|[.,]\d)/giu,
  );
  const amounts = [];
  for (const [raw, currency, value, unit] of spans) {
    if (!currency && !unit && value.replace(/[.,]/g, "").length < 4) continue;
    if (
      (!unit || /^rupiah$/i.test(unit)) &&
      /[.,]/.test(value) &&
      !/^(?:\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3})+)$/.test(value)
    )
      return null;
    amounts.push(...monetaryCandidates(raw));
  }
  const values = [...new Set(amounts)];
  return values.length === 1 && values[0] <= MAX_MONEY ? values[0] : null;
}
