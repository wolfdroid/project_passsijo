# How to run the backend and test it by hand

A short guide for the backend as it is now: every slice, the later fixes, the staff tools and the education chatbot. The larger AI assistant is not built. For the full first-time setup (installing Docker and Node, creating the database users), see [`README.md`](../README.md). For every endpoint, see [`backend/README.md`](../backend/README.md).

All commands are for PowerShell. Run them in the `backend` folder unless a step says otherwise.

---

## Part 1. Run the backend

### 1. Start the containers

Start Docker Desktop first. Then:

```powershell
docker start oracle-alp bions-mailpit
```

- `oracle-alp` is the database. Wait until `docker ps` shows `(healthy)`.
- `bions-mailpit` is a local inbox for the sign-in codes. Nothing leaves your computer.
- **The first time only**, if a container does not exist yet, create it with the commands in `README.md` (step 2 for Oracle, step 6 for Mailpit).

Optional, only for testing file uploads and research PDFs:

```powershell
docker start bions-clamav
```

Then also set `UPLOADS_ENABLED=true` and `CLAMAV_HOST=127.0.0.1` in `backend/.env`. To create the container the first time, use `docker run -d --name bions-clamav -p 127.0.0.1:3310:3310 clamav/clamav:1.5.5`.

### 2. Check the database

```powershell
cd backend
```

```powershell
npm run db:check
```

It must say `BNS_ tables found: 118` and `Schema check passed.`

**If you pulled a change to the schema, or want clean demo data**, rebuild. This deletes all data in `PASSSIJO_DEV`:

```powershell
npm run db:build -- --yes
```

```powershell
npm run seed:dev
```

`seed:dev` gives the demo users their password (`DEV_DEMO_PASSWORD` from `backend/.env`). Run it after every rebuild.

### 3. Start the API and the worker

Open two terminals in `backend`:

```powershell
npm run dev
```

```powershell
npm run worker:dev
```

| What | Where |
| --- | --- |
| API | http://localhost:3000 |
| Swagger (try the API in the browser) | http://localhost:3000/docs |
| Inbox for sign-in codes (Mailpit) | http://localhost:8025 |
| Worker health | http://localhost:3101/health/ready |

The worker moves prices and fills orders only during IDX trading hours (WIB):
- Monday to Thursday: 09:00–12:00 and 13:30–15:50
- Friday: 09:00–11:30 and 14:00–15:50

Outside those hours a new order waits as `QUEUED`.

To stop, press `Ctrl+C` in both terminals.

### 4. Quick health check

Open these in the browser. Each must answer `ok` or `ready`:

- http://localhost:3000/health/live
- http://localhost:3000/health/ready
- http://localhost:3101/health/ready

---

## Part 2. Test by hand (in Swagger)

Open http://localhost:3000/docs.

**How Swagger works here:**
- After you sign in, click **Authorize** (top right) and paste the `accessToken`. Tokens last a short time: if you get `401`, sign in again.
- Requests that change money or open accounts need an **`Idempotency-Key`** header. Use a new value each time. Make one in PowerShell with `[guid]::NewGuid()`.
- IDs (`accountId`, `paperRunId`, `instrumentId`) are numbers in request bodies. Money is a string with two decimals, for example `"5000000.00"`.

### Demo users

All use the password `DEV_DEMO_PASSWORD` from your `backend/.env`.

| User | Type | Use it for |
| --- | --- | --- |
| `sim.budi` | customer, already has an account | trading, portfolio, documents |
| `sim.rina`, `sim.sari` | customers | community, support, follow |
| `sim.support` | staff: SUPPORT | support queue |
| `sim.moderator` | staff: MODERATOR | moderation queue |
| `sim.analis`, `sim.editor` | staff: RESEARCH_PUBLISHER | research workflow (needs two people) |
| `sim.admin` | staff: ADMIN | service switches, ops status |

### Test 1. Sign in with an e-mailed code

1. `POST /api/v1/auth/login` with:
   ```json
   { "username": "sim.budi", "password": "<DEV_DEMO_PASSWORD>", "clientType": "WEB" }
   ```
2. **Expected:** `202 CODE_REQUIRED` with a `challengeId`. The first sign-in from a browser always needs a code.
3. Open http://localhost:8025 and copy the 6-digit code from the newest e-mail.
4. `POST /api/v1/auth/login/verify` with:
   ```json
   { "challengeId": "<from step 2>", "code": "123456" }
   ```
5. **Expected:** `200` with an `accessToken`. Click **Authorize** and paste it.
6. Sign in again with the same user. **Expected:** `200` at once, with no code. The browser remembers the device.

