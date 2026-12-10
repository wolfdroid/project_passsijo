# Implementation Log: Held revisions, service-switch roles, file cleanup

| | |
| --- | --- |
| Date | 10 December 2026 |
| Branch | `fix/revisions-switches-cleanup`, from main `6d6f876` (PR #21 merged) |
| Scope | The three medium bugs from the fourth check of the code against the developer guide (sections 12.1, 10.4 and 20.2, 15.1) |
| Schema | No change |

---

## 1. What was wrong and what changed

| # | Bug | Fix | Main files |
| --- | --- | --- | --- |
| 1 | **Text the screening held became public through the revision history.** `GET /posts/{id}/revisions` showed every revision to every reader. Example: a post is held for "pasti naik 3x lipat", the author edits it to clean text, and a moderator keeps the clean revision. The post is published, and any reader can then read the held text in the history, although no moderator ever approved it. The same happened to a revision a moderator hid before the post was restored. | A reader who is not the author does not see an earlier revision whose latest decision (by the screening or a moderator) is `HIDE` or `REMOVE`. A later `KEEP` on that revision makes it readable again, and the current revision is always shown. The author still sees every revision. The query takes each revision's latest `KEEP`, `HIDE` or `REMOVE` from `bns_moderation_action`. | `community/community.rules.js` (`revisionIsPublic`), `community.repository.js` (`listRevisions`), `community.service.js` |
| 2 | **The team that runs a service could not pause it.** Only `SECURITY_OPS` and `ADMIN` could switch services. During a stale-feed incident, the `TRADING_OPS` operator who sees it on the status page got 403 when pausing `MARKET_DATA` or `ORDER_SUBMISSION`. Guide 10.4 gives `TRADING_OPS` "simulator operations and related controls" and `AI_OPS` "AI capabilities". | `SECURITY_OPS` and `ADMIN` keep every switch. `TRADING_OPS` may also switch `ORDER_SUBMISSION`, `SIMULATED_TRANSFERS` and `MARKET_DATA`, and `AI_OPS` may switch `AI`. Any other role gets `403 ROLE_REQUIRED`. The route lets any of these roles in, and the handler then checks the role against the service (guide 10.4: coarse check on the route, finer check after). | `ops/serviceControls.service.js` (`switchRoles`, `SWITCH_ROLES`), `ops/serviceControls.routes.js` |
| 3 | **The orphaned-file cleanup stopped working after 500 old files.** Each run listed the first 500 old files in name order, whether a row points to them or not, and had no memory of the previous run. So every run checked the same 500 files. With about 500 trade confirmations (`documents/...`), an orphaned upload (`uploads/...`) was never reached, and nothing warned about it. | Each run goes on after the last file the previous run listed. When a run reaches the end of the folder, the next one starts again from the beginning. The position is compared part by part, in the walk's own order: as plain text `docs-old/x.pdf` sorts before `docs/y.pdf`, but the walk visits the folder `docs` first. The position lives in the worker's memory; after a restart the cleanup simply starts from the beginning again. | `shared/fileStorage.js` (`listFiles` takes `after`, returns `done`), `files/orphanFiles.service.js` |

**Correction to the fourth check's report.** The report said the service-switch roles were "the wrong way round". That was too strong. The repo's reference data describes `SECURITY_OPS` as "Mengelola insiden dan kontrol layanan" (it manages incidents and service controls), and the schema wins over the guide. So `SECURITY_OPS` keeps every switch, and the fix only adds the teams that run the services.

## 2. Tests

- **Unit (+3, 242 in total):**
  - `revisionIsPublic`: a revision whose latest decision is `HIDE` or `REMOVE` is hidden from other readers; `KEEP`, no decision, or being the current revision makes it readable;
  - `listFiles` goes on after a given key, in the walk's order (`docs/...` before `docs-old/...`), and says when it reached the end;
  - with 5 old referenced files and a limit of 3, the second run reaches the orphan and removes it, and the third run starts again from the beginning.
- **API (+1, 96 in total):** `TRADING_OPS` switches the three trading services but gets 403 for `AI`, `COMMUNITY_POSTING` and `UPLOADS`; `AI_OPS` switches `AI` only; `SECURITY_OPS` switches anything; `MODERATOR` gets 403.
- **Oracle (+1):** `community.test.js`, new: a held post is edited clean and the clean revision is kept. A reader then sees only revision 2 and never the held text; the author sees both. Staff see only revision 2 through this route too. After a moderator keeps revision 1, readers see both.
- **Each new check fails without its fix**, checked with the source changes stashed:
  - unit: 3 of the 6 orphan-cleanup tests fail;
  - API: the role test fails (1 failed, 29 passed);
  - Oracle: the reader gets revision 1 too (`community.test.js`: 1 failed, 8 passed); with the fix, 9 of 9 pass.

## 3. Verification

| Check | Result |
| --- | --- |
| `npm run lint` | clean |
| `npm test` | 242 unit, 96 API: pass |
| `npm run check:openapi` | pass |
| `npm run test:integration` (TEST schema) | 118 tests, 13 suites: pass |
| `npm run check:data:test` | no problems |

## 4. Still open from the fourth check

The small bugs, the missing guide items and the doc errors of the fourth check are not part of this slice. The small bugs from the third check (text limits counted in characters, a bad `%` in the URL, and the others) are still open too.
