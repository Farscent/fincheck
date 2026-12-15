import { useEffect, useState, type FormEvent } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ArrowRight,
  ChevronRight,
  CreditCard,
  Pencil,
  Plus,
} from "lucide-react";
import { api } from "../api";
import { t } from "../i18n";
import { today } from "../../shared/dates";
import {
  ACCOUNT_KINDS,
  ACCOUNT_THEMES,
  isCredit,
  type AccountKind,
  type AccountTheme,
} from "../../shared/accounts";
import { Link, navigate, returnTo, useLocation } from "../routes";
import { Amount } from "./Amount";
import { Button } from "./ui/primitives";
import { Actions, Sheet, VError, code, money, useWrite } from "./UX";
import type { LiveState } from "./UX";
import { MonthControl } from "./TransactionsV2";
import {
  AField,
  AccountCard,
  KindIcon,
  accountName,
  accountSub,
  dueText,
  shortDate,
  useAccounts,
  type AccountView,
} from "./account-ui";

const pct = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

function ChangeChip({ change }: { change: number | null }) {
  if (change === null || change === 0) return null;
  return (
    <span className="acct-change" data-tone={change > 0 ? "up" : "down"}>
      {change > 0 ? (
        <ArrowUpRight size={14} aria-hidden="true" />
      ) : (
        <ArrowDownLeft size={14} aria-hidden="true" />
      )}
      {t(change > 0 ? "acct.changeUp" : "acct.changeDown", {
        amount: money(Math.abs(change)),
      })}
    </span>
  );
}

