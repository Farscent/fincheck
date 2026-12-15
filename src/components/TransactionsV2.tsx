import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  ReceiptText,
} from "lucide-react";
import { navigate } from "../routes";
import { api } from "../api";
import { t, useLocale } from "../i18n";
import { formatDate } from "../../shared/locale";
import { today, period, addDays } from "../../shared/dates";
import {
  suggestFunding as suggested,
  type Allocation,
} from "../../shared/finance";
import type { Transaction } from "../../server/ledger";
import { isCredit } from "../../shared/accounts";
import { AccountPicker, accountName, useAccounts } from "./account-ui";
import {
  Actions,
  Amount,
  Sheet,
  VError,
  VField,
  allocLabel,
  code,
  money,
  sum,
  useWrite,
  type LiveState,
} from "./UX";

export { VField, VError, code, money } from "./UX";
const incomes = ["salary", "freelance", "business", "gift", "other"];
const expenses = [
  "food",
  "rent",
  "transport",
  "utilities",
  "medical",
  "education",
  "debt",
  "family",
  "entertainment",
  "shopping",
  "subscription",
  "other",
];
export const categories = [
  "income",
  ...incomes.slice(0, -1),
  ...expenses,
  "essentials",
  "flexible",
  "emergency",
  "goal",
  "transfer",
  "opening_balance",
];
export function MonthControl({
  month,
  setMonth,
}: {
  month: string;
  setMonth: (s: string) => void;
}) {
  return (
    <div className="month-control ux-month">
      <button
        type="button"
        className="icon-button"
        aria-label={t("v2.previous")}
        disabled={month <= "1900-01"}
        onClick={() => setMonth(period(month).previous)}
      >
        <ChevronLeft size={18} />
      </button>
      <VField label="period">
        <input
          type="month"
          min="1900-01"
          max="2100-12"
          value={month}
          onChange={(e) => {
            if (e.target.validity.valid && /^\d{4}-\d{2}$/.test(e.target.value))
              setMonth(e.target.value);
          }}
        />
      </VField>
      <button
        type="button"
        className="icon-button"
        aria-label={t("v2.next")}
        disabled={month >= today().slice(0, 7)}
        onClick={() => setMonth(addDays(period(month).end, 1).slice(0, 7))}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  );
}

