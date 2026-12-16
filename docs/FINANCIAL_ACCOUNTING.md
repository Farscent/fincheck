# V2 financial accounting and planning

## Accounts

Accounts record where money sits; the pots (essentials, emergency, flexible, unallocated and goals) record what it is for. A transaction's effect on its account is the sum of its pot deltas (income `+amount`, expense `-amount`, opening balance `+amount`). Account-to-account transfers and card payments live in `account_transfers`, are zero-sum, and never touch a pot.

Invariant, checked in tests and by `assertLedger` for ownership: the sum of every account's tracked movements equals the sum of the pot vector (recorded funds). Credit cards are negative while owed. `opening_owed` is debt from before tracking: it is part of net worth and the card's owed amount but not of recorded funds. A new asset account's opening balance is recorded as an `opening_balance` adjustment into unallocated funds so the invariant holds. Rows without an account (older history, seeds) belong to the user's default account; the first accounts request assigns them explicitly.

Net worth is assets minus card debt. Its change compares against the end of the previous month and is withheld until the book has activity before the month.

## Continuous ledger

`accounts.state` contains materialized envelopes and goals. `transactions` contains the continuous financial ledger. Every command uses a database transaction (`BEGIN IMMEDIATE` on SQLite; `BEGIN` with a single PostgreSQL connection and advisory runtime lock on Supabase); it validates ownership, matches the command fingerprint, checks ledger/envelope reconciliation, applies the operation, records its exact envelope deltas, checks reconciliation again, saves state and an immutable event, then commits. Exceptions roll back all records. Client-supplied or model-supplied user IDs are never authoritative.

External income adds money; external expenses subtract it. Envelope and goal transfers sum to zero. Income allocations are internal subdivisions of the same receipt, never extra income or spending. Savings allocation reporting is net reserve movement from income allocations and internal transfers, separate from external cash flow. Emergency/goal withdrawals recorded as spending are external expenses. Amounts and deltas are integer IDR; no translated identifiers or formatted strings are stored as money.

For any month: **opening balance + received income - paid expenses + opening adjustments = closing balance**. Reserve allocations are already part of that total. Months are filtered views, not independent accounts. Estimated/legacy/incomplete records are disclosed. No claim of bank reconciliation or complete historical knowledge is made. Percentages are omitted for non-positive baselines or incomplete periods.

## Dates and migration

`transaction_date` is a date-only event date; `created_at` and `updated_at` are UTC timestamps. Jakarta is the explicit date/formatting timezone; configurable per-user timezones are not implemented. Only present/past transactions post. Future obligations belong to bills.

On first V2 open, existing on-disk accounts receive a consistent `.pre-v2-<timestamp>.sqlite` backup before ledger conversion. Migration derives income/expense rows from immutable events, marks dates inferred in Jakarta as estimated, then adds an explicit residual opening adjustment that preserves each existing envelope and goal exactly. A `ledger_origins` marker makes migration idempotent. Existing filenames, users, passwords, sessions, events, balances, goals, preferences and lesson IDs remain. Do not run an old server against a migrated database: divergence is rejected with `LEDGER_MISMATCH`, never silently repaired. Stop old processes, back up, and investigate their writes.

Backdated receipts use current available funds to create a reviewed allocation; they do not reconstruct a fictional historical financial state. Historical reports use the actual event date. Incomplete earlier history can produce negative recorded balances; this is disclosed rather than fabricated away.

## Corrections

Preview executes under a savepoint and rolls back. Confirmation checks account revision and transaction version, audits before/after records and soft-voids when requested. Metadata-only edits preserve funding. Expense deletion restores the affected sources; undoing a settled uncovered amount or restoring funds to a deleted goal returns the relevant amount to unallocated funds. Reducing or deleting income can reverse its original credits, then use non-protected available funds; any remainder is explicitly uncovered. The adaptive edit preview shows changed funds and bill impact; consequential savings reductions and new uncovered amounts require acknowledgment. Where the new funding treatment differs from historic deltas, a zero-sum entry reconciles the ledgers without affecting monthly income or expenses.

A linked expense records the exact reservation consumed (`reservation_used`). An edit restores that amount before applying the replacement; a void restores it subject to the current remaining bill. Entries created before reservation provenance default to zero. A change that cannot preserve protected bill reservations fails atomically. The legacy strict correction and transfer APIs remain for compatibility; there is no standalone transfer form.

