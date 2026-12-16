# FinCheck - Financial Check

**Track. Understand. Grow.**

**Catat. Pahami. Bertumbuh.**

FinCheck is a bilingual adaptive financial copilot for Indonesia. Every income event becomes a reviewed plan: cover essentials first, build emergency resilience, then fund goals and flexible spending. It supports irregular income and makes funding shortfalls explicit.

Built with **React 19, Vite, TypeScript, Tailwind CSS v4, Radix UI, Express and Supabase PostgreSQL** (with a SQLite fallback for local development and tests). The private ledger, accounts and learning progress live in a server-only `fincheck_private` schema; the public education index remains a separate local SQLite file. Shared shadcn-style components and theme tokens are in `src/components/ui` and `src/finance-ui.css`. Financial records are user-entered planning records, not verified bank balances.

Start with the [engineering handover](docs/HANDOVER.md) for the current release, demo walkthrough, and code map.

## Run locally

Requires **Node.js 22.15+** and npm.

```powershell
git clone --branch RAGversion https://github.com/Farscent/silicon-valley-buildathon.git
cd silicon-valley-buildathon
npm.cmd ci
npm.cmd run dev
```

Default frontend: **http://127.0.0.1:5173**. Default API: **http://127.0.0.1:3001**. The launcher prints the actual URLs, starts both services and rejects occupied ports. Set distinct free `FRONTEND_PORT` and `PORT` values if needed. Vite proxies `/api` to the configured backend. Server/shared source edits trigger supervised backend reloads; environment changes require restarting the launcher.

Create an account, then use or skip the short setup. New accounts start empty unless you enter opening funds. Choose **Try demo** to open an isolated synthetic workspace without registration. It accepts changes for up to two hours and can be reset or exited. Starting a demo signs out any account in the current browser. Production closes new registration by default.

**Local student demo:** `npm run demo:student` uses `FINCHECK_DEMO_PASSWORD` from your environment to create **Test** (`test@gmail.com`) in the configured local SQLite database. The labeled example has 4,593 transactions, 73–78 per completed month from December 2021 through November 2026, with Rp3,000,000 monthly allowance. December 2026 is empty. The records include daily meals, Rp12,000–15,000 Gojek rides, weekly laundry, outings, internet bills, emergency savings, and a laptop goal. For an existing labeled demo, `npm run demo:student -- --refresh-demo` backs up the local database and replaces only that demo’s financial history in one transaction, retaining its sign-in credentials. No password or session token is bundled in the frontend.

Pages have their own URLs: `/login`, `/register`, `/dashboard`, `/transactions`, `/plan`, `/bills`, `/goals`, `/analytics`, `/learn`, `/assistant`, and `/settings`. Opening a private link before signing in takes you back to the requested page afterward. Analytics summarizes recorded income and expenses by transaction date; opening balances, internal allocations and voided records do not count as cash flow. See [DESIGN.md](DESIGN.md) for the four visual references and the full customer flow.

For a built application served by one process:

```powershell
npm run build
npm start
```

Open the printed API/application URL (default port 3001). `npm start` requires a built `dist`; deploying only the static frontend does not provide authentication or persistence.

## How the logic works

1. Profile inputs define essential needs, income pattern, emergency target and planning horizon.
2. A deterministic backend computes outstanding essentials using existing funds, bill due dates, reservations and paid expenses. Expected income is only an estimate.
3. FinCheck recommends funding essentials, emergency reserves, goals and flexible spending in that order. A user can accept the recommendation, customize amounts or leave the receipt unallocated. Shortfalls are shown without automatically withdrawing reserves.
4. **Add transaction** handles income and expenses. Income saves once with its approved split. Transactions shows a month at a time; each entry’s three-dot menu has Edit and Delete. If funds are short on a real expense, you can change the source or confirm an uncovered amount.
5. One continuous ledger supports monthly reports. Switching months never resets funds or goals. Internal allocations do not count as external income or expenses.
6. Ask FinCheck routes supported financial questions to the signed-in ledger or deterministic finance engine. Public educational answers use a versioned SQLite index of original bilingual explanations.

See the [accounting rules](docs/FINANCIAL_ACCOUNTING.md) for ledger, reserve, and correction details.

- **Financial Plan → Adjust allocation:** change precise amounts and review the impact before saving. Set aside money for unpaid bills or cover earlier uncovered spending. Allocating money does not move it.
- **Financial Goals:** add, edit, contribute, release, complete, archive or delete. Deleting releases goal savings into unallocated funds; archiving keeps them reserved.
- **Help:** replay setup, restart the feature tour or see instructions. Education and Ask FinCheck are available under More on mobile. Home also links to the Assistant.

## Server configuration

Use Node 22.15 or newer. Set the server-only variables in [.env.example](.env.example) as needed. FinCheck requires no inference service, model, or AI credential.

### Supabase backend

FinCheck's API keeps its own authentication and financial engine. It connects directly to the project's PostgreSQL database over the server-side connection; the Supabase publishable/anon key and browser SDK are not used and must not be used to write the private schema.

