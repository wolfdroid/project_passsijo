# The security standards, chapter by chapter

Section 3 of the [Security Developer Guide v1.2](../BIONS-Security-Developer-Guide-v1.2.md) asks for a review against OWASP ASVS 5.0.0 Level 2, OWASP MASVS and NIST SP 800-63B-4.

**What this page is:** a first review **per chapter**, made on 28 December 2026 from the code and the tests. **What it is not:** the review of every single requirement that the guide asks for, a certificate, or a test by an outside expert. That fuller review needs a named person, and is still open.

"Good" means: the parts we looked at are there and tested. "Gap" means: something is missing, and the row says what.

## Web and API: OWASP ASVS 5.0.0

| Chapter | State | What was seen, or what is missing |
| --- | --- | --- |
| V1 Encoding and sanitization | Good | SQL values are always bound; sort columns come from a fixed list. Posts and research are shown as text, never as HTML |
| V2 Validation and business logic | Good | Every route has a strict schema. Ownership, limits, versions and the run are checked again inside the transaction. Same key means same order |
| V3 Web frontend | Good | An enforced Content Security Policy, no scripts from other sites, `SameSite=Strict` cookies, no page after signing out |
| V4 API and web service | Good | One written contract, checked in CI. Size and rate limits. Errors show nothing internal |
| V5 File handling | Good | Type, signature, size and quota are checked; a file stays closed until the virus scan is clean. Photo metadata, such as the place, is removed |
| V6 Authentication | **Gap** | 15 characters or more, limited tries, a code for new devices and for all staff. Missing: a check against known stolen passwords, and a phishing-resistant sign-in for staff |
| V7 Session management | Good | 15 minutes and 7 days, enforced by the server. Each refresh token works once; using it twice ends the session. A new password ends all other sessions |
| V8 Authorization | Good | Each person sees only their own records, tested with a second customer. Staff roles are read on every request. Known limit: a role taken away in the milliseconds before a save can still finish that one change; it is in the audit log |
| V9 Self-contained tokens | Good | Algorithm, key, issuer, audience and end time are checked. Keys can be changed without signing everyone out |
| V10 OAuth and OIDC | Not used | BIONS has its own sign-in |
| V11 Cryptography | Good | bcrypt for passwords, SHA-256 for tokens and files, the system's random numbers. No self-made cryptography |
| V12 Secure communication | Good on localhost, **not run** on AWS | TLS 1.2 and 1.3 only. The certificate and names on AWS do not exist yet |
| V13 Configuration | Good | The server refuses to start with weak settings in production. Secrets stay outside Git and the image. An app user without rights to change tables |
| V14 Data protection | **Gap** | Private answers are never cached; balances and e-mail addresses are masked. Missing: how long each kind of data is kept, and how a customer gets their data out or deleted ([0010](../decisions/0010-retention-privacy-open.md)) |
| V15 Secure coding and architecture | Good | Fixed versions, checks for weak packages and a scan of the image in CI |
| V16 Logging and error handling | Good | No password, code, token, address or receipt key in the logs. Staff actions are in an audit log |
| V17 WebRTC | Not used | |

## Phone: OWASP MASVS

Checked in the code, and with a release build on an emulator. **Not checked:** a real phone, and an iPhone.

| Group | State | What was seen, or what is missing |
| --- | --- | --- |
| Storage | Good | The sign-in is kept in the phone's own secure storage. No backup of the app's data |
| Cryptography | Good | The system's random numbers; no key in the app |
| Authentication | Good | The access token is only in memory; one refresh at a time |
| Network | Good | HTTPS only in a release build; the build stops without a valid address. No certificate pinning: a choice, not an oversight |
| Platform | Good on Android | An empty page in the app switcher while money is visible. **Not done** for iPhone |
| Code | Good | Fixed versions; no developer server in a release build |
| Resilience | Not done | No check for a rooted phone or a changed app. Reasonable for a simulation without real money |
| Privacy | **Gap** | Permissions are only asked when needed. How long data is kept is open, as above |

## Sign-in: NIST SP 800-63B-4

| The standard | BIONS | Difference |
| --- | --- | --- |
| At least 15 characters when the password is the only factor | At least 15 | None |
| Allow 64 characters or more | Up to 72 bytes. Characters such as emoji count for more than one byte | None for normal text |
| No forced mix of letters, numbers and signs, and no regular forced change | Not asked | None |
| Refuse passwords that are known to be stolen or very common | **Not checked** | Gap |
| Limit wrong tries | Per address and per account | None |
| No e-mail as a second factor | A code by e-mail | **Gap.** Fine for a closed demo. Before real people use it, staff need a passkey or security key |
| A way to get an account back | Customers: a code by e-mail, 10 minutes, 5 tries, 3 codes an hour. The answer never says if an address has an account. Staff: an ADMIN | None |

## AWS: the main choices

Asked by section 3 of the guide (AWS Well-Architected Framework). The choices themselves are in [decision 0009](../decisions/0009-production-topology-open.md).

| Topic | Choice | The price of it |
| --- | --- | --- |
| Security | Private server, one open port, a limited database user, secrets in Secrets Manager | Oracle Free gets no security patches |
| Reliability | One server for everything | If it stops, the whole demo stops. Files and database are on one disk, so one snapshot holds both |
| Operations | The same containers as on this computer; one runbook | Updates are done by hand |
| Cost | No database licence, one small server | The load balancer and NAT gateway cost money every hour, also at night. Set an end date |
