import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Express, RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { addDays, period, today } from "../shared/dates.ts";
import {
  createApp,
  createRequestLimits,
  readCookie,
  type State,
} from "./app.ts";
import { openDb } from "./db.ts";
import { insertAccount, primaryAccountId } from "./account-store.ts";
import {
  applyDeltas,
  assertLedger,
  insertTransaction,
  sum,
  type Deltas,
} from "./ledger.ts";

const cookie = "fincheck_demo";
const lifetime = 2 * 60 * 60 * 1000;
const startInput = z.object({ locale: z.enum(["id-ID", "en-US"]) }).strict();
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function installDemo(
  app: Express,
  options: Pick<
    NonNullable<Parameters<typeof createApp>[1]>,
    "secureCookie" | "trustProxy" | "knowledgeSearch"
  >,
): { startDemo: RequestHandler; close: () => void } {
  const limits = createRequestLimits((req) =>
    hash(readCookie(req, cookie) ?? ""),
  );
  const mutationLimit = rateLimit({
    windowMs: lifetime,
    limit: 300,
    skip: (req) => req.method !== "POST" || req.path.startsWith("/copilot"),
    keyGenerator: (req) => hash(readCookie(req, cookie) ?? ""),
    message: { error: { code: "RATE_LIMITED" } },
  });
  const workspaces = new Map<
    string,
    {
      db: ReturnType<typeof openDb>;
      app: Express;
      expires: number;
      active: number;
      retired: boolean;
    }
  >();
  function remove(key: string) {
    const workspace = workspaces.get(key);
    if (!workspace) return;
    workspaces.delete(key);
    workspace.retired = true;
    if (!workspace.active) workspace.db.close();
  }
  const timer = setInterval(() => {
    for (const [key, workspace] of workspaces)
      if (workspace.expires <= Date.now()) remove(key);
  }, 60_000).unref();
  app.use((req, res, next) => {
    if (
      !req.path.startsWith("/api/") ||
      req.path === "/api/demo/start" ||
      req.path === "/api/health"
    )
      return next();
    const token = readCookie(req, cookie);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return next();
    const key = hash(token);
    const workspace = workspaces.get(key);
    if (!workspace || workspace.expires <= Date.now()) {
      remove(key);
      res.clearCookie(cookie, {
        httpOnly: true,
        sameSite: "strict",
        secure: !!options.secureCookie,
        path: "/",
      });
      res.locals.expiredDemo = true;
      return next();
    }
    if (req.path === "/api/auth/logout" && req.method === "POST") {
      res.once("finish", () => {
        if (res.statusCode === 200) remove(key);
      });
    }
    workspace.active++;
    res.once("close", () => {
      workspace.active--;
      if (workspace.retired && !workspace.active) workspace.db.close();
    });
    workspace.app(req, res, next);
  });
  return {
    startDemo(req, res) {
      const { locale } = startInput.parse(req.body);
      const previous = readCookie(req, cookie);
      const previousKey = previous ? hash(previous) : "";
      if (workspaces.size >= 48 && !workspaces.has(previousKey)) {
        res.status(503).json({ error: { code: "DEMO_BUSY" } });
        return;
      }
      const db = openDb(":memory:");
      const token = randomBytes(32).toString("hex");
      const expires = Date.now() + lifetime;
      try {
        const user = seedDemo(db, locale);
        const key = hash(token);
        db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(
          key,
          user,
          expires,
        );
        workspaces.set(key, {
          db,
          app: createApp(db, { ...options, demo: true, limits, mutationLimit }),
          expires,
          active: 0,
          retired: false,
        });
      } catch (error) {
        db.close();
        throw error;
      }
      remove(previousKey);
      res.clearCookie("ruang_session", {
        httpOnly: true,
        sameSite: "strict",
        secure: !!options.secureCookie,
        path: "/",
      });
      res.cookie(cookie, token, {
        httpOnly: true,
        sameSite: "strict",
        secure: !!options.secureCookie,
        maxAge: lifetime,
        path: "/",
      });
      res.status(201).json({ demo: true });
    },
    close() {
      clearInterval(timer);
      for (const key of workspaces.keys()) remove(key);
    },
  };
}

