# 0003. Direct SQL only

- **Status:** Accepted, 2 December 2026
- **Related:** D03
- **Owner:** Backend

## Context

The guide allows direct SQL for money and trading, and Sequelize for simple independent CRUD. Two data layers would need one shared rule for decoding numbers and one shared connection budget.

## Decision

- Only direct SQL through `oracledb` (Thin mode). No ORM.
- Repositories hold the SQL and always use bind variables. Services open the transaction (`db.withTransaction`) and pass the connection on. Repositories never commit.
- One global rule, set in one place: Oracle `NUMBER` is read as text (`oracledb.fetchAsString = [oracledb.NUMBER]`). Money never passes through a floating-point number; `shared/money.js` uses BigInt.
- One pool per process (`DB_POOL_MAX`). When the pool is full, the API answers `503 DATABASE_BUSY` with `Retry-After`.

## Consequences

- More SQL to write by hand, but every query is visible and tested against Oracle.
- No conflicting number rules between modules.

## Evidence

- `backend/src/db/oracle.js`, `backend/src/shared/money.js`
- Backend README section 5, "Rules used everywhere"
- `npm run test:integration` (Oracle)
