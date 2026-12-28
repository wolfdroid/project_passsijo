# The four v1.2 guides, and the run in production mode

Checked on **28 December 2026** against the four guides of version 1.2:

- [Deployment and Infrastructure](../BIONS-Deployment-and-Infrastructure-Guide-v1.2.md)
- [Security Developer Guide](../BIONS-Security-Developer-Guide-v1.2.md)
- [Integration and Security Testing](../BIONS-Integration-and-Security-Testing-Guide-v1.2.md)
- [Mock Data and Firebase Integration](../BIONS-Mock-Data-and-Firebase-Integration-Guide-v1.2.md)

## The answer

**The code and the functions: yes. The release: not yet.** Every function of the product works in production mode on this computer. What is left needs an AWS account, a real phone, or a decision by the owner. **The release decision stays "Hold until reviewed".**

The guides were split into 746 points, and each was compared with the code and the tests.

| State | Points |
| --- | --- |
| Met at the first look | 415 |
| Fixed since then | 194 |
| Can only be done on AWS, on a real phone, or after the commit | 69 |
| Waits for a decision by the owner | 33 |
| Left different on purpose | 19 |
| Small, still open in code or tests | 16 |

This is our own check, not the independent review that the guides ask for.

## What "production mode" was

- **Server:** the real files of `infra/aws/`, from an empty disk, with `NODE_ENV=production` and `BIONS_ENV=TEST` (the guide's name for a hosted demo). A small program stood in for CloudFront, the bucket and the load balancer.
- **Web:** `npm run build:aws`.
- **Phone:** an installed **release APK** on the Android emulator (API 37), without the development server. It was signed with a test key and pointed to `https://localhost:9443`, so it is of no use outside this test.
- **`PAPER_PROD`** was also started once, in an empty database, by the steps of its [runbook](../runbooks/paper-prod.md).

One limit: the trading day was opened early in the test database, because the work was done at night. One order was then repeated in real market hours, see S10 in [06-acceptance.md](06-acceptance.md).

## Every function, tried by hand

| Function | Web | Phone |
| --- | --- | --- |
| New customer: register, code by e-mail, read and accept the terms, risk questions, account | PASS | Not repeated in the APK; screen tests |
| Sign in, stay signed in after a restart, sign out | PASS | PASS |
| Buy, with consent; fill, fee and settlement date | PASS (sold here) | PASS (bought here) |
| The same order, cash and shares in both apps | PASS | PASS |
| Cancel an open order; the held money comes back | PASS | Automatic tests |
| Top up and withdraw, with consent | PASS (top-up) | PASS (withdrawal) |
| **The answer of the server is lost:** order, top-up, withdrawal | PASS: once, never twice | PASS: once, never twice, also with a dead line |
| An old price holds the order back | PASS | PASS |
| An admin pauses orders | Not tried by hand | PASS: "sedang dihentikan sementara", nothing is sent |
| Portfolio, documents (PDF), notifications, watchlist, settings, devices | PASS | PASS for documents (the PDF not opened), help and settings; the rest not repeated in the APK |
| Community: profile, post, picture with virus scan | PASS | Not repeated in the APK |
| Support question, answered by staff | PASS | PASS (read) |
| Change the password; other devices are signed out | PASS | PASS: signed out, and in again with the new password |
| Terms and privacy pages | PASS | PASS |
| App switcher shows no money | Not needed | PASS |
| Assistant without a key | Hidden in this build | PASS: says it is paused |
| Staff area, five roles | PASS: each role opens its own pages; the admin is refused at moderation and research | Not on the phone, by design |

`PAPER_PROD`: no demo users; the seed commands refuse it; the first ADMIN is made only with an approval; new accounts wait until that ADMIN approves the terms; then `test:acceptance` passes 8 of 8.

## What was fixed

| Area | Before | Now |
| --- | --- | --- |
| Terms text | No approved text, so no new web customer could finish; the phone showed none | An ADMIN approves the text in Kontrol Simulasi. Web and phone show exactly that version |
| Password | A stolen password could not be changed | "Ganti sandi" on both. All other devices are signed out |
| Lost answers | A second try after "too many requests" could move the money twice | The first try is always settled first. The customer can check again, or let go with a warning |
| Production start | Weak settings were accepted | The server refuses to start and names them |
| Alarm | Only for a stopped worker | Also for a full disk, no answer through NGINX, no mailbox, failing jobs and wrong ledger data |
| Phone release | A wrong server address was only seen in the app; Firebase was in every package | The build stops. The package holds no Firebase |
| Label | Not on the web | "Simulasi — menggunakan uang virtual" in small text in the header |

Found during the run itself: the first message of a new customer led nowhere on the web; the device list showed the sign-in time as "last active"; every order review on the web began with an old price; the restore check failed on a sample picture that never existed. All four are fixed.

## Still open

### Needs a decision by the owner

1. **AWS:** account, budget, end date, domain, and who may open the demo.
2. **Names:** one owner for each part and risk, and a reviewer who did not build it.
3. **"Forgot password":** solved on 28 December 2026 for customers, with a code by e-mail. Staff still need an ADMIN.
4. **Staff sign-in:** a passkey or security key before real people use BIONS. A code by e-mail can be phished.
5. **Data:** how long each kind is kept, and who approves reading or deleting it ([0010](../decisions/0010-retention-privacy-open.md)).
6. **Terms:** the final text (this one says it is a draft), and if existing customers must accept a new version before they can trade.
7. **Recovery:** how much data may be lost, how long a restore may take, and who makes the backups.

Smaller: a check against known stolen passwords, a second person for the audience of published research, the message "this e-mail address is already used" (it tells a stranger that an account exists), and price history for `PAPER_PROD`.

### Can only be done later

- **On AWS:** AWS01 to AWS10, and everything about its network, names, certificates, logs and costs.
- **On a real phone:** the same walk with an APK that points to the AWS address. An iPhone was never tried.
- **After the commit:** all builds from one commit, and the checks on GitHub.

### Different on purpose

| The guide | Here | Why |
| --- | --- | --- |
| Only settled shares can be sold (TRADE-03, TRADE-04) | Shares can be sold on the day they were bought | [Decision 0014](../decisions/0014-sell-on-the-day-you-buy.md) |
| Load market data into Firebase (F01 to F05, F08) | Not done | Prices come from Oracle. Firebase is only the course version of the phone app. The owner should confirm this |
| RDS for Oracle, with TLS | Oracle Free on the same server | [Decision 0009](../decisions/0009-production-topology-open.md) |
| Add table changes to a filled database | The database is built again | [Decision 0001](../decisions/0001-schema-generator-not-flyway.md) |
| API and worker each get only their own secrets | They share one settings file | One server, one image. Whoever takes over the worker could also sign access tokens |
| The phone reads `GET /me` first, repeats only reads after an ended token, and signs out when a refresh gets no answer | It does not | See [04-mobile.md](04-mobile.md#different-from-the-guide-on-purpose) |
| A removed phone may not get a new identity | It gets one, with the password and a new code | See [04-mobile.md](04-mobile.md#what-changed) |

### Small, open in code or tests

No lint for the phone app. No automatic journey in a real browser. The answers of the server are not compared with the schemas in `openapi.yaml`. Logs are lost with the server. No list of all packages in an image. Research PDFs of the sample data cannot be opened on a new server. Going back to an earlier web version was never practised.

## Database connections

The API and the worker may open 10 each, 20 together (`DB_POOL_MAX`). A script opens a few more for a moment. The Oracle Free container allows 200 processes, so there is room for one more API, but not a reason to add one ([0009](../decisions/0009-production-topology-open.md)).

## Automatic checks

On this computer, 28 December 2026, with all changes:

| Check | Result |
| --- | --- |
| Web tests, lint, audit | PASS: 9,533 |
| Backend tests | PASS: 373 unit, 182 API, 155 with Oracle and the virus scanner |
| Phone tests | PASS: 315 logic, 51 screen |
| API description | PASS: 148 operations, the same as the app |
| Contract | PASS: 26 requests |
| Secret scan of the project and both web builds | PASS |
| `test:acceptance` | PASS: 8 of 8, as TEST and as `PAPER_PROD` |
| `restore-check`, and the check for the alarm | PASS on the test server |

## Log

- **28 Dec 2026:** guides compared, gaps fixed, the run in production mode done, and its servers and databases removed again. Not committed yet, not run on GitHub yet.
