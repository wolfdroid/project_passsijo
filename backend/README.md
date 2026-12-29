# BIONS Backend (API)

The BIONS paper-trading API, built with **Node.js, Express 5 and Oracle**. All money and trades are simulated.

What is built so far:

**Slice A: foundation**
- The server starts safely: it checks settings, the database connection and the schema version.
- Health checks and API documentation (Swagger UI).
- Sign-in: register, login, refresh, logout, with server-side sessions.
- Ownership checks: a customer only sees their own data.
- Read-only market data: instruments, synthetic quotes, today's trading session.
- One staff route, to show how staff role checks work.

**Slice B1: the trading API**
- Open a paper account with Rp100,000,000 starting cash.
- Cash and buying power, calculated from the double-entry ledger.
- Virtual top-up and withdrawal, with limits.
- Place, list, view and cancel LIMIT orders. Each order is checked against lot size, price step, daily price limits and buying power (or shares to sell).
- Positions with sellable shares.
- Safe retries with `Idempotency-Key`, and a route that tells a client what happened to a request it is unsure about.
- Resetting the simulation.

**Slice B2: the background worker** (`npm run worker:dev`, a second process next to the API)
- A synthetic price feed: a daily bar (reference price and price limits) and a new quote every 5 seconds during trading sessions.
- Order life cycle: queued orders are sent when their session opens, then acknowledged; DAY orders that did not fill expire after the close.
- Matching: orders fill against the synthetic quotes (buy at the ask, sell at the bid), in parts when liquidity is short, with fees, a balanced journal and a position update.
- T+2 settlement at 08:00 WIB on the due day: purchases are paid, sale money becomes spendable.
- An outbox dispatcher with leases and claim versions, and catch-up after a crash or restart.

**Slice B3: hardening**
- Posted journals can never change: database triggers refuse UPDATE and DELETE, and refuse posting an unbalanced journal. Mistakes are fixed with a reversal journal.
- Journals are written as DRAFT, then posted once all lines are in.
- An audit record, in the same transaction, for account lock-outs, simulation resets and service-switch changes.
- Staff can switch a service off and on (`PUT /staff/ops/service-controls/{serviceCode}`) with a reason and an optional end time.
- Fee minimum and cap per fill.
- No order without a known settlement day (`503 SETTLEMENT_CALENDAR_MISSING`).
- A full connection pool answers `503 DATABASE_BUSY` with `Retry-After`, not a generic 500.
- A separate test schema (`PASSSIJO_TEST`), `db:build`, `check:data` and `check:openapi`.

**Slice B4: valuation, market history and operations**
- Portfolio performance (`GET /accounts/{id}/performance`): equity, money paid in, realized and unrealized profit, all from the ledger. A missing price gives `null`, never 0.
- Daily price bars per stock and index levels. The worker marks a day's bars final after the close.
- The worker has its own health port (`/health/live`, `/health/ready`, `/health/worker`). Staff get one status page for backlogs, data checks and the connection pool.
- The seed is split into reference data and demo data. `npm run staff:create` makes the first operator on a database without demo users.
- `npm run db:upgrade` replaces the views and triggers of an existing schema and proves that no row changed.

**Slice C1: account experience**
- Terms and consents: a customer accepts the current terms (or grants and revokes a consent) and the API keeps every decision. A paper account can only be opened after the current terms are accepted.
- Display preferences: language, hidden balances, text size, theme and compact layout.
- Watchlists with the newest quote of each stock.
- In-app notifications made by the worker from outbox events (fills, expiries, settlements, account opened, support replies), and notification switches per category and channel.
- Support cases: customers open and follow cases; support staff take, answer and resolve them.
- Proof that five refreshes at the same moment never give two sessions (AUTH-04), and an hourly data check in the worker.

**Slice C2: documents and e-mail**
- Trade confirmations: when an order ends with fills, the worker makes a PDF confirmation with the saved fills and fee lines.
- Monthly statements on request, once the month is over: balances, cash movements, trades with fees, and holdings.
- Every page says SIMULATED, is numbered "page X of Y", and the same data always gives the same file. Files are kept in private storage and downloaded only by their owner, checked against their SHA-256.
- E-mail copies of account, support and document notices through SMTP (Mailpit in DEV), only to verified addresses, with retries and a check of the user's switch right before sending.

**Slice D1: community and moderation**
- Public profiles (handle, display name, bio, badge) that never show accounts, holdings or the user id.
- Posts and replies as plain text. An edit adds a revision and names the revision it started from, so two edits at once cannot overwrite each other. Older revisions stay readable.
- A feed (all, or only profiles I follow, optionally by topic), reactions, follows and blocks.
- Automated screening of every revision: a guaranteed-profit promise (or two kinds of warning sign) holds the post for a moderator.
- Reports that name the exact revision the reader saw, a moderation queue, decisions (KEEP, HIDE, REMOVE, WARN, RESTRICT) with an audit record, and time-bound restrictions that end by themselves.
- Notifications for a reply to my post and for a moderation decision on it.

**Slice D2: uploads and published research**
- Controlled uploads: the file is streamed into private storage, its type is checked from its first bytes, and it waits in quarantine until the worker has scanned it with ClamAV. Only CLEAN files are ever shown or downloaded; a threat is deleted at once.
- Published research for readers: PUBLIC documents for everyone, ENTITLED ones with an access grant, INTERNAL ones for staff. Downloads are checked against their SHA-256.
- A research workflow for staff with four eyes: one publisher submits, another approves or asks for changes. Publishing supersedes the previous version; a scheduled version is published by the worker. Every step is audited.
- Posts can carry up to 4 images or PDFs and cite up to 3 public research versions.

