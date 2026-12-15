import {
  useEffect,
  useRef,
  useState,
  useId,
  Children,
  isValidElement,
  cloneElement,
  type ReactElement,
  type ReactNode,
  type FormEvent,
} from "react";
import {
  LayoutDashboard,
  Wallet,
  Target,
  BookOpen,
  Sparkles,
  Settings,
  Plus,
  LogOut,
  ShieldCheck,
  ChevronRight,
  Check,
  CircleHelp,
  WifiOff,
  Download,
  Sprout,
  X,
  Minus,
  Menu,
  ReceiptText,
  MessageCircle,
  ChartNoAxesCombined,
  CalendarDays,
  ArrowUpRight,
  ArrowLeft,
  WalletCards,
} from "lucide-react";
import {
  allocate,
  explain,
  type Snapshot,
  type Profile,
  type Allocation,
  type Goal,
} from "../shared/finance";
import { getLessons } from "../shared/lessons";
import { Copilot, PurchaseSimulation } from "./components/Copilot";
import { api, ApiError } from "./api";
import { t, getLocale, useLocale, setLocale, hasTranslation } from "./i18n";
import { formatDate, formatMoney, type Locale } from "../shared/locale";
import { Logo as Brand } from "./components/Logo";
import { LanguageSwitcher } from "./components/LanguageSwitcher";
import {
  TransactionsV2,
  TransactionSheet,
  RoutedTransactionEditor,
} from "./components/TransactionsV2";
import {
  HomeView,
  InlineAllocationEditor,
  PlanView,
} from "./components/MoneyPlan";
import { GoalView, GoalSheet } from "./components/GoalView";
import {
  Setup,
  HelpView,
  Walkthrough,
  guideAnchor,
  type FirstAction,
} from "./components/Guide";
import { AccountRecovery } from "./components/AccountRecovery";
import { EducationV2 } from "./components/EducationV2";
import { CourseView, LearnLibrary } from "./components/Learn";
import { BillForm, BillsV2 } from "./components/BillsV2";
import { LimitsForm } from "./components/Spending";
import {
  AccountDetail,
  AccountForm,
  AccountsPage,
  TransferForm,
} from "./components/Accounts";
import { today } from "../shared/dates";
import {
  Link,
  navigate,
  nextDestination,
  pathFor,
  publicPages,
  returnTo,
  useLocation,
  type Destination,
} from "./routes";
import { Landing, PublicLayout } from "./components/PublicPages";
import { Analytics } from "./components/Analytics";
import { getEducationCatalog } from "../shared/education";
import { courseCopy, suggestionHref, type Suggestion } from "../shared/course";
import { VError } from "./components/UX";
import { Amount, readAmount } from "./components/Amount";
import { WorkspaceSearch } from "./components/WorkspaceSearch";
type EventRecord = {
  id: string;
  kind: string;
  created_at: string;
  payload: any;
};
type State = Snapshot & {
  demo?: boolean;
  demoScenario?: "student";
  onboarded: boolean;
  revision: number;
  completedLessons: string[];
  events: EventRecord[];
  locale: Locale;
  accountId: string;
  safeToSpend: number;
  essentialFundingShortfall: number;
  guideFinished?: boolean;
  latestGoalPace?: { days: number; amounts: Record<string, number> } | null;
};
type Page =
  | "overview"
  | "income"
  | "goals"
  | "learn"
  | "copilot"
  | "settings"
  | "spending"
  | "help"
  | "simulation";
// Page identifiers remain stable and are independent of display language.
const nav = () =>
  [
    { id: "overview", label: t("ui.home"), icon: LayoutDashboard },
    { id: "spending", label: t("ui.transactions"), icon: ReceiptText },
    { id: "accounts", label: t("acct.title"), icon: WalletCards },
    { id: "income", label: t("ui.financial_plan"), icon: Wallet },
    { id: "goals", label: t("ui.financial_goals"), icon: Target },
    {
      id: "analytics",
      label: t("studio.analytics"),
      icon: ChartNoAxesCombined,
    },
    { id: "bills", label: t("ux.upcomingBills"), icon: CalendarDays },
    { id: "learn", label: t("ui.learn"), icon: BookOpen },
    { id: "copilot", label: t("ui.ai_assistant"), icon: MessageCircle },
    { id: "help", label: t("guide.help"), icon: CircleHelp },
  ] as const;
const colors = {
  essentials: "#315d4a",
  emergency: "#82a589",
  goals: "#efb37c",
  flexible: "#a9b8cb",
};
const date = (s: string) => formatDate(s, getLocale());
const rupiah = (value: number) => formatMoney(value, getLocale());
const errorText = (e: unknown) =>
  e instanceof ApiError ? e.code : "INTERNAL_SERVER_ERROR";