function seedDemo(db: ReturnType<typeof openDb>, locale: "id-ID" | "en-US") {
  const en = locale === "en-US";
  const userId = randomUUID();
  const goal = randomUUID();
  const now = new Date().toISOString();
  const date = today();
  const last = period(date.slice(0, 7)).previous;
  const first = period(last).previous;
  const state: State = {
    profile: {
      name: "Alex",
      incomeType: "monthly",
      monthlyEssentials: 2_800_000,
      emergencyMonths: 3,
      horizonDays: 30,
    },
    balances: { essentials: 0, emergency: 0, flexible: 0, unallocated: 0 },
    goals: [
      {
        id: goal,
        name: "Laptop",
        target: 8_000_000,
        saved: 0,
        priority: 1,
        deadline: addDays(date, 180),
      },
    ],
    onboarded: true,
    guideFinished: true,
    revision: 0,
    completedLessons: [],
  };
  db.prepare("INSERT INTO users VALUES (?,?,?,?,?)").run(
    userId,
    userId + "@example.invalid",
    "disabled",
    "Alex",
    now,
  );
  db.prepare("INSERT INTO preferences VALUES (?,?)").run(userId, locale);
  db.prepare("INSERT INTO ledger_origins VALUES (?,?,0)").run(
    userId,
    first + "-01",
  );
  // Sample accounts. The default cash account is created first and stays the primary one.
  const cash = primaryAccountId(db, userId);
  const debit = insertAccount(db, userId, {
    kind: "debit",
    name: en ? "Daily debit" : "Debit harian",
    institution: en ? "Sample Bank" : "Bank Contoh",
    last4: "4821",
    theme: "forest",
  });
  const savings = insertAccount(db, userId, {
    kind: "savings",
    name: en ? "Savings" : "Tabungan",
    institution: en ? "Sample Bank" : "Bank Contoh",
    theme: "sage",
  });
  const card = insertAccount(db, userId, {
    kind: "credit",
    name: en ? "Everyday card" : "Kartu harian",
    institution: en ? "Sample Bank" : "Bank Contoh",
    last4: "1204",
    theme: "ink",
    creditLimit: 5_000_000,
    statementDay: 20,
    dueDay: Number(addDays(date, 6).slice(8, 10)),
  });
  function transfer(day: string, from: string, to: string, amount: number) {
    db.prepare(
      "INSERT INTO account_transfers(id,user_id,kind,from_account,to_account,amount,note,transaction_date,created_at,updated_at,voided) VALUES (?,?,?,?,?,?,?,?,?,?,0)",
    ).run(
      randomUUID(),
      userId,
      to === card ? "card_payment" : "transfer",
      from,
      to,
      amount,
      "",
      day,
      now,
      now,
    );
  }
  function record(
    day: string,
    kind: "income" | "expense",
    category: string,
    description: string,
    deltas: Deltas,
    account: string,
  ) {
    applyDeltas(state, deltas);
    insertTransaction(db, {
      id: randomUUID(),
      user_id: userId,
      event_id: null,
      kind,
      amount: Math.abs(sum(deltas)),
      description,
      category,
      transaction_date: day,
      created_at: now,
      updated_at: now,
      estimated_date: 0,
      bill_instance_id: null,
      deltas,
      account_id: account,
    });
  }
  for (const month of [first, last]) {
    record(
      month + "-01",
      "income",
      "salary",
      en ? "Monthly salary" : "Gaji bulanan",
      {
        essentials: 1_700_000,
        emergency: 1_500_000,
        flexible: 550_000,
        ["goal:" + goal]: 1_250_000,
      },
      debit,
    );
    record(
      month + "-04",
      "expense",
      "rent",
      en ? "Rent" : "Sewa kos",
      { essentials: -1_200_000 },
      debit,
    );
    record(
      month + "-09",
      "expense",
      "food",
      en ? "Groceries" : "Belanja makanan",
      { essentials: -300_000 },
      card,
    );
    record(
      month + "-12",
      "expense",
      "transport",
      en ? "Transport" : "Transportasi",
      { flexible: -150_000 },
      cash,
    );
    record(
      month + "-15",
      "expense",
      "family",
      en ? "Family support" : "Bantuan keluarga",
      { flexible: -100_000 },
      cash,
    );
    transfer(month + "-02", debit, savings, 1_500_000);
    transfer(month + "-03", debit, cash, 400_000);
    // The earlier month's card bill is paid; last month's is still open.
    if (month === first) transfer(month + "-20", debit, card, 300_000);
  }
  // A few recent expenses so the current month has something to show.
  const thisMonth = date.slice(0, 7);
  record(
    thisMonth + "-01",
    "expense",
    "transport",
    en ? "Commute" : "Ongkos berangkat",
    { flexible: -45_000 },
    cash,
  );
  record(
    thisMonth + "-01",
    "expense",
    "entertainment",
    en ? "Cinema" : "Nonton bioskop",
    { flexible: -80_000 },
    debit,
  );
  record(
    date,
    "expense",
    "shopping",
    en ? "Notebook and pens" : "Buku dan pulpen",
    { flexible: -150_000 },
    debit,
  );
  db.prepare("INSERT INTO bills VALUES (?,?,?,?,?,?,?,?,?,1)").run(
    randomUUID(),
    userId,
    "Internet",
    "utilities",
    350_000,
    addDays(date, 3),
    null,
    "monthly",
    1,
  );
  db.prepare("INSERT INTO accounts VALUES (?,?)").run(
    userId,
    JSON.stringify(state),
  );
  assertLedger(db, userId, state);
  return userId;
}
