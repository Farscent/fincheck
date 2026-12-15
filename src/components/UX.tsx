import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal, X } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Button } from "./ui/primitives";
import { api, ApiError } from "../api";
import { t, getLocale } from "../i18n";
import { formatMoney } from "../../shared/locale";
import type { Snapshot } from "../../shared/finance";

export { Amount } from "./Amount";

export type LiveState = Snapshot & {
  revision: number;
  safeToSpend: number;
  essentialFundingShortfall: number;
  latestGoalPace?: { days: number; amounts: Record<string, number> } | null;
};
export type Action = { label: string; run: () => void; danger?: boolean };
export const money = (n: number) => formatMoney(n, getLocale());
export const code = (e: unknown) =>
  e instanceof ApiError ? e.code : "INTERNAL_SERVER_ERROR";
export const sum = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0);
export const recordTotal = (state: Snapshot) =>
  sum([...Object.values(state.balances), ...state.goals.map((g) => g.saved)]) -
  (state.uncovered ?? 0);
export const allocLabel = (key: string, state: Snapshot) =>
  key.startsWith("goal:")
    ? (state.goals.find((g) => `goal:${g.id}` === key)?.name ??
      t("ui.financial_goals"))
    : t(`v2.${key}`);

export function VError({ error }: { error: string }) {
  return error ? (
    <p className="notice" role="alert">
      {t(error)}
    </p>
  ) : null;
}
export function VField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{t(`v2.${label}`)}</span>
      {children}
    </label>
  );
}
export function Sheet({
  title,
  close,
  children,
  busy = false,
  standalone = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  busy?: boolean;
  standalone?: boolean;
}) {
  const element = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (standalone) return;
    const d = element.current!;
    const previous = document.activeElement;
    d.showModal();
    return () => {
      d.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, [standalone]);
  if (standalone)
    return (
      <section className="panel ux-form-page" aria-label={title}>
        <div className="ux-sheet-body">{children}</div>
      </section>
    );
  return (
    <dialog
      ref={element}
      className="ux-sheet"
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="ux-sheet-body">
        <header className="ux-row">
          <h2 id={id}>{title}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label={t("ux.close")}
            onClick={close}
            disabled={busy}
          >
            <X size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Actions({
  label,
  actions,
}: {
  label: string;
  actions: Action[];
}) {
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          title={label}
        >
          <MoreHorizontal size={19} />
        </Button>
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          className="finance-action-menu"
          align="end"
          sideOffset={4}
          collisionPadding={12}
        >
          {actions.map((a) => (
            <Menu.Item
              key={a.label}
              data-danger={a.danger || undefined}
              onSelect={() => requestAnimationFrame(a.run)}
            >
              {a.label}
            </Menu.Item>
          ))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
export function useWrite(refresh: () => Promise<void>, done: () => void) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false),
    saved = useRef(false),
    operation = useRef<{ key: string; id: string } | null>(null);
  async function run(work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (e) {
      setError(code(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function write(path: string, body: Record<string, unknown>) {
    const key = JSON.stringify([path, body]);
    if (operation.current?.key !== key)
      operation.current = { key, id: crypto.randomUUID() };
    if (!saved.current) {
      await api(path, { ...body, commandId: operation.current.id });
      saved.current = true;
    }
    await refresh();
    done();
  }
  return { busy, error, run, write, setError };
}
