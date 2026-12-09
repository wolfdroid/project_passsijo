# Implementation Log: Missing ids answer 404 again

| | |
| --- | --- |
| Date | 9 December 2026 |
| Branch | `fix/missing-ids-404`, from main `516392c` (PR #19 merged) |
| Scope | A regression from PR #19, found by the third check of the code against the developer guide |
| Schema | No change |
| Decision | [0013](docs/decisions/0013-retries-and-worker-recovery.md) (corrected) |

---

## 1. What was wrong

PR #19 made every idempotent request insert its receipt first, before the action runs (guide 9.7). That placeholder receipt carried the `accountId` and `paperRunId` from the client's request. The action had not checked them yet.

`bns_api_idempotency` has foreign keys to `bns_investment_account` and `bns_paper_run`. An id that does not exist made the insert fail with ORA-02291, which the error handler turns into 500 `INTERNAL_ERROR`.

On the TEST schema, before the fix:

| Request | Expected | Got |
| --- | --- | --- |
| `POST /orders` with an account that does not exist | 404 `ACCOUNT_NOT_FOUND` | 500 `INTERNAL_ERROR` |
| `POST /orders` with the user's account and a run that does not exist | 404 `PAPER_RUN_NOT_FOUND` | 500 `INTERNAL_ERROR` |
| `POST /accounts/{id}/transfers` with an account that does not exist | 404 `ACCOUNT_NOT_FOUND` | 500 `INTERNAL_ERROR` |
| `POST /accounts/{id}/transfers` with a run that does not exist | 404 `PAPER_RUN_NOT_FOUND` | 500 `INTERNAL_ERROR` |

`POST /accounts/{id}/runs` failed the same way. No money moved and no rows were left: the whole transaction rolled back.

It also leaked information (guide 10.4, AUTH-03). Another customer's real account answered 404, but a made-up id answered 500, so a caller could tell which ids exist.

No test caught it. The API tests use fakes without foreign keys, and no Oracle test sent a missing id.

## 2. The fix

`idempotency.service.js`: the placeholder receipt now has `accountId` and `paperRunId` set to null. The final update (`completeReceipt`) writes both, as before, once the action has checked them.

A stored rejection (409/422) also writes the request's ids. That is safe: every caller throws those only after `lockActiveRun` has checked that the account is the user's and the run is that account's. The service's doc comment now states this rule for new callers.

## 3. Tests

- **New Oracle test in `recovery.test.js`:** 9 requests with an account or run that does not exist, or that belongs to another customer, on orders, transfers and resets. Each answers 404 with the right code, and no receipt is stored (`GET /requests/{key}` gives 404, and no row exists for the key).
- **The test catches the bug:** run without the fix, it fails with 500 `INTERNAL_ERROR`; with the fix, the suite passes (6 tests).

## 4. Verification

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 237 unit, 95 API: pass |
| `npm run check:openapi` | pass |
| `npm run test:integration` (TEST schema) | 115 tests, 13 suites: pass |
| `npm run check:data:test` | no problems |
