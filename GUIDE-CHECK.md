# BIONS backend against the developer guide

| | |
| --- | --- |
| Date | Check: 10 December 2026. Status brought up to date: 11 December 2026 |
| Code checked | The check: `main` at `f4406e0` (after PR #22). The status below: branch `docs/fix-doc-errors` at `62fc226`, which holds PR #23, #24 and #25. These were not merged yet on 11 December |
| Guide | `BIONS-Developer-Guide-withNodeandExpress.md` (sections 1–25) |
| How | Four reviewers, one per area (platform and API, trading and money, content modules, operations and tests), read the code against the guide. Their main findings were then checked again in the code. On 11 December each listed fix and addition was looked up in the code, and lint, the OpenAPI check and the unit and API tests were run (all pass). The Oracle tests were not run again that day; `log-guide-gaps.md` records 131 of 131. Where the guide and the schema disagree, the schema wins. |

## 1. Summary

- **Medium bugs: none open.** All medium bugs found in the four checks are fixed: PR #19 (six), PR #20 (one), PR #21 (three) and PR #22 (three).
- **Small bugs: all 25 fixed** in PR #23, except half of number 18 (section 3).
- **Required by the guide but missing: all 13 worked on** in PR #24; three are only partly done, marked "Partly" (section 4).
- **Doc errors: all 13 fixed** in PR #25 (section 5).
- **Still open after this work:**
  - `infra/compose.yml` always sets a ClamAV host. With `UPLOADS_ENABLED=true` and no ClamAV container, uploads end `FAILED`.
  - Push goes to a log, not to FCM or APNs.
  - CI does not scan the image for known vulnerabilities.
  - The startup check covers tables and columns, not constraints, triggers or reference rows.
  - The AI assistant is not built, so its tests (AI-01 to AI-03) do not exist.
  - The items the decision log keeps open on purpose (section 6).
- **Fixed, but not covered by a test** (`log-small-bugs.md`, section 5): the clock per fill in matching, the outbox lease renewal, the market-feed lock, the refresh/logout lock order, the device lock during code entry, and the separate e-mail switch.
- The guide's worked accounting example (9.3) was recomputed with the code's own functions, and every figure matches.

## 2. Status per guide section

| Guide section | Status | Notes |
| --- | --- | --- |
| 1 Product and scope | Partly | Every customer capability has a backend, except the AI assistant. There is no web or mobile app in this repo, only a plan for the web app (`frontend/`). |
| 2 Architecture and technology | Done | Node 24 instead of 26 (decision D02). Direct SQL, no ORM (D03). |
| 3 Repository and module ownership | Done | One folder per module; boundaries in decision 0012. |
| 4 Request lifecycle, validation, errors | Done | A bad `%` in the URL or a dropped request body now gives 400. |
| 5 Configuration, startup, shutdown | Done | Empty number settings get their default, `TRUST_PROXY=true` is refused, and SMTP sign-in works over TLS. |
| 6 Schema and migrations | Partly | A Python generator instead of Flyway (decision 0001). The startup check compares every table and column, not constraints, triggers or reference rows. |
| 7 Transactions and concurrency | Done | Same lock order in the API and the worker, and in refresh and logout. |
| 8 Money, time, identifiers | Done | Exact money in BigInt. Text limits are checked in characters and in bytes. |
| 9 Trading, ledger, settlement | Done | Holds, journals, T+2 settlement, idempotency, reset and valuation follow the guide. An order shows the price data it was checked against, and each fill its settlement date. |
| 10 Authentication and permissions | Partly | Sessions, refresh-token rotation, staff e-mail codes, roles, the staff user tools and JWT key changes are in. External sign-in and account recovery are open (D05). |
| 11 API contract | Done | One error format, paging, `/api/v1`, `Retry-After` on 429 answers and on "database busy or restarting" 503 answers. |
| 12 Input, rate limits, data protection | Partly | The input and rate-limit bugs are fixed (section 3). Retention is open (D16). |
| 12.1 Onboarding, community, support | Done | Held revisions are now hidden from other readers (PR #22). |
| 13 Web and mobile apps | Not in this repo | — |
| 14 Research and AI assistant | Partly | Published research is built. The AI assistant (14.2–14.4) is not (D13). |
| 15 Files, documents, notifications | Partly | Upload scanning, PDFs, e-mail, bounced addresses and streamed downloads are in. Push is built, but its sender only writes a log line. |
| 16 Worker, outbox, recovery | Done | 16 jobs with leases and fences. A test kills a real worker process and checks that the effect runs once. |
| 17 Local setup and npm scripts | Done | All 13 required scripts exist. |
| 18 Testing and acceptance | Partly | Every acceptance ID has a test except AI-01 to AI-03 (the assistant is not built). CI fails when an Oracle test is skipped. |
| 19 Docker, CI/CD, deployment | Partly | Image and CI exist, with secret scans, JUnit reports and the image digest. Missing: a vulnerability scan of the image. Hosting is open (D15). |
| 20 Monitoring and incidents | Done | Status page with every queue, service switches, incidents, a runbook and dead-event replay. |
| 21 Team workflow | Done | The PR template is `.github/pull_request_template.md`. |
| 23 Decisions to close | Done | D01–D19 are all in the decision log; the open ones are listed in section 6. |

## 3. Small bugs (fixed in PR #23)

"Problem" and "Where" describe `f4406e0`, before the fix. Details and tests: `log-small-bugs.md`.

### Confirmed in the code
| # | Area | Problem | Where | Fix |
| --- | --- | --- | --- | --- |
| 1 | Platform | Text limits are checked in characters, but Oracle `VARCHAR2` counts bytes, so long non-ASCII text gives 500 (support, watchlist, account label, device label, display name, service-switch reason). | several routes | Too long in characters or bytes gives 400 (`boundedText`). |
| 2 | Platform | A malformed `%` in the URL gives 500. | app routing | `400 MALFORMED_URL`. |
| 3 | Platform | `POST /uploads/` with a trailing slash gives 415. | uploads route | A trailing slash or capitals reach the upload route. |
| 4 | Platform | `details` sent as an object in some errors. | errors | Both 400s send the field-issue array. |
| 5 | Platform | `JSON_BODY_LIMIT` is not validated; the `listen` error is ignored at startup. | `config.js`, `server.js` | `JSON_BODY_LIMIT` must be 1kb to 10mb; a port in use is logged (`server_listen_failed`) and stops the API. |
| 6 | Platform | Some "database down" errors (NJS-518, NJS-510, NJS-530) give 500 instead of 503. | `db/oracleErrors.js:31` | They give 503 with `Retry-After`. |
| 7 | Platform | The sign-in limit always says `Retry-After: 900`; three other 429s (codes, posts, uploads) send none. | `middleware/rateLimit.js:20` | The sign-in limit sends the time left; the other three send 900 or 3600 seconds. |
| 8 | Platform | `TRUST_PROXY=true` is accepted, so a fake `X-Forwarded-For` skips the sign-in IP limit. | `config.js:116` | Refused at startup; use `false` or the number of proxies. |
| 9 | Platform | An empty number setting (for example `DATA_CHECK_EVERY_MINUTES=`) becomes 0, which switches the job off. | `config.js:18` | Empty counts as not set and gets the default. |
| 10 | Platform | A client that drops a request body halfway is logged as a 500. | `middleware/errorHandler.js:17` | `400 BODY_INCOMPLETE`, not logged as a server error. |
| 11 | Trading | All fills in a tick use the tick's start time; trading phase, quote age and suspension are not checked again per fill. | `simulator/matching.job.js:183` | Each fill reads the clock after its locks and checks all three again. |
| 12 | Trading | Cancelling a filled order with an old `expectedVersion` gives `VERSION_CONFLICT`, not `ORDER_NOT_CANCELABLE`, and no `CANCEL_REJECTED` is recorded. | `trading/trading.service.js:251` | A finished order is refused first, and `CANCEL_REJECTED` is recorded. |
| 13 | Trading | `PENDING_ACK` orders can be cancelled or expire; guide 9.5 allows neither, and the decision log does not record it. | `trading/trading.rules.js:14` | A cancel records `ACK` first; an order never acknowledged by the close becomes `REJECTED` (`NOT_ACKNOWLEDGED`). |
| 14 | Trading | The bid can be off the price grid at the daily-limit edges; bars for the year 0000 give 500. | simulator, market | Each step down uses its own price band; dates before 1900 give 400. |
| 15 | Content | A soft hyphen or similar invisible character gets past the screening. | `shared/text.js:13` | Screening and `cleanText` drop invisible format characters. |
| 16 | Content | Reply notifications cannot be switched off in the app (the required moderation notice shares their category); the in-app switch also stops e-mail; the restriction notice text is wrong; moderation audit metadata can overflow. | `notification/notification.rules.js:67`, moderation | COMMUNITY in-app can be switched off; each channel follows its own switch; the notice names the end date; at most 50 report ids are stored. |
| 17 | Content | The PDF is built inside an open transaction; when a commit's outcome is unknown, the job deletes a file the row may point to. | `documents/documents.service.js:223` | Claim, then render, then finish; an unknown commit outcome is read back before the file is deleted. |
| 18 | Ops | Oracle tests skip silently when the test settings are wrong, and CI does not fail on skipped tests. The Compose file always sets a ClamAV host, so without ClamAV the demo uploads end FAILED. | `test/helpers/oracleTestApp.js:28`, `infra/compose.yml:25` | **Partly.** `INTEGRATION_REQUIRED=true` makes CI fail on a skipped test. The Compose part is still open (section 1). |

### Possible, not proven
| # | Problem | Fix |
| --- | --- | --- |
| 19 | One outbox lease covers a whole batch of 50 and is not renewed (needs two workers). | The lease is renewed before each event. |
| 20 | `market_feed` writes duplicate quotes when two workers run (needs two workers). | The feed locks the daily bar first. |
| 21 | A sign-in at the same moment a device is removed can leave a live session on it (tight race). | The device is locked with the challenge; a removed one gives `DEVICE_REVOKED`. |
| 22 | Refresh and logout lock rows in opposite order and can deadlock (tight race). | Session first, then tokens, everywhere. |
| 23 | `reconcile_unknown` ignores the last confirmed status (no code sets `UNKNOWN` today). | The worker decides from fills, the `ACK` event, the last confirmed state and the session. |
| 24 | A T+0 settlement rule would settle on T+1 (every rule uses T+2 today). | T+0 is the trade date. |
| 25 | A SELL whose fees reach the gross amount would break the journal (not possible with today's fees). | Refused when placed (`400 FEES_EXCEED_VALUE`) and never booked in matching. |

`activate_queued` and `settlement` also take the oldest 50 items, so items that keep failing can crowd their own batches. This is still so; it is accepted and logged.

## 4. Required by the guide but missing (added in PR #24)

"Missing" describes `f4406e0`. Details and tests: `log-guide-gaps.md`.

| # | Guide | Missing | Now |
| --- | --- | --- | --- |
| 1 | 5.2, 6.3, 16.4 | A real schema version check (today: 15 columns; constraints, triggers and reference rows are not checked). | **Partly.** Every table and column (type and size) is compared with `schemaManifest.json`. Constraints, triggers and reference rows are still not checked. |
| 2 | 10.4, 12 | Audited staff actions to suspend a user, revoke a role or end a user's sessions (today: raw SQL only). | `/staff/users` routes for SECURITY_OPS and ADMIN. |
| 3 | 10.2 | Accepting the previous JWT key while switching to a new one. | `JWT_PREVIOUS_SECRET_HEX` and a key id in each token. |
| 4 | 5.1 | SMTP user and password settings. | `SMTP_USER` and `SMTP_PASSWORD`, only over TLS. |
| 5 | 15.3 | Push delivery (tokens are saved, nothing is sent). | **Partly.** The `push_delivery` job exists behind `PUSH_ENABLED`, but its sender only writes a log line (no FCM or APNs project). |
| 6 | 15.3 | Marking an e-mail address whose messages fail for good. | The address is marked not verified and `EMAIL_ADDRESS_BOUNCED` is audited. |
| 7 | 15.1 | Streamed downloads (files are read whole into memory). | Streamed from disk after a SHA-256 check. |
| 8 | 11.1 | The request id in service log lines. | Every log line written during a request has it. |
| 9 | 20.1 | Document, e-mail and file-scan backlogs on the staff status page. | Counts and five attention codes. |
| 10 | 20.2 | Incident ids on service switches, and an incident runbook. | `/staff/ops/incidents`, `incidentId` on switches, and `docs/runbooks/incident.md`. |
| 11 | 9.4, 9.6 | The price data a new order was checked against; a settlement due date per fill in the API. | `marketCheck` on the order and `settlement` on each fill. |
| 12 | 19.2, 21.2 | Image and secret scans, Jest JUnit reports and the image digest in CI; a PR template. | **Partly.** Secret scans, JUnit reports, the digest and the PR template are in. The image is not scanned for known vulnerabilities (CI has `npm audit` for the packages only). |
| 13 | 18.1, 18.2 | A test that stops a real worker process; a test for TRADE-06 (partial fill, then the DAY order expires). Weak tests: TRADE-05, TRADE-07, TRADE-09, TRADE-13, TRADE-14, JOB-01. | `workerKill.test.js`, TRADE-06, and stronger versions of the six weak tests. |

## 5. Doc errors (fixed in PR #25)

This list describes `f4406e0`. Each fix is in `log-doc-errors.md`.

1. README and RUN-AND-TEST give old test counts (232 unit and 109 integration). Now: 242 unit, 96 API, 118 integration (114 without ClamAV). README:492 gives old table and row counts.
2. D01, ADR 0001 and `schemaCheck.js` say the schema version is checked; it is a list of columns.
3. D10 says prices are seeded per run; they are not.
4. `keputusan-backend.md` says matching needs `ORDER_SUBMISSION` and `MARKET_DATA` switched on; it does not, and guide 20.2 says it should not.
5. README:388 says two workers never repeat work; `market_feed` can.
6. The fee text says 0.15%, but the seeded fee schedule SIM-FEE v2 takes over on 1 January 2027.
7. README:561 says ADMIN sees every support case; it does not.
8. README:634 says invisible characters are removed; some are kept.
9. README:684 says `COMMUNITY_REPLY` is optional; it cannot be switched off in the app.
10. `documents.service.js:19` still says the cleanup job is "left for later".
11. OpenAPI: logout does not list its 403, refresh does not list its 400, the cancel example uses `expectedVersion: 0`, and 13 descriptions are cut off at a comma.
12. `.env.example:42` describes the sign-in limit wrongly; the `audit.repository.js` header is out of date.
13. D09 and D11 cite tests that do not prove those points; D13 and README section 9 do not say that the whole AI assistant is unbuilt.

## 6. Open on purpose (decision log)

| Decision | What is open |
| --- | --- |
| D04 | A test for the uncertain-commit case (`OUTCOME_UNCONFIRMED`). |
| D05 | Sign-in through an external identity provider, and account recovery. |
| D13 | The whole AI assistant, including how it finds its sources (vector or keyword search). |
| D14 | The generated frontend client. |
| D15 | Production hosting, registry, TLS, backups and targets. |
| D16 | Data retention, privacy and support access. |
| D19 | `returnPercent` stays empty until a return method is approved. |
