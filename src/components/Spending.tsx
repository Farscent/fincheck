import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Gauge } from "lucide-react";
import { api } from "../api";
import { t, useLocale } from "../i18n";
import { today } from "../../shared/dates";
import { EXPENSE_CATEGORIES, type LimitStatus } from "../../shared/accounts";
import { Link, navigate, returnTo, useLocation } from "../routes";
import { Amount } from "./Amount";
import { VError, code, money } from "./UX";
import { MonthControl } from "./TransactionsV2";
import { accountName, useAccounts } from "./account-ui";

export type LimitRow = {
  category: string;
  amount: number;
  spent: number;
  remaining: number;
  ratio: number;
  expected: number;
  status: LimitStatus;
};
export type Limits = {
  month: string;
  limits: LimitRow[];
  daily: { safe: number; perDay: number; daysLeft: number };
};
type Spending = {
  month: string;
  total: number;
  income: number;
  categories: { category: string; amount: number }[];
  days: { date: string; amount: number; count: number }[];
  dailyAverage: number;
  elapsedDays: number;
  today: { amount: number; count: number };
  previousTotal: number;
  previousPartial: boolean;
  change: number | null;
};

function useFetched<T>(path: string, revision: number) {
  const [result, setResult] = useState<{ data?: T; error?: string }>({});
  useEffect(() => {
    let active = true;
    api<T>(path)
      .then((data) => {
        if (active) setResult({ data });
      })
      .catch((e) => {
        if (active) setResult((previous) => ({ ...previous, error: code(e) }));
      });
    return () => {
      active = false;
    };
  }, [path, revision]);
  return result;
}
export const useLimits = (revision: number, month?: string) =>
  useFetched<Limits>(`/limits${month ? `?month=${month}` : ""}`, revision);

const monthPattern = /^(19\d\d|20\d\d|2100)-(0[1-9]|1[0-2])$/;
const compact = (locale: string, n: number) =>
  new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);

/** Stable colors per category so a slice keeps its color between months. */
const categoryIndex = (category: string) =>
  Math.max(0, (EXPENSE_CATEGORIES as readonly string[]).indexOf(category));

function Donut({ data, locale }: { data: Spending; locale: string }) {
  const radius = 42,
    circumference = 2 * Math.PI * radius,
    gap = data.categories.length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <div className="spend-donut">
      <svg viewBox="0 0 100 100" role="img" aria-label={t("spend.donutLabel")}>
        <circle className="spend-donut-track" cx="50" cy="50" r={radius} />
        {data.categories.map((row) => {
          const length = (row.amount / data.total) * circumference;
          const slice = Math.max(0, length - gap);
          const node = (
            <circle
              key={row.category}
              cx="50"
              cy="50"
              r={radius}
              className="spend-slice"
              data-c={categoryIndex(row.category)}
              strokeDasharray={`${slice} ${circumference - slice}`}
              strokeDashoffset={-offset}
            />
          );
          offset += length;
          return node;
        })}
      </svg>
      <div className="spend-donut-center">
        <small>{t("spend.total")}</small>
        <strong>{compact(locale, data.total)}</strong>
      </div>
    </div>
  );
}

function Calendar({ data, locale }: { data: Spending; locale: string }) {
  const [year, month] = data.month.split("-").map(Number);
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const max = Math.max(0, ...data.days.map((d) => d.amount));
  const weekday = (i: number) =>
    new Intl.DateTimeFormat(locale, {
      weekday: "narrow",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(2024, 0, 1 + i)));
  const full = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return (
    <div className="spend-cal-wrap">
      <ol className="spend-cal-head" aria-hidden="true">
        {Array.from({ length: 7 }, (_, i) => (
          <li key={i}>{weekday(i)}</li>
        ))}
      </ol>
      <ol className="spend-cal" aria-label={t("spend.calendarLabel")}>
        {Array.from({ length: lead }, (_, i) => (
          <li key={`gap-${i}`} aria-hidden="true" />
        ))}
        {data.days.map((day) => {
          const level =
            day.amount && max ? Math.ceil((day.amount / max) * 4) : 0;
          return (
            <li
              key={day.date}
              data-level={level}
              data-today={day.date === today() || undefined}
              aria-label={`${full.format(new Date(day.date + "T00:00:00Z"))}: ${
                day.amount ? money(day.amount) : t("spend.noSpending")
              }`}
            >
              <span>{Number(day.date.slice(8))}</span>
              {day.amount > 0 && <small>{compact(locale, day.amount)}</small>}
            </li>
          );
        })}
      </ol>
      <p className="spend-cal-key" aria-hidden="true">
        <span>{t("spend.lighter")}</span>
        {[1, 2, 3, 4].map((l) => (
          <i key={l} data-level={l} />
        ))}
        <span>{t("spend.heavier")}</span>
      </p>
    </div>
  );
}

