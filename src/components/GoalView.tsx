import { useState } from "react";
import { Plus } from "lucide-react";
import { goalFundingPace, type Goal } from "../../shared/finance";
import { today } from "../../shared/dates";
import { formatDate } from "../../shared/locale";
import { t, getLocale } from "../i18n";
import { navigate } from "../routes";
import {
  Actions,
  Amount,
  Sheet,
  VError,
  VField,
  money,
  useWrite,
  type Action,
  type LiveState,
} from "./UX";

type Mode =
  | "add"
  | "edit"
  | "contribute"
  | "release"
  | "delete"
  | "complete"
  | "archive"
  | "restore";
type Props = {
  state: LiveState;
  refresh: () => Promise<void>;
  done: (key: string) => void;
  offline: boolean;
  onLearn: () => void;
  initialName?: string;
  startOpen?: boolean;
  onPlan: () => void;
};
export function GoalView({
  state,
  refresh,
  done,
  offline,
  onLearn,
  initialName,
  startOpen,
  onPlan,
}: Props) {
  const [selected, setSelected] = useState<
    { mode: Mode; goal?: Goal } | undefined
  >(startOpen ? { mode: "add" } : undefined);
  const active = state.goals.filter(
    (g) => g.status !== "archived" && g.status !== "deleted",
  );
  const archived = state.goals.filter((g) => g.status === "archived");
  function card(g: Goal) {
    const action = (mode: Mode, label: string, danger = false): Action => ({
      label: t(label),
      run: () =>
        mode === "edit" || mode === "release"
          ? navigate(`/goals/${g.id}/${mode}`)
          : setSelected({ mode, goal: g }),
      danger,
    });
    const last = state.latestGoalPace;
    const { needed, planned: pace } = goalFundingPace(
      g,
      today(),
      last
        ? { days: last.days, amount: last.amounts[`goal:${g.id}`] ?? 0 }
        : undefined,
    );
    return (
      <article className="panel ux-goal" key={g.id}>
        <div className="ux-row">
          <div>
            <h2>{g.name}</h2>
            {g.status && g.status !== "active" && (
              <small>{t(`ux.goalStatus.${g.status}`)}</small>
            )}
          </div>
          {!offline && (
            <Actions
              label={t("ux.itemActions", { name: g.name })}
              actions={[
                action("edit", "ux.edit"),
                ...(g.status === "archived"
                  ? [action("restore", "ux.restoreGoal")]
                  : [
                      ...(g.saved
                        ? [action("release", "ux.releaseSavings")]
                        : []),
                      ...(g.status === "completed"
                        ? [action("restore", "ux.restoreGoal")]
                        : [action("complete", "ux.completeGoal")]),
                      action("archive", "ux.archiveGoal"),
                    ]),
                action("delete", "ux.delete", true),
              ]}
            />
          )}
        </div>
        {g.description && <p className="muted">{g.description}</p>}
        <p className="ux-progress-label">
          <strong>{money(g.saved)}</strong>
          <small>{t("ux.ofTarget", { amount: money(g.target) })}</small>
        </p>
        <progress
          max={g.target}
          value={Math.min(g.saved, g.target)}
          aria-label={g.name}
        />
        {g.deadline && (
          <p className="fine">
            {t("ux.goalDue", { date: formatDate(g.deadline, getLocale()) })}
          </p>
        )}
        {needed !== null &&
          g.status !== "archived" &&
          g.status !== "completed" && (
            <details className="fine">
              <summary>{t("ux.goalEstimate")}</summary>
              <p>{t("goals.need", { amount: money(needed) })}</p>
              {pace !== null && (
                <p>
                  {t("goals.pace", {
                    amount: money(pace),
                    status: t(
                      pace >= needed
                        ? "ui.enough_at_that_pace"
                        : "ui.below_the_pace_needed_for_this_deadline",
                    ),
                  })}
                </p>
              )}
            </details>
          )}
        {g.status !== "archived" && (
          <button
            className="button secondary"
            onClick={() => navigate(`/goals/${g.id}/contribute`)}
            disabled={offline}
          >
            {t("ux.addSavings")}
          </button>
        )}
      </article>
    );
  }
  return (
    <>
      <div className="ux-row ux-goals-top">
        <p className="muted">{t("ux.goalSubtitle")}</p>
        <button
          className="button primary"
          disabled={offline}
          onClick={() => navigate("/goals/new")}
        >
          <Plus size={18} />
          {t("ux.addGoal")}
        </button>
      </div>
      {active.length ? (
        <div className="ux-goal-grid">{active.map(card)}</div>
      ) : (
        <section className="panel ux-empty">
          <p>{t("ux.noGoals")}</p>
          <button className="text-button" onClick={onLearn}>
            {t("ux.goalLesson")}
          </button>
        </section>
      )}
      {archived.length > 0 && (
        <details className="ux-secondary">
          <summary>{t("ux.archivedGoals")}</summary>
          <div className="ux-goal-grid">{archived.map(card)}</div>
        </details>
      )}
      {selected && (
        <GoalSheet
          state={state}
          refresh={refresh}
          mode={selected.mode}
          goal={selected.goal}
          initialName={initialName}
          onPlan={onPlan}
          close={() => setSelected(undefined)}
          done={(key) => {
            setSelected(undefined);
            done(key);
          }}
        />
      )}
    </>
  );
}
export function GoalSheet({
  state,
  refresh,
  mode,
  goal,
  initialName,
  onPlan,
  done,
  close,
  standalone = false,
}: {
  state: LiveState;
  refresh: () => Promise<void>;
  mode: Mode;
  goal?: Goal;
  initialName?: string;
  onPlan: () => void;
  done: (key: string) => void;
  close: () => void;
  standalone?: boolean;
}) {
  const [name, setName] = useState(goal?.name ?? initialName ?? ""),
    [description, setDescription] = useState(goal?.description ?? ""),
    [target, setTarget] = useState(String(goal?.target ?? "")),
    [deadline, setDeadline] = useState(goal?.deadline ?? ""),
    [priority, setPriority] = useState(goal?.priority ?? 2),
    [amount, setAmount] = useState("");
  const { busy, error, run, write } = useWrite(refresh, () =>
    done(mode === "delete" ? "ux.goalChanged" : "ux.goalSaved"),
  );
  const titles = {
    add: "ux.addGoal",
    edit: "ux.editGoal",
    contribute: "ux.addSavings",
    release: "ux.releaseSavings",
    delete: "ux.deleteGoal",
    complete: "ux.completeGoal",
    archive: "ux.archiveGoal",
    restore: "ux.restoreGoal",
  };
  const available = Math.max(
      0,
      (state.balances.unallocated ?? 0) - (state.uncovered ?? 0),
    ),
    saving = mode === "contribute",
    balance = saving ? available : (goal?.saved ?? 0);
  const expected = Math.max(
    0,
    (goal?.saved ?? 0) + (saving ? 1 : -1) * Number(amount),
  );
  const fields = mode === "add" || mode === "edit",
    funds = saving || mode === "release";
  const status = (value: string) =>
    write("/goals/status", {
      id: goal!.id,
      status: value,
      revision: state.revision,
    });
  return (
    <Sheet
      standalone={standalone}
      title={t(titles[mode])}
      close={close}
      busy={busy}
    >
      <form
        className="ux-form"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => {
            if (fields)
              return write(mode === "edit" ? "/goals/update" : "/goals", {
                name,
                description,
                target: Number(target),
                deadline,
                priority,
                revision: state.revision,
                ...(mode === "edit"
                  ? { id: goal!.id, allowBelowSaved: true }
                  : {}),
              });
            if (funds)
              return write("/goals/funds", {
                id: goal!.id,
                amount: Number(amount),
                direction: saving ? "add" : "release",
                revision: state.revision,
              });
            return status(
              {
                delete: "deleted",
                complete: "completed",
                archive: "archived",
                restore: "active",
              }[mode as "delete" | "complete" | "archive" | "restore"],
            );
          });
        }}
      >
        {fields && (
          <fieldset disabled={busy}>
            <VField label="goalName">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={80}
                required
              />
            </VField>
            <VField label="optionalDescription">
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={240}
              />
            </VField>
            <VField label="goalTarget">
              <Amount min={1} value={target} onChange={setTarget} />
            </VField>
            <div className="ux-two">
              <VField label="goalDate">
                <input
                  type="date"
                  min={mode === "add" ? today() : undefined}
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </VField>
              <VField label="priority">
                <select
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value))}
                >
                  {[1, 2, 3].map((p) => (
                    <option key={p} value={p}>
                      {t(`ux.priority.${p}`)}
                    </option>
                  ))}
                </select>
              </VField>
            </div>
          </fieldset>
        )}
        {funds && (
          <>
            <p>
              {t(saving ? "ux.availableForGoal" : "ux.reservedForGoal", {
                amount: money(balance),
              })}
            </p>
            {balance > 0 ? (
              <VField label="amount">
                <Amount value={amount} max={balance} onChange={setAmount} />
              </VField>
            ) : (
              saving && (
                <button type="button" className="text-button" onClick={onPlan}>
                  {t("ux.adjustAllocation")}
                </button>
              )
            )}
            <p className="fine" aria-live="polite">
              {t("ux.afterSaving", {
                amount: money(expected),
                target: money(goal!.target),
              })}
            </p>
            {!saving && <p className="fine">{t("ux.releasedToAvailable")}</p>}
          </>
        )}
        {mode === "delete" && (
          <p>
            {t(goal!.saved ? "ux.deleteGoalFunds" : "ux.deleteGoalMessage", {
              name: goal!.name,
              amount: money(goal!.saved),
            })}
          </p>
        )}
        {mode === "archive" && (
          <p>{t("ux.archiveGoalMessage", { name: goal!.name })}</p>
        )}
        {mode === "complete" && (
          <p>{t("ux.completeGoalMessage", { name: goal!.name })}</p>
        )}
        {mode === "restore" && (
          <p>{t("ux.restoreGoalMessage", { name: goal!.name })}</p>
        )}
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
          {mode === "delete" && !!goal?.saved && goal.status !== "archived" && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => void run(() => status("archived"))}
            >
              {t("ux.archiveGoal")}
            </button>
          )}
          <button
            className={`button ${mode === "delete" ? "ux-danger" : "primary"}`}
            disabled={busy || (funds && !balance)}
          >
            {busy
              ? t("ui.processing")
              : t(fields ? "ui.save_goal" : titles[mode])}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
