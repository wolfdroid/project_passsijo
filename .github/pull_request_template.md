## Problem

<!-- What was wrong or missing, and who it affects. Link the issue or guide section. -->

## What changes

<!-- The behavior after this PR. For money, order states or permissions, give one concrete example
     (for example: "a BUY of 100 BNSA at 5,000 now holds 500,000 + fees; before it held ..."). -->

## API, schema and data

- [ ] No API change, or `backend/docs/openapi.yaml` is updated (`npm run check:openapi` passes)
- [ ] No schema change, or the generator/DDL, `npm run schema:manifest` and the data dictionary are updated
- [ ] Migration and rollback: <!-- what happens to existing rows; how to undo; "none" if no data changes -->

## Evidence

- [ ] `npm run lint`, `npm test`
- [ ] `npm run test:integration` on Oracle (needed when database guarantees matter: locks, constraints, money)
- [ ] `npm run check:data:test`
- [ ] A test fails without this change (say which)

## Done means (guide 21.2)

- [ ] Rules, authorization, ownership, errors and concurrency are handled; audit and logs where relevant
- [ ] Recovery and idempotency behavior is clear (retries, duplicates, a crash half way)
- [ ] The decision log, README or runbook is updated when behavior changed; no old contract is left beside the new one
- [ ] No secrets in code, logs or test reports (`node backend/scripts/secret-scan.js`); dependency changes are pinned and reviewed
- [ ] Someone else can run the flow from the documented setup

## Reviewer

<!-- A change to money, schema or security needs a reviewer who knows its invariants. -->
