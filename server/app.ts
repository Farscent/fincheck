import { installRecovery, type MailConfig } from "./account-recovery.ts";
import express, { type Request } from "express";
import { API_VERSION } from "../shared/api-version.ts";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import {
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { AppDatabase } from "./database.ts";
import {
  allocate,
  explain,
  financialText,
  spendingRoom,
  MAX_MONEY,
  type Snapshot,
  type Allocation,
} from "../shared/finance.ts";
import { answerCopilot } from "./copilot/answer.ts";
import type { retrieveEducation } from "./copilot/knowledge.ts";
import { copilotRequest } from "./copilot/intent.ts";
import type { AssistantContext } from "./copilot/financial-query.ts";
import { financialInsights } from "./insights.ts";
import { DomainError } from "./domain.ts";
import {
  recordFinancialCommand,
  assertLedger,
  applyDeltas,
  vector,
  transactions,
} from "./ledger.ts";
import { productAnswer, suggestionReply } from "./product-help.ts";

import {
  allocationAmounts,
  allocationDeltas,
  allocationWarnings,
  currentAllocation,
  expenseFunding,
  fundingCategory,
  incomeRecommendation,
  simulateIncome,
  simulatePurchase,
} from "./autonomy.ts";
import { ensureReservations, payment, planContext } from "./obligations.ts";
import { today, validDate } from "../shared/dates.ts";
import { installEducation, learningContext } from "./education.ts";
import { installV2 } from "./v2.ts";
import { installAccounts } from "./accounts.ts";
import { resolveAccount } from "./account-store.ts";
import { lessons } from "../shared/lessons.ts";
import { normalizeLocale } from "../shared/locale.ts";
import {
  errorMessage,
  legacyErrors,
  type ErrorCode,
} from "../shared/errors.ts";

const scrypt = promisify(scryptCallback);
const amount = z.number().int().min(0).max(MAX_MONEY);
const positive = amount.refine((n) => n > 0, "Nominal harus lebih dari nol.");
const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(60),
    incomeType: z.enum(["irregular", "monthly"]),
    monthlyEssentials: amount,
    emergencyMonths: z.number().int().min(1).max(12),
    horizonDays: z.number().int().min(1).max(365),
  })
  .strict();
const id = z.string().uuid();
export type State = Snapshot & {
  onboarded: boolean;
  revision: number;
  completedLessons: string[];
  guideFinished?: boolean;
};
type SessionRequest = Request & { userId?: string };
type Config = MailConfig & {
  supabaseAuth?: ReturnType<typeof import("./supabase-auth.ts").supabaseAuth>;
  trustProxy?: boolean;
  secureCookie?: boolean;
  registrationDisabled?: boolean;
  demo?: boolean;
  startDemo?: express.RequestHandler;
  limits?: ReturnType<typeof createRequestLimits>;
  mutationLimit?: express.RequestHandler;
  knowledgeSearch?: typeof retrieveEducation;
};

export function createRequestLimits(assistantKey?: (req: Request) => string) {
  return {
    auth: rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 30,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: { code: "RATE_LIMITED" } },
    }),
    assistant: rateLimit({
      windowMs: 60_000,
      limit: 10,
      ...(assistantKey ? { keyGenerator: assistantKey } : {}),
      message: { error: { code: "RATE_LIMITED" } },
    }),
  };
}

