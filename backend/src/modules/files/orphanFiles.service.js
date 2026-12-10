/**
 * Orphaned-file cleanup (developer guide 15.1, "Cleanup": remove abandoned files through an
 * auditable retention policy; 15.2: compensate orphaned storage objects).
 *
 * An orphan is a file in the private storage that no row points to. It can only come from a
 * crash: the worker stores a PDF and dies before its transaction commits, or the API stores an
 * upload and dies before it inserts the row. (The normal error paths already delete the file.)
 * Such a file is never served, because every download starts from a row, but it takes space.
 *
 * Rules:
 * - Only files not changed for ORPHAN_FILE_GRACE_HOURS (default 24) are looked at, so a file
 *   whose transaction is still running (seconds) is never touched.
 * - A file is kept while any row in bns_stored_file, bns_generated_document, bns_post_attachment
 *   or bns_document_version has its key, whatever that row's status.
 * - Only names this storage makes itself (valid keys) can be removed; anything else in the folder
 *   is counted and left alone. Temporary files have their own cleanup (removeOldTemp).
 * - At most 500 files are looked at per run, so one run stays short. The next run goes on after
 *   the last file this one looked at, and starts again from the beginning once it reaches the
 *   end. (Before, every run looked at the same first 500 old files, so once the storage held more
 *   than 500, orphans further down were never found.)
 * - Every run that removes something logs each key and writes one audit record
 *   (ORPHAN_FILES_REMOVED, no actor = the system) with the count and the first 20 keys.
 */
import { toDbTimestamp } from '../../shared/time.js';

const BATCH = 100; // keys per database lookup (an Oracle IN list allows 1000)
const MAX_FILES_PER_RUN = 500;
const AUDITED_KEYS = 20; // keeps the audit metadata well under its 4000 bytes

/**
 * @param {object} deps
 * @param {object} deps.db
 * @param {ReturnType<import('../../shared/fileStorage.js').createFileStorage>} deps.storage
 * @param {{ findReferencedKeys: Function }} deps.repository  files.repository.js
 * @param {{ addEvent: Function }} deps.auditRepository
 * @param {{ now: () => Date }} deps.clock
 * @param {object} [deps.logger]
 * @param {number} deps.graceHours
 */
export function createOrphanFileService({ db, storage, repository, auditRepository, clock, logger, graceHours }) {
  let cursor = null; // the last key the previous run looked at; null = start from the beginning
  return {
    /**
     * One cleanup run.
     * @returns {Promise<{ checked: number, removed: string[], unknown: number }>}
     */
    async sweep({ limit = MAX_FILES_PER_RUN } = {}) {
      const { keys, unknown, done } = await storage.listFiles({ olderThanMs: graceHours * 3600 * 1000, limit, after: cursor });
      cursor = done ? null : keys.at(-1);
      const removed = [];
      for (let i = 0; i < keys.length; i += BATCH) {
        const batch = keys.slice(i, i + BATCH);
        const referenced = await db.withConnection((connection) => repository.findReferencedKeys(connection, batch));
        for (const key of batch) {
          if (referenced.has(key)) continue;
          await storage.delete(key);
          removed.push(key);
        }
      }
      if (removed.length > 0) {
        logger?.warn({ event: 'orphan_files_removed', count: removed.length, keys: removed });
        const occurredAt = toDbTimestamp(clock.now());
        await db.withTransaction((connection) =>
          auditRepository.addEvent(connection, {
            actorUserId: null,
            action: 'ORPHAN_FILES_REMOVED',
            resourceType: 'file_storage',
            resourceKey: 'orphans',
            correlationId: `orphan-sweep:${occurredAt}`,
            occurredAt,
            metadata: {
              removed: removed.length,
              graceHours,
              keys: removed.slice(0, AUDITED_KEYS),
              moreKeys: Math.max(removed.length - AUDITED_KEYS, 0),
            },
          }),
        );
      }
      return { checked: keys.length, removed, unknown };
    },
  };
}
