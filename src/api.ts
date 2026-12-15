import { getLocale } from "./i18n";
import { requestJson, ApiError } from "../shared/http";
import { requireApiVersion } from "../shared/api-version";
export { ApiError };
export async function api<T = any>(path: string, body?: unknown): Promise<T> {
  try {
    return await requestJson<T>(
      `/api${path}`,
      {
        method: body === undefined ? "GET" : "POST",
        headers: {
          "X-FinCheck-Locale": getLocale(),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "same-origin",
        cache: "no-store",
      },
      getLocale(),
      async (input, init) =>
        requireApiVersion(await fetch(input, init), getLocale()),
      25000,
    );
  } catch (error) {
    if (import.meta.env.DEV && error instanceof ApiError)
      console.error("[FinCheck API]", {
        path,
        status: error.status,
        code: error.code,
        requestId: error.requestId,
      });
    throw error;
  }
}
