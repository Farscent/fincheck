import { useState } from "react";
import { api } from "../api";
import { t } from "../i18n";
import { LanguageSwitcher } from "./LanguageSwitcher";
import {
  Amount,
  Sheet,
  VError,
  VField,
  money,
  useWrite,
  type LiveState,
} from "./UX";

export type FirstAction = "income" | "expense" | "goal";
export function Setup({
  state,
  refresh,
  offline,
  close,
  finish,
}: {
  state: LiveState & { onboarded: boolean };
  refresh: () => Promise<void>;
  offline: boolean;
  close: () => void;
  finish: (action?: FirstAction, goal?: string) => void;
}) {
  const [step, setStep] = useState(0),
    [funds, setFunds] = useState(""),
    [essentials, setEssentials] = useState(""),
    [frequency, setFrequency] = useState(state.profile.incomeType),
    [goal, setGoal] = useState(""),
    [action, setAction] = useState<FirstAction>();
  const { busy, error, run, write } = useWrite(refresh, () =>
    finish(
      action,
      goal === "custom" || goal === "habits"
        ? undefined
        : goal
          ? t(`guide.goal.${goal}`)
          : undefined,
    ),
  );
  const titles = [
    "guide.welcome",
    "guide.situation",
    "guide.chooseGoal",
    "guide.firstPlan",
    "guide.start",
  ];
  const skip = () => {
    if (state.onboarded) {
      close();
      return;
    }
    void run(() =>
      write("/profile", { profile: state.profile, revision: state.revision }),
    );
  };
  return (
    <Sheet
      title={t(titles[step])}
      close={skip}
      busy={busy || (!state.onboarded && offline)}
      standalone
    >
      <h1 tabIndex={-1}>{t(titles[step])}</h1>
      <form
        className="ux-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (step < 4) {
            setStep(step + 1);
            return;
          }
          if (state.onboarded) {
            finish(
              action,
              goal && goal !== "custom" && goal !== "habits"
                ? t(`guide.goal.${goal}`)
                : undefined,
            );
            return;
          }
          void run(() =>
            write("/profile", {
              profile: {
                ...state.profile,
                incomeType: frequency,
                monthlyEssentials: Number(essentials),
              },
              initialFunds: Number(funds),
              revision: state.revision,
            }),
          );
        }}
      >
        <LanguageSwitcher authenticated />
        <progress
          aria-label={t("guide.step", { step: step + 1 })}
          value={step + 1}
          max={5}
        />
        <small>{t("guide.step", { step: step + 1 })}</small>
        {step === 0 && <p>{t("guide.welcomeMessage")}</p>}
        {step === 1 &&
          (state.onboarded ? (
            <p>{t("guide.replayProfile")}</p>
          ) : (
            <>
              <p>{t("guide.optionalSetup")}</p>
              <VField label="recordedFunds">
                <Amount
                  min={0}
                  value={funds}
                  onChange={setFunds}
                  required={false}
                />
              </VField>
              <VField label="incomeFrequency">
                <select
                  value={frequency}
                  onChange={(e) =>
                    setFrequency(e.target.value as typeof frequency)
                  }
                >
                  <option value="irregular">
                    {t("guide.unknownFrequency")}
                  </option>
                  <option value="monthly">{t("ui.monthly_salary")}</option>
                </select>
              </VField>
              <VField label="estimatedEssentials">
                <Amount
                  min={0}
                  value={essentials}
                  onChange={setEssentials}
                  required={false}
                />
              </VField>
            </>
          ))}
        {step === 2 && (
          <>
            <p>{t("guide.goalHelp")}</p>
            <VField label="goalChoice">
              <select
                value={goal}
                onChange={(e) => {
                  const g = e.target.value;
                  setGoal(g);
                  setAction(!g || g === "habits" ? undefined : "goal");
                }}
              >
                <option value="">{t("guide.noGoal")}</option>
                {["emergency", "education", "purchase", "habits", "custom"].map(
                  (g) => (
                    <option key={g} value={g}>
                      {t(`guide.goal.${g}`)}
                    </option>
                  ),
                )}
              </select>
            </VField>
          </>
        )}
        {step === 3 && (
          <>
            <p>{t("guide.example")}</p>
            <div className="ux-allocation-strip" aria-hidden="true">
              {[
                ["essentials", 500],
                ["emergency", 220],
                ["goal", 160],
                ["flexible", 120],
              ].map(([key, n]) => (
                <span
                  key={key}
                  data-bucket={key}
                  style={{ flexGrow: Number(n) }}
                />
              ))}
            </div>
            <ul className="ux-lines">
              {[
                ["essentials", 500000],
                ["emergency", 220000],
                ["goal", 160000],
                ["flexible", 120000],
              ].map(([key, n]) => (
                <li key={key}>
                  <span>
                    {t(`v2.${key}`)}
                    <small>{t(`guide.category.${key}`)}</small>
                  </span>
                  <strong>{money(Number(n))}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
        {step === 4 && (
          <>
            <p>{t("guide.chooseAction")}</p>
            <div
              className="ux-segment"
              role="group"
              aria-label={t("guide.chooseAction")}
            >
              {(["income", "expense", "goal"] as const).map((k) => (
                <button
                  type="button"
                  key={k}
                  aria-pressed={action === k}
                  onClick={() => setAction(k)}
                >
                  {t(`guide.action.${k}`)}
                </button>
              ))}
            </div>
          </>
        )}
        <VError error={error} />
        <div className="ux-actions">
          <button
            type="button"
            className="text-button"
            disabled={busy || (!state.onboarded && offline)}
            onClick={skip}
          >
            {t("guide.skipSetup")}
          </button>
          {step > 0 && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setStep(step - 1)}
            >
              {t("ux.back")}
            </button>
          )}
          <button
            className="button primary"
            disabled={busy || (!state.onboarded && offline)}
          >
            {t(
              busy
                ? "ui.processing"
                : step === 4
                  ? "guide.finish"
                  : "guide.next",
            )}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

const tour = [
  "balance",
  "add",
  "plan",
  "emergency",
  "goals",
  "learn",
  "copilot",
] as const;
export function Walkthrough({
  index,
  setIndex,
  finish,
  offline,
}: {
  index: number;
  setIndex: (v: number) => void;
  finish: () => Promise<void>;
  offline: boolean;
}) {
  const [error, setError] = useState(false),
    [busy, setBusy] = useState(false);
  const key = tour[index];
  function highlight() {
    const target = document.querySelector<HTMLElement>(`[data-guide="${key}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "center", behavior: "instant" });
    if (target.matches("button")) target.focus({ preventScroll: true });
  }
  async function dismiss() {
    setBusy(true);
    setError(false);
    try {
      await finish();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ux-walkthrough" aria-label={t("guide.tour")}>
      <small>{t("guide.tourStep", { step: index + 1 })}</small>
      <h2>{t(`guide.tour.${key}.title`)}</h2>
      <p>{t(`guide.tour.${key}.body`)}</p>
      {error && <p role="alert">{t("guide.tourError")}</p>}
      <div className="ux-quiet-actions">
        <button className="text-button" onClick={highlight}>
          {t("guide.showMe")}
        </button>
        <button
          className="text-button"
          disabled={offline || busy}
          onClick={() => void dismiss()}
        >
          {t("guide.dismissTour")}
        </button>
        <button
          className="button secondary"
          disabled={busy || (offline && index === 6)}
          onClick={() => (index < 6 ? setIndex(index + 1) : void dismiss())}
        >
          {t(index < 6 ? "guide.next" : "guide.finish")}
        </button>
      </div>
    </section>
  );
}
export function HelpView({
  setup,
  tour,
}: {
  setup: () => void;
  tour: () => void;
}) {
  return (
    <section className="panel ux-help">
      <h2>{t("guide.productHelp")}</h2>
      <div className="ux-quiet-actions">
        <button className="button secondary" onClick={setup}>
          {t("guide.restartSetup")}
        </button>
        <button className="button secondary" onClick={tour}>
          {t("guide.restartTour")}
        </button>
      </div>
      {[
        "add",
        "edit",
        "plan",
        "goals",
        "bills",
        "accounts",
        "analytics",
        "learn",
        "assistant",
      ].map((key) => (
        <details key={key}>
          <summary>{t(`guide.help.${key}.title`)}</summary>
          <p>{t(`guide.help.${key}.body`)}</p>
        </details>
      ))}
    </section>
  );
}
export const guideAnchor = (i: number) => tour[i];
