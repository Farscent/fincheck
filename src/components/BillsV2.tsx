import { formatDate } from "../../shared/locale";
import type { Snapshot } from "../../shared/finance";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { t, useLocale } from "../i18n";
import { today, addDays } from "../../shared/dates";
import { MonthControl, VField, VError, code, money } from "./TransactionsV2";
import { Plus } from "lucide-react";
import { Link, navigate } from "../routes";
import { useWrite } from "./UX";
import { Amount, readAmount } from "./Amount";
import { AccountPicker, useAccounts } from "./account-ui";

function billStatus(bill: { remaining: number; dueDate: string }) {
  if (bill.remaining === 0)
    return { tone: "paid", label: t("bills.statusPaid") };
  if (bill.dueDate < today())
    return { tone: "overdue", label: t("bills.statusOverdue") };
  const days = Math.round(
    (Date.parse(bill.dueDate) - Date.parse(today())) / 86_400_000,
  );
  return {
    tone: days <= 3 ? "soon" : "later",
    label:
      days === 0
        ? t("bills.statusToday")
        : days === 1
          ? t("bills.statusTomorrow")
          : t("bills.statusIn", { count: days }),
  };
}

export function BillsV2({
  revision,
  refresh,
  offline,
  state,
  monthQuery,
}: {
  revision: number;
  refresh: () => Promise<void>;
  offline: boolean;
  state: Snapshot & { safeToSpend: number };
  monthQuery?: string | null;
}) {
  const locale = useLocale();
  const month =
    monthQuery && /^(19\d\d|20\d\d|2100)-(0[1-9]|1[0-2])$/.test(monthQuery)
      ? monthQuery
      : today().slice(0, 7);
  const accounts = useAccounts(revision).data;
  const [payAccount, setPayAccount] = useState("");
  const [data, setData] = useState<any>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [commandId, setCommandId] = useState(crypto.randomUUID());
  useEffect(() => {
    let active = true;
    api("/planning?month=" + month)
      .then((d) => {
        if (active) setData(d);
      })
      .catch((e) => active && setError(code(e)));
    return () => {
      active = false;
    };
  }, [month, revision]);
  async function write(path: string, body: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path, body);
      await refresh();
      setCommandId(crypto.randomUUID());
    } catch (e) {
      setError(code(e));
    } finally {
      setBusy(false);
    }
  }
  const monthly = (data?.monthlyBills ?? []) as {
    amount: number;
    paid: number;
    remaining: number;
  }[];
  const totalBills = monthly.reduce((n, b) => n + b.amount, 0),
    paidBills = monthly.reduce((n, b) => n + Math.min(b.paid, b.amount), 0),
    left = monthly.reduce((n, b) => n + b.remaining, 0),
    percent = totalBills ? Math.round((paidBills / totalBills) * 100) : 0;
  function preferences(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void write("/planning/preferences", {
      expectedIncome: readAmount(f.get("expectedIncome")),
      nextIncomeDate: f.get("nextIncomeDate") || null,
      emergencyPercent: Number(f.get("emergencyPercent")),
      goalPercent: Number(f.get("goalPercent")),
      commandId,
    });
  }
  return (
    <section className="panel studio-bills">
      <div className="ux-row">
        <MonthControl
          month={month}
          setMonth={(m) => navigate(`/bills?month=${m}`, { keepScroll: true })}
        />
        {!offline && (
          <Link
            className="button primary"
            href={`/bills/new?from=${encodeURIComponent(`/bills?month=${month}`)}`}
          >
            <Plus size={18} />
            {t("v2.addBill")}
          </Link>
        )}
      </div>
      <VError error={error} />
      {data && (
        <>
          <section className="bills-summary" aria-labelledby="bills-left">
            <div className="bills-summary-top">
              <h2 id="bills-left">{t("bills.leftToPay")}</h2>
              <span className="bills-percent">
                {t("bills.percentPaid", { percent })}
              </span>
            </div>
            <strong className="bills-left">{money(left)}</strong>
            <dl>
              <div>
                <dt>{t("bills.total")}</dt>
                <dd>{money(totalBills)}</dd>
              </div>
              <div>
                <dt>{t("bills.paid")}</dt>
                <dd>{money(paidBills)}</dd>
              </div>
            </dl>
          </section>
          {!data.monthlyBills.length && <p>{t("v2.noBills")}</p>}
          <div className="bills-list">
            {data.monthlyBills.map((bill: any) => {
              const status = billStatus(bill);
              return (
                <details
                  className="bill-card"
                  data-tone={status.tone}
                  key={bill.instanceId}
                >
                  <summary>
                    <span className="bill-card-main">
                      <strong>{bill.name}</strong>
                      <small>
                        {t(`v2.${bill.category}`)} · {t("v2." + bill.frequency)}
                      </small>
                    </span>
                    <span className="bill-card-side">
                      <strong>
                        {money(
                          bill.remaining > 0 ? bill.remaining : bill.amount,
                        )}
                      </strong>
                      <span className="bill-pill">{status.label}</span>
                    </span>
                  </summary>
                  <div className="bill-card-body">
                    <p>
                      {formatDate(bill.dueDate, locale)} ·{" "}
                      {t("v2." + bill.frequency)} · {money(bill.amount)}
                    </p>
                    <p>
                      {t("v2.fundingStatus")}: {t("v2." + bill.fundingStatus)} ·{" "}
                      {t("v2.paymentStatus")}: {t("v2." + bill.paymentStatus)}
                    </p>
                    <p>
                      {t("v2.remaining")}: {money(bill.remaining)} ·{" "}
                      {t("copilot.billReserved")}: {money(bill.reserved)} ·{" "}
                      {t("copilot.billPaid")}: {money(bill.paid)}
                    </p>
                    {bill.remaining > 0 && (
                      <div className="form-grid">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void write("/bills/reserve", {
                              instanceId: bill.instanceId,
                              amount: readAmount(
                                new FormData(e.currentTarget).get("amount"),
                              ),
                              revision,
                              commandId,
                            });
                          }}
                          onChange={() => setCommandId(crypto.randomUUID())}
                        >
                          <VField label="reserved">
                            <Amount
                              name="amount"
                              min={0}
                              max={bill.remaining}
                              defaultValue={bill.reserved}
                            />
                          </VField>
                          <button
                            className="button secondary"
                            disabled={busy || offline}
                          >
                            {t("v2.reserve")}
                          </button>
                        </form>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const f = new FormData(e.currentTarget);
                            void write("/movements", {
                              envelope: "essentials",
                              billInstanceId: bill.instanceId,
                              category: bill.category,
                              amount: readAmount(f.get("amount")),
                              note: bill.name,
                              transactionDate: f.get("date"),
                              accountId: payAccount || accounts?.primaryId,
                              commandId,
                            });
                          }}
                          onChange={() => setCommandId(crypto.randomUUID())}
                        >
                          <VField label="amount">
                            <Amount name="amount" max={bill.remaining} />
                          </VField>
                          <VField label="date">
                            <input
                              name="date"
                              type="date"
                              max={today()}
                              defaultValue={today()}
                              required
                            />
                          </VField>
                          {accounts && (
                            <AccountPicker
                              accounts={accounts.accounts}
                              value={payAccount || accounts.primaryId}
                              purpose="expense"
                              onChange={setPayAccount}
                            />
                          )}
                          <button
                            className="button secondary"
                            disabled={busy || offline}
                          >
                            {t("v2.pay")}
                          </button>
                        </form>
                      </div>
                    )}
                    <details>
                      <summary>{t("v2.end")}</summary>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void write("/bills/end", {
                            id: bill.id,
                            endDate: new FormData(e.currentTarget).get(
                              "endDate",
                            ),
                            commandId,
                          });
                        }}
                        onChange={() => setCommandId(crypto.randomUUID())}
                      >
                        <VField label="endBill">
                          <input
                            type="date"
                            name="endDate"
                            min={bill.start_date}
                            defaultValue={bill.dueDate}
                            required
                          />
                        </VField>
                        <button
                          className="button secondary"
                          disabled={busy || offline}
                        >
                          {t("v2.end")}
                        </button>
                      </form>
                    </details>
                  </div>
                </details>
              );
            })}
          </div>
          <details className="bills-planning">
            <summary>{t("bills.planningDetails")}</summary>
            <p>
              {formatDate(data.context.start, locale)} –{" "}
              {formatDate(data.context.end, locale)} ·{" "}
              {t("v2." + data.context.assumption)}
            </p>
            <p className="fine">{t("v2.periodNote")}</p>
            <dl className="ledger-summary">
              {[
                "existingEssentials",
                "reservedBills",
                "outstandingBills",
                "unfundedBills",
                "livingEstimate",
                "expectedIncome",
              ].map((k) => (
                <div key={k}>
                  <dt>{t("v2." + k)}</dt>
                  <dd>{money(data.context[k])}</dd>
                </div>
              ))}
            </dl>
            <details>
              <summary>{t("v2.preferences")}</summary>
              <form
                onSubmit={preferences}
                onChange={() => setCommandId(crypto.randomUUID())}
                key={revision}
              >
                <div className="form-grid">
                  <VField label="expectedIncome">
                    <Amount
                      name="expectedIncome"
                      min={0}
                      defaultValue={data.preferences.expected_income}
                    />
                  </VField>
                  {(
                    [
                      ["emergencyPercent", data.preferences.emergency_percent],
                      ["goalPercent", data.preferences.goal_percent],
                    ] as const
                  ).map(([name, percent]) => (
                    <VField key={name} label={name}>
                      <input
                        name={name}
                        type="number"
                        min="0"
                        step="1"
                        max="100"
                        placeholder="0"
                        defaultValue={percent || ""}
                      />
                    </VField>
                  ))}
                  <VField label="nextIncome">
                    <input
                      name="nextIncomeDate"
                      type="date"
                      min={addDays(today(), 1)}
                      defaultValue={data.preferences.next_income_date ?? ""}
                    />
                  </VField>
                </div>
                <button className="button secondary" disabled={busy || offline}>
                  {t("v2.preferences")}
                </button>
              </form>
            </details>
            <details>
              <summary>{t("v2.monthlyRecords")}</summary>
              <dl className="ledger-summary">
                {[
                  "income",
                  "expenses",
                  "netCashFlow",
                  "savingsAllocations",
                  "emergencyContributions",
                  "goalContributions",
                ].map((key) => (
                  <div key={key}>
                    <dt>{t(`v2.${key}`)}</dt>
                    <dd>{money(data.summary[key])}</dd>
                  </div>
                ))}
              </dl>
            </details>
            <details>
              <summary>{t("v2.currentReserves")}</summary>
              <p>
                {t("v2.emergency")}: {money(state.balances.emergency)} /{" "}
                {money(
                  state.profile.monthlyEssentials *
                    state.profile.emergencyMonths,
                )}
              </p>
              <p>
                {t("v2.safeToSpend")}: {money(state.safeToSpend)}
              </p>
              {state.goals
                .filter((goal) => goal.status !== "deleted")
                .map((goal) => (
                  <p key={goal.id}>
                    {goal.name}: {money(goal.saved)} / {money(goal.target)}
                  </p>
                ))}
            </details>
          </details>
          <p className="fine">{t("v2.billNote")}</p>
        </>
      )}
    </section>
  );
}

