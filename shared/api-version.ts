import { ApiError } from "./http.ts";
import type { Locale } from "./locale.ts";
export const API_VERSION = "5";
export function requireApiVersion(response: Response, locale: Locale) {
  // Preserve real proxy/network/HTML diagnostics. Successful API responses and
  // client errors from this app must identify the compatible server contract.
  if (
    response.status < 500 &&
    /application\/json/i.test(response.headers.get("content-type") ?? "") &&
    response.headers.get("x-fincheck-api-version") !== API_VERSION
  )
    throw new ApiError(
      "SERVER_VERSION_MISMATCH",
      response.status,
      response.headers.get("x-request-id") ?? undefined,
      undefined,
      locale,
    );
  return response;
}
