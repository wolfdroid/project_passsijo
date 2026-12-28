# Decision log

Section 23 of the developer guide lists 19 implementation decisions, D01 to D19. Each one has to be closed "with an owner, chosen value/design, migration if needed and test evidence". This folder is that log.

- The first table gives the status of every decision.
- The numbered files (`0001-...`) are short decision records (ADRs). They cover choices that differ from the guide, choices the guide does not cover, and decisions that are still open.
- Owners are roles, taken from developer guide 21.1. Confirm which person holds each role.

Status words:
- **Closed**: decided, built and tested.
- **Partly closed**: the backend part is done. The table names what is still open.
- **Open**: needs a decision before a real release.
- **Deferred**: we decided not to build it now.

## D01 to D19

| ID | Decision | Status | What was chosen | Evidence | Owner |
| --- | --- | --- | --- | --- | --- |
| D01 | Use the real prototype, ERD, schema and SQL | Closed | The repo's ERD v1.1 and the Python generator (`database_template/tools/schema_v11.json` → `db/*.sql`) define the schema. The guide's table counts were not used. | ERD PDFs in the repo root. At startup the API and the worker compare every table and column with `backend/src/db/schemaManifest.json` (made from `schema_v11.json`, version 1.1) and refuse to start when one is missing or different; `npm run db:check` does the same on demand. See [0001](0001-schema-generator-not-flyway.md). | Backend |
| D02 | Pin Node, library and image versions | Closed | Node 24, exact versions in `package.json`, a committed lockfile, fixed container image tags. | `backend/package.json`, `backend/package-lock.json`, the `docker run` commands in the root `README.md`. See [0002](0002-node-24-and-pinned-versions.md). | Backend |
| D03 | Direct SQL or Sequelize | Closed | Direct SQL only, no ORM. Oracle `NUMBER` is read as text, and money uses exact BigInt helpers. One connection pool per process. | `backend/src/db/oracle.js`, `backend/src/shared/money.js`. See [0003](0003-direct-sql-only.md). | Backend |
| D04 | Safe retries (idempotency) | Closed | `BNS_API_IDEMPOTENCY` saves the result of each money or order request by `Idempotency-Key`, with a hash of the request, using the guide's receipt-first savepoint pattern (0013). `GET /requests/{idempotencyKey}` tells an unsure client what happened. When Oracle loses the connection while saving, the client gets `OUTCOME_UNCONFIRMED` and finds the real outcome with the same key. | Slice B1 (`log-b1.md`), [0013](0013-retries-and-worker-recovery.md), `requireIdempotencyKey.js`, API and Oracle tests (concurrent same key, cross-operation reuse, and an uncertain commit that was saved or not saved, in `recovery.test.js`). | Backend |
| D05 | Local sign-in and sessions that can be ended | Partly closed | Passwords are hashed with bcrypt. Sessions live in `BNS_AUTH_SESSION` (the JWT `sid`). Refresh tokens are stored hashed in `BNS_REFRESH_TOKEN`; each one works once, and reusing one ends the session. **Open:** sign-in through an external identity provider (`BNS_AUTH_IDENTITY`), and account recovery. | Slice A (`log.md`), the AUTH-04 test (C1), `database_template/docs/keputusan-backend.md`. | Backend |
| D06 | Staff OTP and new-device check | Closed | A 6-digit code is e-mailed for every staff sign-in and for every new customer device. There is no switch to skip it. | Slice E1 (`log-e1.md`). See [0004](0004-email-sign-in-codes.md). | Backend |
| D07 | Worker leases and delivery | Closed | The outbox has a status. Events are claimed with `FOR UPDATE SKIP LOCKED`, a lease, and a `claim_version` check before the result is saved. Each event keeps its last attempt and error. Dead events show on the staff status page (`OUTBOX_DEAD`). A worker that stops on the last attempt leaves a `DEAD` event (`LEASE_EXPIRED`), and staff replay DEAD events with an audited reason (0013). | Slice B2 (`log-b2.md`), [0013](0013-retries-and-worker-recovery.md), fencing test (`worker.test.js`) and dead-letter replay test (`recovery.test.js`). | Backend |
| D08 | How positions work | Closed | Each position has an average cost. Sellable shares are owned shares that no SELL order holds, also when they were bought today ([0014](0014-sell-on-the-day-you-buy.md)). Sale money becomes spendable at T+2 settlement. | Slices B1 and B2, backend README sections 6b and 6c. | Backend |
| D09 | Order states and QUEUED / UNKNOWN recovery | Closed | Outside trading phases a new order is `QUEUED`. Otherwise it goes `PENDING_ACK`, then `WORKING`, then fills. DAY orders expire after the close. The worker decides an `UNKNOWN` order from its fill records. | Slice B2. Tests: `test/integration/worker.test.js` (TRADE-06 partly filled and TRADE-09 unfilled DAY orders expire at the close, TRADE-08 a QUEUED order is activated at the open) and `test/integration/hardening.test.js` (TRADE-15 an UNKNOWN order is decided from its fills, TRADE-09 the worker is off for a whole day). | Backend |
| D10 | Matching rules and a repeatable price feed | Closed | Quotes come from a random walk whose draws are worked out from stable ids (dataset, instrument, date, sequence), so the same day can be replayed. A BUY fills at the ask, a SELL at the bid. Each quote offers 10 to 200 lots. A quote may be at most 15 seconds old. Fees follow the newest `SIM-FEE` version in force when the order is placed (v1 until 31 December 2026, v2 from 1 January 2027). Users never trade with each other. | `database_template/docs/keputusan-backend.md` (Simulator), slice B2. | Backend |
| D11 | Calendar and rule coverage | Closed | The simulated exchange calendar runs to 2027-12-31. Settlement is at 08:00 WIB on T+2. No order is accepted without a known settlement day (`503 SETTLEMENT_CALENDAR_MISSING`). | Slice B3 (`log-b3.md`). Tests: `test/unit/timeZone.test.js` (08:00 WIB is 01:00 UTC), `test/integration/worker.test.js` (TRADE-13: T+1 and T+2 against a day-by-day count of the calendar, across a weekend and a holiday) and `test/integration/hardening.test.js` (TRADE-13: a missing settlement day and the end of the calendar give `503 SETTLEMENT_CALENDAR_MISSING`). | Backend |
| D12 | File storage, virus scan, document snapshots | Closed | Files go to private storage. ClamAV scans each upload before anyone else can see it, and only CLEAN files are served. Downloads are checked against their SHA-256, and only the owner can download a document. Files a crash left without a row are now removed. | Slices C2 and D2. See [0006](0006-orphaned-file-cleanup.md). | Backend |
| D13 | Vector or keyword search for the AI assistant | Deferred | Only a small education chatbot is built: Gemini gets every approved lesson, without a search step. The rest of the AI assistant (guide section 14) is not built; of the schema's AI tables only the capability, model release and evaluation tables are used. | See [0008](0008-rag-deferred.md). | ML |
| D14 | API versions and ID range | Partly closed | Everything is under `/api/v1`. There is one error format, `page`/`pageSize` paging, and an explicit `paperRunId` in request bodies. IDs are checked to be safe integers (`shared/ids.js`). **Open:** the generated frontend client. | `docs/openapi.yaml`, `npm run check:openapi`, the Bruno contract run ([0007](0007-bruno-contract-run.md)). | Backend and frontend |
| D15 | Production setup and targets | Open | Only the two demo servers with Oracle Free are decided: one on a VPS (in use) and one on AWS (not made yet). Hosting for real use, backups and targets are not. | See [0009](0009-production-topology-open.md). | Scope and release |
| D16 | Data retention, privacy, support access | Open | Not decided. | See [0010](0010-retention-privacy-open.md). | Scope and release |
| D17 | Keep app data and demo data apart | Closed | `02a-reference.sql` holds what the app needs to run, and `02b-demo.sql` holds the demo story. Demo passwords come only from `npm run seed:dev`. Staff are created with `npm run staff:create`, which writes an audit record. | Slice B4 (`log-b4.md`), the Oracle test. | Backend |
| D18 | Checks for broken data | Closed | The `bns_cek_validasi` view (22 SQL rules) plus independent JavaScript checks run in `npm run check:data` and in an hourly worker job. `npm run db:upgrade` proves that no row changed. | Slices B3, B4 and C1, `backend/src/db/dataChecks.js`. | Backend |
| D19 | Portfolio value and performance | Partly closed | Method `VAL-1.0`: equity and profit come from the ledger. A missing price gives `null`, never 0, and an old quote sets `valuationStale`. **Open:** `returnPercent` stays `null` until a return method (time-weighted or money-weighted) is approved. | Slice B4, `portfolio/valuation.rules.js` and its tests. | Scope and release |

