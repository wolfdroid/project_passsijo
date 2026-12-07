# 0009. Production setup and targets

- **Status:** Open
- **Related:** D15, developer guide 19 and 20
- **Owner:** Scope and release, with Backend

## What exists now

- One API process and one worker process, started by hand on one machine.
- Files are stored on that machine's local disk.
- The login rate limit is counted in memory.
- The worker's health port has no sign-in, so it must stay on localhost or a private network.
- No Docker images, no CI, no metrics export.

## To decide

1. **Where it runs**, and how many API and worker instances.
2. **The connection budget:** API instances × `DB_POOL_MAX` + worker instances × pool size + room for migrations and monitoring. It must fit the database's limit.
3. **Shared state for more than one instance:** a shared store for rate limits, and shared file storage such as an object store (it can replace `shared/fileStorage.js`).
4. **Security:** TLS, the Oracle wallet, where secrets are kept and how they are rotated.
5. **Schema changes on a database with real data:** a migration tool (see [0001](0001-schema-generator-not-flyway.md)).
6. **Backups and a restore exercise**, with a target for how much data may be lost and how long a restore may take.
7. **Targets:** worker uptime, response times, quotas, and the metrics and alerts that show them.

## Evidence

- Backend README section 9, "Known limits"
