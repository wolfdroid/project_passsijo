# Step 2: backend

**State: done on localhost.** The API and the worker run from source and from the Docker image.

## What changed

| Change | Why | Where |
| --- | --- | --- |
| A limit per signed-in user: 120 changes and 1,200 reads a minute. Above it: `429 TOO_MANY_REQUESTS` with `Retry-After`, and nothing is carried out | Guide section 4 and S14 | `src/middleware/rateLimit.js`, `src/app.js`, settings `USER_WRITES_PER_MIN` and `USER_READS_PER_MIN` |
| Test: Oracle loses the connection while saving an order, once saved and once not saved | S09 and decision D04 | `test/integration/recovery.test.js` |
| A holding's value is "old" only while the market trades | The portfolio was marked old every evening | `src/modules/portfolio/performance.service.js` |
| The example settings listen on this computer only | Guide section 4 | `.env.example` |
| `npm run test:acceptance` | Checks the parts together | `scripts/acceptance.js` |
| The tests keep their files in `var/files-test` | A test run deleted files of DEV: see B8 in [00-gaps.md](00-gaps.md#backend) | `src/config.js` |
| Restore check | S16 | `scripts/restore-check.js`, `infra/restore-check.yml` |

The API description (`docs/openapi.yaml`) stays at version 0.11.0. It has 148 operations since 28 December; four were added, none removed. Its checksum is in [07-release-record.md](07-release-record.md).

Refreshing a session has a wide limit: 300 in 15 minutes per address. The apps keep the session when they are refused.

**Shortcut to know about:** the limits are counted in the memory of one API process. With two processes each counts on its own, so a shared store is needed then ([decision 0009](../decisions/0009-production-topology-open.md)).

## Changes of 28 December 2026

From the check against the [four guides of version 1.2](09-four-guides-check.md).

| Change | Why |
| --- | --- |
| Terms text, approved by an ADMIN | See below |
| `POST /auth/password`: change the password. All other sessions end | A stolen password could not be replaced |
| `POST /auth/password/forgot` and `/reset`: a customer sets a new password with a code by e-mail. All sessions end | Nobody could get back in |
| Shares can be sold on the day they were bought ([0014](../decisions/0014-sell-on-the-day-you-buy.md)) | Users saw a stock they could not sell |
| In production the server refuses to start with weak settings, and names them | A mistake in the settings must not reach people |
| `db-check` fails when a rule that protects the ledger is missing or switched off | A database without them looks healthy |
| `/health/worker` lists what needs attention: failing jobs, backlogs, wrong data | The alarm can read it |
| The place and other data in an uploaded photo are removed. Only for new uploads | A photo can show where somebody lives |
| Staff: opening a support case is in the audit log. A moderator sees a full name only for a customer who has a report or a limit | Less personal data for people who do not need it |
| New staff accounts can have an end date (`--expires`). In `PAPER_PROD` they need an approval (`--approval`) | A demo role should not live for ever |
| Without an AI key the assistant answers `503 CAPABILITY_DISABLED` | It was an unclear error |

### The terms text

1. The text is a file in `backend/legal-content/`. Today it says that it is a **draft for the simulation**.
2. An ADMIN reads it in **Kontrol Simulasi → "Ketentuan dan privasi"** and presses "Setujui teks ini", with a reason. This cannot be undone, and it is in the audit log.
3. From then on the web and the phone show exactly that version, and new customers can accept it.

**Until then nobody can open a new account**, and `test:acceptance` stops at S06. After any change to the text it has to be approved again.

## Checks on 28 December 2026

| Check | Result |
| --- | --- |
| Lint, API description (148 operations) | PASS |
| Unit, API and integration tests | PASS: 373, 182 and 155 |
| `npm run test:contract` | PASS |
| `test:acceptance`, as TEST and as `PAPER_PROD`, both in production mode | PASS: 8 of 8 |

## Checks on 27 December 2026

| Check | Result |
| --- | --- |
| `npm run lint` | PASS |
| `npm run test:unit` | PASS: 351 |
| `npm run test:api` | PASS: 171 |
| `npm run test:integration` | PASS: 148 in 19 files, with ClamAV |
| `npm run check:openapi` | PASS: 144 operations, 144 routes |
| `npm run test:contract` against the container | PASS: 26 of 26 requests |
| Live: 130 changes in a row by one user | 120 handled, 10 refused with `429` |
| Live: worker stopped, killed and started again | The waiting message was sent after the start, and every message exactly once |
| The version from before the integration put back, and then the new one again | PASS: `test:acceptance` 9 of 9 on both; sessions and orders kept |
| Live: file uploaded while the scanner was away | It waited, nobody else could open it, and it became available after the scan |

## Log

- **28 Dec 2026:** the changes above. Also fixed: the restore check failed on a sample picture that never existed as a file, and "Terakhir aktif" of a device showed the time of its sign-in.
- **27 Dec 2026:** gaps B1 to B4 fixed, all suites run again, image built from this code.
- **27 Dec 2026:** gap B8 fixed. Unit, API, integration and acceptance tests passed again, and the 29 files of DEV were untouched.
