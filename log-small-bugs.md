# Implementation Log: Small bugs from the fourth check

| | |
| --- | --- |
| Date | 10 December 2026 |
| Branch | `fix/small-bugs`, from main `f4406e0` (PR #22 merged) |
| Scope | The 25 small bugs in `GUIDE-CHECK.md`: 18 confirmed in the code and 7 possible (two workers, a tight race, or data that does not exist yet) |
| Schema | No change |

---

## 1. Platform (guide 4.4, 5.1, 8, 11.3, 12)

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 1 | **Text limits counted characters, the columns count bytes.** 41 × "é" is 41 characters but 82 bytes, so a watchlist name like that passed the check and then failed in Oracle (ORA-12899, a 500). The same held for the account label, questionnaire version, device label, display name (allowed 320 bytes in an 80-byte column), support subject, message and note, and the service-switch and replay reasons. A device label sent at sign-in was cut to 60 characters, which can be 240 bytes, inside the sign-in transaction. | A new `boundedText({ min, max, maxBytes, clean })` checks characters and bytes and gives 400. Support text is now cleaned like other user text (the header of `shared/text.js` already said it was). `truncateToBytes` cuts the sign-in device label to 60 bytes without splitting a character. | `shared/schemas.js`, `shared/text.js`, the route files, `identity/device.rules.js` |
| 2 | **A bad `%` in the URL gave 500.** Express 5 throws a `URIError` with status 400 for `/posts/%E0%A4%A`; the error handler ignored it. | `400 MALFORMED_URL`. | `middleware/errorHandler.js` |
| 3 | **`POST /api/v1/uploads/` (trailing slash or other capitals) gave 415.** The JSON-only check compared the path exactly; the router does not. | The check ignores a trailing slash and letter case, like the router. | `middleware/requireJson.js` |
| 4 | **Two 400s sent `details` as an object.** The error format says an array of field issues. | `NOTIFICATION_CHANNEL_NOT_OFFERED` and `CONSENT_ACTION_NOT_ALLOWED` send `[{ location, field, issue, message }]`. | `notification.service.js`, `consent.service.js` |
| 5 | **`JSON_BODY_LIMIT` was not checked, and a port in use was ignored.** | The setting must be a size from 1kb to 10mb. The API logs `server_listen_failed` and stops when it cannot listen. | `config.js`, `server.js` |
| 6 | **"Database is restarting" errors gave 500.** NJS-510, NJS-518, NJS-530 and ORA-01109 were missing. | Added (with ORA-01034 and ORA-12528): 503 with Retry-After. | `db/oracleErrors.js` |
| 7 | **Retry-After.** The sign-in limit overwrote the library's header with 900 seconds; three other 429s had none. | The limiter's own header (time left in the window) stays. `TOO_MANY_CODES` (900), `TOO_MANY_POSTS` and `TOO_MANY_UPLOADS` (3600) send one, through the new `tooManyRequests`. | `middleware/rateLimit.js`, `shared/errors.js` |
| 8 | **`TRUST_PROXY=true` was accepted.** Express then trusts every `X-Forwarded-For` value, so a client could send a new fake address each time and never meet the sign-in limit per IP. | Refused at startup; use `false` or the number of proxies. | `config.js` |
| 9 | **An empty number setting became 0.** `DATA_CHECK_EVERY_MINUTES=` switched the job off without a word. | An empty value counts as not set and gets the default. | `config.js` |
| 10 | **A body the client stopped sending was a logged 500.** | `400 BODY_INCOMPLETE`, not logged as a server error. | `middleware/errorHandler.js` |

## 2. Trading (guide 9.2, 9.5, 9.6)

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 11 | **Matching read the clock once per tick.** A slow tick could fill after the phase ended, from a quote that had gone stale meanwhile, or after a suspension. | Each fill reads the clock after its locks and checks the phase, the quote's age and a suspension again. | `simulator/matching.job.js` |
| 12 | **Cancel compared the version before the state.** Cancelling a FILLED order with an old `expectedVersion` gave `VERSION_CONFLICT` instead of `ORDER_NOT_CANCELABLE`, and no `CANCEL_REJECTED` was recorded. | A finished order is refused first. | `trading/trading.service.js` |
| 13 | **PENDING_ACK went straight to CANCELED or EXPIRED.** Guide 9.5 allows only WORKING, REJECTED or UNKNOWN from PENDING_ACK. | A customer cancel of a PENDING_ACK order first records the simulated market's acceptance (`ACK`, to WORKING), then cancels, in one transaction. A PENDING_ACK order still waiting when its session ends (the worker was down) becomes `REJECTED` with `NOT_ACKNOWLEDGED`. | `trading.service.js`, `trading.repository.js` (`acknowledgeOrder`), `simulator/orderLifecycle.job.js` |
| 14 | **The bid could be off the price grid, and year 0000 gave 500.** At a last price of 5000 the bid was 5000 − 25 = 4975, but below 5000 the step is 10. Bars for `from=0000-01-01` reached Oracle, which has no year 0. | Each step down uses the step of the band it lands in (5000 → 4990). Bar dates before 1900 give 400. | `simulator/simulator.rules.js` (`bidAsk`), `market/market.routes.js` |
| 25 | **A sale whose fees were at least its value broke the journal.** With a fee minimum, a small sale has a receivable of 0 or less; the line was dropped and the journal did not balance. | Refused when placed (`400 FEES_EXCEED_VALUE`); matching never books such a fill (`fillAccounting` returns `feesExceedValue`). | `simulator.rules.js`, `matching.job.js`, `trading.service.js` |
| 23 | **Reconciling an UNKNOWN order ignored its last confirmed state.** A QUEUED order for tomorrow became WORKING; a PENDING_ACK one with no acknowledgement became WORKING too. | `reconciledStatus` decides from the evidence only: fills, an `ACK` event, the last confirmed state and the session. Never acknowledged: back to QUEUED or PENDING_ACK while the session is open, else EXPIRED or REJECTED (`NOT_ACKNOWLEDGED`). | `simulator.rules.js`, `orderLifecycle.job.js`, `execution.repository.js` |
| 24 | **T+0 settled on T+1.** The due day was always after the trade date. | T+0 is the trade date itself (when it is a settlement day). | `market/market.repository.js` (`findDueSession`) |

## 3. Content (guide 13, 15.2, 15.3)

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 15 | **Invisible characters hid phrases from screening.** "bo­coran" (soft hyphen), and the same with ZWNJ or a word joiner, passed. | Screening drops invisible format characters before matching. `cleanText` removes the soft hyphen, ZWNJ and U+2060–U+2064 too; the zero-width joiner stays for emoji. | `moderation/moderation.rules.js`, `shared/text.js` |
| 16a | **Reply notices could not be switched off in the app.** COMMUNITY / IN_APP was locked because the required CONTENT_MODERATED shares the category. | A switch is locked only when every type of that category on that channel must arrive. COMMUNITY / IN_APP can be turned off; moderation notices still arrive. | `notification/notification.rules.js` |
| 16b | **The in-app switch also stopped the e-mail.** | Each channel follows its own switch; with only e-mail wanted the notification row is stored already read. No event sends an optional e-mail type today (`PROMO_WEBINAR` has no sender), so this is fixed in code ahead of use. | `notification.service.js`, `notification.repository.js` |
| 16c | **The restriction notice said "for a while" for restrictions with no end.** | It names the end in WIB, or says it lasts until lifted. | `notification.rules.js`, `moderation.service.js` |
| 16d | **Moderation audit metadata could overflow 4000 bytes** with many closed reports. | At most 50 report ids plus `closedReportCount`. | `moderation.service.js` |
| 17 | **The PDF was rendered inside the transaction**, holding a row lock and a connection; on an unknown commit outcome the file was deleted although the row might point to it. | Claim (commit `STARTED`) → render and store → finish fenced by the attempt number. Other workers skip a document claimed in the last 5 minutes. On `OUTCOME_UNCONFIRMED` the row is read before the file is deleted. | `documents/documents.service.js`, `documents.repository.js`, `documents.rules.js` (`CLAIM_SECONDS`) |

## 4. Operations and races (guide 16, 18)

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 18 | **Integration tests skipped silently** when Oracle or ClamAV settings were missing, so CI could pass with skipped tests. | `INTEGRATION_REQUIRED=true` (set in CI) turns those skips into failures. | `test/helpers/oracleTestApp.js`, `.github/workflows/ci.yml` |
| 19 | **Outbox lease and order.** The lease was set once for the whole batch, so the last events could run on a lapsed lease; claims had no order. | Oldest first (`ORDER BY available_at`, fetching only `limit` rows so only those are locked). Each event's lease is renewed, fenced by its claim version, right before its handler runs. | `ops/outbox.repository.js` (`renewLease`), `ops/outboxDispatcher.job.js` |
| 20 | **Two workers could both write the next quote** (the key held the time, so both inserts succeeded). | The feed locks the instrument's daily bar before reading the newest quote; the second worker then finds it too soon. | `market/marketData.repository.js` (`lockDailyBar`), `simulator/marketFeed.job.js` |
| 21 | **A device removed during code entry could still get a session.** `trustDevice`'s result was ignored and the device was not locked. | The challenge query locks the device too; if trusting it fails, the challenge is canceled and the answer is `DEVICE_REVOKED`. | `identity/device.repository.js`, `auth.service.js` |
| 22 | **Refresh and logout locked in opposite orders** (token→session vs session→token), so they could deadlock. | Session first, then tokens, in refresh, logout and device removal. | `identity/auth.repository.js`, `auth.service.js`, `device.repository.js` |

## 5. Tests

- **Unit (+18, 260 in total):** byte limits and `truncateToBytes` (a 59-character iPhone name with a 3-byte apostrophe; 30 emoji), settings (empty numbers, `TRUST_PROXY=true`, `JSON_BODY_LIMIT`), aborted bodies, Retry-After on a 429, the new "database is restarting" codes, the bid at a band edge, a sale eaten by its fees, `reconciledStatus` (three tests), community switches, the restriction notice, invisible characters in screening and in `cleanText`.
- **API (+5, 101 in total):** `%E0%A4%A` gives 400; the upload path with a trailing slash or capitals reaches the upload route; a watchlist name of 41 × "é" gives 400; Retry-After on the sign-in limit is the time left (61 s after 14 minutes, not 900); bars for year 0000 give 400. `TOO_MANY_CODES` now also checks its Retry-After (900).
- **Oracle (118, the same count; new checks inside existing tests):**
  - `trading.test.js`: cancelling a finished order with an old `expectedVersion` gives `ORDER_NOT_CANCELABLE`; during trading hours the cancel records `ACK` before `CANCEL_CONFIRMED`;
  - `worker.test.js`: an acknowledged order EXPIRES after the close, and one still PENDING_ACK is REJECTED (`NOT_ACKNOWLEDGED`) with its hold released; T+0 is the trade date and T+1 falls between it and T+2;
  - `documents.test.js`: a document claimed by another worker is left alone; after the claim runs out the next worker makes it as attempt 2, and the late first worker can no longer mark it as made;
  - `experience.test.js`: the two 400s send their details as field issues.
- **Each new check fails without its fix**, checked with the source changes stashed:
  - API: all 4 first tests fail, and the year-0000 test (1 failed, 4 passed);
  - unit: the simulator rules (2 failed, 15 passed), the content tests (4 of 5; the fifth guards that ORDER stays locked);
  - Oracle: TRADE-09 (EXPIRED instead of REJECTED), TRADE-07 (`VERSION_CONFLICT`) and two tests that depend on it fail (4 failed, 25 passed); the document claim test fails (GENERATED while claimed).
- **Not covered by a test:** the per-fill clock in matching (a tick cannot be paused between two fills), the outbox lease renewal, the market-feed lock and the refresh/logout lock order (they need two workers or two connections at the same moment), the device lock during code entry, and the separate e-mail switch (no event sends an optional e-mail type). Each is a small change, reviewed line by line, and the full suites pass with it.

## 6. Verification

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 260 unit, 101 API: pass |
| `npm run test:integration` | 118 of 118 pass (13 suites, ClamAV on) |
| `npm run check:openapi` | 119 operations, 119 routes: pass |
| `npm run check:data:test` | no problems |