export function readCookie(req: Request, name: string) {
  return req.headers.cookie
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + "="))
    ?.slice(name.length + 1);
}
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function empty(name: string): State {
  return {
    profile: {
      name,
      incomeType: "irregular",
      monthlyEssentials: 0,
      emergencyMonths: 3,
      horizonDays: 30,
    },
    balances: { essentials: 0, emergency: 0, flexible: 0 },
    goals: [],
    completedLessons: [],
    onboarded: false,
    revision: 0,
  };
}
export function createApp(db: AppDatabase, config: Config = {}) {
  const app = express();
  if (config.trustProxy) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.disable("etag");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: config.secureCookie ? [] : null,
        },
      },
    }),
  );
  app.use("/api", (_req, res, next) => {
    res.set("X-FinCheck-API-Version", API_VERSION);
    res.set("Cache-Control", "no-store");
    const locale = normalizeLocale(
      _req.get("x-fincheck-locale") ?? _req.get("accept-language"),
    );
    res.locals.locale = locale;
    res.set("Content-Language", locale);
    res.set("X-Request-Id", randomUUID());
    const original = res.json.bind(res);
    res.json = ((body: unknown) => {
      if (body && typeof body === "object" && "success" in body)
        return original(body);
      if (res.statusCode >= 400) {
        const value = body as {
          error?: string | { code?: string; details?: unknown };
        };
        const fallback: Record<number, ErrorCode> = {
          400: "VALIDATION_ERROR",
          401: "UNAUTHORIZED",
          403: "FORBIDDEN_ORIGIN",
          404: "NOT_FOUND",
          413: "PAYLOAD_TOO_LARGE",
          415: "JSON_REQUIRED",
          429: "RATE_LIMITED",
          502: "BACKEND_UNAVAILABLE",
        };
        const code =
          typeof value?.error === "object" && value.error?.code
            ? value.error.code
            : typeof value?.error === "string" && legacyErrors[value.error]
              ? legacyErrors[value.error]
              : (fallback[res.statusCode] ?? "INTERNAL_SERVER_ERROR");
        return original({
          success: false,
          error: {
            code,
            message: errorMessage(code, locale),
            requestId: res.get("X-Request-Id"),
            ...(typeof value?.error === "object" && value.error.details
              ? { details: value.error.details }
              : {}),
          },
        });
      }
      return original({ success: true, data: body });
    }) as typeof res.json;
    next();
  });
  const metrics = { requests: 0, errors: 0, totalLatencyMs: 0 };
  const assistantContext = new Map<
    string,
    { query: AssistantContext; expires: number }
  >();
  app.use("/api", (_req, res, next) => {
    const start = performance.now();
    res.once("finish", () => {
      const duration = Math.round(performance.now() - start);
      metrics.requests++;
      metrics.totalLatencyMs += duration;
      if (res.statusCode >= 400) metrics.errors++;
      if (res.statusCode >= 500)
        console.warn(
          JSON.stringify({
            event: "api_error",
            requestId: res.get("X-Request-Id"),
            status: res.statusCode,
            latencyMs: duration,
          }),
        );
    });
    next();
  });
  app.get("/api/health", (_req, res) => {
    db.prepare("SELECT 1").get();
    res.json({
      application: "fincheck",
      status: "ok",
      database: "ok",
      knowledge: config.knowledgeSearch ? "hybrid" : "keyword",
      apiVersion: API_VERSION,
    });
  });
  app.get("/api/availability", (_req, res) => {
    res.json({
      registration: !config.registrationDisabled,
      demo: !!config.startDemo,
    });
  });
  app.use("/api", (req, res, next) => {
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      const origin = req.get("origin");
      if (
        req.get("sec-fetch-site") === "cross-site" ||
        (origin && origin !== `${req.protocol}://${req.get("host")}`)
      ) {
        res.status(403).json({ error: "Permintaan dari situs lain ditolak." });
        return;
      }
      if (!req.is("application/json")) {
        res.status(415).json({ error: "Gunakan JSON." });
        return;
      }
    }
    next();
  });
  app.use(express.json({ limit: "24kb" }));
  const { auth: authLimit, assistant: assistantLimit } =
    config.limits ?? createRequestLimits();
  if (config.mutationLimit) app.use("/api", config.mutationLimit);
  app.use("/api/auth", authLimit);
  if (config.demo) {
    app.use("/api/auth", (req, res, next) => {
      if (req.path === "/logout") next();
      else res.status(403).json({ error: { code: "FEATURE_RETIRED" } });
    });
  }
  if (config.startDemo) {
    app.post("/api/demo/start", authLimit, config.startDemo);
  }
  const provider = config.supabaseAuth;
  const recovery = provider ? undefined : installRecovery(app, db, config);
  provider?.installRecovery(app, db);
  function load(userId: string): State {
    const row = db
      .prepare("SELECT state FROM accounts WHERE user_id=?")
      .get(userId) as { state: string };
    return JSON.parse(row.state);
  }
  function save(userId: string, state: State) {
    state.revision++;
    db.prepare("UPDATE accounts SET state=? WHERE user_id=?").run(
      JSON.stringify(state),
      userId,
    );
  }
  function session(req: Request) {
    const cookie = readCookie(
      req,
      config.demo ? "fincheck_demo" : "ruang_session",
    );
    return cookie ? hash(cookie) : "";
  }
  function setSession(
    res: express.Response,
    userId: string,
    token = randomBytes(32).toString("hex"),
    maxAge = 7 * 86400000,
  ) {
    db.prepare("DELETE FROM sessions WHERE expires < ?").run(Date.now());
    db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
      hash(token),
      userId,
      Date.now() + maxAge,
    );
    res.cookie("ruang_session", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: !!config.secureCookie,
      maxAge,
      path: "/",
    });
  }
  const credentials = z.object({
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((s) => s.toLowerCase()),
    password: z.string().min(10).max(128),
  });
  function provision(
    userId: string,
    input: { email: string; name: string; locale?: string },
    password: string,
  ) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (db.prepare("SELECT id FROM users WHERE email=?").get(input.email))
        throw new HttpError(
          409,
          "Email sudah terdaftar. Masuk atau gunakan email lain.",
        );
      db.prepare("INSERT INTO users VALUES (?,?,?,?,?)").run(
        userId,
        input.email,
        password,
        input.name,
        new Date().toISOString(),
      );
      db.prepare("INSERT INTO accounts VALUES (?,?)").run(
        userId,
        JSON.stringify(empty(input.name)),
      );
      db.prepare("INSERT INTO preferences (user_id,locale) VALUES (?,?)").run(
        userId,
        input.locale ?? "id-ID",
      );
      db.prepare("INSERT INTO ledger_origins VALUES (?,?,0)").run(
        userId,
        today(),
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  async function hosted(
    input: z.infer<typeof credentials> & { name?: string; locale?: string },
    res: express.Response,
  ) {
    const grant = await provider!.authenticate(input);
    if (!grant) {
      res.status(201).json({ ok: true, requiresVerification: true });
      return;
    }
    const { user } = grant;
    // Never attach a provider account to a legacy ledger by matching email.
    const id = `supabase:${user.id}`;
    if (!db.prepare("SELECT id FROM users WHERE id=?").get(id)) {
      if (config.registrationDisabled)
        throw new DomainError("REGISTRATION_CLOSED", 403);
      provision(id, { email: user.email, ...user.user_metadata }, "!supabase");
    }
    setSession(res, id, grant.access_token, grant.expires_in * 1000);
    res.status(input.name ? 201 : 200).json({ ok: true });
  }
  app.post("/api/auth/register", async (req, res) => {
    if (config.registrationDisabled) {
      res.status(403).json({ error: { code: "REGISTRATION_CLOSED" } });
      return;
    }
    const input = credentials
      .extend({
        name: z.string().trim().min(1).max(60),
        locale: z.enum(["id-ID", "en-US"]).optional(),
      })
      .parse(req.body);
    if (provider) return hosted(input, res);
    const salt = randomBytes(16).toString("hex");
    const key = (await scrypt(input.password, salt, 64)) as Buffer;
    const userId = randomUUID();
    provision(userId, input, `${salt}:${key.toString("hex")}`);
    if (config.requireEmailVerification && recovery) {
      await recovery.issue(input.email, "verify");
      res.status(201).json({ ok: true, requiresVerification: true });
      return;
    }
    setSession(res, userId);
    res.status(201).json({ ok: true });
  });
  app.post("/api/auth/login", async (req, res) => {
    const input = credentials.parse(req.body);
    if (provider) return hosted(input, res);
    const user = db
      .prepare("SELECT id,password FROM users WHERE email=?")
      .get(input.email) as { id: string; password: string } | undefined;
    const [salt, expected] = (
      user?.password ?? `${"0".repeat(32)}:${"0".repeat(128)}`
    ).split(":");
    const actual = (await scrypt(input.password, salt, 64)) as Buffer;
    if (
      !user ||
      !expected ||
      !timingSafeEqual(actual, Buffer.from(expected, "hex"))
    )
      throw new HttpError(401, "Email atau kata sandi tidak cocok.");
    if (config.requireEmailVerification && !recovery?.verified(user.id))
      throw new DomainError("EMAIL_NOT_VERIFIED", 403);
    setSession(res, user.id);
    res.json({ ok: true });
  });
  app.use("/api", async (req: SessionRequest, res, next) => {
    const cookie = readCookie(req, "ruang_session");
    if (provider && !cookie) throw new DomainError("UNAUTHORIZED", 401);
    // Validate before acquiring the private ledger lock. Only a token also
    // issued through this app (hash below) may access its mapped ledger.
    const subject =
      provider && req.path !== "/auth/logout"
        ? await provider.verifySession(cookie!)
        : undefined;
    const row = db
      .prepare("SELECT user_id FROM sessions WHERE token=? AND expires>?")
      .get(session(req), Date.now()) as { user_id: string } | undefined;
    if (
      !row ||
      res.locals.expiredDemo ||
      !!provider !== row.user_id.startsWith("supabase:") ||
      (subject && row.user_id !== subject)
    ) {
      res.status(401).json({ error: "Silakan masuk untuk melanjutkan." });
      return;
    }
    if (
      config.requireEmailVerification &&
      recovery &&
      !recovery.verified(row.user_id)
    ) {
      res.status(403).json({ error: { code: "EMAIL_NOT_VERIFIED" } });
      return;
    }
    req.userId = row.user_id;
    next();
  });
  app.post("/api/auth/logout", async (req, res) => {
    assistantContext.delete(session(req));
    db.prepare("DELETE FROM sessions WHERE token=?").run(session(req));
    if (provider)
      await provider
        .logout(readCookie(req, "ruang_session")!)
        .catch(() => console.warn("Supabase sign-out unavailable"));
    res.clearCookie(config.demo ? "fincheck_demo" : "ruang_session", {
      path: "/",
      httpOnly: true,
      sameSite: "strict",
      secure: !!config.secureCookie,
    });
    res.json({ ok: true });
  });
  function events(userId: string) {
    return (
      db
        .prepare(
          "SELECT id,kind,payload,created_at FROM events WHERE user_id=? ORDER BY rowid DESC LIMIT 200",
        )
        .all(userId) as {
        id: string;
        kind: string;
        payload: string;
        created_at: string;
      }[]
    ).map((row) => ({ ...row, payload: JSON.parse(row.payload) }));
  }
  app.get("/api/state", (req: SessionRequest, res) => {
    const current = load(req.userId!);
    const receipt = transactions(db, req.userId!)
      .filter((row) => row.kind === "income" && !row.voided)
      .at(-1);
    const essentialFundingShortfall = current.onboarded
      ? planContext(db, req.userId!, current, 0, current.profile.horizonDays)
          .plan.shortfall
      : 0;
    res.json({
      ...current,
      demo: !!config.demo,
      registrationOpen: !config.registrationDisabled,
      latestGoalPace: receipt?.plan
        ? {
            days: receipt.plan.days,
            amounts: Object.fromEntries(
              Object.entries(receipt.deltas).filter(([key]) =>
                key.startsWith("goal:"),
              ),
            ),
          }
        : null,
      essentialFundingShortfall,
      safeToSpend: spendingRoom(
        current.balances.flexible,
        essentialFundingShortfall,
        current.uncovered,
      ),
      events: events(req.userId!),
      accountId: req.userId!,
      locale:
        (
          db
            .prepare("SELECT locale FROM preferences WHERE user_id=?")
            .get(req.userId!) as { locale: string } | undefined
        )?.locale ?? "id-ID",
    });
  });
  app.get("/api/insights", (req: SessionRequest, res) => {
    const user = req.userId!;
    res.json(financialInsights(db, user, load(user)));
  });
  app.post("/api/preferences", (req: SessionRequest, res) => {
    const input = z
      .object({ locale: z.enum(["id-ID", "en-US"]) })
      .strict()
      .parse(req.body);
    db.prepare(
      "INSERT INTO preferences(user_id,locale) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET locale=excluded.locale",
    ).run(req.userId!, input.locale);
    res.json(input);
  });
  app.post("/api/guide", (req: SessionRequest, res) => {
    z.object({ finished: z.literal(true) })
      .strict()
      .parse(req.body);
    db.prepare(
      db.dialect === "postgres"
        ? "UPDATE accounts SET state=jsonb_set(state::jsonb,'{guideFinished}','true'::jsonb)::text WHERE user_id=?"
        : "UPDATE accounts SET state=json_set(state,'$.guideFinished',json('true')) WHERE user_id=?",
    ).run(req.userId!);
    res.json({ finished: true });
  });
  app.get("/api/export", (req: SessionRequest, res) => {
    const all = db
      .prepare(
        "SELECT id,kind,payload,created_at FROM events WHERE user_id=? ORDER BY rowid",
      )
      .all(req.userId!)
      .map((row) => ({ ...row, payload: JSON.parse(row.payload as string) }));
    res
      .set("Content-Disposition", 'attachment; filename="fincheck-data.json"')
      .json({
        exportedAt: new Date().toISOString(),
        state: load(req.userId!),
        preferences: {
          locale:
            (
              db
                .prepare("SELECT locale FROM preferences WHERE user_id=?")
                .get(req.userId!) as { locale: string } | undefined
            )?.locale ?? "id-ID",
        },
        events: all,
        transactions: db
          .prepare("SELECT * FROM transactions WHERE user_id=?")
          .all(req.userId!),
        transactionRevisions: db
          .prepare("SELECT * FROM transaction_revisions WHERE user_id=?")
          .all(req.userId!),
        bills: db
          .prepare("SELECT * FROM bills WHERE user_id=?")
          .all(req.userId!),
        reservations: db
          .prepare("SELECT * FROM bill_reservations WHERE user_id=?")
          .all(req.userId!),
        planningPreferences:
          db
            .prepare("SELECT * FROM planning_preferences WHERE user_id=?")
            .get(req.userId!) ?? null,
        planningWindow:
          db
            .prepare("SELECT * FROM planning_windows WHERE user_id=?")
            .get(req.userId!) ?? null,
        learning: db
          .prepare("SELECT * FROM learning_results WHERE user_id=?")
          .all(req.userId!),
        moneyAccounts: db
          .prepare("SELECT * FROM money_accounts WHERE user_id=?")
          .all(req.userId!),
        accountTransfers: db
          .prepare("SELECT * FROM account_transfers WHERE user_id=?")
          .all(req.userId!),
        categoryLimits: db
          .prepare("SELECT * FROM category_limits WHERE user_id=?")
          .all(req.userId!),
      });
  });
  function command(
    req: SessionRequest,
    kind: string,
    commandId: string,
    mutate: (state: State) => unknown,
  ) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = db
        .prepare(
          "SELECT kind,payload FROM events WHERE user_id=? AND command_id=?",
        )
        .get(req.userId!, commandId) as
        { kind: string; payload: string } | undefined;
      const requestHash = hash(JSON.stringify(req.body));
      if (existing) {
        const fingerprint = db
          .prepare(
            "SELECT hash FROM command_fingerprints WHERE user_id=? AND command_id=?",
          )
          .get(req.userId!, commandId) as { hash: string } | undefined;
        if (fingerprint && fingerprint.hash !== requestHash)
          throw new HttpError(409, "ID permintaan sudah digunakan.");
        if (existing.kind !== kind)
          throw new HttpError(409, "ID permintaan sudah digunakan.");
        db.exec("COMMIT");
        return { duplicate: true, payload: JSON.parse(existing.payload) };
      }
      const state = load(req.userId!);
      assertLedger(db, req.userId!, state);
      const before = structuredClone(state);
      const payload = mutate(state);
      ensureReservations(db, req.userId!, state);
      const eventId = randomUUID(),
        at = new Date().toISOString();
      recordFinancialCommand(
        db,
        req.userId!,
        eventId,
        kind,
        payload,
        before,
        state,
        req.body,
        at,
      );
      assertLedger(db, req.userId!, state);
      save(req.userId!, state);
      db.prepare(
        "INSERT INTO events(id,user_id,kind,payload,created_at,command_id) VALUES (?,?,?,?,?,?)",
      ).run(eventId, req.userId!, kind, JSON.stringify(payload), at, commandId);
      db.prepare("INSERT INTO command_fingerprints VALUES (?,?,?)").run(
        req.userId!,
        commandId,
        requestHash,
      );
      db.exec("COMMIT");
      return { duplicate: false, payload };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  app.post("/api/profile", (req: SessionRequest, res) => {
    const input = z
      .object({
        profile: profileSchema,
        initialEmergency: amount.optional(),
        initialFunds: amount.optional(),
        revision: z.number().int().min(0),
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "profile", input.commandId, (state) => {
        if (state.revision !== input.revision)
          throw new HttpError(
            409,
            "Data berubah. Muat ulang sebelum menyimpan.",
          );
        if (
          state.onboarded &&
          (input.initialEmergency !== undefined ||
            input.initialFunds !== undefined)
        )
          throw new HttpError(400, "Saldo awal hanya dapat diisi saat mulai.");
        state.profile = input.profile;
        if (!state.onboarded) {
          if (input.initialEmergency)
            applyDeltas(state, { emergency: input.initialEmergency });
          if (input.initialFunds)
            applyDeltas(state, { unallocated: input.initialFunds });
        }
        state.onboarded = true;
        return { profile: input.profile };
      }),
    );
  });
  const incomeSchema = z
    .object({
      amount: positive,
      days: z.number().int().min(1).max(365),
      source: z.string().trim().max(160),
      transactionDate: z
        .string()
        .refine((v) => validDate(v) && v <= today())
        .optional(),
      category: z
        .enum(["income", "salary", "freelance", "business", "gift", "other"])
        .optional(),
    })
    .strict();
  app.post("/api/income/preview", (req: SessionRequest, res) => {
    const input = incomeSchema.parse(req.body);
    const state = load(req.userId!);
    if (!state.onboarded)
      throw new HttpError(400, "Lengkapi profil terlebih dahulu.");
    const { plan, context } = incomeRecommendation(
      db,
      req.userId!,
      state,
      input.amount,
      input.days,
      input.transactionDate ?? today(),
    );
    res.json({
      context,
      plan,
      explanation: explain(plan, res.locals.locale),
      revision: state.revision,
    });
  });
  app.post("/api/income/confirm", (req: SessionRequest, res) => {
    const input = incomeSchema
      .extend({
        revision: z.number().int().min(0),
        commandId: id,
        allocations: allocationAmounts.optional(),
        acknowledge: z.boolean().optional(),
        accountId: id.optional(),
      })
      .parse(req.body);
    res.json(
      command(req, "income", input.commandId, (state) => {
        const accountId = resolveAccount(
          db,
          req.userId!,
          input.accountId,
          "income",
        );
        if (!state.onboarded)
          throw new HttpError(400, "Lengkapi profil terlebih dahulu.");
        if (state.revision !== input.revision)
          throw new HttpError(
            409,
            "Saldo berubah. Buat pratinjau baru sebelum konfirmasi.",
          );
        const {
          plan: recommended,
          context,
          covered,
        } = incomeRecommendation(
          db,
          req.userId!,
          state,
          input.amount,
          input.days,
          input.transactionDate ?? today(),
        );
        const budget = input.amount - covered;
        const chosen = input.allocations;
        const deltas = allocationDeltas(
          state,
          chosen ?? {
            essentials: recommended.essentials,
            emergency: recommended.emergency,
            flexible: recommended.flexible,
            ...Object.fromEntries(
              recommended.goals.map((g) => [`goal:${g.id}`, g.amount]),
            ),
          },
          budget,
          true,
        );
        if (
          chosen &&
          (deltas.essentials ?? 0) < recommended.essentials &&
          !input.acknowledge
        )
          throw new DomainError("ACKNOWLEDGE_PLAN", 409);
        const plan: Allocation = {
          ...recommended,
          essentials: deltas.essentials ?? 0,
          emergency: deltas.emergency ?? 0,
          flexible: deltas.flexible ?? 0,
          ...(deltas.unallocated ? { unallocated: deltas.unallocated } : {}),
          ...(covered ? { covered } : {}),
          total: input.amount,
          shortfall: Math.max(
            0,
            recommended.essentialNeed - (deltas.essentials ?? 0),
          ),
          goals: chosen
            ? recommended.goals.map((g) => ({
                ...g,
                amount: deltas[`goal:${g.id}`] ?? 0,
              }))
            : recommended.goals,
        };
        applyDeltas(state, { ...deltas, uncovered: covered });
        if ((input.transactionDate ?? today()) === today())
          db.prepare(
            "INSERT INTO planning_windows VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET start_date=excluded.start_date,end_date=excluded.end_date,days=excluded.days",
          ).run(req.userId!, context.start, context.end, input.days);
        return {
          source: input.source,
          amount: input.amount,
          plan,
          recommendation: recommended,
          context,
          accountId,
          snapshotRevision: state.revision + 1,
        };
      }),
    );
  });
  app.post("/api/simulations", (req: SessionRequest, res) => {
    const input = z
      .object({
        amount: amount,
        days: z.number().int().min(1).max(365),
        monthlyEssentials: amount.optional(),
      })
      .strict()
      .parse(req.body);
    const state = load(req.userId!);
    const { plan } = simulateIncome(db, req.userId!, state, input);
    res.json({
      plan,
      explanation: explain(plan, res.locals.locale),
      readOnly: true,
    });
  });
  app.post("/api/simulations/purchase", (req: SessionRequest, res) => {
    const input = z.object({ amount: positive }).strict().parse(req.body);
    const userId = req.userId!;
    res.json({
      ...simulatePurchase(db, userId, load(userId), input.amount),
      readOnly: true,
      asOf: today(),
    });
  });
  app.post(
    ["/api/entries/interpret", "/api/entries/interpret-batch"],
    (_req, res) => res.status(410).json({ error: { code: "FEATURE_RETIRED" } }),
  );
  const goalDeadline = z.string().refine((v) => v === "" || validDate(v));
  app.post("/api/goals/update", (req: SessionRequest, res) => {
    const input = z
      .object({
        id,
        name: z.string().trim().min(1).max(80),
        target: positive,
        deadline: goalDeadline,
        description: z.string().trim().max(240).optional(),
        allowBelowSaved: z.boolean().optional(),
        priority: z.number().int().min(1).max(3),
        revision: z.number().int().min(0),
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "goal-update", input.commandId, (state) => {
        if (state.revision !== input.revision)
          throw new HttpError(
            409,
            "Data berubah. Muat ulang sebelum menyimpan.",
          );
        const goal = state.goals.find((g) => g.id === input.id);
        if (!goal || goal.status === "deleted")
          throw new HttpError(404, "Tujuan tidak ditemukan.");
        if (input.target < goal.saved && !input.allowBelowSaved) {
          throw new HttpError(
            400,
            "Target tidak boleh lebih kecil dari dana yang sudah terkumpul.",
          );
        }
        Object.assign(goal, {
          name: input.name,
          target: input.target,
          deadline: input.deadline,
          priority: input.priority,
          description: input.description ?? goal.description,
        });
        return goal;
      }),
    );
  });
  app.post("/api/goals", (req: SessionRequest, res) => {
    const input = z
      .object({
        name: z.string().trim().min(1).max(80),
        target: positive,
        deadline: goalDeadline.refine((v) => !v || v >= today()),
        description: z.string().trim().max(240).optional(),
        revision: z.number().int().min(0).optional(),
        priority: z.number().int().min(1).max(3),
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.status(201).json(
      command(req, "goal", input.commandId, (state) => {
        if (input.revision !== undefined && input.revision !== state.revision)
          throw new DomainError("STALE_STATE", 409);
        if (state.goals.filter((g) => g.status !== "deleted").length >= 30)
          throw new HttpError(400, "Maksimal 30 tujuan.");
        const goal = {
          id: randomUUID(),
          name: input.name,
          target: input.target,
          saved: 0,
          deadline: input.deadline,
          priority: input.priority,
          ...(input.description === undefined
            ? {}
            : { description: input.description }),
        };
        state.goals.push(goal);
        return goal;
      }),
    );
  });
  const revision = z.number().int().min(0);
  function assertRevision(state: State, expected: number) {
    if (state.revision !== expected) throw new DomainError("STALE_STATE", 409);
  }
  app.get("/api/allocations", (req: SessionRequest, res) => {
    const state = load(req.userId!);
    res.json({
      ...currentAllocation(db, req.userId!, state),
      revision: state.revision,
    });
  });
  app.post("/api/allocations", (req: SessionRequest, res) => {
    const input = z
      .object({
        amounts: allocationAmounts,
        revision,
        commandId: id,
        acknowledge: z.boolean(),
        cover: amount.optional(),
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "allocation", input.commandId, (state) => {
        assertRevision(state, input.revision);
        const before = structuredClone(state);
        applyDeltas(state, allocationDeltas(state, input.amounts, 0, false));
        const cover = input.cover ?? 0;
        if (
          cover > (state.uncovered ?? 0) ||
          cover > (state.balances.unallocated ?? 0)
        )
          throw new DomainError("ALLOCATION_EXCEEDS_FUNDS", 409);
        if (cover)
          applyDeltas(state, { unallocated: -cover, uncovered: cover });
        ensureReservations(db, req.userId!, state);
        const warnings = allocationWarnings(db, req.userId!, before, state);
        if (
          !input.acknowledge &&
          (warnings.essentials || warnings.emergency || warnings.goals.length)
        )
          throw new DomainError("ACKNOWLEDGE_PLAN", 409);
        return { current: vector(state), warnings };
      }),
    );
  });
  app.post("/api/goals/status", (req: SessionRequest, res) => {
    const input = z
      .object({
        id,
        status: z.enum(["active", "completed", "archived", "deleted"]),
        revision,
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "goal-status", input.commandId, (state) => {
        assertRevision(state, input.revision);
        const goal = state.goals.find(
          (g) => g.id === input.id && g.status !== "deleted",
        );
        if (!goal) throw new DomainError("GOAL_NOT_FOUND", 404);
        const released = input.status === "deleted" ? goal.saved : 0;
        if (released)
          applyDeltas(state, {
            [`goal:${goal.id}`]: -released,
            unallocated: released,
          });
        goal.status = input.status;
        return { goal, released };
      }),
    );
  });
  app.post("/api/goals/funds", (req: SessionRequest, res) => {
    const input = z
      .object({
        id,
        amount: positive,
        direction: z.enum(["add", "release"]),
        revision,
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "goal-funds", input.commandId, (state) => {
        assertRevision(state, input.revision);
        const goal = state.goals.find(
          (g) =>
            g.id === input.id &&
            g.status !== "deleted" &&
            g.status !== "archived",
        );
        if (!goal) throw new DomainError("GOAL_NOT_FOUND", 404);
        const delta = input.direction === "add" ? input.amount : -input.amount;
        if (
          delta >
            Math.max(
              0,
              (state.balances.unallocated ?? 0) - (state.uncovered ?? 0),
            ) ||
          -delta > goal.saved
        )
          throw new DomainError("ALLOCATION_EXCEEDS_FUNDS", 409);
        applyDeltas(state, { [`goal:${goal.id}`]: delta, unallocated: -delta });
        return { goal };
      }),
    );
  });
  const expenseQuote = z
    .object({
      envelope: fundingCategory,
      goalId: id.optional(),
      amount: positive,
    })
    .strict();
  app.post("/api/expenses/preview", (req: SessionRequest, res) => {
    const input = expenseQuote.parse(req.body),
      state = load(req.userId!);
    res.json({
      ...expenseFunding(
        db,
        req.userId!,
        state,
        input.envelope === "goal" ? `goal:${input.goalId}` : input.envelope,
        input.amount,
      ),
      revision: state.revision,
    });
  });
  app.post("/api/movements", (req: SessionRequest, res) => {
    const input = z
      .object({
        envelope: fundingCategory,
        goalId: id.optional(),
        amount: positive,
        note: z.string().trim().max(160),
        transactionDate: z
          .string()
          .refine((v) => validDate(v) && v <= today())
          .optional(),
        category: z
          .enum([
            "essentials",
            "emergency",
            "goal",
            "flexible",
            "rent",
            "food",
            "transport",
            "utilities",
            "education",
            "debt",
            "family",
            "subscription",
            "medical",
            "entertainment",
            "shopping",
            "other",
          ])
          .optional(),
        billInstanceId: z.string().max(80).optional(),
        accountId: id.optional(),
        revision: revision.optional(),
        adaptive: z.boolean().optional(),
        approveProtected: z.boolean().optional(),
        acceptUncovered: z.boolean().optional(),
        commandId: id,
      })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "movement", input.commandId, (state) => {
        const accountId = resolveAccount(
          db,
          req.userId!,
          input.accountId,
          "expense",
        );
        if (input.adaptive && !input.billInstanceId) {
          assertRevision(state, input.revision ?? -1);
          if (
            (input.envelope === "emergency" || input.envelope === "goal") &&
            !input.approveProtected
          )
            throw new DomainError("APPROVE_PROTECTED", 409);
          const funding =
            input.envelope === "goal" ? `goal:${input.goalId}` : input.envelope;
          const result = expenseFunding(
            db,
            req.userId!,
            state,
            funding,
            input.amount,
          );
          if (result.uncovered && !input.acceptUncovered)
            throw new DomainError("ACCEPT_UNCOVERED", 409);
          applyDeltas(state, result.deltas);
          return { ...input, funding, accountId };
        }
        let reservationUsed = 0;
        if (input.billInstanceId) {
          if (input.envelope !== "essentials")
            throw new DomainError("VALIDATION_ERROR");
          const original = payment(
            db,
            req.userId!,
            input.billInstanceId,
            input.amount,
          );
          reservationUsed = Math.min(original.reserved, input.amount);
        }
        if (input.envelope === "goal") {
          const goal = state.goals.find((g) => g.id === input.goalId);
          if (!goal || goal.status === "deleted" || goal.status === "archived")
            throw new HttpError(404, "Tujuan tidak ditemukan.");
          if (input.amount > goal.saved)
            throw new HttpError(400, "Nominal melebihi dana tujuan.");
          goal.saved -= input.amount;
        } else {
          if (input.amount > (state.balances[input.envelope] ?? 0))
            throw new HttpError(400, "Nominal melebihi saldo amplop.");
          applyDeltas(state, { [input.envelope]: -input.amount });
        }
        return input.billInstanceId
          ? { ...input, accountId, reservationUsed }
          : { ...input, accountId };
      }),
    );
  });
  app.post("/api/lessons", (req: SessionRequest, res) => {
    const input = z
      .object({ lessonId: z.string(), answer: z.number().int(), commandId: id })
      .strict()
      .parse(req.body);
    res.json(
      command(req, "lesson", input.commandId, (state) => {
        const lesson = lessons.find((l) => l.id === input.lessonId);
        if (!lesson) throw new HttpError(404, "Materi tidak ditemukan.");
        if (input.answer !== lesson.answer)
          throw new HttpError(
            400,
            "Belum tepat. Baca kembali materi dan coba lagi.",
          );
        if (!state.completedLessons.includes(lesson.id))
          state.completedLessons.push(lesson.id);
        return { lessonId: lesson.id };
      }),
    );
  });
  app.post("/api/copilot", assistantLimit, async (req: SessionRequest, res) => {
    const input = z
      .object({
        question: z.string().trim().min(1).max(1000),
        consent: z.boolean(),
        locale: z.enum(["id-ID", "en-US"]).optional(),
      })
      .strict()
      .parse(req.body);
    if (!input.consent) throw new DomainError("PERSONAL_CONTEXT_REQUIRED");
    const state = load(req.userId!);
    const recent = transactions(db, req.userId!)
      .filter((row) => row.kind === "income" && !row.voided)
      .at(-1);
    const plan = recent?.plan;
    const locale = normalizeLocale(input.locale ?? res.locals.locale);
    const guide = productAnswer(input.question, locale);
    if (guide) {
      res.json({
        mode: "local",
        answer: guide,
        noticeKey: "productHelpNotice",
      });
      return;
    }
    const learning = learningContext(db, req.userId!, state);
    const next = suggestionReply(
      input.question,
      locale,
      learning.suggestions[0],
      {
        hasHistory: learning.hasHistory,
        shortfall: learning.recentShortfall,
      },
    );
    if (next) {
      res.json({
        mode: "local",
        answer: next.answer,
        links: next.links,
        noticeKey: "suggestionNotice",
      });
      return;
    }
    res.json({
      mode: "local",
      plan,
      answer: plan ? explain(plan, locale) : financialText("startHere", locale),
      noticeKey: "localNotice",
      notice: financialText("localNotice", locale),
    });
  });
  app.post(
    "/api/copilot/answer",
    assistantLimit,
    async (req: SessionRequest, res) => {
      const userId = req.userId!;
      const input = copilotRequest.parse(req.body);
      const key = session(req);
      const now = Date.now();
      const prior = assistantContext.get(key);
      if (prior && prior.expires <= now) assistantContext.delete(key);
      res.json(
        await answerCopilot(input, {
          db,
          userId,
          load: () => load(userId),
          search: config.knowledgeSearch,
          previousQuery: prior && prior.expires > now ? prior.query : undefined,
          rememberQuery(query) {
            if (!query) {
              assistantContext.delete(key);
              return;
            }
            for (const [token, context] of assistantContext) {
              if (context.expires <= now) assistantContext.delete(token);
            }
            assistantContext.delete(key);
            const oldest = assistantContext.keys().next().value;
            if (assistantContext.size >= 1000 && oldest)
              assistantContext.delete(oldest);
            assistantContext.set(key, { query, expires: now + 15 * 60_000 });
          },
        }),
      );
    },
  );
  app.post("/api/copilot/reset", (req, res) => {
    assistantContext.delete(session(req));
    res.json({ ok: true });
  });
  installV2(app, db, { load, command });
  installAccounts(app, db, { load, command });
  installEducation(app, db, load);
  app.get("/api/ai/status", (_req, res) =>
    res.status(410).json({ error: { code: "FEATURE_RETIRED" } }),
  );
  app.use("/api", (_req, res) =>
    res.status(404).json({ error: "Endpoint tidak ditemukan." }),
  );
  app.use(
    (
      err: unknown,
      _req: Request,
      res: express.Response,
      _next: express.NextFunction,
    ) => {
      if (err instanceof DomainError) {
        res.status(err.status).json({ error: { code: err.code } });
        return;
      }
      if (err instanceof z.ZodError) {
        res.status(400).json({
          error: {
            code: "VALIDATION_ERROR",
            details: err.issues.map((issue) => ({
              field: issue.path.join("."),
              rule: issue.code,
            })),
          },
        });
        return;
      }
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      if (err instanceof SyntaxError) {
        res.status(400).json({ error: { code: "INVALID_REQUEST_JSON" } });
        return;
      }
      if ((err as { status?: number })?.status === 413) {
        res.status(413).json({ error: { code: "PAYLOAD_TOO_LARGE" } });
        return;
      }
      console.error("[FinCheck API]", {
        requestId: res.get("X-Request-Id"),
        method: _req.method,
        path: _req.path,
        error: err instanceof Error ? err.name : "UnknownError",
      });
      res.status(500).json({ error: { code: "INTERNAL_SERVER_ERROR" } });
    },
  );
  return app;
}
