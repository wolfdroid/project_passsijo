# Implementation Log: Module boundaries

| | |
| --- | --- |
| Date | 9 December 2026 |
| Branch | `feat/docker-ci` (PR #18), after the Docker and CI commits |
| Scope | Developer guide 3.2 and 3.3: each table written by its owning module; no cross-module repository, service or route imports; a lint rule that keeps it so |
| Schema | No change |
| SQL | No change: 27 functions moved between files byte for byte (checked against git); one pass-through removed |
| Decision | [0012](docs/decisions/0012-module-boundaries.md) |

---

## 1. Why

A Domain-Driven Design (DDD) check of the backend found that the code follows the guide's layers but not always its module ownership:

| Leak | Before | After |
| --- | --- | --- |
| `simulator` wrote market, trading and portfolio tables | `simulator/simulator.repository.js` (473 lines) | Split by owner: `market/marketData.repository.js` (9 functions), `trading/execution.repository.js` (14), `portfolio/positions.repository.js` (+3), `ledger/ledger.repository.js` (+1). `simulator` now owns no tables |
| `bns_paper_run` written by accounts and ledger | `accountsRepository.archiveRun` | `ledgerRepository.archiveRun` (ledger also creates runs) |
| `bns_post_attachment` written by community and files | `filesRepository.syncAttachments` | `communityRepository.syncAttachmentScan`, passed into the files service |
| Route-to-route imports | `research.routes.js` imported from `community.routes.js` and `files.routes.js` | `shared/schemas.js` (`plainText`), `shared/text.js` (`cleanText`, `utf8Bytes`), `shared/http.js` (`contentLengthOf`, `sendUploaded`) |
| Direct cross-module repository imports | `staffProvisioning.js` imported the ops audit repository; `research.fixtures.js` imported the files repository | `createStaffProvisioning({ auditRepository })`; `attachSeedResearchPdfs({ ..., filesRepository })`, wired by the scripts and tests |

## 2. The lint rule

`eslint.config.js` now has two `no-restricted-imports` blocks:

- **In `src/modules/**`:** an import from another module is allowed only for its `*.rules.js`, `accounts/runContext.js`, or `files/files.fixtures.js`.
- **In `src/shared/`, `src/middleware/` and `src/db/`:** no import from `modules/` at all.

Checked with sample imports:

| Sample import (in a module file) | Result |
| --- | --- |
| `../market/market.repository.js` | blocked, with the rule's message |
| `../community/community.routes.js` | blocked |
| `../trading/trading.service.js` | blocked |
| `../ledger/ledger.rules.js` | allowed |
| `../accounts/runContext.js` | allowed |
| `../files/files.fixtures.js` | allowed |
| `../../shared/money.js` | allowed |
| `./own.repository.js` | allowed |
| A module import from `src/shared/` | blocked |

## 3. Verification (9 December 2026)

| Check | Result |
| --- | --- |
| `npm run lint` (whole backend, with the new rule) | no problems |
| Unit and API tests | 232 and 95 pass |
| Oracle integration tests (`PASSSIJO_TEST`, ClamAV on) | 12 suites, 109 tests pass. Matching, settlement, the market feed and order expiry run through the moved SQL |
| `check:data:test`, `check:openapi` | pass |
| Table writers (scan of INSERT/UPDATE/DELETE/MERGE) | Each table is written by one module, except one DEV seed helper (below) |
| Cross-module imports (scan) | only `*.rules.js`, `accounts/runContext.js` and `files/files.fixtures.js` |

**Exception kept on purpose:** `files/files.fixtures.js` (DEV seed only) updates seeded post attachments after rendering their files, as the SQL seed scripts do. Decision 0012 records it.

## 4. Commits

```bash
git log --oneline 1612b24..feat/docker-ci
```

1. Move shared route helpers into `shared/`.
2. Pass repositories in instead of importing them across modules.
3. Give every table one writing module.
4. Enforce module boundaries with lint.
5. Document the module boundaries (this log, decision 0012, backend README "Module boundaries").
