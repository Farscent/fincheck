# Deployment and operations

## Vercel and Supabase Auth

`vercel.json` runs `npm run build:vercel`. The Build Output API package contains the Vite site, a Node 22 Express function for `/api/*`, and its PostgreSQL worker. Use the repository root, Node 22.x and default output settings; remove any Vercel dashboard override that serves only `dist`. Choose a function region close to Supabase.

1. In the same Supabase project, enable email/password sign-in. Under **Authentication → Sign In / Providers**, turn **Confirm email** off and save. Supabase will issue a session at signup so users can sign in immediately. Set **Authentication → URL Configuration → Site URL** to the canonical HTTPS origin, without a trailing slash. Configure SMTP for password recovery outside your Supabase team.
2. In **Authentication → Email Templates**, configure the recovery link below. The confirmation link is only needed if you enable confirmation later. Open `/recover` directly so the browser retains the token fragment.

   ```html
   <a href="{{ .SiteURL }}/recover?accountAction=verify#token={{ .TokenHash }}">Confirm email / Konfirmasi email</a>
   <a href="{{ .SiteURL }}/recover?accountAction=reset#token={{ .TokenHash }}">Reset password / Atur ulang kata sandi</a>
   ```

3. Set these in **Vercel → Project → Settings → Environment Variables**. Use an isolated project for previews. Use the **Session pooler** URL from Supabase Connect (port 5432) with a URL-encoded password. The function bundles the Supabase root certificate for TLS. Leave `SUPABASE_DB_CA_FILE` unset; use `SUPABASE_DB_CA` only to override the bundled certificate with a different CA in PEM format. Do not prefix these variables with `VITE_` or use a service-role key.

   ```dotenv
   SUPABASE_URL=https://<project-ref>.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   SUPABASE_DB_URL=postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres
   FINCHECK_REGISTRATION=closed
   ```

4. Check backups and initialize the private schema once using `npm run db:migrate` from a trusted shell with the matching database settings, while API traffic is stopped. Do not run migrations in the build. No standalone API or maintenance job should hold the database lock while serving requests.
5. Deploy and check `/api/health` for JSON with `database: ok`, then `/api/availability`. When ready for new accounts, enable Supabase signups, set `FINCHECK_REGISTRATION=open` and redeploy. This flag controls first-time ledger creation. Verify immediate sign-in after registration, a synthetic transaction across reloads, reset, and sign-out on the deployed origin.

The function always uses Supabase Auth and secure HttpOnly cookies. It checks the access token with Supabase and its hash against the private session table. Sign in again when the access token expires. Accounts are keyed by `supabase:<user UUID>`; legacy password accounts require an explicit verified migration. Email matches never grant access to an old ledger.

The private PostgreSQL connection and advisory lock last one request. This serializes ledger work and limits throughput. Demo workspaces, assistant follow-up context and rate limits are instance-local; switching instances or a cold start can reset them. Use platform-wide rate limits for public traffic. Only the rebuildable education index uses temporary disk.

## Standalone architecture
React/Vite build and standalone Express/TypeScript API, served by one Node 22.15+ process in production. The private backend is **Supabase PostgreSQL** (`fincheck_private` schema) when `FINCHECK_DATABASE=supabase`; local SQLite remains available through `DATABASE_PATH` for development, tests and offline runs. The public education index is a separate local SQLite file. Do not deploy only `dist` and expect authentication or the ledger to work. Do not place SQLite on an ephemeral host or a multi-writer network filesystem.

A single Render/Railway/VPS/container service with HTTPS and either a Supabase connection or a durable volume mounted at `/app/data` can run the standalone app with local passwords. `Dockerfile` builds both parts and runs as the node user; container build/deployment has not been verified in this environment.

## Supabase PostgreSQL

