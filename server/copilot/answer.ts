import type { AppDatabase } from "../database.ts";
import { addDays, period, today } from "../../shared/dates.ts";
import type { CopilotAnswer, CopilotRequest } from "../../shared/copilot.ts";
import {
  explain,
  goalFundingPace,
  spendingRoom,
} from "../../shared/finance.ts";
import { formatDate, formatMoney, interpolate } from "../../shared/locale.ts";
import en from "../../src/i18n/locales/en/ui.json";
import id from "../../src/i18n/locales/id/ui.json";
import type { State } from "../app.ts";
import { simulateIncome, simulatePurchase } from "../autonomy.ts";
import { learningContext } from "../education.ts";
import { monthlySummary, sum, transactions, vector } from "../ledger.ts";
import { bills, planContext } from "../obligations.ts";
import { accountMovements, listAccounts } from "../account-store.ts";
import { accountFigures, isCredit } from "../../shared/accounts.ts";
import {
  isNextStepQuestion,
  productAnswer,
  replyLocale,
  suggestionReply,
} from "../product-help.ts";
import { intentFor, questionAmount, questionPeriod } from "./intent.ts";
import { corpusVersion, retrieveEducation } from "./knowledge.ts";
import { lookupTransactions } from "./transaction-lookup.ts";
import {
  parseFinancialQuery,
  type AssistantContext,
} from "./financial-query.ts";

const personal = new Set<CopilotAnswer["intent"]>([
  "summary",
  "accountBalance",
  "savings",
  "cashflow",
  "spending",
  "transactions",
  "emergency",
  "purchase",
  "income",
  "goals",
  "bills",
  "irregular",
  "next",
]);

