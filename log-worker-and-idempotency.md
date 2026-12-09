# Implementation Log: Safe retries and worker recovery

| | |
| --- | --- |
| Date | 9 December 2026 |
| Branch | `fix/worker-and-idempotency`, from `b64caac` (the last commit of PR #18, merged into main as `07eeba4`) |
| Scope | The six medium bugs found by the second check of the code against the developer guide (sections 9.7, 15.1, 15.3, 16.2, 16.3) |
| Schema | No change. `bns_notification_delivery.sent_at` now also marks "send started" on a `QUEUED` row (see 0013) |
| Decision | [0013](docs/decisions/0013-retries-and-worker-recovery.md) |

---

## 1. What was wrong and what changed

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 1 | The scan job could stall. Each claim added 1 to `scan_attempts` with no cap, and the schema allows 0 to 10, so after 10 interrupted scans of one file every claim failed | A file that used all 5 attempts becomes `FAILED` (`SCAN_INTERRUPTED`) on its next claim. No sixth attempt is counted, and the scanner is not called | `files/files.repository.js` (`claimNextScan`), `files/files.service.js` |
| 2 | An outbox event that keeps crashing the worker was claimed forever, and a DEAD event could not be replayed | A `PROCESSING` event with an expired lease and no attempts left becomes `DEAD` (`LEASE_EXPIRED`) in the claim transaction. New staff routes list DEAD events and replay one with a reason (audited, same id and dedupe key, fresh attempt budget) | `ops/outbox.repository.js`, `ops/outboxDispatcher.job.js`, new `ops/outboxOps.service.js` and `ops/outboxOps.routes.js` |
| 3 | The same key for a top-up and then a withdrawal gave `409 REQUEST_IN_PROGRESS` forever | A key that this user already used for another operation gives `409 IDEMPOTENCY_KEY_REUSED`, both before the action runs and when a database unique key catches a race | `requests/idempotency.service.js`, `requests/idempotency.repository.js` (`listOperationsForKey`) |
| 4 | Every 409 was stored as the key's final answer, including "please wait" errors, and rejections were stored in a second transaction | Receipt first, then a savepoint, then the action, all in one transaction (guide 9.7). A rejection rolls back to the savepoint and commits the `REJECTED` receipt with its `onReject` rows. `temporaryConflict()` marks a 409 that is never stored: `ORDER_STATUS_UNCERTAIN`, the cancel's version race, and `REQUEST_IN_PROGRESS` | `shared/errors.js`, `requests/idempotency.*`, `trading/trading.service.js` |
| 5 | An e-mail was sent inside a transaction that locked up to 5 delivery rows | A short transaction claims the attempt (`sent_at` = "send started") and commits. The e-mail is sent with no transaction open. A second short transaction saves the result only if the mark is unchanged. A mark older than 300 s ends that attempt `INTERRUPTED` and queues the next one | `notification/email.service.js`, `notification/email.rules.js` (`EMAIL_SEND_LEASE_SECONDS`), `notification/notification.repository.js` (`claimNextEmail`, `finishDelivery`) |
| 6 | The `NEW_DEVICE_SIGN_IN` e-mail followed the user's e-mail switch | Required `SECURITY` notices go out on every channel their type allows, and all `SECURITY` switches are locked on | `notification/notification.rules.js` |

## 2. New routes

| Route | Roles | Does |
| --- | --- | --- |
| `GET /api/v1/staff/ops/outbox/dead` | TRADING_OPS, SECURITY_OPS, ADMIN | DEAD events, newest first, paged (no payload) |
| `POST /api/v1/staff/ops/outbox/{outboxEventId}/replay` | TRADING_OPS, ADMIN | Back to `RETRY` with `attempt_count = 0` and a new `claim_version`; `OUTBOX_EVENT_REPLAYED` audit record; 404 `OUTBOX_EVENT_NOT_FOUND`, 409 `OUTBOX_EVENT_NOT_DEAD` |

The `Idempotency-Key` parameter in `docs/openapi.yaml` now lists the answers that are never stored: `REQUEST_IN_PROGRESS`, temporary conflicts and `OUTCOME_UNCONFIRMED`.

## 3. Tests

- **Unit (+5, 237 in total):**
  - required security notices on every channel, with locked switches;
  - the e-mail is sent with no transaction open;
  - an interrupted e-mail claim ends `INTERRUPTED` and queues the next attempt;
  - a send whose claim was taken over does not overwrite the newer result.
- **Oracle integration, new suite `recovery.test.js` (5 tests):**
  - the same key sent twice at once places one order;
  - a top-up key cannot be reused for a withdrawal, one after the other or at once;
  - `ORDER_STATUS_UNCERTAIN` is not stored, so the same cancel works later;
  - an outbox event whose worker died on its last attempt becomes `DEAD`, and replay is refused for SUPPORT, audited for ADMIN, refused a second time, and the event is handled again with the same id and dedupe key;
  - a file whose scans were all interrupted ends `FAILED` without a scanner call.
  - The outbox and scan cases run their worker code with a clock in 2001, so they only see the rows the test put there.
- **Changed:**
  - `email.test.js` (JOB-02): a lost "done" update now leaves the row `QUEUED` with its mark. Nobody takes it during the lease; after the lease the attempt ends `INTERRUPTED`, and attempt 2 sends it again with the same Message-ID.
  - `worker.test.js`: `claimDue` takes `maxAttempts`.
- **First full run:** 113 of 114 passed. The JOB-02 test moved the clock exactly 300 s, and a mark counts as stale only when it is *older* than the lease. The test now moves 301 s.

## 4. Verification

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 237 unit, 95 API: pass |
| `npm run check:openapi` | 119 operations = 119 routes |
| `npm run test:integration` (TEST schema) | 114 tests, 13 suites: pass |
| `npm run check:data:test` | no violations |

## 5. Still open

- D04 is now **Partly closed**: the commit-uncertainty case (`OUTCOME_UNCONFIRMED`) still has no test.
- The smaller findings of the same check were not part of this change:
  - claims use `ROWNUM` before `SKIP LOCKED`;
  - the hourly upload count has no lock;
  - the worker's hard stop (30 s) equals the container's grace period;
  - `seed:dev` has no `_test` check;
  - log redaction matches exact names only;
  - downloads read whole files into memory;
  - quotes are not checked again inside each fill.