- Set `FINCHECK_DATABASE=supabase`, `SUPABASE_DB_URL` (direct or **session pooler** on port 5432, never the transaction pooler on port 6543), and optionally `SUPABASE_DB_CA_FILE` (the project CA file, e.g. `supabase/prod-ca-2021.crt`). `SUPABASE_URL` identifies the project. The browser Supabase URL/publishable/anon key is **not** used by Express; the private schema is not exposed through the Supabase Data API.
- Run `npm run db:migrate` once to apply [the private migration](../supabase/migrations/20261216000100_fincheck_private.sql). It creates the schema, enables row-level security on all tables, revokes public/anon/authenticated/service_role access, and records schema version 1. Do not run migrations while the API is running: the migration/import commands and the runtime share a PostgreSQL advisory lock.
- To copy an existing local ledger into an empty schema, stop the API and run `npm run db:import-sqlite -- --student-only` (the labeled Test demo only) or `--all-users`. The import validates ledger and reservation invariants on a temporary upgraded snapshot, runs in one destination transaction, refuses a non-empty destination, and does not transfer old sessions or reset tokens. Existing passwords keep working. Keep the original SQLite file.
- The runtime uses a single PostgreSQL connection in a worker thread so financial commands remain one synchronous transaction. The server verifies the schema version and project host, requires TLS certificate verification, enforces an advisory lock, clears its read-through cache on writes, reconnects after a dropped connection, and times out individual SQL statements. This single-writer design does not support multiple FinCheck API replicas on the same database.
- The API can be scaled only after replacing the in-process rate limiter and single-writer advisory lock with shared equivalents. Demo workspaces remain isolated in-memory SQLite and never touch Supabase.

## Configuration
- `NODE_ENV=production`, `HOST=0.0.0.0`, `PORT` supplied by the host. For Supabase, set the server-only database variables above; for the SQLite fallback, use a durable `DATABASE_PATH=/app/data/ruang.sqlite`.
- `COOKIE_SECURE=true` behind HTTPS. `TRUST_PROXY=true` only when exactly one trusted proxy sits in front of the service and direct public access is blocked. Never blindly trust arbitrary proxy headers.
- `PUBLIC_ORIGIN=https://your-domain` for email links. Keep browser/API on that origin. CORS remains closed; writes enforce JSON, same-site cookies, origin and fetch metadata.
- Keep FINCHECK_REGISTRATION=closed for the public demo. Production defaults to closed. Set FINCHECK_REGISTRATION=open only after signup, recovery, privacy and operational controls have been reviewed.
- Email uses a verified Resend sender: `MAIL_API_KEY`, `MAIL_FROM`, `PUBLIC_ORIGIN`. Set `REQUIRE_EMAIL_VERIFICATION=true` only with delivery configured. Without mail configuration the app returns localized `MAIL_UNAVAILABLE`; it does not claim to send links. Sender verification, actual delivery, spam handling and DNS have not been verified.
- Demo workspaces have per-visitor in-memory SQLite databases and separate cookies. They expire after two hours and are cleared on restart. They never touch the persistent ledger.

Build/run: `npm ci --include=dev`, `npm run build`, `npm start`. Build dependencies must be installed even if the host sets NODE_ENV=production. After building, `npm prune --omit=dev` is optional; the runtime tsx dependency remains installed. `npm run dev` starts Vite and API together for development, not public production use. Health: `GET /api/health` returns a consistent JSON envelope and checks SQLite responsiveness. No hardcoded localhost API URL enters the production client; requests use `/api` on the current origin.

## Authentication
Passwords use scrypt with unique salts. Random session tokens are hashed in the private database, expire after seven days and use HttpOnly/SameSite=Strict cookies. Email verification and password reset use hashed single-use 30-minute tokens. Reset revokes all sessions and account tokens. The request flow does not return the token or expose whether an address exists. Delivery errors expose no mail credentials. Enabling required verification applies to existing accounts too; arrange communication and recovery before enabling it. In-memory rate limiting supports one process; multiple replicas need a shared limiter and a different persistence architecture.

## Backup and recovery

With PostgreSQL, use Supabase's scheduled backups/PITR (availability depends on the plan) and/or `pg_dump` against the direct/session connection with encryption and restricted access. The SQLite helper command refuses to run when Supabase is configured. Validate a copy of the backup in a disposable Supabase project or local PostgreSQL before relying on it; stop the FinCheck API before any restore. Do not claim a hosted backup restoration has been verified until it is actually performed and recorded.

For SQLite fallback, `npm run backup -- ./secure-backups/fincheck-<timestamp>.sqlite` creates a consistent `VACUUM INTO` snapshot and verifies its integrity. It refuses to overwrite an existing file. WAL contents are included; do not copy just the live main SQLite file. New migrations back up existing on-disk accounts before ledger conversion.

Operator policy to configure: nightly backups; retain 7 daily, 4 weekly and 3 monthly copies, encrypted off-host with restricted access. This schedule and retention are documented here, not an active hosted backup job. A local backup alone does not protect against disk loss. Target recovery-point objective 24 hours if nightly jobs succeed; recovery time depends on deployment and must be measured.

