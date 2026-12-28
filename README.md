# BIONS paper trading: start here

BIONS is a paper-trading app (all money and trades are simulated) built on **Oracle** and **Node.js / Express**.

| Folder | What is inside | Read more |
| --- | --- | --- |
| `database_template/` | The database: 119 `BNS_` tables, sample data, reports, tests (SQL), and the generator that writes them | [`database_template/README.md`](database_template/README.md) (Indonesian) |
| `backend/` | The API and the background worker (prices, matching, settlement), with a short summary and a check against the developer guide | [`backend/README.md`](backend/README.md), [`backend-summary.md`](backend/backend-summary.md), [`guide-check.md`](backend/guide-check.md) |
| `docs/` | How to run and test the backend by hand, design decisions, the runbooks (incident, backup and restore), the localhost integration of all parts, and the log of what was built in each backend slice | [`docs/integration/`](docs/integration/README.md), [`docs/RUN-AND-TEST.md`](docs/RUN-AND-TEST.md), [`docs/decisions/`](docs/decisions/README.md), [`docs/runbooks/incident.md`](docs/runbooks/incident.md), `docs/logs/` (`log.md` is slice A, then `log-b1.md` onward) |
| `frontend/`, `mobile/` | The web app and the mobile developer guide | [`frontend/README.md`](frontend/README.md) |
| `infra/` | Docker Compose for running the API, the worker and the web behind one HTTPS address (step 8), the command that creates the database user, and the files of the two demo servers: a rented VPS ([runbook](docs/runbooks/vps-server.md)) and AWS ([runbook](docs/runbooks/aws-server.md)) | `infra/compose.yml`, `infra/Caddyfile`, `infra/create-database-user.txt`, `infra/vps/`, `infra/aws/` |

This page takes you from an empty computer to a running app in about 30 minutes; most of that is the first Oracle download. Steps 3–7 were tested from zero in a brand-new schema on Windows 11 with PowerShell 7 (3 December 2026). The `docker run` command in step 2 uses the same image and settings as the tested container.

---

## 1. Install the tools