type History = {
  summary: {
    income: number;
    expenses: number;
    netCashFlow: number;
    incomplete: boolean;
  };
  transactions: Transaction[];
  total: number;
  revision: number;
};
export function TransactionsV2({
  state,
  refresh,
  offline,
  add,
  done,
  monthQuery,
}: {
  state: LiveState;
  refresh: () => Promise<void>;
  offline: boolean;
  add: () => void;
  done: (message: string) => void;
  monthQuery?: string | null;
}) {
  const locale = useLocale();
  const historyPanel = useRef<HTMLElement>(null);
  const accountList = useAccounts(state.revision).data;
  const accountLabel = (row: Transaction) =>
    accountList && accountList.accounts.length > 1
      ? accountList.accounts.find(
          (a) => a.id === (row.account_id ?? accountList.primaryId),
        )
      : undefined;
  const month =
    monthQuery && /^(19\d\d|20\d\d|2100)-(0[1-9]|1[0-2])$/.test(monthQuery)
      ? monthQuery
      : today().slice(0, 7);
  const [pages, setPages] = useState(1),
    [data, setData] = useState<(History & { month: string }) | null>(null),
    [activity, setActivity] = useState(false),
    [activityPage, setActivityPage] = useState(1),
    [activityData, setActivityData] = useState<History | null>(null),
    [activityError, setActivityError] = useState(""),
    [error, setError] = useState(""),
    [reload, setReload] = useState(0),
    [remove, setRemove] = useState<Transaction>();
  useEffect(() => {
    setPages(1);
    setActivityPage(1);
    setActivityData(null);
  }, [month]);
  useEffect(() => {
    let active = true;
    setError("");
    Promise.all(
      Array.from({ length: pages }, (_, i) =>
        api<History>(
          `/transactions?month=${month}&type=cash&offset=${i * 100}`,
        ),
      ),
    )
      .then((rows) => {
        if (active)
          setData({
            ...rows[0],
            month,
            transactions: rows.flatMap((r) => r.transactions),
          });
      })
      .catch((e) => {
        if (active) setError(code(e));
      });
    return () => {
      active = false;
    };
  }, [month, pages, state.revision, reload]);
  useEffect(() => {
    if (!activity) return;
    let active = true;
    setActivityError("");
    Promise.all(
      Array.from({ length: activityPage }, (_, i) =>
        api<History>(
          `/transactions?month=${month}&type=activity&offset=${i * 100}`,
        ),
      ),
    )
      .then((rows) => {
        if (active)
          setActivityData({
            ...rows[0],
            transactions: rows.flatMap((r) => r.transactions),
          });
      })
      .catch((e) => {
        if (active) setActivityError(code(e));
      });
    return () => {
      active = false;
    };
  }, [activity, activityPage, month, state.revision]);
  const current = data?.month === month ? data : null;
  const byDate = new Map<string, Transaction[]>();
  for (const row of current?.transactions ?? [])
    byDate.set(row.transaction_date, [
      ...(byDate.get(row.transaction_date) ?? []),
      row,
    ]);
  return (
    <>
      <section
        className="panel ux-history"
        ref={historyPanel}
        tabIndex={-1}
        aria-label={t("studio.history")}
      >
        <div className="ux-row ux-history-top">
          <MonthControl
            month={month}
            setMonth={(m) => {
              navigate(`/transactions?month=${m}`, { keepScroll: true });
            }}
          />
          <button className="button primary" onClick={add} disabled={offline}>
            <Plus size={18} />
            {t("ux.addTransaction")}
          </button>
        </div>
        {error && (
          <>
            <VError error={error} />
            <button
              className="text-button"
              onClick={() => setReload(reload + 1)}
            >
              {t("ui.try_again")}
            </button>
          </>
        )}
        {!error && !current && <p role="status">{t("ux.loading")}</p>}
        {current && (
          <>
            <dl className="ux-totals">
              {(["income", "expenses", "netCashFlow"] as const).map((key) => (
                <div key={key}>
                  <dt>{t(`v2.${key}`)}</dt>
                  <dd>{money(current.summary[key])}</dd>
                </div>
              ))}
            </dl>
            <h2 className="studio-ledger-title">{t("studio.history")}</h2>
            {byDate.size === 0 && (
              <div className="studio-ledger-empty">
                <ReceiptText size={24} />
                <p>{t("ux.noTransactions")}</p>
              </div>
            )}
            {[...byDate].map(([date, rows]) => (
              <section className="ux-day" key={date}>
                <h3>
                  <time dateTime={date}>{formatDate(date, locale)}</time>
                  <span>
                    {t(
                      rows.length === 1
                        ? "studio.recordCountOne"
                        : "studio.recordCount",
                      { count: rows.length },
                    )}
                  </span>
                </h3>
                <ul>
                  {rows.map((row) => (
                    <li key={row.id} className="ux-entry">
                      <div>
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
                        <strong>
                          {row.description || t(`v2.${row.category}`)}
                        </strong>
                        <small>
                          {t(`v2.${row.category}`)}
                          {accountLabel(row)
                            ? ` · ${accountName(accountLabel(row)!)}`
                            : ""}
                          {row.estimated_date ? ` · ${t("v2.estimated")}` : ""}
                        </small>
                      </div>
                      <span
                        className={row.kind === "income" ? "ux-income" : ""}
                      >
                        {row.kind === "income" ? "+" : "−"}
                        {money(row.amount)}
                      </span>
                      {!offline && (
                        <Actions
                          label={t("ux.itemActions", {
                            name: row.description || t(`v2.${row.category}`),
                          })}
                          actions={[
                            {
                              label: t("ux.edit"),
                              run: () =>
                                navigate(
                                  `/transactions/${row.id}/edit?from=${encodeURIComponent(`/transactions?month=${month}`)}`,
                                ),
                            },
                            {
                              label: t("ux.delete"),
                              run: () => setRemove(row),
                              danger: true,
                            },
                          ]}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {current.total > current.transactions.length && (
              <button
                className="text-button"
                onClick={() => setPages(pages + 1)}
              >
                {t("ux.showMore")}
              </button>
            )}
            {current.summary.incomplete && (
              <p className="fine">{t("ux.historyIncomplete")}</p>
            )}
          </>
        )}
      </section>
      <details
        className="ux-secondary"
        onToggle={(e) => setActivity(e.currentTarget.open)}
      >
        <summary>{t("ux.allocationHistory")}</summary>
        <VError error={activityError} />
        {activity && !activityData && !activityError && (
          <p role="status">{t("ux.loading")}</p>
        )}
        {activityData &&
          (activityData.transactions.length ? (
            <ul className="ux-lines">
              {activityData.transactions.map((row) => (
                <li key={row.id}>
                  <span>
                    {row.description || t(`v2.${row.category}`)}{" "}
                    <small>{formatDate(row.transaction_date, locale)}</small>
                  </span>
                  <strong>{money(row.amount)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">{t("ux.noActivity")}</p>
          ))}
        {activityData &&
          activityData.total > activityData.transactions.length && (
            <button
              className="text-button"
              onClick={() => setActivityPage(activityPage + 1)}
            >
              {t("ux.showMore")}
            </button>
          )}
      </details>
      {remove && (
        <DeleteTransaction
          state={state}
          row={remove}
          refresh={refresh}
          close={() => setRemove(undefined)}
          done={() => {
            setRemove(undefined);
            done("ux.transactionDeleted");
            requestAnimationFrame(() =>
              historyPanel.current?.focus({ preventScroll: true }),
            );
          }}
        />
      )}
    </>
  );
}

type Impact = {
  change: Record<string, number>;
  recordedFundsChange: number;
  warnings?: { essentials: number; emergency: number; goals: string[] };
  billImpact?: {
    before: { name: string; remaining: number };
    after?: { remaining: number };
  } | null;
  next: Transaction;
};
const correction = (row: Transaction, revision: number) => ({
  transactionId: row.id,
  revision,
  version: row.version,
  description: row.description,
  transactionDate: row.transaction_date,
  category: row.category,
  adaptive: true,
});
function ImpactView({ impact, state }: { impact: Impact; state: LiveState }) {
  const extra = Math.max(0, -(impact.change.uncovered ?? 0));
  return (
    <div className="ux-impact">
      {!!impact.recordedFundsChange && (
        <p>
          {t("ux.balanceChange", { amount: money(impact.recordedFundsChange) })}
        </p>
      )}
      {!!extra && (
        <p className="notice">
          {t("ux.uncoveredNotice", { amount: money(extra) })}
        </p>
      )}
      {!!impact.warnings?.essentials && (
        <p>
          {t("ux.essentialWarning", {
            amount: money(impact.warnings.essentials),
          })}
        </p>
      )}
      {Object.entries(impact.change)
        .filter(([k]) => k !== "uncovered")
        .map(([k, n]) => (
          <p key={k}>
            {allocLabel(k, state)}:{" "}
            <strong>
              {n > 0 ? "+" : ""}
              {money(n)}
            </strong>
          </p>
        ))}
      {!!impact.billImpact && (
        <p>
          {t("ux.billImpact", {
            name: impact.billImpact.before.name,
            amount: money(impact.billImpact.after?.remaining ?? 0),
          })}
        </p>
      )}
    </div>
  );
}
function DeleteTransaction({
  row,
  state,
  refresh,
  done,
  close,
}: {
  row: Transaction;
  state: LiveState;
  refresh: () => Promise<void>;
  done: () => void;
  close: () => void;
}) {
  const { busy, error, run, write } = useWrite(refresh, done);
  const [impact, setImpact] = useState<Impact>(),
    [previewError, setPreviewError] = useState("");
  const payload = { ...correction(row, state.revision), void: true };
  useEffect(() => {
    let active = true;
    setImpact(undefined);
    setPreviewError("");
    api<Impact>("/transactions/preview", payload)
      .then((value) => {
        if (active) setImpact(value);
      })
      .catch((e) => {
        if (active) setPreviewError(code(e));
      });
    return () => {
      active = false;
    };
  }, [row, state.revision]);
  return (
    <Sheet title={t("ux.deleteTransaction")} close={close} busy={busy}>
      <p>{t("ux.deleteTransactionMessage")}</p>
      {impact && <ImpactView impact={impact} state={state} />}
      {!impact && !previewError && <p role="status">{t("ux.loading")}</p>}
      <VError error={error || previewError} />
      <div className="ux-actions">
        <button className="button secondary" onClick={close} disabled={busy}>
          {t("ux.cancel")}
        </button>
        <button
          className="button ux-danger"
          disabled={!impact || busy}
          onClick={() =>
            void run(() =>
              write("/transactions/confirm", {
                ...payload,
                acceptImpact: true,
                confirm: true,
              }),
            )
          }
        >
          {busy ? t("ui.processing") : t("ux.delete")}
        </button>
      </div>
    </Sheet>
  );
}

const fundingKeys = ["essentials", "flexible", "unallocated", "emergency"];
type Quote = {
  funded: number;
  unallocated: number;
  uncovered: number;
  revision: number;
};
export function TransactionSheet({
  state,
  edit,
  initialKind = "expense",
  initialAccount,
  refresh,
  close,
  done,
  onHelp,
  standalone = false,
}: {
  state: LiveState;
  edit?: Transaction;
  initialKind?: "income" | "expense";
  initialAccount?: string;
  refresh: () => Promise<void>;
  close: () => void;
  done: () => void;
  onHelp?: () => void;
  standalone?: boolean;
}) {
  const [kind, setKind] = useState(
    edit ? (edit.kind === "income" ? "income" : "expense") : initialKind,
  );
  const [amount, setAmount] = useState(String(edit?.amount ?? "")),
    [description, setDescription] = useState(edit?.description ?? ""),
    [category, setCategory] = useState(
      edit?.category ?? (kind === "income" ? "salary" : "food"),
    ),
    [date, setDate] = useState(edit?.transaction_date ?? today());
  const [override, setOverride] = useState(
    edit
      ? (Object.keys(edit.deltas).find(
          (k) => k !== "uncovered" && edit.deltas[k] <= 0,
        ) ?? "")
      : "",
  );
  const [protectedOK, setProtectedOK] = useState(false),
    [quote, setQuote] = useState<Quote>(),
    [impact, setImpact] = useState<Impact>(),
    [reviewed, setReviewed] = useState(false),
    [accept, setAccept] = useState(false),
    [income, setIncome] = useState<{ plan: Allocation; revision: number }>(),
    [alloc, setAlloc] = useState<Record<string, number>>({}),
    [custom, setCustom] = useState(false);
  const { busy, error, run, write, setError } = useWrite(refresh, done);
  const accounts = useAccounts(state.revision).data;
  const [chosen, setChosen] = useState(
    edit?.account_id ?? initialAccount ?? "",
  );
  // A card can pay for things but never receives income.
  const selected = accounts?.accounts.find((a) => a.id === chosen);
  const accountId =
    selected && !(kind === "income" && isCredit(selected))
      ? selected.id
      : (accounts?.primaryId ?? "");
  const funding = override || suggested(category),
    linked = !!edit?.bill_instance_id;
  const protectedSource =
    funding === "emergency" || funding.startsWith("goal:");
  const previousSource =
    edit &&
    Object.keys(edit.deltas).find(
      (k) => k !== "uncovered" && edit.deltas[k] <= 0,
    );
  const changesFunding =
    !edit || funding !== previousSource || Number(amount) !== edit.amount;
  const eligibleGoal = (id: string) =>
    state.goals.find(
      (g) => g.id === id && g.status !== "deleted" && g.status !== "archived",
    );
  const fundingBody = {
    envelope: funding.startsWith("goal:") ? "goal" : funding,
    ...(funding.startsWith("goal:") ? { goalId: funding.slice(5) } : {}),
  };
  const incomeBody = {
    amount: Number(amount),
    source: description,
    category,
    transactionDate: date,
    days: state.profile.horizonDays,
  };
  const available = income ? income.plan.total - (income.plan.covered ?? 0) : 0;
  const unallocated = available - sum(Object.values(alloc));
  const essentialWarning = income
    ? Math.max(0, income.plan.essentials - (alloc.essentials ?? 0))
    : 0;
  const fromPlan = (p: Allocation): Record<string, number> => ({
    essentials: p.essentials,
    emergency: p.emergency,
    flexible: p.flexible,
    ...Object.fromEntries(p.goals.map((g) => [`goal:${g.id}`, g.amount])),
  });
  function clear() {
    setQuote(undefined);
    setImpact(undefined);
    setReviewed(false);
    setAccept(false);
    setError("");
  }
  useEffect(() => {
    clear();
  }, [state.revision]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      if (edit) {
        const body = {
          ...correction(edit, state.revision),
          amount: Number(amount),
          description,
          category,
          transactionDate: date,
          ...(accountId && accountId !== edit.account_id ? { accountId } : {}),
          ...(kind === "expense" && !linked && changesFunding
            ? fundingBody
            : {}),
        };
        if (!reviewed) {
          const p = await api<Impact>("/transactions/preview", body);
          setReviewed(true);
          if (
            (kind === "income" &&
              (p.warnings?.essentials ||
                p.warnings?.emergency ||
                p.warnings?.goals.length)) ||
            (p.change.uncovered ?? 0) < 0 ||
            (kind === "expense" &&
              changesFunding &&
              (p.next.deltas.uncovered ?? 0) < 0)
          ) {
            setImpact(p);
            return;
          }
        }
        await write("/transactions/confirm", {
          ...body,
          confirm: true,
          approveProtected: protectedOK,
          acceptUncovered: accept,
          acceptImpact: accept,
        });
      } else if (kind === "income") {
        if (!income) {
          const p = await api<{ plan: Allocation; revision: number }>(
            "/income/preview",
            incomeBody,
          );
          setIncome(p);
          setAlloc(fromPlan(p.plan));
          return;
        }
        await write("/income/confirm", {
          ...incomeBody,
          revision: income.revision,
          allocations: alloc,
          acknowledge: accept,
          ...(accountId ? { accountId } : {}),
        });
      } else {
        const p =
          quote ??
          (await api<Quote>("/expenses/preview", {
            amount: Number(amount),
            ...fundingBody,
          }));
        setQuote(p);
        if (!quote && (p.unallocated || p.uncovered)) return;
        await write("/movements", {
          ...fundingBody,
          amount: Number(amount),
          note: description,
          category,
          transactionDate: date,
          revision: p.revision,
          adaptive: true,
          approveProtected: protectedOK,
          acceptUncovered: accept,
          ...(accountId ? { accountId } : {}),
        });
      }
    });
  }
  const list = kind === "income" ? incomes : expenses;
  return (
    <Sheet
      standalone={standalone}
      title={edit ? t("ux.editTransaction") : t("ux.addTransaction")}
      close={close}
      busy={busy}
    >
      <form onSubmit={submit} className="ux-form">
        {!edit && !income && (
          <div
            className="ux-segment"
            role="group"
            aria-label={t("ux.transactionType")}
          >
            {(["expense", "income"] as const).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                disabled={busy}
                onClick={() => {
                  setKind(k);
                  setCategory(k === "income" ? "salary" : "food");
                  setOverride("");
                  setProtectedOK(false);
                  clear();
                }}
              >
                {t(`ui.${k}`)}
              </button>
            ))}
          </div>
        )}
        {!income ? (
          <fieldset disabled={busy}>
            <VField label="amount">
              <Amount
                value={amount}
                onChange={(v) => {
                  setAmount(v);
                  clear();
                }}
              />
            </VField>
            <div className="ux-two">
              <VField label={kind === "income" ? "sourceCategory" : "category"}>
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    setProtectedOK(false);
                    clear();
                  }}
                >
                  {(list.includes(category) ? list : [category, ...list]).map(
                    (k) => (
                      <option key={k} value={k}>
                        {t(`v2.${k}`)}
                      </option>
                    ),
                  )}
                </select>
              </VField>
              <VField label="date">
                <input
                  type="date"
                  max={today()}
                  value={date}
                  required
                  onChange={(e) => {
                    setDate(e.target.value);
                    clear();
                  }}
                />
              </VField>
            </div>
            <VField label="optionalDescription">
              <input
                maxLength={160}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  clear();
                }}
              />
            </VField>
            {accounts &&
              accounts.accounts.some(
                (x) => !x.archived || x.id === accountId,
              ) && (
                <AccountPicker
                  accounts={accounts.accounts}
                  value={accountId}
                  purpose={kind}
                  onChange={(id) => {
                    setChosen(id);
                    clear();
                  }}
                />
              )}
            {kind === "expense" && !linked && (
              <>
                <details
                  className="acct-counts"
                  open={protectedSource || !!override}
                >
                  <summary>
                    <span>
                      {t("acct.countsAgainst", {
                        name: allocLabel(funding, state),
                      })}
                    </span>
                    <span className="acct-counts-change">
                      {t("acct.change")}
                    </span>
                  </summary>
                  <VField label="funding">
                    <select
                      value={override}
                      onChange={(e) => {
                        setOverride(e.target.value);
                        setProtectedOK(false);
                        clear();
                      }}
                    >
                      <option value="">
                        {t("ux.suggestedFunding", {
                          name: allocLabel(suggested(category), state),
                        })}
                      </option>
                      {fundingKeys.map((k) => (
                        <option key={k} value={k}>
                          {allocLabel(k, state)} ·{" "}
                          {money(
                            state.balances[k as keyof LiveState["balances"]] ??
                              0,
                          )}
                        </option>
                      ))}
                      {state.goals
                        .filter((g) => eligibleGoal(g.id))
                        .map((g) => (
                          <option key={g.id} value={`goal:${g.id}`}>
                            {g.name} · {money(g.saved)}
                          </option>
                        ))}
                      {!!override.startsWith("goal:") &&
                        !eligibleGoal(override.slice(5)) && (
                          <option value={override}>
                            {allocLabel(override, state)}
                          </option>
                        )}
                    </select>
                  </VField>
                  <p className="fine">{t("ux.fundingExplanation")}</p>
                </details>
                {protectedSource && changesFunding && (
                  <label className="consent">
                    <input
                      type="checkbox"
                      checked={protectedOK}
                      onChange={(e) => setProtectedOK(e.target.checked)}
                      required
                    />
                    {t("ux.approveSavings", {
                      name: allocLabel(funding, state),
                    })}
                  </label>
                )}
              </>
            )}
          </fieldset>
        ) : (
          <fieldset disabled={busy}>
            <h3>{t("ux.incomePlan")}</h3>
            <p className="muted">
              {t("ux.incomePlanHelp", { amount: money(Number(amount)) })}
            </p>
            {!!income.plan.covered && (
              <p className="notice">
                {t("ux.coveredFirst", { amount: money(income.plan.covered) })}
              </p>
            )}
            <div className="ux-quiet-actions">
              <button
                type="button"
                className="text-button"
                onClick={() => setCustom(!custom)}
              >
                {t(custom ? "ux.hideAmounts" : "ux.customize")}
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setAlloc(fromPlan(income.plan));
                  setAccept(false);
                }}
              >
                {t("ux.restoreRecommendation")}
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setAlloc({});
                  setAccept(false);
                }}
              >
                {t("ux.leaveUnallocated")}
              </button>
            </div>
            <ul className="ux-lines">
              {Object.keys(fromPlan(income.plan)).map((key) => (
                <li key={key}>
                  {custom ? (
                    <label className="field ux-inline-field">
                      <span>
                        {allocLabel(key, state)}{" "}
                        <small>
                          {t("ux.recommendedAmount", {
                            amount: money(fromPlan(income.plan)[key]),
                          })}
                        </small>
                      </span>
                      <Amount
                        min={0}
                        value={alloc[key] ?? 0}
                        onChange={(v) => {
                          setAlloc({ ...alloc, [key]: Number(v) });
                          setAccept(false);
                        }}
                      />
                    </label>
                  ) : (
                    <>
                      <span>{allocLabel(key, state)}</span>
                      <strong>{money(alloc[key] ?? 0)}</strong>
                    </>
                  )}
                </li>
              ))}
              <li>
                <span>{t("ux.totalAllocated")}</span>
                <strong>{money(available - unallocated)}</strong>
              </li>
              <li>
                <span>{t("v2.unallocated")}</span>
                <strong>{money(unallocated)}</strong>
              </li>
            </ul>
            {income.plan.essentialNeed > (alloc.essentials ?? 0) && (
              <p className="notice">
                {t("ux.essentialGap", {
                  amount: money(
                    income.plan.essentialNeed - (alloc.essentials ?? 0),
                  ),
                })}
              </p>
            )}
            {unallocated < 0 && <VError error="ALLOCATION_EXCEEDS_FUNDS" />}
          </fieldset>
        )}
        {quote && (quote.unallocated > 0 || quote.uncovered > 0) && (
          <div className="ux-impact" role="status">
            {!!quote.unallocated && (
              <p>
                {t("ux.useUnallocated", { amount: money(quote.unallocated) })}
              </p>
            )}
            {!!quote.uncovered && (
              <p className="notice">
                {t("ux.uncoveredNotice", { amount: money(quote.uncovered) })}
              </p>
            )}
          </div>
        )}
        {impact && <ImpactView impact={impact} state={state} />}
        {(impact || (quote?.uncovered ?? 0) > 0 || essentialWarning > 0) && (
          <label className="consent">
            <input
              type="checkbox"
              checked={accept}
              onChange={(e) => setAccept(e.target.checked)}
              required
            />
            {t("ux.acceptImpact")}
          </label>
        )}
        <VError error={error} />
        {onHelp &&
          (!!quote?.uncovered ||
            (impact?.change.uncovered ?? 0) < 0 ||
            error === "RESERVED_FUNDS" ||
            error === "RECONCILIATION_REQUIRED") && (
            <button type="button" className="text-button" onClick={onHelp}>
              {t("ux.adjustAllocation")}
            </button>
          )}
        <div className="ux-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => {
              if (income) {
                setIncome(undefined);
                clear();
              } else close();
            }}
          >
            {t(income ? "ux.back" : "ux.cancel")}
          </button>
          <button
            className="button primary"
            disabled={busy || (!!income && unallocated < 0)}
          >
            {busy
              ? t("ui.processing")
              : edit
                ? t("ui.save_changes")
                : !income && kind === "income"
                  ? t("ux.previewAllocation")
                  : t("ux.saveTransaction")}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

export function RoutedTransactionEditor({
  id,
  ...props
}: {
  id: string;
  state: LiveState;
  refresh: () => Promise<void>;
  close: () => void;
  done: () => void;
  onHelp: () => void;
}) {
  const [result, setResult] = useState<{ row?: Transaction; error?: string }>();
  useEffect(() => {
    let live = true;
    api<{ transaction: Transaction }>(`/transactions/${id}`).then(
      ({ transaction: row }) => {
        if (live)
          setResult(
            row.voided || !["income", "expense"].includes(row.kind)
              ? { error: "NOT_FOUND" }
              : { row },
          );
      },
      (e) => {
        if (live) setResult({ error: code(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [id]);
  return result?.row ? (
    <TransactionSheet standalone edit={result.row} {...props} />
  ) : (
    <section className="panel">
      {result?.error ? (
        <VError error={result.error} />
      ) : (
        <p role="status">{t("ux.loading")}</p>
      )}
    </section>
  );
}
