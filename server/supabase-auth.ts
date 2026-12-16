import { z } from "zod";
import type { Express } from "express";
import type { AppDatabase } from "./database.ts";
import { DomainError } from "./domain.ts";

const email = z.string().trim().email().max(254).toLowerCase();
const token = z.string().regex(/^[a-f0-9]{32,128}$/);
const identity = z.object({
  id: z.string().uuid(),
  email,
  user_metadata: z
    .object({
      name: z.string().trim().min(1).max(60).catch("FinCheck"),
      locale: z.enum(["id-ID", "en-US"]).catch("id-ID"),
    })
    .default({ name: "FinCheck", locale: "id-ID" }),
});
const grant = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive(),
  user: identity,
});

export function supabaseAuth(env: NodeJS.ProcessEnv, request = fetch) {
  const base = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (
    !base ||
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(base) ||
    !key ||
    key.startsWith("sb_secret_")
  )
    throw new Error(
      "Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY for Supabase Auth.",
    );
  async function call(path: string, body: unknown, bearer?: string) {
    const response = await request(`${base}/auth/v1/${path}`, {
      method: path === "user" ? (body === undefined ? "GET" : "PUT") : "POST",
      headers: {
        apikey: key!,
        "Content-Type": "application/json",
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    }).catch(() => {
      throw new DomainError("BACKEND_UNAVAILABLE", 502);
    });
    if (response.status === 429) throw new DomainError("RATE_LIMITED", 429);
    if (response.status >= 500)
      throw new DomainError("BACKEND_UNAVAILABLE", 502);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (result.error_code === "email_not_confirmed")
        throw new DomainError("EMAIL_NOT_VERIFIED", 403);
      if (path.startsWith("token"))
        throw new DomainError("INVALID_CREDENTIALS", 401);
      if (path === "user" && body === undefined)
        throw new DomainError("UNAUTHORIZED", 401);
      if (path === "verify")
        throw new DomainError("INVALID_ACCOUNT_TOKEN", 400);
      if (path === "recover" || path === "resend")
        throw new DomainError("MAIL_UNAVAILABLE", 503);
      throw new DomainError("VALIDATION_ERROR", 400);
    }
    return result;
  }
  return {
    async authenticate(input: {
      email: string;
      password: string;
      name?: string;
      locale?: string;
    }) {
      const { email, password, name, locale } = input;
      const result = name
        ? await call("signup", {
            email,
            password,
            data: { name, locale: locale ?? "id-ID" },
          })
        : await call("token?grant_type=password", { email, password });
      // Supabase decides whether signup issues a session or awaits confirmation.
      if (name && !result.access_token && result.id) return null;
      const session = grant.safeParse(result);
      if (!session.success) throw new DomainError("BACKEND_UNAVAILABLE", 502);
      return session.data;
    },
    async verifySession(access: string) {
      const result = identity.safeParse(await call("user", undefined, access));
      if (!result.success) throw new DomainError("UNAUTHORIZED", 401);
      return `supabase:${result.data.id}`;
    },
    logout: (access: string) => call("logout?scope=local", {}, access),
    installRecovery(app: Express, db: AppDatabase) {
      app.get("/api/auth/recovery-status", (_req, res) =>
        res.json({ emailRecoveryAvailable: true }),
      );
      for (const [route, path] of [
        ["forgot-password", "recover"],
        ["request-verification", "resend"],
      ] as const) {
        app.post(`/api/auth/${route}`, async (req, res) => {
          const address = email.parse(req.body?.email);
          await call(path, {
            email: address,
            ...(path === "resend" ? { type: "signup" } : {}),
          });
          res.json({ accepted: true });
        });
      }
      app.post("/api/auth/verify-email", async (req, res) => {
        const result = await call("verify", {
          type: "signup",
          token_hash: token.parse(req.body?.token),
        });
        if (result.access_token)
          await call("logout?scope=local", {}, result.access_token);
        res.json({ verified: true });
      });
      app.post("/api/auth/reset-password", async (req, res) => {
        const input = z
          .object({ token, password: z.string().min(10).max(128) })
          .strict()
          .parse(req.body);
        const session = grant.parse(
          await call("verify", { type: "recovery", token_hash: input.token }),
        );
        await call("user", { password: input.password }, session.access_token);
        db.prepare("DELETE FROM sessions WHERE user_id=?").run(
          `supabase:${session.user.id}`,
        );
        await call("logout?scope=global", {}, session.access_token);
        res.json({ reset: true });
      });
    },
  };
}
