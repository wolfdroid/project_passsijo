# Implementation Log: Small gaps (UTC, orphaned files, Bruno contract run, decision log)

| | |
| --- | --- |
| Date | 7 December 2026 |
| Branch | `feat/small-gaps`, created from `main` at `175c384` (PR #16 is merged) |
| Commits | 4 commits, then 1 commit for this log |
| Size | 62 files changed (45 new, 17 changed), 7,902 lines added, 1,251 removed (without this log). Without `package-lock.json`: 1,488 added, 15 removed |
| Scope | The four small gaps found when the backend was checked against the developer guide: the process time zone, a cleanup for orphaned files, the Bruno contract run (`test:contract`), and the `docs/decisions/` log |
| Schema | No change. No rebuild of DEV or TEST was needed |
| Earlier logs | `log.md` (slice A), `log-b1.md` … `log-b4.md`, `log-c1.md` … `log-c3.md`, `log-d1.md`, `log-d2.md`, `log-e1.md`, all unchanged |

To see every change:

```bash
git log --oneline 175c384..feat/small-gaps
git diff --stat -M 175c384..feat/small-gaps
```

---

## 1. Summary

1. **UTC.** Guide 5.1 says the process runs in UTC. The code already did not depend on the machine's zone, but nothing set it. Now `TZ` may only be left out or set to UTC, and the API and the worker set `process.env.TZ = 'UTC'` at startup. A new test runs the time helpers in a `TZ=UTC` process and in a `TZ=Asia/Jakarta` process and checks that every answer is the same (guide 8.3).
2. **Orphaned files.** A crash between storing a file and committing its row left a file that no row points to. The new worker job `orphan_files` deletes such files once they are older than `ORPHAN_FILE_GRACE_HOURS` (24). It checks all four tables that hold storage keys, runs every `ORPHAN_SWEEP_EVERY_MINUTES` (360; `0` = off), and writes one `ORPHAN_FILES_REMOVED` audit record.
3. **Bruno contract run.** `npm run test:contract` runs `backend/bruno` against a running API, which is the "Contract / smoke" layer of guide 18.1. It signs in as `sim.budi`, reads the account and the market, checks seven refusals and their error format, and signs out. It only reads. On the first run on a machine it reads the sign-in code from Mailpit; after that the device is trusted.
4. **Decision log.** `docs/decisions/README.md` gives the status of the guide's D01–D19, each with what was chosen, the evidence and an owner role:
   - 13 are closed;
   - D05, D14 and D19 are partly closed;
   - D15 and D16 are open;
   - D13 is deferred.

   Ten short decision records explain the choices that differ from the guide, the new ones, and the open ones.

## 2. Commits and changed files

### 1. `e3e501a` Run the API and the worker in UTC

- `src/config.js`: the `TZ` setting (UTC, Etc/UTC or left out), and `timeZone: 'UTC'` in the result.
- `src/server.js`, `src/worker.js`: set `process.env.TZ` right after loading the settings.
- `.env.example`, `.env.test.example`: `TZ=UTC`.
- `test/unit/config.test.js`: only UTC is accepted.
- `test/unit/timeZone.test.js` (new): the same answers in both zones, and the Jakarta day changes at 17:00 UTC.

### 2. `f2965d6` Remove stored files that no row points to

- `src/shared/fileStorage.js`: `listFiles({ olderThanMs, limit })`.
- `src/modules/files/files.repository.js`: `findReferencedKeys()` (at most 100 keys, one `UNION` over the four tables).
- `src/modules/files/orphanFiles.service.js` (new): the sweep, the warning log and the audit record.
- `src/modules/files/files.job.js`: `createOrphanFileJob` with its own schedule.
- `src/workerJobs.js`: the job after `upload_cleanup`, and the job list in the header.
- `src/config.js`, `.env.example`: `ORPHAN_FILE_GRACE_HOURS`, `ORPHAN_SWEEP_EVERY_MINUTES`.
- `src/modules/ops/audit.repository.js`: `ORPHAN_FILES_REMOVED` in the list of actions.
- `test/unit/orphanFiles.test.js` (new), `test/integration/documents.test.js` (one new Oracle test).

### 3. `ddbb299` Add a Bruno contract run against a running API

- `bruno/` (new): `bruno.json`, `collection.bru` (bearer token from `{{accessToken}}`), `environments/local.bru`, and 22 requests in five folders.
- `scripts/contract.js` (new): reads only `DEV_DEMO_PASSWORD` from `.env` and makes or reads the device key in `var/contract-device-key`. It then starts the Bruno CLI with this Node.
- `package.json`:
  - the `test:contract` script;
  - `@usebruno/cli` 4.4.0 (pinned);
  - `overrides` for `ws` 8.23.1 and `@faker-js/faker` 10.6.0, inside `@usebruno/requests` only.
- `package-lock.json`: 371 new dev packages. 15 `@babel` packages (used by jest) moved to 7.29.17. Nothing was removed.

### 4. `8492c53` Add the decision log and document the small gaps

- `docs/decisions/README.md` and `0001` … `0010` (new).
- `backend/README.md`:
  - "what is built", commands and folder tree;
  - the UTC rule, the audit action, the job and its settings;
  - the tests and the contract run;
  - known limits.
- `README.md`, `RUN-AND-TEST.md`: test counts and `test:contract`.

## 3. Gaps closed

| Gap (guide) | Where | What is proven |
| --- | --- | --- |
| Process runs in UTC (5.1), tested under UTC and Asia/Jakarta (8.3) | unit | Jakarta dates and day ranges, database timestamps, shown times, statement periods and settlement due times are the same in both zones; the two child processes really had offsets 0 and −420; `TZ=Asia/Jakarta` stops the start |
| Orphaned files after a crash (15.1, 15.2) | unit + Oracle | Only old files with valid names are listed (temporary files and odd names are skipped); only files no row names are deleted; a young file stays; a confirmation's file stays and still downloads; one audit row with the removed key; no audit row when nothing was removed; the job runs at once, waits its interval, and `0` turns it off |
| `test:contract` with Bruno against a running API (17, 18.1) | Bruno against the DEV API | Health; both sign-in paths (e-mailed code, trusted device); account, cash (money as text), stocks, quote, session, documents, notifications; `401 AUTH_REQUIRED`, `403 STAFF_ONLY`, `404 ACCOUNT_NOT_FOUND`, `400 IDEMPOTENCY_KEY_REQUIRED`, `400 VALIDATION_FAILED`, `404 ROUTE_NOT_FOUND`, and `401 SESSION_ENDED` after logout, each with the full error envelope |
| `docs/decisions/` (23) | docs | All 19 decisions have a status, what was chosen, evidence and an owner role |

## 4. Verification (7 December 2026)

| Check | Result |
| --- | --- |
| `npm run lint` | no problems |
| `npm test` | 232 unit and 95 API tests pass |
| `npm run test:integration` (`PASSSIJO_TEST`, ClamAV running) | 109 of 109 pass (12 suites). The new orphan test also passes when run again on the same data |
| `npm run check:openapi` | 117 operations = 117 routes, passed |
| `npm run check:data` and `check:data:test` | passed |
| `npm run test:contract` (DEV API and Mailpit running) | First run: 22 of 22 requests and tests pass (with the code from Mailpit). Second run: 19 pass, and the 3 code steps are skipped |
| `test:contract` against a stopped API | exits with code 1 (`--env-var baseUrl=http://localhost:3999 --bail`) |
| The demo password in the contract output | not there (checked by a script that compares without printing it) |
| `npm audit` | 0 high, 26 moderate, all in dev tools (jest, Bruno CLI). `npm audit --omit=dev`: 0 |
| Secret scan | run directly before each commit; no findings |

## 5. Problems met and how they were fixed

| Problem | Cause | Fix |
| --- | --- | --- |
| `@usebruno/cli` 4.3.0 added 9 high advisories | Old `axios`, `form-data`, `js-yaml`, `ws` and `@faker-js/faker` inside it | Moved to 4.4.0 (5 high left), then overrode `ws` and `@faker-js/faker` inside `@usebruno/requests`: 0 high. The contract run passes with them, including the `{{$randomUUID}}` header |
| The new Oracle orphan test failed on its second run (2 audit rows instead of 1) | The test clock gives the same time on every run, so the correlation id repeats, and TEST keeps old rows | The query also matches this run's file key, which is new every run |
| The first draft of the collection expected `UNAUTHENTICATED`, `FORBIDDEN` and `SESSION_REVOKED` | Guessed codes | Read the code: `AUTH_REQUIRED`, `STAFF_ONLY`, `SESSION_ENDED` |
| The orphan settings landed between the `FILE_STORAGE_DIR` comment and the variable in `.env.example` | Patch anchor | Moved after `FILE_STORAGE_DIR=var/files` |
| `config.js` and `.env.example` had changes for two commits | Both gaps touch the same settings | Staged only the UTC hunks for commit 1 (`git apply --cached`) |

## 6. Still to do by hand

- **Run `npm ci`** on other computers: there is a new dev dependency (Bruno CLI).
- **Keep Mailpit running** for the first `npm run test:contract` on each computer.
- **Change the DEV secrets** (still open from B3: an old `.env` is in the git history).
- **Open the pull request** for `feat/small-gaps` after review.
- **Confirm the owners** in `docs/decisions/README.md` (they are roles from guide 21.1).

## 7. Left for later on purpose

- The open decisions: D15 (production setup: Docker, CI, TLS, backups, connection budget, shared storage and rate-limit store) and D16 (retention, privacy, support access).
- The AI assistant and retrieval (D13, guide section 14).
- A CI job that runs `test:contract` against a container stack and keeps its JUnit report.
- The moderate dev-tool advisories, until jest and Bruno ship fixes.