## Other decisions (ADRs)

| No. | Decision | Status |
| --- | --- | --- |
| [0001](0001-schema-generator-not-flyway.md) | The Python generator owns the schema, not Flyway | Accepted |
| [0002](0002-node-24-and-pinned-versions.md) | Node 24 and exact dependency versions | Accepted |
| [0003](0003-direct-sql-only.md) | Direct SQL only | Accepted |
| [0004](0004-email-sign-in-codes.md) | Sign-in codes by e-mail | Accepted |
| [0005](0005-run-in-utc.md) | The API and the worker run in UTC | Accepted |
| [0006](0006-orphaned-file-cleanup.md) | Remove files that no row points to | Accepted |
| [0007](0007-bruno-contract-run.md) | Bruno contract run against a running API | Accepted |
| [0008](0008-rag-deferred.md) | Retrieval (RAG) for the AI assistant | Deferred |
| [0009](0009-production-topology-open.md) | Production setup and targets | Open |
| [0010](0010-retention-privacy-open.md) | Data retention, privacy and support access | Open |
| [0011](0011-docker-image-and-ci.md) | One Docker image for the API and the worker; CI in GitHub Actions | Accepted |
| [0012](0012-module-boundaries.md) | Module boundaries: one writer per table, enforced by lint | Accepted |
| [0013](0013-retries-and-worker-recovery.md) | Safe retries and worker recovery | Accepted |
| [0014](0014-sell-on-the-day-you-buy.md) | Shares can be sold on the day they were bought | Accepted |

## How to add a decision

1. Copy an existing file and give it the next number.
2. Keep the same parts: Status, Context, Decision, Consequences, Evidence.
3. Add a row to the table above. If it closes a D-item, update that row too.
4. To change a decision, write a new file. Mark the old one "Replaced by NNNN"; do not rewrite it.