Immutable event plans are historical snapshots. Current reports and the planning endpoint recalculate from current inputs. A past snapshot is never rewritten as if it originally knew later corrections. Updated income allocations still require explicit confirmation.

## Unallocated funds, uncovered spending and goals

- Each expense debits the user-selected source, optionally uses unallocated funds, and records any acknowledged remainder as uncovered spending. Recorded balance is the sum of positive allocations and unallocated funds less uncovered spending. Uncovered spending is a planning deficit, not an inferred credit account or debt contract. Safe-to-spend also deducts uncovered spending; receipt previews show the portion that covers it first.
- Allocation edit inputs are proposed balances. The unallocated remainder is derived; it cannot be negative. Guardrails protect existing bill reservations, require acknowledgment for essential/emergency/goal reductions with impact, and prohibit spending protected savings by default. Users can release allocations and explicitly cover a previously uncovered expense without posting a second expense.
- Archived savings stay allocated and do not receive new recommended contributions. Completed goals also stop receiving recommendations. Deleting a goal persists a zero-funded tombstone and atomically releases its reserve to unallocated funds. The original goal ID survives in historic deltas and receipt snapshots. Revision checks invalidate pending previews.
- No SQLite schema migration is required for the UX update. Optional JSON fields extend the existing account snapshot; absent fields use legacy defaults. Existing tables, sessions, IDs and records are preserved. Back up before any rollout; avoid running old and new builds against the same database concurrently.
- The Supabase version stores the same tables in `fincheck_private` with bigint money columns, text JSON payloads and an `events.rowid` identity column to preserve original event order. `npm run db:import-sqlite` copies accounts into an empty schema only after validating ledger and reservation invariants on a temporary upgraded snapshot. It does not copy sessions or reset tokens. Refer to [deployment](DEPLOYMENT.md) for the connection and backup procedure.

## Recurring obligations

Bills are definitions plus deterministic occurrence IDs `billUUID:YYYY-MM-DD`. One-time, weekly, monthly and yearly recurrence are anchored to the original day; short months clamp to their last day and leap-year anniversaries recover. Instances are derived rather than repeatedly inserted. Supported financial dates are 1900–2100. Definitions can be ended; schedule/amount corrections currently use end-and-recreate, preserving old instances and payment links.

Funding (`unfunded`, `partial`, `funded`, `not_needed`) and payment (`upcoming`, `partial`, `paid`, `overdue`) are separate. Reservations are a protected subset of essential funds, not another balance. Linking an expense reduces the outstanding amount once and consumes its reservation; unlinked spending cannot spend other bill reserves. Increasing a reservation or paying must fit existing essential funds. Reservations cannot exceed the unpaid bill.

## Adaptive planning

Keep the original deterministic allocator and its starter emergency-buffer policy. Priorities remain essentials, emergency resilience, goals, flexible spending. The configured monthly essential estimate includes named bills. For the planning horizon, essential funding is:

`max(0, max(estimated period essentials - already paid current-period needs, unpaid bills due in period) + overdue obligations before period - (existing essential envelope - reservations outside the period))`.

Outstanding includes overdue unpaid bills. Linked payments for bills due outside the horizon are not subtracted from current living needs. Payments for bills due within the horizon are counted once even if prepaid before it. Unlinked essential expenses are counted by actual transaction date. Income simulations reuse this same obligation-aware planning context. Safe-to-spend/purchase estimates reduce flexible funds by outstanding essential funding needs, without moving any reserve. Already paid expenses and funded envelopes reduce requirements. Bill reservations do not create extra money. This inclusive-estimate rule avoids adding the same rent twice; users must enter a realistic total essential estimate. Optional subscriptions should be reviewed when selecting obligations.

The period ends before the next expected income date when known, otherwise uses the configured 1–365-day horizon. Repeated current-period receipts reuse the period; earlier spending reduces remaining needs. Expected income is displayed only. Contribution percentages configure surplus allocation; the starter buffer still takes precedence. Goals use the original priority/deadline order. A shortfall stops new optional allocations. The app never automatically withdraws emergency or goal funds.

Limits: the 30-day proration is an assumption, not a prediction; long horizons and omitted expenses can distort estimates. Current monthly view and income-event plan complement each other. No monthly reset, banking sync, debt amortization engine, financial impact guarantee or automated money transfer exists.