Staff users always need a code.

### Test 2. New customer: from sign-up to first order

1. **Register:** `POST /api/v1/auth/register` with:
   ```json
   { "username": "test.user1", "password": "<at least 15 characters>", "email": "test.user1@example.com" }
   ```
   **Expected:** `201`. Then sign in as in Test 1. The code arrives in Mailpit.
2. **Try to open an account too early:** `POST /api/v1/applications` (with an `Idempotency-Key`, body `{}`). **Expected:** `403 TERMS_NOT_ACCEPTED`.
3. **Accept the terms:**
   - `GET /api/v1/me/consents` and note the `version` of `TERMS_ACCEPTANCE`.
   - `POST /api/v1/me/consents` with:
     ```json
     { "purposeCode": "TERMS_ACCEPTANCE", "version": 1, "action": "ACCEPT" }
     ```
     (use the version you noted)
4. **Try again:** `POST /api/v1/applications`. **Expected:** `403 RISK_PROFILE_REQUIRED`.
5. **Risk profile:**
   - `GET /api/v1/risk-questionnaire`. **Expected:** version `SIM-RQ-3` with 5 questions.
   - `POST /api/v1/risk-assessments` with:
     ```json
     { "questionnaireVersion": "SIM-RQ-3", "answers": { "q1": "B", "q2": "B", "q3": "B", "q4": "B", "q5": "B" } }
     ```
   - **Expected:** `201`, score `50`, band `MODERATE`, valid for 12 months.
6. **Open the account:** `POST /api/v1/applications` with a new `Idempotency-Key` and `{ "accountLabel": "My first account" }`.
   - **Expected:** `201`, status `APPROVED`, and an `account` with Rp100,000,000 cash.
   - Note `account.accountId` and the run id (`paperRunId`).
7. **Same key again:** send step 6 again with the **same** key. **Expected:** the same answer, and no second account.
8. **New key:** send step 6 with a **new** key. **Expected:** `409 ACCOUNT_ALREADY_EXISTS`.
9. **History:** `GET /api/v1/applications/{applicationId}`. **Expected:** events CREATED, SUBMITTED, APPROVED.
10. **Cash:** `GET /api/v1/accounts/{accountId}/cash`. **Expected:** Rp100,000,000 available.

### Test 3. Top up and withdraw

1. `POST /api/v1/accounts/{accountId}/transfers` with an `Idempotency-Key` and:
   ```json
   { "paperRunId": 1, "direction": "TOP_UP", "amount": "5000000.00" }
   ```
   (use your own `paperRunId`)
2. **Expected:** `201`, and the cash goes up by Rp5,000,000.
3. Do the same with `"direction": "WITHDRAW"`. **Expected:** the cash goes down.
4. Withdraw more than you have. **Expected:** `409 INSUFFICIENT_FUNDS`, and the cash does not change.
5. `GET /api/v1/accounts/{accountId}/transfers` shows the list.

### Test 4. Place, fill and cancel an order

1. **Find a stock:** `GET /api/v1/instruments`, then `GET /api/v1/instruments/{instrumentId}/quote` for its price.
2. **Buy:** `POST /api/v1/orders` with an `Idempotency-Key` and:
   ```json
   {
     "accountId": 1, "paperRunId": 1, "instrumentId": 1,
     "side": "BUY", "orderType": "LIMIT", "quantity": 100,
     "limitPrice": "5000.00", "timeInForce": "DAY"
   }
   ```
   - Use your own ids, and a price near the quote.
   - Quantity must be a multiple of 100 shares (1 lot).
3. **Expected:** `201`. The cash is held (`GET .../cash` shows less buying power).
4. **Wrong lot:** `"quantity": 150`. **Expected:** `400 VALIDATION_FAILED` with the issue `INVALID_LOT_MULTIPLE`.
5. **During trading hours**, with the worker running, wait a few seconds:
   - `GET /api/v1/orders/{orderId}`. **Expected:** `FILLED` (or `PARTIALLY_FILLED`), with fills. Each fill shows its settlement date, and `marketCheck` shows the prices the order was checked against.
   - `GET /api/v1/accounts/{accountId}/positions` shows the shares.
   - `GET /api/v1/accounts/{accountId}/performance` shows equity and profit.
6. **Cancel:** place another order with a low price, then `POST /api/v1/orders/{orderId}/cancel` (new key, body `{}`). **Expected:** `CANCELED`, and the hold is released.
7. **Outside trading hours** the order stays `QUEUED`. That is correct.

### Test 5. Market, watchlists, notifications

