# Implementation Log: Doc errors from the fourth check

| | |
| --- | --- |
| Date | 10 December 2026 |
| Branch | `docs/fix-doc-errors`, from `feat/guide-gaps` |
| Scope | The 13 doc errors in `GUIDE-CHECK.md` section 5, and the docs for what `feat/guide-gaps` added |
| Code | Comments and docs only (one comment header in `audit.repository.js`) |

---

| # | Error | Fix |
| --- | --- | --- |
| 1 | Old test counts; old table and row counts. | README and RUN-AND-TEST: 269 unit, 102 API, 131 integration (127 without ClamAV). Backend README: 118 tables, 57,858 rows; 5,896 rows reference-only (the numbers the database README checked in Oracle). |
| 2 | D01 and ADR 0001 said the schema version is checked; it was a list of columns. | True now (`feat/guide-gaps` item 1). D01 now says what is compared and with what. |
| 3 | D10 said prices are seeded per run. | The draws come from stable ids (dataset, instrument, date, sequence), so a day can be replayed. |
| 4 | `keputusan-backend.md` said matching needs `ORDER_SUBMISSION` and `MARKET_DATA` on. | Accepted orders keep matching while either is off (guide 20.2); without `MARKET_DATA` they wait for a fresh quote. Checked in `matching.job.js`: it reads neither switch. |
| 5 | Backend README said two workers never repeat work; the price feed could. | The feed was fixed in `fix/small-bugs` (it locks the daily bar); the sentence now says so. |
| 6 | The fee text said 0.15%. | Backend README, D10 and `keputusan-backend.md`: the newest `SIM-FEE` in force when the order is placed; v1 0.15% buy until 31 December 2026, v2 0.13% from 1 January 2027. |
| 7 | "ADMIN sees every case". | The list shows queue, mine or both, for ADMIN too; ADMIN can open any case by id. |
| 8 | "Invisible characters are removed" without saying which. | The full list, and that the zero-width joiner is kept for emoji. |
| 9 | `COMMUNITY_REPLY` "optional" while it could not be switched off. | It can since `fix/small-bugs`; the line now says how. |
| 10 | `documents.service.js` said the cleanup job was "left for later". | Already gone from the code; nothing to change. |
| 11 | OpenAPI: logout without 403, refresh without 400, cancel example `expectedVersion: 0`, descriptions cut at a comma. | Added `403 ORIGIN_NOT_ALLOWED` and `400`; the example is 1 with a note. 33 flow-style descriptions were cut at a comma (YAML read the rest as extra keys, not 13 as first counted); all are quoted now, and a parse finds none left. |
| 12 | `.env.example` described the sign-in limit wrongly; the `audit.repository.js` header was out of date. | One counter per IP for register, login and login/verify. The header lists every audit action, grouped. |
| 13 | D09 and D11 cited tests that do not prove them; D13 and README section 9 did not say the AI assistant is unbuilt. | D09 and D11 name the tests that do (TRADE-06, 08, 09, 13, 15). D13 and the known limits say no AI routes, provider or retrieval exist. |

**Also documented** (backend README section 6m, the endpoint table and the CI table): schema check, token key change, SMTP sign-in, bounced addresses, push behind `PUSH_ENABLED`, incidents, staff user tools, request ids on log lines, streamed downloads, `marketCheck`, the new status-page counts and the secret scan. The known limits no longer say push is not built.

## Checks

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 269 unit and 102 API tests pass |
| `npm run check:openapi` | 128 operations, 128 routes: pass |
| Cut-off descriptions in `openapi.yaml` | 0 (parsed with `yaml`) |
