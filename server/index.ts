import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ports } from "../shared/config.ts";
import type { retrieveEducation } from "./copilot/knowledge.ts";
async function main() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const { apiPort } = ports(process.env, false);
  const development = process.env.FINCHECK_DEV === "1";
  const dist = resolve("dist");
  if (!development && !existsSync(resolve(dist, "index.html")))
    throw new Error(
      "Production build missing. Run npm run build before npm start, or use npm run dev.",
    );
  const [
    { default: express },
    { createApp },
    { openDb },
    { createKnowledgeSearch, publicIndexName },
    { installDemo },
  ] = await Promise.all([
    import("express"),
    import("./app.ts"),
    import("./db.ts"),
    import("./copilot/knowledge-search.ts"),
    import("./demo.ts"),
  ]);
  const knowledgeDir = resolve(
    process.env.FINCHECK_KNOWLEDGE_DIR?.trim() || "./data/knowledge",
  );
  const databasePath =
    process.env.DATABASE_PATH?.trim() || "./data/ruang.sqlite";
  const postgres = !!process.env.SUPABASE_DB_URL?.trim();
  if (process.env.FINCHECK_DATABASE === "supabase" && !postgres)
    throw new Error("SUPABASE_DB_URL is required when FINCHECK_DATABASE=supabase.");
  if (
    !postgres &&
    resolve(knowledgeDir, publicIndexName).toLowerCase() ===
    resolve(databasePath).toLowerCase()
  )
    throw new Error(
      "DATABASE_PATH must be separate from the public knowledge index.",
    );
  let knowledgeSearch: typeof retrieveEducation | undefined;
  try {
    knowledgeSearch = createKnowledgeSearch(knowledgeDir);
    console.log(
      "[FinCheck] Education: local bilingual vectors and keyword search.",
    );
  } catch {
    console.warn(
      "[FinCheck] Education vector index unavailable. Using keyword search.",
    );
  }
  const db = postgres
    ? (await import("./postgres.ts")).openPostgresDb()
    : openDb(databasePath);
  const app = express();
  const options = {
    secureCookie: process.env.COOKIE_SECURE === "true",
    knowledgeSearch,
    trustProxy: process.env.TRUST_PROXY === "true",
  };
  if (options.trustProxy) app.set("trust proxy", 1);
  app.disable("x-powered-by");
  const demo = installDemo(app, options);
  app.use(
    createApp(db, {
      ...options,
      startDemo: demo.startDemo,
      registrationDisabled:
        process.env.FINCHECK_REGISTRATION === "closed" ||
        (process.env.NODE_ENV === "production" &&
          process.env.FINCHECK_REGISTRATION !== "open"),
      ...(await import("./account-recovery.ts")).mailConfiguration(process.env),
    }),
  );
  if (!development) {
    app.use(
      express.static(dist, {
        index: false,
        setHeaders: (res, path) => {
          if (path.endsWith("sw.js"))
            res.setHeader("Cache-Control", "no-cache");
        },
      }),
    );
    app.get("/{*path}", (_req, res) =>
      res.sendFile(resolve(dist, "index.html")),
    );
  }
  const server = app.listen(apiPort, process.env.HOST?.trim() || "127.0.0.1");
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(
      `[FinCheck startup] ${error.code === "EADDRINUSE" ? `Port ${apiPort} is already in use. Stop the existing API process or choose another PORT.` : `Could not listen on port ${apiPort} (${error.code ?? error.name}).`}`,
    );
    db.close();
    demo.close();
    process.exitCode = 1;
  });
  server.on("listening", () => {
    if (development)
      console.log(
        `[FinCheck dev] API process ${process.pid}; supervisor ${process.ppid}`,
      );
    console.log(
      `[FinCheck] ${development ? "API" : "Application"}: http://127.0.0.1:${apiPort}`,
    );
    console.log(`[FinCheck] Health: http://127.0.0.1:${apiPort}/api/health`);
    console.log(`[FinCheck] Private data: ${postgres ? "PostgreSQL" : "SQLite"}.`);
  });
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    server.close(() => {
      db.close();
      demo.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, shutdown);
  if (development)
    process.on("message", (message) => {
      if ((message as { type?: string })?.type === "fincheck:shutdown")
        shutdown();
    });
}
main().catch((error) => {
  console.error(
    "[FinCheck startup]",
    error instanceof Error ? error.message : "Initialization failed.",
  );
  process.exitCode = 1;
});
