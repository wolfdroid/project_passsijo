# BIONS backend: current implementation in brief

*State of the branch `docs/fix-doc-errors` at `62fc226`, 11 December 2026. `main` is still at `f4406e0`: pull requests #23 (small bugs), #24 (guide gaps) and #25 (doc errors) were not merged yet. For details see `backend/README.md`; for gaps against the guide see `GUIDE-CHECK.md`.*

## What it is

The backend of BIONS, a **paper-trading** app. Customers get simulated money, trade Indonesian stocks against a simulated market, and see their portfolio, documents and community posts. No real money or real exchange is involved. There is no web or mobile app in this repo yet; the plan for the web app is in `frontend/BIONS-Frontend-Developer-Guide.md`.

## Technology

| Part | Choice |
| --- | --- |
| Runtime | Node 24, ES modules |
| Web framework | Express 5, with helmet, CORS and rate limits |
| Database | Oracle, through `oracledb` (Thin mode) and plain SQL; no ORM |
| Validation | Zod 4 on every request |
| Sign-in | bcrypt passwords, short-lived JWT access tokens, refresh tokens stored hashed |
| Files and PDFs | Private disk storage, ClamAV virus scan, PDFs with pdfkit |
| E-mail | nodemailer (Mailpit locally) |
| API description | OpenAPI file `backend/docs/openapi.yaml` (128 operations), served with Swagger UI |

## How it is built

- **Two processes, one code base.** The **API** answers requests. The **worker** runs background jobs once per second. Both use the same database and settings.
- **Modules.** `backend/src/modules/` has one folder per area. Each has routes, a service, a repository (SQL) and pure rules. The boundaries are in decision 0012.
- **Schema.** A Python generator builds the Oracle schema (118 tables) from `database_template/tools/schema_v11.json`; there is no Flyway (decision 0001). At startup the API and the worker compare every table and column (type and size) with `backend/src/db/schemaManifest.json`. They refuse to start when one is missing or different, and report extra ones.
- **Money.** Exact amounts as BigInt minor units (sen), never floating point. Every money movement is a balanced journal, and posted journals cannot be changed.
- **Safe retries.** Money and order requests need an `Idempotency-Key`. A retry gets the stored answer, and `GET /requests/{key}` tells an unsure client what happened.
- **Time.** The app runs in UTC; trading days and settlement follow Asia/Jakarta time.

## What a customer can do

| Area | What is built |
| --- | --- |
| Account and sign-in | Register, sign in, refresh, log out; a new device needs an e-mailed code; sessions can be ended; onboarding steps and consents |
| Paper money | A paper account with runs that each start with a balance; top up, withdraw, reset a run |
| Trading | BUY and SELL limit orders, DAY expiry, cancel; holds on cash and shares; fees with minimum and maximum; partial fills; T+2 settlement at 08:00 WIB. An order shows the price data it was checked against (`marketCheck`), and each fill shows when it settles |
| Market | Daily price limits, a simulated quote every 5 seconds, a trading calendar to 2027-12-31, watchlists, price history |
| Portfolio | Cash, positions, value, profit and loss from the ledger (`returnPercent` is still empty, D19) |
| Documents | Trade confirmations and monthly statements as PDF, sent as notices and e-mails |
| Notifications | In-app notifications and e-mail, with a switch per category and channel. Push is built behind `PUSH_ENABLED` (off by default), but its sender only writes a log line: nothing reaches a phone yet |
| Community | Profiles, posts with revisions, replies, reactions, follows, blocks, reports |
| Research | Published research with versions and attachments |
| Support | Support cases and replies |

## What staff can do

Staff sign in with an e-mailed code every time, and each action needs a role (MODERATOR, SUPPORT, RESEARCH_PUBLISHER, TRADING_OPS, AI_OPS, SECURITY_OPS, ADMIN).

- **Moderators:** review a queue of reported or held revisions, then KEEP, HIDE, REMOVE, WARN or RESTRICT. Automated screening holds risky posts first.
- **Research publishers:** write, review and publish research; files must pass the virus scan.
- **Support:** handle cases.
- **Operations:**
  - switch services off and on (order submission, transfers, market data, AI, posting, uploads);
  - open incidents, record each step, and link a service switch to one (runbook: `docs/runbooks/incident.md`);
  - see a status page with backlogs (outbox, settlements, documents, e-mails, file scans) and data checks;
  - replay dead outbox events.
- **Security (SECURITY_OPS or ADMIN):** find a user, suspend or reinstate them, end their sessions, remove a staff role. Only ADMIN can change another staff user.

Staff changes are audited.

## Background jobs (worker)

16 jobs, in the order they run: `reconcile_unknown`, `expire_orders`, `settlement`, `market_feed`, `activate_queued`, `acknowledge`, `matching`, `outbox_dispatcher`, `document_generation`, `email_delivery`, `push_delivery`, `file_scan`, `upload_cleanup`, `orphan_files`, `research_publish`, `data_check`.

`email_delivery`, `push_delivery` and `file_scan` run only when e-mail, push or the virus scanner is switched on.

Jobs claim work with locks or leases, so a crash or a second worker does not do the same work twice. The outbox turns events into notifications and document requests.

## Tests and delivery

| Check | Count / result |
| --- | --- |
| Unit tests (no database) | 269 |
| API tests (fake repositories) | 102 |
| Oracle integration tests (TEST schema) | 131 (4 need ClamAV) |
| Contract run | Bruno collection against a running API |
| Data checks | 22 SQL rules plus JavaScript checks (`npm run check:data`, and hourly in the worker) |
| CI | GitHub Actions: a secret scan of the repo and the image, lint, OpenAPI check, unit and API tests, a dependency audit, the Docker image and its digest, a fresh Oracle test schema, integration tests (a skipped one fails the run), data checks, and a contract run against the API in the image. Test reports are kept 14 days |

Run it locally with `npm run dev` and `npm run worker:dev` in `backend/`. The setup steps are in `README.md` and `RUN-AND-TEST.md`.

## Not built yet

- the AI assistant (guide 14);
- the web and mobile apps;
- real push delivery (it needs an FCM or APNs project);
- external sign-in and account recovery;
- production hosting and backups;
- retention rules.

The 25 small bugs, 13 missing guide items and 13 doc errors that `GUIDE-CHECK.md` listed on 10 December are fixed on this branch, except for a few small leftovers named there (section 1).
