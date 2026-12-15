import { useSyncExternalStore, type ComponentPropsWithoutRef } from "react";
import { educationDefinitions } from "../shared/education";
import { COURSE_ID, isCourseStep } from "../shared/course";

const paths = {
  landing: "/",
  login: "/login",
  register: "/register",
  recover: "/recover",
  demo: "/demo",
  onboarding: "/onboarding",
  overview: "/dashboard",
  spending: "/transactions",
  newTransaction: "/transactions/new",
  income: "/plan",
  adjust: "/plan/adjust",
  limits: "/plan/limits",
  accounts: "/accounts",
  newAccount: "/accounts/new",
  transfer: "/accounts/transfer",
  bills: "/bills",
  newBill: "/bills/new",
  goals: "/goals",
  newGoal: "/goals/new",
  analytics: "/analytics",
  learn: "/learn",
  copilot: "/assistant",
  simulation: "/assistant/simulation",
  settings: "/settings",
  help: "/help",
  more: "/more",
} as const;
export type Destination = keyof typeof paths;
export const pathFor = (destination: Destination) => paths[destination];
const exact = new Map<string, Destination>(
  Object.entries(paths).map(([name, path]) => [path, name as Destination]),
);
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const transaction = new RegExp(`^/transactions/(${uuid})/edit$`);
const accountPage = new RegExp(`^/accounts/(${uuid})(/edit)?$`);
const goal = new RegExp(`^/goals/(${uuid})/(edit|contribute|release)$`);
export function matchRoute(pathname: string): {
  page:
    | Destination
    | "editTransaction"
    | "accountDetail"
    | "editAccount"
    | "goalTask"
    | "lesson"
    | "course"
    | "missing";
  value?: string;
  task?: "edit" | "contribute" | "release";
  step?: string;
} {
  const path = pathname.replace(/\/+$/, "") || "/";
  const name = exact.get(path);
  if (name) return { page: name };
  const tx = transaction.exec(path);
  if (tx) return { page: "editTransaction", value: tx[1] };
  const acct = accountPage.exec(path);
  if (acct)
    return {
      page: acct[2] ? "editAccount" : "accountDetail",
      value: acct[1],
    };
  const match = goal.exec(path);
  if (match)
    return {
      page: "goalTask",
      value: match[1],
      task: match[2] as "edit" | "contribute" | "release",
    };
  const course = /^\/learn\/course\/([a-z-]+)(?:\/([a-z-]+))?$/.exec(path);
  if (course) {
    if (course[1] !== COURSE_ID || (course[2] && !isCourseStep(course[2])))
      return { page: "missing" };
    return { page: "course", value: course[1], step: course[2] };
  }
  const lesson = /^\/learn\/([a-z-]+)$/.exec(path);
  if (lesson) {
    if (!educationDefinitions.some((item) => item.id === lesson[1]))
      return { page: "missing" };
    return { page: "lesson", value: lesson[1] };
  }
  return { page: "missing" };
}
export const publicPages = new Set([
  "landing",
  "login",
  "register",
  "recover",
  "demo",
]);
export function nextDestination(value: string | null, fallback = "/dashboard") {
  if (
    !value ||
    !value.startsWith("/") ||
    /[\\\u0000-\u001f]/.test(value) ||
    value.startsWith("//")
  )
    return fallback;
  const url = new URL(value, "http://fincheck.invalid");
  if (url.origin !== "http://fincheck.invalid") return fallback;
  const { page } = matchRoute(url.pathname);
  if (publicPages.has(page) || page === "onboarding" || page === "missing")
    return fallback;
  return url.pathname + url.search;
}
const change = "fincheck:navigation";
const snapshot = () => window.location.pathname + window.location.search;
const subscribe = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  window.addEventListener(change, notify);
  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener(change, notify);
  };
};
export function useLocation() {
  const address = useSyncExternalStore(subscribe, snapshot);
  const [pathname, search = ""] = address.split(/\?(.*)/s);
  return {
    address,
    pathname,
    search: new URLSearchParams(search),
    route: matchRoute(pathname),
  };
}
export function navigate(
  to: string,
  { replace = false, keepScroll = false } = {},
) {
  if (snapshot() === to) return;
  const target = new URL(to, location.origin);
  if (target.origin !== location.origin) return;
  history[replace ? "replaceState" : "pushState"](
    replace ? null : { fincheckFrom: nextDestination(snapshot(), "") },
    "",
    target.pathname + target.search + target.hash,
  );
  if (!keepScroll) window.scrollTo(0, 0);
  window.dispatchEvent(new Event(change));
}
export function returnTo(href: string) {
  if (history.state?.fincheckFrom === href) history.back();
  else navigate(href, { replace: true });
}
export function Link({
  href,
  onClick,
  target,
  download,
  returnToOrigin = false,
  ...props
}: ComponentPropsWithoutRef<"a"> & { href: string; returnToOrigin?: boolean }) {
  return (
    <a
      {...props}
      href={href}
      target={target}
      download={download}
      onClick={(e) => {
        onClick?.(e);
        if (
          e.defaultPrevented ||
          e.button !== 0 ||
          e.metaKey ||
          e.ctrlKey ||
          e.shiftKey ||
          e.altKey ||
          target ||
          download !== undefined ||
          !href.startsWith("/") ||
          href.startsWith("//")
        )
          return;
        e.preventDefault();
        if (returnToOrigin) returnTo(href);
        else navigate(href);
      }}
    />
  );
}
