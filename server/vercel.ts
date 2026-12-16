import { AsyncLocalStorage } from "node:async_hooks";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createApp } from "./app.ts";
import { createKnowledgeSearch } from "./copilot/knowledge-search.ts";
import { installDemo } from "./demo.ts";
import { DomainError } from "./domain.ts";
import { openPostgresDb } from "./postgres.ts";
import { supabaseAuth } from "./supabase-auth.ts";

type Scope = { db?: ReturnType<typeof openPostgresDb>; closed: boolean };
const requests = new AsyncLocalStorage<Scope>();
const databaseEnv = {
  ...process.env,
  SUPABASE_DB_CA_FILE:
    process.env.SUPABASE_DB_CA_FILE?.trim() ||
    fileURLToPath(new URL("./prod-ca-2021.crt", import.meta.url)),
};
function database() {
  const scope = requests.getStore();
  if (!scope || scope.closed) throw new DomainError("BACKEND_UNAVAILABLE", 503);
  try {
    return (scope.db ??= openPostgresDb(databaseEnv, true));
  } catch {
    throw new DomainError("BACKEND_UNAVAILABLE", 503);
  }
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
// A frozen function must never retain a session-level advisory lock. Queue
// requests locally so synchronous lock acquisition cannot block its own owner.
let tail = Promise.resolve();
app.use(async (_req, res, next) => {
  const previous = tail;
  let release!: () => void;
  tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  if (res.destroyed) {
    release();
    return;
  }
  const scope: Scope = { closed: false };
  function finish() {
    if (scope.closed) return;
    scope.closed = true;
    try {
      scope.db?.close();
    } catch {
      console.warn("PostgreSQL disconnect failed");
    } finally {
      release();
    }
  }
  res.once("finish", finish);
  res.once("close", finish);
  requests.run(scope, next);
});
let knowledgeSearch;
try {
  knowledgeSearch = createKnowledgeSearch(join(tmpdir(), "fincheck-knowledge"));
} catch {
  console.warn("Using keyword search");
}
const options = { secureCookie: true, trustProxy: true, knowledgeSearch };
const demo = installDemo(app, options);
app.use(
  createApp(
    {
      dialect: "postgres",
      prepare: (sql) => database().prepare(sql),
      exec: (sql) => database().exec(sql),
    },
    {
      ...options,
      startDemo: demo.startDemo,
      registrationDisabled: process.env.FINCHECK_REGISTRATION !== "open",
      supabaseAuth: supabaseAuth(process.env),
    },
  ),
);
export default app;