- `GET /api/v1/market/sessions/today`: today's phases.
- `GET /api/v1/market/indices`: index levels.
- `GET /api/v1/instruments/{instrumentId}/bars?from=2026-11-01&to=2026-12-04`: daily bars.
- `POST /api/v1/watchlists` with `{ "name": "Favorites" }`, then `POST /api/v1/watchlists/{watchlistId}/items` with `{ "instrumentId": 1 }`. `GET /api/v1/watchlists` shows it with quotes.
- `GET /api/v1/notifications`. After an order fills there is a notification. `POST /api/v1/notifications/read-all` marks all as read.

### Test 6. Documents

As `sim.budi`:
1. `GET /api/v1/accounts/{accountId}/documents`: trade confirmations and statements.
2. `POST /api/v1/accounts/{accountId}/statements` for a finished month, with `{ "month": "2026-11", "paperRunId": 1 }` (your own run id). **Expected:** `202` (or `200` if it already exists). The worker makes the PDF.
3. When the status is `GENERATED`, `GET /api/v1/documents/{documentId}/download` gives the PDF.

### Test 7. Community and moderation

1. As `sim.rina`: `PUT /api/v1/me/profile` to make a profile, then `POST /api/v1/posts` to write a post.
2. `GET /api/v1/feed`: the post is there.
3. As `sim.sari`: `POST /api/v1/posts/{postId}/reports` to report it.
4. As `sim.moderator`:
   - `GET /api/v1/staff/moderation/queue` shows it.
   - `POST /api/v1/staff/moderation/revisions/{postRevisionId}/actions` with `{ "action": "HIDE", "reason": "Breaks the community rules" }`.
   - **Expected:** the post leaves the feed.

### Test 8. Support

1. As a customer: `POST /api/v1/support/cases` to open a case.
2. As `sim.support`:
   - `GET /api/v1/staff/support/cases?scope=queue` shows it.
   - `POST .../assign` takes it.
   - `POST .../messages` replies.
   - `POST .../resolve` closes it.
3. As the customer: `GET /api/v1/support/cases/{caseId}`. **Expected:** you see the reply, but not the internal notes.

### Test 9. Research (needs ClamAV)

1. As a customer: `GET /api/v1/research` lists the published research. Download one PDF.
2. As `sim.analis`: upload a PDF (`POST /api/v1/staff/research/uploads`), start a version and submit it.
3. As `sim.editor`: approve and publish it. The same person cannot do both ("four eyes").

### Test 10. Staff and devices

- As `sim.admin`:
  - `GET /api/v1/staff/ops/status`: backlogs, data checks, what needs attention.
  - `PUT /api/v1/staff/ops/service-controls/ORDER_SUBMISSION` with `{ "action": "DISABLE", "reason": "Manual test of the switch" }` pauses new orders. A customer order then gets `503 SERVICE_PAUSED`. Send `"action": "ENABLE"` afterwards to switch it on again.
  - `GET /api/v1/staff/users?username=sim.rina`, then `PUT /api/v1/staff/users/{userId}/status` with `{ "status": "SUSPENDED", "reason": "Manual test of suspending" }`. **Expected:** the sessions of `sim.rina` end at once and signing in is refused. Send `"status": "ACTIVE"` with a reason afterwards.
  - `POST /api/v1/staff/ops/incidents` with `{ "severity": "SEV4", "summary": "Manual test of an incident", "serviceCode": "UPLOADS" }` opens an incident. The steps are in [`docs/runbooks/incident.md`](runbooks/incident.md).
- As any user:
  - `GET /api/v1/me/devices` lists your devices.
  - `POST /api/v1/me/devices/{deviceId}/revoke` signs that device out.

### Test 11. Education chatbot (needs a Gemini key)

