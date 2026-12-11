# Implementation Log: Guide items that were missing

| | |
| --- | --- |
| Date | 10 December 2026 |
| Branch | `feat/guide-gaps`, from `fix/small-bugs` |
| Scope | The 13 items in `GUIDE-CHECK.md` section 4 ("Required by the guide but missing") |
| Schema | No change. The code now checks the whole schema at startup (item 1). |

---

## 1. What was added

| # | Guide item | What the code does now | Main files |
| --- | --- | --- | --- |
| 1 | **Schema version check** (5.1, 7.1). The check was a short list of columns. | At startup the API and the worker compare every `BNS_` table and column (type and size) with `src/db/schemaManifest.json`, made from `schema_v11.json` (v1.1). Missing or different: refuse to start. Extra: reported. `npm run schema:manifest` rebuilds the manifest. | `db/schemaCheck.js`, `db/schemaManifest.json`, `scripts/schema-manifest.js` |
| 2 | **Staff tools for users** (12, 20.2). Staff could not suspend a user, end sessions or remove a role. | `/staff/users` routes for SECURITY_OPS and ADMIN: find, view, suspend or reinstate (suspending ends every session), end sessions, remove a staff role. A staff target or an ADMIN role needs ADMIN; nobody changes themselves or a system user. Four new audit actions. | `identity/staffUsers.*.js` |
| 3 | **Changing the token key** (12). One key only. | Tokens carry a key id. `JWT_PREVIOUS_SECRET_HEX` keeps old tokens valid until they expire. | `identity/tokens.js`, `config.js` |
| 4 | **SMTP sign-in** (13). No user name or password, so only Mailpit worked. | `SMTP_USER` and `SMTP_PASSWORD` (both or neither), only over TLS (`SMTP_SECURE` or `SMTP_REQUIRE_TLS`). The password is redacted in logs. | `config.js`, `shared/mailer.js`, `shared/logger.js` |
| 5 | **Push delivery** (13). Tokens were registered, nothing was sent. | Behind `PUSH_ENABLED` (refused in PAPER_PROD): PUSH deliveries are queued and the `push_delivery` job sends them to at most 5 tokens, 5 attempts, and ends invalid tokens. The sender only logs: no FCM project exists. | `notification/push.service.js`, `shared/pushSender.js`, `notification.repository.js` |
| 6 | **Bounced addresses** (13). A refused address kept getting mail. | A permanent refusal (550/551/553 or 5.1.x) clears `email_verified_at` for that address and writes `EMAIL_ADDRESS_BOUNCED`. | `notification/email.*.js` |
| 7 | **Streamed downloads** (11). Files were read into memory. | The SHA-256 is checked in a streamed first pass; the file is then streamed with a `Content-Length`. A changed file is never sent. | `shared/fileStorage.js`, `shared/http.js`, four routers |
| 8 | **Request id on every log line** (17). Only the request line had it. | An `AsyncLocalStorage` context adds `requestId` to every line written while the request runs. | `shared/requestContext.js`, `middleware/requestId.js`, `shared/logger.js` |
| 9 | **Queues on the status page** (19). Documents, e-mail and scans were not shown. | Counts plus five attention codes (`DOCUMENTS_BACKLOG`, `DOCUMENTS_FAILED`, `EMAIL_BACKLOG`, `SCAN_BACKLOG`, `SCANS_FAILED`). | `ops/opsStatus.*.js` |
| 10 | **Incidents** (19, 20.2). No record of what was done during an outage. | `/staff/ops/incidents`: open, steps, status; a service switch may name its incident. Runbook `docs/runbooks/incident.md`. | `ops/incidents.*.js`, `ops/serviceControls.*.js` |
| 11 | **What an order was checked against** (9.2, 9.4). | `GET /orders/{id}` has `marketCheck` (reference price and source, limits, rule, fee schedule, settlement date); each fill shows its settlement. | `trading/*.js`, `simulator/matching.job.js` |
| 12 | **Secret scan, test reports, image digest** (19.2). | `scripts/secret-scan.js` on the committed files and on the built image; JUnit reports kept as CI artifacts; the image digest in the run summary; a pull request template. | `.github/workflows/ci.yml`, `scripts/secret-scan.js` |
| 13 | **Acceptance tests that were missing or weak** (18.2). | See section 2. | `test/integration/*.js` |

## 2. Tests (item 13)

| ID | Before | Now |
| --- | --- | --- |
| TRADE-06 | Only "partial fill, then cancel". | A partly filled DAY order expires at the close: it keeps its fills and pending T+2 settlements, only the rest of the hold is released, and the money paid stays owed. |
| TRADE-05 | "A second run fills nothing". | Also: one trade journal per fill and one settlement journal per settlement, and the database refuses a copied fill or journal (ORA-00001). |
| TRADE-07 | A race loop that only checked the end state. | Also a cancel after the fill (409, one `CANCEL_REJECTED`, no money moves) and, in every race round, no hold left and cash that adds up. |
| TRADE-09 | Expiry within the same day. | Also the worker off for a whole trading day: the open order and the queued one expire, the queued one is never sent, and nothing trades the day after. |
| TRADE-13 | Checked T+2 with the function under test. | T+1 and T+2 against a day-by-day count of the calendar, plus a Friday and a holiday case. |
| TRADE-14 | Broke only the outbox step. | Also breaks the journal step; the state (fills, fee lines, settlements, journals, positions, hold, version, events, outbox, cash) is exactly what it was. |
| JOB-01 | Simulated a lost lease in one process. | `workerKill.test.js` starts a real worker process and kills it with SIGKILL after the claim and after the effect commits; the take-over runs the effect exactly once. |

**Two flaky tests found on the way.** The hardening tests picked a random December 2027 day, and earlier runs had left `MARKET_DATA` "off" windows on that test-clock timeline (OPS-01). The new tests shifted the timing by a few seconds, so a fill test could land in an old window: no quote, no fill (API-02, guide 9.6 and VALUE-01 failed about half the time). The suite now removes those leftover switch events when it starts. Four runs in a row then passed.

The worker test had the same kind of problem: when it picked a 2027 day an earlier run had used, a quote already sat at the second where the test expects a new one, so the feed wrote none. It now prefers days with no test quotes on that day or the next (193 of 235 free today).

## 3. Checks

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 269 unit and 102 API tests pass |
| `npm run test:integration` | 131 pass (127 without ClamAV); `check:data:test` finds no problems |
| `npm run check:openapi` | pass |
| Fail-first | request id (1 unit, 1 API), order `marketCheck` (3), push (3) fail without the change |
| Image scan | 0 problems in the built image; planted fake secrets are all found |

## 4. Not done

- Push goes to a log, not to FCM or APNs: a Firebase project and its key are needed first.
- The incident text is free text written by staff; there is no check that it holds no customer data.
- AI assistant (guide 14): not built (decision D13).
