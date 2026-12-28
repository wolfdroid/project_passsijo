# What was missing

Checked on 27 December 2026 on `main` (commit `0c102f67`), before anything was changed. Every side was compared with the guides and then really run together. DB6, B8, W7, W8 and M9 were found later that day, in a second round. The check against the four guides of version 1.2, on 28 December, is in [09](09-four-guides-check.md).

Numbers with a zero, such as D04, are [decisions from the developer guide](../decisions/README.md#d01-to-d19), not gaps.

State words: **Fixed** (done and tested), **Decision** (someone must choose), **Later** (needs a platform, a phone or another day), **Known** (left as it is on purpose).

## Database

| # | Gap | State |
| --- | --- | --- |
| DB1 | Nothing was missing in the schema: 119 tables, checked against the generator's definition | None |
| DB2 | The DEV price history was almost empty | Fixed on this computer with `npm run seed:market`: 513 trading days, 2 January 2025 to 24 December 2026, for 22 stocks. `npm run seed:history` adds two years of customers and trading on top. Run both again after a rebuild |
| DB3 | No backup, and a restore was never tried (S16) | Fixed for localhost: practised, with a [runbook](../runbooks/backup-restore.md) and an automatic check. Backups outside this computer come with the platform |
| DB4 | The Oracle admin password (`sys` and `system`) was once committed to this public repo | Fixed on 27 December 2026: replaced, and the old one is refused. See [05](05-gateway-and-security.md#replace-the-leaked-secrets) |
| DB5 | On this computer the container `oracle-alp` opened port 1521 to the whole network, because it was made with an older command | Fixed on 27 December 2026: made again, for this computer only. See [05](05-gateway-and-security.md#close-the-database-port) |
| DB6 | Oracle's export (Data Pump) does not work in the `lite` image | Known: the backup copies the stopped database instead |

## Backend

| # | Gap | State |
| --- | --- | --- |
| B1 | One signed-in user could send unlimited requests: only sign-in, posts, uploads and the assistant had a limit | Fixed: 120 changes and 1,200 reads a minute per user |
| B2 | No test for a database that saves an order but loses the answer (S09, decision D04) | Fixed: both outcomes tested |
| B3 | `.env.example` opened the API to the whole network (`HOST=0.0.0.0`) | Fixed in the example and on this computer. Check it on other computers |
| B4 | A portfolio was marked "old data" every evening and weekend, because the last price is always old then | Fixed: only while the market trades |
| B5 | Three secrets in `backend/.env` were once committed to this public repo: `DB_PASSWORD`, `JWT_SECRET_HEX`, `DEV_DEMO_PASSWORD` | Fixed on 27 December 2026: replaced, and the old ones are refused. See [05](05-gateway-and-security.md#replace-the-leaked-secrets) |
| B6 | No password recovery, and staff sign in with an e-mailed code instead of a passkey | Recovery for customers: fixed on 28 December 2026, with a code by e-mail. The passkey for staff: known (decision D05) |
| B7 | 37 warnings from `npm audit` in development tools (9 high). None in what runs on the server | Known: no fix without breaking changes |
| B8 | **A test run deleted files of DEV.** Both used the folder `backend/var/files`, and the clean-up job deletes every file its own database does not know. Six research PDFs were lost | Fixed: the tests have their own folder. On another computer the lost files come back with a rebuild and `npm run seed:dev` |

## Web

| # | Gap | State |
| --- | --- | --- |
| W1 | Ordering, cancelling, a new run and transfers were switched off, because they had never been tried on the real backend | Fixed: tried and switched on for localhost. The default stays off |
| W2 | **A new customer cannot get past the first onboarding step on the real backend**: there is no approved terms text | Fixed on 28 December 2026: an ADMIN approves the text in Kontrol Simulasi ([how](02-backend.md#the-terms-text)). The text itself is still a draft |
| W3 | After an order was refused with "too many requests", the web said the result was unclear | Fixed: it says nothing was sent |
| W4 | "Data lama" showed on every stock when the market was closed | Fixed |
| W5 | No production build that talks to the real backend | Fixed: `build:gateway` |
| W6 | The guide wants "Simulasi — menggunakan uang virtual" on every screen; the web does not show it | Fixed on 28 December 2026: small text in the header, as the owner chose |
| W7 | **After signing out, Back could show a private page again**, for example the portfolio. The browser had kept it in memory, which only happens after a full page load | Fixed: such a page is hidden and loaded again, so the session is checked first |
| W8 | With the settings for the real backend in `frontend/.env.local`, 17 web tests fail, because the tests read that file too | Fixed in the instructions: use `.env.development.local` |

## Mobile

| # | Gap | State |
| --- | --- | --- |
| M1 | A phone that was removed from the account could never sign in again, because it kept its old device key | Fixed: the next sign-in asks for a new code |
| M2 | With balances visible, Android's app switcher showed them (S13). The app hides them, but Android takes its picture first | Fixed on 28 December 2026, also seen in an APK: [how](04-mobile.md#the-app-switcher) |
| M3 | The app was never tried as an APK, on a real phone, or on an iPhone | APK: tried on the emulator on 28 December 2026. A real phone and an iPhone: later |
| M4 | The test build (`preview`) may use Firebase instead of the BIONS backend | Fixed on 28 December 2026: `preview` always uses the BIONS backend. Firebase has its own profile and its own app name |
| M5 | The Firebase code is inside every build, also when it is not used | Fixed on 28 December 2026: a build for the BIONS backend has none of it |
| M6 | The phone records that the terms were accepted without showing a text | Fixed on 28 December 2026, together with W2: it shows the approved text |
| M7 | 7 warnings from `npm audit` in packages of the app (2 high) | Known: no fix without breaking changes |
| M8 | No real push notifications from the backend | Known: "not now" |
| M9 | On Android 17 the app could not reach `10.0.2.2`: apps need a permission for the local network, and Expo Go did not have it | Fixed in the instructions: `localhost` with `adb reverse`. A real phone with Android 17 on the same Wi-Fi was not tried |

Features the web has and the phone does not: hiding balances on the Dana and order screens, PDF or research on a post, choosing a cover, naming devices, making and deleting watchlists, index history, starting a new run, community topics, post history, most cited, cash activity. The staff area is only on the web by design.

## Between the parts

| # | Gap | State |
| --- | --- | --- |
| X1 | No single HTTPS address like on a server, so cookies, headers and caching could not be checked | Fixed: the gateway in `infra/` |
| X2 | No automatic check with a browser and a phone at the same time | Fixed: `npm run test:acceptance` |
| X3 | No hosting, public certificate, image registry or monitoring | Later, with the platform. Going back a version is practised on localhost |
| X4 | The learning assistant sends questions to Google Gemini, and this folder did not say so | Fixed: written down in [05](05-gateway-and-security.md#what-the-learning-assistant-sends-out). What Google may keep is still open ([decision 0010](../decisions/0010-retention-privacy-open.md)) |

## Already in place

These controls from the guides were checked and needed no work: strict input checks on every route, exact list of allowed web addresses, private answers never cached, passwords and refresh tokens stored only as hashes, a refresh token that works once, sign-in codes for new devices and for staff, orders that cannot be sent twice, orders that never fill on an old price, file scanning before anyone can open a file, a container that does not run as root, a secret scan, and automatic checks on GitHub for all parts.