export function BillForm({
  refresh,
  offline,
  done,
  close,
}: {
  refresh: () => Promise<void>;
  offline: boolean;
  done: () => void;
  close: () => void;
}) {
  const { write, run, busy, error } = useWrite(refresh, done);
  function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void run(() =>
      write("/bills", {
        name: f.get("name"),
        amount: readAmount(f.get("amount")),
        category: f.get("category"),
        frequency: f.get("frequency"),
        startDate: f.get("startDate"),
        priority: Number(f.get("priority")),
      }),
    );
  }
  return (
    <section className="panel ux-form-page" aria-label={t("v2.addBill")}>
      <div className="ux-sheet-body">
        <form className="ux-form" onSubmit={create}>
          <div className="form-grid">
            <VField label="billName">
              <input name="name" maxLength={80} required />
            </VField>
            <VField label="amount">
              <Amount name="amount" />
            </VField>
            <VField label="category">
              <select name="category">
                {[
                  "rent",
                  "utilities",
                  "transport",
                  "education",
                  "debt",
                  "family",
                  "subscription",
                  "other",
                ].map((k) => (
                  <option key={k} value={k}>
                    {t("v2." + k)}
                  </option>
                ))}
              </select>
            </VField>
            <VField label="frequency">
              <select name="frequency" defaultValue="monthly">
                {["once", "weekly", "monthly", "yearly"].map((k) => (
                  <option key={k} value={k}>
                    {t("v2." + k)}
                  </option>
                ))}
              </select>
            </VField>
            <VField label="due">
              <input
                name="startDate"
                type="date"
                defaultValue={today()}
                required
              />
            </VField>
            <VField label="priority">
              <input
                name="priority"
                type="number"
                min="1"
                max="3"
                step="1"
                defaultValue="1"
                required
              />
            </VField>
          </div>
          <VError error={error} />
          <div className="ux-actions">
            <button
              type="button"
              className="button secondary"
              onClick={close}
              disabled={busy}
            >
              {t("ux.cancel")}
            </button>
            <button className="button primary" disabled={busy || offline}>
              {t("v2.addBill")}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
