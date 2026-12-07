# 0001. The Python generator owns the schema, not Flyway

- **Status:** Accepted, 2 December 2026
- **Related:** D01, D14, D17
- **Owner:** Backend

## Context

The developer guide plans Flyway migrations in `db/migrations/`. The repo already had an ERD, a data dictionary and a Python generator that writes the SQL scripts from one JSON file. Keeping two sources of truth would let them drift apart.

## Decision

- The generator is the only source of the schema: `tools/changes_v11.py` and `tools/seed_v11.py` → `tools/schema_v11.json` → `db/*.sql`.
- Nobody edits `db/*.sql` by hand. A schema change is made in the generator, and the files are generated again.
- The backend checks the schema version at startup and with `npm run db:check`.
- `npm run db:build` builds the schema from scratch. `npm run db:upgrade` replaces views and triggers in place, and proves that no row changed.

## Consequences

- There is no migration history. A new table or column needs `db:build`, which deletes all data. That is fine for DEV and TEST, but not for a shared or production database.
- Before any shared environment exists, a migration tool must be chosen (see [0009](0009-production-topology-open.md)).

## Evidence

- `database_template/README.md`
- `database_template/docs/keputusan-backend.md` (decision 2)
- `backend/scripts/db-build.js` and `backend/scripts/db-upgrade.js`