**Slice E1: devices, sign-in codes and push tokens**
- A sign-in from a device the account has not used before needs a 6-digit code sent by e-mail. Staff need a code at every sign-in, which is their MFA step. The first code also marks the e-mail address as verified.
- Devices are known by a random key that only the client keeps (the app's secure storage, or an HttpOnly cookie in the browser); the database stores only hashes of keys and codes.
- Customers list, rename and remove their devices. Removing a device ends its sessions and its push token at once, and it can never sign in again. The owner gets a `NEW_DEVICE_SIGN_IN` notice on every channel.
- The app registers its FCM push token (one per device). Logout ends it. Sending is built but off, and its sender only writes a log line (see 6m).
- An allow-list of in-app links (`/orders/42`, `/settings/devices`, ...) and a route that tells the app whether this user may open one.
- E-mail is now required: the API refuses to start without `EMAIL_ENABLED=true` (Mailpit in DEV). The `STAFF_MFA_REQUIRED` switch is gone.

**Slice C3: onboarding**
- A risk questionnaire (5 questions, versioned) scored on the server into CONSERVATIVE, MODERATE or AGGRESSIVE. A result is valid for 12 months; a new one supersedes the old one, and only option codes are stored.
- A paper account is now opened only through an application: `POST /applications` replaces `POST /accounts`. It needs the current terms accepted and a current risk profile. The system approves it at once and opens the account, first run and starting cash in the same transaction, with the application history (CREATED, SUBMITTED, APPROVED).
- Approval only means "may use the simulator". The band is shown but does not limit trading.

**Small gaps (7 December 2026)**
- The API and the worker run in UTC (`TZ=UTC`; any other `TZ` is refused). A test runs the time helpers under UTC and under Asia/Jakarta and gets the same answers.
- A worker job removes stored files that no row points to (left by a crash), after a grace time, with an audit record.
- A Bruno contract run against a running API: `npm run test:contract`.
- The decision log for the guide's D01–D19 is in [`docs/decisions/`](../docs/decisions/README.md).

**Small bugs and guide gaps (10 December 2026)** (see [6m](#6m-guide-gaps-operations-staff-tools-and-delivery), `../log-small-bugs.md` and `../log-guide-gaps.md`)
- The whole schema is checked at startup, and the JWT key can be changed without signing everyone out.
- Staff can open incidents, suspend or reinstate a user, end sessions and remove staff roles.
- An order shows what it was checked against, and each fill shows when it settles.
- Downloads are streamed, bounced e-mail addresses get no more mail, and push delivery exists behind `PUSH_ENABLED`.

---

## 1. What you need

| Tool | Version |
| --- | --- |
| Node.js | 24 or newer (tested on 24.21) |
| npm | 11 (comes with Node) |
| Oracle | The `oracle-alp` container with the BIONS schema in `PASSSIJO_DEV`. New here? Follow [`../README.md`](../README.md) from step 1: it sets up Docker, the database user and the schema. |

## 2. First-time setup

```bash
cd backend
npm ci                          # install the exact versions from package-lock.json
cp .env.example .env            # PowerShell: Copy-Item .env.example .env
```

Open `.env` and fill in the values marked as required:

- `DB_PASSWORD`: the password of the `passsijo_dev` database user.
- `JWT_SECRET_HEX`: a new random secret. Create one with:
  `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"`
- `DEV_DEMO_PASSWORD`: a password of at least 15 characters for the demo users.
- E-mail (slice E1, required): start Mailpit as shown in [6g](#6g-documents-and-e-mail-slice-c2) and keep `EMAIL_ENABLED=true`. Sign-in codes go there, so without it nobody can sign in on a new device, and the API refuses to start.
- Optional (slice D2): `UPLOADS_ENABLED=true` and `CLAMAV_HOST=127.0.0.1` once ClamAV runs (see [6i](#6i-uploads-and-published-research-slice-d2)). Without them uploads answer `503 UPLOADS_DISABLED`.
- Optional (education chatbot): `GEMINI_API_KEY`, a key from Google AI Studio. Without it the assistant is off: a question answers `503 CAPABILITY_DISABLED`.

Then:

```bash
npm run db:check    # can we reach Oracle, and does its schema match this code?
npm run seed:dev    # give the demo users (sim.budi, sim.sari, sim.admin, ...) DEV_DEMO_PASSWORD
npm run dev         # start the API on http://localhost:3000 (restarts when files change)
```

Open http://localhost:3000/docs to try the API in the browser.

> `.env` and `.env.test` hold secrets. They are listed in `.gitignore`. Never commit them.
>
> Rebuilding the database with `00-run-all.sql` removes the demo passwords. Run `npm run seed:dev` again afterwards.

## 3. Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the API and restart it when a file changes. Reads `.env`. |
| `npm start` | Start the API (production style). Settings come from the environment. |
| `npm run worker:dev` | Start the background worker and restart it when a file changes. Reads `.env`. |
| `npm run worker` | Start the background worker (production style). |
| `npm run db:check` | Check the database connection and that every table and column is as the code expects and that the ledger triggers refuse a change to a posted journal, then exit. |
| `npm run schema:manifest` | Rebuild `src/db/schemaManifest.json` from `database_template/tools/schema_v11.json` after a schema change. No database needed. |
| `npm run seed:dev` | Set the demo users' password. Only runs when `BIONS_ENV=DEV` or `TEST`. It also hands the seeded documents of `sim.budi`, which have no file, to the worker. In DEV it also gives the seeded research versions a small PDF and the seeded post attachments a generated file, which the worker then scans (D2). |
| `npm run seed:market` | Fill the synthetic daily price history (from January 2025) that the stock and index charts need. For DEV; the set-up of a new [AWS TEST server](../docs/runbooks/aws-server.md) runs it too. Safe to run again: it keeps existing stock bars and quotes, but replaces the index levels of the dataset. Run it after `seed:dev`. It also adds 16 made-up stocks, so there are 22 in all. |
| `npm run seed:history` | Fill DEV with two years of made-up activity: 38 new customers plus a longer history for `sim.budi` and `sim.sari`, about 5,000 orders, top-ups, resets, watchlists, posts, support cases, notifications and PDF documents. Everything goes through the real services and jobs with their clock set in the past, so `check:data` still passes. Only runs when `BIONS_ENV=DEV`. **Before it:** make a [backup](../docs/runbooks/backup-restore.md) (ledger rows cannot be deleted), run `seed:market`, and stop the worker. Takes about two minutes. A second run changes nothing; after a run that stopped halfway, restore the backup. The new customers (`sim.bagas`, `sim.tiara`, … see `scripts/seed-history-content.js`) sign in with `DEV_DEMO_PASSWORD`. |
| `npm run seed:test` | The same for the test schema (reads `.env.test`). |
| `npm run seed:research` | Put the BIONS research notes of `scripts/research-notes/files/` in the database, each with its own PDF. Only `BIONS_ENV=DEV` or `TEST`. Run it after `seed:dev` and `seed:market`; the worker then scans the files. Safe to run again. A note whose prices are not the prices of this database is skipped and named. |
| `npm run research:render` | Print the research notes again after a change in `scripts/research-notes/`, or for a database with other prices: the PDFs above and those of the web demo. Needs Chrome or Edge on this computer. |
| `npm run db:build -- --yes` | Rebuild `PASSSIJO_DEV` from `database_template/db` (deletes its data). |
| `npm run db:build:test` | Rebuild the test schema (reads `.env.test`). |
| `npm run db:build -- --yes --reference` | Rebuild with reference data only: roles, calendar, stocks, policies. No users or orders. |
| `npm run db:upgrade` | Replace the views and triggers of the existing schema without losing data, then check row counts and data. Stop the API and the worker first. `db:upgrade:test` for the test schema. |
| `npm run staff:create -- --username <name> --email <e-mail> --role <ROLE> --reason "<why>"` | Create a staff user with roles and an audit record. The e-mail address is required: every staff sign-in sends a code there. The password comes from `STAFF_PASSWORD` or a hidden prompt. Production also needs `--approval <ticket>`; `--expires <YYYY-MM-DD>` ends the roles after that day. `staff:create:test` for the test schema. |
| `npm run education:evaluate` | Asks the learning assistant the 45 evaluation questions with the real Gemini (needs `GEMINI_API_KEY`) and stores the result. A model needs a passed run before it can be approved. |
| `npm run check:data` | Read-only data check: the `bns_cek_validasi` view plus four JavaScript checks. `check:data:test` for the test schema. |
| `npm run check:openapi` | Check `docs/openapi.yaml` and that it lists exactly the app's routes. No database needed. |
| `npm run lint` | Check code style with ESLint. |
| `npm test` | Run unit tests and API tests (no database needed). |
| `npm run test:unit` | Run only the unit tests. |
| `npm run test:api` | Run only the API tests. |
| `npm run test:integration` | Run tests against real Oracle. Needs `.env.test` (see `.env.test.example`). |
| `npm run test:contract` | Run the Bruno collection (`bruno/`) against a running API: start `npm run dev` (and Mailpit) first. Extra arguments go to `bru run`. |
| `npm run test:acceptance` | Check a browser and a phone together against running services: sign-in, one order in both, a lost reply, cancel, signing out a device. Fails while the terms are not approved. Runs against this computer, or against the one https host named in `ACCEPTANCE_TEST_HOST`. See [`docs/integration/`](../docs/integration/README.md). Leaves two test customers behind. |

## 4. Folder structure

```text
backend/
  src/
    server.js            starts the process: config -> database -> schema check -> listen; clean shutdown
    selfCheck.js         checks an install (the Docker image) without a database
    app.js               builds the Express app (middleware order, routes); does not listen
    services.js          creates every service and connects it to its repository ("wiring")
    worker.js            starts the background worker: the same checks, then a tick loop that never overlaps
    workerJobs.js        creates the worker's jobs, in tick order, and runs them once per tick
    config.js            reads and checks environment variables once
    db/
      oracle.js          connection pool, withConnection, withTransaction, withReadOnlySnapshot
      schemaCheck.js     compares every table and column with schemaManifest.json (made by
                         schema:manifest); refuses to start when one is missing or different
      oracleErrors.js    recognises Oracle errors (unique constraint, database down)
      dataChecks.js      the data checks behind check:data and db:upgrade
      sqlScript.js       splits a .sql file into statements (";" for SQL, "/" for PL/SQL)
      upgrade.js         db:upgrade: replace views and triggers, prove that no row changed
    middleware/          request id (also on every log line), logging, JSON-only bodies, validation, authentication,
                         staff roles, origin check, rate limit, 404, error handler
    modules/
      health/            /health/live, /health/ready
      identity/          register, login, refresh, logout, /me, passwords, tokens;
                         staffProvisioning.js (used by staff:create); staffUsers.* (suspend, end
                         sessions, remove roles); display preferences;
                         devices, sign-in codes and push tokens (device.rules.js, device.repository.js,
                         devices.service.js, signInCode.js for the code e-mail)
      deeplinks/         POST /me/deep-links/check: allow-list plus the owning module's read check
      consent/           terms and consent decisions (consent.rules.js), isPermitted() for other modules
      notification/      in-app notifications from outbox events; templates and switches in
                         notification.rules.js; e-mail copies (email.rules.js, email.service.js,
                         email.job.js); push delivery (push.service.js)
      documents/         trade confirmations and monthly statements: rules (periods, totals),
                         PDF rendering (documents.render.js), SQL, routes and the worker job; the seeded
                         documents get their PDF through documents.fixtures.js
      support/           customer and staff support cases; SLA and access rules in support.rules.js
      community/         public profiles, posts and replies with revisions, feed, reactions, follows
                         and blocks; handles and visibility in community.rules.js; the attachment
                         scan status (syncAttachmentScan, called by the files service)
      moderation/        screening, reports, the moderation queue and decisions, restrictions;
                         detectors, decision effects and restriction timing in moderation.rules.js
      files/             uploads: type and scan rules (files.rules.js), pictures without their metadata
                         (imageMetadata.js), quarantine, the scan and cleanup jobs, POST /uploads, DEV files for seeded attachments (files.fixtures.js),
                         the orphaned-file cleanup (orphanFiles.service.js)
      research/          published research: access and workflow rules (research.rules.js), reader
                         and staff routes, the scheduled-publish job, DEV research PDFs (research.fixtures.js)
      education/         education chatbot: the lessons (education.lessons.js), which ones may be used and what is
                         refused (education.rules.js), the limits per user, the evaluation, the Gemini call and the check of its reply
      accounts/          account opening (inside an application), cash view, run reset; runContext.js locks a run
      onboarding/        risk questionnaire and scoring (onboarding.rules.js), risk results, account applications
      ledger/            double-entry rules (ledger.rules.js) and journal / balance SQL; creates and
                         archives runs
      transfers/         virtual top-up and withdrawal
      trading/           order rules (trading.rules.js), place / list / view / cancel orders;
                         execution.repository.js: the worker's orders, fills, charges and settlements
      portfolio/         positions (owned, settled, sellable shares) and their writes by the worker;
                         valuation.rules.js and performance (equity, money paid in, profit)
      requests/          Idempotency-Key receipts and GET /requests/{key}
      market/            instruments, quotes, daily bars, index levels, trading calendar, watchlists;
                         marketData.repository.js: the quotes and bars the worker produces
      simulator/         worker jobs: price feed, order life cycle, matching, settlement;
                         simulator.rules.js holds the pure price, fill and settlement maths.
                         Owns no tables: it uses the market, trading, portfolio and ledger
                         repositories it is given
      ops/               service switches (and their check), incidents, outbox events and their dispatcher,
                         audit records, the staff status page, the worker health port,
                         the scheduled data check (dataCheck.job.js)
    shared/              small helpers: errors, logger, clock, time, money, ids, pagination;
                         schemas.js (Zod pieces, plainText), text.js (cleaning plain text),
                         http.js (Content-Length, the upload reply);
                         fileStorage.js (private files), mailer.js (SMTP with Nodemailer),
                         virusScanner.js (ClamAV's clamd protocol over TCP), deepLinks.js (the
                         in-app link allow-list), requestContext.js (the request id for log lines),
                         pushSender.js (writes pushes to the log)
  docs/openapi.yaml      the API contract (served at /docs)
  bruno/                 the contract collection run by npm run test:contract
  Dockerfile             the image for the API and the worker (build from the repository root)
  scripts/               db-check.js, db-build.js, db-upgrade.js, seed-dev.js, staff-create.js,
                         check-data.js, check-openapi.js, contract.js, schema-manifest.js,
                         secret-scan.js, restore-check.js (run by infra/restore-check.yml)
  test/
    unit/                pure functions
    api/                 the real app with in-memory fake repositories
    integration/         real Oracle
    helpers/             fake database, fake repositories, test config, pdfText.js (reads PDF text),
                         signIn.js (fake mailer and the two-step sign-in)
  var/files/             generated documents and uploads (FILE_STORAGE_DIR); git-ignored, never served directly
  var/files-test/        the same for the tests, so their clean-up cannot delete files of DEV
  var/contract-device-key  the device key of the Bruno run (made on its first run; git-ignored)
```

### How a request flows through the layers

```text
route  ->  middleware (auth, validation)  ->  controller  ->  service  ->  repository  ->  Oracle
```

| Layer | File name | Does | Never does |
| --- | --- | --- | --- |
| Route | `*.routes.js` | Connects a URL and method to middleware and a controller | Business rules |
| Controller | `*.controller.js` | Reads checked input, calls the service, picks status code and headers | SQL, business rules |
| Service | `*.service.js` | Business rules, ownership checks, where a transaction starts and ends | Use `req` / `res` |
| Repository | `*.repository.js` | SQL with bind variables; turns rows into camelCase objects | Commit, open its own connection, choose HTTP responses |
| Schemas | `*.schemas.js` | Zod shapes of request bodies and parameters (`.strict()`) | Database checks |
| Mapper | `*.mapper.js` | Chooses which fields the API returns | Return password hashes or raw rows |
| Rules | `*.rules.js` | Pure calculations (fees, limits, buying power, balanced journals) | Read the database, the clock or settings |

### Module boundaries

Each table is written by one module, the one that owns it in developer guide 3.3 ([decision 0012](../docs/decisions/0012-module-boundaries.md)). Another module may read it, but a write goes through the owner's repository or service, in the caller's transaction.

- A module never imports another module's repository, service, routes or jobs. They are passed in by the wiring: `src/services.js` for the API, `src/workerJobs.js` for the worker, and the scripts.
- Across modules, import only pure `*.rules.js` files, `accounts/runContext.js`, or `files/files.fixtures.js` (DEV seed only).
- `shared/`, `middleware/` and `db/` never import a module.
- `npm run lint` enforces all three (`no-restricted-imports` in `eslint.config.js`).

## 5. Rules used everywhere

- **Settings:** only `config.js` reads `process.env`. Wrong settings stop the start with a clear list.
- **Money:** a string with two decimals on the API (`"5000.00"`). Oracle `NUMBER` values are read as strings and never pass through a floating-point number. `shared/money.js` has exact BigInt helpers.
- **Ids:** JSON numbers, checked to be safe integers.
- **Time:** stored and sent in UTC (`2026-12-02T03:00:00.000Z`). SQL reads timestamps with `TO_CHAR` and writes them with `TO_TIMESTAMP` in one fixed format, so the driver never guesses a time zone. Trading dates use Asia/Jakarta. The API and the worker set `TZ=UTC` themselves at startup; any other `TZ` stops the start (decision [0005](../docs/decisions/0005-run-in-utc.md)).
- **"Now":** code asks the injected `clock`, so tests can control time.
- **SQL:** values always go in bind variables (`:name`), never pasted into SQL text.
- **Transactions:** a service opens one with `db.withTransaction(...)` and passes the connection to repositories. Repositories never commit.
- **Errors:** services throw `AppError` with a stable code (for example `INVALID_CREDENTIALS`). The error handler sends:

  ```json
  { "error": { "code": "VALIDATION_FAILED", "message": "Please check the highlighted fields.", "details": [...], "requestId": "..." } }
  ```

  Unknown errors become a generic 500. Stack traces, SQL and Oracle messages never reach the client.
- **Logs:** one JSON line per event. Passwords, tokens, cookies and secrets are replaced with `[REDACTED]`. Request logs use the route pattern, not the real URL.
- **Validation:** every input is checked with Zod `.strict()` schemas, so unknown fields such as `role` or `balance` are rejected.

## 6. How sign-in works

1. `POST /api/v1/auth/login` checks the bcrypt password. Every failure gives the same `401 INVALID_CREDENTIALS`. After `LOGIN_MAX_FAILED_ATTEMPTS` wrong passwords, the account is locked for `LOGIN_LOCK_SECONDS`. Each IP address is also rate-limited.
   Then it checks the device (slice E1, see [6j](#6j-devices-sign-in-codes-and-push-tokens-slice-e1)): on a new device, and at every staff sign-in, the answer is `202 CODE_REQUIRED` and the session starts only after `POST /api/v1/auth/login/verify` with the e-mailed code.
2. On success the API creates a row in `BNS_AUTH_SESSION` (with its device) and returns:
   - an **access token** (JWT, 15 minutes) that the client sends as `Authorization: Bearer <token>`;
   - a **refresh token** (random, valid until the session ends, 7 days at most). The database stores only its SHA-256 hash.
     - `clientType: "WEB"` (default): the refresh token is set as an `HttpOnly`, `SameSite=Strict` cookie named `bions_refresh`, never in the body.
     - `clientType: "MOBILE"`: the refresh token is in the body, for the app's secure storage.
3. Every protected request checks the JWT **and** the session row. So logout, a revoked session or a suspended user takes effect immediately, even if the token still has minutes left.
4. `POST /api/v1/auth/refresh` swaps the refresh token for a new pair. Each refresh token works once. Using an old one again revokes the whole session (`REFRESH_TOKEN_REUSED`), because it may have been stolen. Clients must not run two refreshes at the same time: AUTH-04 proves that five refreshes with the same token at once give one new pair and four `REFRESH_TOKEN_REUSED`, and the session ends revoked. So a client keeps one refresh in flight and lets other requests wait for it.
5. `POST /api/v1/auth/logout` revokes the session and all its refresh tokens, and ends the push token of the device. The device stays trusted. The refresh cookie is cleared, unless it belongs to another session that is still active (a second account signed in later in the same browser): logging out one session never signs out another.

Staff routes also need the `STAFF` login, an active grant in `BNS_USER_ROLE`, and a session that was started with an e-mailed code (`mfa_verified_at`; otherwise `403 MFA_REQUIRED`). Since slice E1 every staff sign-in needs that code, in every environment: the old `STAFF_MFA_REQUIRED` switch is gone.

## 6b. How money actions work (slice B1)

**Safe retries (`Idempotency-Key`).** Every action that moves money or creates a record needs this header: account application (C3; it opens the account), top-up, withdraw, place order, cancel order and reset. It holds a UUID that the client creates once per intent and sends again only when retrying that same intent.
- Same key, same request: the API replays the first answer (header `Idempotency-Replayed: true`). No second order, no second transfer.
- Same key, different request: `409 IDEMPOTENCY_KEY_REUSED`. The same goes for a key you already used for another operation (for example a top-up, then a withdrawal): one key is one intent.
- Not sure whether a request went through (for example after a timeout)? Ask `GET /api/v1/requests/{key}?operation=PLACE_ORDER` instead of sending it again with a new key.
- Business refusals (409 or 422, for example `INSUFFICIENT_BUYING_POWER`) are stored too, so a retry gives the same answer. Input errors (400) are not stored; fix the input and retry.
- "Not now" answers are not stored either, so the same request can be sent again with the same key: `409 REQUEST_IN_PROGRESS` (another copy is still running), `409 ORDER_STATUS_UNCERTAIN` (wait, then send the same cancel again) and `503 OUTCOME_UNCONFIRMED` (check `GET /requests/{key}` first).
- How (guide 9.7): in ONE transaction the receipt is inserted first, then a savepoint, then the action. The first insert leaves the account and run empty: they come from the client, and only the action checks them, so a wrong or someone else's id answers 404, not a database error. A refusal rolls the action back to the savepoint and saves the `REJECTED` receipt in the same transaction. Two copies sent at once: the second waits on the receipt's unique key until the first commits, then replays it.

**Cash comes from the ledger.** There is no editable balance column. Every money movement is a balanced double-entry journal:

| Event | Debit | Credit |
| --- | --- | --- |
| Starting cash, top-up | SETTLED_CASH | SEED_OFFSET |
| Withdrawal | SEED_OFFSET | SETTLED_CASH |

`GET /accounts/{id}/cash` reads everything from one database snapshot:
`buyingPower = settledCash - reservedForBuyOrders - unsettledBuyPayables - pendingWithdrawals`.
Money from sales that have not settled yet is shown, but cannot be spent or withdrawn (`SETTLED_ONLY`).

**Placing an order** happens in one transaction that locks the run first, so two requests can never spend the same cash or sell the same shares:
1. `ORDER_SUBMISSION` must not be paused.
2. The instrument must be active and not suspended.
3. The quantity must be a multiple of the lot (100 shares).
4. The price must sit on a valid price step (for example Rp25 above Rp5,000) and inside the daily limits around the reference price.
5. **BUY:** value plus estimated buy fees is held from buying power. The fees come from the newest `SIM-FEE` version already in force when the order is placed: v1 (0.15% for a buy) until 31 December 2026, v2 (0.13%) from 1 January 2027. The order keeps that schedule for all its fills. **SELL:** owned, unheld shares are held, also shares bought today ([0014](../docs/decisions/0014-sell-on-the-day-you-buy.md)).
6. During trading phases the order is `PENDING_ACK`; outside them it is `QUEUED` for the next trading day.
7. The order, its events, the hold, an outbox event and the request receipt are saved together.

Every money action names its `paperRunId`. After a reset, an old browser tab gets `409 PAPER_RUN_CLOSED` instead of trading in the new run.

**Lock order** (used everywhere, so transactions never deadlock): run → cash account → position → order → reservation.

## 6c. How the background worker works (slice B2)

Start it in a second terminal, next to `npm run dev`:

```bash
npm run worker:dev
```

It uses the same `.env`, code and database as the API. Every `WORKER_TICK_MS` (1 second) it runs these jobs once, in this order. A new tick starts only after the last one finished.

| # | Job | What it does |
| --- | --- | --- |
| 1 | `reconcile_unknown` | An order left `UNKNOWN` is decided from the evidence only: its fills, an `ACK` event, its last confirmed state and the session. It becomes `FILLED`, `PARTIALLY_FILLED` or `WORKING`, goes back to `QUEUED` or `PENDING_ACK` when it was never acknowledged, or ends as `EXPIRED` or `REJECTED` when its session is over. |
| 2 | `expire_orders` | A DAY order whose session has closed becomes `EXPIRED`; one still in `PENDING_ACK` becomes `REJECTED` (`NOT_ACKNOWLEDGED`). The hold is released. |
| 3 | `settlement` | Every `PENDING` settlement whose `due_at` has passed is settled (see below). |
| 4 | `market_feed` | Creates today's daily bar from pre-opening; writes a quote every 5 s during sessions (only while `MARKET_DATA` is on). |
| 5 | `activate_queued` | A `QUEUED` order whose session has opened goes to `PENDING_ACK`, or is `REJECTED` (suspended stock, price outside today's limits) and its hold released. |
| 6 | `acknowledge` | `PENDING_ACK` becomes `WORKING`. |
| 7 | `matching` | `WORKING` / `PARTIALLY_FILLED` orders are compared with the newest quote (no older than 15 s). Each tick takes only the orders that quote can fill, oldest first, up to `WORKER_BATCH_SIZE`, so resting orders never crowd out one that can fill. `noFreshQuote` counts the open orders whose stock has no fresh quote. |
| 8 | `outbox_dispatcher` | Publishes outbox events. Since C1, events that tell a customer something become in-app notifications first (see 6f); since C2, an order that ended with fills also gets a trade-confirmation request (see 6g). Other events are simply marked `PUBLISHED`. |
| 9 | `document_generation` | (C2) Makes up to 5 due PDF documents: claim, render and store, mark `GENERATED` (see 6g). |
| 10 | `email_delivery` | (C2) Only when `EMAIL_ENABLED=true`: sends up to 5 due e-mails (see 6g). |
| 11 | `data_check` | Runs the data checks of `check:data` on the first tick, then every `DATA_CHECK_EVERY_MINUTES` (60; `0` = off). Problems are logged and shown on `/health/worker`. |

Later slices add `push_delivery` (only when `PUSH_ENABLED=true`, see 6m), `file_scan` (only with a scanner), `upload_cleanup` and `research_publish` (see 6i) and `orphan_files` (see 6g), all between `email_delivery` and `data_check`: 16 jobs in total. The order of one tick is the list that `createWorkerJobs` returns in `src/workerJobs.js`.

**Prices.** All users see the same synthetic market. The price moves in a small random walk on valid price steps and never leaves the daily limits. Ask = last price, bid = one step lower. The random numbers come from a hash of stable ids (`draw()` in `simulator.rules.js`), not `Math.random`, so a day can be replayed.

**Fills.** BUY fills at the ask when ask ≤ limit; SELL fills at the bid when bid ≥ limit. Each quote offers each order a random 10–200 lots, so a big order fills in parts (`PARTIALLY_FILLED`). One fill is one transaction:

| Event | Debit | Credit |
| --- | --- | --- |
| Buy fill | INVESTMENT_COST (value + fees) | PAYABLE |
| Sell fill (profit) | RECEIVABLE (value − fees) | INVESTMENT_COST (average cost) + REALIZED_PNL |
| Sell fill (loss) | RECEIVABLE + REALIZED_PNL | INVESTMENT_COST |

Each fill also writes its fee lines, updates the position (average cost), lowers the hold, and creates a settlement row with `due_at` = 08:00 WIB on the second trading day after the trade. A fill key `quote:<quoteId>` is unique per order, so the same quote can never fill the same order twice.

**Settlement** (08:00 WIB on the due day, SIM-RULES-1.2):

| Side | Debit | Credit | Effect |
| --- | --- | --- | --- |
| BUY | PAYABLE | SETTLED_CASH | The purchase is paid; bought shares still owned count as settled |
| SELL | SETTLED_CASH | RECEIVABLE | Sale money can be spent or withdrawn |

**Outbox.** Events are claimed in a short transaction with `FOR UPDATE SKIP LOCKED`, a lease (`OUTBOX_LEASE_SECONDS`) and a `claim_version`. The handler runs outside the transaction. The result is saved only when the `claim_version` still matches, so a worker whose lease ran out cannot overwrite the worker that took over. Failures wait 2, 4, 8 … up to 300 seconds; after `OUTBOX_MAX_ATTEMPTS` the event becomes `DEAD`. A claim counts as an attempt: when a worker stops during the last allowed attempt (lease over, no result), the event becomes `DEAD` with `LEASE_EXPIRED` instead of being claimed again forever.

**Replaying a DEAD event.** `GET /api/v1/staff/ops/outbox/dead` (TRADING_OPS, SECURITY_OPS or ADMIN) lists them, newest first. `POST /api/v1/staff/ops/outbox/{id}/replay` with `{ "reason": "…" }` (TRADING_OPS or ADMIN, at least 10 characters) puts one back in the queue with the same id, dedupe key and payload and a fresh attempt budget, and writes an `OUTBOX_EVENT_REPLAYED` audit record. Check first whether the effect may already have happened (an e-mail may have gone out before the worker stopped).

**Crash safety.** Timers only wake the worker. What has to happen is always read from the database, so after a stop it catches up on the next tick: overdue settlements, missed expiries, events whose lease ran out. Every step is one transaction with a unique key (the price feed also locks the instrument's daily bar before it writes the next quote), so running a job twice (or two workers) never does the work twice.

> **Running the worker on `PASSSIJO_DEV` changes the seed data.** On its first tick it expires the seeded March 2026 orders, settles the seeded pending settlement, decides `sim.budi`'s `UNKNOWN` order and publishes the waiting outbox events. Rebuild the database (`00-run-all.sql`, then `npm run seed:dev`) to get the original seed back.

## 6d. Hardening (slice B3)

**Posted journals are locked by the database.** `08-trigger.sql` adds two triggers, so even a bug or a manual SQL session cannot rewrite history:

| Error | When |
| --- | --- |
| `ORA-20101` | UPDATE or DELETE of a POSTED journal |
| `ORA-20102` | Posting a journal with fewer than 2 lines, or debit ≠ credit |
| `ORA-20103` | Adding, changing or deleting a line of a POSTED journal |

`postJournal` therefore writes the journal as `DRAFT`, adds the lines, then sets it to `POSTED`, all in one transaction. To undo a journal, `reverseJournal` posts a new `REVERSAL` journal with debit and credit swapped and `reversal_of_id` pointing at the original. A journal can be reversed only once (a unique key), and a reversal itself is never reversed (`JOURNAL_IS_REVERSAL`); post a new, correct journal instead.

**Audit records.** `bns_audit_event` gets a row in the same transaction as the action, with `correlation_id` = the request's `X-Request-Id`. Passwords and tokens are never written.

| Action | Written when | Actor |
| --- | --- | --- |
| `ACCOUNT_LOCKED` | the failed login that locks the account | none (the user was not signed in) |
| `PAPER_RUN_RESET` | a simulation reset | the customer |
| `SERVICE_CONTROL_CHANGED` | `PUT /staff/ops/service-controls/{serviceCode}` | the staff user; metadata has the state before, the action, the reason and the end time |
| `OUTBOX_EVENT_REPLAYED` | `POST /staff/ops/outbox/{id}/replay` | the staff user; metadata has the event type, dedupe key, previous attempts, last error and the reason |
| `ORPHAN_FILES_REMOVED` | the worker removed stored files that no row points to (see 6g) | none (the worker); metadata has the count, the grace time and up to 20 keys |

Later slices write more actions, also in the same transaction:
- **sign-in and devices:** `SIGN_IN_CODE_FAILED`, `DEVICE_TRUSTED`, `DEVICE_REVOKED`, `EMAIL_ADDRESS_BOUNCED`;
- **staff and users:** `STAFF_USER_CREATED`, `STAFF_ROLE_REVOKED`, `USER_SUSPENDED`, `USER_REINSTATED`, `USER_SESSIONS_REVOKED`, `PERSONAL_DATA_REVEALED`;
- **incidents:** `INCIDENT_OPENED`, `INCIDENT_STEP`;
- **support, moderation and research:** for example `SUPPORT_CASE_ASSIGNED`, `MODERATION_DECISION` and `RESEARCH_VERSION_PUBLISHED`;
- **learning assistant:** `AI_CAPABILITY_CHANGED`, `AI_MODEL_APPROVED`.

The full list is in the header of `src/modules/ops/audit.repository.js`.

**Service switches.** `SECURITY_OPS` (which manages incidents and service controls) or `ADMIN` can switch `ORDER_SUBMISSION`, `SIMULATED_TRANSFERS`, `MARKET_DATA`, `AI`, `COMMUNITY_POSTING` or `UPLOADS`. The team that runs a service may switch it too, so the operator who sees an incident first can act: `TRADING_OPS` the first three, `AI_OPS` `AI` (guide 10.4). Anyone else gets `403 ROLE_REQUIRED`:

```json
PUT /api/v1/staff/ops/service-controls/ORDER_SUBMISSION
{ "action": "DISABLE", "reason": "Incident 12: quote feed is stale", "expiresAt": "2026-12-03T05:00:00Z" }
```

The reason needs 10–400 characters. `expiresAt` is only for DISABLE and must be in the future; the service then switches itself back on.

**Fee minimum and cap.** A fee rule in the fee schedule is either a plain rate (`"BROKER": 0.0012`) or `{ "rate": 0.0012, "min": 10000, "max": 500000 }` in rupiah. The minimum and cap apply **per fill**, so an order that fills in two parts can pay the minimum twice. That is why each fill checks the cash again instead of trusting the estimate made at placement. Each fill's charge row says which limit applied (`MIN`, `MAX` or none).

**Settlement calendar.** Placing an order needs the settlement day (T+2 trading days) to be in the calendar. If it is not, the order is refused with `503 SETTLEMENT_CALENDAR_MISSING`; a date is never guessed. If the calendar changes after an order was placed, the matching job skips that order (`calendarMissing` in the job result) instead of filling it.

**Database busy.** When every pool connection is in use (`NJS-040`, `NJS-076`) the API answers `503 DATABASE_BUSY` with `Retry-After: 2`. When the database cannot be reached it answers `503 SERVICE_UNAVAILABLE` with `Retry-After: 10`. Clients retry after that many seconds, with the same `Idempotency-Key` for POST routes.

**Upgrading an existing `PASSSIJO_DEV` without losing data.** Use `npm run db:upgrade` (section 6e).

## 6e. Valuation, market history and operations (slice B4)

**Performance (guide 9.9, VALUE-01).** `GET /api/v1/accounts/{accountId}/performance` values the active run (or the one given by `?paperRunId=`) in one read-only snapshot:

| Field | Meaning |
| --- | --- |
| `settledCash` | Spendable cash in the ledger. Holds are NOT subtracted: a hold is not money spent. |
| `unsettledSellReceivables`, `unsettledBuyPayables` | Sale money and purchase money still waiting for T+2. |
| `marketValue` | Shares × newest quote. |
| `totalEquity` | Settled cash + receivables − payables + market value. |
| `netContributions` | Starting cash + top-ups − withdrawals. Money paid in is never profit. |
| `realizedProfitLoss`, `unrealizedProfitLoss`, `netProfitLoss` | Net = realized + unrealized = equity − contributions, exactly. |

If a held stock has no quote:
- `valuationComplete` is false;
- the value fields are `null` (never 0);
- `missingPriceInstrumentIds` names the stock.

A quote older than the policy's `maxQuoteAgeSeconds` still counts, but sets `valuationStale`. `returnPercent` is the simple return `RET-SIMPLE-1` (`returnMethod`): `netProfitLoss / netContributions x 100`, two decimals, rounded half away from zero. Money paid in or out counts in full from the start (not time-weighted). It is `null` while the valuation is incomplete or when nothing was paid in. `method` is `VAL-1.0`. The rules are in `portfolio/valuation.rules.js`, and the guide's worked example is a unit test.

**Market history.**
- `GET /instruments/{id}/bars?from=&to=` returns daily bars: the newest revision per day, the last 30 days by default, at most 366 days.
- `GET /instruments/{id}/minute-bars` returns the newest day with a price in one-minute bars, made from the stored quotes when asked. Nothing extra is stored, and there is no volume per minute.
- Each bar has `isFinal`. The market feed marks every bar of a closed session final on its next tick.
- `GET /market/indices` returns each index's newest level. `isStale` is true when that level is older than the newest market day.
- `GET /market/indices/{indexId}/bars?from=&to=` returns an index's daily levels, with the same range rules as stock bars. The seed has 30 trading days per index up to 2 March 2026.
- The worker job `index_levels` calculates each live trading day's level from the member stocks (`BNS_INDEX_CONSTITUENT`): value-weighted and chained from the previous close, so a change of members never makes the index jump. A member without a price that day counts as unchanged; an index with no earlier level is skipped, never guessed.
- `GET /market/summary?sessionDate=` counts the stocks that rose, fell, stayed the same or had no price on a day, with total volume (shares), value and trades. Default: the newest day with prices.
- `GET /instruments?q=` searches the code (starts with) and the name (contains). Each instrument in the list has `latestDay`: last price, change and percent from the previous close, open, high, low, volume (shares), trades and value of its newest day.

**Order and cash history.**
- `GET /orders?status=WORKING,PARTIALLY_FILLED` takes several statuses; `group=OPEN` (every order that is not finished, UNKNOWN included) or `group=FINISHED` gives a tab instead. The answer has `counts` (`all`, `open`, `finished`) for the tab labels.
- `GET /orders/{orderId}` gives each fill's `value`, `fees` and fee lines (`charges`), a `fillSummary` (average price, value, fees, net amount) and, in the hold, what was held when the order was placed (`initialReservedCash`, `initialReservedQuantity`).
- `GET /accounts/{accountId}/cash/activity` lists every posted line of the run's settled cash (start, transfers, settlements, reversals), newest first, with the balance after each line.

**Worker health.** The worker listens on `WORKER_HEALTH_PORT` (default 3101; `0` turns it off), on the same `HOST` as the API:

| Path | Answer |
| --- | --- |
| `/health/live` | 200 while the process runs. |
| `/health/ready` | 200 when a tick finished in the last `max(3 × tick, 30 s)` and the database answers. Otherwise 503 `NO_RECENT_TICK` or `DATABASE_UNAVAILABLE`. |
| `/health/worker` | The tick count, the last tick's start, end and duration, and each job's last success and last error (a run in which an item failed counts as an error), and `attention`: the backlogs a person has to look at. The AWS alarm listens to all of it. |

**Staff status page.** `GET /api/v1/staff/ops/status` (TRADING_OPS, SECURITY_OPS or ADMIN) shows:
- the outbox backlog: due, oldest, expired claims, dead;
- overdue settlements and `UNKNOWN` orders;
- the newest quote's age;
- the number of `bns_cek_validasi` rows;
- the connection pool.

`attention` lists what needs a person now:
- `OUTBOX_DEAD`;
- `OUTBOX_BACKLOG`, `OUTBOX_EXPIRED_CLAIMS`, `SETTLEMENT_OVERDUE` and `UNKNOWN_ORDERS` (backlogs older than 5 minutes);
- `DATA_VIOLATIONS`;
- `POOL_FULL`.

**Outbox handlers are safe to repeat (JOB-02).** A claimed event carries `dedupeKey`. A handler keys its local effect on it and passes it to an outside service as the idempotency key. If the worker dies after delivery but before it marks the event done, the next try delivers again, but the local effect happens only once.

**Orders list (API-02).** `GET /orders`:
- reads the total and the page in one snapshot;
- sorts by `submittedAt`, then `orderId` (both newest first);
- runs two SQL statements per page, whatever the page size.

**Seed split (guide D17).** The generator now writes the seed as two files:

| File | Holds | Loaded by |
| --- | --- | --- |
| `02a-reference.sql` | Roles, the calendar and session phases, stocks and their rules, simulated market data, policies, fee schedules, catalogues. | `00-run-all.sql` and `00-run-reference.sql` |
| `02b-demo.sql` | The demo users (`sim.*`), accounts, orders, posts, AI chats and so on. | `00-run-all.sql` only (DEV and TEST) |

The generator refuses to write the files if a reference row points at demo data. A full build has 119 tables and 57,958 rows. A reference-only build (`npm run db:build -- --yes --reference`) has 5,996 rows and no users. Create the first operator with:

```text
npm run staff:create -- --username ops.ani --email ops.ani@bions.test --role TRADING_OPS --role ADMIN --reason "First operator" [--approval <ticket>] [--expires <YYYY-MM-DD>]
```

The script:
- asks for the password twice without showing it (or reads `STAFF_PASSWORD`);
- checks the password rules;
- writes the user, one role grant per role and a `STAFF_USER_CREATED` audit record, in one transaction.

It refuses a username that is already taken, an unknown role and `CUSTOMER`. Production (`NODE_ENV=production`, always so in `PAPER_PROD`) also needs `--approval`. With `--expires <YYYY-MM-DD>` the roles end by themselves after that day.

**Upgrade in place (MIG-01).** `npm run db:upgrade` re-runs `05-laporan.sql` (views) and `08-trigger.sql` (triggers) through the Oracle driver:

1. It refuses any statement other than `CREATE OR REPLACE VIEW/TRIGGER`, before it runs anything.
2. It counts the rows of every `BNS_` table before and after; the counts must match. Stop the API and the worker first.
3. Every view and trigger must be `VALID`, and the triggers `ENABLED`.
4. The columns the code needs must exist. If they do not, the schema is older than the code and needs `db:build`.
5. The data checks must pass.

New tables or columns still need a full rebuild: there is no migration tool (the generator is the source of truth).

## 6f. Account experience (slice C1)

C1 uses tables that were already in the schema; it adds no table or column.

**Terms and consents** (`modules/consent`).
- `GET /me/consents` lists every current policy (the newest published version of each purpose) with my standing: `NO_DECISION`, `OUTDATED` (I decided on an older version), `GRANTED`, `REVOKED`, `ACCEPTED` or `DECLINED`, and `permitted`.
- `POST /me/consents` with `{ "purposeCode": "TERMS_ACCEPTANCE", "version": 1, "action": "ACCEPT" }` adds a decision:

  | Kind | Actions |
  | --- | --- |
  | `TERMS` | `ACCEPT`, `DECLINE` |
  | `CONSENT` (for example marketing) | `GRANT`, `REVOKE` |
  | `NOTICE` | `ACCEPT` |

- Decisions are only added, never changed: each one gets the next `sequence_no` per user and purpose, and `evidence_ref` = `api-request:<requestId>`. Sending my current decision again answers 200 and adds nothing.
- Errors: `404 POLICY_NOT_FOUND`, `409 POLICY_VERSION_OUTDATED` (with `currentVersion`), `400 CONSENT_ACTION_NOT_ALLOWED`.
- Other modules ask `consent.isPermitted(connection, { userId, purposeCode })`. It says no when there is no decision or the decision is for an older version.
- **Terms gate.** `POST /applications` (C3; `POST /accounts` before that) answers `403 TERMS_NOT_ACCEPTED` until the current terms are accepted. A 403 is not stored as an idempotency receipt, so the same `Idempotency-Key` works after accepting.

**Display preferences** (`identity/preferences.*`). `GET /me/preferences` gives `languageCode` (`id` or `en`), `hideBalances`, `textScale` (0.85–1.5, two decimals) and `theme` (`SYSTEM`, `LIGHT`, `DARK`) and `compactLayout` (denser lists in the web app), with defaults when nothing was saved yet (`updatedAt: null`). `PUT` changes only the fields that are sent (at least one).

**Watchlists** (`market/watchlists.*`).
- At most 10 lists per user and 50 stocks per list. Names are unique per user (`409 WATCHLIST_NAME_TAKEN`); the limits give `409 WATCHLIST_LIMIT_REACHED` and `409 WATCHLIST_FULL`.
- `GET /watchlists` returns every list with its stocks and each stock's newest quote, `ageSeconds` and `isStale` (older than the policy's `maxQuoteAgeSeconds`), in one query.
- Adding a stock that is already there answers 200; deleting a stock or list that is gone answers 204. Another user's list is `404 WATCHLIST_NOT_FOUND`.

**In-app notifications** (`modules/notification`).
- The worker's outbox dispatcher passes these events to the notification service: `order.filled`, `order.partially_filled`, `order.expired`, `order.reconciled`, `settlement.completed`, `account.opened`, `support.replied`, `support.resolved`, and (C2) `document.ready`.
- The text is made from a template (`SIM-NOTIF-TPL-1`) in the user's language, with numbers written the Indonesian or English way.
- Each notification is stored once per `(user, dedupe_key)`, so delivering an event twice (outbox delivery is at least once) still gives one notification.
- `GET /notifications?unreadOnly=true` is paged and includes `unreadCount`. `POST /notifications/{id}/read` and `POST /notifications/read-all` keep the first read time.
- `GET`/`PUT /me/notification-preferences` holds one switch per category (`ACCOUNT`, `ORDER`, `CASH`, `COMMUNITY`, `RESEARCH`, `SECURITY`, `SUPPORT`, `MARKETING`) and channel (`IN_APP`, `PUSH`, `EMAIL`):
  - a switch is locked on only when every notice of that category on that channel is required (`locked: true`; switching it off gives `NOTIFICATION_REQUIRED`). `COMMUNITY` / `IN_APP` can be switched off: replies then stay away, but a moderation notice about your own content still arrives;
  - `MARKETING` is off by default and needs the marketing consent;
  - a channel a category does not offer is refused (`NOTIFICATION_CHANNEL_NOT_OFFERED`);
  - a `PUT` saves all rows or none.
- `IN_APP` is always delivered. Since C2, `EMAIL` is delivered too when `EMAIL_ENABLED=true` (see 6g). Each channel follows its own switch. `PUSH` switches are stored and push tokens are registered since E1; a push is queued only when `PUSH_ENABLED=true`, and its sender only writes a log line (see 6m). `deliveryAvailable` says which channels this server really delivers.

**Support cases** (`modules/support`).
- Customers: `POST /support/cases` with `subject`, `category` (`ACCOUNT`, `TRADING`, `FUNDING`, `TECHNICAL`, `AI`, `COMMUNITY`, `OTHER`), `message` and an optional `orderId` or `paperTransferId` of their own (`404 ORDER_NOT_FOUND` / `TRANSFER_NOT_FOUND` otherwise).
  - At most 5 open cases (`409 TOO_MANY_OPEN_CASES`).
  - Case numbers look like `SUP-20261203-7KQ2MX`.
  - Every case starts as `NORMAL` with service levels `SIM-SLA-1`: first answer within 24 hours, resolved within 120 hours.
  - Customers can reply while the case is `OPEN` or `ASSIGNED` (`409 CASE_CLOSED` after that). They never see internal notes.
  - Staff get `403 CUSTOMERS_ONLY` on the customer routes.
- Staff (`SUPPORT` or `ADMIN`): `GET /staff/support/cases?scope=queue|mine|all`.
  - The list shows unassigned `OPEN` cases (`queue`), the caller's own `ASSIGNED` cases (`mine`), or both (`all`, the default), for `ADMIN` too. `ADMIN` can open any case by its id.
  - `POST .../assign` takes an unassigned `OPEN` case. When two agents try at once, one wins and the other gets `409 CASE_NOT_ASSIGNABLE`.
  - Only the assigned agent can reply (`visibility` `CUSTOMER` or `INTERNAL`) and resolve; anyone else gets `409 CASE_NOT_ASSIGNED_TO_YOU`.
  - The first `CUSTOMER` reply sets `first_response_at` and sends a `support.replied` notification. Resolving needs a note and sends `support.resolved`.
  - Assign and resolve write an audit record (`SUPPORT_CASE_ASSIGNED`, `SUPPORT_CASE_RESOLVED`), and so does an `ADMIN` who opens another agent's case (`SUPPORT_CASE_VIEWED`).

**Scheduled data check.** Job 11 of the worker (see 6c) runs the same checks as `npm run check:data`. Every run logs `data_check_passed` or `data_check_problems` (with rule and key, never customer data). `/health/worker` shows `dataCheck`: `everyMinutes`, `lastRunAt`, `lastDurationMs`, `problems` and up to 10 `examples`.

## 6g. Documents and e-mail (slice C2)

C2 adds no table. It needs one generator change (two unique keys on `bns_generated_document` and an index for the newest quote) and one reference change (the `DOCUMENT_READY` notification type, and `EMAIL` for three types). Both are described in the database README.

**Private file storage** (`shared/fileStorage.js`).
- Files live under `FILE_STORAGE_DIR` (default `var/files`, git-ignored). Keys are made by the server (`documents/2026/12/<uuid>.pdf`), checked against a strict pattern, and must stay inside the folder. Symbolic links and junctions are refused.
- A file is written to a temporary file first, then linked into place. A reader never sees half a file, and an existing file is never replaced.
- The folder is never served directly. Downloads go through a route that checks the owner first.
- **Orphaned files.** A file is stored before its row is committed, so a crash in between leaves a file that no row points to. The worker job `orphan_files` runs on its first tick, then every `ORPHAN_SWEEP_EVERY_MINUTES` (360; `0` = off). It looks at files older than `ORPHAN_FILE_GRACE_HOURS` (24), at most 500 per run (the next run goes on after the last file this one looked at, and starts again from the beginning at the end), and deletes those that none of `bns_stored_file`, `bns_generated_document`, `bns_post_attachment` and `bns_document_version` names. It skips temporary files and names the storage never makes, logs the removed keys, and writes one `ORPHAN_FILES_REMOVED` audit record. A table that starts holding storage keys must be added to `filesRepository.findReferencedKeys` (decision [0006](../docs/decisions/0006-orphaned-file-cleanup.md)).

**Trade confirmations.** When an order ends (`FILLED`, `CANCELED`, `EXPIRED`, or reconciled) with at least one fill, the outbox handler asks for its confirmation. The unique key `(order_id, version_no)` means a repeated event finds the existing document instead of adding one. Its data cutoff is the moment of the request; fills at that exact moment are included.

**Monthly statements.**
- `POST /accounts/{accountId}/statements` with `{ "month": "2026-11" }` (and optionally `paperRunId`; the default is the active run).
- A month is a calendar month in Asia/Jakarta time, written `YYYY-MM` with a year from 2000 to 2999 (anything else is `400`). It can be asked for from 00:00 WIB on the 1st of the next month (`409 PERIOD_NOT_FINISHED` with `availableFrom`), and only when the run was active in that month (`409 PERIOD_OUTSIDE_RUN`).
- A new statement answers `202` with a `Location` header; asking again answers `200` with the same document.
- It shows: opening and closing settled cash, receivables and payables (from posted journals); starting cash, top-ups and withdrawals; every trade with its saved fees; and the holdings at the end of the month.

**Making the PDF** (worker job `document_generation`). The PDF is made outside any transaction, so no row stays locked meanwhile:
1. **Claim.** One short transaction locks one due `PENDING` row (`SKIP LOCKED`) and writes a `STARTED` event. Other workers skip a document that was claimed in the last 5 minutes (`CLAIM_SECONDS`).
2. **Make.** Read the data up to the cutoff, render the PDF with PDFKit (template `SIM-DOC-1`) and store the file.
3. **Finish.** A second transaction marks the row `GENERATED` with its storage key and SHA-256, writes `SUCCEEDED`, and adds a `document.ready` outbox event, which becomes a `DOCUMENT_READY` notification. It only works for the attempt that claimed the row, so a late worker cannot overwrite a newer one.

When the outcome of the last commit is unknown, the row is read first and the file is deleted only if the row does not point to it.

Rules for the content:
- Every page has the banner `SIMULASI - BUKAN DOKUMEN EFEK RESMI` (or the English text, by the user's language), the account and run, and `Halaman X dari Y` / `Page X of Y`. A long table repeats its header row on the next page.
- The same data always gives a byte-identical file.
- Every number comes from saved rows (fills, `bns_fill_charge`, posted journals). Fees are never recalculated from today's fee schedule (DOC-01). Money is whole sen (BigInt).

If anything fails, the stored file is deleted and a `STARTED` + `FAILED` event pair is written. The row stays `PENDING` and is tried again after 1, 2, 4 … minutes (at most 1 hour). After 5 attempts it becomes `FAILED`. A partial PDF is never marked `GENERATED`.

**Downloads.** `GET /documents/{documentId}/download`:
- is for the owner only (another user's document is `404 DOCUMENT_NOT_FOUND`);
- answers `409 DOCUMENT_NOT_READY` while the document is `PENDING` or `FAILED`;
- checks the stored file against the saved SHA-256 first (`503 DOCUMENT_FILE_UNAVAILABLE` when it is missing or changed).

The response is `application/pdf` as an attachment with a name like `BIONS-SIM-confirmation-order42-v1.pdf`, `Cache-Control: private, no-store`, `nosniff`, and the SHA-256 in `X-Document-SHA256`.

**E-mail** (`notification/email.*`, `shared/mailer.js`).
- Settings: `EMAIL_ENABLED`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `MAIL_FROM` (see `.env.example`). Since slice E1 the API needs `EMAIL_ENABLED=true` for sign-in codes; the worker sends notification e-mails while it is on.
- Only types whose channels include `EMAIL` are sent: `ACCOUNT_APPROVED`, `SUPPORT_REPLY` and `DOCUMENT_READY` (policy `SIM-NOTIF-2`), and marketing with its consent. Order and cash notices stay in the app.
- The e-mail is queued in the same transaction as the in-app notification. That happens only for an `ACTIVE` user with a verified address (`email_verified_at`) whose `EMAIL` switch, and consent if needed, allow it. Job `email_delivery` checks all of this again right before sending. If a check fails, the attempt ends `FAILED` without sending, and the log says why. A required `SECURITY` notice (`NEW_DEVICE_SIGN_IN`) is the exception: it goes out on every channel its type allows, and the `SECURITY` switches are locked on.
- The e-mail is plain text: the same safe title and body as the in-app notification, the path to open in the app, and a SIMULATED footer. The subject starts with `[SIMULASI]`. The address is never logged.
- `bns_notification_delivery` has one row per attempt (`QUEUED`, `SENT`, `FAILED`). After an SMTP 4xx or a connection error, the next attempt follows after 1, 2, 4 … minutes, at most 5 attempts. After a 5xx or a refused address, it stops.
- No transaction is open while the mail server answers (guide 16.2). The job claims an attempt in a short transaction, writing `sent_at` as a "send started" mark (the table has no lease column; decision 0013), sends, then saves the result in a second short transaction only if that mark is unchanged. A mark older than 5 minutes (`EMAIL_SEND_LEASE_SECONDS`) means the worker stopped mid-send: that attempt ends `FAILED` (`INTERRUPTED`) and the next one is queued, so the 5-attempt limit still holds.
- JOB-02 caveat: the SMTP server cannot take part in the database transaction. If the worker dies after the server accepted an e-mail, the next attempt sends it again. Both copies carry the same `Message-ID` (`<bions-notification-<id>@bions.example>`), so mail programs can tell they are one message.

**Try e-mail in DEV with Mailpit**, a local test inbox (nothing leaves your machine):

```bash
docker run -d --name bions-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.34.0
```

Then set `EMAIL_ENABLED=true` in `.env`, restart the API and the worker, and open http://localhost:8025. Sign-in codes (E1) land there too. The demo users `sim.budi`, `sim.rina` and `sim.sari` have verified `@example.com` addresses, so asking for a statement as `sim.budi` (for example `{ "month": "2026-11" }`) shows a `DOCUMENT_READY` e-mail in the inbox within a few seconds. Stop Mailpit with `docker stop bions-mailpit`.

## 6h. Community and moderation (slice D1)

D1 adds no table: the community tables were already in the schema. It needs one generator change (two unique keys and nine indexes) and one reference change (two notification types). Both are described in the database README.

**Profiles.** A customer makes a public profile with `PUT /me/profile` before writing, following or reacting. Reading needs no profile.
- The handle is 3-30 lower-case letters, digits or `_`. A handle that looks official (it contains bions, bni, admin, official, resmi, moderator, support, staff, system or sistem) is refused (`400 HANDLE_NOT_ALLOWED`), and a taken one gives `409 HANDLE_TAKEN`.
- `GET /profiles/{handle}` shows the handle, display name, bio, badge, counts, and my follow and block state. It never shows the user id, accounts, holdings, consents or support cases.
- `GET /profiles/{handle}/followers` and `/following` list the people behind the counts, newest follow first, with my follow state for each. People I blocked, or who blocked me, are left out, so the list can be shorter than the count.
- Staff have no profile and cannot write in the community (`403 CUSTOMERS_ONLY`).

**Plain text, saved clean** (`cleanText` in `shared/text.js`):
- Before saving, the text is put in one Unicode form (NFC), line breaks become `\n`, and control characters (except tab and line feed) and invisible characters are removed: zero-width space and non-joiner, soft hyphen, the word joiner and invisible operators, the byte-order mark, and the bidirectional marks and overrides that can make text read backwards. The zero-width joiner is kept, because emoji need it. The text is trimmed, and more than one empty line in a row is dropped.
- HTML is kept as typed and returned with `textFormat: "PLAIN"`. Clients must show it as text, so `<script>` is only ever seven characters on the screen.
- Limits are checked in characters and in bytes, because the Oracle columns count bytes (an emoji is 4).

**Writing a post or reply.** In one transaction:
1. check the `COMMUNITY_POSTING` switch (`503 SERVICE_PAUSED`);
2. check the author's restrictions (`403 COMMUNITY_RESTRICTED` with the scope and end time);
3. check the limit of 10 posts and replies per hour, counted under a lock on the user row (`429 TOO_MANY_POSTS`);
4. write the post, revision 1 and the screening result.

Replies have one level and only a body and a conflict disclosure. A published reply to someone else's post sends that author a `COMMUNITY_REPLY` notification that names who replied, never the text.

**Edits.** `PUT /posts/{postId}` sends `expectedRevisionNo`, the revision the author edited from.
- The post row is locked. Of two edits from the same revision, the first wins; the other gets `409 REVISION_CONFLICT` with the current number.
- An edit adds revision n+1 and is screened again. Topics and stocks stay when the edit leaves them out.
- `GET /posts/{postId}/revisions` shows the earlier revisions too, so an edit never hides what was said before. One exception: a revision whose latest decision (by the screening or a moderator) is `HIDE` or `REMOVE` is shown only to its author, unless it is the current one. Otherwise text the screening held would become public once a later, clean revision is approved. A moderator's `KEEP` on that revision makes it readable again.
- A hidden or removed post cannot be edited.

**Who sees what.**
- Everyone sees `PUBLISHED` posts. The author also sees a held, hidden or removed post, with the newest moderation decision and its reason. For everyone else such a post is `404 POST_NOT_FOUND`.
- The feed and a profile's posts never show posts between two profiles where one blocked the other.
- A blocked profile cannot reply, react or follow (`403 BLOCKED`). A block also ends the follows both ways.

**Automated screening** (`moderation.rules.js`, detectors version `D1-2026.12`).
- Every new revision is checked against fixed phrase lists:
  - guaranteed profit ("pasti naik", "dijamin untung", "tanpa risiko", …), score 0.95;
  - VIP groups and pumping, 0.75;
  - insider information ("bocoran", "orang dalam", …), 0.8;
  - links to chat groups or link shorteners, 0.7.
- Matching ignores case and accents, and only counts whole words.
- Each hit becomes an `automated_content_flag`. Its evidence is the phrase from our list (or the link's host), never more of the user's text.
- A score of 0.9 or more, or hits from two different detectors, holds the post (`HELD_FOR_REVIEW`). The hold is recorded as a SYSTEM decision (`HIDE` under policy `SIM-MOD-1.0`, pointing at the flag), and the author is told. Weaker hits are only evidence for moderators.

**Reports and decisions.**
- A customer reports a published post with `revisionNo`, the revision they saw: one report per customer and revision (unique key), never their own post.
- Moderators (role `MODERATOR`; `ADMIN` alone is not enough, guide 10.4) see a queue of revisions with open reports or held posts. Held posts come first.
- A decision is always about one revision:
  - `KEEP` dismisses the reports of that revision. It publishes a held or hidden post again, so for such a post it is only allowed on the current revision (`409 REVISION_NOT_CURRENT`: a moderator cannot approve text they have not seen). On an older revision of a published post it only dismisses that revision's reports, and the post stays as it is;
  - `HIDE` and `REMOVE` take the whole post out of view and resolve the open reports of every revision;
  - `WARN` and `RESTRICT` resolve the reports of that revision;
  - a removed post takes no more decisions.
- The decision, the status change, the report updates, any restriction, the author's `CONTENT_MODERATED` notification and the audit record (`MODERATION_DECISION`, ids and states, never the post text) are written in one transaction, after a lock on the post row.

**Restrictions** (`user_restriction_event`, append-only).
- `RESTRICT` (or a restriction not tied to a post) adds a `GRANT` for `POSTING` or `COMMENTING`, for 1-365 days or until revoked. `ACCOUNT_ACCESS` exists in the schema but is not offered: signing in does not check it yet.
- A grant is active from its start until its end, unless a `REVOKE` for it has started. This is worked out when the customer acts, so an expired restriction stops by itself, without a cleanup job.
- A grant can be revoked once (unique key on `revokes_event_id`).
- Grants and revokes are audited (`USER_RESTRICTION_GRANTED` / `_REVOKED`).

**Notifications** (policy `SIM-NOTIF-3`):
- `COMMUNITY_REPLY` (category COMMUNITY, optional, in-app and push): switching off COMMUNITY / IN_APP stops reply notices, while moderation notices still arrive;
- `CONTENT_MODERATED` (required, in-app and e-mail): "your post is being reviewed / was hidden / was removed / is visible again", a warning, or a restriction. The reason is shown in the app, not in the notification.

## 6i. Uploads and published research (slice D2)

D2 adds one table, `bns_stored_file`, and a `stored_file_id` column on `document_version` and `post_attachment` (see the database README). Decision D12 in the guide: uploads are scanned before anyone else sees them.

**Start ClamAV** (once; the image is about 400 MB, and the first start downloads the virus signatures, which takes a few minutes until the container is `healthy`):

```bash
docker run -d --name bions-clamav -p 127.0.0.1:3310:3310 clamav/clamav:1.5.5
```

Then set `UPLOADS_ENABLED=true` and `CLAMAV_HOST=127.0.0.1` in `.env` and restart the API and the worker. Without a scanner, uploads are switched off (`503 UPLOADS_DISABLED`) and the worker scans nothing; the setting check refuses `UPLOADS_ENABLED=true` without `CLAMAV_HOST`.

**An upload, step by step** (`files.service.js`):
1. **Receive.** `POST /uploads` (customers, post attachments) or `POST /staff/research/uploads` (research PDFs). The body is the raw file with its real `Content-Type`, not JSON and not a form; `requireJson` lets exactly these two paths through. Checked first: the type is allowed for the purpose (`415 UNSUPPORTED_FILE_TYPE`; never SVG or HTML), the declared size (`413 FILE_TOO_LARGE`: 10 MiB for PDFs, 5 MiB for images), the `UPLOADS` switch, and at most 20 uploads per hour.
2. **Quarantine.** The body is streamed into private storage under a key the server makes, while its size (stopped at the limit) and SHA-256 are counted. The type is then checked from the first bytes: a body that is not what it claims to be is deleted (`415 FILE_TYPE_MISMATCH`), and so is a picture that is cut off. A picture is stored without its metadata. The row starts as `PENDING`, and the answer is `202` with the file id.
3. **Scan.** The worker job `file_scan` claims due files (`SKIP LOCKED`), streams each one to clamd, and records the scanner version and result in a second short transaction, fenced by the attempt number, so no database lock is held during a scan. `CLEAN`, or `BLOCKED` (the content is deleted before the row says so), or a retry after 1, 2, 4, … minutes; after 5 failed attempts the file is `FAILED`. A claim counts as an attempt: a file whose 5 attempts were all cut off (the worker stopped mid-scan) becomes `FAILED` with `SCAN_INTERRUPTED` on its next claim, without a sixth attempt, so it can never block the scan queue. An error is never treated as clean.
4. **Use.** Only `CLEAN` files are published, shown to others or downloaded. A download checks the reader's right first, then that the content still matches its SHA-256.
5. **Clean up.** `upload_cleanup` (every 10 minutes) deletes files never attached within `UPLOAD_RETENTION_HOURS` (24) and temporary files left by a crash. The rows stay as evidence (`purged_at`, `purge_reason`).

ClamAV only reports EICAR (the standard test virus) at the very start of a file, so a real upload of it is already refused by the type check. The integration test puts it into quarantine directly to prove the BLOCKED path.

**Reading research.** `GET /research` lists documents I may read with their current version, newest first, filtered by type or stock:
- `PUBLIC`: everyone; `ENTITLED`: with an active access grant (from, until, not revoked); `INTERNAL`: staff only.
- Only documents with a published version, and only `PUBLISHED` and `SUPERSEDED` versions. Anything else is `404 RESEARCH_NOT_FOUND`, so the API does not reveal which documents exist.
- A version shows its authors (with conflict disclosures) and trading ideas (prices as money strings). The PDF downloads as `research-<id>-v<n>.pdf`. Seeded versions without a file answer `409 FILE_NOT_AVAILABLE` (in DEV, `seed:dev` gives them a PDF).

**The research workflow** (role `RESEARCH_PUBLISHER`; demo users `sim.analis` and `sim.editor`):

```text
DRAFT --submit--> IN_REVIEW --approve--> APPROVED --publish--> PUBLISHED --withdraw--> WITHDRAWN
  ^                  |                                            |
  +-- CHANGES_REQUESTED <--requestChanges                         +-- SUPERSEDED (a newer version was published)
```

- A document has at most one version in preparation (`409 VERSION_IN_PROGRESS`). A version is one uploaded PDF (a file belongs to one version), 1-10 authors with exactly one `LEAD`, and up to 10 trading ideas whose prices pass the same checks as the database.
- **Four eyes:** approve and requestChanges must come from another publisher than the one who last submitted (`403 SECOND_PERSON_REQUIRED`).
- submit, approve and publish need a `CLEAN` file (`409 FILE_NOT_CLEAN`). Content can only change in `DRAFT` or `CHANGES_REQUESTED`.
- Publishing supersedes the version published before it and records which one it replaced. Withdrawing the last published version withdraws the document.
- `approve` can take `scheduledPublishAt`. The worker job `research_publish` publishes the version when it is due, in the approver's name; a manual publish before then is `409 NOT_YET_DUE`.
- **Lessons for the AI assistant:** a version of an `EDUCATION` document can carry up to 20 lessons (`{ title, body }`, body up to 800 characters; stored in `bns_document_chunk`). The assistant uses them while the version is `PUBLISHED` and the document `PUBLIC`, from the next question on. submit, approve and publish then also need a `canonicalUrl` on an official host (`TRUSTED_HOSTS` in `education.rules.js`: OJK, BEI, KSEI, KPEI, BI, Kemenkeu, LPS), else `409 SOURCE_NOT_TRUSTED`. From submit on, title, publisher, link and type are locked (`409 SOURCE_LOCKED`) until the version is withdrawn or sent back, so nobody can swap a reviewed source alone.
- Each step locks the document row and writes a workflow event and an audit record (`RESEARCH_VERSION_SUBMITTED`, `…_APPROVED`, …) in one transaction. Grants (`RESEARCH_ACCESS_GRANTED` / `_REVOKED`), documents and authors are audited too.

**Attachments and research links on posts** (top-level posts only):
- `attachments`: up to 4 ids of my own `POST_ATTACHMENT` uploads. A file still being scanned can be attached; others see it once it is `CLEAN`, the author sees every attachment with its state. A file belongs to one post.
- `researchLinks`: up to 3 `{ documentId, versionNo, relationship }`. A post is public, so it can only cite `PUBLISHED` or `SUPERSEDED` versions of `PUBLIC` documents (`400 RESEARCH_NOT_CITABLE`). If the research is withdrawn later, the link shows `available: false` without its title.
- An edit keeps both lists unless it sends new ones (an empty list removes them).
- `GET /posts/{postId}/attachments/{attachmentId}` serves images inline with `Content-Security-Policy: default-src 'none'; sandbox` and `nosniff`, PDFs as a download. Moderators see every attachment of a revision with its scan state and can download the `CLEAN` ones.

## 6j. Devices, sign-in codes and push tokens (slice E1)

E1 adds one table, `bns_push_registration`, and columns on `bns_device` (`client_type`, `label`, `trusted_at`, `revoked_at`) and `bns_device_verification` (`code_hash`, `client_type`, purpose `STAFF_SIGN_IN`); see the database README. Developer guide 10.2: customer new-device verification and staff OTP.

**Devices.** A device is a random key of 32 bytes (base64url, 43 characters) that only the client keeps. The app makes it once, keeps it in its secure storage (Keychain / Keystore), and sends it as `deviceKey` with every login. A browser gets one from the API in the HttpOnly cookie `bions_device` (`SameSite=Strict`, path `/api/v1/auth`, 400 days). The database keeps only its SHA-256, so a copy of the database cannot be used to sign in. A device is `PENDING` until its first code, then `TRUSTED`, and `REVOKED` for good once the user removes it.

**Signing in with a code**, step by step (`auth.service.js`):
1. **Password.** Unchanged (see 6). A wrong password never reaches the code step.
2. **Device.** In one transaction: find the device by its key, or add it as `PENDING`. A `REVOKED` device gets `403 DEVICE_REVOKED` (a browser also loses its cookie). A customer on a `TRUSTED` device gets the tokens at once (200).
3. **Code.** Otherwise (a new device, or any staff sign-in): `403 VERIFICATION_UNAVAILABLE` without an e-mail address, `429 TOO_MANY_CODES` after `SIGN_IN_CODES_PER_15_MIN` (5) codes. An older pending code of the device is canceled. The challenge row stores the SHA-256 of a random challenge id and the SHA-256 of "challenge id : code", never the code.
4. **E-mail.** After the commit the code is e-mailed at once (not through the outbox, which would have to store it). The subject never contains the code. If sending fails, the challenge is canceled and the answer is `503 CODE_NOT_SENT`. Otherwise `202` with `challengeId`, `purpose`, the masked address (`b***@e***.com`), `expiresAt` (`SIGN_IN_CODE_TTL_SECONDS`, 600) and `attemptsLeft: 5`.
5. **Verify.** `POST /auth/login/verify` with `challengeId`, `code` and the same device key (body for MOBILE, cookie for WEB). The row is locked, so two tries at once run one after the other. A challenge of another device is `401 CODE_CHALLENGE_INVALID`; an old, used or canceled one `CODE_CHALLENGE_ENDED`; a late one `CODE_EXPIRED`. A wrong code is counted (`CODE_INVALID` with `attemptsLeft`); the fifth wrong code fails the challenge (`TOO_MANY_ATTEMPTS`, audited as `SIGN_IN_CODE_FAILED`). A right code, in one transaction: the challenge is `VERIFIED`, the device `TRUSTED`, the e-mail address verified (first time only), and the session starts with `mfa_verified_at`. A new device is audited (`DEVICE_TRUSTED`) and gets an outbox event `security.new_device`.
6. **Notice.** The worker turns that event into `NEW_DEVICE_SIGN_IN` (category `SECURITY`, a required notice on `IN_APP`, `PUSH` and `EMAIL`; the `SECURITY` switches are locked on, so the e-mail copy cannot be turned off) with the link `/settings/devices`, so the owner hears about it even when someone else had the password and the mailbox.

The tests read codes from a fake mailer (`test/helpers/signIn.js`). There is no switch to skip codes, not even in DEV or TEST, so the API refuses to start without `EMAIL_ENABLED=true`. In DEV the codes land in Mailpit (http://localhost:8025).

**Forgotten password** (`auth.service.js`). `POST /auth/password/forgot` e-mails an ACTIVE customer a code (purpose `RECOVERY`), at most 3 an hour, counted apart from the sign-in codes: a stranger who asks for them cannot use up the codes the owner needs to sign in. The answer is always the same 202 and does not wait for the mail server, so it does not show who has an account. `POST /auth/password/reset` takes the code and the new password, and ends a lock, every session and every waiting code. A recovery code never signs anybody in, and a sign-in code never sets a password. The code hangs on the user's newest device row, because the table needs one; only a user without any device gets a new, `PENDING` one.

**My devices** (`devices.service.js`). `GET /me/devices` lists my devices that are not removed, the current one marked. `PATCH /me/devices/{id}` renames one (control and invisible characters are removed). `POST /me/devices/{id}/revoke` removes one: in one transaction the device becomes `REVOKED`, its sessions end (`DEVICE_REVOKED`) with their refresh tokens, and its push token ends; audited as `DEVICE_REVOKED`. Someone else's device is `404 DEVICE_NOT_FOUND`.

**Push tokens.** `PUT /me/push-registration` with `{ provider: "FCM", platform, token }` registers the token of the current device: the same token again only updates `lastSeenAt` (200); a new token replaces the old one (`REPLACED`, 201); a token that was active on another device moves here. Two partial unique indexes keep one `ACTIVE` row per device and per token. The token is stored with its SHA-256 and never returned (only its last 6 characters). It ends on logout, on `DELETE`, and when the device is removed. The worker's `push_delivery` job uses these tokens when `PUSH_ENABLED=true`, but its sender only writes a log line (see 6m).

**Deep links** (`shared/deepLinks.js`). Notifications carry in-app paths. Only the paths on the allow-list are valid: `/home`, `/portfolio`, `/orders`, `/orders/{id}`, `/accounts/{id}`, `/documents/{id}`, `/support/cases/{id}`, `/posts/{id}`, `/research/{id}`, `/notifications`, `/settings/devices`, `/security`. Ids are positive numbers; no query, no fragment, no host, at most 200 characters. The worker refuses to store a notification with any other link. `POST /me/deep-links/check` answers `400 DEEP_LINK_NOT_ALLOWED` for other paths, and otherwise `allowed: true|false` after the same ownership check as the screen itself (someone else's order is `false`).

## 6k. Onboarding (slice C3)

C3 uses the tables `bns_risk_assessment`, `bns_account_application` and `bns_application_event`, which existed but were unused, and adds two indexes and two unique keys; see the database README. Developer guide 12.1: record the terms and the risk-assessment version before the account, and open the account, first run and starting cash atomically and idempotently.

**Risk profile** (`onboarding.rules.js`, `onboarding.service.js`).
- `GET /risk-questionnaire` gives the current questions (`SIM-RQ-3`, scoring `SIM-RS-3`): 5 questions with options A, B and C, without their points. The questions live in code with a version, like the deep-link allow-list; the database keeps only the versions, the option codes (`{"q1": "B", ...}`), the score and the band, never free text.
- `POST /risk-assessments` with `questionnaireVersion` and `answers`. An older version is `409 QUESTIONNAIRE_OUTDATED` (with `currentVersion`), so nobody is scored on questions they never saw. Every question needs exactly one known option (`400 VALIDATION_FAILED` with `MISSING`, `UNKNOWN_QUESTION` or `UNKNOWN_OPTION`).
- Points: A = 0, B = 1, C = 2. Score = points / 10 x 100. Below 40 is CONSERVATIVE, below 70 MODERATE, otherwise AGGRESSIVE. The result is valid for 12 calendar months.
- The same answers again while the result is current answer 200 with that result (nothing added). Other answers add a result that supersedes the previous one (`supersedes_assessment_id`, unique, so the history is one chain). `GET /risk-assessments` marks the newest one CURRENT or EXPIRED and the others SUPERSEDED.
- This is a simulation: the band does not limit trading and does not prove that an investment suits anyone.

**Application** (`POST /applications`, `Idempotency-Key`, operation `OPEN_ACCOUNT`). In one transaction, after locking the user row:
1. The current terms must be accepted (`403 TERMS_NOT_ACCEPTED`).
2. The newest risk result must be current (`403 RISK_PROFILE_REQUIRED` or `403 RISK_PROFILE_EXPIRED`). A 403 is not stored for the key, so the same request works once the customer has done the step.
3. No open paper account (`409 ACCOUNT_ALREADY_EXISTS`, stored for the key).
4. The account, its first run, cash and ledger accounts, the starting cash (SEED journal) and the `account.opened` event, as before (`accounts.service.js`, `openAccountIn`).
5. The application row (`APPROVED`, number such as `APP-20261204-7K3QX9`, `mode DEMO`, the account id) and its history: CREATED and SUBMITTED by the customer, APPROVED by the system with the reason. The risk result used is linked to the application.

The answer is the application with its `account` (the same account fields `POST /accounts` used to return) and `Location: /api/v1/applications/{id}`. `GET /applications` and `GET /applications/{id}` (with `events`) show only my own; someone else's id is `404 APPLICATION_NOT_FOUND`. The acting user of an event is not shown. Staff get `403 CUSTOMERS_ONLY` on both writes.

**Changed for clients.** `POST /accounts` is gone (404). Open an account with `POST /risk-assessments` and then `POST /applications`; the account is in the answer's `account` field.

## 6l. Docker image and CI

**The image** (`backend/Dockerfile`, developer guide 19.1) runs both processes. Build it from the **repository root**:

```bash
docker build -f backend/Dockerfile -t bions-backend:local .
docker run --rm bions-backend:local src/selfCheck.js     # checks the image, no database needed
```

- Node 24.24.0 on Debian bookworm-slim, pinned by digest, without npm and yarn: the server does not use them, and they bring known weak packages. CI scans the finished image and fails on a serious weak point that has a fix. Production packages only, installed with `npm ci --omit=dev --ignore-scripts`: bcrypt ships prebuilt binaries and oracledb runs in Thin mode, so no compiler or Oracle Instant Client is needed.
- `NODE_ENV=production` and `TZ=UTC`. It runs as the `node` user. The code belongs to root and cannot be changed by the process; only `/app/var` is writable. Mount a volume at `/app/var/files` (`FILE_STORAGE_DIR`): the container's own files are lost when it is removed.
- The API is the default command (`src/server.js`, port 3000). The worker uses the same image with the command `src/worker.js` (health port 3101; keep it private).
- The root `.dockerignore` lets in only `backend/package.json`, the lockfile, `backend/src` and `backend/docs/openapi.yaml`. No `.env`, `.git`, tests or upload contents reach the build.
- Settings and secrets come from the environment when the container starts, never from build arguments.
- `src/selfCheck.js` checks the time zone, bcrypt, oracledb Thin mode, the OpenAPI file, a real PDF confirmation, and that the storage folder is writable.

**Run it locally** next to your containers (`oracle-alp`, `bions-mailpit`, `bions-clamav`). Stop `npm run dev` and `npm run worker:dev` first:

```bash
docker compose -f infra/compose.yml up -d --build
docker compose -f infra/compose.yml down
```

`infra/compose.yml` reads `backend/.env`, changes the addresses to `host.docker.internal`, and runs the API in production mode behind a Caddy gateway that serves the web build on https://localhost (`npm --prefix frontend run build:gateway` first; see [`docs/integration/`](../docs/integration/05-gateway-and-security.md)). It shares `backend/var/files` with `npm run dev`. The API is on http://localhost:3000 and the worker's health on http://localhost:3101.

**CI** (`.github/workflows/ci.yml`, guide 19.2) runs on every pull request and on pushes to `main`, for the whole repository. It uses no repository secrets: each run makes its own passwords.

It checks only what a change touches. The first job compares the commit with the one before it (or a pull request with its base) and switches off the jobs for parts that did not change: a frontend-only commit skips the backend and Oracle jobs, and a change to Markdown files only runs just the secret scan. A change to the workflow, a manual run (`workflow_dispatch`), or a commit it cannot compare with runs everything. A change under `database_template/` also runs the backend jobs, because the Oracle tests build the schema from it.

| Job | Runs when | Steps |
| --- | --- | --- |
| What changed | always | decides which jobs below run, and lists the changed files |
| Secret scan | always | `scripts/secret-scan.js` over every tracked file in the repository |
| Backend lint, unit and API tests | `backend/`, `database_template/` or `infra/aws/worker-beat.sh` changed | `npm ci`; lint; `check:openapi`; unit and API tests; `npm audit --omit=dev --audit-level=high`; the JUnit reports are kept 14 days |
| Database files match their definition | `database_template/` changed | runs `build_schema.py` and `gen_sql.py` again and `npm run schema:manifest`, then fails if `db/`, `tools/pg/`, `schema_v11.json` or `src/db/schemaManifest.json` differ from what is committed |
| Frontend lint, tests and builds | `frontend/`, `infra/aws/` or `netlify.toml` changed | `npm ci`; lint; `npm run audit` and `npm run smoke`; Vitest (mock API) with a JUnit report; `npm run build`; the Netlify demo build with the same variables as `netlify.toml`; `npm audit --omit=dev`; the report and the demo build are kept 7 days |
| Mobile tests | `mobile/bions-mobile/` changed, or one of the web files that its tests compare the app with (colours, logos, profile covers) | `npm ci`; the packages fit the Expo version; unit tests (`npm test`) and screen tests (`npm run test:jest`); no critical weak package; the app can be bundled for a release |
| Oracle, image and contract | after the backend checks (and the database check, when it runs) pass | Oracle Free, Mailpit and ClamAV containers; build the image, run its self check, scan it for secrets and for known weak packages (Grype), and record its digest in the run summary; create `passsijo_test`, `db:build:test`, `seed:test`; `test:integration`; `check:data:test`; start the API from the image (`NODE_ENV=production`) and run the Bruno contract against it; start the worker from the image; the JUnit reports of the integration tests and the contract run are kept 14 days |

| CI result | always | green when every job that ran passed; this is the one check to require in branch protection |

Actions are pinned to commit SHAs. The workflow only reads the repository (`contents: read`). Only the job "Upload the image to AWS TEST" may also ask GitHub for a sign-in to AWS; it runs by hand, from `main`, after every other job passed ([runbook](../docs/runbooks/aws-server.md#2-upload-the-image)).

The secret scan treats `*.test.js` and `*.spec.js` files like backend `test/` folders (made-up passwords allowed), does not count a `${...}` template as a literal, and allows a Vite mode file such as `frontend/.env.demo` when every variable in it is a public `VITE_*` one. `test/unit/secretScan.test.js` checks these rules.

## 6m. Guide gaps: operations, staff tools and delivery

These close items the developer guide asks for that earlier slices left out.

**Schema check** (guide 5.1, 7.1). At startup the API and the worker compare every `BNS_` table and column with `src/db/schemaManifest.json`, made from `database_template/tools/schema_v11.json` (version 1.1). A missing column, or one with another type or size, stops the start; an extra one is reported but allowed. `npm run db:check` does the same on demand. After a schema change, rebuild it and run `npm run schema:manifest`.

**Changing the token key.** Put the new key in `JWT_SECRET_HEX` and the old one in `JWT_PREVIOUS_SECRET_HEX`. New tokens carry a key id and are signed with the new key; tokens signed with the old key keep working until they expire. Remove the old key after 15 minutes (the access token life).

**E-mail.**
- A real mail server needs `SMTP_USER` and `SMTP_PASSWORD` (both or neither), and only over TLS: `SMTP_SECURE=true` on port 465 or `SMTP_REQUIRE_TLS=true` (STARTTLS) on 587. The settings refuse a password on a plain connection.
- With a real mail server, set `TEST_MAILBOX_HOST` to a Mailpit: mail to made-up addresses (`@example.com`, `@….test`), such as those of the demo users, goes there and not out.
- `node scripts/check-keys.js` tries the mail server and the Gemini key in the environment (`infra/vps/set-keys.sh` uses it).
- When the server refuses the address itself (550, 551, 553 or a 5.1.x status), the address is marked not verified, so no more mail goes to it, and an `EMAIL_ADDRESS_BOUNCED` audit record is written. Other failures are retried as before.

**Push notifications.** Off unless `PUSH_ENABLED=true` (refused in `PAPER_PROD`). When on, a notification whose type allows PUSH and whose switch is on is queued for the device's push tokens (at most 5) and the worker's `push_delivery` job sends it, retrying up to 5 times. A token the sender reports as invalid is ended. The sender only writes a log line (`push_logged_not_sent`): no FCM or APNs project is connected yet.

**Incidents** (guide 19; runbook `docs/runbooks/incident.md`). The staff who may use the service switches open and follow incidents:
- `POST /staff/ops/incidents` with a severity (`SEV1`-`SEV4`), a summary (10-400 characters) and the affected service opens one (`INC-20271208-3F9A1C`).
- `POST /staff/ops/incidents/{id}/events` records a step: `ACKNOWLEDGED`, `MITIGATION_STARTED`, `MITIGATED`, `RECOVERED`, `CLOSED` or a `NOTE`. The status follows (`MITIGATED`, `RESOLVED`, `CLOSED`); a closed incident takes no more steps.
- A service switch may name `incidentId`. The incident must be for the same service and not closed (else `400 INCIDENT_NOT_USABLE`); the switch then shows in the incident's history and in the service's `lastChange`.
- Audited as `INCIDENT_OPENED` and `INCIDENT_STEP`. Incident text is for staff and must not hold customer data.

**Staff user tools** (`SECURITY_OPS` or `ADMIN`):
- `GET /staff/users?username=` finds a user; `GET /staff/users/{userId}` shows the status, the staff roles and how many sessions are open (no password data).
- `PUT /staff/users/{userId}/status` with `SUSPENDED` or `ACTIVE` and a reason. Suspending ends every session at once.
- `POST /staff/users/{userId}/sessions/revoke` ends every session without suspending.
- `POST /staff/users/{userId}/roles/{userRoleId}/revoke` removes a staff role.
- `GET /staff/role-grants?role=` lists who holds which staff role now. Granting a role stays a command (`npm run staff:create`) with an approval reference.
- `GET /staff/audit-events` (COMPLIANCE, SECURITY_OPS or ADMIN) reads the audit log, newest first, filtered by `action`, `resourceType`, `resourceKey`, `actorUserId`, `from` and `to`.
- Changing a staff user, or removing an `ADMIN` role, needs `ADMIN`. Nobody can change themselves (`SELF_CHANGE_NOT_ALLOWED`) or a system user. Audited as `USER_SUSPENDED`, `USER_REINSTATED`, `USER_SESSIONS_REVOKED` and `STAFF_ROLE_REVOKED`.

**Masked usernames.** Staff answers carry a customer's username masked (`ra***o`, `maskUsername` in `shared/text.js`): support cases, moderation, research grants, staff user tools and customers in the audit log. The user id and the names of colleagues stay readable. No staff answer has an e-mail address.
- `POST /staff/username-reveals` with `source`, `sourceId` and `userId` shows one full username. It needs a staff role of the page the name is on, and the record must open for the caller and show that person. From the restrictions page (`MODERATION_USER`) only a customer who was reported or restricted, so a moderator cannot read every username by counting.
- Each reveal writes one `PERSONAL_DATA_REVEALED` audit record (the field and the page, never the value) in the transaction that reads the name.

**Other changes.**
- Every log line written while a request runs carries its `requestId`, also from services and repositories.
- Downloads (documents, attachments, research) are streamed from disk with a `Content-Length`; the SHA-256 is checked in a first pass, so a changed file is never sent.
- `GET /orders/{orderId}` has `marketCheck`: the reference price and its source (daily bar or quote), the limits, the instrument rule, the fee schedule and the settlement date the order was checked against. Each fill shows its settlement (status, due date, settled time).
- The staff status page also counts waiting and failed documents, e-mails and file scans, with attention codes `DOCUMENTS_BACKLOG`, `DOCUMENTS_FAILED`, `EMAIL_BACKLOG`, `SCAN_BACKLOG` and `SCANS_FAILED`.
- `node scripts/secret-scan.js` looks for keys, tokens and passwords in the committed files; CI also runs it on the built image.

## 7. Endpoints

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /health/live` | anyone | The process is running |
| `GET /health/ready` | anyone | Ready for traffic (database answers) |
| `GET /docs` | anyone, not in production | Swagger UI |
| `POST /api/v1/auth/register` | anyone | Create a customer |
| `POST /api/v1/auth/login` | anyone | Sign in: 200 tokens, or 202 when a code was e-mailed (E1) |
| `POST /api/v1/auth/login/verify` | anyone, same device | Finish the sign-in with the e-mailed code (E1) |
| `POST /api/v1/auth/password/forgot` | anyone | E-mail a customer a code to set a new password. The answer is the same for an unknown address |
| `POST /api/v1/auth/password/reset` | anyone with that code | Set the new password. Every session ends |
| `POST /api/v1/auth/refresh` | holder of a refresh token | New token pair |
| `POST /api/v1/auth/logout` | signed in | End the session (keeps another active session's refresh cookie) |
| `GET /api/v1/me` | signed in | My profile and staff roles |
| `GET /api/v1/accounts` | signed in | My paper accounts |
| `GET /api/v1/accounts/{accountId}` | signed in, owner | One account with its runs |
| `GET /api/v1/instruments?q=` | signed in | Instruments, paged, searchable, each with its newest day (`latestDay`) |
| `GET /api/v1/instruments/{instrumentId}` | signed in | One instrument with its rules |
| `GET /api/v1/instruments/{instrumentId}/quote` | signed in | Newest synthetic quote with a stale flag |
| `GET /api/v1/market/sessions/today` | signed in | Today's trading day and phases |
| `GET /api/v1/market/indices/{indexId}/bars?from=&to=` | signed in | Daily levels of one index |
| `GET /api/v1/market/summary?sessionDate=` | signed in | Rose, fell, unchanged, not traded; volume, value and trades of a day |
| `GET /api/v1/staff/ops/service-controls` | staff: TRADING_OPS, AI_OPS, SECURITY_OPS or ADMIN | Service switch states |
| **Slice B1** | | |
| `GET /api/v1/accounts/{accountId}/cash` | owner | Cash and buying power |
| `POST /api/v1/accounts/{accountId}/runs` | owner, `Idempotency-Key` | Reset: archive the run, start a fresh one |
| `GET /api/v1/accounts/{accountId}/transfers` | owner | Top-ups and withdrawals, paged |
| `GET /api/v1/accounts/{accountId}/cash/activity` | owner | Settled cash lines with the balance after each, newest first |
| `POST /api/v1/accounts/{accountId}/transfers` | owner, `Idempotency-Key` | Top up or withdraw virtual cash |
| `GET /api/v1/accounts/{accountId}/positions` | owner | Holdings with sellable shares |
| `POST /api/v1/orders` | owner, `Idempotency-Key` | Place a LIMIT DAY order |
| `GET /api/v1/orders/estimate` | owner | What an order would cost, with today's price limits (changes nothing) |
| `GET /api/v1/orders?accountId=` | owner | My orders, paged, by statuses or tab (`group=OPEN\|FINISHED`), with tab counts |
| `GET /api/v1/orders/{orderId}` | owner | Order with events, hold, fills with fee lines, and fill totals |
| `POST /api/v1/orders/{orderId}/cancel` | owner, `Idempotency-Key` | Cancel the open part |
| `GET /api/v1/requests/{key}?operation=` | owner | Outcome of an earlier request |
| **Slice B3** | | |
| `PUT /api/v1/staff/ops/service-controls/{serviceCode}` | staff: SECURITY_OPS or ADMIN; TRADING_OPS for the trading switches, AI_OPS for AI | Switch a service off or on, with a reason (audited) |
| **Slice B4** | | |
| `GET /api/v1/accounts/{accountId}/performance` | owner | Equity, money paid in, realized and unrealized profit |
| `GET /api/v1/instruments/{instrumentId}/bars?from=&to=` | signed in | Daily bars (at most 366 days) |
| `GET /api/v1/instruments/{instrumentId}/minute-bars` | signed in | One-minute bars of the newest trading day |
| `GET /api/v1/market/indices` | signed in | Newest index levels with a stale flag |
| `GET /api/v1/staff/ops/status` | staff: TRADING_OPS, SECURITY_OPS or ADMIN | Backlogs, data checks, pool, and what needs attention |
| `GET /health/live`, `/health/ready`, `/health/worker` (port 3101) | the worker process | Worker liveness, readiness, last tick and (C1) last data check |
| **Slice C1** | | |
| `GET /api/v1/me/consents` | signed in | Current policies with my standing |
| `POST /api/v1/me/consents` | signed in | Accept, decline, grant or revoke the current version |
| `GET /api/v1/me/preferences` | signed in | Language, hidden balances, text size, theme |
| `PUT /api/v1/me/preferences` | signed in | Change some of them |
| `GET /api/v1/watchlists` | signed in | My watchlists with newest quotes |
| `POST /api/v1/watchlists` | signed in | Create a watchlist |
| `DELETE /api/v1/watchlists/{watchlistId}` | owner | Delete a watchlist |
| `POST /api/v1/watchlists/{watchlistId}/items` | owner | Add a stock |
| `DELETE /api/v1/watchlists/{watchlistId}/items/{instrumentId}` | owner | Remove a stock |
| `GET /api/v1/notifications?unreadOnly=` | signed in | My notifications, paged, with the unread count |
| `POST /api/v1/notifications/{notificationId}/read` | owner | Mark one as read |
| `POST /api/v1/notifications/read-all` | signed in | Mark all as read |
| `GET /api/v1/me/notification-preferences` | signed in | Switches per category and channel |
| `PUT /api/v1/me/notification-preferences` | signed in | Change switches (all or nothing) |
| `POST /api/v1/support/cases` | customer | Open a support case |
| `GET /api/v1/support/cases` | customer | My cases, paged |
| `GET /api/v1/support/cases/{caseId}` | customer, owner | One case with its messages (no internal notes) |
| `POST /api/v1/support/cases/{caseId}/messages` | customer, owner | Reply |
| `GET /api/v1/staff/support/cases?scope=` | staff: SUPPORT or ADMIN | Queue, my cases or all |
| `GET /api/v1/staff/support/cases/{caseId}` | staff: SUPPORT or ADMIN | One case with every message |
| `POST /api/v1/staff/support/cases/{caseId}/assign` | staff: SUPPORT or ADMIN | Take an open case (audited) |
| `POST /api/v1/staff/support/cases/{caseId}/messages` | assigned agent | Reply or add an internal note |
| `POST /api/v1/staff/support/cases/{caseId}/resolve` | assigned agent | Resolve with a note (audited) |
| **Slice C2** | | |
| `GET /api/v1/accounts/{accountId}/documents?documentType=&paperRunId=` | owner | My confirmations and statements, paged, newest first |
| `POST /api/v1/accounts/{accountId}/statements` | owner | Ask for the statement of a finished month (202 new, 200 existing) |
| `GET /api/v1/documents/{documentId}` | owner | One document: status, period, SHA-256 |
| `GET /api/v1/documents/{documentId}/download` | owner | The PDF, once it is `GENERATED` |
| **Slice D1** | | |
| `GET /api/v1/me/profile`, `PUT /api/v1/me/profile` | signed in; writing: customer | My public profile with its cover (`coverCode`) (201 created, 200 changed) |
| `GET /api/v1/profiles/{handle}` | signed in | A public profile with counts and my follow/block state |
| `GET /api/v1/profiles/{handle}/posts` | signed in | Its published posts, newest first |
| `GET /api/v1/profiles/{handle}/followers`, `/following` | signed in | Who follows it, whom it follows |
| `PUT`/`DELETE /api/v1/profiles/{handle}/follow` | customer with a profile | Follow / unfollow |
| `PUT`/`DELETE /api/v1/profiles/{handle}/block` | customer with a profile | Block / unblock |
| `GET /api/v1/community/topics` | signed in | Active topics |
| `GET /api/v1/feed?scope=all\|following&topic=` | signed in | Published posts, newest first |
| `POST /api/v1/posts` | customer with a profile | Write a post (screened) |
| `GET /api/v1/posts/{postId}` | signed in | A post or reply |
| `DELETE /api/v1/posts/{postId}` | author | Delete my post or reply (gone for everyone; history kept) |
| `PUT /api/v1/posts/{postId}` | author | Edit: a new revision, from `expectedRevisionNo` |
| `GET /api/v1/posts/{postId}/revisions` | signed in | The revisions this reader may see, oldest first (the author sees all) |
| `GET`/`POST /api/v1/posts/{postId}/replies` | signed in / customer with a profile | Replies, oldest first / reply |
| `PUT`/`DELETE /api/v1/posts/{postId}/reaction` | customer with a profile | LIKE or USEFUL / remove mine |
| `POST /api/v1/posts/{postId}/reports` | customer | Report the revision I saw |
| `GET /api/v1/staff/moderation/queue` | staff: MODERATOR | Revisions waiting for a decision |
| `GET /api/v1/staff/moderation/revisions/{postRevisionId}` | staff: MODERATOR | One revision with reports, flags, decisions, the author's restrictions |
| `POST /api/v1/staff/moderation/revisions/{postRevisionId}/actions` | staff: MODERATOR | KEEP, HIDE, REMOVE, WARN or RESTRICT (audited) |
| `GET`/`POST /api/v1/staff/moderation/users/{userId}/restrictions` | staff: MODERATOR | List / grant a restriction (audited) |
| `POST /api/v1/staff/moderation/restrictions/{restrictionId}/revoke` | staff: MODERATOR | End a restriction now (audited) |
| **Slice D2** | | |
| `POST /api/v1/uploads` | customer | Upload a post image or PDF (raw body; 202, quarantined until scanned) |
| `GET /api/v1/uploads/{fileId}` | the uploader | Scan state of my upload |
| `GET /api/v1/posts/{postId}/attachments/{attachmentId}` | who may see the post | A CLEAN attachment (images inline, PDFs as a download) |
| `GET /api/v1/research?documentType=&symbol=` | signed in | Research I may read, newest first |
| `GET /api/v1/research/most-cited?days=&limit=` | signed in | Research most linked from community posts lately |
| `GET /api/v1/research/{documentId}` | signed in, may read | Document, current version with authors and ideas, version list |
| `GET /api/v1/research/{documentId}/versions/{versionNo}` | signed in, may read | One published or superseded version |
| `GET /api/v1/research/{documentId}/versions/{versionNo}/download` | signed in, may read | The PDF (CLEAN only, SHA-256 checked) |
| `POST /api/v1/staff/research/uploads` | staff: RESEARCH_PUBLISHER | Upload a research PDF (raw body) |
| `GET`/`POST /api/v1/staff/research/documents` | staff: RESEARCH_PUBLISHER | List / create documents |
| `GET`/`PATCH /api/v1/staff/research/documents/{documentId}` | staff: RESEARCH_PUBLISHER | Everything about a document / change its details |
| `POST /api/v1/staff/research/documents/{documentId}/versions` | staff: RESEARCH_PUBLISHER | Start a version from an upload |
| `PATCH /api/v1/staff/research/documents/{documentId}/versions/{versionNo}` | staff: RESEARCH_PUBLISHER | Change a DRAFT or CHANGES_REQUESTED version |
| `POST /api/v1/staff/research/documents/{documentId}/versions/{versionNo}/workflow` | staff: RESEARCH_PUBLISHER (four eyes) | submit, requestChanges, approve, publish, withdraw (audited) |
| `GET /api/v1/staff/research/documents/{documentId}/versions/{versionNo}/download` | staff: RESEARCH_PUBLISHER | Review copy of the PDF |
| `GET`/`POST /api/v1/staff/research/documents/{documentId}/grants` | staff: RESEARCH_PUBLISHER | Access grants (audited) |
| `POST /api/v1/staff/research/documents/{documentId}/grants/{grantId}/revoke` | staff: RESEARCH_PUBLISHER | End a grant now (audited) |
| `GET`/`POST /api/v1/staff/research/authors` | staff: RESEARCH_PUBLISHER | Research authors |
| `GET /api/v1/staff/moderation/revisions/{postRevisionId}/attachments/{attachmentId}` | staff: MODERATOR | Download a CLEAN attachment for review |
| **Slice E1** | | |
| `GET /api/v1/me/devices` | signed in | My devices, the current one marked |
| `PATCH /api/v1/me/devices/{deviceId}` | signed in, owner | Rename a device |
| `POST /api/v1/me/devices/{deviceId}/revoke` | signed in, owner | Remove a device: its sessions and push token end (audited) |
| `GET`/`PUT`/`DELETE /api/v1/me/push-registration` | signed in | The FCM token of this device: read / register / remove |
| `POST /api/v1/me/deep-links/check` | signed in | Is this in-app link on the list, and may I open it? |
| **Slice C3** | | |
| `GET /api/v1/risk-questionnaire` | signed in | The current risk questions and options |
| `GET /api/v1/risk-assessments` | signed in | My risk results, newest first, with their status |
| `POST /api/v1/risk-assessments` | customer | Answer the questionnaire (scored on the server) |
| `GET /api/v1/applications` | signed in | My account applications |
| `POST /api/v1/applications` | customer, `Idempotency-Key` | Apply: approved at once, paper account opened (Rp100,000,000 starting cash); replaces `POST /accounts` |
| `GET /api/v1/applications/{applicationId}` | signed in, owner | One application with its history |
| **Recovery fixes** | | |
| `GET /api/v1/staff/ops/outbox/dead` | staff: TRADING_OPS, SECURITY_OPS or ADMIN | Outbox events the worker gave up on |
| `POST /api/v1/staff/ops/outbox/{outboxEventId}/replay` | staff: TRADING_OPS or ADMIN | Put one DEAD event back in the queue, with a reason (audited) |
| `GET /api/v1/staff/ops/incidents` | staff who may switch a service | Incidents, newest first |
| `POST /api/v1/staff/ops/incidents` | staff who may switch a service | Open an incident (audited) |
| `GET /api/v1/staff/ops/incidents/{incidentId}` | staff who may switch a service | One incident with its steps and switches |
| `POST /api/v1/staff/ops/incidents/{incidentId}/events` | staff who may switch a service | Record a step (audited) |
| `GET /api/v1/staff/users` | staff: SECURITY_OPS or ADMIN | Find a user by username |
| `GET /api/v1/staff/users/{userId}` | staff: SECURITY_OPS or ADMIN | Status, staff roles and the number of open sessions |
| `PUT /api/v1/staff/users/{userId}/status` | staff: SECURITY_OPS or ADMIN (ADMIN for staff users) | Suspend or reinstate, with a reason (audited) |
| `POST /api/v1/staff/users/{userId}/sessions/revoke` | staff: SECURITY_OPS or ADMIN (ADMIN for staff users) | End every session (audited) |
| `POST /api/v1/staff/users/{userId}/roles/{userRoleId}/revoke` | staff: SECURITY_OPS or ADMIN (ADMIN for an ADMIN role) | Remove a staff role (audited) |
| `POST /api/v1/staff/username-reveals` | staff with a role of the page the name is on | Show one customer's full username (audited) |
| `GET /api/v1/staff/role-grants?role=` | staff: SECURITY_OPS or ADMIN | Staff role grants in force now |
| `GET /api/v1/staff/audit-events` | staff: COMPLIANCE, SECURITY_OPS or ADMIN | The audit log, newest first, with filters |
| **Education chatbot** | | |
| `POST /api/v1/ai/education/questions` | signed in, 20 per day (`EDUCATION_DAILY_LIMIT`), 300 per day for all users together (`EDUCATION_TOTAL_DAILY_LIMIT`), 2 at once (`EDUCATION_CONCURRENT_LIMIT`) | Ask about the approved lessons: Gemini writes the reply, a second Gemini call checks it, the server adds the sources |
| `GET /api/v1/staff/ai/knowledge` | staff: RESEARCH_PUBLISHER | Every lesson the assistant uses, the ones held back and why, and how much room is left |
| `GET /api/v1/staff/ai/capabilities` | staff: AI_OPS or ADMIN | Is the assistant (`EDUCATION`) on, and is its model approved |
| `PUT /api/v1/staff/ai/capabilities/EDUCATION` | staff: AI_OPS or ADMIN | Switch the assistant off or on, with a reason (audited) |
| `POST /api/v1/staff/ai/capabilities/EDUCATION/approval` | staff: AI_OPS or ADMIN | Approve the current model and prompts after a passed evaluation (audited) |

The full contract, with request and response shapes, is in `docs/openapi.yaml`.

## 8. Tests

- **Unit** (`test/unit`):
  - money, ids, time, config, passwords, tokens, log redaction;
  - (B1) price steps, price limits, fees, holds, choosing the order's session, journal balance, the cash formula and request fingerprints;
  - (B2) repeatable random draws, the price walk and its limits, bid/ask, liquidity, fill accounting (the guide's 9.3 example and a loss), average cost, settlement journals and `due_at`, retry waits;
  - (B4) valuation (the guide's example, a loss, a top-up, a missing price, a stale price, two stocks), the worker health tracker, the SQL file splitter, and the upgrade plan on the real files;
  - (C1) consent standing and allowed actions, notification switches, templates and number formats, support SLA deadlines, case numbers and staff access, and the data-check schedule;
  - (C2) statement periods in WIB, exact confirmation and statement totals, retry waits, file names, text the PDF fonts cannot show; a 150-trade statement (banner and "page X of Y" on every page, header repeated, identical bytes twice) and an English confirmation; the file storage (no overwrite, no temporary file left, bad keys and junctions refused); e-mail error kinds, retries, the e-mail text, and the send step with a fake mailer;
  - (D1) text cleaning (HTML kept as text, invisible and control characters removed, bytes counted), handles, visibility, the screening detectors (holds, weak hits, whole words, accents, links), restriction timing and revokes, every moderation decision, and the two new notification texts.
  - (D2) file signatures (SVG and programs refused), scan decisions and back-off, streaming into storage (size, hash, first bytes; nothing left after a size stop or a broken client), temporary-file cleanup, the clamd client against a fake clamd (clean, found, error, timeout, unreachable, unreadable file), the raw-body exception of `requireJson`; research access, grants, every workflow step with four eyes and scheduling, authors and trading-idea prices.
  - (E1) device keys, codes (6 digits, hashes salted with the challenge id, five tries), masked addresses, cleaned device labels, the code e-mail (code never in the subject), the deep-link allow-list (and a long list of refused paths), and the `NEW_DEVICE_SIGN_IN` text.
  - (C3) the questionnaire view (no points), answer checks, scores and band edges, 12-month validity (also from 29 February), the CURRENT, EXPIRED and SUPERSEDED status, and application numbers.
  - (small gaps) the time helpers give the same answers in a `TZ=UTC` and a `TZ=Asia/Jakarta` process (`timeZone.test.js`); only `TZ=UTC` is accepted; listing old stored files, the orphan sweep and its audit record, and the job's schedule (`orphanFiles.test.js`).
- **API** (`test/api`): the real Express app and real services, with in-memory fake repositories and a fixed clock. Covers:
  - the error format, body rules, CORS, docs;
  - every sign-in flow, ownership, market data and staff checks;
  - (B1) the `Idempotency-Key` header and the money body rules;
  - (B4) bars (defaults and range checks), indices (stale flag), and the staff status page (calm, busy, customer refused);
  - (C2) the document routes need a signed-in user and refuse bad months, filters and ids;
  - (D1) the community and moderation routes need a signed-in user, refuse bad posts (empty after cleaning, too many characters or bytes, unknown fields), replies, reactions and reports, and moderation needs MODERATOR (ADMIN alone is refused).
  - (D2) upload and research routes need a signed-in user; research tools need RESEARCH_PUBLISHER; uploads are off without a scanner; types and declared sizes are refused before storing; bad documents, versions, workflow steps, grants, attachments and research links are refused.
  - (E1) a new phone and a new browser get 202 and finish with the code; the same device needs no code later; the device key is required for the app and refused for the browser; wrong, old, expired and foreign codes; the code limit; no e-mail address; an SMTP failure (503, challenge canceled); staff need a code every time; listing, renaming and removing devices (sessions, refresh tokens and push end; the device cannot sign in again); push tokens (register, again, move, bad tokens, logout); the deep-link check.
  - (C3) the onboarding routes need a signed-in user; an outdated questionnaire, missing or unknown answers, free text and extra fields are refused before storing; staff cannot answer or apply; an application needs an `Idempotency-Key`; `POST /accounts` is gone.
- **Integration** (`test/integration`): the same flows against real Oracle, plus rollback and database constraint checks. For B1:
  - open account, cash, transfers and limits;
  - order rules, holds, cancel, reset and replays;
  - two buys, and two sells, at the same moment (only one may win);
  - balanced journals.

  For B2 (`worker.test.js`), the worker jobs run against Oracle with a fixed test clock on a random 2027 trading day:
  - daily bar, quotes, fills and partial fills; no double fill from the same quote;
  - expiry after the close; queued orders sent when the session opens;
  - T+2 settlement (not before `due_at`, never twice); sale money not spendable before settlement;
  - outbox lease takeover and claim-version fencing; balanced journals.

  For B3 (`hardening.test.js`), on a random December 2027 trading day:
  - TRADE-01: an order and a withdrawal at the same moment, each wanting 60% of the cash: one wins, one gets 409;
  - LEDGER-02: the triggers refuse changes to posted journals and unbalanced posting; a reversal brings the cash back and cannot be repeated;
  - TRADE-07: cancel and fill racing each other three times, with no double spending;
  - TRADE-08: an order for a suspended stock is rejected when its session opens;
  - TRADE-12: fee minimum and cap on a real fill;
  - TRADE-13: no settlement day → 503 at placement, and the worker skips the order;
  - TRADE-14: a failure in the middle of a fill rolls back everything, then the next tick fills normally;
  - TRADE-15: an order stuck in `UNKNOWN` keeps its hold, cannot be canceled, and is reconciled;
  - OPS-01: pause through the staff route, stale quotes, and `503 DATABASE_BUSY` from a pool of one connection;
  - audit rows for reset and lock-out, and an empty `bns_cek_validasi` view at the end;
  - (B4) VALUE-01: performance with an open hold, a top-up and a withdrawal;
  - (B4) the day's bars are final after the close;
  - (B4) API-02: paging through orders with fills is stable and complete, with two statements per page.

  More B4 tests:
  - JOB-02 in `worker.test.js`: the "done" update is lost, but the local effect still happens once;
  - MIG-01 in `upgrade.test.js`: drop the triggers and swap the view, upgrade, and every row count stays the same;
  - staff provisioning in `oracle.test.js`, which also passes on a reference-only build.

  For C1:
  - `experience.test.js`: consents (outdated version, repeat, wrong action, deny by default), the terms gate on `POST /applications`, preferences, watchlists (limits, duplicates, other users' lists, stale quotes), notifications (read, read all, switches, all-or-nothing `PUT`, marketing consent) and support cases (open, limits, internal notes hidden, two agents assigning at once, replies, resolve, audit rows);
  - `worker.test.js`: the customer's events delivered twice through the handlers give each notification once;
  - AUTH-04 in `oracle.test.js`: five refreshes with the same token at once give one 200 and four `REFRESH_TOKEN_REUSED`; the session ends revoked with one child token.

  For C2:
  - `documents.test.js`, on a trading day from 20 to 28 December 2027: a filled buy gets one confirmation however often its event is delivered; the downloaded PDF shows the fee total equal to the sum of the saved fee lines (DOC-01) with the right headers and SHA-256; one `DOCUMENT_READY` notification; another customer gets 404 for the document, the download, the list and the statement request (AUTH-03); the statement month rules, 202 then 200, and the statement PDF;
  - `email.test.js`, with a fake mail server: one queued e-mail however often the event is delivered; none for an unverified address; switching e-mail off after it was queued stops it; a temporary error waits exactly its retry time; and the JOB-02 caveat (a lost update sends the e-mail twice, with the same Message-ID, and the in-app notification stays single).

  For D1 (`community.test.js`):
  - profiles (one per customer, taken and official-looking handles, nothing private in the public view, staff refused);
  - posts kept as typed (HTML as text), two edits from the same revision at once (one 200, one 409 `REVISION_CONFLICT`), revisions kept;
  - a guaranteed-profit post held with its flag and SYSTEM decision, and the author told; `KEEP` refused for an old revision after an edit, then accepted for the current one;
  - the held revision stays out of other readers' history once the clean edit is kept (the author still sees it), until a moderator keeps that revision too;
  - reports bound to a revision (twice, own post, unknown revision, a report from another revision refused); `HIDE` closes the reports of both revisions, writes one audit row without the post text, and tells the author; nothing more after `REMOVE`;
  - `RESTRICT` stops posting but not replying; an API whose clock is a day later lets the author post (no cleanup job); revoke once; `COMMENTING` restrictions; staff and `ACCOUNT_ACCESS` refused;
  - follows, the following feed, replies (one level, `COMMUNITY_REPLY` without the text), reactions, and blocks;
  - the hourly limit (10 then 429) and the `COMMUNITY_POSTING` switch (503 while reading goes on).

  For D2 (`research.test.js`, with the real ClamAV; the four scanner tests are skipped without `CLAMAV_HOST`):
  - FILE-01: an upload is quarantined, scanned and becomes CLEAN with the scanner version saved; another user cannot see it; EICAR is BLOCKED, deleted from storage and cannot be used; a wrong type, bytes that do not match the type, an oversized body and the wrong kind of user are refused before storing;
  - the workflow: no submit before the scan, four eyes on approve and requestChanges, publish, an ENTITLED document invisible without a grant and readable with one (download with SHA-256), one version in preparation at a time, changes requested and fixed, a scheduled approval published by the job in the approver's name and superseding version 1, revoking a grant, withdrawing the document, and the audit rows;
  - post attachments and research links: only public research can be cited, someone else's file cannot be attached, a file belongs to one post, others see the image only after the scan (inline, locked-down headers), an edit keeps or removes the lists, the moderator's view and download, a withdrawn study shown as unavailable;
  - INTERNAL research for staff only, and seeded versions without a file answer 409.

  For E1 (`devices.test.js`): only hashes of keys and codes are stored; the challenge, device, user and session rows after a code; the `security.new_device` event becomes one `NEW_DEVICE_SIGN_IN` notification (also when delivered twice); wrong codes counted until `FAILED` and audited; staff codes at every sign-in; two first sign-ins from the same new device at once make one device row; removing a device ends its sessions, refresh tokens and push token in one transaction; the push-token indexes; and the deep-link check on a real order of another customer. Every integration test now signs in through `signIn()` (`test/helpers/signIn.js`), which reads the code from the fake mailer.

  For C3 (`onboarding.test.js`): scoring and the stored option codes; the same answers add nothing, new ones supersede; no risk profile and an expired one are refused, and the same key works afterwards; approval opens the account in the same transaction (history, link to the result, starting cash, `account.opened` event, receipt); the same key replays and a second application is refused (also on replay, with no row left behind); two applications at once open one account; another customer sees nothing; the seeded demo applications read back. Every integration test now opens accounts through `openPaperAccount()` (`test/helpers/oracleTestApp.js`).

  For the recovery fixes (`recovery.test.js`): the same Idempotency-Key sent twice at once places one order (D04); a top-up key cannot be reused for a withdrawal, one after the other or at once; `ORDER_STATUS_UNCERTAIN` is not stored, so the same cancel works later; an outbox event whose worker died on its last attempt becomes `DEAD` (`LEASE_EXPIRED`), only TRADING_OPS or ADMIN can replay it, the replay is audited and the event is handled again with the same id and dedupe key (D07); a file whose scans were all interrupted ends `FAILED` without calling the scanner; an account or run that does not exist, or is someone else's, answers 404 (not 500) on orders, transfers and resets, and stores no receipt.

  For the orphan cleanup (`documents.test.js`): a PDF stored without a row and made two days old is removed; a young file and a confirmation's file (with its row) stay, the confirmation still downloads, and one `ORPHAN_FILES_REMOVED` audit row is written.

  For the small bugs and the guide gaps:
  - `worker.test.js`: TRADE-06, a partly filled DAY order expires at the close and keeps its fills and pending settlements; an order never acknowledged is `REJECTED`; T+1 and T+2 against a day-by-day count of the calendar;
  - `workerKill.test.js` (JOB-01): a real worker process is killed after the claim and after its effect commits; the next worker runs the effect exactly once;
  - `staffUsers.test.js`, `incidents.test.js` and `push.test.js`: the staff user tools, the incident steps with their switches, and push delivery with a fake sender;
  - `documents.test.js`: a document claimed by another worker is left alone, and a late worker cannot finish it.

  In CI, `INTEGRATION_REQUIRED=true` turns a skipped test into a failure.

  They only run when `.env.test` exists, `INTEGRATION_DB_CONFIRM` equals `DB_USER`, and `DB_USER` ends with `_test`, so they never hit the DEV schema by accident.
- **Contract** (`bruno/`, `npm run test:contract`): Bruno CLI against a real running API with DEV data (guide 18.1). It checks health, signs in as `sim.budi` (the first run on a machine reads the e-mailed code from Mailpit; later runs use the trusted device), reads the account, cash, stocks, quote, session, documents and notifications, checks seven refusals (no token, staff route, someone else's account, no `Idempotency-Key`, an extra field, a removed route, a token after logout) and their error format, and signs out. It moves no money and places no orders. The password comes from `DEV_DEMO_PASSWORD` in `.env` and is never printed (decision [0007](../docs/decisions/0007-bruno-contract-run.md)).

## 9. Known limits

- The login rate limit, the limits per signed-in user (`USER_WRITES_PER_MIN`, `USER_READS_PER_MIN`) and the chatbot's question limit are counted in memory. A restart clears them, and with more than one API instance a shared store is needed.
- Sign-in codes go only by e-mail: no authenticator app (TOTP), SMS or passkeys yet, and no recovery path when someone has lost access to their mailbox (support has to help).
- A trusted device stays trusted until it is removed; there is no "ask again after N days". The device list does not show IP addresses or places.
- Sign-in through an external identity provider (`BNS_AUTH_IDENTITY`) is not built yet.
- Without `npm run worker:dev` running, orders stay `PENDING_ACK` / `QUEUED` and quotes go stale.
- Notifications are delivered in the app and by e-mail. Push delivery is built but off unless `PUSH_ENABLED=true` (refused in `PAPER_PROD`), and its sender only writes a log line: no FCM or APNs account is connected. Websocket delivery is not built.
- Of the AI assistant (guide section 14) only a small education chatbot is built: Gemini answers from the lessons in `education-content/` and the published lessons of `EDUCATION` research, which all go along with every question (at most 120,000 characters). A lesson without an official source is held back. Every `.md` file in that folder is loaded. Each general lesson is a summary in our own words of one page of OJK, the exchange, KSEI, Bank Indonesia or a ministry, with one file per page; the pages were read on 26 and 28 December 2026, so check them again when a rule changes (for example the Sharia limits, which go down in steps, or the exchange's hours, price limits and tax rates). The second Gemini call that checks a reply can be wrong too: it lowers the risk of an invented fact, it does not remove it. The chatbot reads no other research, portfolio or account data, and keeps no conversation. The `AI` service switch and its own `EDUCATION` switch pause it, and `PAPER_PROD` answers only with a model that passed the evaluation and was approved (`npm run education:evaluate`). The rest is not built. Decision D13 and [ADR 0008](../docs/decisions/0008-rag-deferred.md) say what must be decided first.
- An address is verified by the first sign-in code (E1); there is no separate "verify my e-mail" or "change my e-mail" flow yet.
- Statements are made on request only; there is no automatic month-end run. A confirmation is version 1 only; there is no route to issue a corrected version.
- A file left on disk by a crash (no row points to it) is never served, and the `orphan_files` job deletes it 24 hours later at the earliest.
- Documents are kept on the local disk of one machine. Several API or worker machines need shared storage (an object store can replace `fileStorage.js`).
- Only LIMIT DAY orders. The market is simulated per instrument; users never trade with each other.
- Price history: the feed only writes new quotes while the worker runs. Days the worker missed have no quotes; it does not back-fill them.
- Applications are approved by the system at once (C3). There is no staff review (`UNDER_REVIEW`, `ACTION_REQUIRED`), no withdrawing, and no identity documents: the simulation collects none.
- The risk band is shown but does not limit trading or warn on orders. The questionnaire is in code; a new version needs a code change.
- Support cases: every case starts as `NORMAL`; staff cannot change the priority, reopen or close a case yet (`CLOSED` is not used), and customers cannot file an `APPEAL`.
- Community (D1):
  - No appeals of moderation decisions yet. The schema has them: a support case of category `APPEAL` and a new decision that supersedes the old one.
  - No bookmarks or topic follows yet (the tables exist). Replies cannot carry attachments or research links.
  - Staff cannot set profile badges (`OFFICIAL`, `APPROVED_ANALYST`) yet.
  - Restrictions cover `POSTING` and `COMMENTING`; `ACCOUNT_ACCESS` is not checked at sign-in, so it is not offered.
  - A reply that was held and later published by a moderator does not send a `COMMUNITY_REPLY` notification.
  - The phrase detectors are simple lists: they catch the obvious cases and help moderators, but they are not a classifier. Their version is saved with every flag.
  - Authors cannot delete their own posts yet.
- Uploads and research (D2):
  - No research search, no notification when new research is published, and no RAG indexing yet (the guide's later slices). `ARCHIVED` versions are not used.
  - Customers cannot ask for access to ENTITLED research; a publisher grants it.
  - Uploaded files live on the local disk of one machine, like the documents. A file is scanned once; files are not scanned again when the signatures update.
  - Attachments of older revisions are not served; only the current revision's attachments (moderators can see every revision's).
  - A refused upload (413 from `Content-Length`) is answered before the body is read; a client still sending may see the connection close instead of the 413.
  - Images are not resized. Their metadata (camera, position, text, hidden previews) is removed before they are stored; only the orientation is kept (`files/imageMetadata.js`). PDF files keep theirs.
- The newest-quote index (`ix_bns_market_quote_newest`, C2) exists, but on the small seed table Oracle still reads the whole table; it pays off once the worker has written many quotes.
- Daily price limits use the session's daily bar when there is one; otherwise the newest quote. The worker writes the bar from pre-opening; an order placed earlier in the day (or with the worker off) is checked against the newest quote.
- Integration tests leave their test customers (`it.*`) and orders in `PASSSIJO_TEST`. Rebuild it with `npm run db:build:test` and `npm run seed:test` for clean data.
- The PostgreSQL twin of the database has the validation view but not the ledger triggers.
- `returnPercent` is always `null`: a return method (time-weighted or money-weighted) needs approval first (guide D19).
- Index levels are the seeded examples. The worker does not calculate indices, so they show as stale.
- `db:upgrade` only replaces views and triggers. New tables or columns still need `db:build`, which deletes all data; there is no migration tool.
- The worker health port has no sign-in: keep it on localhost or a private network.
- The Bruno contract run (`npm run test:contract`) needs a running API, so it is not part of `npm test`. It only reads, so it checks the main contract, not every route.
- CI builds the image but does not push it anywhere, and nothing is deployed yet (decision D15).
- Not built yet: metrics export.