Restore procedure (SQLite): stop all writers, preserve the current database plus WAL/SHM as an incident snapshot, inspect the backup using SQLite `PRAGMA integrity_check`, restore to a new test path, start an isolated server with that DATABASE_PATH, verify account isolation and monthly reconciliation, then explicitly schedule a production cutover. Never merge arbitrary live WAL/SHM files with a restored main file. Tests restore and inspect only disposable databases. No destructive production restore was attempted.

## Monitoring
Configure an external HTTPS uptime probe for `/api/health`, log collection and alerts on 5xx rates, request latency, restart loops, storage usage and backup failures. API errors log JSON request ID, status and latency. In-process counters track request/error/latency totals. They are not a production metrics service. No hosted monitoring or alert delivery is claimed operational.

Do not log request bodies, reset links, tokens, financial amounts or conversation text. Restrict database and backup permissions; storage encryption and retention are operator responsibilities.

Mail API format was checked against https://resend.com/docs/api-reference/emails/send-email on 2026-12-01. This verifies the documented request shape, not delivery or a configured sender. `tsx` is a runtime dependency because the production server runs TypeScript; production dependency installation must retain it.

Public recovery-link requests acknowledge generically before mail transport work, preventing transport timing/outage responses from identifying registered addresses. Delivery tasks are currently in-process and can be lost on a restart; use a durable mail queue and delivery monitoring for public production. No live delivery is claimed.

## Source-linked Assistant deployment

The server keeps the public vectors in a separate SQLite file under `FINCHECK_KNOWLEDGE_DIR` (default `./data/knowledge`). The corpus and encoder versions determine the filename. The in-process bilingual TF-IDF encoder can build it on startup without network access or any pretrained-model download. Query vectors live only for the request. If the index directory is unavailable, the server logs a status message and continues with keyword search. The ledger does not share this file or its schema.

Ask FinCheck uses API version 5, no-store JSON and session/consent checks. The draft and old provider-status endpoints return HTTP 410. The legacy Assistant endpoint retains deterministic replies. No provider service, model or credential is needed.

## Render deployment sequence

1. Confirm an authorized Render workspace, repository access and approval for a web service with a persistent disk. Push the reviewed release to an approved branch. Only connect that branch.
2. Create one Docker web service and use the checked-in Dockerfile/CMD. Configure health path /api/health and keep the HTTPS endpoint single-origin.
3. Attach a writable disk mounted at /app/data for the public knowledge index (and the SQLite fallback if chosen). For Supabase, set `FINCHECK_DATABASE=supabase`, `SUPABASE_URL`, `SUPABASE_DB_URL` and `SUPABASE_DB_CA_FILE` in the service environment and keep `DATABASE_PATH=/app/data/ruang.sqlite` only as an unused fallback source. Keep `FINCHECK_KNOWLEDGE_DIR=/app/data/knowledge`. Enable COOKIE_SECURE=true, FINCHECK_REGISTRATION=closed and TRUST_PROXY=true only for a verified single trusted proxy. Keep credentials in the service environment, never VITE_ or NEXT_PUBLIC_ variables.
4. Start with an empty private database (run `npm run db:migrate` as a one-off when using Supabase; the running service refuses an uninitialized schema). Check the deployment log for hybrid knowledge loading, then verify /api/health over HTTPS. Use a fresh browser to start the synthetic demo, post a synthetic transaction, open a citation, verify the service worker and reset the demo. Run the browser smoke script with the authorized HTTPS URL in QA_BASE_URL and QA_ALLOW_PUBLIC=1.
5. Configure encrypted off-host backups and an external health probe. Test a backup by restoring into a disposable database. Leave signup closed until email delivery, recovery, privacy and monitoring are verified.

[Render Docker services](https://render.com/docs/docker) · [Render persistent disk requirements](https://render.com/docs/disks)

After GitHub access is restored, review the worktree before committing and publishing the branch selected for deployment. The local GitHub CLI can be reauthorized with `gh auth login -h github.com`. The hosting operator must explicitly authorize any paid compute or persistent disk.

Run the public smoke test from the repository after the host provides its HTTPS URL. Substitute that exact URL and the installed Playwright module path.

```powershell
$env:QA_BASE_URL = 'https://REPLACE_WITH_THE_DEPLOYED_HOST'
$env:PLAYWRIGHT_MODULE = 'C:/path/to/node_modules/playwright/index.mjs'
$env:QA_ALLOW_PUBLIC = '1'
$env:QA_CHECK_PWA = '1'
Invoke-RestMethod "$env:QA_BASE_URL/api/health"
node scripts/v1-demo-browser-qa.mjs
```