// Keep the same operation ID after a lost response, but allow a changed form to be a new operation.
function useCommand() {
  const pending = useRef<{ signature: string; id: string } | null>(null);
  return {
    id(payload: unknown) {
      const signature = JSON.stringify(payload);
      if (pending.current?.signature !== signature)
        pending.current = { signature, id: crypto.randomUUID() };
      return pending.current.id;
    },
    reset() {
      pending.current = null;
    },
  };
}
function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const hintId = useId();
  const controls = Children.map(children, (child) =>
    isValidElement(child) &&
    typeof child.type === "string" &&
    ["input", "select", "textarea"].includes(child.type)
      ? cloneElement(child as ReactElement<Record<string, unknown>>, {
          "aria-label": label,
          "aria-describedby": hint ? hintId : undefined,
        })
      : child,
  );
  return (
    <label className="field">
      <span>{label}</span>
      {controls}
      {hint && <small id={hintId}>{hint}</small>}
    </label>
  );
}
function Money({
  name,
  defaultValue = 0,
  label,
  required = true,
}: {
  name: string;
  defaultValue?: number;
  label: string;
  required?: boolean;
}) {
  return (
    <Field label={label}>
      <div className="money-input">
        <span>{t("common.currency")}</span>
        <Amount
          aria-label={label}
          name={name}
          min={0}
          defaultValue={defaultValue}
          required={required}
        />
      </div>
    </Field>
  );
}
function Notice({
  children,
  good = false,
}: {
  children: ReactNode;
  good?: boolean;
}) {
  return (
    <div
      className={`notice ${good ? "good" : ""}`}
      role={good ? "status" : "alert"}
    >
      {typeof children === "string" && hasTranslation(children)
        ? t(children)
        : children}
    </div>
  );
}
function AllocationView({ plan }: { plan: Allocation }) {
  const sumGoals = plan.goals.reduce((s, g) => s + g.amount, 0);
  const rows = [
    [t("ui.essential_expenses"), plan.essentials, colors.essentials],
    [t("ui.emergency_fund"), plan.emergency, colors.emergency],
    [t("ui.financial_goals"), sumGoals, colors.goals],
    [t("ui.flexible_spending"), plan.flexible, colors.flexible],
    ...(plan.unallocated
      ? [[t("v2.unallocated"), plan.unallocated, "#a2aaa5"] as const]
      : []),
  ] as const;
  return (
    <>
      <div className="allocation-bar" aria-label={t("ui.income_allocation")}>
        {rows.map(([label, n, color]) => (
          <span
            key={label}
            title={`${label}: ${rupiah(n)}`}
            style={{
              width: `${plan.total ? (n / plan.total) * 100 : 0}%`,
              background: color,
            }}
          />
        ))}
      </div>
      <div className="allocation-rows">
        {rows.map(([label, n, color]) => (
          <div key={label}>
            <span>
              <i style={{ background: color }} />
              {label}
            </span>
            <strong>{rupiah(n)}</strong>
          </div>
        ))}
      </div>
      {!!plan.covered && (
        <p className="fine">
          {t("ux.coveredFirst", { amount: rupiah(plan.covered) })}
        </p>
      )}
      {plan.shortfall > 0 && (
        <Notice>
          {t("ui.funding_shortfall")} {rupiah(plan.shortfall)}
          {t("ui.savings_and_goals_wait_until_essentials_are")}
        </Notice>
      )}
    </>
  );
}
function Example({
  close,
  state,
  standalone = false,
}: {
  close: () => void;
  state?: State;
  standalone?: boolean;
}) {
  const [scenario, setScenario] = useState({
    amount: 5_000_000,
    monthlyEssentials: state?.profile.monthlyEssentials ?? 2_400_000,
    emergency: state?.balances.emergency ?? 2_400_000,
    days: state?.profile.horizonDays ?? 30,
  });
  const [result, setResult] = useState<Allocation | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const example: Snapshot = {
    profile: {
      name: t("simulation.example"),
      incomeType: "irregular",
      monthlyEssentials: scenario.monthlyEssentials,
      emergencyMonths: 3,
      horizonDays: 30,
    },
    balances: { essentials: 0, emergency: scenario.emergency, flexible: 0 },
    goals: [
      {
        id: "example",
        name: t("simulation.equipment"),
        target: 4_000_000,
        saved: 0,
        deadline: "2027-12-31",
        priority: 1,
      },
    ],
  };
  const plan =
    result ??
    (state ? null : allocate(example, scenario.amount, scenario.days));
  async function simulate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const values = {
      amount: readAmount(f.get("simulationAmount")),
      monthlyEssentials: readAmount(f.get("simulationEssentials")),
      emergency: readAmount(f.get("simulationReserve")),
      days: Number(f.get("simulationDays")),
    };
    try {
      if (state) {
        const response = await api("/simulations", {
          amount: values.amount,
          monthlyEssentials: values.monthlyEssentials,
          days: values.days,
        });
        setResult(response.plan);
      } else {
        allocate(
          {
            ...example,
            profile: {
              ...example.profile,
              monthlyEssentials: values.monthlyEssentials,
            },
            balances: { ...example.balances, emergency: values.emergency },
          },
          values.amount,
          values.days,
        );
        setScenario(values);
        setResult(null);
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section
      className={`${standalone ? "studio-inline-example" : "example"} panel`}
    >
      <div className="section-title">
        <h2>
          {state ? t("simulation.title") : t("ui.demo_mode_illustrative_data")}
        </h2>
        <button
          className="icon-button"
          onClick={close}
          aria-label={t("ui.close_simulation")}
        >
          <X />
        </button>
      </div>
      <p>{t("simulation.disclaimer")}</p>
      <form onSubmit={simulate}>
        <div className="form-grid">
          <Money
            name="simulationAmount"
            defaultValue={scenario.amount}
            label={t("simulation.amount")}
          />
          <Money
            name="simulationEssentials"
            defaultValue={scenario.monthlyEssentials}
            label={t("simulation.essentials")}
          />
          {!state && (
            <Money
              name="simulationReserve"
              defaultValue={scenario.emergency}
              label={t("simulation.reserve")}
              required={false}
            />
          )}
          <Field label={t("simulation.days")}>
            <input
              type="number"
              name="simulationDays"
              defaultValue={scenario.days}
              min="1"
              max="365"
              step="1"
              required
            />
          </Field>
        </div>
        <button
          className="button secondary"
          disabled={busy || (!!state && !navigator.onLine)}
        >
          {busy ? t("ui.calculating") : t("simulation.update")}
        </button>
        {error && <Notice>{error}</Notice>}
      </form>
      {plan && (
        <div role={state ? "status" : undefined}>
          <AllocationView plan={plan} />
          <p className="muted">{explain(plan, getLocale())}</p>
        </div>
      )}
    </section>
  );
}
function Auth({
  onSuccess,
  offline,
  register,
  next,
  serverBlocked = false,
}: {
  onSuccess: () => Promise<void>;
  offline: boolean;
  register: boolean;
  next: string;
  serverBlocked?: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [registrationOpen, setRegistrationOpen] = useState<boolean>();
  useEffect(() => {
    let active = true;
    api<{ registration: boolean }>("/availability")
      .then(({ registration }) => {
        if (active) setRegistrationOpen(registration);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [offline]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const data = new FormData(e.currentTarget);
    try {
      const response = await api(`/auth/${register ? "register" : "login"}`, {
        email: data.get("email"),
        password: data.get("password"),
        ...(register ? { name: data.get("name"), locale: getLocale() } : {}),
      });
      if (response.requiresVerification) {
        setError("EMAIL_NOT_VERIFIED");
        return;
      }
      await onSuccess();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <PublicLayout>
      <section className="studio-auth-grid">
        <div className="studio-auth-card">
          <h1>{register ? t("ui.create_account") : t("ui.sign_in")}</h1>
          {register && registrationOpen === false ? (
            <>
              <VError error="REGISTRATION_CLOSED" />
              <Link className="button primary" href="/demo">
                {t("demo.try")}
              </Link>
            </>
          ) : (
            <>
              <p className="muted">
                {register
                  ? t("ui.you_do_not_need_a_lot_to")
                  : t("ui.sign_in_to_continue_your_financial_plan")}
              </p>
              {offline && (
                <Notice>{t("ui.you_are_offline_reconnect_to_sign_in")}</Notice>
              )}
              <form onSubmit={submit}>
                {register && (
                  <Field label={t("ui.preferred_name")}>
                    <input
                      name="name"
                      autoComplete="given-name"
                      maxLength={60}
                      required
                    />
                  </Field>
                )}
                <Field label={t("ui.email")}>
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                  />
                </Field>
                <Field
                  label={t("ui.password")}
                  hint={t("ui.at_least_10_characters_use_a_unique")}
                >
                  <input
                    name="password"
                    type="password"
                    minLength={10}
                    maxLength={128}
                    autoComplete={
                      register ? "new-password" : "current-password"
                    }
                    required
                  />
                </Field>
                {error && <Notice>{error}</Notice>}
                <button
                  className="button primary full"
                  disabled={busy || offline || serverBlocked}
                >
                  {busy
                    ? t("ui.processing")
                    : register
                      ? t("ui.create_account_begin")
                      : t("ui.sign_in")}
                </button>
              </form>
            </>
          )}
          {(register || registrationOpen) && (
            <p className="auth-switch">
              {register
                ? t("ui.already_have_an_account")
                : t("ui.new_to_fincheck")}{" "}
              <Link
                className="text-button auth-toggle"
                href={`${register ? "/login" : "/register"}?next=${encodeURIComponent(next)}`}
              >
                {register ? t("ui.sign_in") : t("ui.create_account")}
              </Link>
            </p>
          )}
          <Link className="text-button" href="/recover">
            {t("account.help")}
          </Link>
          <div className="privacy-note">
            <ShieldCheck size={18} />
            <span>{t("ui.your_records_are_isolated_from_other_users")}</span>
          </div>
        </div>
        <div className="studio-auth-side">
          <p>{t("studio.brandLine")}</p>
          <strong>{t("studio.authAside")}</strong>
          <Link href="/demo">
            {t("ui.explore_a_sample_plan")} <ArrowUpRight size={17} />
          </Link>
        </div>
      </section>
    </PublicLayout>
  );
}
function ProfileForm({
  state,
  onSaved,
  onboard = false,
  disabled,
}: {
  state: State;
  onSaved: () => Promise<void>;
  onboard?: boolean;
  disabled: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    const f = new FormData(e.currentTarget);
    const profile: Profile = {
      name: String(f.get("name")),
      incomeType: f.get("incomeType") as Profile["incomeType"],
      monthlyEssentials: readAmount(f.get("monthlyEssentials")),
      emergencyMonths: Number(f.get("emergencyMonths")),
      horizonDays: Number(f.get("horizonDays")),
    };
    try {
      await api("/profile", {
        profile,
        revision: state.revision,
        commandId: crypto.randomUUID(),
        ...(onboard
          ? { initialEmergency: readAmount(f.get("initialEmergency")) }
          : {}),
      });
      await onSaved();
      setMessage("ui.preferences_saved_your_next_plan_will_use");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="profile-form">
      <div className="form-grid">
        <Field label={t("ui.preferred_name")}>
          <input
            name="name"
            defaultValue={state.profile.name}
            maxLength={60}
            required
          />
        </Field>
        <Field label={t("ui.income_pattern")}>
          <select name="incomeType" defaultValue={state.profile.incomeType}>
            <option value="irregular">
              {t("ui.irregular_freelance_business")}
            </option>
            <option value="monthly">{t("ui.monthly_salary")}</option>
          </select>
        </Field>
        <Money
          name="monthlyEssentials"
          label={t("ui.monthly_essential_expenses")}
          defaultValue={state.profile.monthlyEssentials}
        />
        <Field
          label={t("ui.emergency_fund_target")}
          hint={t("ui.consider_your_dependants_and_income_stability")}
        >
          <select
            name="emergencyMonths"
            defaultValue={state.profile.emergencyMonths}
          >
            {[1, 2, 3, 4, 5, 6, 9, 12].map((n) => (
              <option key={n} value={n}>
                {t("planning.coverage", { count: n })}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label={t("ui.how_many_days_should_income_usually_cover")}
          hint={t("ui.you_can_change_this_for_each_income")}
        >
          <input
            type="number"
            name="horizonDays"
            min="1"
            max="365"
            defaultValue={state.profile.horizonDays}
            required
          />
        </Field>
        {onboard && (
          <Money
            name="initialEmergency"
            label={t("ui.existing_emergency_savings")}
            defaultValue={0}
            required={false}
          />
        )}
      </div>
      <div className="helper">
        <CircleHelp size={20} />
        <p>{t("ui.essentials_include_food_housing_transport_bills_minimum")}</p>
      </div>
      {error && <Notice>{error}</Notice>}
      {message && <Notice good>{message}</Notice>}
      <button className="button primary" disabled={busy || disabled}>
        {busy
          ? t("ui.saving")
          : onboard
            ? t("ui.save_open_dashboard")
            : t("ui.save_changes")}
      </button>
    </form>
  );
}
function Income({
  state,
  refresh,
  offline,
}: {
  state: State;
  refresh: () => Promise<void>;
  offline: boolean;
}) {
  const [preview, setPreview] = useState<{
      plan: Allocation;
      explanation: string;
      revision: number;
    } | null>(null),
    [input, setInput] = useState<{
      amount: number;
      days: number;
      source: string;
      transactionDate: string;
      category: string;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [commandId, setCommandId] = useState("");
  async function calculate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const values = {
      amount: readAmount(f.get("amount")),
      days: Number(f.get("days")),
      source: String(f.get("source")),
      transactionDate: String(f.get("transactionDate")),
      category: String(f.get("category")),
    };
    setError("");
    setSuccess("");
    setBusy(true);
    try {
      const result = await api("/income/preview", values);
      setPreview(result);
      setInput(values);
      setCommandId(crypto.randomUUID());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!preview || !input) return;
    setBusy(true);
    setError("");
    try {
      await api("/income/confirm", {
        ...input,
        revision: preview.revision,
        commandId,
      });
      await refresh();
      setPreview(null);
      setSuccess("ui.income_recorded_the_allocation_has_been_added");
    } catch (e) {
      setError(errorText(e));
      if (e instanceof ApiError && e.status === 409) {
        setPreview(null);
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="work-grid">
      <section className="panel">
        <h2>{t("ui.new_income_an_adapted_plan")}</h2>
        <p className="muted">{t("ui.decide_how_long_this_income_needs_to")}</p>
        <form
          onSubmit={calculate}
          onChange={() => {
            setPreview(null);
            setSuccess("");
          }}
        >
          <Field label={t("v2.date")}>
            <input
              name="transactionDate"
              type="date"
              max={today()}
              defaultValue={today()}
              required
            />
          </Field>
          <Field label={t("v2.category")}>
            <select name="category" defaultValue="income">
              {[
                "income",
                "salary",
                "freelance",
                "business",
                "gift",
                "other",
              ].map((k) => (
                <option key={k} value={k}>
                  {t(`v2.${k}`)}
                </option>
              ))}
            </select>
          </Field>
          <Money name="amount" label={t("ui.income_amount")} />
          <Field label={t("ui.income_source")}>
            <input
              name="source"
              placeholder={t(
                "ui.for_example_salary_freelance_project_business_income",
              )}
              maxLength={80}
              required
            />
          </Field>
          <Field
            label={t("ui.how_many_days_should_this_cover")}
            hint={t("ui.estimated_essentials_monthly_essentials_30_days")}
          >
            <input
              name="days"
              type="number"
              min="1"
              max="365"
              defaultValue={state.profile.horizonDays}
              required
            />
          </Field>
          <button className="button primary full" disabled={busy || offline}>
            {busy ? t("ui.calculating") : t("ui.preview_allocation")}
          </button>
        </form>
        {error && <Notice>{error}</Notice>}
        {success && <Notice good>{success}</Notice>}
      </section>
      <section className="panel preview">
        <div className="section-title">
          <h2>{t("ui.financial_plan")}</h2>
          <ShieldCheck size={20} />
        </div>
        {preview ? (
          <>
            <p className="large-money">{rupiah(preview.plan.total)}</p>
            <p className="muted">
              {t("planning.horizon", { count: preview.plan.days })}
            </p>
            <AllocationView plan={preview.plan} />
            <p className="explanation">{explain(preview.plan, getLocale())}</p>
            <button
              className="button primary full"
              disabled={busy || offline}
              onClick={confirm}
            >
              {busy ? t("ui.saving") : t("ui.confirm_record_income")}
            </button>
            <p className="fine">
              {t("ui.this_records_an_allocation_only_it_does")}
            </p>
          </>
        ) : (
          <div className="empty">
            <Wallet size={42} />
            <h3>{t("ui.start_with_your_income")}</h3>
            <p>{t("ui.enter_income_to_preview_an_allocation_based")}</p>
          </div>
        )}
      </section>
    </div>
  );
}
function Overview({ state, go }: { state: State; go: (p: Page) => void }) {
  const locale = useLocale();
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const latest = state.events.find((e) => e.kind === "income");
  const total =
    Object.values(state.balances).reduce((s, n) => s + n, 0) +
    state.goals.reduce((s, g) => s + g.saved, 0);
  const target =
    state.profile.monthlyEssentials * state.profile.emergencyMonths;
  const coverage = state.profile.monthlyEssentials
    ? state.balances.emergency / state.profile.monthlyEssentials
    : 0;
  const [example, setExample] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ suggestions: Suggestion[] }>("/education")
      .then((data) => active && setSuggestion(data.suggestions?.[0] ?? null))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [locale, state.completedLessons, state.revision]);
  const suggestionTitle =
    suggestion?.id === "last-the-month"
      ? courseCopy(locale).title
      : (getEducationCatalog(locale).find(
          (lesson) => lesson.id === suggestion?.id,
        )?.title ?? t("edu.libraryTitle"));
  return (
    <>
      <div className="overview-grid">
        <section className="balance-surface">
          <div className="section-title">
            <h2>{t("ui.your_financial_overview")}</h2>
            <span className="tag">{t("ui.manual_records")}</span>
          </div>
          <p className="muted">{t("ui.total_recorded_balance")}</p>
          <strong className="balance-total">{rupiah(total)}</strong>
          <div className="balance-divider" />
          <div className="balance-bottom">
            <div>
              <span>{t("ui.essential_expenses")}</span>
              <strong>{rupiah(state.balances.essentials)}</strong>
            </div>
            <div>
              <span>{t("v2.safeToSpend")}</span>
              <strong>{rupiah(state.safeToSpend)}</strong>
            </div>
          </div>
          <button className="button peach" onClick={() => go("income")}>
            <Plus size={18} />
            {t("ui.record_income")}
          </button>
        </section>
        <section className="reserve-surface">
          <ShieldCheck size={29} />
          <h2>
            {t("ui.a_little_at_a_time")}
            <br /> {t("ui.better_prepared_for_life")}
          </h2>
          <div className="reserve-amount">
            {rupiah(state.balances.emergency)}
          </div>
          <p>
            {t("ui.emergency_savings_toward")}
            {rupiah(target)}
          </p>
          <progress
            value={target ? Math.min(state.balances.emergency, target) : 0}
            max={target || 1}
          />
          <div className="reserve-caption">
            <span>
              {t("planning.coverage", {
                count: Math.round(coverage * 10) / 10,
              })}
            </span>
            <span>
              {t("planning.target", { count: state.profile.emergencyMonths })}
            </span>
          </div>
          {target === 0 && (
            <p>{t("ui.set_your_monthly_essentials_to_calculate_your")}</p>
          )}
        </section>
      </div>
      <div className="section-title below">
        <h2>{t("ui.your_next_small_step")}</h2>
        <button className="text-button" onClick={() => go("copilot")}>
          {t("ui.ask_the_ai_assistant")}
          <Sparkles size={16} />
        </button>
      </div>
      <section className="next-step">
        <span className="step-icon">{latest ? <Sprout /> : <Wallet />}</span>
        <div>
          <h3>
            {latest
              ? t("ui.keep_your_records_in_step_with_real")
              : t("ui.make_room_for_your_next_income")}
          </h3>
          <p>
            {latest
              ? t("ui.record_spending_so_your_next_plan_starts")
              : t("ui.record_the_money_you_received_cover_essentials")}
          </p>
        </div>
        <button
          className="button secondary"
          onClick={() => go(latest ? "spending" : "income")}
        >
          {latest ? t("ui.record_expense") : t("ui.create_a_plan")}
        </button>
      </section>
      <div className="work-grid below">
        <section className="panel">
          <div className="section-title">
            <h2>{t("ui.latest_allocation")}</h2>
            {latest && <span className="muted">{date(latest.created_at)}</span>}
          </div>
          {latest ? (
            <>
              <p className="muted">
                {latest.payload.source} ·{" "}
                {t("planning.horizon", { count: latest.payload.plan.days })}
              </p>
              <p className="fine">{t("v2.historicalPlan")}</p>
              <AllocationView plan={latest.payload.plan} />
              <p className="fine">
                {t("ui.allocation_at_the_time_income_was_recorded")}
              </p>
            </>
          ) : (
            <div className="empty compact">
              <Wallet />
              <h3>{t("ui.no_income_recorded_yet")}</h3>
              <p>{t("ui.your_first_plan_will_appear_here")}</p>
              <button
                className="text-button"
                onClick={() => setExample(!example)}
              >
                {t("ui.explore_the_demo_simulation")}
              </button>
            </div>
          )}
        </section>
        <section className="panel">
          <div className="section-title">
            <h2>{t("ui.goals_that_matter")}</h2>
            <button
              className="icon-button"
              aria-label={t("ui.open_financial_goals")}
              onClick={() => go("goals")}
            >
              <ChevronRight />
            </button>
          </div>
          {state.goals.length ? (
            state.goals.slice(0, 3).map((g) => (
              <div className="goal-mini" key={g.id}>
                <div>
                  <strong>{g.name}</strong>
                  <span>
                    {Math.min(100, Math.floor((g.saved / g.target) * 100))}%
                  </span>
                </div>
                <progress value={Math.min(g.saved, g.target)} max={g.target} />
                <small>
                  {rupiah(g.saved)}
                  {t("ui.of")}
                  {rupiah(g.target)}
                </small>
              </div>
            ))
          ) : (
            <div className="empty compact">
              <Target />
              <h3>{t("ui.every_meaningful_goal_deserves_a_plan")}</h3>
              <p>{t("ui.from_work_equipment_to_education_costs_start")}</p>
              <button className="button secondary" onClick={() => go("goals")}>
                {t("ui.add_goal")}
              </button>
            </div>
          )}
        </section>
      </div>
      {example && <Example close={() => setExample(false)} />}
      <section className="learning-banner">
        <BookOpen />
        <div>
          <h3>{suggestionTitle}</h3>
          <p>
            {suggestion
              ? t(`edu.reason.${suggestion.reason}`)
              : t("edu.libraryPrompt")}
          </p>
        </div>
        <button
          className="text-button"
          onClick={() =>
            navigate(suggestion ? suggestionHref(suggestion.id) : "/learn")
          }
        >
          {t("ui.start_learning")}
          <ChevronRight size={18} />
        </button>
      </section>
    </>
  );
}
function Goals({
  state,
  refresh,
  offline,
}: {
  state: State;
  refresh: () => Promise<void>;
  offline: boolean;
}) {
  const command = useCommand();
  const [show, setShow] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [editing, setEditing] = useState<Goal | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(editing ? "/goals/update" : "/goals", {
        ...(editing ? { id: editing.id, revision: state.revision } : {}),
        name: f.get("name"),
        target: readAmount(f.get("target")),
        deadline: f.get("deadline"),
        priority: Number(f.get("priority")),
        commandId: command.id([...f.entries()]),
      });
      await refresh();
      command.reset();
      setShow(false);
      setEditing(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const latest = state.events.find((e) => e.kind === "income");
  return (
    <>
      <section className="section-title">
        <p className="muted">
          {t("ui.goals_receive_funding_after_essentials_and_the")}
        </p>
        <button
          className="button primary"
          onClick={() => {
            setEditing(null);
            setShow(!show);
          }}
        >
          <Plus size={18} />
          {show ? t("ui.close_form") : t("ui.add_goal")}
        </button>
      </section>
      {show && (
        <section className="panel below">
          <h2>
            {editing ? t("goals.edit") : t("ui.what_would_you_like_to_achieve")}
          </h2>
          <form onSubmit={submit} key={editing?.id ?? "new"}>
            <div className="form-grid">
              <Field label={t("ui.goal_name")}>
                <input
                  name="name"
                  defaultValue={editing?.name ?? ""}
                  placeholder={t("ui.for_example_a_laptop_for_work")}
                  required
                  maxLength={80}
                />
              </Field>
              <Money
                name="target"
                label={t("ui.target_amount")}
                defaultValue={editing?.target ?? 0}
              />
              <Field label={t("ui.target_date")}>
                <input
                  name="deadline"
                  defaultValue={editing?.deadline ?? ""}
                  type="date"
                  min={
                    editing ? undefined : new Date().toISOString().slice(0, 10)
                  }
                  required
                />
              </Field>
              <Field label={t("ui.priority")}>
                <select name="priority" defaultValue={editing?.priority ?? 1}>
                  <option value="1">{t("ui.high")}</option>
                  <option value="2">{t("ui.medium")}</option>
                  <option value="3">{t("ui.low")}</option>
                </select>
              </Field>
            </div>
            {error && <Notice>{error}</Notice>}
            <button className="button primary" disabled={busy || offline}>
              {busy ? t("ui.saving") : t("ui.save_goal")}
            </button>
          </form>
        </section>
      )}
      {state.goals.length ? (
        <div className="goal-grid below">
          {state.goals.map((g) => {
            const months = Math.max(
              1,
              (Date.parse(g.deadline) - Date.now()) / (30 * 86400000),
            );
            const needed = Math.ceil(Math.max(0, g.target - g.saved) / months);
            const last = latest?.payload.plan;
            const contribution =
              last?.goals.find((x: any) => x.id === g.id)?.amount ?? 0;
            const pace = last ? Math.floor((contribution / last.days) * 30) : 0;
            return (
              <section className="panel goal-detail" key={g.id}>
                <div className="section-title">
                  <Target />
                  <span className="tag">
                    {t("ui.priority")}{" "}
                    {
                      ["", t("ui.high"), t("ui.medium"), t("ui.low")][
                        g.priority
                      ]
                    }
                  </span>
                </div>
                <h2>{g.name}</h2>
                <button
                  className="text-button"
                  onClick={() => {
                    setEditing(g);
                    setShow(true);
                    setError("");
                    window.scrollTo({ top: 0 });
                  }}
                >
                  {t("goals.edit")}
                </button>
                <p className="large-money">{rupiah(g.saved)}</p>
                <p className="muted">
                  {t("ui.of")}
                  {rupiah(g.target)}
                </p>
                <progress value={Math.min(g.saved, g.target)} max={g.target} />
                <div className="goal-date">
                  <span>
                    {t("ui.target")}
                    {date(g.deadline)}
                  </span>
                  <strong>
                    {Math.min(100, Math.floor((g.saved / g.target) * 100))}%
                  </strong>
                </div>
                <p className="goal-note">
                  {g.saved >= g.target
                    ? t("ui.target_reached_record_a_withdrawal_when_you")
                    : t("goals.need", { amount: rupiah(needed) })}
                </p>
                {g.saved < g.target && (
                  <p className="fine">
                    {latest
                      ? t("goals.pace", {
                          amount: rupiah(pace),
                          status:
                            pace >= needed
                              ? t("ui.enough_at_that_pace")
                              : t("ui.below_the_pace_needed_for_this_deadline"),
                        })
                      : t(
                          "ui.record_income_before_assessing_your_funding_capacity",
                        )}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <section className="panel below empty">
          <Target size={42} />
          <h2>{t("ui.start_with_one_thing_that_matters")}</h2>
          <p>{t("ui.add_a_goal_and_a_target_date")}</p>
        </section>
      )}
      <p className="fine below">
        {t("ui.goals_are_ordered_by_priority_then_deadline")}
      </p>
    </>
  );
}
function Spending({
  state,
  refresh,
  offline,
}: {
  state: State;
  refresh: () => Promise<void>;
  offline: boolean;
}) {
  const command = useCommand();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const envelope = String(f.get("envelope"));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("/movements", {
        envelope: envelope.startsWith("goal:") ? "goal" : envelope,
        ...(envelope.startsWith("goal:") ? { goalId: envelope.slice(5) } : {}),
        amount: readAmount(f.get("amount")),
        note: f.get("note"),
        transactionDate: f.get("transactionDate"),
        category: f.get("category"),
        commandId: command.id([...f.entries()]),
      });
      await refresh();
      command.reset();
      form.reset();
      setMessage("ui.expense_recorded_your_envelope_balance_has_been");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="work-grid">
      <section className="panel">
        <h2>{t("ui.record_an_expense_or_withdrawal")}</h2>
        <p className="muted">
          {t("ui.record_actual_spending_or_withdrawals_this_reduces")}
        </p>
        <form onSubmit={submit}>
          <Field label={t("ui.use_funds_from")}>
            <select name="envelope">
              <option value="essentials">
                {t("ui.essential_expenses_2")}
                {rupiah(state.balances.essentials)}
              </option>
              <option value="flexible">
                {t("ui.flexible_spending_2")}
                {rupiah(state.balances.flexible)}
              </option>
              <option value="emergency">
                {t("ui.emergency_fund_2")}
                {rupiah(state.balances.emergency)}
              </option>
              {state.goals.map((g) => (
                <option key={g.id} value={`goal:${g.id}`}>
                  {g.name} · {rupiah(g.saved)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("v2.date")}>
            <input
              name="transactionDate"
              type="date"
              max={today()}
              defaultValue={today()}
              required
            />
          </Field>
          <Field label={t("v2.category")}>
            <select name="category">
              {[
                "food",
                "rent",
                "transport",
                "utilities",
                "education",
                "debt",
                "family",
                "subscription",
                "other",
              ].map((k) => (
                <option key={k} value={k}>
                  {t(`v2.${k}`)}
                </option>
              ))}
            </select>
          </Field>
          <Money name="amount" label={t("ui.expense_amount")} />
          <Field label={t("ui.purpose")}>
            <input
              name="note"
              placeholder={t("ui.for_example_weekly_groceries")}
              required
              maxLength={160}
            />
          </Field>
          {error && <Notice>{error}</Notice>}
          {message && <Notice good>{message}</Notice>}
          <button className="button primary" disabled={busy || offline}>
            {busy ? t("ui.recording") : t("ui.record_expense")}
          </button>
        </form>
      </section>
    </div>
  );
}
export default function App() {
  useLocale();
  const { address, pathname, search, route } = useLocation();
  const page = route.page;
  const next = nextDestination(search.get("next"));
  const recoveryLink = ["reset", "verify"].includes(
    search.get("accountAction") ?? "",
  );
  const account = useRef<string | null>(null);
  const [state, setState] = useState<State | null>(null),
    [loading, setLoading] = useState(true),
    [offline, setOffline] = useState(!navigator.onLine),
    [error, setError] = useState(""),
    [installPrompt, setInstallPrompt] = useState<any>(null);
  const [tour, setTour] = useState<number | null>(null),
    [demoPending, setDemoPending] = useState(false),
    [toast, setToast] = useState(""),
    [goalName, setGoalName] = useState<string>();
  const [allocationOverlay, setAllocationOverlay] = useState(false);
  const from = nextDestination(
    search.get("from"),
    page === "newTransaction" || page === "editTransaction"
      ? "/transactions"
      : "/dashboard",
  );
  const initials = state?.profile.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0])
    .join("")
    .toUpperCase();
  const billReturn = search.get("from")?.startsWith("/bills?")
    ? nextDestination(search.get("from"), "/bills")
    : "/bills";
  const originOfTask =
    page === "newTransaction" || page === "editTransaction"
      ? from
      : page === "newGoal" || page === "goalTask"
        ? "/goals"
        : page === "adjust"
          ? "/plan"
          : page === "simulation"
            ? "/assistant"
            : page === "newBill"
              ? billReturn
              : page === "newAccount" || page === "transfer"
                ? nextDestination(search.get("from"), "/accounts")
                : page === "editAccount"
                  ? nextDestination(
                      search.get("from"),
                      `/accounts/${route.value}`,
                    )
                  : page === "accountDetail"
                    ? "/accounts"
                    : page === "limits"
                      ? nextDestination(search.get("from"), "/plan")
                      : undefined;
  let redirect: string | undefined;
  if (recoveryLink && page !== "recover")
    redirect = `/recover${location.search}`;
  else if (!loading && !state && !publicPages.has(page) && page !== "missing")
    redirect = `/login?next=${encodeURIComponent(nextDestination(address, next))}`;
  else if (
    state &&
    !state.onboarded &&
    page !== "onboarding" &&
    page !== "recover" &&
    page !== "demo"
  )
    redirect = `/onboarding?next=${encodeURIComponent(page === "login" || page === "register" ? next : nextDestination(address))}`;
  else if (
    state?.onboarded &&
    (page === "login" || page === "register" || page === "landing")
  )
    redirect = next;
  useEffect(() => {
    if (redirect) navigate(redirect, { replace: true });
  }, [redirect]);
  useEffect(() => {
    if (page !== "overview") setTour(null);
    setAllocationOverlay(false);
    if (page !== "newGoal") setGoalName(undefined);
  }, [pathname, page]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  async function refresh() {
    try {
      const next = await api<State>("/state");
      if (
        !next ||
        !next.balances ||
        ![
          next.safeToSpend,
          next.revision,
          ...Object.values(next.balances),
        ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
        next.safeToSpend > next.balances.flexible
      )
        throw new ApiError("SERVER_VERSION_MISMATCH", 200);
      if (account.current !== next.accountId) {
        setLocale(next.locale);
        account.current = next.accountId;
      }
      setState(next);
      setError("");
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status === 401 &&
        e.code === "UNAUTHORIZED"
      ) {
        setState(null);
        account.current = null;
        setError("");
      } else {
        setError(errorText(e));
        throw e;
      }
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    refresh().catch(() => {});
    const online = () => {
        setOffline(false);
        refresh().catch(() => {});
      },
      off = () => setOffline(true);
    const prompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", off);
    window.addEventListener("beforeinstallprompt", prompt);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", off);
      window.removeEventListener("beforeinstallprompt", prompt);
    };
  }, []);
  function go(p: Destination) {
    navigate(pathFor(p));
  }
  function openPlan() {
    go("adjust");
  }
  function learn(id: string) {
    navigate(`/learn/${id}`);
  }
  function startTour() {
    go("overview");
    setTour(0);
  }
  function finishSetup(action?: FirstAction, name?: string) {
    if (action === "goal") {
      setGoalName(name);
      navigate("/goals/new", { replace: true });
    } else if (action) {
      navigate(`/transactions/new?type=${action}&from=/dashboard`, {
        replace: true,
      });
    } else navigate(next, { replace: true });
  }
  async function startDemo() {
    if (demoPending || offline) return;
    setDemoPending(true);
    try {
      await api("/demo/start", { locale: getLocale() });
      await refresh();
      navigate("/dashboard", { replace: true });
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setDemoPending(false);
    }
  }
  async function logout() {
    try {
      await api("/auth/logout", {});
      setState(null);
      account.current = null;
      navigate(state?.demo ? "/" : "/login", { replace: true });
      setTour(null);
      setToast("");
      setGoalName(undefined);
      setAllocationOverlay(false);
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function exportData() {
    try {
      const data = await api("/export");
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "fincheck-data.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(errorText(e));
    }
  }
  const titles: Partial<Record<typeof page, string>> = {
    overview: t("ui.home"),
    income: t("ui.financial_plan"),
    goals: t("ui.financial_goals"),
    learn: t("ui.learn"),
    lesson: t("ui.learn"),
    course: t("ui.learn"),
    copilot: t("ui.ai_assistant"),
    settings: t("ui.settings"),
    spending: t("ui.transactions"),
    help: t("guide.help"),
    simulation: t("simulation.title"),
    login: t("ui.sign_in"),
    register: t("ui.create_account"),
    recover: t("account.help"),
    demo: t("ui.explore_a_sample_plan"),
    onboarding: t("guide.welcome"),
    newTransaction: t("ux.addTransaction"),
    editTransaction: t("ux.editTransaction"),
    newGoal: t("ux.addGoal"),
    goalTask: t(
      route.task === "contribute"
        ? "ux.addSavings"
        : route.task === "release"
          ? "ux.releaseSavings"
          : "ux.editGoal",
    ),
    adjust: t("ux.adjustAllocation"),
    limits: t("acct.limitsTitle"),
    accounts: t("acct.title"),
    newAccount: t("acct.newTitle"),
    editAccount: t("acct.editTitle"),
    accountDetail: t("acct.detailTitle"),
    transfer: t(search.get("to") ? "acct.payCardTitle" : "acct.transferTitle"),
    bills: t("ux.upcomingBills"),
    newBill: t("v2.addBill"),
    analytics: t("studio.analytics"),
    more: t("ux.more"),
    missing: t("studio.missing"),
  };
  const pageHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!loading && !redirect) {
      if (titles[page]) document.title = `${titles[page]} · FinCheck`;
      pageHeading.current?.focus({ preventScroll: true });
    }
  }, [pathname, loading, redirect]);
  useEffect(() => {
    if (titles[page]) document.title = `${titles[page]} · FinCheck`;
  }, [page, titles[page]]);
  if (redirect || loading)
    return (
      <main className="loading">
        <Brand />
        <p role="status">{t("ui.preparing_fincheck")}</p>
      </main>
    );
  if (page === "recover")
    return (
      <PublicLayout>
        <section className="panel studio-centered">
          <h1>{t("account.help")}</h1>
          <AccountRecovery
            standalone
            onComplete={() => {
              setState(null);
              account.current = null;
              navigate("/login", { replace: true });
            }}
          />
        </section>
      </PublicLayout>
    );
  if (page === "demo")
    return (
      <PublicLayout>
        <div className="studio-centered">
          <h1>{titles.demo}</h1>
          <p>{t("demo.intro")}</p>
          {error && <VError error={error} />}
          <button
            className="button primary"
            disabled={offline || demoPending}
            onClick={() => void startDemo()}
          >
            {t(demoPending ? "demo.starting" : "demo.try")}
          </button>
        </div>
      </PublicLayout>
    );
  if (page === "landing") return <Landing />;
  if (page === "missing" && !state)
    return (
      <PublicLayout>
        <div className="panel studio-centered">
          <h1>{t("studio.missing")}</h1>
          <Link href="/">{t("studio.backHome")}</Link>
        </div>
      </PublicLayout>
    );
  if (!state)
    return (
      <>
        {error && (
          <div className="global-error">
            <Notice>
              {t(error)}{" "}
              <button onClick={() => refresh().catch(() => {})}>
                {t("ui.try_again")}
              </button>
            </Notice>
          </div>
        )}
        <Auth
          key={page}
          onSuccess={refresh}
          offline={offline}
          register={page === "register"}
          next={next}
          serverBlocked={error === "SERVER_VERSION_MISMATCH"}
        />
      </>
    );
  if (page === "onboarding")
    return (
      <PublicLayout onboarding>
        <div className="studio-centered">
          <Setup
            state={state}
            refresh={refresh}
            offline={offline}
            close={() => navigate(next, { replace: true })}
            finish={finishSetup}
          />
        </div>
      </PublicLayout>
    );
  const highlight =
    page === "newTransaction" || page === "editTransaction"
      ? "spending"
      : page === "goalTask" || page === "newGoal"
        ? "goals"
        : page === "adjust" || page === "limits"
          ? "income"
          : page === "newAccount" ||
              page === "editAccount" ||
              page === "accountDetail" ||
              page === "transfer"
            ? "accounts"
            : page === "lesson" || page === "course"
              ? "learn"
              : page === "simulation"
                ? "copilot"
                : page === "newBill"
                  ? "bills"
                  : page;
  const addTransaction = () =>
    navigate(`/transactions/new?from=${encodeURIComponent(address)}`);
  const finishTransaction = () => {
    returnTo(from);
    setToast("ux.transactionSaved");
  };
  const assistantFlow =
    page === "copilot" || (page === "newTransaction" && from === "/assistant");
  return (
    <div
      className="app-shell ux-shell studio-shell"
      data-page={highlight}
      data-tour={tour === null ? undefined : guideAnchor(tour)}
    >
      <a className="studio-skip" href="#workspace-main">
        {t("studio.skip")}
      </a>
      <aside className="studio-rail">
        <Link href="/dashboard" className="studio-rail-brand">
          <Brand />
        </Link>
        <Link href="/settings" className="finance-rail-account">
          <span className="studio-avatar" aria-hidden="true">
            {initials}
          </span>
          <span>
            <strong>{state.profile.name}</strong>
            <small>
              {t(
                state.demoScenario === "student"
                  ? "fin.studentDemo"
                  : "ui.personal_account",
              )}
            </small>
          </span>
        </Link>
        <span className="finance-rail-label">{t("fin.workspace")}</span>
        <nav aria-label={t("ui.main_navigation")}>
          {nav().map((n) => (
            <Link
              key={n.id}
              href={pathFor(n.id)}
              aria-current={highlight === n.id ? "page" : undefined}
            >
              <n.icon size={19} strokeWidth={1.75} aria-hidden="true" />
              <span>{n.label}</span>
            </Link>
          ))}
        </nav>
        <div className="studio-rail-bottom">
          <Link
            aria-current={page === "settings" ? "page" : undefined}
            href="/settings"
          >
            <Settings size={20} />
            {t("ui.settings")}
          </Link>
          <button onClick={logout} disabled={offline}>
            <LogOut size={20} />
            {t("ui.sign_out")}
          </button>
        </div>
      </aside>
      <div className="workspace">
        <header className="studio-topbar">
          <Link href="/dashboard" className="studio-top-brand">
            <Brand />
          </Link>
          <nav className="finance-crumb" aria-label={t("studio.quickNav")}>
            <Link href="/dashboard">FinCheck</Link>
            <span aria-hidden="true">/</span>
            <span aria-current="page">{titles[page]}</span>
          </nav>
          <div>
            <WorkspaceSearch
              items={[
                {
                  id: "money",
                  title: t("fin.moneyGroup"),
                  description: t("fin.moneyGroupHint"),
                  items: [
                    ...nav()
                      .filter((n) =>
                        [
                          "overview",
                          "spending",
                          "accounts",
                          "analytics",
                        ].includes(n.id),
                      )
                      .map((n) => ({
                        label: n.label,
                        href: pathFor(n.id),
                        description: t(`studio.intro.${n.id}`),
                      })),
                    {
                      label: t("ux.addTransaction"),
                      href: "/transactions/new",
                      description: t("fin.addPageHint"),
                    },
                  ],
                },
                {
                  id: "planning",
                  title: t("fin.planningGroup"),
                  description: t("fin.planningGroupHint"),
                  items: nav()
                    .filter((n) => ["income", "bills", "goals"].includes(n.id))
                    .map((n) => ({
                      label: n.label,
                      href: pathFor(n.id),
                      description: t(
                        n.id === "goals"
                          ? "ux.goalSubtitle"
                          : `studio.intro.${n.id}`,
                      ),
                    })),
                },
                {
                  id: "account",
                  title: t("fin.resourcesGroup"),
                  description: t("fin.resourcesGroupHint"),
                  items: [
                    ...nav()
                      .filter((n) =>
                        ["learn", "copilot", "help"].includes(n.id),
                      )
                      .map((n) => ({
                        label: n.label,
                        href: pathFor(n.id),
                        description: t(`studio.intro.${n.id}`),
                      })),
                    {
                      label: courseCopy(getLocale()).title,
                      href: "/learn/course/last-the-month",
                      description: courseCopy(getLocale()).summary,
                    },
                    {
                      label: t("ui.settings"),
                      href: "/settings",
                      description: t("studio.intro.settings"),
                    },
                  ],
                },
              ]}
            />
            <LanguageSwitcher authenticated />
            {installPrompt && (
              <button
                className="text-button"
                onClick={async () => {
                  await installPrompt.prompt();
                  setInstallPrompt(null);
                }}
              >
                <Download size={16} />
                {t("ui.install_app")}
              </button>
            )}
            <Link
              href="/settings"
              className="studio-avatar"
              aria-label={t("ui.settings")}
            >
              {initials}
            </Link>
          </div>
        </header>
        <main className="main-content" id="workspace-main" tabIndex={-1}>
          {state?.demo && (
            <div className="notice">
              <p>{t("demo.active")}</p>
              <button
                className="text-button"
                disabled={offline || demoPending}
                onClick={() => void startDemo()}
              >
                {t("demo.reset")}
              </button>
              {" · "}
              <button
                className="text-button"
                disabled={offline || demoPending}
                onClick={() => void logout()}
              >
                {t("demo.exit")}
              </button>
            </div>
          )}
          {offline && (
            <Notice>
              <WifiOff size={18} />
              {t("ui.you_are_offline_the_displayed_summary_may")}
            </Notice>
          )}
          {error && (
            <Notice>
              {t(error)}{" "}
              <button
                className="text-button"
                onClick={() => refresh().catch(() => {})}
              >
                {t("ui.reload_data")}
              </button>
            </Notice>
          )}
          <div className="page-heading studio-heading">
            <div>
              {originOfTask && (
                <Link
                  className="studio-back"
                  href={originOfTask}
                  returnToOrigin
                >
                  <ArrowLeft size={16} /> {t("ux.back")}
                </Link>
              )}
              <h1 tabIndex={-1} ref={pageHeading}>
                {titles[page]}
              </h1>
              {hasTranslation(`studio.intro.${page}`) && (
                <p>{t(`studio.intro.${page}`)}</p>
              )}
            </div>
            {page === "overview" &&
              (state.demoScenario === "student" ? (
                <small className="finance-period-tag">
                  {t("fin.studentDemo")}
                </small>
              ) : (
                <span className="today">{date(new Date().toISOString())}</span>
              ))}
          </div>
          <div
            key={assistantFlow ? "assistant-flow" : pathname}
            className="page-content"
          >
            {page === "overview" && tour !== null && (
              <Walkthrough
                index={tour}
                setIndex={setTour}
                offline={offline}
                finish={async () => {
                  await api("/guide", { finished: true });
                  await refresh();
                  setTour(null);
                }}
              />
            )}
            {page === "simulation" && (
              <>
                <nav
                  className="copilot-links"
                  aria-label={t("simulation.title")}
                >
                  <Link
                    className="text-button"
                    href="/assistant/simulation"
                    aria-current={
                      search.get("type") !== "purchase" ? "page" : undefined
                    }
                  >
                    {t("copilot.openIncome")}
                  </Link>
                  <Link
                    className="text-button"
                    href="/assistant/simulation?type=purchase"
                    aria-current={
                      search.get("type") === "purchase" ? "page" : undefined
                    }
                  >
                    {t("copilot.openPurchase")}
                  </Link>
                </nav>
                {search.get("type") === "purchase" ? (
                  <PurchaseSimulation offline={offline} />
                ) : (
                  <Example
                    state={state}
                    close={() => go("copilot")}
                    standalone
                  />
                )}
              </>
            )}
            {page === "overview" && (
              <>
                <HomeView
                  state={state}
                  offline={offline}
                  onAdd={addTransaction}
                  onPlan={() => go("income")}
                  onGoals={() => go("goals")}
                  onLearn={learn}
                  onAssistant={() => go("copilot")}
                />
                {tour === null && !state.guideFinished && (
                  <button className="text-button" onClick={startTour}>
                    {t("guide.startTour")}
                  </button>
                )}
              </>
            )}
            {page === "income" && (
              <PlanView
                state={state}
                offline={offline}
                onLearn={() => learn("buffer")}
                onAdjust={openPlan}
                onBills={() => go("bills")}
              />
            )}{" "}
            {page === "goals" && (
              <GoalView
                state={state}
                refresh={refresh}
                offline={offline}
                done={setToast}
                onLearn={() => learn("goals")}
                onPlan={openPlan}
              />
            )}{" "}
            {page === "spending" && (
              <TransactionsV2
                state={state}
                refresh={refresh}
                offline={offline}
                add={addTransaction}
                done={setToast}
                monthQuery={search.get("month")}
              />
            )}{" "}
            {page === "learn" && (
              <LearnLibrary completedLessons={state.completedLessons} />
            )}{" "}
            {page === "lesson" && (
              <EducationV2
                completedLessons={state.completedLessons}
                initialLesson={route.value}
                refresh={refresh}
                offline={offline}
              />
            )}{" "}
            {page === "course" && (
              <CourseView step={route.step} offline={offline} />
            )}{" "}
            {assistantFlow && (
              <div
                className="studio-assistant-content"
                hidden={page !== "copilot"}
              >
                <Copilot key={state.accountId} offline={offline} />
                <button
                  className="text-button"
                  onClick={() => go("simulation")}
                >
                  {t("simulation.title")}
                </button>
              </div>
            )}{" "}
            {page === "help" && (
              <HelpView
                setup={() => navigate("/onboarding?next=/help")}
                tour={startTour}
              />
            )}
            {page === "bills" && (
              <BillsV2
                state={state}
                revision={state.revision}
                refresh={refresh}
                offline={offline}
                monthQuery={search.get("month")}
              />
            )}
            {page === "newBill" && (
              <BillForm
                refresh={refresh}
                offline={offline}
                close={() => returnTo(billReturn)}
                done={() => {
                  returnTo(billReturn);
                  setToast("studio.billSaved");
                }}
              />
            )}
            {page === "limits" && (
              <LimitsForm
                revision={state.revision}
                origin={originOfTask ?? "/plan"}
                done={() => {
                  returnTo(originOfTask ?? "/plan");
                  setToast("spend.limitsSaved");
                }}
              />
            )}
            {page === "accounts" && (
              <AccountsPage state={state} offline={offline} />
            )}
            {page === "accountDetail" && (
              <AccountDetail
                id={route.value!}
                state={state}
                refresh={refresh}
                offline={offline}
              />
            )}
            {page === "newAccount" && (
              <AccountForm
                origin={originOfTask ?? "/accounts"}
                state={state}
                refresh={refresh}
                done={() => {
                  returnTo(originOfTask ?? "/accounts");
                  setToast("acct.saved");
                }}
              />
            )}
            {page === "editAccount" && (
              <AccountForm
                id={route.value}
                origin={originOfTask ?? "/accounts"}
                state={state}
                refresh={refresh}
                done={() => {
                  returnTo(originOfTask ?? "/accounts");
                  setToast("acct.saved");
                }}
              />
            )}
            {page === "transfer" && (
              <TransferForm
                state={state}
                source={search.get("source")}
                target={search.get("to")}
                origin={originOfTask ?? "/accounts"}
                refresh={refresh}
                done={() => {
                  returnTo(originOfTask ?? "/accounts");
                  setToast("acct.transferred");
                }}
              />
            )}
            {page === "analytics" && (
              <Analytics
                revision={state.revision}
                yearQuery={search.get("year")}
              />
            )}
            {page === "adjust" && (
              <InlineAllocationEditor
                standalone
                state={state}
                refresh={refresh}
                close={() => returnTo("/plan")}
                done={() => {
                  returnTo("/plan");
                  setToast("ux.allocationSaved");
                }}
              />
            )}
            {page === "newTransaction" && (
              <TransactionSheet
                standalone
                state={state}
                initialKind={
                  search.get("type") === "income" ? "income" : "expense"
                }
                initialAccount={search.get("account") ?? undefined}
                refresh={refresh}
                close={() => returnTo(from)}
                done={finishTransaction}
                onHelp={() => setAllocationOverlay(true)}
              />
            )}
            {page === "editTransaction" && (
              <RoutedTransactionEditor
                id={route.value!}
                state={state}
                refresh={refresh}
                close={() => returnTo(from)}
                done={finishTransaction}
                onHelp={() => setAllocationOverlay(true)}
              />
            )}
            {page === "newGoal" && (
              <GoalSheet
                standalone
                state={state}
                refresh={refresh}
                mode="add"
                initialName={goalName}
                onPlan={openPlan}
                close={() => returnTo("/goals")}
                done={(key) => {
                  returnTo("/goals");
                  setToast(key);
                }}
              />
            )}
            {page === "goalTask" &&
              (() => {
                const goal = state.goals.find(
                  (g) =>
                    g.id === route.value &&
                    g.status !== "deleted" &&
                    (route.task === "edit" || g.status !== "archived"),
                );
                return goal ? (
                  <GoalSheet
                    standalone
                    state={state}
                    refresh={refresh}
                    mode={route.task!}
                    goal={goal}
                    onPlan={openPlan}
                    close={() => returnTo("/goals")}
                    done={(key) => {
                      returnTo("/goals");
                      setToast(key);
                    }}
                  />
                ) : (
                  <VError error="GOAL_NOT_FOUND" />
                );
              })()}
            {page === "more" && (
              <div className="studio-directory">
                {[
                  ...nav().slice(4),
                  {
                    id: "settings" as const,
                    label: t("ui.settings"),
                    icon: Settings,
                  },
                ].map((n) => (
                  <Link className="panel" key={n.id} href={pathFor(n.id)}>
                    <n.icon size={20} />
                    <span>{n.label}</span>
                    <ArrowUpRight size={16} />
                  </Link>
                ))}
                <button
                  className="button secondary"
                  onClick={logout}
                  disabled={offline}
                >
                  <LogOut size={18} />
                  {t("ui.sign_out")}
                </button>
              </div>
            )}
            {page === "missing" && (
              <section className="panel">
                <p>{t("studio.missingBody")}</p>
                <Link className="button primary" href="/dashboard">
                  {t("studio.backHome")}
                </Link>
              </section>
            )}
            {page === "settings" && (
              <>
                <section className="panel">
                  <h2>{t("guide.help")}</h2>
                  <button className="text-button" onClick={() => go("help")}>
                    {t("guide.productHelp")}
                  </button>
                </section>
                <section className="panel">
                  <h2>{t("ui.financial_profile_preferences")}</h2>
                  <LanguageSwitcher authenticated />
                  <p className="muted">
                    {t("ui.changes_apply_to_your_next_plan_previously")}
                  </p>
                  <ProfileForm
                    state={state}
                    onSaved={refresh}
                    disabled={offline}
                  />
                </section>
                <section className="panel below">
                  <h2>{t("ui.your_financial_data_belongs_to_you")}</h2>
                  <p>
                    {t(
                      "ui.download_your_profile_envelope_balances_goals_learning",
                    )}
                  </p>
                  <button
                    className="button secondary"
                    disabled={offline}
                    onClick={exportData}
                  >
                    <Download size={18} />
                    {t("ui.export_my_data")}
                  </button>
                  <p className="fine">
                    {t("ui.store_the_file_securely_it_contains_your")}
                  </p>
                </section>
                <section className="panel below">
                  <h2>{t("ui.how_fincheck_allocates_income")}</h2>
                  <p>{t("ui.first_cover_essentials_for_your_chosen_period")}</p>
                  <p className="fine">
                    {t("ui.these_proportions_are_an_initial_product_policy")}
                  </p>
                </section>
              </>
            )}
          </div>
          <footer className="app-footer">
            <span>
              {t("ui.fincheck_check_your_finances_build_your_future")}
            </span>
            <span>{t("ui.planning_records_not_a_bank_balance")}</span>
          </footer>
        </main>
      </div>
      <nav className="ux-mobile-nav" aria-label={t("ui.main_navigation")}>
        {nav()
          .slice(0, 4)
          .map((n) => (
            <Link
              key={n.id}
              aria-current={highlight === n.id ? "page" : undefined}
              href={pathFor(n.id)}
            >
              <n.icon size={18} />
              {t(`ux.nav.${n.id}`)}
            </Link>
          ))}
        <Link
          href="/more"
          aria-current={
            !["overview", "spending", "accounts", "income"].includes(highlight)
              ? "page"
              : undefined
          }
        >
          <Menu size={18} />
          {t("ux.more")}
        </Link>
      </nav>
      {allocationOverlay && (
        <InlineAllocationEditor
          state={state}
          refresh={refresh}
          close={() => setAllocationOverlay(false)}
          done={() => {
            setAllocationOverlay(false);
            setToast("ux.allocationSaved");
          }}
        />
      )}
      <div className={toast ? "ux-toast" : "ux-sr-only"} role="status">
        {toast ? t(toast) : ""}
      </div>
    </div>
  );
}