function Figures({
  rows,
}: {
  rows: { label: string; value: string; note?: string }[];
}) {
  return (
    <dl className="acct-figures">
      {rows.map((row) => (
        <div key={row.label}>
          <dt>{row.label}</dt>
          <dd>
            {row.note && <small>{row.note}</small>}
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function AccountsPage({
  state,
  offline,
}: {
  state: LiveState;
  offline: boolean;
}) {
  const { address, search } = useLocation();
  const asked = search.get("kind");
  const kind = (ACCOUNT_KINDS as readonly string[]).includes(asked ?? "")
    ? (asked as AccountKind)
    : "all";
  const { data, error } = useAccounts(state.revision);
  const origin = `from=${encodeURIComponent(address)}`;
  if (!data)
    return error ? (
      <VError error={error} />
    ) : (
      <p role="status">{t("ux.loading")}</p>
    );
  const active = data.accounts.filter((a) => !a.archived),
    archived = data.accounts.filter((a) => a.archived),
    present = ACCOUNT_KINDS.filter((k) => active.some((a) => a.kind === k)),
    shown = kind === "all" ? active : active.filter((a) => a.kind === kind);
  const group = {
    balance: shown.reduce((s, a) => s + a.balance, 0),
    owed: shown.reduce((s, a) => s + a.owed, 0),
    start: shown.reduce((s, a) => s + a.startOfMonth, 0),
    in: shown.reduce((s, a) => s + a.moneyIn, 0),
    used: shown.reduce((s, a) => s + a.used, 0),
    available: shown.reduce((s, a) => s + (a.available ?? 0), 0),
  };
  const credit = kind === "credit";
  const onlyDefault =
    active.length === 1 && active[0].balance === 0 && !active[0].name;
  return (
    <div className="acct-page">
      <section className="acct-networth" aria-labelledby="acct-networth">
        <div className="acct-networth-top">
          <h2 id="acct-networth">{t("acct.netWorth")}</h2>
          <ChangeChip change={data.summary.change} />
        </div>
        <strong className="acct-networth-total">
          {money(data.summary.total)}
        </strong>
        <dl className="acct-networth-split">
          <div>
            <dt>{t("acct.assets")}</dt>
            <dd>{money(data.summary.assets)}</dd>
          </div>
          <div>
            <dt>{t("acct.owed")}</dt>
            <dd>{money(data.summary.owed)}</dd>
          </div>
        </dl>
        <p>{t("acct.netWorthNote")}</p>
      </section>

      <div className="acct-toolbar">
        {present.length > 1 && (
          <div
            className="ux-segment"
            role="group"
            aria-label={t("acct.filter")}
          >
            {(["all", ...present] as const).map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                onClick={() =>
                  navigate(k === "all" ? "/accounts" : `/accounts?kind=${k}`, {
                    replace: true,
                    keepScroll: true,
                  })
                }
              >
                {t(k === "all" ? "acct.all" : `acct.kind.${k}`)}
              </button>
            ))}
          </div>
        )}
        <Button asChild>
          <Link href={`/accounts/new?${origin}`}>
            <Plus size={18} aria-hidden="true" />
            {t("acct.add")}
          </Link>
        </Button>
      </div>

      {kind !== "all" && shown.length > 0 && (
        <section className="acct-group" aria-label={t(`acct.kind.${kind}`)}>
          <Figures
            rows={
              credit
                ? [
                    { label: t("acct.owedNow"), value: money(group.owed) },
                    {
                      label: t("acct.available"),
                      value: money(group.available),
                    },
                    { label: t("acct.used"), value: money(group.used) },
                  ]
                : [
                    { label: t("acct.remaining"), value: money(group.balance) },
                    {
                      label: t("acct.startOfMonth"),
                      value: money(group.start),
                    },
                    { label: t("acct.moneyIn"), value: money(group.in) },
                    {
                      label: t("acct.used"),
                      value: money(group.used),
                      note:
                        group.start > 0
                          ? `${pct(group.used, group.start)}%`
                          : undefined,
                    },
                  ]
            }
          />
        </section>
      )}

      {active.length > 1 && (
        <Link className="acct-row-link" href={`/accounts/transfer?${origin}`}>
          <ArrowLeftRight size={18} aria-hidden="true" />
          <span>{t("acct.moveMoney")}</span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      )}

      {onlyDefault && (
        <section className="panel acct-intro">
          <h2>{t("acct.emptyTitle")}</h2>
          <p>{t("acct.emptyBody")}</p>
        </section>
      )}

      <div className="acct-stack" data-count={shown.length}>
        {shown.map((a) => (
          <AccountCard
            key={a.id}
            account={a}
            href={`/accounts/${a.id}`}
            stacked
          />
        ))}
      </div>

      {archived.length > 0 && (
        <details className="acct-archived">
          <summary>{t("acct.archived", { count: archived.length })}</summary>
          <ul className="ux-lines">
            {archived.map((a) => (
              <li key={a.id}>
                <span>
                  {accountName(a)} <small>{t(`acct.kind.${a.kind}`)}</small>
                </span>
                <Link
                  className="text-button"
                  href={`/accounts/${a.id}/edit?${origin}`}
                >
                  {t("acct.restore")}
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type Item = {
  source: "transaction" | "transfer";
  id: string;
  kind: string;
  amount: number;
  description: string;
  category: string;
  date: string;
  direction?: "in" | "out";
  fromAccount?: string;
  toAccount?: string;
};
type Detail = { month: string; account: AccountView; items: Item[] };

function DeleteTransfer({
  item,
  refresh,
  close,
}: {
  item: Item;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const { busy, error, run, write } = useWrite(refresh, close);
  return (
    <Sheet title={t("acct.deleteTransfer")} close={close} busy={busy}>
      <p>{t("acct.deleteTransferBody", { amount: money(item.amount) })}</p>
      <VError error={error} />
      <div className="ux-actions">
        <button className="button secondary" onClick={close} disabled={busy}>
          {t("ux.cancel")}
        </button>
        <button
          className="button ux-danger"
          disabled={busy}
          onClick={() =>
            void run(() =>
              write("/accounts/transfers/delete", { transferId: item.id }),
            )
          }
        >
          {busy ? t("ui.processing") : t("ux.delete")}
        </button>
      </div>
    </Sheet>
  );
}

export function AccountDetail({
  id,
  state,
  refresh,
  offline,
}: {
  id: string;
  state: LiveState;
  refresh: () => Promise<void>;
  offline: boolean;
}) {
  const { address, search } = useLocation();
  const asked = search.get("month");
  const month =
    asked && /^(19\d\d|20\d\d|2100)-(0[1-9]|1[0-2])$/.test(asked)
      ? asked
      : today().slice(0, 7);
  const [detail, setDetail] = useState<Detail>(),
    [error, setError] = useState(""),
    [removing, setRemoving] = useState<Item>();
  const all = useAccounts(state.revision);
  useEffect(() => {
    let active = true;
    api<Detail>(`/accounts/${id}?month=${month}`)
      .then((d) => {
        if (active) {
          setDetail(d);
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(code(e));
      });
    return () => {
      active = false;
    };
  }, [id, month, state.revision]);
  if (!detail)
    return error ? (
      <section className="panel">
        <VError error={error} />
        <Link className="button primary" href="/accounts">
          {t("acct.title")}
        </Link>
      </section>
    ) : (
      <p role="status">{t("ux.loading")}</p>
    );
  const a = detail.account,
    credit = isCredit(a),
    names = new Map(
      (all.data?.accounts ?? []).map((x) => [x.id, accountName(x)]),
    ),
    origin = `from=${encodeURIComponent(address)}`;
  const groups = new Map<string, Item[]>();
  for (const item of detail.items)
    groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  const label = (item: Item) => {
    if (item.source === "transfer") {
      const other = names.get(
        (item.direction === "in" ? item.fromAccount : item.toAccount) ?? "",
      );
      return item.kind === "card_payment"
        ? t("acct.cardPaymentFrom", { name: other ?? "" })
        : t(item.direction === "in" ? "acct.transferFrom" : "acct.transferTo", {
            name: other ?? "",
          });
    }
    if (item.kind === "adjustment") return t("acct.openingBalance");
    return item.description || t(`v2.${item.category}`);
  };
  return (
    <div className="acct-page">
      <section className="acct-detail-head" data-theme={a.theme}>
        <div className="acct-detail-title">
          <KindIcon kind={a.kind} size={22} />
          <div>
            <strong>{accountName(a)}</strong>
            <small>
              {[t(`acct.kind.${a.kind}`), accountSub(a)]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </div>
        </div>
        <span className="acct-detail-amount">
          <small>{t(credit ? "acct.owedNow" : "acct.remaining")}</small>
          <strong>{money(credit ? a.owed : a.balance)}</strong>
        </span>
        {a.archived && <p className="notice">{t("acct.isArchived")}</p>}
        <Figures
          rows={
            credit
              ? [
                  { label: t("acct.limit"), value: money(a.creditLimit) },
                  {
                    label: t("acct.available"),
                    value: money(a.available ?? 0),
                  },
                  {
                    label: t("acct.dueDate"),
                    value: a.due
                      ? `${shortDate(a.due.date)} · ${dueText(a.due)}`
                      : a.dueDay
                        ? t("acct.dayOfMonth", { day: a.dueDay })
                        : "—",
                  },
                ]
              : [
                  {
                    label: t("acct.startOfMonth"),
                    value: money(a.startOfMonth),
                  },
                  { label: t("acct.moneyIn"), value: money(a.moneyIn) },
                  {
                    label: t("acct.used"),
                    value: money(a.used),
                    note:
                      a.startOfMonth > 0
                        ? `${pct(a.used, a.startOfMonth)}%`
                        : undefined,
                  },
                ]
          }
        />
      </section>

      {!a.archived && (
        <div className="acct-actions">
          <Button asChild>
            <Link href={`/transactions/new?account=${a.id}&${origin}`}>
              <Plus size={18} aria-hidden="true" />
              {t("ux.addTransaction")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link
              href={
                credit
                  ? `/accounts/transfer?to=${a.id}&${origin}`
                  : `/accounts/transfer?source=${a.id}&${origin}`
              }
            >
              {credit ? (
                <CreditCard size={18} aria-hidden="true" />
              ) : (
                <ArrowLeftRight size={18} aria-hidden="true" />
              )}
              {t(credit ? "acct.payCard" : "acct.moveMoney")}
            </Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/accounts/${a.id}/edit?${origin}`}>
              <Pencil size={18} aria-hidden="true" />
              {t("acct.edit")}
            </Link>
          </Button>
        </div>
      )}

      <section className="panel">
        <div className="ux-row">
          <h2>{t("acct.activity")}</h2>
          <MonthControl
            month={month}
            setMonth={(m) =>
              navigate(`/accounts/${a.id}?month=${m}`, {
                replace: true,
                keepScroll: true,
              })
            }
          />
        </div>
        {detail.items.length === 0 ? (
          <p className="muted">{t("acct.noActivity")}</p>
        ) : (
          [...groups].map(([date, items]) => (
            <div className="acct-day" key={date}>
              <h3>{shortDate(date)}</h3>
              <ul className="acct-activity">
                {items.map((item) => {
                  const incoming =
                    item.source === "transfer"
                      ? item.direction === "in"
                      : item.kind === "income" ||
                        (item.kind === "adjustment" && !credit);
                  const editable =
                    item.source === "transaction" &&
                    (item.kind === "income" || item.kind === "expense");
                  return (
                    <li key={`${item.source}-${item.id}`}>
                      <span
                        className="acct-activity-icon"
                        data-tone={incoming ? "in" : "out"}
                      >
                        {incoming ? (
                          <ArrowDownLeft size={16} aria-hidden="true" />
                        ) : (
                          <ArrowUpRight size={16} aria-hidden="true" />
                        )}
                      </span>
                      <span className="acct-activity-text">
                        {editable ? (
                          <Link
                            href={`/transactions/${item.id}/edit?${origin}`}
                          >
                            {label(item)}
                          </Link>
                        ) : (
                          <span>{label(item)}</span>
                        )}
                        <small>
                          {item.source === "transfer"
                            ? t(
                                item.kind === "card_payment"
                                  ? "acct.cardPayment"
                                  : "acct.transfer",
                              )
                            : item.description
                              ? t(`v2.${item.category}`)
                              : t(
                                  item.kind === "income"
                                    ? "v2.income"
                                    : "ui.expense",
                                )}
                        </small>
                      </span>
                      <strong data-tone={incoming ? "in" : "out"}>
                        {incoming ? "+" : "−"}
                        {money(item.amount)}
                      </strong>
                      {item.source === "transfer" && !offline && (
                        <Actions
                          label={t("ux.itemActions", { name: label(item) })}
                          actions={[
                            {
                              label: t("ux.delete"),
                              danger: true,
                              run: () => setRemoving(item),
                            },
                          ]}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </section>
      {removing && (
        <DeleteTransfer
          item={removing}
          refresh={refresh}
          close={() => setRemoving(undefined)}
        />
      )}
    </div>
  );
}

const days = Array.from({ length: 31 }, (_, i) => i + 1);

export function AccountForm({
  id,
  origin,
  state,
  refresh,
  done,
}: {
  id?: string;
  origin: string;
  state: LiveState;
  refresh: () => Promise<void>;
  done: () => void;
}) {
  const { data, error: loadError } = useAccounts(state.revision);
  const existing = id ? data?.accounts.find((a) => a.id === id) : undefined;
  const [seeded, setSeeded] = useState(!id);
  const [kind, setKind] = useState<AccountKind>("debit"),
    [name, setName] = useState(""),
    [institution, setInstitution] = useState(""),
    [last4, setLast4] = useState(""),
    [theme, setTheme] = useState<AccountTheme>("forest"),
    [opening, setOpening] = useState(""),
    [limit, setLimit] = useState(""),
    [statementDay, setStatementDay] = useState(""),
    [dueDay, setDueDay] = useState("");
  useEffect(() => {
    if (!existing || seeded) return;
    setKind(existing.kind);
    setName(existing.name);
    setInstitution(existing.institution);
    setLast4(existing.last4);
    setTheme(existing.theme);
    setLimit(String(existing.creditLimit || ""));
    setStatementDay(existing.statementDay ? String(existing.statementDay) : "");
    setDueDay(existing.dueDay ? String(existing.dueDay) : "");
    setSeeded(true);
  }, [existing, seeded]);
  const { busy, error, run, write, setError } = useWrite(refresh, done);
  const credit = kind === "credit";
  const common = {
    name: name.trim() || (existing ? "" : t(`acct.kind.${kind}`)),
    institution: institution.trim(),
    last4,
    theme,
  };
  const cardFields = credit
    ? {
        creditLimit: Number(limit),
        statementDay: statementDay ? Number(statementDay) : null,
        dueDay: dueDay ? Number(dueDay) : null,
      }
    : {};
  async function submit(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      if (id) {
        await api("/accounts/update", {
          accountId: id,
          ...common,
          name: name.trim() || accountName({ name: "", kind }),
          ...cardFields,
        });
        await refresh();
        done();
      } else
        await write("/accounts", {
          kind,
          ...common,
          ...cardFields,
          ...(credit
            ? { openingOwed: Number(opening) || 0 }
            : { openingBalance: Number(opening) || 0 }),
        });
    });
  }
  async function archive(archived: boolean) {
    await run(async () => {
      await api("/accounts/archive", { accountId: id, archived });
      await refresh();
      navigate("/accounts", { replace: true });
    });
  }
  if (id && !existing)
    return loadError ? (
      <VError error={loadError} />
    ) : (
      <p role="status">{t("ux.loading")}</p>
    );
  const preview = {
    kind,
    name: name.trim() || (existing ? "" : t(`acct.kind.${kind}`)),
    institution,
    last4,
    theme,
    balance: credit
      ? -(Number(opening) || existing?.owed || 0)
      : Number(opening) || existing?.balance || 0,
    owed: credit ? Number(opening) || existing?.owed || 0 : 0,
    creditLimit: Number(limit) || 0,
    available: credit
      ? Math.max(
          0,
          (Number(limit) || 0) - (Number(opening) || existing?.owed || 0),
        )
      : null,
    used: existing?.used ?? 0,
    due: existing?.due ?? null,
  };
  return (
    <section
      className="panel ux-form-page acct-form"
      aria-label={t(id ? "acct.editTitle" : "acct.newTitle")}
    >
      <div className="ux-sheet-body">
        <AccountCard account={preview} />
        <form onSubmit={submit} className="ux-form">
          <fieldset disabled={busy}>
            {!id && (
              <div
                className="ux-segment"
                role="group"
                aria-label={t("acct.field.kind")}
              >
                {ACCOUNT_KINDS.map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={kind === k}
                    onClick={() => {
                      setKind(k);
                      setOpening("");
                      setError("");
                    }}
                  >
                    {t(`acct.kind.${k}`)}
                  </button>
                ))}
              </div>
            )}
            <AField label="acct.field.name">
              <input
                value={name}
                maxLength={40}
                placeholder={t(`acct.kind.${kind}`)}
                required={!existing || !!existing.name}
                onChange={(e) => setName(e.target.value)}
              />
            </AField>
            <div className="ux-two">
              <AField label="acct.field.institution">
                <input
                  value={institution}
                  maxLength={40}
                  onChange={(e) => setInstitution(e.target.value)}
                />
              </AField>
              <AField label="acct.field.last4">
                <input
                  value={last4}
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  placeholder="1234"
                  onChange={(e) => setLast4(e.target.value.replace(/\D/g, ""))}
                />
              </AField>
            </div>
            <p className="fine">{t("acct.field.last4Hint")}</p>
            <fieldset className="acct-picker">
              <legend>{t("acct.field.theme")}</legend>
              <div className="acct-swatches">
                {ACCOUNT_THEMES.map((th) => (
                  <label key={th} className="acct-swatch" data-theme={th}>
                    <input
                      type="radio"
                      name="theme"
                      checked={theme === th}
                      onChange={() => setTheme(th)}
                    />
                    <span>{t(`acct.theme.${th}`)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            {credit && (
              <>
                <AField label="acct.field.limit">
                  <Amount value={limit} onChange={setLimit} />
                </AField>
                <div className="ux-two">
                  <AField label="acct.field.statementDay">
                    <select
                      value={statementDay}
                      onChange={(e) => setStatementDay(e.target.value)}
                    >
                      <option value="">—</option>
                      {days.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </AField>
                  <AField label="acct.field.dueDay">
                    <select
                      value={dueDay}
                      onChange={(e) => setDueDay(e.target.value)}
                    >
                      <option value="">—</option>
                      {days.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </AField>
                </div>
              </>
            )}
            {!id && (
              <AField
                label={
                  credit
                    ? "acct.field.openingOwed"
                    : "acct.field.openingBalance"
                }
                hint={
                  credit
                    ? "acct.field.openingOwedHint"
                    : "acct.field.openingBalanceHint"
                }
              >
                <Amount
                  min={0}
                  value={opening}
                  onChange={setOpening}
                  required={false}
                />
              </AField>
            )}
          </fieldset>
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
            <button
              className="button primary"
              disabled={busy || (credit && !Number(limit))}
            >
              {busy
                ? t("ui.processing")
                : t(id ? "acct.saveChanges" : "acct.create")}
            </button>
          </div>
        </form>
        {existing && (
          <div className="acct-danger">
            <p className="muted">
              {t(existing.archived ? "acct.restoreHelp" : "acct.archiveHelp")}
            </p>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void archive(!existing.archived)}
            >
              {t(existing.archived ? "acct.restore" : "acct.archive")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function TransferForm({
  state,
  source,
  target,
  origin,
  refresh,
  done,
}: {
  state: LiveState;
  source?: string | null;
  target?: string | null;
  origin: string;
  refresh: () => Promise<void>;
  done: () => void;
}) {
  const { data, error: loadError } = useAccounts(state.revision);
  const accounts = (data?.accounts ?? []).filter((a) => !a.archived);
  const money0 = accounts.filter((a) => !isCredit(a));
  const [from, setFrom] = useState(source ?? ""),
    [to, setTo] = useState(target ?? ""),
    [amount, setAmount] = useState(""),
    [date, setDate] = useState(today()),
    [note, setNote] = useState("");
  const { busy, error, run, write } = useWrite(refresh, done);
  const fromId =
    from || (money0.find((a) => a.id !== to) ?? money0[0])?.id || "";
  const toId = to || accounts.find((a) => a.id !== fromId)?.id || "";
  const destination = accounts.find((a) => a.id === toId);
  const payment = !!destination && isCredit(destination);
  const origin0 = accounts.find((a) => a.id === fromId);
  if (!data)
    return loadError ? (
      <VError error={loadError} />
    ) : (
      <p role="status">{t("ux.loading")}</p>
    );
  const label = (a: AccountView) =>
    `${accountName(a)} · ${money(isCredit(a) ? a.owed : a.balance)}`;
  return (
    <section
      className="panel ux-form-page"
      aria-label={t(payment ? "acct.payCardTitle" : "acct.transferTitle")}
    >
      <div className="ux-sheet-body">
        {accounts.length < 2 ? (
          <>
            <p>{t("acct.needTwo")}</p>
            <Link
              className="button primary"
              href="/accounts/new?from=/accounts/transfer"
            >
              {t("acct.add")}
            </Link>
          </>
        ) : (
          <form
            className="ux-form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() =>
                write("/accounts/transfer", {
                  from: fromId,
                  to: toId,
                  amount: Number(amount),
                  note: note.trim(),
                  transactionDate: date,
                }),
              );
            }}
          >
            <fieldset disabled={busy}>
              <div className="ux-two">
                <AField label="acct.field.from">
                  <select
                    value={fromId}
                    onChange={(e) => setFrom(e.target.value)}
                  >
                    {money0.map((a) => (
                      <option key={a.id} value={a.id} disabled={a.id === toId}>
                        {label(a)}
                      </option>
                    ))}
                  </select>
                </AField>
                <AField label="acct.field.to">
                  <select value={toId} onChange={(e) => setTo(e.target.value)}>
                    {accounts.map((a) => (
                      <option
                        key={a.id}
                        value={a.id}
                        disabled={a.id === fromId}
                      >
                        {label(a)}
                        {isCredit(a) ? ` · ${t("acct.cardPayment")}` : ""}
                      </option>
                    ))}
                  </select>
                </AField>
              </div>
              <AField label="acct.field.amount">
                <Amount value={amount} onChange={setAmount} />
              </AField>
              {payment && destination && destination.owed > 0 && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    setAmount(
                      String(
                        Math.min(
                          destination.owed,
                          origin0?.balance ?? destination.owed,
                        ),
                      ),
                    )
                  }
                >
                  {t("acct.payFull", { amount: money(destination.owed) })}
                </button>
              )}
              <div className="ux-two">
                <AField label="acct.field.date">
                  <input
                    type="date"
                    max={today()}
                    value={date}
                    required
                    onChange={(e) => setDate(e.target.value)}
                  />
                </AField>
                <AField label="acct.field.note">
                  <input
                    maxLength={160}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </AField>
              </div>
            </fieldset>
            <p className="fine">
              {t(payment ? "acct.payCardHelp" : "acct.transferHelp")}
            </p>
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
              <button
                className="button primary"
                disabled={busy || !fromId || !toId}
              >
                {busy
                  ? t("ui.processing")
                  : t(payment ? "acct.payCard" : "acct.moveMoney")}
              </button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}

/** A compact look at the wallet for Home: net worth, a few accounts, the next card due. */
export function AccountsGlance({ revision }: { revision: number }) {
  const { data, error } = useAccounts(revision);
  const active = data?.accounts.filter((a) => !a.archived) ?? [];
  const next = active
    .filter((a) => a.due)
    .sort((a, b) => a.due!.date.localeCompare(b.due!.date))[0];
  return (
    <section className="panel acct-glance">
      <div className="ux-row">
        <h2>{t("acct.title")}</h2>
        <Link className="text-button" href="/accounts">
          {t("acct.viewAll")} <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
      <VError error={data ? "" : (error ?? "")} />
      {data && (
        <>
          <p className="acct-glance-total">
            <small>{t("acct.netWorth")}</small>
            <strong>{money(data.summary.total)}</strong>
          </p>
          <ul className="ux-lines">
            {active.slice(0, 4).map((a) => (
              <li key={a.id}>
                <span className="acct-glance-name">
                  <KindIcon kind={a.kind} size={16} />
                  <Link href={`/accounts/${a.id}`}>{accountName(a)}</Link>
                </span>
                <strong>
                  {isCredit(a) ? `−${money(a.owed)}` : money(a.balance)}
                </strong>
              </li>
            ))}
          </ul>
          {next?.due && (
            <p className="fine">
              {t("acct.nextDue", {
                name: accountName(next),
                amount: money(next.owed),
                when: dueText(next.due),
              })}
            </p>
          )}
        </>
      )}
    </section>
  );
}
