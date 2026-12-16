import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import { t } from "../i18n";
import { VError, code } from "./TransactionsV2";
export function AccountRecovery({
  standalone = false,
  onComplete,
}: { standalone?: boolean; onComplete?: () => void } = {}) {
  const [emailAvailable, setEmailAvailable] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    api<{ emailRecoveryAvailable: boolean }>("/auth/recovery-status")
      .then((result) => {
        if (active) setEmailAvailable(result.emailRecoveryAvailable);
      })
      .catch((e) => {
        if (active) setError(code(e));
      });
    return () => {
      active = false;
    };
  }, []);
  const params = new URLSearchParams(location.search),
    [action, setAction] = useState(
      params.get("accountAction") === "verify"
        ? "verify"
        : params.get("accountAction") === "reset"
          ? "reset"
          : "request",
    ),
    [token, setToken] = useState(
      () =>
        new URLSearchParams(location.hash.slice(1)).get("token") ??
        params.get("token") ??
        "",
    ),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(
        "/auth/" +
          (action === "reset"
            ? "reset-password"
            : action === "verify"
              ? "verify-email"
              : String(f.get("requestType"))),
        action === "reset"
          ? { token, password: f.get("password") }
          : action === "verify"
            ? { token }
            : { email: f.get("email") },
      );
      setMessage(action === "request" ? "account.sent" : "account.done");
      if (action !== "request") {
        history.replaceState(null, "", location.pathname);
        setToken("");
      }
    } catch (e) {
      setError(code(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details
      className="below"
      open={
        standalone ||
        !!params.get("accountAction") ||
        message === "account.done"
      }
    >
      <summary>{t("account.help")}</summary>
      <p className="fine">{t("account.note")}</p>
      {emailAvailable === false && action === "request" && (
        <p className="notice" role="status">
          {t("account.emailUnavailable")}
        </p>
      )}
      <label className="field">
        <span>{t("account.action")}</span>
        <select
          aria-label={t("account.action")}
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setMessage("");
            setError("");
          }}
        >
          <option value="request">{t("account.request")}</option>
          <option value="reset">{t("account.reset")}</option>
          <option value="verify">{t("account.verify")}</option>
        </select>
      </label>
      {message !== "account.done" && (
        <form onSubmit={submit}>
          {action === "request" ? (
            <>
              <label className="field">
                <span>{t("account.email")}</span>
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  required
                />
              </label>
              <label className="field">
                <span>{t("account.action")}</span>
                <select name="requestType" aria-label={t("account.action")}>
                  <option value="forgot-password">{t("account.reset")}</option>
                  <option value="request-verification">
                    {t("account.verify")}
                  </option>
                </select>
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span>{t("account.token")}</span>
                <input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  minLength={32}
                  maxLength={128}
                  required
                  autoComplete="off"
                />
              </label>
              {action === "reset" && (
                <label className="field">
                  <span>{t("account.newPassword")}</span>
                  <input
                    name="password"
                    type="password"
                    autoComplete="new-password"
                    minLength={10}
                    maxLength={128}
                    required
                  />
                </label>
              )}
            </>
          )}
          <VError error={error} />
          {message && (
            <p className="notice good" role="status">
              {t(message)}
            </p>
          )}
          <button
            className="button secondary"
            disabled={busy || (action === "request" && emailAvailable !== true)}
          >
            {t("account.submit")}
          </button>
        </form>
      )}
      {message === "account.done" && (
        <>
          <p className="notice good" role="status">
            {t("account.done")}
          </p>
          {onComplete && (
            <button className="button primary" onClick={onComplete}>
              {t("account.returnToSignIn")}
            </button>
          )}
        </>
      )}
    </details>
  );
}
