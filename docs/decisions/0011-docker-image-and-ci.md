# 0011. One Docker image for the API and the worker; CI in GitHub Actions

- **Status:** Accepted, 9 December 2026
- **Related:** D02, D15, developer guide 19.1 and 19.2
- **Owner:** Backend

## Context

The guide asks for one image for the API and the worker, built from the repository root, plus a CI pipeline. The pipeline should have static checks, unit and API tests, Oracle integration tests, and an image that is built once and smoke-tested. Nothing had been built yet.

## Decision

**Image** (`backend/Dockerfile`):
- `node:24.21.0-bookworm-slim`, pinned by digest. Two stages: the first stage installs production packages, and the runtime stage copies them over.
- Install scripts are skipped (`--ignore-scripts`). bcrypt loads its prebuilt linux binary, and oracledb runs in Thin mode, so the image has no compiler and no Instant Client.
- `NODE_ENV=production`, `TZ=UTC`, user `node`. The code is read-only for the process; only `/app/var` is writable.
- The root `.dockerignore` is an allow-list: `package.json`, the lockfile, `src/` and `openapi.yaml` only.
- The worker is the same image with the command `src/worker.js`.
- `src/selfCheck.js` proves the image works without a database: it checks the time zone, bcrypt, Thin mode, the OpenAPI file, a real PDF, and a writable storage folder.

**Local run** (`infra/compose.yml`): the API and the worker from the image, using `backend/.env` and the developer's existing Oracle, Mailpit and ClamAV containers through `host.docker.internal`.

**CI** (`.github/workflows/ci.yml`):
- Two jobs. The first runs lint, `check:openapi`, unit tests, API tests, and an audit of production dependencies only. The second runs Oracle integration tests, builds and checks the image, and runs a contract smoke test against it.
- Oracle Free (`23.26.4.0-lite`, the same tag as local), Mailpit and ClamAV run as plain containers. Each run creates `passsijo_test` with fresh random passwords that are masked in the log, so no repository secrets exist and forked pull requests are safe.
- The API from the image runs with `NODE_ENV=production` against the fresh schema. The Bruno contract runs against it, including the e-mailed code from Mailpit, and its JUnit report is kept for 14 days.
- Actions are pinned to commit SHAs. The permissions are `contents: read`, and a concurrency group cancels older runs of the same branch.

## Consequences

- The image is built and tested on every pull request, but it is not pushed. The registry, deployment, TLS and backups stay with D15 ([0009](0009-production-topology-open.md)).
- The Oracle job takes several minutes, mostly pulling and starting Oracle.
- The guide's frontend, Playwright and deploy stages are not part of CI yet. There is no frontend.
- `npm audit` blocks only high advisories in production packages. The moderate dev-tool advisories stay documented in [0002](0002-node-24-and-pinned-versions.md).

## Evidence

- Local build (9 December 2026): the image is 410 MB, the self check passes, it runs as `node`, `src/` cannot be written, and there is no `.env` or test folder inside.
- `docker compose -f infra/compose.yml up`: the API and the worker are healthy and reach Oracle, Mailpit and ClamAV. The contract run passes against the API in the container.
- The image against `PASSSIJO_TEST` with `NODE_ENV=production`: the contract run passes 22 of 22 (with the e-mailed code), and the JUnit report has no password in it.
