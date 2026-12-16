# Project rules

## First priority: verify the original MVP
Before changing the product, run and inspect the existing MVP with a disposable database (`npm run typecheck`, `npm test`, `npm run build`, `npm run dev`, and a browser smoke test). Read [the handover](docs/HANDOVER.md) and [product specification](docs/PRODUCT_SPEC.md). Apply [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky to UI changes: audit real screens, preserve FinCheck’s identity, use purposeful hierarchy and verify the result on mobile and desktop.

## UX and user autonomy
- Keep the four user-provided design references integral. Their implementation roles are in [DESIGN.md](DESIGN.md). Use Taste Skill, Hallmark and Unslop when redesigning; review authenticated and public pages at real desktop and mobile sizes.
- Preserve addressable pages, safe sign-in redirects, and browser Back/Forward. Keep financial task forms on their own routes; use dialogs only for short confirmations and contextual interactions.
- One Add transaction flow, dated monthly history, and direct Edit/Delete actions. Hide filters and manual internal transfer controls from primary workflows. Show extra review only for consequential changes.
- Add transaction asks which **account** was used (cash, savings, debit, credit card). The plan pot an expense counts against is suggested from its category and sits in a collapsed "Counts against" line; emergency and goal funds still need explicit approval. Moving money between accounts and paying a card live only on the Accounts pages. Spending limits are reminders and never block a record.
- Recommend allocations; do not enforce the recommended split. Users can customize, leave funds unallocated, edit and manage goals, and explicitly approve using protected savings. Record actual overspending with a disclosed uncovered amount rather than inventing funding.
- Goal deletion releases its balance to unallocated funds and preserves historical records. Archiving keeps savings reserved. Walkthroughs and skippable onboarding are replayable without resetting financial or learning data.
- Prefer plain bilingual terms, accessible dialogs and immediate balance refresh. Preserve curated, sourced lessons, including accurate product guidance.

## Architecture
- React and TypeScript frontend; Express API; **Supabase PostgreSQL** (`fincheck_private` schema) for the private ledger, with SQLite kept as the local fallback and test backend. Keep financial calculations pure and shared in `shared/finance.ts`. Both drivers implement `AppDatabase` in `server/database.ts`; a new query must work on both and use portable SQL (or explicit dialect branches).
- The Supabase client is server-only (`server/postgres.ts`, `server/postgres-config.ts`, `server/postgres-thread.mjs`). The server owns auth, financial writes, row-level security and backend transactions. Do not expose the private schema or use `NEXT_PUBLIC_`/`VITE_` Supabase settings in the browser. The direct/session-pooler connection on port 5432 is required (not transaction pooler 6543). TLS must be verified; `SUPABASE_DB_TLS=local` is only for loopback PostgreSQL. Run schema changes via `supabase/migrations` and bump `SCHEMA_VERSION`.
- Only one API runtime may own the PostgreSQL schema (advisory lock) and its in-process cache must be invalidated on writes. The connection worker executes synchronous financial command bodies one at a time; do not split a command across async boundaries. Maintenance/import commands require the API stopped. Never run the import scripts against a non-empty destination or copy sessions/reset tokens.
- Money inputs and reserves are nonnegative safe integers in Indonesian rupiah. No floating-point currency storage. An income receipt is conserved across approved allocations, unallocated funds and coverage of previous uncovered spending. Recorded net funds may be negative; allocation buckets may not.
- Essential obligations, including minimum debt payments, are first in recommendations. Explicit reservations remain protected. Explain essential shortfalls and let users choose a valid split; never promise budgeting can fix insufficient income.
- Existing envelope balances reduce funding needs. Record one income event and its allocations atomically. Repeated confirmation must be idempotent.
- Each persisted financial resource belongs to a user. Derive ownership from the session, never a client-supplied user ID.
- Accounts say where money sits; pots say what it is for. Every income, expense and opening balance belongs to one account (`transactions.account_id`; unassigned history belongs to the user's default account). The sum of account movements must equal recorded funds. Transfers and card payments move money between accounts and never change a pot or count as spending. A credit-card purchase counts as spending when recorded; card debt carried in before tracking (`opening_owed`) affects net worth only. Income cannot be received by a credit card. Accounts with a balance cannot be archived and a user always keeps one cash, savings or debit account.

## Security and privacy
- Secrets remain on the server and out of source control, logs, responses, and service-worker caches.
- Hash passwords with scrypt and unique salts. Use random expiring HttpOnly sessions. Reject cross-origin writes. Validate every write and rate-limit authentication and AI calls.
- Cache only public application assets. Never cache API responses, authentication, or private financial information in the service worker.
- No LLM runtime dependency. Ask FinCheck uses session-scoped records with per-question consent, verified public sources and deterministic finance. It has no write path. No bank integrations or transactions.
- Keep public demos bounded and isolated from private databases. Review hosting, recovery and operational controls before opening public registration.

## Product and coding conventions
- The product brand is **FinCheck (Financial Check)**. All new user-facing features must support `id-ID` and `en-US`; Indonesian remains the default. Use plain, supportive language without shaming or investment guarantees.
- Every translation key and interpolation variable must exist in both dictionaries. Use `src/i18n` for UI copy and shared locale resources for financial explanations and education. Never scatter language branches through components.
- Money, category IDs, lesson IDs, quiz answer indices, financial calculations, and simulations remain language-independent. IDR stays IDR in both locales. Never store formatted money or translated category labels.
- All JSON endpoints use `{success:true,data}` or `{success:false,error:{code,message,requestId}}`, proper HTTP status and JSON Content-Type. Centralize client decoding; never replace invalid responses with empty objects or invented data. A 204 response must not be parsed.
- Keep the assistant fully bilingual. Use validated dates, exact integer rupiah and localized response construction. Require separate review and confirmation through financial mutation endpoints.
- Preserve `data/ruang.sqlite` and `ruang_session` as compatibility identifiers. Language preferences belong to the separate preferences table and must not increment financial revisions or reset progress.
- Support irregular income and constrained households. Display essential shortfalls, goal feasibility, and assumptions.
- New accounts start empty. Any illustrative scenario must be labeled and kept out of real account history.
- Accessible labels, focus, errors, pending states, responsive layouts, and reduced-motion support are required.
- TypeScript strict mode; small pure domain functions; schema-validated API inputs; meaningful integration tests for data integrity and account isolation.
- Format source with the installed Prettier CLI. Preserve UTF-8 when reading or writing files in Windows PowerShell; specify the encoding explicitly.
- Preserve unrelated files. Read this file before changes. Update documentation when behavior changes.

## Research
Preserve the distinction between accounts and people, deposits and wealth, survey findings and universal rates. Treat supplied statistics as attributed research context, not verified marketing or demonstrated product impact.

## Commands
`npm install`, `npm run dev`, `npm test`, `npm run test:postgres`, `npm run typecheck`, `npm run build`, `npm start`, `npm run db:migrate`, `npm run db:import-sqlite -- --student-only`, `npm run backup`.

## V2 ledger, education and financial queries
- Financial operations must reconcile the continuous ledger with materialized envelopes before and after a command. Monthly views never reset anything. Separate actual date from creation/update timestamps; use Jakarta explicitly.
- Preserve historical snapshots and audit before/after corrections. Preview without mutation, confirm against revisions, reject invalid changes, and never silently move protected funds. Record any balancing adjustment as zero-sum internal activity.
- Bills have separate funding and payment status. Reservations are a subset of essentials; linked payments reduce outstanding obligations once. Recurrence retains original anchors and stable instance IDs.
- Keep lesson/question IDs and quiz meaning across locales. Expand `shared/education.ts` and both education-v2 catalogs; keep legacy exports/API IDs compatible. Reference verification requires opening and inspecting the direct source; pending is never verified.
- Numeric shorthand extraction must be validated against input evidence. No model-generated balance or amount becomes authoritative. Ask FinCheck uses bounded, read-only queries scoped by the current session.
- Evaluation must use synthetic accounts, preserve known failures and report measured results honestly.
- Back up existing persistent databases before a new migration. Restore tests use disposable paths only. Keep public deployment single-origin and persistent; do not claim external operations are live without evidence.

- API contract v5 adds accounts, transfers, category limits and the spending summary. Breaking API changes must update the shared API contract version. Keep public recovery availability before session enforcement, never expose reset tokens through an unauthenticated HTTP endpoint, and supervise development API reloads without orphaning backend processes. Local recovery links are filesystem-admin operations only.
