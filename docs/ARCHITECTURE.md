# FinCheck V1 architecture

FinCheck is a bilingual hybrid retrieval-based financial intelligence system combining authenticated financial data retrieval, deterministic calculations, curated financial knowledge, and localized response construction.

```mermaid
flowchart LR
    Browser["React PWA"] --> API["Same-origin Express · API v5"]
    API --> Secure["Session, consent and schema validation"]
    Secure --> Engine["Deterministic financial engine"]
    Engine --> Ledger["Private ledger · Supabase PostgreSQL schema"]
    Engine -.-> SQLite["Optional local SQLite backend"]
    Secure --> Demo["Isolated temporary demo SQLite"]
    Secure --> Ask["Typed Ask FinCheck queries"]
    Ask --> Engine
    Ask --> Index["Public SQLite vectors · bilingual TF-IDF and cosine fusion"]
    Index --> Answer["Localized text, exact amounts, and cited sources"]
    Engine --> Answer
```

API v5 retains the preexisting financial database, session cookie and account checks. Its legacy Assistant endpoint returns local plan/help responses. Legacy inference and draft endpoints return HTTP 410. Ask FinCheck holds only the validated financial query parameters and selected goal IDs in server memory for 15 minutes. Every request rechecks consent and the authenticated session. Demo workspaces use separate in-memory SQLite databases with a two-hour expiry and no access to registered accounts.

## Services and data

- React and Vite provide the UI. The Express API serves the built UI and same-origin JSON in production. The supervised development launcher keeps both processes attached and validates PORT and FRONTEND_PORT. The shared API client distinguishes proxy errors, invalid responses and version mismatches.
- The private PostgreSQL database (or SQLite in local fallback mode) stores per-user financial records, accounts, transfers, limits, learning progress and locale preferences. The Supabase schema is `fincheck_private`; it is not exposed through Supabase Auth/PostgREST. Row-level security is enabled and schema/table privileges are revoked from `anon`, `authenticated` and `service_role`. The server connects over a TLS-verified session-pooler connection, holds a PostgreSQL advisory lock for the single FinCheck runtime, and performs multi-statement commands in real database transactions. A read-through cache inside that runtime is cleared on every write; direct external edits require a runtime restart. The public SQLite vector file is versioned separately and rebuilt at startup from source-linked passages. The public search uses bilingual TF-IDF, exact cosine similarity, keyword rank fusion and a keyword fallback.
- Locale preferences are separate from financial revisions. Use the paired UI dictionaries and shared locale resources for complete Indonesian and English labels, messages and lessons. Display whole-rupiah amounts in the active locale and store integer amounts. Keep financial and lesson identifiers stable.
- The ledger records one dated transaction and its allocation changes atomically, using revision checks and idempotent command IDs. See [financial accounting](FINANCIAL_ACCOUNTING.md) for reserve funding, corrections and migrations.

## Security and privacy

- Private routes derive identity from expiring HttpOnly, SameSite cookies with hashed session tokens. Passwords use scrypt with per-account salts. Enable Secure cookies on HTTPS. JSON writes enforce the request origin or Fetch Metadata policy before business logic, and rate limits cover authorization and question endpoints. Keep the database connection URL, password and CA files off the client and out of logs; only the server-side PostgreSQL connection is used for private data.
- The public demo uses a separate cookie and separate in-memory SQLite database for each visitor. The demo cannot accept real-account sign-in, registration, or recovery requests. It expires after two hours, supports explicit reset and exit, and is limited to 48 active workspaces and 300 write requests per workspace. Starting a demo clears the real session cookie in that browser. A restart clears demos and leaves the private ledger intact.
- Assistant consent is evaluated on every personal query. Validated follow-up parameters are kept in memory for at most 15 minutes per session. Raw questions are neither used as training data nor sent to an inference service. Private records are outside the public education index, and the service worker bypasses all API requests.
- The application validates revisions, integer rupiah, session ownership, and financial command payloads. Demo and regular write paths use the same ledger and calculators.
- Production closes new account registration by default. Public demo operation does not establish readiness for unrestricted real financial data. Verify host access controls, encrypted storage, email recovery, backup retention, monitoring, and incident procedures before opening signup. Keep all databases and backups outside the repository and build context.

[Deployment, recovery and backups](DEPLOYMENT.md)
