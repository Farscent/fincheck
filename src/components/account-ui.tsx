import { useEffect, useState, type ReactNode } from "react";
import { Banknote, CreditCard, Landmark, PiggyBank } from "lucide-react";
import { api } from "../api";
import { t, getLocale } from "../i18n";
import { formatDate } from "../../shared/locale";
import {
  isCredit,
  type AccountFigures,
  type AccountKind,
  type MoneyAccount,
} from "../../shared/accounts";
import { Link } from "../routes";
import { code, money } from "./UX";

export type AccountView = MoneyAccount &
  AccountFigures & { due: { date: string; daysLeft: number } | null };
export type AccountsData = {
  month: string;
  primaryId: string;
  accounts: AccountView[];
  summary: {
    assets: number;
    owed: number;
    total: number;
    previous: number | null;
    change: number | null;
  };
  revision: number;
};

/** Loads every account, archived ones included. Keeps the last result visible while refreshing. */
export function useAccounts(revision: number, month?: string) {
  const [result, setResult] = useState<{
    data?: AccountsData;
    error?: string;
  }>({});
  useEffect(() => {
    let active = true;
    api<AccountsData>(`/accounts?archived=1${month ? `&month=${month}` : ""}`)
      .then((data) => {
        if (active) setResult({ data });
      })
      .catch((e) => {
        if (active) setResult((previous) => ({ ...previous, error: code(e) }));
      });
    return () => {
      active = false;
    };
  }, [revision, month]);
  return result;
}

/** The default account has no stored name, so its label follows the language. */
export const accountName = (account: Pick<MoneyAccount, "name" | "kind">) =>
  account.name || t(`acct.kind.${account.kind}`);
export const accountSub = (
  account: Pick<MoneyAccount, "institution" | "last4">,
) =>
  [account.institution, account.last4 && `•• ${account.last4}`]
    .filter(Boolean)
    .join(" · ");

const icons: Record<AccountKind, typeof Banknote> = {
  cash: Banknote,
  savings: PiggyBank,
  debit: Landmark,
  credit: CreditCard,
};
export function KindIcon({
  kind,
  size = 18,
}: {
  kind: AccountKind;
  size?: number;
}) {
  const Icon = icons[kind];
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

export const dueText = (due: { date: string; daysLeft: number }) =>
  due.daysLeft <= 0
    ? t("acct.dueToday")
    : due.daysLeft === 1
      ? t("acct.dueTomorrow")
      : t("acct.dueIn", { count: due.daysLeft });

type CardAccount = Pick<
  AccountView,
  | "kind"
  | "name"
  | "institution"
  | "last4"
  | "theme"
  | "balance"
  | "owed"
  | "creditLimit"
  | "available"
  | "used"
  | "due"
>;
/**
 * One generic card face for every account. In the mobile stack only the top
 * band shows, so name and amount live together there.
 */
export function AccountCard({
  account,
  href,
  stacked = false,
}: {
  account: CardAccount;
  href?: string;
  stacked?: boolean;
}) {
  const credit = isCredit(account);
  const sub = accountSub(account);
  const share =
    credit && account.creditLimit > 0
      ? Math.min(1, account.owed / account.creditLimit)
      : 0;
  const body = (
    <>
      <span className="acct-card-head">
        <span className="acct-card-title">
          <KindIcon kind={account.kind} />
          <span>
            <strong>{accountName(account)}</strong>
            {sub && <small>{sub}</small>}
          </span>
        </span>
        <span className="acct-card-amount">
          <small>{t(credit ? "acct.owedNow" : "acct.balance")}</small>
          <strong>{money(credit ? account.owed : account.balance)}</strong>
        </span>
      </span>
      <span className="acct-card-foot">
        {credit ? (
          <>
            <span
              className="acct-meter"
              role="img"
              aria-label={t("acct.limitUsed", {
                percent: Math.round(share * 100),
              })}
            >
              <i style={{ inlineSize: `${share * 100}%` }} />
            </span>
            <span className="acct-card-row">
              <span>
                {t("acct.availableShort", {
                  amount: money(account.available ?? 0),
                })}
              </span>
              {account.due && <span>{dueText(account.due)}</span>}
            </span>
          </>
        ) : (
          <span className="acct-card-row">
            <span>{account.name ? t(`acct.kind.${account.kind}`) : ""}</span>
            <span>{t("acct.usedShort", { amount: money(account.used) })}</span>
          </span>
        )}
      </span>
    </>
  );
  const common = {
    className: "acct-card",
    "data-theme": account.theme,
    "data-kind": account.kind,
    "data-stacked": stacked || undefined,
  };
  return href ? (
    <Link href={href} {...common}>
      {body}
    </Link>
  ) : (
    <div {...common}>{body}</div>
  );
}

export function AField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{t(label)}</span>
      {children}
      {hint && <small className="fine">{t(hint)}</small>}
    </label>
  );
}

/** Radio chips: native inputs keep keyboard and screen reader behavior intact. */
export function AccountPicker({
  accounts,
  value,
  onChange,
  purpose,
  label = "acct.field.account",
  disabled,
}: {
  accounts: AccountView[];
  value: string;
  onChange: (id: string) => void;
  purpose: "income" | "expense";
  label?: string;
  disabled?: boolean;
}) {
  const options = accounts.filter(
    (a) =>
      a.id === value ||
      (!a.archived && (purpose === "expense" || !isCredit(a))),
  );
  return (
    <fieldset className="acct-picker" disabled={disabled}>
      <legend>{t(label)}</legend>
      <div className="acct-picker-grid">
        {options.map((a) => (
          <label className="acct-chip" key={a.id} data-theme={a.theme}>
            <input
              type="radio"
              name="account"
              checked={a.id === value}
              onChange={() => onChange(a.id)}
            />
            <span>
              <KindIcon kind={a.kind} size={16} />
              <strong>{accountName(a)}</strong>
              <small>
                {isCredit(a)
                  ? t("acct.availableShort", {
                      amount: money(a.available ?? 0),
                    })
                  : money(a.balance)}
              </small>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const shortDate = (date: string) => formatDate(date, getLocale());