const statusKey: Record<LimitStatus, string> = {
  within: "spend.statusWithin",
  ahead: "spend.statusAhead",
  exceeded: "spend.statusExceeded",
};
export function LimitList({ limits }: { limits: LimitRow[] }) {
  return (
    <ul className="spend-limits">
      {limits.map((row) => (
        <li key={row.category} data-status={row.status}>
          <div>
            <span>{t(`v2.${row.category}`)}</span>
            <strong>
              {money(row.spent)} <small>/ {money(row.amount)}</small>
            </strong>
          </div>
          <progress
            max={row.amount}
            value={Math.min(row.spent, row.amount)}
            aria-label={t(`v2.${row.category}`)}
          />
          <p>
            <span className="spend-status">{t(statusKey[row.status])}</span>
            <span>
              {row.remaining >= 0
                ? t("spend.left", { amount: money(row.remaining) })
                : t("spend.over", { amount: money(-row.remaining) })}
            </span>
          </p>
        </li>
      ))}
    </ul>
  );
}

export function LimitsPanel({ revision }: { revision: number }) {
  const { data, error } = useLimits(revision);
  return (
    <section className="panel">
      <div className="ux-row">
        <h2>{t("acct.limitsTitle")}</h2>
        <Link className="text-button" href="/plan/limits?from=/plan">
          {t(data?.limits.length ? "spend.editLimits" : "spend.setLimits")}{" "}
          <ArrowRight size={16} />
        </Link>
      </div>
      <VError error={error ?? ""} />
      {data && !data.limits.length && (
        <p className="muted">{t("spend.limitsEmpty")}</p>
      )}
      {data && data.limits.length > 0 && <LimitList limits={data.limits} />}
    </section>
  );
}

