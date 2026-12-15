# FinCheck QA

## Supabase backend verification (16 December 2026)

- `npm run db:migrate` applied the private schema to the hosted Supabase project and created version row `1`. Verification query: 21 tables, RLS enabled on all 21, `anon` and `authenticated` have no `USAGE` on `fincheck_private`.
- `npm run db:import-sqlite -- --student-only` imported **1 user (Test demo)** and **4,593 transactions** across 60 months (December 2021–November 2026). No sessions or account tokens were copied. Hosted ledger and bill-reservation checks passed on the full dataset.
- Hosted browser smoke test passed through the development server: sign-in, dashboard, September 2026 transaction history (net cash flow −Rp180,000), Analytics Bar/Flow switch, Learn, and Ask FinCheck.
- Local PostgreSQL parity suite (`npm run test:postgres`, disposable Docker `postgres:17` container): **30/30** passed, including accounts, ledger edits/corrections, goals, learning progress, grounded answers, ownership checks, migration/trigger constraints, transaction rollback and reconnect behavior.
- Local SQLite suite (`npm test`, upstream Node 22): **80/80** passed.
- Hosted timings measured from this environment (Supabase session pooler, eu-central-1): cold `/api/state` ~5.8 s; warm `state`, `accounts`, `transactions`, `education`, `analytics`, `insights` ~0.3–0.45 s each. A preference write invalidated the cache and was visible immediately. These are single-sample measurements, not a latency guarantee.
- `npm run typecheck` and `npm run build` passed. Retrieval holdout replay (`node --import tsx scripts/evaluate-v1-holdout.ts --release`) passed **12/12** education recall@3, 8/8 unsupported-query rejection, 10/10 structured intents, 10/10 date/category pairs, 5/5 monetary inputs. Median retrieval ~0.9 ms in that run.
- Not yet verified: standalone production server (`npm start`) against Supabase, Supabase dashboard/pg_dump backup restore, public hosting, real email delivery, screen-reader accessibility audit, and multi-replica operation (the single-writer advisory lock is intentional).

## Retrieval evaluation

Local evaluation on 2026-12-09 used public queries and disposable vector indexes. The final corpus contains 26 original passages and 52 localized records, with a 2,914-dimensional local TF-IDF vocabulary.

| Evaluation                                | Result                                                                                                  | Scope                                                                                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original regression queries               | Hybrid Recall@3 40/40. Keyword-only 34/40. Both rejected 12/12 negatives.                               | Known-case fixtures developed alongside the system                                                                                                                     |
| First bilingual holdout, before tuning    | Recall@3 6/12. Rejected 8/8 negatives. Structured intents and date/category pairs each 7/10.            | Separate prompts written by the implementation team                                                                                                                    |
| First holdout replay after fixes          | Recall@3 12/12. Rejected 8/8. Structured intents and date/category pairs each 10/10. Amount inputs 5/5. | Regression evidence after reviewing misses. The OTP item now points to a direct OJK advisory rather than a general investment-scam passage. No questions were removed. |
| Second bilingual education set, first run | Recall@3 10/12. Rejected 7/8 negatives.                                                                 | The release target was missed. Two in-scope paraphrases were missed and a tire-pressure question matched the inflation entry.                                          |
| Second set after tire-pressure guard      | Recall@3 10/12. Rejected 8/8 negatives.                                                                 | The rejection result is a replay after the fix. The two missed phrasings concern diversification and saving a little each payday.                                      |
| Second set after bilingual concepts        | Recall@3 12/12. Rejected 8/8. Structured intents 10/10. Date/category pairs 10/10. Amounts 5/5.         | Reviewed concept phrasings added for concentration risk and payday saving; no questions removed. Measured again during Supabase backend verification.                 |

The last local replay measured about **0.23 ms median** and **0.41 ms p95** for in-process retrieval across 20 prompts. This excludes startup, networking, page load and response construction. This small sample does not estimate real-world performance. The same implementation authored and scored the fixtures. Independent human review and a larger representative evaluation are still pending.

```powershell
node --import tsx scripts/evaluate-knowledge.ts --live-index
node --import tsx scripts/evaluate-v1-holdout.ts
node --import tsx scripts/evaluate-v1-holdout.ts --release
```

Financial accuracy and privacy checks run separately in [Grounded Assistant tests](../tests/grounded-copilot.test.ts) and [demo isolation tests](../tests/v1-demo.test.ts).

## V1 release verification

| Check                                                 | Observed result                                                                                                                                                                                                                                                   |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean package installation                            | `npm ci --offline --include=dev` passed in a separate scratch directory                                                                                                                                                                                           |
| Type checking and production build                    | Passed                                                                                                                                                                                                                                                            |
| Automated tests                                       | 68 passed. Provider-only tests were replaced or retired with the provider path, while ledger, authentication, isolation, learning, localization, simulation and retrieval coverage remained.                                                                      |
| Browser verification                                  | Chrome at 1440 px in English and 390 px in Indonesian. Full synthetic demo via production startup and regular account UX via development startup passed.                                                                                                          |
| PWA                                                   | Manifest advertised standalone display. The production service worker controlled a Chrome page, cached the public shell and icons, and left API URLs out of its caches. OS install dialogs were not tested.                                                       |
| Production startup and persistence                    | Local production health returned API v4 and hybrid knowledge status. A synthetic account and its exact Rp40,000 reserve survived a restart. An integrity-checked backup restored into a separate disposable database preserved the session, revision and reserve. |
| Public HTTPS, hosted persistence, monitoring and mail | Pending host and operator setup. No live URL or production deployment identifier exists.                                                                                                                                                                          |

## Reproduce the release checks

Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build`. To exercise PostgreSQL, install Docker and run `npm.cmd run test:postgres` (it starts and removes its own loopback container). Start the development or production server with `DATABASE_PATH` and `FINCHECK_KNOWLEDGE_DIR` pointing to disposable locations for SQLite, or with the Supabase variables in `.env` for the hosted backend. Never run test scripts against the live hosted database; use a disposable local project/container.

Use Playwright with Chrome. Set `PLAYWRIGHT_MODULE` to the installed Playwright `index.mjs` and `QA_BASE_URL` to the disposable frontend URL.

- Run `node scripts/v1-demo-browser-qa.mjs` for the seeded demo, income, expense corrections, goals, source-linked education, follow-ups, language changes and demo reset. Set `QA_CHECK_PWA=1` against the production build. This script expects a Chrome channel; in a Playwright install without system Chrome, supply the browser executable or use a test runner configured with the installed Chromium.
- Run `node scripts/ux-browser-qa.mjs` for the registered-account workflow and `node scripts/grounded-browser-qa.mjs` for source citations and exact purchase calculations.
- See [deployment and recovery](DEPLOYMENT.md) for persistence and public smoke testing.

Local loopback browser samples ranged from 114–136 ms to open the dashboard through its first insight, 9–16 ms for the insights API, 12–18 ms to confirm income, and 6–11 ms to save an expense. In the same pass, personal replies took 49–60 ms, education replies 57–58 ms, and the cash purchase clarification and result each took 44–52 ms. The browser sampled two to six operations per workflow. These ranges include local browser interaction where applicable and do not estimate hosted latency.
