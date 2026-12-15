import en from "../src/i18n/locales/en/ui.json";
import id from "../src/i18n/locales/id/ui.json";
import type { Locale } from "../shared/locale.ts";
import { interpolate } from "../shared/locale.ts";
import { formatMoney } from "../shared/locale.ts";
import { courseCopy, suggestionHref, COURSE_ID } from "../shared/course.ts";
import { getEducationCatalog } from "../shared/education.ts";
import type { Suggestion } from "../shared/course.ts";

export const helpTopics = [
  "add",
  "edit",
  "plan",
  "goals",
  "bills",
  "accounts",
  "analytics",
  "learn",
  "assistant",
] as const;

const howTo =
  /\b(how (to|do|can|should)|where (do|can|is)|bagaimana|gimana|cara|di mana)\b/i;
const nextStep =
  /\b(what should i|what do i do|what next|where do i start|apa yang harus|apa langkah|langkah (awal|berikutnya)|mulai dari mana|harus belajar apa|what should i learn|kenapa bulan ini|why is this month|why did .+ go over|bulan ini ketat)\b/i;

export function productGuide(locale: Locale) {
  const copy = locale === "en-US" ? en : id;
  return Object.fromEntries(
    helpTopics.map((topic) => [topic, copy[`guide.help.${topic}.body`]]),
  );
}

export function isNextStepQuestion(question: string) {
  return nextStep.test(question);
}

export function productAnswer(question: string, locale: Locale) {
  if (isNextStepQuestion(question) || !howTo.test(question)) return null;
  const guide = productGuide(replyLocale(question, locale));
  const topic = helpTopic(question);
  return topic ? guide[topic] : null;
}

export function suggestionReply(
  question: string,
  locale: Locale,
  suggestion: Suggestion,
  options: {
    hasHistory: boolean;
    shortfall?: { month: string; netCashFlow: number } | null;
  },
) {
  if (!isNextStepQuestion(question)) return null;
  const language = replyLocale(question, locale);
  const copy = language === "en-US" ? en : id;
  const title =
    suggestion.id === COURSE_ID
      ? courseCopy(language).title
      : (getEducationCatalog(language).find(
          (lesson) => lesson.id === suggestion.id,
        )?.title ?? suggestion.id);
  const reason = copy[`edu.reason.${suggestion.reason}`];
  let answer = interpolate(copy["assistant.next"], { title, reason });
  if (options.shortfall)
    answer +=
      " " +
      interpolate(copy["assistant.shortfall"], {
        month: options.shortfall.month,
        amount: formatMoney(Math.abs(options.shortfall.netCashFlow), language),
      });
  if (!options.hasHistory) answer += " " + copy["assistant.recordFirst"];
  const links = [
    {
      href: suggestionHref(suggestion.id),
      labelKey: "assistant.openSuggestion",
    },
  ];
  if (!options.hasHistory)
    links.push({
      href: "/transactions/new?type=income&from=/assistant",
      labelKey: "assistant.recordIncome",
    });
  return { answer, links, suggestionId: suggestion.id };
}

export function replyLocale(question: string, locale: Locale): Locale {
  if (
    /reply in english|answer in english|jawab (dalam )?bahasa inggris/i.test(
      question,
    )
  )
    return "en-US";
  if (
    /reply in indonesian|jawab (dalam )?bahasa indonesia|answer in indonesian/i.test(
      question,
    )
  )
    return "id-ID";
  return locale;
}

function helpTopic(question: string) {
  if (/\b(learn|lesson|lessons|course|belajar|materi|kursus)\b/i.test(question))
    return "learn";
  if (
    /\b(account|accounts|akun|credit card|kartu kredit|debit|net worth|kekayaan bersih|rekening)\b/i.test(
      question,
    )
  )
    return "accounts";
  if (/\b(bill|bills|tagihan)\b/i.test(question)) return "bills";
  if (/\b(analytics|analitik|laporan)\b/i.test(question)) return "analytics";
  if (/\b(goal|goals|tujuan|target tabungan)\b/i.test(question)) return "goals";
  if (
    /\b(allocation|allocations|financial plan|my plan|alokasi|rencana keuangan|rencana)\b/i.test(
      question,
    )
  )
    return "plan";
  if (/\b(ask fincheck|tanya fincheck|assistant|asisten)\b/i.test(question))
    return "assistant";
  if (
    /\b(transaction|transactions|transaksi|income|expense|pemasukan|pengeluaran)\b/i.test(
      question,
    )
  )
    return /\b(edit|delete|remove|ubah|hapus|mengubah|menghapus)\b/i.test(
      question,
    )
      ? "edit"
      : "add";
  return null;
}
