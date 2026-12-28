# 0009. Production setup and targets

- **Status:** Open. The AWS TEST server was decided on 27 December 2026 and the demo server on a VPS on 28 December, see below
- **Related:** D15, developer guide 19 and 20
- **Owner:** Scope and release, with Backend

## What exists now

- One API process and one worker process, started by hand on one machine.
- Files are stored on that machine's local disk.
- The login rate limit is counted in memory.
- The worker's health port has no sign-in, so it must stay on localhost or a private network.
- A Docker image and CI exist ([0011](0011-docker-image-and-ci.md)), but the image is not pushed to a registry and nothing is deployed.
- No metrics export.

## Decided: the AWS TEST server

For a short, closed demo with made-up data, everything except the web pages runs on **one private EC2 host, with Oracle Free 26ai in a container**. The owner chose this on 27 December 2026.

- **Why:** the project is built and tested on 26ai. Amazon RDS offers 26ai only as Enterprise Edition with your own licence, and its cheaper edition stops at 21c, where nothing here was ever run.
- **What it costs us:** Oracle Free has no security patches and no support, and stops at 2 CPUs, 2 GB memory and 12 GB data. If the host is lost, the demo is away until a snapshot is restored.
- **What makes that acceptable:** the database has no port outside the host, the app signs in as a user that cannot change tables, the built-in admin accounts are closed, and there is no real customer data.
- **Database connection without TLS:** it never leaves the host. A database on another machine needs TLS.
- **How:** `infra/aws/` and the [runbook](../runbooks/aws-server.md).

## Decided: the demo server on a VPS

The new AWS account was not activated in time, so on 28 December 2026 the owner rented one VPS (2 CPUs, 8 GB) for the demo. It runs the same parts as the AWS TEST server, from the same `infra/aws/compose.yml`.

- **What differs:** Caddy serves the web pages and the API with one certificate, in place of CloudFront, S3, the load balancer and NGINX. The image is built on the server, so there is no registry.
- **What it costs us:** the server has a public address, there is no web filter (WAF), the secrets are in a file that only root can read, the nightly backup is on the same disk, and there is no alarm.
- **What makes that acceptable:** only 80, 443 and SSH by key are open, nobody outside the team can read a sign-in code, and there is no real customer data.
- **Later the same day the owner chose to open it further:** real e-mail for everybody who registers, the AI assistant, and uploads with the virus scanner. Mail to the made-up addresses of the demo users, staff included, stays in the closed mailbox. From the moment real e-mail is on, anybody can register, so real e-mail addresses are in this database, without security patches for Oracle Free and without the decisions of [0010](0010-retention-privacy-open.md).
- **How:** `infra/vps/` and the [runbook](../runbooks/vps-server.md).

Neither server is the set-up for PAPER_PROD or real data. The list below is still open for that.

## To decide

1. **Where it runs**, which registry keeps the images, and how many API and worker instances.
2. **The connection budget:** API instances × `DB_POOL_MAX` + worker instances × pool size + room for migrations and monitoring. It must fit the database's limit.
3. **Shared state for more than one instance:** a shared store for rate limits, and shared file storage such as an object store (it can replace `shared/fileStorage.js`).
4. **Security:** TLS, the Oracle wallet, where secrets are kept and how they are rotated.
5. **Schema changes on a database with real data:** a migration tool (see [0001](0001-schema-generator-not-flyway.md)).
6. **Backups and a restore exercise**, with a target for how much data may be lost and how long a restore may take.
7. **Targets:** worker uptime, response times, quotas, and the metrics and alerts that show them.

## Evidence

- Backend README section 9, "Known limits"
