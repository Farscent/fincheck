import { useState, type FormEvent } from "react";
import { BookOpen, ShieldCheck } from "lucide-react";
import { api } from "../api";
import { t, getLocale } from "../i18n";
import { Link } from "../routes";
import { formatDate, formatMoney } from "../../shared/locale";
import { period, today } from "../../shared/dates";
import { Amount, readAmount } from "./Amount";
import {
  copilotDisclosureVersion,
  type CopilotAnswer,
  type CopilotClarification,
} from "../../shared/copilot";
import { VError, code } from "./UX";

export function PurchaseSimulation({ offline }: { offline: boolean }) {
  const [result, setResult] = useState<{
    cost: number;
    availableForPurchase: number;
    shortfall: number;
    essentialFundingShortfall: number;
    asOf: string;
  }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || offline) return;
    const amount = readAmount(new FormData(event.currentTarget).get("amount"));
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      setResult(await api("/simulations/purchase", { amount }));
    } catch (failure) {
      setError(code(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel studio-inline-example">
      <h2>{t("copilot.openPurchase")}</h2>
      <p>{t("simulation.disclaimer")}</p>
      <form onSubmit={submit}>
        <label>
          {t("copilot.purchaseCost")}
          <Amount name="amount" disabled={busy} />
        </label>
        <button className="button secondary" disabled={busy || offline}>
          {t(busy ? "ui.calculating" : "simulation.update")}
        </button>
        <VError error={error} />
      </form>
      {result && (
        <div className="verified-result" role="status">
          <p>
            {t(
              result.shortfall
                ? "copilot.purchaseGap"
                : "copilot.purchaseCovered",
            )}
          </p>
          <dl>
            <dt>{t("copilot.purchaseCost")}</dt>
            <dd>{formatMoney(result.cost, getLocale())}</dd>
            <dt>{t("copilot.spendable")}</dt>
            <dd>{formatMoney(result.availableForPurchase, getLocale())}</dd>
            <dt>{t("copilot.needGap")}</dt>
            <dd>
              {formatMoney(result.essentialFundingShortfall, getLocale())}
            </dd>
            <dt>{t("copilot.purchaseGapLabel")}</dt>
            <dd>{formatMoney(result.shortfall, getLocale())}</dd>
          </dl>
          <small>
            {t("copilot.asOf", { date: formatDate(result.asOf, getLocale()) })}
          </small>
        </div>
      )}
    </section>
  );
}

export function Copilot({ offline }: { offline: boolean }) {
  const [question, setQuestion] = useState("");
  const [useRecords, setUseRecords] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [responses, setResponses] = useState<
    { id: string; question: string; answer: CopilotAnswer }[]
  >([]);
  async function ask(prompt: string, clarify?: CopilotClarification) {
    if (busy || offline || !prompt.trim()) return;
    setBusy(true);
    setError("");
    try {
      const answer = await api<CopilotAnswer>("/copilot/answer", {
        question: prompt,
        locale: getLocale(),
        clarify,
        consent: {
          personalContext: useRecords,
          disclosureVersion: copilotDisclosureVersion,
        },
      });
      setResponses((current) => [
        { id: crypto.randomUUID(), question: prompt, answer },
        ...current.slice(0, 7),
      ]);
      if (
        !answer.unknowns.some((key) =>
          [
            "personalOff",
            "amountNeeded",
            "periodNeeded",
            "horizonNeeded",
            "goalNeeded",
          ].includes(key),
        )
      )
        setQuestion("");
    } catch (failure) {
      setError(code(failure));
    } finally {
      setBusy(false);
    }
  }
  async function clear() {
    setBusy(true);
    setError("");
    try {
      await api("/copilot/reset", {});
      setResponses([]);
      setQuestion("");
    } catch (failure) {
      setError(code(failure));
    } finally {
      setBusy(false);
    }
  }
  const latest = responses[0];
  const clarification = latest?.answer.clarification;
  function chooseMonth(previous: boolean) {
    if (!latest) return;
    const asOf = today();
    const current = period(asOf.slice(0, 7));
    const selected = previous ? period(current.previous) : current;
    void ask(latest.question, {
      kind: "range",
      start: selected.start,
      end: previous ? selected.end : asOf,
    });
  }

  return (
    <div className="copilot-layout">
      <section className="panel copilot-main">
        <h2>{t("copilot.heading")}</h2>
        <p className="muted">{t("copilot.intro")}</p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void ask(question);
          }}
        >
          <label htmlFor="copilot-question">{t("copilot.question")}</label>
          <textarea
            id="copilot-question"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={t("copilot.placeholder")}
            rows={3}
            maxLength={1000}
            disabled={busy}
            required
          />
          <label className="consent">
            <input
              type="checkbox"
              checked={useRecords}
              onChange={(event) => setUseRecords(event.target.checked)}
              disabled={busy}
            />
            <span>{t("copilot.useRecords")}</span>
          </label>
          <VError error={error} />
          <button
            className="button primary"
            disabled={busy || offline || !question.trim()}
          >
            {t(busy ? "ui.preparing_an_explanation" : "ux.ask")}
          </button>
        </form>
        {latest && clarification && (
          <form
            key={latest.id}
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              void ask(
                latest.question,
                clarification === "amount"
                  ? { kind: "amount", amount: readAmount(fields.get("amount")) }
                  : {
                      kind: "range",
                      start: String(fields.get("start")),
                      end: String(fields.get("end")),
                    },
              );
            }}
          >
            <fieldset disabled={busy || offline}>
              <legend>
                {t(
                  clarification === "amount"
                    ? "copilot.clarifyAmount"
                    : "copilot.clarifyPeriod",
                )}
              </legend>
              {clarification === "amount" ? (
                <label className="field">
                  {t("copilot.purchaseCost")}
                  <Amount name="amount" />
                </label>
              ) : (
                <>
                  <div className="copilot-links">
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => chooseMonth(false)}
                    >
                      {t("copilot.thisMonth")}
                    </button>
                    <button
                      className="button secondary"
                      type="button"
                      onClick={() => chooseMonth(true)}
                    >
                      {t("copilot.lastMonth")}
                    </button>
                  </div>
                  <div className="form-grid">
                    <label className="field">
                      {t("copilot.dateFrom")}
                      <input name="start" type="date" required />
                    </label>
                    <label className="field">
                      {t("copilot.dateTo")}
                      <input name="end" type="date" required />
                    </label>
                  </div>
                </>
              )}
              <button className="button secondary">{t("ux.ask")}</button>
            </fieldset>
          </form>
        )}
        {latest && (
          <button
            type="button"
            className="text-button"
            disabled={busy || offline}
            onClick={() => void clear()}
          >
            {t("copilot.reset")}
          </button>
        )}
        {!!latest?.answer.suggestedQuestions?.length && (
          <div className="copilot-links">
            {latest.answer.suggestedQuestions.map((prompt) => (
              <button
                className="button secondary"
                type="button"
                disabled={busy || offline}
                key={prompt}
                onClick={() => void ask(prompt)}
              >
                {prompt}
              </button>
            ))}
          </div>
        )}
        <div
          className="messages copilot-answers"
          role="log"
          aria-live="polite"
          aria-relevant="additions"
        >
          {responses.map(({ id, question, answer }) => (
            <div key={id}>
              <p className="user-message">{question}</p>
              <div className="assistant-message" lang={answer.locale}>
                <strong>
                  {t(
                    answer.sources.length
                      ? "copilot.grounded"
                      : "copilot.local",
                  )}
                </strong>
                {answer.financeRevision !== undefined && (
                  <small className="copilot-as-of">
                    {t("copilot.asOf", {
                      date: formatDate(answer.asOf, answer.locale),
                    })}
                  </small>
                )}
                {answer.fragments.map((fragment, index) => (
                  <p key={index}>
                    {fragment.text}
                    {answer.sources.map(
                      (source, index) =>
                        fragment.evidenceIds?.includes(source.id) && (
                          <sup key={source.id}>
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={source.title}
                            >
                              {index + 1}
                            </a>
                          </sup>
                        ),
                    )}
                  </p>
                ))}
                {answer.result && (
                  <div className="verified-result">
                    <strong>{t("copilot.verified")}</strong>
                    <dl>
                      {answer.result.metrics.map(({ label, value, unit }) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>
                            {unit === "count"
                              ? new Intl.NumberFormat(answer.locale).format(
                                  value,
                                )
                              : unit
                                ? new Intl.NumberFormat(answer.locale, {
                                    style: "unit",
                                    unit: unit === "months" ? "month" : "day",
                                    unitDisplay: "long",
                                    maximumFractionDigits: 1,
                                  }).format(value)
                                : formatMoney(value, answer.locale)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
                {!!answer.sources.length && (
                  <details className="copilot-sources">
                    <summary>{t("copilot.sources")}</summary>
                    <ol>
                      {answer.sources.map((source) => (
                        <li key={source.id} id={id + "-" + source.id}>
                          <a href={source.url} target="_blank" rel="noreferrer">
                            {source.title}
                          </a>
                          <small>
                            {[
                              source.institution,
                              source.published,
                              source.section,
                              source.page,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </small>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
                <div className="copilot-links">
                  {answer.links.map(({ href, label }) => (
                    <Link key={href} className="text-button" href={href}>
                      {label}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
      <aside className="copilot-aside">
        <BookOpen size={20} aria-hidden="true" />
        <h3>{t("copilot.examples")}</h3>
        <div className="suggestions">
          {(
            [
              [
                "copilot.groupSpending",
                "copilot.exampleFood",
                "copilot.exampleTransaction",
              ],
              ["copilot.groupSavings", "copilot.exampleSavings"],
              ["copilot.groupPlanning", "copilot.exampleTwo"],
              ["copilot.groupLearning", "copilot.exampleOne"],
            ] as const
          ).map(([group, ...examples]) => (
            <div key={group}>
              <h4>{t(group)}</h4>
              {examples.map((key) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => setQuestion(t(key))}
                  disabled={busy}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          ))}
        </div>
        <ShieldCheck size={20} aria-hidden="true" />
        <p className="fine">{t("copilot.private")}</p>
      </aside>
    </div>
  );
}
