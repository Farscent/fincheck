# FinCheck system design and requirements

FinCheck is a planning tool, in Indonesian and English, that helps people decide what to do with money when it arrives: essentials first, then an emergency fund, then goals. People enter their own records. It is not a bank or a wallet, and it never moves real money.

This is the high-level overview. For detail, see the [product specification](PRODUCT_SPEC.md), [accounting rules](FINANCIAL_ACCOUNTING.md), [architecture and privacy notes](ARCHITECTURE.md) and [deployment guide](DEPLOYMENT.md).

## System overview

The browser talks to a single Node process. That process (Express 5, API v5) serves the app, checks every request, does the calculations and owns the databases.

```mermaid
flowchart TB
    subgraph browser["Browser"]
        ui["React 19 web app<br/>Indonesian and English"]
        sw["Service worker<br/>caches public files only"]
    end

    subgraph node["One Node process"]
        static["Built web app files"]
        demo["Demo router"]
        gate["Request gate<br/>safe headers<br/>same site and JSON<br/>rate limits<br/>session to user"]
        routes["Routes, with input checks<br/>income and spending<br/>plan, goals, bills<br/>accounts, cards, limits<br/>learning, settings<br/>sign-in, recovery"]
        ask["Ask FinCheck"]
        calc["Shared calculations<br/>whole rupiah only"]
        write["Write transaction<br/>all or nothing"]
    end

    demodb[("Demo workspaces<br/>in memory, two hours")]
    ledger[("Private ledger<br/>SQLite file")]
    index[("Public knowledge<br/>SQLite search index")]
    mail["Resend email<br/>optional"]

    static -->|"HTML, JS, CSS"| sw
    sw -->|"public files, also offline"| ui
    ui -->|"JSON to /api"| demo
    demo -->|"demo visits"| demodb
    demo -->|"everyone else"| gate
    gate -->|"signed-in user"| routes
    gate -->|"signed-in user"| ask
    routes -->|"calculates"| calc
    ask -->|"calculates"| calc
    routes -->|"changes money"| write
    write -->|"writes"| ledger
    routes -->|"reads"| ledger
    ask -->|"reads, with permission"| ledger
    ask -->|"searches"| index
    routes -.->|"account email, if set up"| mail
```

- Sign-in, registration and recovery run before the session step, because the person has no session yet.
- Each demo visitor gets a separate copy of the app, with the same checks, routes and calculations, running on its own in-memory database.
- Category limits, language and learning progress are saved directly, outside the money write transaction.
- Resend is the only outside service. There is no bank connection and no AI model.

| Part                                  | Where to start in the code                                                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Startup, request gate and main routes | [server/index.ts](../server/index.ts) · [server/app.ts](../server/app.ts) · [server/demo.ts](../server/demo.ts)                           |
| Ledger, accounts and bills            | [server/ledger.ts](../server/ledger.ts) · [server/accounts.ts](../server/accounts.ts) · [server/obligations.ts](../server/obligations.ts) |
| Shared calculations                   | [shared/finance.ts](../shared/finance.ts) · [shared/accounts.ts](../shared/accounts.ts)                                                   |
| Ask FinCheck                          | [server/copilot/answer.ts](../server/copilot/answer.ts) · [server/copilot/knowledge-search.ts](../server/copilot/knowledge-search.ts)     |

## Saving a money record

Recording income or an expense, editing an entry, moving money and funding a goal all use the same steps, inside one SQLite transaction. A record is saved completely or not at all.

```mermaid
flowchart TB
    start["Request with an ID"] --> repeat{"ID seen before?"}
    repeat -->|"yes, same request"| first["Return the first result<br/>save nothing new"]
    repeat -->|"no"| check1["Reconcile: ledger matches saved balances"]
    check1 --> apply["Apply the change"]
    apply --> bills["Check that money reserved for bills is still covered"]
    bills --> record["Record the dated entry and its effect on the pots"]
    record --> check2["Reconcile again: ledger matches new balances"]
    check2 --> save["Save balances, event and request ID"]
    save --> commit["Commit"]
    repeat -->|"yes, different request"| back["Roll back<br/>records stay as they were"]
    check1 & apply & bills & check2 -.->|"fails"| back
```

## Accounts and pots

Accounts say **where** money is: cash, savings, debit or credit card. Pots say **what it is for**: essentials, emergency, goals, flexible or unallocated. Both describe the same money, so their totals must always match. Automated tests check that rule. The server also refuses any write where the ledger and the pots disagree.

An example with made-up amounts:

