# Release record

This is the form from section 13 of the guides, filled in for the localhost integration. **It is not an approved release.** Fill in a new one for every release.

| Field | Record |
| --- | --- |
| Release, target, date, owner | Localhost integration, one Windows 11 computer, 27 December 2026. Owner: to be named |
| Commits | `480a15af` (branch `feature/localhost-integration`, on top of `0c102f67`), merged into `main` as `870c0fba` with the same files ([PR 62](https://github.com/wolfdroid/project_passsijo/pull/62)). The builds below are newer: `3b95830d` plus the changes of the second round, made before these were committed |
| Automatic checks | Passed on GitHub for the branch and for `main`, with the 148 Oracle tests. The check of the database files was skipped, because no database file changed |
| API description | Version 0.11.0, 144 operations. SHA-256 of the file in Git: `7c6f2ef0a06dce5ebd27775b2b5945f0c01d5a5e1f23f5d8dbe8080a0b908ec1`. A copy on Windows gives `ec5cb865fd1af91b77c72a88bb637e05cf71a9c10bf402c39ffcab3ca26af6ec`, only because its lines end differently |
| API description on 28 December | Version 0.11.0, 148 operations. SHA-256 with Git's line ends: `8abf36d86e51fce0b8609b8923c0f29684c1f18f0ea31b9db91f9920e8ee7e5c` |
| App versions | Backend 0.11.0, web 0.1.0, mobile 1.0.0 (version code 1) |
| Image | `bions-backend:local`, `sha256:7e997802d25f54b5a49c7575b25db1339f2ed29c7fc9c26f36f617b956405c94`, only on this computer. Its 188 `src` files are equal to the project folder |
| Gateway | `caddy:2` (2.11.9), `sha256:05d7be1eb161002c57802c6e55758fb833decec4de0ad085a91306d42c7dba41` |
| Web build | `build:gateway`, 2.6 MB. SHA-256 over the sorted list of file checksums: `180fc70d3b38a6b31fd9b0df814dfca818c5db92f22708b2a2dc0941d515c801` |
| Phone build | None for release. A test-signed APK for the emulator was built and tried on 28 December, and is not kept in the project ([04](04-mobile.md#the-release-apk-28-december-2026)) |
| Oracle | Free 23.26.4.0, schema `PASSSIJO_DEV`, 119 tables, no schema change. Restore: practised on 27 December 2026, see the [runbook](../runbooks/backup-restore.md) |
| Gateway name, TLS, cookies | `https://localhost`, own certificate, checked by `test:acceptance` |
| Secrets replaced | Yes, all four on 27 December 2026. Reviewer: to be named. See [05](05-gateway-and-security.md#replace-the-leaked-secrets) |
| Worker | Healthy; data check passed; sent its messages after a stop and a kill |
| S01 to S16 | [06-acceptance.md](06-acceptance.md) |
| Rollback | Practised with the backend of `0c102f67` ([runbook](../runbooks/backup-restore.md#4-go-back-to-the-earlier-version-of-the-backend)). Operator and contact: to be named |
| Decision and reviewer | **Hold until reviewed** |

The checksums of the image and the web build are of this computer's files and change with every build.

## Open risks

| Risk | Owner | Deadline |
| --- | --- | --- |
| The phone app was never on a real phone or an iPhone | To be named | Before testers get an APK |
| The terms text is a draft | To be named | Before real customers |
| Staff sign in with a code by e-mail, and only an ADMIN can help them after a forgotten password | To be named | Before real customers |
| The backup is made by hand, is not encrypted and is on the same disk | To be named | Before real data |
| The learning assistant sends questions to Google Gemini; the free tier uses them to improve products ([decision 0010](../decisions/0010-retention-privacy-open.md)) | To be named | Before real customers |
| Known warnings in packages (backend tools 37, mobile 7) | To be named | Next SDK update |

## Production run, 28 December 2026

Not a release: a rehearsal with the files of the AWS server, from the changes on top of `494bfeef`, before they were committed. What was done: [09](09-four-guides-check.md).

| Field | Record |
| --- | --- |
| Settings | `NODE_ENV=production`, `BIONS_ENV=TEST`; then `PAPER_PROD` in an empty database |
| Image | `sha256:94d2498b25ec…`, removed |
| Phone | `com.passsijo.bions.test`, test key, SHA-256 `938666a14020aa0d2ea7ac9556a8aa7ca057674e3a87ce7ca92c4650bfa045d6`, not kept in the project |
| Result | `test:acceptance` 8 of 8, twice; 0 errors in the logs of the API and the worker |

For a real release on AWS, also record the version id of `index.html` in the bucket and the id of the snapshot made before it.

## What a platform adds

These parts wait for the choice of a platform ([decision 0009](../decisions/0009-production-topology-open.md)). The AWS version of the guide adds its own checks AWS01 to AWS10.

1. A place for the API and the worker that can reach Oracle over a private network. Files need a disk or store that survives a restart.
2. A real name and certificate. The web and the API must share one address, because of the cookies.
3. Separate secrets for that environment, in a secret store.
4. An image registry, and builds made by GitHub from one commit.
5. Real e-mail for the sign-in codes.
6. Automatic, encrypted backups in another place, monitoring and an alarm. Practise the restore and the way back there again.
7. An APK that points to the `https://` address.
