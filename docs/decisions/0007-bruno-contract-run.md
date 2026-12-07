# 0007. Bruno contract run against a running API

- **Status:** Accepted, 7 December 2026
- **Related:** developer guide 17 (`test:contract`) and 18.1 ("Contract / smoke"), D14
- **Owner:** Backend

## Context

Jest and Supertest test the Express app inside the test process. The guide also asks for a contract check of the published API against a real running API: the whole chain of server, settings, database and e-mail.

## Decision

- The collection lives in `backend/bruno/`. Run it with `npm run test:contract`; `scripts/contract.js` starts the Bruno CLI.
- `@usebruno/cli` is pinned at 4.4.0 (see [0002](0002-node-24-and-pinned-versions.md) for its overrides). Scripts run in Bruno's default "safe" sandbox.
- The run only reads: it signs in as `sim.budi`, reads the account and the market, checks that wrong requests get the documented error, and signs out. It moves no money and places no orders, so it can run on DEV at any time.
- It signs in as a MOBILE device. The device key is made once and kept in `backend/var/contract-device-key` (not committed). On the first run the collection reads the e-mailed code from Mailpit; later runs use the trusted device.
- The password comes only from `DEV_DEMO_PASSWORD` in `backend/.env`. `scripts/contract.js` passes just that value to Bruno, and nothing is printed.

## Consequences

- It needs a running API (and Mailpit on the first run), so it is not part of `npm test`.
- It checks the contract at the edges (status, error format, money as text, auth), not every route. To add a check, add a `.bru` file.
- A CI job can run it later against a container stack and keep the JUnit report: `npm run test:contract -- --reporter-junit var/contract.xml`.

## Evidence

- `npm run test:contract`: 22 requests and 22 tests pass on the first run (with the code). Later runs pass 19 and skip the 3 code requests.
- A run against a stopped API exits with code 1.
