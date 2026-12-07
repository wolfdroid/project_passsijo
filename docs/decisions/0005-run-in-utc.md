# 0005. The API and the worker run in UTC

- **Status:** Accepted, 7 December 2026
- **Related:** developer guide 5.1 and 8.3, D11
- **Owner:** Backend

## Context

Guide 5.1 says the process runs in UTC. Guide 8.3 asks to test the time code "under both UTC and Asia/Jakarta process settings". The team's machines run in Asia/Jakarta.

The code already did not depend on the machine's time zone. Timestamps are written and read as UTC text (`TO_CHAR` / `TO_TIMESTAMP` in one fixed format), and trading dates are worked out for Asia/Jakarta on purpose in `shared/time.js`.

## Decision

- `TZ` may be left out, or set to `UTC` (or `Etc/UTC`). Any other value stops the start with a clear message.
- `server.js` and `worker.js` set `process.env.TZ = 'UTC'` right after the settings are loaded.
- `.env.example` and `.env.test.example` contain `TZ=UTC`.

## Consequences

- Logs and any new date code behave the same on every machine.
- Dates shown to people are still in Asia/Jakarta, because the code asks for it on purpose.

## Evidence

- `backend/test/unit/timeZone.test.js` runs the time helpers in two child processes, one with `TZ=UTC` and one with `TZ=Asia/Jakarta`, and checks that every answer is the same.
- `backend/test/unit/config.test.js` ("runs in UTC").
