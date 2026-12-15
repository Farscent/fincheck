import { useState, useEffect } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  MessageCircle,
  Wallet,
} from "lucide-react";
import { api } from "../api";
import type { FinancialInsight } from "../../shared/insights";
import { t, getLocale } from "../i18n";
import { formatDate } from "../../shared/locale";
import { today } from "../../shared/dates";
import { Link } from "../routes";
import { AccountsGlance } from "./Accounts";
import { LimitsPanel, useLimits } from "./Spending";
import {
  DashboardCashflow,
  RecentTransactions,
  useCashFlow,
} from "./Analytics";
import { Button, Card } from "./ui/primitives";
import {
  Actions,
  Amount,
  Sheet,
  VError,
  VField,
  allocLabel,
  code,
  money,
  recordTotal,
  sum,
  useWrite,
  type LiveState,
} from "./UX";

type AllocationData = {
  current: Record<string, number>;
  recommended: Record<string, number>;
  reserved: number;
  essentialTarget: number;
  revision: number;
  bills: { id: string; name: string; remaining: number; dueDate: string }[];
};
const shortDate = (date: string) => formatDate(date, getLocale());
function useAllocation(state: LiveState) {
  const [data, setData] = useState<AllocationData>(),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    api<AllocationData>("/allocations")
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => {
        if (active) setError(code(e));
      });
    return () => {
      active = false;
    };
  }, [state.revision]);
  return { data, error };
}
function AllocationSummary({ state }: { state: LiveState }) {
  const rows = [
    { key: "essentials", amount: state.balances.essentials },
    { key: "emergency", amount: state.balances.emergency },
    { key: "goal", amount: sum(state.goals.map((g) => g.saved)) },
    { key: "flexible", amount: state.balances.flexible },
    { key: "unallocated", amount: state.balances.unallocated ?? 0 },
  ].filter((row) => row.key !== "unallocated" || row.amount > 0);
  return (
    <>
      <div aria-hidden="true" className="ux-allocation-strip">
        {rows
          .filter((r) => r.amount > 0)
          .map((r) => (
            <span
              key={r.key}
              data-bucket={r.key}
              style={{ flexGrow: r.amount }}
            />
          ))}
      </div>
      <dl className="ux-breakdown">
        {rows.map((r) => (
          <div key={r.key}>
            <dt>
              <span aria-hidden="true" data-bucket={r.key} />
              {r.key === "goal" ? t("ui.financial_goals") : t(`v2.${r.key}`)}
            </dt>
            <dd>{money(r.amount)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
function BillList({ data, error }: { data?: AllocationData; error: string }) {
  if (error) return <VError error={error} />;
  if (!data) return <p role="status">{t("ux.loading")}</p>;
  return data.bills.length ? (
    <ul className="ux-lines">
      {data.bills.map((b) => (
        <li key={b.id}>
          <span>
            {b.name} <small>{shortDate(b.dueDate)}</small>
          </span>
          <strong>{money(b.remaining)}</strong>
        </li>
      ))}
    </ul>
  ) : (
    <p className="muted">{t("ux.noBills")}</p>
  );
}
function Shortfall({ state }: { state: LiveState }) {
  return (
    <>
      {!!state.uncovered && (
        <p className="notice" role="status">
          {t("ux.uncoveredBalance", { amount: money(state.uncovered) })}
        </p>
      )}
      {!!state.essentialFundingShortfall && (
        <p className="fine">
          {t("ux.essentialGap", {
            amount: money(state.essentialFundingShortfall),
          })}
        </p>
      )}
    </>
  );
}
export function HomeView({
  state,
  offline,
  onAdd,
  onPlan,
  onGoals,
  onLearn,
  onAssistant,
}: {
  state: LiveState;
  offline: boolean;
  onAdd: () => void;
  onPlan: () => void;
  onGoals: () => void;
  onLearn: (id: string) => void;
  onAssistant: () => void;
}) {
  const { data, error } = useAllocation(state);
  const cash = useCashFlow(state.revision);
  const limits = useLimits(state.revision);
  const [insights, setInsights] = useState<FinancialInsight[]>([]);
  useEffect(() => {
    let current = true;
    api<FinancialInsight[]>("/insights")
      .then((result) => {
        if (current) setInsights(result);
      })
      .catch(() => {
        if (current) setInsights([]);
      });
    return () => {
      current = false;
    };
  }, [state.revision]);
  const currentMonth = cash.data?.months.find(
    (row) => row.month === today().slice(0, 7),
  );
  const target =
    state.profile.monthlyEssentials * state.profile.emergencyMonths;
  const goals = state.goals
    .filter((g) => !g.status || g.status === "active")
    .slice(0, 3);
  const lesson = state.balances.emergency < target ? "buffer" : "cashflow";
  return (
    <>
      <div className="finance-summary-grid">
        <section className="studio-balance" data-guide="balance">
          <div className="studio-balance-top">
            <h2>{t("ux.recordedBalance")}</h2>
            <Link
              className="studio-icon-link"
              href="/analytics"
              aria-label={t("studio.analytics")}
            >
              <ArrowUpRight size={20} />
            </Link>
          </div>
          <strong className="studio-money-display">
            {money(recordTotal(state))}
          </strong>
          <p>{t("ux.recordedOnly")}</p>
          <Button
            data-guide="add"
            className="finance-add"
            onClick={onAdd}
            disabled={offline}
          >
            <Plus size={18} />
            {t("ux.addTransaction")}
          </Button>
          <button
            className="text-button finance-quick-assistant"
            onClick={onAssistant}
          >
            {t("ui.ai_assistant")}
          </button>
        </section>
        <Card className="finance-card finance-kpis">
          <div className="ux-row">
            <h2>{t("fin.moneySummary")}</h2>
          </div>
          <div className="finance-kpi-grid">
            <div>
              <span className="finance-metric-icon">
                <ArrowDownLeft size={16} />
              </span>
              <span>{t("copilot.monthIncome")}</span>
              <strong>{currentMonth ? money(currentMonth.income) : "—"}</strong>
            </div>
            <div>
              <span className="finance-metric-icon expense">
                <ArrowUpRight size={16} />
              </span>
              <span>{t("copilot.monthExpenses")}</span>
              <strong>
                {currentMonth ? money(currentMonth.expense) : "—"}
              </strong>
            </div>
            <div>
              <span className="finance-metric-icon">
                <Wallet size={16} />
              </span>
              <span>{t("copilot.spendable")}</span>
              <strong>{money(state.safeToSpend)}</strong>
              {limits.data &&
                limits.data.daily.safe > 0 &&
                limits.data.daily.daysLeft > 0 && (
                  <small>
                    {t("spend.perDay", {
                      amount: money(limits.data.daily.perDay),
                      count: limits.data.daily.daysLeft,
                    })}
                  </small>
                )}
            </div>
          </div>
          <details className="finance-safe-help">
            <summary>{t("ux.howCalculated")}</summary>
            <p>{t("ux.safeExplanation")}</p>
          </details>
        </Card>
      </div>
      <Shortfall state={state} />
      {!!insights.length && (
        <Card className="finance-card">
          <h2>{t("insights.heading")}</h2>
          <ul className="ux-lines">
            {insights.map((insight) => (
              <li key={insight.kind}>
                <span>
                  {t("insights." + insight.kind, {
                    amount: money(insight.amount ?? 0),
                  })}
                </span>
                <Link className="text-button" href={insight.action}>
                  {t(
                    {
                      "/accounts": "acct.title",
                      "/transactions": "ui.transactions",
                      "/settings": "ui.settings",
                      "/plan": "ui.financial_plan",
                      "/analytics": "studio.analytics",
                      "/goals": "ui.financial_goals",
                    }[insight.action],
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="finance-main-grid">
        <DashboardCashflow data={cash.data} error={cash.error} />
        <Card className="finance-card finance-assistant-tile">
          <h2>{t("ui.ai_assistant")}</h2>
          <span className="finance-assistant-mark" aria-hidden="true">
            <MessageCircle size={23} />
          </span>
          <strong>{t("fin.assistantQuestion")}</strong>
          <p>{t("copilot.intro")}</p>
          <Button variant="outline" data-guide="copilot" onClick={onAssistant}>
            {t("fin.openAssistant")}
            <ArrowUpRight size={16} />
          </Button>
        </Card>
        <RecentTransactions data={cash.data} error={cash.error} />
        <Card className="finance-card" data-guide="plan">
          <div className="ux-row">
            <h2>{t("ux.currentAllocation")}</h2>
            <button className="text-button" onClick={onPlan}>
              {t("ux.viewPlan")} <ArrowRight size={16} />
            </button>
          </div>
          <AllocationSummary state={state} />
        </Card>
      </div>
      <div className="studio-home-support">
        <Card className="finance-card" data-guide="emergency">
          <div className="ux-row">
            <h2>{t("v2.emergency")}</h2>
            <ShieldCheck size={18} />
          </div>
          <p className="ux-progress-label">
            <strong>{money(state.balances.emergency)}</strong>
            {target > 0 && (
              <small>{t("ux.ofTarget", { amount: money(target) })}</small>
            )}
          </p>
          {target > 0 && (
            <progress
              max={target}
              value={Math.min(target, state.balances.emergency)}
              aria-label={t("v2.emergency")}
            />
          )}
          <button className="text-button" onClick={() => onLearn("buffer")}>
            {t("ux.emergencyLesson")}
          </button>
        </Card>
        <AccountsGlance revision={state.revision} />
        <section className="panel" data-guide="goals">
          <div className="ux-row">
            <h2>{t("ui.financial_goals")}</h2>
            <button className="text-button" onClick={onGoals}>
              {t("ux.viewGoals")} <ArrowRight size={16} />
            </button>
          </div>
          {goals.length ? (
            <ul className="ux-lines">
              {goals.map((g) => (
                <li key={g.id}>
                  <span>
                    {g.name}
                    <progress
                      aria-label={g.name}
                      max={g.target}
                      value={Math.min(g.saved, g.target)}
                    />
                  </span>
                  <strong>{money(g.saved)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("ux.noGoals")}</p>
          )}
        </section>
      </div>
      <section className="ux-next">
        <div>
          <h2>{t("ux.nextStep")}</h2>
          <button
            data-guide="learn"
            className="text-button"
            onClick={() => onLearn(lesson)}
          >
            {t(
              lesson === "buffer" ? "ux.emergencyLesson" : "ux.cashflowLesson",
            )}{" "}
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
    </>
  );
}
export function PlanView({
  state,
  offline,
  onLearn,
  onAdjust,
  onBills,
}: {
  state: LiveState;
  offline: boolean;
  onLearn: () => void;
  onAdjust: () => void;
  onBills: () => void;
}) {
  const { data, error } = useAllocation(state);
  return (
    <>
      <section className="panel">
        <div className="ux-row ux-plan-top">
          <h2>{t("ux.currentAllocation")}</h2>
          <button
            className="button primary"
            onClick={onAdjust}
            disabled={offline || !data}
          >
            <SlidersHorizontal size={18} />
            {t("ux.adjustAllocation")}
          </button>
        </div>
        <p className="muted">{t("ux.allocationExplain")}</p>
        <AllocationSummary state={state} />
        <Shortfall state={state} />
        <VError error={error} />
      </section>
      <LimitsPanel revision={state.revision} />
      <section className="panel">
        <div className="ux-row">
          <h2>{t("ux.upcomingBills")}</h2>
          <button className="text-button" onClick={onBills}>
            {t("studio.manageBills")} <ArrowRight size={16} />
          </button>
        </div>
        <BillList data={data} error={error} />
      </section>
      <p>
        <button className="text-button" onClick={onLearn}>
          {t("ux.emergencyLesson")} <ArrowRight size={16} />
        </button>
      </p>
    </>
  );
}
export function InlineAllocationEditor({
  state,
  refresh,
  close,
  done,
  standalone = false,
}: {
  state: LiveState;
  refresh: () => Promise<void>;
  close: () => void;
  done: () => void;
  standalone?: boolean;
}) {
  const { data, error } = useAllocation(state);
  return data ? (
    <AllocationEditor
      standalone={standalone}
      state={state}
      data={data}
      refresh={refresh}
      close={close}
      done={done}
    />
  ) : (
    <Sheet
      standalone={standalone}
      title={t("ux.adjustAllocation")}
      close={close}
    >
      {error ? (
        <VError error={error} />
      ) : (
        <p role="status">{t("ux.loading")}</p>
      )}
    </Sheet>
  );
}
function AllocationEditor({
  state,
  data,
  refresh,
  close,
  done,
  standalone = false,
}: {
  state: LiveState;
  data: AllocationData;
  refresh: () => Promise<void>;
  close: () => void;
  done: () => void;
  standalone?: boolean;
}) {
  const keys = [
    "essentials",
    "emergency",
    "flexible",
    ...state.goals
      .filter((g) => g.status !== "archived" && g.status !== "deleted")
      .map((g) => `goal:${g.id}`),
  ];
  const initial = Object.fromEntries(
    keys.map((k) => [k, data.current[k] ?? 0]),
  );
  const [draft, setDraft] = useState(initial),
    [ack, setAck] = useState(false),
    [cover, setCover] = useState(0);
  const { busy, error, run, write } = useWrite(refresh, done);
  const available =
      sum(Object.values(initial)) + (data.current.unallocated ?? 0),
    allocated = sum(keys.map((k) => draft[k] ?? 0)),
    remaining = available - allocated - cover;
  const overdraft =
    available - allocated <
      Math.min(state.uncovered ?? 0, data.current.unallocated ?? 0) ||
    remaining < 0;
  const essentialWarning = Math.max(
      0,
      Math.min(data.essentialTarget, initial.essentials) - draft.essentials,
    ),
    emergencyWarning = draft.emergency < initial.emergency,
    goalWarnings = keys.filter(
      (k) => k.startsWith("goal:") && draft[k] < initial[k],
    );
  const warned =
    essentialWarning > 0 || emergencyWarning || goalWarnings.length > 0;
  return (
    <Sheet
      standalone={standalone}
      title={t("ux.adjustAllocation")}
      close={close}
      busy={busy}
    >
      <form
        className="ux-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() =>
            write("/allocations", {
              amounts: draft,
              revision: data.revision,
              acknowledge: ack,
              cover,
            }),
          );
        }}
      >
        <p>{t("ux.allocationExplain")}</p>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={() => {
            setDraft(
              Object.fromEntries(
                keys.map((k) => [k, data.recommended[k] ?? 0]),
              ),
            );
            setAck(false);
            setCover(0);
          }}
        >
          {t("ux.restoreRecommendation")}
        </button>
        <ul className="ux-lines">
          {keys.map((k) => (
            <li key={k}>
              <label className="field ux-inline-field">
                <span>
                  {allocLabel(k, state)}
                  <small>
                    {t("ux.currentRecommended", {
                      current: money(initial[k]),
                      recommended: money(data.recommended[k] ?? 0),
                    })}
                  </small>
                </span>
                <Amount
                  min={k === "essentials" ? data.reserved : 0}
                  value={draft[k] ?? 0}
                  onChange={(v) => {
                    setDraft({ ...draft, [k]: Number(v) });
                    setAck(false);
                  }}
                />
              </label>
            </li>
          ))}
        </ul>
        {!!state.uncovered && (
          <label className="field ux-inline-field">
            <span>
              {t("ux.coverSpending")}
              <small>
                {t("ux.currentUncovered", { amount: money(state.uncovered) })}
              </small>
            </span>
            <Amount
              min={0}
              max={Math.min(
                state.uncovered,
                Math.max(0, available - allocated),
              )}
              value={cover}
              onChange={(v) => setCover(Number(v))}
            />
          </label>
        )}
        <dl className="ux-breakdown">
          <div>
            <dt>{t("ux.totalAllocated")}</dt>
            <dd>{money(allocated)}</dd>
          </div>
          <div>
            <dt>{t("ux.remaining")}</dt>
            <dd aria-live="polite">{money(remaining)}</dd>
          </div>
        </dl>
        {!!data.reserved && (
          <p className="fine">
            {t("ux.reservedMinimum", { amount: money(data.reserved) })}
          </p>
        )}
        {overdraft && <VError error="ALLOCATION_EXCEEDS_FUNDS" />}
        {warned && (
          <div className="ux-impact" aria-live="polite">
            {!!essentialWarning && (
              <p>
                {t("ux.essentialWarning", { amount: money(essentialWarning) })}
              </p>
            )}
            {emergencyWarning && <p>{t("ux.emergencyWarning")}</p>}
            {goalWarnings.map((k) => (
              <p key={k}>
                {t("ux.goalWarning", { name: allocLabel(k, state) })}
              </p>
            ))}
            <label className="consent">
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => setAck(e.target.checked)}
                required
              />
              {t("ux.acceptImpact")}
            </label>
          </div>
        )}
        <VError error={error} />
        <div className="ux-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={close}
          >
            {t("ux.cancel")}
          </button>
          <button
            className="button primary"
            disabled={
              busy ||
              overdraft ||
              draft.essentials < data.reserved ||
              (!ack && warned)
            }
          >
            {busy ? t("ui.processing") : t("ui.save_changes")}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