| Tool | Version | Why |
| --- | --- | --- |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | any recent | Runs the Oracle database |
| [Node.js](https://nodejs.org/) | 24 or newer | Runs the backend |
| Git | any | Gets the code |
| VS Code + an Oracle SQL extension | optional | Only if you prefer running SQL with F5 (step 4, option B) |

## 2. Start Oracle in Docker (once)

Pick an admin password for the database (letters and numbers, at least 8 characters). Then:

```powershell
docker run -d --name oracle-alp -p 127.0.0.1:1521:1521 -e ORACLE_PWD=<ADMIN_PASSWORD> -v oracle-alp-data:/opt/oracle/oradata container-registry.oracle.com/database/free:23.26.4.0-lite
```

- The first start downloads about 2.7 GB and sets up the database. Wait until `docker ps` shows `(healthy)` (a few minutes).
- The volume `oracle-alp-data` keeps your data when the container stops.
- `127.0.0.1:` lets only this computer reach the database; without it, anyone on the same Wi-Fi can try to sign in to it. A container made earlier with `-p 1521:1521`: run `docker rm -f oracle-alp`, then the command above again (the volume keeps the data).
- **After a restart of your computer:** start Docker Desktop, then `docker start oracle-alp`.

## 3. Create the database user (once)

The backend uses the schema `PASSSIJO_DEV`. Pick a password for it, then run (PowerShell):

```powershell
@'
WHENEVER SQLERROR EXIT FAILURE
ALTER SESSION SET CONTAINER = FREEPDB1;
DECLARE
  n NUMBER;
BEGIN
  SELECT COUNT(*) INTO n FROM dba_tablespaces WHERE tablespace_name = 'USERS';
  IF n = 0 THEN
    EXECUTE IMMEDIATE q'[CREATE TABLESPACE users DATAFILE '/opt/oracle/oradata/FREE/FREEPDB1/users01.dbf' SIZE 100M AUTOEXTEND ON NEXT 50M MAXSIZE 4G]';
  END IF;
END;
/
CREATE USER passsijo_dev IDENTIFIED BY "<DEV_PASSWORD>"
  DEFAULT TABLESPACE users
  TEMPORARY TABLESPACE temp
  QUOTA UNLIMITED ON users;
GRANT CONNECT, RESOURCE TO passsijo_dev;
EXIT;
'@ | docker exec -i oracle-alp sqlplus -s / as sysdba
```

Expected output: `Session altered.`, `PL/SQL procedure successfully completed.`, `User created.`, `Grant succeeded.`. The `DECLARE` block creates the `USERS` tablespace, which a fresh `FREEPDB1` in the `lite` image does not have (without it, `CREATE USER` fails with `ORA-00959`); it does nothing when the tablespace is already there. `CONNECT, RESOURCE` is enough: in Oracle 23ai, `RESOURCE` includes creating tables, views and sequences.

## 4. Build the database

This creates all 119 tables, the sample data, the reports and the ledger triggers (a posted journal can never be changed). It is safe to run again at any time: it drops and rebuilds everything in the schema (your own test data is lost).

**Option A: command line** (no extra tools). From the project folder:

```powershell
docker exec -u root oracle-alp rm -rf /tmp/bns_db
```

```powershell
docker cp database_template/db oracle-alp:/tmp/bns_db
```

```powershell
"EXIT" | docker exec -i -w /tmp/bns_db -e NLS_LANG=AMERICAN_AMERICA.AL32UTF8 oracle-alp sqlplus -s "passsijo_dev/<DEV_PASSWORD>@localhost:1521/FREEPDB1" "@00-run-all.sql"
```

- The first command removes an older copy; without it, `docker cp` would put the new files in a subfolder and you would run the old ones.
- **Keep `NLS_LANG=AMERICAN_AMERICA.AL32UTF8`.** Without it the script still runs without errors, but text such as `—` is silently stored as `���`.
- It takes a few seconds and ends with a table of row counts: **119 tables, 57,958 rows** in total. Search the output for `ORA-` or `SP2-`: there should be none.

**Option B: VS Code.** Open `database_template/db/00-run-all.sql`, connect as `PASSSIJO_DEV @ localhost:1521/FREEPDB1`, press **F5**.

**Option C: npm** (once step 5 is done and `backend/.env` exists). It runs the three commands of option A with the user and password from `.env` and stops on any `ORA-` or `SP2-` error. It needs `--yes` because it deletes the data in the schema:

```powershell
npm run db:build -- --yes
```

**Optional checks** (they belong to the database course, see `database_template/README.md`): run `03-test-invalid.sql` (all 15 statements must be rejected) and `06-transaksi.sql` (scenario A commits, scenario B is rejected and rolled back) the same way as `00-run-all.sql`.

**Later: upgrade without losing your data.** After pulling changes that only touch the views or the ledger triggers, stop the API and the worker, then run this in `backend` (it keeps every row and checks that):

```powershell
npm run db:upgrade
```

Changes to tables or columns still need a full rebuild (option A, B or C). For a database **without** the demo users and orders, build with `npm run db:build -- --yes --reference` and create the first staff user with `npm run staff:create` (see `backend/README.md`, section 6e).

## 5. Set up the backend

```powershell
cd backend
```

```powershell
npm ci
```

```powershell
Copy-Item .env.example .env
```

Open `backend/.env` and fill in the three required values:

| Setting | Value |
| --- | --- |
| `DB_PASSWORD` | the `<DEV_PASSWORD>` from step 3 |
| `JWT_SECRET_HEX` | a new random secret: `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('hex'))"` |
| `DEV_DEMO_PASSWORD` | a password of at least 15 characters for the demo users |

Then check the connection and give the demo users their password:

```powershell
npm run db:check
```

```powershell
npm run seed:dev
```

`db:check` must say `BNS_ tables found: 119` and `Schema check passed.` `seed:dev` sets the password of `sim.budi`, `sim.sari`, `sim.admin` and the other demo users (and unlocks them). Run it again after every database rebuild.

## 6. Run the app

Sign-in codes (slice E1) are sent by e-mail, so start the local test inbox Mailpit first (once; nothing leaves your machine). `.env` already has `EMAIL_ENABLED=true`; the API refuses to start without it.

```powershell
docker run -d --name bions-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.34.0
```

Then open two terminals in `backend`:

```powershell
npm run dev
```

```powershell
npm run worker:dev
```

- The API runs on http://localhost:3000. Try it in the browser at **http://localhost:3000/docs** (Swagger).
- The worker reports its own health at http://localhost:3101/health/ready (and `/health/worker` for the last tick).
- The worker writes prices and fills orders during IDX trading hours (Mon–Thu 09:00–12:00 and 13:30–15:50 WIB; Friday 09:00–11:30 and 14:00–15:50). Outside those hours new orders wait as `QUEUED`.
- Signing in on a new device (and every staff sign-in) answers `202 CODE_REQUIRED`: open the inbox at **http://localhost:8025**, then send the `challengeId` and the 6-digit code to `POST /api/v1/auth/login/verify`. In Swagger the browser keeps the device cookie, so the next customer sign-in from it needs no code.
- To try a buy in Swagger: register (with an e-mail address), log in, click **Authorize** and paste the `accessToken`, then accept the terms with `POST /api/v1/me/consents` (`{ "purposeCode": "TERMS_ACCEPTANCE", "version": <the version from GET /api/v1/me/consents>, "action": "ACCEPT" }`), answer the risk questionnaire (`GET /api/v1/risk-questionnaire`, then `POST /api/v1/risk-assessments` with `{ "questionnaireVersion": "SIM-RQ-3", "answers": { "q1": "B", "q2": "B", "q3": "B", "q4": "B", "q5": "B" } }`), apply with `POST /api/v1/applications` (approved at once; the answer contains your new account), then `POST /api/v1/orders`. The application, transfers, orders, cancel and reset need a new `Idempotency-Key` each time (create one with `[guid]::NewGuid()`). The endpoints and the worker are explained in `backend/README.md`.

## 7. Run the tests

```powershell
npm run lint
```

```powershell
npm test
```

`npm test` needs no database. Expected: 351 unit and 171 API tests pass.

**Oracle tests** run in their own schema, `PASSSIJO_TEST`, never in `PASSSIJO_DEV`: they add users and orders and change shared data such as the calendar and the fee schedule. Create that schema once, with a different password from the DEV one:

```powershell
@'
ALTER SESSION SET CONTAINER = FREEPDB1;
CREATE USER passsijo_test IDENTIFIED BY "<TEST_PASSWORD>"
  DEFAULT TABLESPACE users
  TEMPORARY TABLESPACE temp
  QUOTA UNLIMITED ON users;
GRANT CONNECT, RESOURCE TO passsijo_test;
EXIT;
'@ | docker exec -i oracle-alp sqlplus -s / as sysdba
```

Copy `.env.test.example` to `.env.test` and fill in `DB_PASSWORD` (the `<TEST_PASSWORD>`), a new `JWT_SECRET_HEX` and `DEV_DEMO_PASSWORD`. Keep `INTEGRATION_DB_CONFIRM` equal to `DB_USER`; the tests also refuse any schema whose name does not end with `_test`. Then build, seed and test:

```powershell
npm run db:build:test
```

```powershell
npm run seed:test
```

```powershell
npm run test:integration
```

Expected: 155 integration tests pass. A few of them (uploads and research, slice D2) need ClamAV: start it as shown in `backend/README.md` section 6i and set `UPLOADS_ENABLED=true` and `CLAMAV_HOST=127.0.0.1` in `.env.test`. Without it those are skipped. Sign-in codes are read from a fake mailer, so the tests need no Mailpit. Run `db:build:test` and `seed:test` again whenever you want clean test data.

**Checks** (read-only):

```powershell
npm run check:data
```

```powershell
npm run check:openapi
```

- `check:data` (`check:data:test` for the test schema) runs the 22 rules of the `bns_cek_validasi` view plus four independent checks written in JavaScript: every posted journal balances, no journal is left as DRAFT, reversals are valid, and every open order has a hold (and every hold an open order). It must end with `Data check passed`.
- `check:openapi` needs no database. It checks `docs/openapi.yaml` (version, `$ref` links, path parameters) and that it lists exactly the routes the app has. It must end with `OpenAPI check passed`.

**Contract run** (Bruno, against the running API from step 6; it only reads, so it is safe on DEV):

```powershell
npm run test:contract
```

It signs in as `sim.budi` with `DEV_DEMO_PASSWORD` from `.env`. The first run on a computer reads the sign-in code from Mailpit; later runs need no code. Expected: `Status ✓ PASS` (22 requests the first time; later 19 pass and the 3 code steps are skipped).

Decisions about the backend (the guide's D01–D19 and newer ones) are in [`docs/decisions/`](docs/decisions/README.md).

## 8. Run in Docker (optional)

The API and the worker can also run from the Docker image, next to the containers from steps 2 and 6, with the web in front of them on one HTTPS address. Stop `npm run dev` and `npm run worker:dev` first, then from the repository root:

```powershell
npm --prefix frontend run build:gateway
```

```powershell
docker compose -f infra/compose.yml up -d --build
```

It uses the same `backend/.env`. The web is on https://localhost (the browser warns once), the API on http://localhost:3000, the worker's health on http://localhost:3101. More in [`docs/integration/`](docs/integration/README.md). Stop them with:

```powershell
docker compose -f infra/compose.yml down
```

Every pull request and every push to `main` runs in GitHub Actions: a secret scan, then only the parts the change touches. Backend: lint, unit and API tests, then Oracle tests, the image and the contract run in a fresh Oracle container. Database: the generated SQL must match its definition. Frontend: lint, tests and both builds, including the Netlify demo. Mobile: unit and screen tests. See `backend/README.md` section 6l.

---

## Problems and fixes

| Problem | Fix |
| --- | --- |
| `NJS-503 ... could not be established` | Oracle is not running: start Docker Desktop, then `docker start oracle-alp`, and wait for `(healthy)` |
| `npm error ... Could not read package.json` | You are in the project folder; run `cd backend` first |
| Port 3000 is already used by another app | `$env:PORT=3100; npm run dev`, then open http://localhost:3100/docs |
| Login gives 401 for a demo user | Wrong password, or the user is locked after 5 failed tries: run `npm run seed:dev` |
| Register gives 400 `TOO_SHORT` | Passwords need at least 15 characters |
| Text such as `—` shows as `���` | The database was built without `NLS_LANG`: rebuild with the command in step 4 |
| `db:check` finds fewer than 119 tables | Build the database (step 4) |
| `503 DATABASE_BUSY` | Every database connection is in use. Clients wait the `Retry-After` seconds and retry. If it happens often, raise `DB_POOL_MAX` in `.env` |
| `503 SETTLEMENT_CALENDAR_MISSING` when ordering | The calendar has no settlement day for the order's trade date (the sample calendar ends in December 2027) |
| `ORA-20101`, `ORA-20102` or `ORA-20103` | A ledger trigger refused to change a posted journal. Fix a mistake with a reversal journal, never with UPDATE or DELETE |

## Keep secrets out of git

- `backend/.env` and `backend/.env.test` hold passwords and are in `.gitignore`. Never commit them.
- Use placeholders such as `<DEV_PASSWORD>` in anything you commit, including notes and command files.
