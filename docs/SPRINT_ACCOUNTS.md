# Sprint report: accounts, credit cards and a consistent UI

**Branch** `uiux` (based on `RAGversion` at `21436f3`) · **API contract** v4 → **v5** · **Date** 12 December 2026 · Asia/Jakarta

This sprint added real accounts (cash, savings, debit, credit card), removed the pot picker and bill options from the Add transaction flow, brought in several Worthful-referenced views, and applied one design system to the whole UI. Nothing here has been committed or pushed.

## Decisions made before the sprint

| Topic             | Decision                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| "Pay from"        | The visible choice is now the **account**. The plan pot is still chosen automatically from the category and sits in a collapsed "Counts against" line. |
| Bills             | Bill options were removed from Add transaction and Home. The Bills page stays, reachable from the sidebar and More.                                    |
| Credit cards      | Limit, amount owed, remaining limit, statement day, due day, paying the card from another account.                                                     |
| Worthful elements | Accounts wallet, category limits with pace, spending donut and calendar, net worth.                                                                    |
| Card visuals      | **Generic themed cards, bank name as text.** Explicitly an open discussion; see "Open questions".                                                      |
| Visual direction  | Refine FinCheck's forest-green identity with Apple-style restraint, not a Worthful clone.                                                              |
| Mobile navigation | Home · Transactions · **Accounts** · Plan · More. Goals moved into More and stay reachable from Plan and Home.                                         |
| Delivery          | One sprint. The planned review checkpoint after the backend was replaced by tests (see "Process note").                                                |

## How the money model works

Two views of the same money:

- **Accounts** say _where_ money is.
- **Pots** (essentials, emergency, flexible, unallocated, goals) say _what it is for_.

One invariant ties them together, and it is tested: **the sum of all account movements equals recorded funds (the pot total)**.

- A transaction's effect on its account equals the sum of its pot changes (income `+amount`, expense `−amount`, opening balance `+amount`).
- A **credit-card purchase** lowers the pot immediately and raises what the card owes. It is spending when it happens.
- **Paying a card** or **moving money** between accounts is zero-sum: it changes balances only, never a pot, and is never counted as spending. Overpaying a card is rejected.
- **Debt carried in** before tracking (`opening_owed`) is part of net worth and the card's balance owed but not part of recorded funds.
- A new asset account's **opening balance** is recorded as an `opening_balance` adjustment into unallocated funds, so the invariant still holds.
- **Net worth** = account balances minus card debt, based on records, not on a bank balance. The "vs last month" figure is withheld until there is history before the month.

## What was built

### Data and finance engine

- `server/account-store.ts` (new): tables, migration, default-account logic, account resolution, movement derivation, ownership consistency check.
- `server/accounts.ts` (new): the account, transfer, limits and spending routes.
- `shared/accounts.ts` (new): pure functions for balances, net worth, card due dates (Jakarta), pace, safe-to-spend per day and calendar totals.
- New tables: `money_accounts`, `account_transfers`, `category_limits`. New column `transactions.account_id`.
- Every user always has a default **cash** account that starts empty. Older history is assigned to it on first use.
- `assertLedger` now also fails closed if any record points at an account that is not the user's own.
- Before migrating an existing database, a `.pre-accounts-<timestamp>.sqlite` backup is written (`server/db.ts`).
- Income, expense and edit endpoints accept an optional `accountId`; omitting it uses the default account.

### API (contract v5)

| Method and path                                    | Purpose                                              |
| -------------------------------------------------- | ---------------------------------------------------- |
| `GET /api/accounts`                                | Accounts, figures, net worth                         |
| `GET /api/accounts/:id`                            | One account with its month of activity               |
| `POST /api/accounts`                               | Create (idempotent, atomic with its opening balance) |
| `POST /api/accounts/update`, `/archive`            | Edit; archive or restore                             |
| `POST /api/accounts/transfer`, `/transfers/delete` | Move money, pay a card, delete a transfer            |
| `GET/POST /api/limits`                             | Category limits with pace; set or remove             |
| `GET /api/spending`                                | Donut, calendar and stats, optionally per account    |

Also: `/api/export` includes accounts, transfers and limits; `/api/insights` now reports cards due in 14 days instead of unfunded bills; ten new error codes in both languages.

### Interface

- **Accounts wallet** (`/accounts`): net-worth hero, type filter, per-group figures, "Move money", and the cards. On phones the cards stack with only the top band visible; from 720px they form a grid. Archived accounts are in a disclosure.
- **Account detail** (`/accounts/:id`): figures, actions (add transaction, move money or pay card, edit), month navigation and activity with delete for transfers.
- **Forms on their own routes**: `/accounts/new`, `/accounts/:id/edit` (with a live card preview), `/accounts/transfer` (also pays cards, with "pay in full"), `/plan/limits`.
- **Add transaction**: account chips, "Counts against" collapsed. The funding select opens automatically only when protected funds need approval.
- **Home**: an accounts panel replaces the bills panel; safe-to-spend shows per remaining day; the bill insight became a card-due insight.
- **Analytics**: a monthly spending section (donut, today / daily average / comparison, calendar with intensity, per-account filter, limits) above the yearly charts. A partly finished month is compared with the **same days** of the month before.
- **Plan**: a spending limits panel.
- **Bills**: "Left to pay · % paid" summary, status pills (paid, overdue, today, tomorrow, N days left), details collapsed per bill, planning detail in a disclosure, and an account picker on the payment form.
- **Navigation, search, routes, titles, back links and the Help page** know about the new pages.
- The sample (demo) workspace now includes cash, savings, debit and a credit card with a balance owed, plus current-month spending. It reconciles with the plan and is labelled as sample data.