1. In **Supabase → Connect**, copy the **Session pooler** PostgreSQL URI (port **5432**). Do not use the transaction pooler on port 6543; multi-statement transactions are required.
2. In the ignored local `.env` (never commit it), set `FINCHECK_DATABASE=supabase`, `SUPABASE_DB_URL` with your database password (URL-encode special characters), and optionally `SUPABASE_DB_CA_FILE=./supabase/prod-ca-2021.crt` for verified TLS. `SUPABASE_URL` is the project URL `https://<project-ref>.supabase.co`.
3. Install dependencies and create the private schema: `npm ci` then `npm run db:migrate`. This creates `fincheck_private` with row-level security enabled and API schema access revoked. The migration file is [supabase/migrations/20261216000100_fincheck_private.sql](supabase/migrations/20261216000100_fincheck_private.sql).
4. Transfer existing local data into an **empty** FinCheck schema if needed: `npm run db:import-sqlite -- --student-only` copies only the labeled Test demo (`test@gmail.com`); omit `--student-only` and use `--all-users` to copy every account. Existing password hashes carry over; old sessions and reset tokens do not. The SQLite source is backed up to a temporary snapshot, upgraded, validated with ledger and reservation checks, and the import is all-or-nothing. It refuses to overwrite a destination that already has users.
5. Start with `npm run dev` or `npm run build && npm start`. Without `SUPABASE_DB_URL`, FinCheck uses `DATABASE_PATH` and local SQLite, which remains the default for tests and offline development.

The API process owns a PostgreSQL advisory lock so only one FinCheck runtime can use the schema at a time; maintenance commands refuse to run while it is held. PostgreSQL requires TLS with certificate verification. Reconnectable read-through caching is invalidated on every write in the runtime; direct database edits require stopping the runtime and restarting it. To migrate between databases, stop the runtime, take a backup, and use Supabase's backup/restore or `pg_dump` tooling.

Run `npm run test:postgres` to exercise the real PostgreSQL adapter. It starts a disposable loopback Postgres container (Docker required), applies the schema, and runs account, ledger, learning, assistant and adapter tests. Normal `npm test` stays SQLite-only and never calls the hosted project.

## Language and app installation

Indonesian is the default. **ID | EN** switches the interface without changing records, IDR currency, lesson IDs or learning progress. The device stores only the non-sensitive locale; signed-in preferences also persist on the account.

**Install app** adds a PWA shortcut/window to your device. It uses the same account and database as the website. Public assets can load offline; private API responses are never service-worker cached. Financial writes and Ask FinCheck require server connectivity. Offline financial synchronization and push notifications are not implemented.

## Account recovery

Email verification/recovery requires a verified Resend sender, `MAIL_API_KEY`, `MAIL_FROM` and `PUBLIC_ORIGIN`. Without configuration the interface explains that email recovery is unavailable.

The filesystem owner of a local installation can generate a private single-use, 30-minute reset link:

```powershell
npm run account:recover -- your-email@example.com
```

Open the terminal's printed link and choose a new password. This does not reveal the previous password or send email. Reset revokes old sessions and preserves financial records. This maintenance command is disabled in production. Never share or commit reset links.

If the app reports an incompatible server, stop old FinCheck processes, restart `npm run dev`, then refresh. API v5 requires matching frontend and backend builds. See the [handover](docs/HANDOVER.md#troubleshooting).

## Verification

```powershell
npm run typecheck
npm test
npm run build
```

The [QA guide](docs/QA.md) covers desktop and mobile browser tests, retrieval evaluation, and the V1 release results.

## Deployment and remaining work

For [Vercel with Supabase Auth and PostgreSQL](docs/DEPLOYMENT.md#vercel-and-supabase-auth), use `npm run build:vercel`. This packages the site and API together. The standalone server below uses local password authentication.

Use a single Node service with HTTPS. The managed **Supabase PostgreSQL** database provides durable storage when `FINCHECK_DATABASE=supabase`; `DATABASE_PATH` remains the fallback for local SQLite runs. The provided Docker definition has not been built/deployed in this environment. Actual email delivery, production hosting, scheduled off-host backups and operational monitoring still require configuration and verification. If using SQLite, never place the file on an ephemeral host or a multi-writer network filesystem.

The public education corpus uses original bilingual passages with verified OJK, Bank Indonesia and LPS references. See [the source registry](docs/FINANCIAL_KNOWLEDGE_SOURCES.md).

## Documentation

- [Handover](docs/HANDOVER.md) and [product specification](docs/PRODUCT_SPEC.md)
- [System design and requirements overview](docs/SYSTEM_DESIGN.md)
- [Architecture and privacy](docs/ARCHITECTURE.md) and [financial accounting](docs/FINANCIAL_ACCOUNTING.md)
- [Financial sources and research](docs/FINANCIAL_KNOWLEDGE_SOURCES.md)
- [Verification](docs/QA.md) and [deployment](docs/DEPLOYMENT.md)
- [Contributor rules](AGENTS.md) and [design references](DESIGN.md)

Keep `.env`, databases, backups, generated QA output and recovery links out of Git. Compatibility names `data/ruang.sqlite` and `ruang_session` are intentional; renaming them casually can disconnect existing users from their data.
