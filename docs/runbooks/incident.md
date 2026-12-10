# Runbook: an incident

For the people on call (TRADING_OPS, AI_OPS, SECURITY_OPS or ADMIN). It follows developer guide 20.2.
All calls below are on the API with a staff token; every change is in the audit log with the
request's `X-Request-Id`.

## 1. Open the incident

Write what you see, not a guess about the cause. No customer data in the text.

```http
POST /api/v1/staff/ops/incidents
{ "severity": "SEV2", "summary": "Quote feed stale since 09:12 WIB", "serviceCode": "MARKET_DATA" }
```

The answer has `incidentId` and `incidentNumber` (for chat and the write-up).

| Severity | Use for |
| --- | --- |
| SEV1 | Money or positions may be wrong for many users, or the API is down |
| SEV2 | One service is broken for many users (orders, quotes, transfers) |
| SEV3 | One service is slow or partly broken; a workaround exists |
| SEV4 | Small or cosmetic; no user is blocked |

Record that someone is on it: `POST /api/v1/staff/ops/incidents/{id}/events` with
`{ "eventType": "ACKNOWLEDGED", "detail": "..." }`.

## 2. Pause the smallest thing

Switch off only the service that is affected, and name the incident:

```http
PUT /api/v1/staff/ops/service-controls/MARKET_DATA
{ "action": "DISABLE", "reason": "Stale quotes, see INC-...", "incidentId": 1012 }
```

- `ORDER_SUBMISSION` stops **new** orders only. Cancels, matching, settlement and reconciliation go on.
- A switch can end by itself: add `expiresAt` to a DISABLE.
- The incident shows every switch made for it (`GET /api/v1/staff/ops/incidents/{id}`).

Then record `MITIGATION_STARTED`, and `MITIGATED` once the harm has stopped.

## 3. Keep the evidence

- `GET /api/v1/staff/ops/status`: the backlogs (outbox, settlements, UNKNOWN orders, documents, e-mail, scans).
- `GET /api/v1/staff/ops/outbox/dead`: failed events. Do not delete them.
- Logs: search by `requestId`, order id, run id or outbox event id.
- Never edit a posted journal, and never delete a failed event to make a number look right.

## 4. Decide what really happened

For each affected order, transfer or event: did it commit, roll back, or is it still unknown?
UNKNOWN orders are resolved by the reconcile job from the fill records; do not set them by hand.
Check the unique keys and the ledger before you replay anything.

## 5. Correct

Only through an approved path: a reversal journal, a replay of a DEAD outbox event
(`POST /api/v1/staff/ops/outbox/{id}/replay`), or a reviewed migration. A financial change needs a second person.

## 6. Recover and close

1. Run the data check: `npm run check:data` (or wait for the `data_check` job) and the smoke checks.
2. Switch the service back on with the incident id: `{ "action": "ENABLE", "reason": "...", "incidentId": 1012 }`.
3. Watch `/api/v1/staff/ops/status` for a while.
4. Record `RECOVERED`, then `CLOSED` with the root cause and what will stop it happening again.
   A CLOSED incident takes no more steps or switches.

## Still open

Backup cadence, retention, RPO/RTO and a restore drill are open project decisions (guide 20.2):
see `docs/decisions/README.md`.
