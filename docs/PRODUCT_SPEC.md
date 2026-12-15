# FinCheck — Adaptive Financial Copilot

## Vision

“Turn every income event into an adaptive financial plan: cover essentials first, build resilience second, then fund the goals that matter.”

Help everyday Indonesians translate financial access into decisions, emergency preparedness, and sustainable habits. This is a planning tool, not a wallet, bank, investment broker, or substitute for adequate income.

## Five questions

1. Can I afford essential expenses?
2. How much should I reserve for emergencies?
3. How much can I allocate to financial goals?
4. How much can I safely spend?
5. Why does this decision fit my situation?

## Scope and acceptance criteria

- Email/password registration and login, logout, session expiry, isolated persistent financial records.
- Onboarding is optional and replayable. It asks only for known starting funds, income frequency and estimated essentials; it includes optional goal ideas, an illustrative split and a first-action shortcut. Completion is saved. A dismissible seven-feature tour and Help are available in both languages.
- Home and Transactions share Add transaction. Record a category, amount and actual Jakarta date with an optional note. Ordinary expenses save in one action; income includes a preview that can be accepted, customized or left unallocated. One confirmation writes the income and split atomically.
- Rupiah fields group digits while typing and editing, using Indonesian dots or English commas. Zero allocations start empty with a zero placeholder, and leaving them empty keeps the allocation at zero. Positive saved or recommended amounts remain visible and editable.
- Expense categories suggest a funding source; users can override it. Using emergency or goal funds requires explicit approval; an expense that exceeds selected funding can still be recorded with a disclosed uncovered amount.
- The selected month shows income, expenses and net cash flow, with rows grouped by date and direct Edit/Delete actions. Account-wide financial history remains continuous. Internal activity is secondary; advanced filters and standalone transfers are absent from the main UI.
- Financial Plan distinguishes current amounts, a calculated recommendation, proposed input and actual cash flow. Users can redistribute real funds and cover prior uncovered spending; essential bill reservations cannot be double-spent. Explain risk instead of requiring the recommended split.
- Goals support optional descriptions and dates, editing, contributions and releases, completion, archiving and deletion. Deletion releases savings to unallocated funds while preserving the financial history; archiving retains the reservation. Target-date estimates are directional, not forecasts.
- Home prioritizes recorded balance, safe-to-spend and one transaction action, with current allocations, bills, emergency savings, goals and a contextual learning suggestion. The mobile nav shows Home, Transactions, Plan, Goals and More.
- Learning modules explain emergency funds, irregular income, debt, and account safety; quiz completion persists.
- Ask FinCheck responds with exact recorded facts, deterministic simulations or cited educational passages. Personal queries require per-question consent. Dashboard insights link to the relevant financial workflow.
- Settings update the profile and planning assumptions, export user data, and support logout.
- Installable manifest and icons; public app shell available offline after a visit. Offline writes and AI calls are disabled; sensitive responses are never cached by the service worker.

## Accounts, cards and spending views

- **Accounts.** Cash, savings, debit and credit-card accounts. A default cash account always exists and starts empty. Each income, expense and opening balance records the account it used (Add transaction has an account picker). Accounts can be edited, archived once empty, and restored. Net worth is account balances minus card debt, based on records, not a bank balance.
- **Credit cards.** Limit, statement day and due day, debt carried in before tracking (counts in net worth, not in plan funds), remaining limit and next due date. A purchase counts as spending when recorded. Paying a card from another account lowers the debt and the source balance and is not new spending; overpaying is rejected.
- **Moving money.** Transfers between accounts and card payments change where money sits, never the plan pots, and can be deleted.
- **Spending views.** Analytics shows the selected month's spending by category as a donut, a daily calendar, today / daily average / comparison with the same days last month, optionally per account.
- **Spending limits.** Optional limits per expense category, set on their own page. Pace compares spending with an even daily rate and reads "on pace", "ahead of pace" or "over the limit". Limits are reminders and never block a record. Home also shows safe-to-spend per remaining day.
- **Bills.** The Bills page keeps funding and payment status, now led by a left-to-pay summary and status pills. Bill options were removed from Add transaction and from Home; a bill payment still records the account it was paid from.

## Non-goals

Payments, bank aggregation, credit scoring, regulated individualized investment advice, fabricated impact metrics, and automatic financial transactions.

## Important assumptions

Financial records are entered by users and must be reconciled against their actual accounts. See the [source registry](FINANCIAL_KNOWLEDGE_SOURCES.md) for research context.

## Validation

Engine tests cover conservation, low/no income, existing reserves, goals, irregular horizons, and rounding. API tests cover authentication, ownership, validation, idempotency, atomicity, and persisted history. Browser verification covers registration/onboarding, income preview and confirmation, goals, learning, settings, offline behavior, and mobile layout. Live Qwen verification requires a user-supplied credential.

## FinCheck bilingual release

FinCheck means Financial Check. Taglines: “Kelola keuanganmu. Siapkan masa depanmu.” and “Check your finances. Build your future.” Both languages cover every implemented user-facing workflow, lesson, validation, empty/offline state, and deterministic explanation. Currency remains IDR. Locale preferences are separate from financial state and learning progress.

Read-only what-if simulations and contextual lesson selection are available. Users record transactions through the existing manual form. Recognized questions about using FinCheck use the same localized guidance as Help.

## V2 implemented scope

Continuous month/year history and atomic edits; recurring bills with reservations and linked payments; current and income-event planning; ten bilingual lessons in four learning paths; Ask FinCheck with deterministic read-only queries; optional account recovery and deployment/backup assets. See [accounting rules](FINANCIAL_ACCOUNTING.md), [QA guide](QA.md) for rules and evidence.

## Source-linked Assistant

With account-record access enabled, the Assistant can look up the first or latest recorded transaction, list transactions for a date, or match part of a saved description. Questions like “Apa transaksi bulanan pertama saya?” use the current Jakarta month. Users can also specify a previous month by name and year in either language. The Assistant uses the signed-in account, skips deleted entries and displays the recorded amount, date and category with a link to history. These lookups run locally in FinCheck.

The Assistant answers supported questions about recorded balances, monthly cash flow and spending, emergency coverage, open bills, goals, and hypothetical income or purchases. Personal answers require enabling use of the current account's records. Purchase and income simulations share server calculations with the manual simulation tools. All answers are read-only.

For a question like “Can I afford a car of 1 billion?”, the Assistant interprets the price in rupiah and compares it with the recorded funds available for a cash purchase. Financing, running costs, and insurance are outside this calculation. General questions such as “How to save money?” can retrieve OJK guidance without using the account's records.

FinCheck searches a bilingual index of original explanations with links to inspected institutional sections. At startup it builds a separate, versioned SQLite file of public vectors. The local encoder combines TF-IDF word and phrase features with bilingual concept matches, then the search fuses exact cosine and keyword ranks. The server returns the original localized passages and citation IDs from deterministic ranking.
