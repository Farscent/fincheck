import { useEffect, useState, type CSSProperties } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Waves,
} from "lucide-react";
import { api } from "../api";
import { t, useLocale } from "../i18n";
import { formatDate } from "../../shared/locale";
import { today } from "../../shared/dates";
import { Link, navigate } from "../routes";
import { VError, code, money } from "./UX";
import { Button, Card } from "./ui/primitives";
import { SpendingInsights } from "./Spending";
import type { cashFlowYear } from "../../server/analytics";

type CashFlow = ReturnType<typeof cashFlowYear>;
export function useCashFlow(
  revision: number,
  year = Number(today().slice(0, 4)),
) {
  const [result, setResult] = useState<{ data?: CashFlow; error?: string }>({});
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    setResult({});
    api<CashFlow>(`/analytics?year=${year}`).then(
      (data) => {
        if (active) setResult({ data });
      },
      (e) => {
        if (active) setResult({ error: code(e) });
      },
    );
    return () => {
      active = false;
    };
  }, [year, revision, retry]);
  return {
    data: result.data?.year === year ? result.data : undefined,
    error: result.error,
    retry: () => setRetry((n) => n + 1),
  };
}
const monthDate = (month: string) => new Date(`${month}-01T00:00:00Z`);
type ChartStyle = "bars" | "flow";
const chartPreference = "fincheck.chartStyle";
function useChartStyle() {
  const [style, setStyle] = useState<ChartStyle>(() => {
    try {
      return localStorage.getItem(chartPreference) === "flow" ? "flow" : "bars";
    } catch {
      return "bars";
    }
  });
  return [
    style,
    (value: ChartStyle) => {
      setStyle(value);
      try {
        localStorage.setItem(chartPreference, value);
      } catch {
        /* local display still works */
      }
    },
  ] as const;
}
function ChartStyleControl({
  style,
  change,
}: {
  style: ChartStyle;
  change: (style: ChartStyle) => void;
}) {
  return (
    <div
      className="finance-chart-style"
      role="group"
      aria-label={t("fin.chartStyle")}
    >
      <button
        type="button"
        aria-pressed={style === "bars"}
        onClick={() => change("bars")}
      >
        <BarChart3 size={14} />
        {t("fin.chartBars")}
      </button>
      <button
        type="button"
        aria-pressed={style === "flow"}
        onClick={() => change("flow")}
      >
        <Waves size={14} />
        {t("fin.chartFlow")}
      </button>
    </div>
  );
}
// Use horizontal control points between measured values so the curve never overshoots a monthly total.
function curve(points: [number, number][]) {
  return points
    .map(([x, y], i) => {
      if (!i) return `M ${x} ${y}`;
      const [previousX, previousY] = points[i - 1],
        middle = (x + previousX) / 2;
      return `C ${middle} ${previousY}, ${middle} ${y}, ${x} ${y}`;
    })
    .join(" ");
}
function CashFlowWaves({
  data,
  selected,
  onSelect,
}: {
  data: CashFlow;
  selected?: string;
  onSelect: (month: string) => void;
}) {
  const locale = useLocale();
  const highest = Math.max(
    1,
    ...data.months.flatMap((m) => [m.income, m.expense]),
  );
  const baseline = 90,
    half = 76,
    width = 720,
    spacing = width / data.months.length;
  const shortMonth = new Intl.DateTimeFormat(locale, {
    month: "short",
    timeZone: "UTC",
  });
  const longMonth = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const groups: number[][] = [];
  data.months.forEach((month, index) => {
    if (!month.income && !month.expense) return;
    if (groups.at(-1)?.at(-1) === index - 1) groups.at(-1)!.push(index);
    else groups.push([index]);
  });
  const active = data.months.findIndex((m) => m.month === selected);
  function points(
    group: number[],
    series: "income" | "expense",
  ): [number, number][] {
    return group.map((i) => [
      (i + 0.5) * spacing,
      baseline +
        (series === "income" ? -1 : 1) *
          (data.months[i][series] / highest) *
          half,
    ]);
  }
  return (
    <div
      className="finance-wave-chart"
      role="group"
      aria-label={t("studio.monthlyFlow")}
    >
      <div className="finance-wave-plot">
        <svg
          viewBox={`0 0 ${width} 180`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {[22, 56, 90, 124, 158].map((y) => (
            <line
              key={y}
              x1="0"
              x2={width}
              y1={y}
              y2={y}
              className={
                y === baseline ? "finance-wave-axis" : "finance-wave-grid"
              }
            />
          ))}
          {active >= 0 && (
            <rect
              className="finance-wave-selected"
              x={active * spacing}
              y="0"
              width={spacing}
              height="180"
              rx="8"
            />
          )}
          {(["income", "expense"] as const).flatMap((series) =>
            groups.map((group) => {
              const coords = points(group, series),
                line = curve(coords),
                first = coords[0],
                last = coords.at(-1)!;
              return (
                <g
                  key={`${series}-${group[0]}`}
                  className={`finance-wave-${series}`}
                >
                  {coords.length > 1 && (
                    <>
                      <path
                        className="finance-wave-fill"
                        d={`${line} L ${last[0]} ${baseline} L ${first[0]} ${baseline} Z`}
                      />
                      <path className="finance-wave-stroke" d={line} />
                    </>
                  )}
                  {coords.map(
                    ([x, y], i) =>
                      (group[i] === active || coords.length === 1) && (
                        <circle
                          key={x}
                          cx={x}
                          cy={y}
                          r="3.6"
                          className="finance-wave-point"
                        />
                      ),
                  )}
                </g>
              );
            }),
          )}
        </svg>
        <div className="finance-wave-months">
          {data.months.map((m) => (
            <button
              key={m.month}
              type="button"
              aria-pressed={m.month === selected}
              onClick={() => onSelect(m.month)}
              aria-label={`${longMonth.format(monthDate(m.month))}: ${t("v2.income")} ${money(m.income)}, ${t("v2.expenses")} ${money(m.expense)}`}
            >
              <small>{shortMonth.format(monthDate(m.month))}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
export function CashFlowBars({
  data,
  selected,
  onSelect,
}: {
  data: CashFlow;
  selected?: string;
  onSelect: (value: string) => void;
}) {
  const locale = useLocale();
  const highest = Math.max(
    1,
    ...data.months.flatMap((row) => [row.income, row.expense]),
  );
  const shortMonth = new Intl.DateTimeFormat(locale, {
    month: "short",
    timeZone: "UTC",
  });
  const longMonth = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <div
      className="studio-bars"
      role="group"
      aria-label={t("studio.monthlyFlow")}
    >
      {data.months.map((row) => (
        <button
          key={row.month}
          type="button"
          className="studio-bar-button"
          aria-pressed={selected === row.month}
          onClick={() => onSelect(row.month)}
          aria-label={`${longMonth.format(monthDate(row.month))}: ${t("v2.income")} ${money(row.income)}, ${t("v2.expenses")} ${money(row.expense)}`}
        >
          <span className="studio-mirror" aria-hidden="true">
            <i
              className="income"
              style={
                {
                  "--magnitude": `${(row.income / highest) * 100}%`,
                } as CSSProperties
              }
            />
            <i
              className="expense"
              style={
                {
                  "--magnitude": `${(row.expense / highest) * 100}%`,
                } as CSSProperties
              }
            />
          </span>
          <small>{shortMonth.format(monthDate(row.month))}</small>
        </button>
      ))}
    </div>
  );
}
export function DashboardCashflow({
  data,
  error,
}: {
  data?: CashFlow;
  error?: string;
}) {
  const locale = useLocale();
  const [selected, setSelected] = useState<string>();
  const [style, changeStyle] = useChartStyle();
  const Chart = style === "flow" ? CashFlowWaves : CashFlowBars;
  const month =
    data?.months.find((row) => row.month === selected) ??
    data?.months.filter((row) => row.income || row.expense).at(-1) ??
    data?.months.find((row) => row.month === today().slice(0, 7));
  const when = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <Card className="finance-card finance-cashflow" data-chart-style={style}>
      <div className="ux-row">
        <h2>{t("studio.monthlyFlow")}</h2>
        <div className="finance-chart-controls">
          <ChartStyleControl style={style} change={changeStyle} />
          <Button asChild variant="outline" size="sm">
            <Link href="/analytics">
              {t("studio.analytics")} <ArrowUpRight size={14} />
            </Link>
          </Button>
        </div>
      </div>
      {error ? (
        <VError error={error} />
      ) : !data ? (
        <p role="status">{t("ux.loading")}</p>
      ) : (
        <>
          <div className="finance-flow-heading">
            <div>
              <small>
                {month ? when.format(monthDate(month.month)) : data.year}
              </small>
              <strong>
                {money((month?.income ?? 0) - (month?.expense ?? 0))}
              </strong>
            </div>
            <div className="studio-chart-key">
              <span>
                <i className="income" />
                {t("v2.income")}
              </span>
              <span>
                <i className="expense" />
                {t("v2.expenses")}
              </span>
            </div>
          </div>
          <Chart data={data} selected={month?.month} onSelect={setSelected} />
          {month && (
            <div className="finance-flow-detail">
              <span>
                {t("v2.income")}: <b>{money(month.income)}</b>
              </span>
              <span>
                {t("v2.expenses")}: <b>{money(month.expense)}</b>
              </span>
              <Link href={`/transactions?month=${month.month}`}>
                {t("studio.viewMonth")} <ArrowRight size={14} />
              </Link>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
export function RecentTransactions({
  data,
  error,
}: {
  data?: CashFlow;
  error?: string;
}) {
  const locale = useLocale();
  return (
    <Card className="finance-card studio-recent">
      <div className="ux-row">
        <h2>{t("studio.recent")}</h2>
        <Link href="/transactions" className="studio-text-link">
          {t("studio.viewAll")} <ArrowRight size={16} />
        </Link>
      </div>
      {error ? (
        <VError error={error} />
      ) : !data ? (
        <p role="status">{t("ux.loading")}</p>
      ) : !data.recent.length ? (
        <p className="muted">{t("studio.firstRecord")}</p>
      ) : (
        <ul>
          {data.recent.map((row) => (
            <li key={row.id}>
              <span
                className={`studio-entry-icon ${row.kind}`}
                aria-hidden="true"
              >
                {row.kind === "income" ? (
                  <ArrowDownLeft size={18} />
                ) : (
                  <ArrowUpRight size={18} />
                )}
              </span>
              <div>
                <strong>{row.description || t(`v2.${row.category}`)}</strong>
                <small>{formatDate(row.transaction_date, locale)}</small>
              </div>
              <b className={row.kind === "income" ? "ux-income" : undefined}>
                {row.kind === "income" ? "+" : "−"}
                {money(row.amount)}
              </b>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
export function Analytics({
  revision,
  yearQuery,
}: {
  revision: number;
  yearQuery: string | null;
}) {
  const locale = useLocale();
  const year =
    yearQuery && /^(19\d\d|20\d\d|2100)$/.test(yearQuery)
      ? Number(yearQuery)
      : Number(today().slice(0, 4));
  const { data, error, retry } = useCashFlow(revision, year);
  const [selected, setSelected] = useState<string>();
  const [style, changeStyle] = useChartStyle();
  const Chart = style === "flow" ? CashFlowWaves : CashFlowBars;
  const month =
    data?.months.find((row) => row.month === selected) ||
    data?.months.filter((row) => row.income || row.expense).at(-1);
  const income = data?.months.reduce((s, m) => s + m.income, 0) ?? 0,
    expense = data?.months.reduce((s, m) => s + m.expense, 0) ?? 0;
  const longMonth = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <div className="studio-analytics" data-chart-style={style}>
      <SpendingInsights revision={revision} />
      <div className="studio-analytics-top">
        <div className="studio-chart-key">
          <span>
            <i className="income" />
            {t("v2.income")}
          </span>
          <span>
            <i className="expense" />
            {t("v2.expenses")}
          </span>
        </div>
        <label className="studio-year">
          {t("studio.year")}{" "}
          <select
            value={year}
            onChange={(e) => {
              setSelected(undefined);
              navigate(`/analytics?year=${e.target.value}`, {
                keepScroll: true,
              });
            }}
          >
            {(data?.years ?? [year]).map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
        </label>
      </div>
      {error ? (
        <section className="studio-chart-panel">
          <VError error={error} />
          <button className="button secondary" onClick={retry}>
            {t("ui.try_again")}
          </button>
        </section>
      ) : !data ? (
        <section className="studio-chart-panel">
          <p role="status">{t("ux.loading")}</p>
        </section>
      ) : (
        <>
          <section
            className="finance-annual-cards"
            aria-label={t("studio.yearOverview")}
          >
            {(
              [
                ["income", income],
                ["expenses", expense],
                ["netCashFlow", income - expense],
              ] as const
            ).map(([key, value], index) => (
              <Card className="finance-annual-tile" key={key} data-series={key}>
                <span>{t(`v2.${key}`)}</span>
                <strong>{money(value)}</strong>
                <div className="finance-mini-chart" aria-hidden="true">
                  {data.months.slice(0, 12).map((row) => {
                    const points = data.months.map((m) =>
                      index === 0
                        ? m.income
                        : index === 1
                          ? m.expense
                          : Math.abs(m.income - m.expense),
                    );
                    const value =
                      index === 0
                        ? row.income
                        : index === 1
                          ? row.expense
                          : Math.abs(row.income - row.expense);
                    return (
                      <i
                        key={row.month}
                        style={{
                          height: `${(value / Math.max(1, ...points)) * 100}%`,
                        }}
                      />
                    );
                  })}
                </div>
              </Card>
            ))}
          </section>
          <div className="studio-analytics-grid">
            <section className="studio-chart-panel">
              <div className="ux-row finance-plot-title">
                <h2>{t("studio.monthlyFlow")}</h2>
                <ChartStyleControl style={style} change={changeStyle} />
              </div>
              {income || expense ? (
                <>
                  <label className="studio-year studio-chart-month">
                    {t("studio.chartMonth")}{" "}
                    <select
                      value={month?.month ?? ""}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      {data.months.map((row) => (
                        <option key={row.month} value={row.month}>
                          {longMonth.format(monthDate(row.month))}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Chart
                    data={data}
                    selected={month?.month}
                    onSelect={setSelected}
                  />
                  {month && (
                    <div className="studio-chart-selection" aria-live="polite">
                      <div>
                        <strong>
                          {longMonth.format(monthDate(month.month))}
                        </strong>
                        <small>
                          {t("v2.income")}: {money(month.income)} /{" "}
                          {t("v2.expenses")}: {money(month.expense)}
                        </small>
                      </div>
                      <Link href={`/transactions?month=${month.month}`}>
                        {t("studio.viewMonth")} <ArrowRight size={16} />
                      </Link>
                    </div>
                  )}
                </>
              ) : (
                <div className="studio-chart-empty">
                  <BarChart3 size={26} />
                  <p>{t("studio.chartEmpty")}</p>
                  <Link href="/transactions/new?from=/analytics">
                    {t("ux.addTransaction")} <ArrowRight size={16} />
                  </Link>
                </div>
              )}
            </section>
            <section className="studio-chart-panel studio-category">
              <h2>{t("copilot.yearCategories")}</h2>
              {expense ? (
                <ul>
                  {data.categories.map((row) => (
                    <li key={row.category}>
                      <div>
                        <span>{t(`v2.${row.category}`)}</span>
                        <strong>{money(row.amount)}</strong>
                      </div>
                      <progress
                        max={expense}
                        value={row.amount}
                        aria-label={t(`v2.${row.category}`)}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p>{t("studio.noSpending")}</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
