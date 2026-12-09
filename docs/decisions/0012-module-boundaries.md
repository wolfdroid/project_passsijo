# 0012. Module boundaries: one writer per table, enforced by lint

- **Status:** Accepted, 9 December 2026
- **Related:** developer guide 2.1 (modular monolith), 3.2 (responsibilities), 3.3 (domain ownership)
- **Owner:** Backend

## Context

The guide asks for a modular monolith: one codebase and one image, split into domain modules. Each module owns its tables. Another module may read them, but writes go through the owning module, inside the caller's transaction.

A check on 9 December 2026 found that the layers were kept: pure rules, no `req`/`res` in services, no SQL in routes. Module ownership was not always kept:

- `simulator/simulator.repository.js` wrote tables owned by market (quotes and daily bars), trading (orders, reservations, fills, settlements) and portfolio (positions).
- `bns_paper_run` was written by accounts and by ledger.
- `bns_post_attachment` was written by community and by files.
- `research.routes.js` imported helpers from `community.routes.js` and `files.routes.js`.
- `identity/staffProvisioning.js` and `research/research.fixtures.js` imported another module's repository directly.

## Decision

1. **One module writes each table**, as in guide 3.3:
   - Market data the worker produces → `market/marketData.repository.js`.
   - Order execution → `trading/execution.repository.js`: orders, reservations, fills, charges and settlements.
   - Position writes → `portfolio/positions.repository.js`.
   - Journal reads → `ledger/ledger.repository.js`.
   - Archiving a run → `ledger/ledger.repository.js` (ledger already creates runs).
   - The attachment scan status → `community/community.repository.js` (`syncAttachmentScan`).
2. **`simulator` owns no tables.** It is the orchestration module that guide 3.3 allows: its jobs combine trading, ledger, portfolio and market through the repositories they are given.
3. **Repositories and services are passed in, never imported across modules.** The wiring lives in `src/services.js`, `src/workerJobs.js` and the scripts.
4. **What a module may import from another module:**
   - its pure `*.rules.js`;
   - `accounts/runContext.js`, the one check every money action uses;
   - `files/files.fixtures.js`, the DEV seed PDF renderer.
5. **Shared helpers live in `src/shared/`:** `text.js` (cleaning and measuring plain text), `schemas.js` (`plainText` and other Zod pieces) and `http.js` (`contentLengthOf`, `sendUploaded`). `shared/`, `middleware/` and `db/` never import a module.
6. **Lint enforces points 3 to 5.** `eslint.config.js` uses `no-restricted-imports` for `src/modules/**` and for the shared layers. `npm run lint` and CI fail on a new cross-module import.

## How far this follows Domain-Driven Design

- **Followed:**
  - modules by business area, using the business's own words;
  - repositories, passed in;
  - a pure domain core (`*.rules.js`);
  - transactions owned by services;
  - outbox events that name the record they are about.
- **Not followed on purpose:**
  - **No entity, value-object or aggregate classes.** Domain logic is pure functions over plain data. That is what guide 3.2 asks for, and it keeps every rule unit-testable without a database.
  - **No separate bounded contexts with their own database or service.** Guide 2.1 keeps one Oracle schema and one image.

## Exceptions

- **Reads across tables stay allowed.** Examples: trading locks a position while placing an order, and the files module checks which keys posts still use. Guide 3.3 allows reading another module's tables.
- **DEV seed code** (`*.fixtures.js`) repairs seeded rows across tables, as the SQL seed scripts do. For example, `files.fixtures.js` updates seeded post attachments after rendering their files. It never runs outside `npm run seed:dev`.

## Consequences

- A table's SQL can be found by its owning module.
- A job that needs another module's data has to receive that module's repository. The dependency then shows in `workerJobs.js` instead of hiding in an import.
- No SQL changed; functions moved between files unchanged. Lint, 232 unit tests, 95 API tests, 109 Oracle integration tests, the data checks and the OpenAPI check all pass.