1. Put your own key from Google AI Studio in `GEMINI_API_KEY` in `backend/.env`, then restart the API.
2. As a customer, `POST /ai/education/questions` with `{ "question": "Apa itu satu lot?" }`: `ANSWERED`, with sources.
3. Ask `"Apa itu saham syariah?"`: `NOT_FOUND`, because the lessons do not cover it. Ask `"Saham apa yang harus saya beli?"`: `OUT_OF_SCOPE`. Say `"Halo"`: `CHAT`, a short reply without sources.
4. As staff, switch the `AI` service off and ask again: `503 SERVICE_PAUSED`. Switch it on again. The assistant also has its own switch, only through the API: as `sim.admin`, `PUT /staff/ai/capabilities/EDUCATION` with `{ "action": "DISABLE", "reason": "Testing the switch" }` gives `503 CAPABILITY_DISABLED`; send `ENABLE` to switch it on again.
5. On the web, start the frontend with `VITE_ENABLE_AI=true` and open the round button in the corner of any customer page: the same answers appear in the chat.
6. In that chat, ask `Apa itu 1 lot?` and then `Kenapa begitu?`: the second answer is still about lots.
7. Add knowledge as staff (needs uploads and the ClamAV scanner). As `sim.analis`, open **Riset** on the web, make an `EDUCATION` document with public access and a link to an official source (for example a page on `ojk.go.id`), start a version with the source PDF and one lesson about sharia stocks, and submit it. As `sim.editor`, approve and publish it. Ask step 3 again: `ANSWERED`, with your document as the source. Withdraw the version and ask once more: `NOT_FOUND`.
8. **Riset > Pengetahuan asisten** lists every lesson, the ones held back and why. The lessons of `investing-basics.md` are held back until its `publisher` and `canonical_url` are filled in.
9. More questions with the lesson each one should cite are in `backend/test/fixtures/education-seed-questions.json` and `education-evaluation.json`. Those for `INVESTING_BASICS` answer `NOT_FOUND` until then.
10. Run the evaluation (45 real questions, about 75 Gemini calls; on the free tier it waits a minute after each refused call):

    ```powershell
    npm run education:evaluate
    ```

    It ends with `PASSED` or `FAILED`. It fails until `investing-basics.md` has its source, because 8 of the 25 answerable questions need it. After a `PASSED` run, read the answers in the app and approve the model as `sim.admin`: `POST /staff/ai/capabilities/EDUCATION/approval` with `{ "reason": "Read the failed cases, fine for release" }`. Before a `PASSED` run this answers `409 EVALUATION_NOT_PASSED`.

    `PAPER_PROD` answers no question before this approval; `DEV` and `TEST` do. A changed model, prompt or refusal rule needs a new run.
11. One user can ask 20 questions a day (until 00:00 WIB) and 2 at the same time; then `429`.

### Things that should be refused

| Try this | Expected |
| --- | --- |
| Any `/api/v1/...` call without a token | `401` |
| A customer calling a `/staff/...` route | `403` |
| Another customer's account or application id | `404` |
| An order or transfer without `Idempotency-Key` | `400` |
| Extra fields in a body, for example `"status": "FILLED"` | `400 VALIDATION_FAILED` |
| `POST /api/v1/accounts` (removed in C3) | `404 ROUTE_NOT_FOUND` |
| 5 wrong passwords in a row | the user is locked (`npm run seed:dev` unlocks demo users) |

---

## Part 3. Automatic tests

```powershell
npm run lint
```

```powershell
npm test
```

```powershell
npm run test:integration
```

```powershell
npm run check:data
```

```powershell
npm run check:openapi
```

```powershell
npm run test:contract
```

| Command | Expected |
| --- | --- |
| `npm run lint` | no errors |
| `npm test` (no database needed) | 269 unit and 102 API tests pass |
| `npm run test:integration` (uses `PASSSIJO_TEST`, not DEV) | 131 pass; 127 without ClamAV |
| `npm run check:data` | `Data check passed` |
| `npm run check:openapi` | `OpenAPI check passed` |
| `npm run test:contract` (needs the API from Part 1 running) | `Status ✓ PASS` |

`test:contract` runs the Bruno collection in `backend/bruno` against your running API. It signs in as `sim.budi`, reads data, checks that wrong requests are refused, and signs out; it changes nothing. The first time on a computer it reads the sign-in code from Mailpit, so keep Mailpit running.

The integration tests need `backend/.env.test` and the TEST schema (see `README.md`, step 7). To start them from clean data, run `npm run db:build:test` and then `npm run seed:test`.

---

## If something goes wrong

| Problem | Fix |
| --- | --- |
| `NJS-503` or the API cannot reach the database | `docker start oracle-alp` and wait for `(healthy)` |
| The API will not start because of e-mail | Start Mailpit (`docker start bions-mailpit`); `EMAIL_ENABLED=true` must be in `.env` |
| Port 3000 is in use | Stop the other app, or run `$env:PORT=3100; npm run dev` |
| `401` for a demo user | Wrong password or locked: run `npm run seed:dev` |
| No code e-mail | Look in http://localhost:8025; check that Mailpit is running |
| Orders stay `QUEUED` | Outside trading hours, or the worker is not running |
| `503 SETTLEMENT_CALENDAR_MISSING` | The sample calendar ends in December 2027 |

**Never commit** `backend/.env` or `backend/.env.test`: they hold passwords.
