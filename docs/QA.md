# FinCheck QA

## Retrieval evaluation

Local evaluation on 2026-12-09 used public queries and disposable vector indexes. The final corpus contains 26 original passages and 52 localized records, with a 2,914-dimensional local TF-IDF vocabulary.

| Evaluation                                | Result                                                                                                  | Scope                                                                                                                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Original regression queries               | Hybrid Recall@3 40/40. Keyword-only 34/40. Both rejected 12/12 negatives.                               | Known-case fixtures developed alongside the system                                                                                                                     |
| First bilingual holdout, before tuning    | Recall@3 6/12. Rejected 8/8 negatives. Structured intents and date/category pairs each 7/10.            | Separate prompts written by the implementation team                                                                                                                    |
| First holdout replay after fixes          | Recall@3 12/12. Rejected 8/8. Structured intents and date/category pairs each 10/10. Amount inputs 5/5. | Regression evidence after reviewing misses. The OTP item now points to a direct OJK advisory rather than a general investment-scam passage. No questions were removed. |
| Second bilingual education set, first run | Recall@3 10/12. Rejected 7/8 negatives.                                                                 | The release target was missed. Two in-scope paraphrases were missed and a tire-pressure question matched the inflation entry.                                          |
| Second set after tire-pressure guard      | Recall@3 10/12. Rejected 8/8 negatives.                                                                 | The rejection result is a replay after the fix. The two missed phrasings concern diversification and saving a little each payday.                                      |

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

Run `npm.cmd run typecheck`, `npm.cmd test`, and `npm.cmd run build`. Start the development or production server with `DATABASE_PATH` and `FINCHECK_KNOWLEDGE_DIR` pointing to disposable locations. Use Playwright with Chrome. Set `PLAYWRIGHT_MODULE` to the installed Playwright `index.mjs` and `QA_BASE_URL` to the disposable frontend URL.

- Run `node scripts/v1-demo-browser-qa.mjs` for the seeded demo, income, expense corrections, goals, source-linked education, follow-ups, language changes and demo reset. Set `QA_CHECK_PWA=1` against the production build.
- Run `node scripts/ux-browser-qa.mjs` for the registered-account workflow and `node scripts/grounded-browser-qa.mjs` for source citations and exact purchase calculations.
- See [deployment and recovery](DEPLOYMENT.md) for persistence and public smoke testing.

Local loopback browser samples ranged from 114–136 ms to open the dashboard through its first insight, 9–16 ms for the insights API, 12–18 ms to confirm income, and 6–11 ms to save an expense. In the same pass, personal replies took 49–60 ms, education replies 57–58 ms, and the cash purchase clarification and result each took 44–52 ms. The browser sampled two to six operations per workflow. These ranges include local browser interaction where applicable and do not estimate hosted latency.
