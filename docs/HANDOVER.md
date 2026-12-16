# FinCheck engineering handover

**9 December 2026 · Asia/Jakarta** (Supabase backend update: 16 December 2026)

Repository branch `dev`, based on `7985c2a`. FinCheck V1 has been verified locally with the isolated demo. Public deployment requires an approved HTTPS host with durable storage.

## Supabase backend (16 December 2026)

The private backend now supports **Supabase PostgreSQL** through the server-only `fincheck_private` schema ([migration](../supabase/migrations/20261216000100_fincheck_private.sql)). The server still owns authentication, the ledger and all financial calculations; the browser talks only to the FinCheck API and does not use Supabase publishable keys.

- Runtime switch: `FINCHECK_DATABASE=supabase`, `SUPABASE_DB_URL` (direct or session pooler, port 5432; TLS verified; optional `SUPABASE_DB_CA_FILE`), `SUPABASE_URL`. Without these, `DATABASE_PATH` SQLite remains the fallback and the default for tests.
- Schema: 21 tables in `fincheck_private`, schema version 1, RLS enabled on every table and schema/table access revoked from Supabase API roles. `npm run db:migrate` applies it. The running API refuses an uninitialized or mismatched schema.
- Data import: `npm run db:import-sqlite -- --student-only` copied only the labeled Test demo to the hosted project (**4,593 transactions, 60 months, no sessions or reset tokens**). The local SQLite source was not changed. `--all-users` is available for a full move; import requires an empty destination and runs in one transaction after validation.
- Runtime: a worker thread holds one PostgreSQL connection, a runtime advisory lock and a read-through cache cleared on every write; queries time out safely and reconnect after connection loss. Commands still execute synchronously inside a real database transaction. Do not run two API processes against the same schema.
- Verification: SQLite suite **80/80**, PostgreSQL parity suite **30/30** (`npm run test:postgres`, disposable Docker Postgres), typecheck and production build pass. Hosted browser smoke test passed for sign-in, dashboard, September history, Analytics, Learn and Ask FinCheck. Warm API calls took ~0.3–0.45 s; a cold `/api/state` took ~5.8 s. See [QA](QA.md) for details.
- Still open/unverified: standalone `npm start` against Supabase, Supabase backup/restore, public hosting, email delivery, scheduled off-site backups, monitoring, live screen-reader audit and multi-replica operation.

## Accounts sprint (December 2026)

Accounts, credit cards, category limits, spending views, a Worthful-referenced UI pass and a design token layer were added on `uiux`. The full change list, decisions, verification and open questions are in [SPRINT_ACCOUNTS.md](SPRINT_ACCOUNTS.md). API contract is now v5.

## Run and try it

Use Node.js 22.15 or newer. Stop any running FinCheck dev server before reinstalling dependencies on Windows.

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the frontend URL printed in the terminal and select **Try demo**. The demo needs no registration and uses a separate synthetic SQLite workspace per visitor. It expires after two hours and supports reset and exit. For a production-shaped local run, execute `npm.cmd run build` followed by `npm.cmd start`.

## What shipped

- **Ask FinCheck** answers bilingual questions about transactions, category spending, income, balances, bills, emergency savings, goals, and whether a cash purchase fits the recorded spending room. It can ask for missing details and carry validated query parameters forward briefly within the signed-in session.
- **Financial education** retrieves original FinCheck explanations linked to OJK, Bank Indonesia, and LPS. The public index has **26 passages and 52 localized records**. Personalized dashboard insights link to the relevant financial workflow.
- **Manual money management** retains income allocation, transaction edits, goal reservations, and whole-rupiah input formatting. The backend remains the source of truth for financial calculations.
- **Provider-free runtime.** Ask FinCheck uses deterministic response construction. API v5 keeps the older Assistant route for local compatibility and returns HTTP 410 from the retired draft and provider-status routes.

## Query and answer flow