| What happened              | Accounts                        | Pots                                                                           | Counts as spending?         |
| -------------------------- | ------------------------------- | ------------------------------------------------------------------------------ | --------------------------- |
| Received Rp5,000,000       | Savings +5,000,000              | Essentials +2,500,000, emergency +1,500,000, goals +500,000, flexible +500,000 | No, it is income            |
| Bought something on a card | Credit card −200,000            | Flexible −200,000                                                              | Yes, on the day of purchase |
| Paid the card              | Savings −200,000, card +200,000 | No change                                                                      | No, already counted         |
| Withdrew cash              | Savings −800,000, cash +800,000 | No change                                                                      | No, only moved              |
| **Total afterwards**       | **Rp4,800,000**                 | **Rp4,800,000**                                                                |                             |

## Ask FinCheck

Fixed rules on the server work out what a question is about. Answers are built from records, calculations or written passages, and the assistant cannot change any record.

```mermaid
flowchart TB
    q["Question, in either language"] --> rules["Rules find the topic,<br/>dates, category<br/>and rupiah amount"]
    rules -->|"about your money"| consent{"Permission given<br/>with this question?"}
    consent -->|"yes"| records["Your records and<br/>shared calculations"]
    consent -->|"no"| off["Explains that access<br/>to records is off"]
    rules -->|"about money in general"| passages["Up to two passages<br/>with links to sources<br/>such as OJK"]
    rules -->|"about using FinCheck"| help["Same guidance as the Help page"]
```

If a detail such as the period is missing, it asks. Follow-up details stay in memory for up to 15 minutes.

## Requirements

FinCheck should help someone answer five questions: can I afford essentials, how much to keep for emergencies, how much can go to goals, how much is safe to spend, and why.

### Features

| Area               | What it must do                                                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in and setup  | Register, sign in and out, recover an account. Setup is optional and can be replayed. New accounts start empty.                                                              |
| Income planning    | Preview a recommended split, then accept it, change it or leave the money unallocated. Show a shortfall plainly when income does not cover essentials.                       |
| Transactions       | One Add transaction flow with category, amount, date and account. Monthly history with edit and delete. Overspending can still be recorded, with the uncovered amount shown. |
| Accounts and cards | Cash, savings, debit and credit cards. Move money, pay a card, and see what is owed, when it is due and net worth.                                                           |
| Bills              | One-time and recurring bills. Being funded and being paid are tracked separately.                                                                                            |
| Goals              | Create, edit, add to, release, complete, archive or delete. Deleting returns the savings to unallocated money.                                                               |
| Spending views     | Categories, daily calendar, comparison with last month, and yearly charts. Category limits remind; they never block.                                                         |
| Learning           | Ten lessons in four paths, with quizzes and saved progress.                                                                                                                  |
| Ask FinCheck       | Questions about records, what-if calculations and sourced education.                                                                                                         |
| Demo               | Try the app with sample data, without registering. Reset or leave at any time.                                                                                               |
| Settings           | Edit the profile, switch language, export all personal data.                                                                                                                 |

### Qualities

| Quality              | Requirement                                                                                                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Correct money        | Whole rupiah only. Recommendations never move money without approval, and using emergency or goal savings needs explicit consent.                                                    |
| Privacy and security | Each record belongs to one user, taken from the session. Passwords are hashed with scrypt. Sessions use HttpOnly cookies and last seven days. Requests from other sites are refused. |
| Two languages        | Every screen, error and lesson in Indonesian (default) and English. Switching never changes records.                                                                                 |
| Accessible           | Keyboard use, visible focus, labelled controls, 44px touch targets and reduced motion, on phone and desktop.                                                                         |
| Offline              | The public app shell opens offline after a first visit. Saving records and asking questions need a connection.                                                                       |
| Operations           | One HTTPS address, a durable disk, tested backups and a health check. Production registration is closed by default.                                                                  |

### Out of scope

Payments, bank connections, credit scoring, personal investment advice, and automatic transactions.

## Trade-offs

| Choice                       | What it gives                                                   | What it costs                                                                      |
| ---------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| One process with SQLite      | Simple to run, and a money change is one local transaction      | One server only. Growing past it needs a different database and shared rate limits |
| Manual entry                 | No bank credentials or bank access                              | Balances are only as accurate as what people record                                |
| Rules instead of an AI model | Exact amounts, no outside service, questions stay on the server | Understands fewer phrasings                                                        |
| Short-lived data in memory   | Demos and assistant follow-ups never reach the private ledger   | A restart clears them, along with rate limits and any unsent account email         |

## Status on 15 December 2026

It works locally. It is not ready for the public yet.

**Working**

- All 79 automated tests and the type check pass on `dev`.
- The production build passed in the [12 December sprint report](SPRINT_ACCOUNTS.md).
- Backup and restore worked on disposable databases.

**Still open**

- No public hosting. The Docker image has not been built or deployed.
- Email delivery, scheduled off-site backups and monitoring are not set up.
- Education search found the right source for 10 of 12 test questions, below the 90% target. See the [QA guide](QA.md).
- Ask FinCheck cannot yet answer questions about a specific account or card balance.
- No full accessibility audit with a screen reader.