export function SpendingInsights({ revision }: { revision: number }) {
  const locale = useLocale();
  const { search } = useLocation();
  const asked = search.get("month");
  const month = asked && monthPattern.test(asked) ? asked : today().slice(0, 7);
  const [accountId, setAccountId] = useState("");
  const accounts = useAccounts(revision).data;
  const spending = useFetched<Spending>(
    `/spending?month=${month}${accountId ? `&accountId=${accountId}` : ""}`,
    revision,
  );
  const limits = useLimits(revision, month);
  const data = spending.data?.month === month ? spending.data : undefined;
  const active = accounts?.accounts.filter((a) => !a.archived) ?? [];
  return (
    <section
      className="studio-chart-panel spend-panel"
      aria-labelledby="spend-title"
    >
      <div className="ux-row spend-head">
        <h2 id="spend-title">{t("spend.title")}</h2>
        <div className="spend-controls">
          {active.length > 1 && (
            <label className="field spend-account">
              <span>{t("acct.field.account")}</span>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">{t("spend.allAccounts")}</option>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {accountName(a)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <MonthControl
            month={month}
            setMonth={(m) =>
              navigate(`/analytics?month=${m}`, {
                replace: true,
                keepScroll: true,
              })
            }
          />
        </div>
      </div>
      <VError error={spending.error ?? ""} />
      {!data && !spending.error && <p role="status">{t("ux.loading")}</p>}
      {data && data.total === 0 && (
        <div className="studio-chart-empty">
          <Gauge size={26} aria-hidden="true" />
          <p>{t("studio.noSpending")}</p>
          <Link href="/transactions/new?from=/analytics">
            {t("ux.addTransaction")} <ArrowRight size={16} />
          </Link>
        </div>
      )}
      {data && data.total > 0 && (
        <>
          <div className="spend-grid">
            <div className="spend-breakdown">
              <Donut data={data} locale={locale} />
              <ul className="spend-legend">
                {data.categories.map((row) => (
                  <li key={row.category}>
                    <i
                      data-c={categoryIndex(row.category)}
                      aria-hidden="true"
                    />
                    <span>{t(`v2.${row.category}`)}</span>
                    <small>
                      {Math.round((row.amount / data.total) * 100)}%
                    </small>
                    <strong>{money(row.amount)}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <div className="spend-side">
              <dl className="spend-stats">
                {month === today().slice(0, 7) && (
                  <div>
                    <dt>{t("spend.today")}</dt>
                    <dd>{money(data.today.amount)}</dd>
                    <small>
                      {t("spend.transactions", { count: data.today.count })}
                    </small>
                  </div>
                )}
                <div>
                  <dt>{t("spend.dailyAverage")}</dt>
                  <dd>{money(data.dailyAverage)}</dd>
                  <small>
                    {t("spend.overDays", { count: data.elapsedDays })}
                  </small>
                </div>
                <div>
                  <dt>{t("spend.vsLast")}</dt>
                  <dd>
                    {data.change === null ? (
                      "—"
                    ) : (
                      <span
                        className="spend-delta"
                        data-tone={data.change > 0 ? "up" : "down"}
                      >
                        {data.change > 0 ? (
                          <ArrowUpRight size={15} aria-hidden="true" />
                        ) : (
                          <ArrowDownRight size={15} aria-hidden="true" />
                        )}
                        {Math.abs(data.change)}%
                      </span>
                    )}
                  </dd>
                  <small>
                    {data.previousPartial
                      ? t("spend.previousSoFar", {
                          amount: money(data.previousTotal),
                        })
                      : money(data.previousTotal)}
                  </small>
                </div>
              </dl>
              <Calendar data={data} locale={locale} />
            </div>
          </div>
        </>
      )}
      <div className="spend-limits-block">
        <div className="ux-row">
          <h3>{t("acct.limitsTitle")}</h3>
          <Link className="text-button" href="/plan/limits?from=/analytics">
            {t(
              limits.data?.limits.length
                ? "spend.editLimits"
                : "spend.setLimits",
            )}{" "}
            <ArrowRight size={16} />
          </Link>
        </div>
        {limits.data && limits.data.limits.length > 0 ? (
          <LimitList limits={limits.data.limits} />
        ) : (
          <p className="muted">{t("spend.limitsEmpty")}</p>
        )}
      </div>
    </section>
  );
}

export function LimitsForm({
  revision,
  origin,
  done,
}: {
  revision: number;
  origin: string;
  done: () => void;
}) {
  const { data, error: loadError } = useLimits(revision);
  const [values, setValues] = useState<Record<string, string>>({});
  const [seeded, setSeeded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!data || seeded) return;
    setValues(
      Object.fromEntries(
        data.limits.map((l) => [l.category, String(l.amount)]),
      ),
    );
    setSeeded(true);
  }, [data, seeded]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !data) return;
    setBusy(true);
    setError("");
    try {
      const before = new Map(data.limits.map((l) => [l.category, l.amount]));
      for (const category of EXPENSE_CATEGORIES) {
        const next = Number(values[category] ?? 0) || 0;
        if (next !== (before.get(category) ?? 0))
          await api("/limits", { category, amount: next });
      }
      done();
    } catch (e) {
      setError(code(e));
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return loadError ? (
      <VError error={loadError} />
    ) : (
      <p role="status">{t("ux.loading")}</p>
    );
  return (
    <section className="panel ux-form-page" aria-label={t("acct.limitsTitle")}>
      <div className="ux-sheet-body">
        <p className="fine">{t("spend.limitsHelp")}</p>
        <form className="ux-form" onSubmit={submit}>
          <fieldset disabled={busy}>
            {EXPENSE_CATEGORIES.map((category) => (
              <label className="field ux-inline-field" key={category}>
                <span>{t(`v2.${category}`)}</span>
                <Amount
                  min={0}
                  required={false}
                  value={values[category] ?? ""}
                  onChange={(v) => setValues({ ...values, [category]: v })}
                  aria-label={t(`v2.${category}`)}
                />
              </label>
            ))}
          </fieldset>
          <p className="fine">{t("spend.limitsFooter")}</p>
          <VError error={error} />
          <div className="ux-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => returnTo(origin)}
            >
              {t("ux.cancel")}
            </button>
            <button className="button primary" disabled={busy}>
              {busy ? t("ui.processing") : t("acct.saveChanges")}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
