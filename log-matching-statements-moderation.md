# Implementation Log: Matching batch, statement months, old-revision reports

| | |
| --- | --- |
| Date | 10 December 2026 |
| Branch | `fix/matching-statements-moderation`, from main `86e1a81` (PR #20 merged) |
| Scope | The three new medium bugs from the third check of the code against the developer guide (sections 9.6, 15.2, 12.1) |
| Schema | No change |

---

## 1. What was wrong and what changed

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 1 | **Matching only ever saw the oldest open orders.** The job took the oldest `WORKING` / `PARTIALLY_FILLED` orders of the session, up to `WORKER_BATCH_SIZE` (50), across all users, whether the market could fill them or not. An order the market has not reached stays open, so the same 50 came back every tick. One user with 50 orders far from the price could stop matching for everyone until the day ended. Each of those orders also cost a transaction with locks per tick. | The job first finds the newest fresh quote of every stock that has open orders, then asks the database only for the orders those quotes can fill: a BUY whose limit is at or above the ask, a SELL whose limit is at or below the bid, not yet filled from that quote. Oldest first, at most the batch size. `noFreshQuote` now counts every open order without a fresh quote, not only those in the batch. | `simulator/matching.job.js`, `trading/execution.repository.js` (`countMatchingOrdersByInstrument`, `listMatchableOrders`) |
| 2 | **A statement month in the years 1–999 passed the run check.** `statementPeriod` wrote the year without leading zeros, and the service compares dates as text. `0050-01` ended on `"50-01-31"`, which sorts after `"2026-…"`, so the "was the run active in that month?" check passed. One customer could queue about 12,000 empty statements per run, each with a PDF build, a notice and an e-mail. | The period dates keep the four-digit year as written. The route and OpenAPI accept years 2000–2999 only (no paper run is older, and JavaScript reads the years 0–99 as 1900–1999). | `documents/documents.rules.js`, `documents/documents.routes.js`, `docs/openapi.yaml` |
| 3 | **Reports on an older revision could not be dismissed.** KEEP was refused on any older revision, and KEEP on the current revision closes only that revision's reports. A moderator who found an old report unfounded had to WARN or RESTRICT the author, or HIDE or REMOVE the post. Otherwise the report stayed in the queue for good. | KEEP on an older revision is allowed when the post is `PUBLISHED`. It only dismisses that revision's reports: the post and its current text stay as they are, and the author is not told anything. KEEP is still refused (`409 REVISION_NOT_CURRENT`) when it would publish a held or hidden post again, because that would approve the current text unseen. | `moderation/moderation.rules.js` (`planDecision`), README 6h, OpenAPI |

The schema allows only the five existing moderation actions (`KEEP`, `HIDE`, `REMOVE`, `WARN`, `RESTRICT`), so a separate "dismiss" action would need a schema change. KEEP already means "the content may stay" and already dismisses reports, so it fits.

## 2. Still open in the same area

- **Activation and settlement can also get stuck, in rare cases.**
  - `activate_queued` keeps a `QUEUED` order waiting when its stock has no reference price.
  - `settlement` retries a settlement that fails every time (and logs an error each time).
  - Both take the oldest 50. So 50 such items would hide newer ones. Both cases are rare, and the second is already a logged error, so they are left as they are.
- **Matching can still be crowded out**, but only by orders the market has reached that still cannot fill. These are orders short of cash because of a fee minimum, with a missing settlement day, or a SELL without settled shares. Each such case is logged or counted in the job result.

## 3. Tests

- **Unit (+2, 239 in total):**
  - the period dates keep a four-digit year;
  - KEEP on an older revision of a published post only dismisses its reports;
  - KEEP is still refused for a held or hidden post's older revision.
- **Oracle:**
  - `hardening.test.js`, new: with a batch size of 2, three resting BUY orders at the lower limit are made `WORKING` first (the small batch also limits activation and acknowledgement). A newer crossing BUY then fills on the next tick.
  - `documents.test.js`, extended: the months `0050-01`, `0999-12` and `1999-12` answer 400.
  - `community.test.js`, new: a published post is reported on revision 1, then edited. KEEP on revision 1 answers 201 and dismisses that report. The post stays `PUBLISHED` on revision 2 and leaves the queue.
- **Each new Oracle check fails without the fix**, checked with the source changes stashed:
  - the statement and moderation checks failed, and the other tests in those suites passed;
  - the matching test reports 0 fills without the fix (`hardening.test.js`: 1 failed, 16 passed) and passes with it (17 of 17).
  - The first version of the matching test failed even with the fix: its crossing order was still waiting for acknowledgement, because acknowledgement also takes 2 orders per tick in that test. The test was changed so that the resting orders are live before the crossing order is placed.

## 4. Verification

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 239 unit, 95 API: pass |
| `npm run check:openapi` | pass |
| `npm run test:integration` (TEST schema) | 117 tests, 13 suites: pass |
| `npm run check:data:test` | no problems |