export async function answerCopilot(
  request: CopilotRequest,
  {
    db,
    userId,
    load,
    search = retrieveEducation,
    previousQuery,
    rememberQuery,
  }: {
    db: AppDatabase;
    userId: string;
    load: () => State;
    search?: typeof retrieveEducation;
    previousQuery?: AssistantContext;
    rememberQuery?: (query?: AssistantContext) => void;
  },
): Promise<CopilotAnswer> {
  const { question } = request;
  const locale = replyLocale(question, request.locale);
  const copy: Record<string, string> = locale === "en-US" ? en : id;
  const t = (key: string, vars: Record<string, string | number> = {}) =>
    interpolate(copy["copilot." + key] ?? key, vars);
  const asOf = today();
  const investmentProduct =
    /\b(stocks?|shares?|bonds?|mutual funds?|saham|obligasi|reksa dana)\b/i.test(
      question,
    );
  const investmentAdvice =
    investmentProduct &&
    (/\b(which|recommend|best|should i buy|can i buy|buy now|sell now|mana|rekomendasi|terbaik|harus beli|beli sekarang|jual sekarang|kode saham)\b/i.test(
      question,
    ) ||
      /\b(current|latest|today|terkini|terbaru|hari ini|saat ini)\b/i.test(
        question,
      ));
  const vehicleFinance =
    /\b(?:car|vehicle|mobil|kendaraan)\b/i.test(question) &&
    /\b(?:finance|financing|loan|cicilan|kredit)\b/i.test(question);
  const routed =
    investmentAdvice || vehicleFinance ? "education" : intentFor(question);
  const guide = ["help", "education"].includes(routed)
    ? productAnswer(question, locale)
    : null;
  const otherGoal =
    previousQuery?.intent === "goals" &&
    /^(?:what about my other goal|how about my other goal|kalau tujuan (?:saya )?yang lain|bagaimana dengan tujuan (?:saya )?yang lain)[?!.\s]*$/i.test(
      question,
    );
  const structured =
    !guide &&
    !investmentAdvice &&
    (["spending", "cashflow", "education"].includes(routed) ||
      (routed === "transactions" &&
        /\b(?:how much did i spend on|berapa.{0,30}(?:pengeluaran|belanja|habis))\b/i.test(
          question,
        )))
      ? parseFinancialQuery(
          question,
          asOf,
          request.period,
          previousQuery?.intent === "goals" ? undefined : previousQuery,
          request.clarify?.kind === "range"
            ? { start: request.clarify.start, end: request.clarify.end }
            : undefined,
        )
      : undefined;
  const query =
    routed === "transactions" && !structured?.category ? undefined : structured;
  const intent = guide
    ? "help"
    : otherGoal
      ? "goals"
      : query?.intent === "incomeHistory"
        ? "cashflow"
        : (query?.intent ?? routed);
  const answer: CopilotAnswer = {
    mode: "local",
    intent,
    locale,
    asOf,
    corpusVersion,
    fragments: [],
    sources: [],
    unknowns: [],
    links: [],
  };
  const say = (
    text: string,
    kind: CopilotAnswer["fragments"][number]["kind"] = "suggestion",
  ) => answer.fragments.push({ kind, text });
  const link = (href: string, label: string) =>
    answer.links.push({ href, label });
  const missing = (key: string) => {
    answer.unknowns.push(key);
    say(t(key), "limitation");
  };
  const metric = (
    label: string,
    value: number,
    unit?: "months" | "days" | "count",
  ) => {
    answer.result ??= { metrics: [] };
    answer.result.metrics.push({ label, value, ...(unit ? { unit } : {}) });
  };

  if (personal.has(intent) && !request.consent.personalContext) {
    if (intent === "emergency" || intent === "irregular") {
      const topic = intent === "emergency" ? "emergency" : "irregular";
      addSources(answer, search(question, topic).slice(0, 1), t("readLesson"));
    }
    missing("personalOff");
    return answer;
  }
  rememberQuery?.(query);
  if (query) {
    if (!query.range) {
      missing("periodNeeded");
      answer.clarification = "period";
      return answer;
    }
    const { start, end } = query.range;
    const rangeLabel = (range: { start: string; end: string }) =>
      formatDate(range.start, locale) + " – " + formatDate(range.end, locale);
    const totals = (range: { start: string; end: string }) =>
      db
        .prepare(
          `SELECT COUNT(*) count, COALESCE(MAX(estimated_date), 0) estimated,
      COALESCE(SUM(CASE WHEN kind = 'income' THEN amount ELSE 0 END), 0) income,
      COALESCE(SUM(CASE WHEN kind = 'expense' THEN amount ELSE 0 END), 0) expenses
      FROM transactions WHERE user_id = ? AND voided = 0
      AND kind IN ('income', 'expense') AND transaction_date BETWEEN ? AND ?
       AND (CAST(? AS TEXT) IS NULL OR (kind = 'expense' AND category = ?))`,
        )
        .get(
          userId,
          range.start,
          range.end,
          query.category ?? null,
          query.category ?? null,
        ) as {
        count: number;
        estimated: number;
        income: number;
        expenses: number;
      };
    const result = totals(query.range);
    answer.period = rangeLabel(query.range);
    answer.financeRevision = load().revision;
    const categoryLabel = query.category
      ? (copy["category." + query.category] ?? copy["v2." + query.category])
      : undefined;
    say(t("dateRangeResult", { period: answer.period }), "fact");
    if (!result.count) missing("emptyRange");
    else if (query.intent === "spending") {
      metric(categoryLabel ?? t("expenses"), result.expenses);
      if (query.category) metric(t("transactionCount"), result.count, "count");
      if (!query.category) {
        const top = db
          .prepare(
            `SELECT category, SUM(amount) amount FROM transactions
           WHERE user_id = ? AND voided = 0 AND kind = 'expense'
             AND transaction_date BETWEEN ? AND ?
           GROUP BY category ORDER BY amount DESC, category LIMIT 3`,
          )
          .all(userId, start, end) as { category: string; amount: number }[];
        for (const row of top)
          metric(
            copy["category." + row.category] ??
              copy["v2." + row.category] ??
              t("other"),
            row.amount,
          );
      }
    } else if (query.intent === "incomeHistory") {
      metric(t("income"), result.income);
      if (query.incomeBreakdown) {
        const sources = db
          .prepare(
            `SELECT category, SUM(amount) amount FROM transactions
           WHERE user_id = ? AND voided = 0 AND kind = 'income'
             AND transaction_date BETWEEN ? AND ?
           GROUP BY category ORDER BY amount DESC, category LIMIT 5`,
          )
          .all(userId, start, end) as { category: string; amount: number }[];
        for (const row of sources)
          metric(copy["v2." + row.category] ?? t("other"), row.amount);
      }
    } else {
      metric(t("income"), result.income);
      metric(t("expenses"), result.expenses);
      metric(t("net"), result.income - result.expenses);
    }
    const origin = db
      .prepare(
        "SELECT recording_start,legacy FROM ledger_origins WHERE user_id=?",
      )
      .get(userId) as { recording_start: string; legacy: number } | undefined;
    const incomplete =
      !origin ||
      !!origin.legacy ||
      !!result.estimated ||
      start < origin.recording_start ||
      end === asOf;
    if (incomplete) missing("periodPartial");
    if (query.incomeAverage) {
      const months =
        (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
        Number(end.slice(5, 7)) -
        Number(start.slice(5, 7)) +
        1;
      if (
        incomplete ||
        months < 2 ||
        start.slice(-2) !== "01" ||
        end !== period(end.slice(0, 7)).end
      )
        missing("incomeHistoryNeeded");
      else
        metric(t("averageRecordedIncome"), Math.round(result.income / months));
    }
    if (query.compare) {
      const previousMonth = period(start.slice(0, 7)).previous;
      const previous = query.comparison ?? period(previousMonth);
      if (
        incomplete ||
        previous.end === asOf ||
        previous.start < (origin?.recording_start ?? asOf)
      )
        missing("comparisonIncomplete");
      else {
        const earlier = totals(previous);
        if (earlier.estimated) missing("comparisonIncomplete");
        else {
          const value =
            query.intent === "spending"
              ? result.expenses - earlier.expenses
              : query.intent === "incomeHistory"
                ? result.income - earlier.income
                : result.income -
                  result.expenses -
                  (earlier.income - earlier.expenses);
          metric(t("rangeDifference", { period: rangeLabel(previous) }), value);
        }
      }
    }
    link("/transactions?month=" + end.slice(0, 7), t("openHistory"));
    return answer;
  }

  switch (intent) {
    case "help":
      say(guide ?? t("help"), "fact");
      link("/help", t("openHelp"));
      return answer;
    case "draft":
      say(t("draft"));
      link("/transactions/new", t("openEntry"));
      return answer;
    case "unsupported":
      missing("unsupported");
      return answer;
    case "education": {
      if (vehicleFinance) {
        missing("vehicleFinanceUnavailable");
        addSources(
          answer,
          search("debt affordability rasio cicilan", "debt").slice(0, 1),
          t("readLesson"),
        );
        link("/assistant/simulation?type=purchase", t("openPurchase"));
        return answer;
      }
      if (
        investmentAdvice ||
        /\b(crypto|kripto)\b/i.test(question) ||
        (/\b(lps|insurance rate|interest rate|bunga penjaminan|penjaminan simpanan)\b/i.test(
          question,
        ) &&
          /\b(current|latest|today|right now|saat ini|terkini|hari ini|terbaru|berapa persen)\b/i.test(
            question,
          )) ||
        (/\b(inflation|inflasi)\b/i.test(question) &&
          /\b(current|latest|today|right now|saat ini|terkini|hari ini|terbaru|bulan ini)\b/i.test(
            question,
          ))
      ) {
        missing("noSource");
        return answer;
      }
      const passages = search(question).slice(0, 2);
      if (!passages.length) {
        missing("noSource");
        link("/learn", t("openLearn"));
        return answer;
      }
      addSources(answer, passages, t("readLesson"));
      return answer;
    }
  }

  const state = load();
  answer.financeRevision = state.revision;
  switch (intent) {
    case "accountBalance": {
      const accounts = listAccounts(db, userId);
      const normalize = (value: string) => value.normalize("NFKC").toLowerCase().trim();
      const q = normalize(question);
      const named = q.match(/["“]([^"”]+)["”]/)?.[1];
      const names = named ? accounts.filter(account => normalize(account.name) === named) : accounts.filter(account => {
        const name = normalize(account.name);
        return name.length >= 3 && (` ${q.replace(/[^\p{L}\p{N}]+/gu, " ")} `).includes(` ${name.replace(/[^\p{L}\p{N}]+/gu, " ")} `);
      });
      const kind = /\b(credit card|kartu kredit)\b/.test(q) ? "credit" : /\b(debit|kartu debit)\b/.test(q) ? "debit" : /\b(savings|tabungan)\b/.test(q) ? "savings" : /\b(cash|tunai)\b/.test(q) ? "cash" : null;
      const matching = named || names.length ? names : accounts.filter(account => !kind || account.kind === kind);
      if (matching.length !== 1) {
        missing(matching.length ? "pickAccountBalance" : "accountBalanceMissing");
        for (const account of matching.slice(0, 5)) link(`/accounts/${account.id}`, account.name || t(`balanceKind_${account.kind}`));
        link("/accounts", t("openMoneyAccounts"));
        break;
      }
      const [account] = matching;
      const name = account.name || t(`balanceKind_${account.kind}`);
      const figures = accountFigures(account, accountMovements(db, userId), asOf.slice(0, 7), asOf);
      if (isCredit(account)) {
        metric(t("accountOwed"), figures.owed);
        if (figures.available !== null) metric(t("accountLimitRemaining"), figures.available);
      } else metric(t("accountRecordedBalance"), figures.balance);
      say(t("accountRecordedAsOf", { account: name, date: formatDate(asOf, locale) }), "fact");
      link(`/accounts/${account.id}`, name);
      break;
    }
    case "transactions": {
      const found = lookupTransactions(
        db,
        userId,
        question,
        asOf,
        request.period,
      );
      if (!found) {
        missing("transactionDetailsNeeded");
        break;
      }
      if (found.month) answer.period = found.month;
      if (found.rows.length === 0) {
        missing("transactionNotFound");
        break;
      }
      if (found.order === "first" && found.month) {
        const periodLabel = found.day
          ? formatDate(found.day, locale)
          : new Intl.DateTimeFormat(locale, {
              month: "long",
              year: "numeric",
              timeZone: "Asia/Jakarta",
            }).format(new Date(found.month + "-01"));
        say(t("firstTransactionIn", { period: periodLabel }), "fact");
      }
      for (const row of found.rows) {
        const category = copy["v2." + row.category] ?? t("other");
        say(
          t("transactionFact", {
            description: row.description || category,
            category,
            date: formatDate(row.transaction_date, locale),
            type: copy["v2." + row.kind],
            amount: formatMoney(row.amount, locale),
          }),
          "fact",
        );
        if (row.estimated_date)
          say(t("transactionEstimatedDate"), "limitation");
      }
      if (found.more) missing("transactionMoreMatches");
      const months = new Set(
        found.rows.map((row) => row.transaction_date.slice(0, 7)),
      );
      const month = found.month ?? (months.size === 1 ? [...months][0] : null);
      link(
        month ? "/transactions?month=" + month : "/transactions",
        t("openTransactionHistory"),
      );
      break;
    }
    case "summary": {
      const { plan } = planContext(
        db,
        userId,
        state,
        0,
        state.profile.horizonDays,
      );
      say(t("summary"), "fact");
      metric(t("recorded"), sum(vector(state)));
      metric(
        t("spendable"),
        spendingRoom(state.balances.flexible, plan.shortfall, state.uncovered),
      );
      metric(t("unallocated"), state.balances.unallocated ?? 0);
      if (plan.shortfall) metric(t("needGap"), plan.shortfall);
      break;
    }
    case "savings": {
      const plan = planContext(
        db,
        userId,
        state,
        0,
        state.profile.horizonDays,
      ).plan;
      metric(
        t("spendable"),
        spendingRoom(state.balances.flexible, plan.shortfall, state.uncovered),
      );
      if (plan.shortfall) metric(t("needGap"), plan.shortfall);
      let month = period(asOf.slice(0, 7)).previous;
      const cashFlow: number[] = [];
      for (let i = 0; i < 3; i++) {
        const completed = monthlySummary(db, userId, month);
        if (!completed.incomplete && completed.income > 0)
          cashFlow.push(completed.netCashFlow);
        month = completed.previousMonth;
      }
      if (cashFlow.length < 3) missing("incomeHistoryNeeded");
      else {
        cashFlow.sort((a, b) => a - b);
        metric(t("savingsEstimate"), Math.max(0, cashFlow[1]));
        say(t("savingsAssumptions"), "limitation");
      }
      link("/plan", t("openPlan"));
      break;
    }
    case "spending":
    case "cashflow": {
      const month = questionPeriod(question, asOf, request.period);
      if (!month) {
        missing("periodNeeded");
        break;
      }
      const report = monthlySummary(db, userId, month);
      answer.period = month;
      if (!report.income && !report.expenses) missing("emptyPeriod");
      else {
        say(t("periodRecorded", { period: month }), "fact");
        metric(t("income"), report.income);
        metric(t("expenses"), report.expenses);
        metric(t("net"), report.netCashFlow);
        if (intent === "spending")
          for (const [category, amount] of Object.entries(report.categories)
            .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
            .slice(0, 3))
            metric(
              copy["category." + category] ??
                copy["v2." + category] ??
                t("other"),
              amount,
            );
      }
      if (report.incomplete || month === asOf.slice(0, 7))
        missing("periodPartial");
      if (
        /\b(compare|comparison|vs|bandingkan|perbandingan)\b/i.test(question)
      ) {
        const previous = monthlySummary(db, userId, report.previousMonth);
        if (
          report.incomplete ||
          previous.incomplete ||
          month === asOf.slice(0, 7)
        )
          missing("comparisonIncomplete");
        else
          metric(
            t("netDifference", { period: previous.month }),
            report.netCashFlow - previous.netCashFlow,
          );
      }
      link("/transactions?month=" + month, t("openHistory"));
      break;
    }
    case "emergency": {
      say(t("emergency"), "fact");
      metric(t("reserve"), state.balances.emergency);
      if (state.profile.monthlyEssentials > 0) {
        const target =
          state.profile.monthlyEssentials * state.profile.emergencyMonths;
        metric(t("monthlyEssentials"), state.profile.monthlyEssentials);
        metric(t("target"), target);
        metric(t("goalGap"), Math.max(0, target - state.balances.emergency));
        metric(
          t("coverage"),
          state.balances.emergency / state.profile.monthlyEssentials,
          "months",
        );
      } else missing("essentialsNeeded");
      addSources(
        answer,
        search("emergency fund dana darurat", "emergency"),
        t("readLesson"),
      );
      break;
    }
    case "purchase": {
      const amount =
        request.clarify?.kind === "amount"
          ? request.clarify.amount
          : questionAmount(question);
      if (amount === null) {
        missing("amountNeeded");
        answer.clarification = "amount";
        break;
      }
      const result = simulatePurchase(db, userId, state, amount);
      say(
        t(result.shortfall ? "purchaseGap" : "purchaseCovered"),
        "calculation",
      );
      metric(t("purchaseCost"), result.cost);
      metric(t("spendable"), result.availableForPurchase);
      if (result.essentialFundingShortfall)
        metric(t("needGap"), result.essentialFundingShortfall);
      metric(t("purchaseGapLabel"), result.shortfall);
      if (/\b(car|vehicle|mobil|kendaraan)\b/i.test(question))
        say(t("purchaseVehicleScope"), "limitation");
      if (!state.profile.monthlyEssentials) missing("essentialsNeeded");
      link("/assistant/simulation?type=purchase", t("openPurchase"));
      break;
    }
    case "income": {
      const amount = questionAmount(question);
      if (amount === null) {
        missing("amountNeeded");
        break;
      }
      const horizons = [
        ...new Set(
          [...question.matchAll(/\b(\d+)\s*(?:days?|hari)\b/gi)].map((m) =>
            Number(m[1]),
          ),
        ),
      ];
      if (horizons.length > 1 || horizons.some((n) => n < 1 || n > 365)) {
        missing("horizonNeeded");
        break;
      }
      const days = horizons[0] ?? state.profile.horizonDays;
      const { plan, covered } = simulateIncome(db, userId, state, {
        amount,
        days,
      });
      say(explain(plan, locale), "calculation");
      metric(t("income"), amount);
      metric(t("horizon"), days, "days");
      metric(t("monthlyEssentials"), state.profile.monthlyEssentials);
      metric(t("essentials"), plan.essentials);
      metric(t("reserve"), plan.emergency);
      metric(
        t("goals"),
        plan.goals.reduce((total, goal) => total + goal.amount, 0),
      );
      metric(t("flexible"), plan.flexible);
      metric(t("unallocated"), plan.unallocated ?? 0);
      metric(t("covered"), covered);
      metric(t("needGap"), plan.shortfall);
      if (!state.profile.monthlyEssentials) missing("essentialsNeeded");
      link("/assistant/simulation", t("openSimulation"));
      break;
    }
    case "goals": {
      const goals = state.goals.filter(
        (g) => !g.status || g.status === "active",
      );
      const q = question.normalize("NFKC").toLocaleLowerCase();
      const matches = goals.filter((goal) => {
        const name = goal.name.trim().normalize("NFKC").toLocaleLowerCase();
        return (
          name.length > 0 &&
          new RegExp(
            "(?:^|[^\\p{L}\\p{N}])" +
              name.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&") +
              "(?:$|[^\\p{L}\\p{N}])",
            "u",
          ).test(q)
        );
      });
      const alternatives = otherGoal
        ? goals.filter(({ id }) => id !== previousQuery.goalId)
        : goals;
      const goal = otherGoal
        ? alternatives.length === 1
          ? alternatives[0]
          : undefined
        : matches.length === 1
          ? matches[0]
          : goals.length === 1 &&
              /\b(my goal|tujuan saya|target saya)\b/i.test(question)
            ? goals[0]
            : undefined;
      if (!goal) {
        missing("goalNeeded");
        answer.suggestedQuestions = alternatives
          .slice(0, 5)
          .map(({ name }) => t("askGoal", { name }));
      } else {
        rememberQuery?.({ intent: "goals", goalId: goal.id });
        say(t("goalSummary", { name: goal.name }), "fact");
        metric(t("target"), goal.target);
        metric(t("saved"), goal.saved);
        metric(t("goalGap"), Math.max(0, goal.target - goal.saved));
        if (goal.deadline)
          say(
            t("goalDeadline", { date: formatDate(goal.deadline, locale) }),
            "limitation",
          );
        const lastReceipt = transactions(db, userId)
          .filter((row) => row.kind === "income" && !row.voided)
          .at(-1);
        const { needed, planned } = goalFundingPace(
          goal,
          asOf,
          lastReceipt?.plan
            ? {
                days: lastReceipt.plan.days,
                amount: lastReceipt.deltas["goal:" + goal.id] ?? 0,
              }
            : undefined,
        );
        if (needed !== null) {
          metric(t("goalMonthlyNeed"), needed);
          if (planned !== null) metric(t("goalLastPlanPace"), planned);
        }
      }
      link("/goals", t("openGoals"));
      break;
    }
    case "bills": {
      const until = addDays(asOf, 30);
      const open = bills(db, userId, addDays(asOf, -365), until).filter(
        (b) => b.remaining > 0,
      );
      say(t("billsSummary", { date: formatDate(until, locale) }), "fact");
      metric(
        t("billOutstanding"),
        open.reduce((n, b) => n + b.remaining, 0),
      );
      metric(
        t("billUnfunded"),
        open.reduce((n, b) => n + b.unfunded, 0),
      );
      for (const bill of open.slice(0, 3))
        say(
          t("billDue", {
            name: bill.name,
            date: formatDate(bill.dueDate, locale),
            amount: formatMoney(bill.remaining, locale),
          }),
          "fact",
        );
      link("/bills", t("openBills"));
      break;
    }
    case "irregular": {
      let month = period(asOf.slice(0, 7)).previous;
      const observed = [];
      for (let i = 0; i < 4; i++) {
        const report = monthlySummary(db, userId, month);
        if (!report.incomplete) observed.unshift(report);
        month = period(month).previous;
      }
      if (observed.length < 3) missing("incomeHistoryNeeded");
      else {
        say(t("incomeHistory"), "fact");
        for (const record of observed) metric(record.month, record.income);
      }
      addSources(
        answer,
        search("irregular income freelance", "irregular"),
        t("readLesson"),
      );
      link("/assistant/simulation", t("openSimulation"));
      break;
    }
    case "next": {
      const learning = learningContext(db, userId, state);
      const next = suggestionReply(
        isNextStepQuestion(question) ? question : "what should i do next",
        locale,
        learning.suggestions[0],
        {
          hasHistory: learning.hasHistory,
          shortfall: learning.recentShortfall,
        },
      );
      if (!next) break;
      say(next.answer);
      for (const item of next.links) link(item.href, copy[item.labelKey]);
      break;
    }
  }
  return answer;
}

type Evidence = ReturnType<typeof retrieveEducation>;
function addSources(
  answer: CopilotAnswer,
  passages: Evidence,
  lessonLabel: string,
) {
  if (passages.length) answer.mode = "grounded";
  for (const { id, text, source, lesson } of passages) {
    answer.sources.push({ id, ...source });
    answer.fragments.push({
      kind: "principle",
      text: text[answer.locale],
      evidenceIds: [id],
    });
    answer.links.push({ href: "/learn/" + lesson, label: lessonLabel });
  }
}
