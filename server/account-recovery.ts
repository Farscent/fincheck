import type { Express } from "express";
import type { DatabaseSync } from "node:sqlite";
import type { AppDatabase } from "./database.ts";
import { randomBytes, createHash, scrypt as callback } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { DomainError } from "./domain.ts";
const scrypt = promisify(callback),
  hash = (v: string) => createHash("sha256").update(v).digest("hex");
export type MailConfig = {
  publicOrigin?: string;
  sendMail?: (to: string, subject: string, text: string) => Promise<void>;
  requireEmailVerification?: boolean;
};
// Shared by email delivery and an explicit filesystem-admin CLI, never a public token endpoint.
export function createAccountToken(
  db: AppDatabase,
  userId: string,
  purpose: "reset" | "verify",
) {
  const token = randomBytes(32).toString("hex");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "DELETE FROM account_tokens WHERE expires<? OR (user_id=? AND purpose=?)",
    ).run(Date.now(), userId, purpose);
    db.prepare("INSERT INTO account_tokens VALUES (?,?,?,?)").run(
      hash(token),
      userId,
      purpose,
      Date.now() + 30 * 60000,
    );
    db.exec("COMMIT");
    return token;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function migrateRecovery(db: DatabaseSync) {
  db.exec(
    `CREATE TABLE IF NOT EXISTS account_security(user_id TEXT PRIMARY KEY REFERENCES users(id),verified_at TEXT);CREATE TABLE IF NOT EXISTS account_tokens(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),purpose TEXT NOT NULL,expires INTEGER NOT NULL);`,
  );
}
export function mailConfiguration(env: NodeJS.ProcessEnv): MailConfig {
  const origin = env.PUBLIC_ORIGIN?.trim(),
    required = env.REQUIRE_EMAIL_VERIFICATION === "true";
  if (origin) {
    const u = new URL(origin);
    if (
      u.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(u.hostname)
    )
      throw new Error("PUBLIC_ORIGIN must be HTTPS outside loopback.");
    if (u.pathname !== "/" || u.username || u.password || u.search || u.hash)
      throw new Error(
        "PUBLIC_ORIGIN must contain only the application origin.",
      );
  }
  if (required && (!origin || !env.MAIL_API_KEY || !env.MAIL_FROM))
    throw new Error(
      "Email verification requires PUBLIC_ORIGIN, MAIL_API_KEY and MAIL_FROM.",
    );
  return {
    publicOrigin: origin,
    requireEmailVerification: required,
    ...(origin && env.MAIL_API_KEY && env.MAIL_FROM
      ? {
          sendMail: async (to: string, subject: string, text: string) => {
            const response = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: "Bearer " + env.MAIL_API_KEY,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: env.MAIL_FROM,
                to: [to],
                subject,
                text,
              }),
              signal: AbortSignal.timeout(10000),
            });
            if (!response.ok) throw new DomainError("MAIL_UNAVAILABLE", 503);
          },
        }
      : {}),
  };
}
export function installRecovery(
  app: Express,
  db: AppDatabase,
  config: MailConfig,
) {
  app.get("/api/auth/recovery-status", (_req, res) =>
    res.json({
      emailRecoveryAvailable: !!config.sendMail && !!config.publicOrigin,
    }),
  );
  const email = z
    .string()
    .trim()
    .email()
    .max(254)
    .transform((v) => v.toLowerCase());
  async function issue(address: string, purpose: "reset" | "verify") {
    if (!config.sendMail || !config.publicOrigin)
      throw new DomainError("MAIL_UNAVAILABLE", 503);
    const user = db
      .prepare("SELECT id FROM users WHERE email=?")
      .get(address) as { id: string } | undefined;
    if (!user) return;
    const token = createAccountToken(db, user.id, purpose);
    try {
      await config.sendMail(
        address,
        "FinCheck — " +
          (purpose === "reset"
            ? "Password reset / Atur ulang kata sandi"
            : "Verify email / Verifikasi email"),
        `Open / Buka: ${new URL("/?accountAction=" + purpose + "&token=" + token, config.publicOrigin).href}\nExpires in 30 minutes / Berlaku 30 menit. Ignore if not requested / Abaikan jika bukan permintaanmu.`,
      );
    } catch {
      db.prepare("DELETE FROM account_tokens WHERE token_hash=?").run(
        hash(token),
      );
      throw new DomainError("MAIL_UNAVAILABLE", 503);
    }
  }
  for (const [route, purpose] of [
    ["forgot-password", "reset"],
    ["request-verification", "verify"],
  ] as const)
    app.post("/api/auth/" + route, async (req, res) => {
      const input = z.object({ email }).strict().parse(req.body);
      if (!config.sendMail || !config.publicOrigin)
        throw new DomainError("MAIL_UNAVAILABLE", 503);
      // Mail latency/outages must not make the public response reveal account existence.
      // This bounded in-process task is not a durable production mail queue.
      const requestId = res.get("X-Request-Id");
      setImmediate(
        () =>
          void issue(input.email, purpose).catch(() =>
            console.warn(
              JSON.stringify({
                event: "account_mail_failure",
                purpose,
                requestId,
              }),
            ),
          ),
      );
      res.json({ accepted: true });
    });
  const token = z.string().regex(/^[a-f0-9]{64}$/);
  app.post("/api/auth/reset-password", async (req, res) => {
    const input = z
      .object({ token, password: z.string().min(10).max(128) })
      .strict()
      .parse(req.body);
    const salt = randomBytes(16).toString("hex"),
      key = (await scrypt(input.password, salt, 64)) as Buffer;
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db
        .prepare(
          "SELECT user_id FROM account_tokens WHERE token_hash=? AND purpose='reset' AND expires>?",
        )
        .get(hash(input.token), Date.now()) as { user_id: string } | undefined;
      if (!row) throw new DomainError("INVALID_ACCOUNT_TOKEN", 400);
      db.prepare("UPDATE users SET password=? WHERE id=?").run(
        salt + ":" + key.toString("hex"),
        row.user_id,
      );
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(row.user_id);
      db.prepare("DELETE FROM account_tokens WHERE user_id=?").run(row.user_id);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    res.json({ reset: true });
  });
  app.post("/api/auth/verify-email", (req, res) => {
    const input = z.object({ token }).strict().parse(req.body);
    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db
        .prepare(
          "SELECT user_id FROM account_tokens WHERE token_hash=? AND purpose='verify' AND expires>?",
        )
        .get(hash(input.token), Date.now()) as { user_id: string } | undefined;
      if (!row) throw new DomainError("INVALID_ACCOUNT_TOKEN", 400);
      db.prepare(
        "INSERT INTO account_security VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET verified_at=excluded.verified_at",
      ).run(row.user_id, new Date().toISOString());
      db.prepare("DELETE FROM account_tokens WHERE token_hash=?").run(
        hash(input.token),
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    res.json({ verified: true });
  });
  return {
    issue,
    verified: (userId: string) =>
      !!db
        .prepare(
          "SELECT verified_at FROM account_security WHERE user_id=? AND verified_at IS NOT NULL",
        )
        .get(userId),
  };
}