### Design system

- `src/tokens.css` (new): one set of `--ds-*` tokens for type, space, shape, depth and motion.
- `src/system.css` (new, loaded last): one focus ring, 44px touch targets, pressed states, segmented control, sheet and toast entrance, translucent tab bar, tabular numerals for money, global reduced motion.
- **Audit and snap.** The legacy CSS used 11+ border radii and a dozen near-duplicate font sizes. Radii were snapped to 4 / 6 / 10 / 16 / 22 (61 declarations) and font sizes to a 12 / 13 / 14 / 15 / 16 / 18px scale (53 declarations).
- `DESIGN.md` documents the tokens, the wallet and the Worthful ideas borrowed (its artwork, branding and copy are not reused).

## Verification

| Check                            | Result                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck`              | Clean                                                                                                                                                                                                    |
| `npm test`                       | **79 / 79** pass (was 68). 11 new tests                                                                                                                                                                  |
| `npm run build`                  | Passes                                                                                                                                                                                                   |
| Browser flow (390px, Indonesian) | Create card → spend on it → card owes the right amount → pay in full from debit → overpay rejected with a clear message → set a limit and see pace → edit account → keyboard operates the account picker |
| Screens reviewed                 | Accounts (both languages, both sizes), account detail, Add transaction, transfer, limits, bills, Home, Analytics, Plan, History, login                                                                   |

New tests cover: the default account and starting funds, opening balances and idempotency, card spending and payments leaving pots alone, rejected moves (overpay, insufficient funds, income to a card, archiving rules, last-account rule), **account isolation between users**, edits and deletes moving balances, spending and limit calculations, **migration of a pre-accounts database with a backup**, the sample workspace reconciling, pure date and pace functions, and the new routes.

## Process note

The plan promised a review stop after the backend (phases 1–2) because that is where mistakes would affect balances. You asked to run the plan, so the work continued; the invariant and migration tests stand in for that checkpoint. It is still worth a human read of `server/account-store.ts`, `server/accounts.ts` and the `recordFinancialCommand` change in `server/ledger.ts` before merging.

## Known limits

- **Not committed or pushed.** `package-lock.json` still carries the earlier local npm formatting change and is unrelated to this sprint.
- **Transfers cannot be edited**, only deleted and recorded again. A transfer-edit endpoint was removed because no screen used it and it had no test.
- **Account changes on transactions** are supported by the API and the edit form, but moving a transaction between accounts is not separately previewed.
- **Ask FinCheck** still answers from plan pots. It does not yet answer "how much is on my credit card?". Product help does know about accounts.
- **Onboarding** still records starting funds into the default cash account. A person with several accounts moves the money with "Move money".
- **`scripts/ux-browser-qa.mjs`** and the older browser QA scripts were not updated for the new labels and were not run.
- **Contrast and focus** were reviewed visually and by keyboard on the new screens; a full WCAG audit with a screen reader was not done.
- Legacy `--green`, `--s-*` and `--finance-*` variables still exist alongside `--ds-*`.

## Open questions for the team

1. **Card visuals.** Generic cards are in. Do we want bank-specific looks, or uploaded card photos? Real bank artwork raises trademark questions, and photos of cards are sensitive. Decide with product and legal input.
2. **Opening balance destination.** New account balances land in unallocated funds. Should the person choose the pot instead?
3. **Overdrawn accounts.** Spending that exceeds an account's recorded balance is allowed and recorded; the account goes negative. Should it warn, or require confirmation?
4. **Goals in the mobile bar.** Goals moved to More. Check against real usage.
5. **Retire the legacy tokens.** Worth scheduling a sprint to move the remaining screens fully onto `--ds-*`.

## Files

**New:** `server/account-store.ts`, `server/accounts.ts`, `shared/accounts.ts`, `src/components/Accounts.tsx`, `src/components/account-ui.tsx`, `src/components/Spending.tsx`, `src/tokens.css`, `src/accounts.css`, `src/system.css`, `tests/accounts.test.ts`, this report.

**Changed:** `server/{app,db,demo,insights,ledger,product-help,v2}.ts`, `shared/{api-version,errors,insights}.ts`, `src/{App,main,routes}.tsx`, `src/components/{Analytics,BillsV2,Guide,MoneyPlan,TransactionsV2}.tsx`, `src/{style,studio,finance-ui}.css`, both `ui.json` dictionaries (about 140 new keys each), `public/sw.js` (cache version), `tests/{routes,v1-demo}.test.ts`, and `AGENTS.md`, `DESIGN.md`, `docs/{PRODUCT_SPEC,FINANCIAL_ACCOUNTING,HANDOVER}.md`.
