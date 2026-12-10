# 0006. Remove files that no row points to

- **Status:** Accepted, 7 December 2026
- **Related:** D12, developer guide 15.1 and 15.2
- **Owner:** Backend

## Context

A file is written to storage first, and its row is saved in the same database transaction afterwards. If the process dies between the two, the file stays on disk with no row. Such a file is never served, but it was never deleted either.

## Decision

A worker job, `orphan_files`:

1. Runs at once when the worker starts, then every `ORPHAN_SWEEP_EVERY_MINUTES` (default 360). Set `0` to turn it off.
2. Lists stored files older than `ORPHAN_FILE_GRACE_HOURS` (default 24), at most 500 per run. It skips the `.tmp` folder and leaves alone any name the storage never makes (it only counts them). The next run goes on after the last file this run listed, and starts again from the beginning when it reaches the end. (Added 10 December 2026: before that, every run listed the same first 500 old files, so once the storage held more than 500, orphans further down were never found.)
3. Looks the keys up, 100 at a time, in the four tables that hold storage keys: `bns_stored_file`, `bns_generated_document`, `bns_post_attachment` and `bns_document_version`.
4. Deletes the files no row points to, logs a warning with their keys, and writes one `ORPHAN_FILES_REMOVED` audit record (count, grace time, up to 20 keys).

**Why a grace time:** a young file may belong to a transaction that is still running. Only files older than any transaction can be are checked.

## Consequences

- An orphan is removed 24 hours after the crash at the earliest.
- If a new table starts holding storage keys, it must be added to `filesRepository.findReferencedKeys`; otherwise its files would be deleted.
- Storage is still the local disk of one machine. Several machines need shared storage (see [0009](0009-production-topology-open.md)).

## Evidence

- `backend/test/unit/orphanFiles.test.js` (listing, sweep, audit record, schedule)
- `backend/test/integration/documents.test.js`, test "a PDF left by a crash (no row) is removed after the grace time; files with a row stay" (Oracle)
