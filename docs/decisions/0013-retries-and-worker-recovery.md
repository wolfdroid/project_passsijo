# 0013. Safe retries and worker recovery

- **Status:** Accepted, 9 December 2026
- **Related:** developer guide 9.7 (idempotency), 15.1 (uploads), 15.3 (notifications), 16.2 (claim, lease and fence), 16.3 (outbox); decisions D04 and D07
- **Owner:** Backend

## Context

A second check of the code against the guide on 9 December 2026 found six bugs of medium weight. None of them moved money wrongly, but each could leave work stuck or give a client a wrong answer:

1. **The scan job could stall.** Every claim added 1 to `scan_attempts` with no limit, but the schema allows only 0 to 10. After 10 interrupted scans of one file, every claim failed, and no other file was scanned either.
2. **An outbox event that keeps crashing the worker never gave up.** Only a handler error counted toward `OUTBOX_MAX_ATTEMPTS`. An event whose lease ran out was claimed again forever. A DEAD event could not be replayed.
3. **A key reused across transfer directions got a wrong answer.** A top-up and a withdrawal with the same `Idempotency-Key` collided on the transfer and journal keys. The client got `409 REQUEST_IN_PROGRESS` forever instead of `IDEMPOTENCY_KEY_REUSED`.
4. **Temporary errors were replayed forever.** Every 409 was stored as the final answer for its key, including "please wait" errors such as `ORDER_STATUS_UNCERTAIN`. A rejection was also stored in a second transaction, not with the receipt pattern the guide and the schema describe.
5. **An e-mail was sent inside a database transaction.** The send held a connection and locks on up to 5 delivery rows for up to about 20 seconds per e-mail.
6. **The security e-mail could be switched off.** `NEW_DEVICE_SIGN_IN` followed the user's e-mail switch; only the in-app copy was locked on.

## Decision

1. **Scans.** A claim counts as an attempt. A file that already used all `SCAN_MAX_ATTEMPTS` (5) is not claimed for a sixth attempt: it becomes `FAILED` with `SCAN_INTERRUPTED`, and the scanner is not called. `scan_attempts` never goes above 5.
2. **Outbox.**
   - A claim counts as an attempt. An event that is `PROCESSING` with an expired lease and `attempt_count` at `OUTBOX_MAX_ATTEMPTS` becomes `DEAD` with `LEASE_EXPIRED`. Its `claim_version` goes up, so the lost worker is fenced out. This runs in the claim transaction before new events are claimed.
   - Staff can list DEAD events (`GET /api/v1/staff/ops/outbox/dead`: TRADING_OPS, SECURITY_OPS or ADMIN). They can replay one (`POST /api/v1/staff/ops/outbox/{id}/replay`: TRADING_OPS or ADMIN, with a reason).
   - A replay keeps the event's id, dedupe key and payload, and gives it a fresh attempt budget (`attempt_count = 0`, status `RETRY`). It writes an `OUTBOX_EVENT_REPLAYED` audit record in the same transaction, with the reason, the previous attempt count and the last error.
   - SECURITY_OPS may look but not replay, as guide 10.4 keeps operations work with TRADING_OPS.
3. **Idempotency follows the guide's atomic receipt pattern (9.7).**
   - In one transaction, the receipt is inserted first (its outcome is a placeholder nobody else can see), then a fixed-name savepoint is set, then the action runs. The placeholder leaves the account and run empty: they come from the client and are checked only by the action. The final update fills them in.
   - On success, the receipt gets the final response before the commit.
   - On a known business rejection, the action is rolled back to the savepoint, and the `REJECTED` receipt and any `onReject` rows are committed together.
   - Any other error rolls back everything, so no receipt is left.
   - A second copy of the same request waits on the receipt's unique key until the first commits, then replays it.
   - **One key means one intent.** A key that this user already used for another operation answers `409 IDEMPOTENCY_KEY_REUSED`, both before the action runs and when the database's unique keys catch a race.
   - **"Not now" answers are not stored.** `temporaryConflict()` in `shared/errors.js` marks a 409 that may succeed when sent again unchanged. Today these are `ORDER_STATUS_UNCERTAIN` and the cancel's version race. `REQUEST_IN_PROGRESS` is also temporary.
4. **E-mail is sent with no transaction open.**
   - A short transaction claims the attempt and writes `sent_at` as a "send started" mark. The e-mail is sent after the commit.
   - A second short transaction saves the result, but only if `sent_at` still holds that mark (the fence).
   - A mark older than `EMAIL_SEND_LEASE_SECONDS` (300) means the worker stopped mid-send. That attempt ends `FAILED` (`INTERRUPTED`) and the next attempt is queued, so the 5-attempt limit still holds.
5. **Required security notices go out on every channel their type allows**, and every `SECURITY` switch is locked on. Other required types still lock only `IN_APP`.

## Why `sent_at` is the e-mail claim mark

`bns_notification_delivery` has no lease or owner column. Guide 16.3 allows adding reviewed fields, but a schema change means a generator change and a DEV rebuild.

While a row is `QUEUED`, `sent_at` was always empty, and the table has no check that ties `sent_at` to the status. So `sent_at` on a `QUEUED` row now means "a worker started sending at this time". If that worker dies, the time is also useful evidence for the JOB-02 duplicate case. On `SENT` it is overwritten with the time the server accepted the e-mail, and on `FAILED` it is cleared, as before.

If the schema later gets a real lease column, only `claimNextEmail` and `finishDelivery` change.

## Consequences

- **Correction, 9 December 2026.** The first version put the client's account and run ids into the placeholder. An id that does not exist then broke the receipt's foreign keys, and orders, transfers and resets answered 500 instead of 404 (which also told a caller which ids exist). The placeholder now leaves both empty; see `log-missing-ids-404.md`.
- A poison event or file now ends in a visible `DEAD` or `FAILED` state instead of looping. `OUTBOX_DEAD` on the staff status page already alerts on the first.
- A replayed event may repeat an outside effect (an e-mail). Local effects are still keyed on the dedupe key. Staff must check before replaying.
- Every idempotent request does one more insert-then-update on the receipt row and sets a savepoint.
- A slow mail server no longer holds a database connection.
- Acceptance and decision coverage:
  - D04 now has the concurrent same-key test and the cross-operation test (`recovery.test.js`). The commit-uncertainty case (`OUTCOME_UNCONFIRMED`) still has no test.
  - D07 now has the dead-letter replay test, next to the existing fencing test.
- Lint, 237 unit tests, 95 API tests, 114 Oracle integration tests (13 suites) and the OpenAPI check pass.
