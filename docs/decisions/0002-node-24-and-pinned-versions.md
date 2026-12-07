# 0002. Node 24 and exact dependency versions

- **Status:** Accepted, 2 December 2026 (audit notes updated 7 December 2026)
- **Related:** D02
- **Owner:** Backend

## Context

The guide asks for a pinned Node 26 LTS, pinned libraries and pinned images. The backend was built and tested on Node 24.

## Decision

- `package.json` says `"node": ">=24"`. All four test layers run on Node 24.
- Every dependency has an exact version (no `^` or `~`), and `package-lock.json` is committed. Install with `npm ci`.
- Containers use fixed tags: Oracle Free `23.26.4.0-lite`, Mailpit `v1.34.0`, ClamAV `1.5.5` (the `docker run` commands in the root `README.md` and in `RUN-AND-TEST.md`).
- Moving to Node 26 LTS comes later: run unit, API, integration and contract tests on it first, then raise `engines`.

## Known advisories (dev tools only)

- `npm audit --omit=dev` reports 0 problems: nothing the API or the worker runs is affected.
- `npm audit` reports moderate advisories in jest's and the Bruno CLI's own dependencies. `npm audit fix --force` would downgrade jest, so they stay until those projects ship fixes.
- The Bruno CLI 4.4.0 ships with an old `ws` and an old `@faker-js/faker` (high advisories). `package.json` `overrides` moves both to fixed versions, inside `@usebruno/requests` only. The contract run passes with them.

## Evidence

- `backend/package.json`, `backend/package-lock.json`
- PR wolfdroid/project_passsijo#16 (cross-spawn fix)