```mermaid
flowchart LR
    Q["Bilingual question"] --> R["Intent and parameters"]
    R --> E["Education · keyword and bilingual concept matching"]
    E --> V["Public SQLite vectors · local TF-IDF"]
    V --> F["Exact cosine and keyword rank fusion"]
    F --> C["Up to two localized passages with citations"]
    R --> P["Personal finance · session and record consent"]
    P --> S["Account ledger and deterministic calculator"]
    S --> A["Recorded amounts, limitations and next steps"]
```

The local encoder, `fincheck-bilingual-tfidf`, uses words, two-word phrases, and reviewed bilingual concepts. The versioned public index is built at startup in `FINCHECK_KNOWLEDGE_DIR`, which defaults to `data/knowledge`. Keyword search remains available if the index fails to open. The private ledger uses Supabase PostgreSQL when configured or `DATABASE_PATH`, defaulting to `data/ruang.sqlite`. Keep private databases, backups, `.env`, and QA output outside the release commit. Never commit the database URI or password.

| Area                                         | Start here                                                                                                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Intent rules, dates, amounts, and follow-ups | [intent.ts](../server/copilot/intent.ts) · [financial-query.ts](../server/copilot/financial-query.ts)                                                                  |
| Consent checks and answer construction       | [app.ts](../server/app.ts) · [answer.ts](../server/copilot/answer.ts) · [Copilot.tsx](../src/components/Copilot.tsx)                                                   |
| Corpus, encoding, and search                 | [knowledge.ts](../server/copilot/knowledge.ts) · [local-encoder.ts](../server/copilot/local-encoder.ts) · [knowledge-search.ts](../server/copilot/knowledge-search.ts) |
| Ledger, calculations, and demo               | [ledger.ts](../server/ledger.ts) · [finance.ts](../shared/finance.ts) · [demo.ts](../server/demo.ts)                                                                   |

## Verification and limits

The V1 release checks passed 68 automated tests (the current backend release has 80 SQLite tests and 30 PostgreSQL parity tests), type checking, the production build, desktop English and mobile Indonesian demo flows, PWA cache checks, and a disposable SQLite backup and restore. The release paraphrase set now passes **12/12** after reviewed bilingual concept phrasings were added. Cash affordability is scoped to a full cash purchase. Loan costs, running costs, and live rates need separate inputs or sources. Public smoke testing on a production host and independent retrieval review remain pending.

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
node --import tsx scripts/evaluate-knowledge.ts --live-index
node --import tsx scripts/evaluate-v1-holdout.ts --release
```

See [verification and retrieval evaluation](QA.md) and [deployment instructions](DEPLOYMENT.md).

## Five-minute demo

1. Select **Try demo** and open a dashboard insight. Record an income receipt and review or customize the recommended split.
2. Add an expense, update its description, and find it in monthly history. Create a goal, contribute savings, then delete the goal to show its reserved funds returning to unallocated funds.
3. In **Ask FinCheck**, allow access to demo records and ask “How much did I spend on food last month?” Follow up with “And transportation?”
4. Ask “How to save money?” and open the OJK citation. Switch the interface language and reset the demo.

## Troubleshooting

- If Windows reports `EPERM` on `esbuild.exe` during `npm ci`, stop the FinCheck dev server with Ctrl+C first and close any remaining FinCheck dev terminals before reinstalling.
- If the frontend reports an API version mismatch, restart the matching frontend and backend from this checkout. The dev supervisor starts both services and supports alternate `PORT` and `FRONTEND_PORT` values.
- The app requires Node 22.15 or later. Use an official Node build if a system package is missing Node internals.

Contributor rules and release limits are in [AGENTS.md](../AGENTS.md) and the [product specification](PRODUCT_SPEC.md). Earlier handovers and proposals remain in Git history at commit `22605e5`. For example, `git show 22605e5:docs/handover3.md` opens the Learn sprint handover.
