/**
 * SQL for uploaded files (bns_stored_file) and the attachment rows that mirror their scan state.
 *
 * Timestamps are passed as UTC ISO text (see shared/time.js). Every method takes the caller's
 * connection, so it joins the caller's transaction.
 */
import { returningId } from '../../db/oracle.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const FILE_COLUMNS = `stored_file_id, purpose, uploaded_by_user_id, storage_key, declared_type, detected_type, size_bytes, sha256,
  status, scan_attempts, ${tsText('next_scan_at')} AS next_scan_at, scanner, scan_result, ${tsText('scanned_at')} AS scanned_at,
  ${tsText('purged_at')} AS purged_at, purge_reason, ${tsText('created_at')} AS created_at`;

function toFile(row) {
  return {
    fileId: toId(row.STORED_FILE_ID),
    purpose: row.PURPOSE,
    uploadedByUserId: toId(row.UPLOADED_BY_USER_ID),
    storageKey: row.STORAGE_KEY,
    declaredType: row.DECLARED_TYPE,
    detectedType: row.DETECTED_TYPE,
    sizeBytes: toCount(row.SIZE_BYTES),
    sha256: row.SHA256,
    status: row.STATUS,
    scanAttempts: toCount(row.SCAN_ATTEMPTS),
    nextScanAt: row.NEXT_SCAN_AT,
    scanner: row.SCANNER,
    scanResult: row.SCAN_RESULT,
    scannedAt: row.SCANNED_AT,
    purgedAt: row.PURGED_AT,
    purgeReason: row.PURGE_REASON,
    createdAt: row.CREATED_AT,
  };
}

export const filesRepository = {
  async insertFile(connection, { purpose, userId, storageKey, declaredType, detectedType, sizeBytes, sha256, createdAt }) {
    const result = await connection.execute(
      `INSERT INTO bns_stored_file (purpose, uploaded_by_user_id, storage_key, declared_type, detected_type, size_bytes, sha256, status,
                                    scan_attempts, next_scan_at, created_at)
       VALUES (:purpose, :userId, :storageKey, :declaredType, :detectedType, :sizeBytes, :sha256, 'PENDING',
               0, ${tsParam('createdAt')}, ${tsParam('createdAt')})
       RETURNING stored_file_id INTO :id`,
      { purpose, userId, storageKey, declaredType: declaredType.slice(0, 120), detectedType, sizeBytes, sha256, createdAt, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async findFile(connection, fileId) {
    const result = await connection.execute(`SELECT ${FILE_COLUMNS} FROM bns_stored_file WHERE stored_file_id = :fileId`, { fileId });
    return result.rows[0] ? toFile(result.rows[0]) : null;
  },

  /** Locks the row (FOR UPDATE) and returns it, or null. */
  async lockFile(connection, fileId) {
    const result = await connection.execute(`SELECT ${FILE_COLUMNS} FROM bns_stored_file WHERE stored_file_id = :fileId FOR UPDATE`, { fileId });
    return result.rows[0] ? toFile(result.rows[0]) : null;
  },

  /** Uploads of a user since a moment (for the hourly limit). */
  async countUploadsSince(connection, { userId, since }) {
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_stored_file WHERE uploaded_by_user_id = :userId AND created_at >= ${tsParam('since')}`,
      { userId, since },
    );
    return toCount(result.rows[0].N);
  },

  /**
   * Claims the next file that is due for a scan: PENDING, still stored, next_scan_at reached.
   * The claim counts the attempt and moves next_scan_at past the scan's time limit, so another
   * worker does not take the same file while it is being scanned. Returns the claimed file or null.
   *
   * A file that already used all `maxAttempts` (the last attempt never reported back, because the
   * worker stopped mid-scan) is returned with `attemptsUsedUp: true` and NO extra attempt is
   * counted, so the caller can mark it FAILED. This keeps scan_attempts inside its 0-10 check;
   * without it, a file interrupted again and again would make every claim fail.
   */
  async claimNextScan(connection, { now, leaseUntil, maxAttempts }) {
    const result = await connection.execute(
      `SELECT stored_file_id, scan_attempts FROM bns_stored_file
        WHERE status = 'PENDING' AND purged_at IS NULL AND (next_scan_at IS NULL OR next_scan_at <= ${tsParam('now')})
          AND ROWNUM <= 5
          FOR UPDATE SKIP LOCKED`,
      { now },
    );
    if (result.rows.length === 0) return null;
    const fileId = toId(result.rows[0].STORED_FILE_ID);
    if (toCount(result.rows[0].SCAN_ATTEMPTS) >= maxAttempts) {
      return { ...(await this.findFile(connection, fileId)), attemptsUsedUp: true };
    }
    await connection.execute(
      `UPDATE bns_stored_file SET scan_attempts = scan_attempts + 1, next_scan_at = ${tsParam('leaseUntil')} WHERE stored_file_id = :fileId`,
      { fileId, leaseUntil },
    );
    return this.findFile(connection, fileId);
  },

  /**
   * Records a scan outcome, but only if the file is still PENDING with the same attempt number
   * (a slower, older attempt cannot overwrite a newer one). Returns true when the row changed.
   */
  async recordScan(connection, { fileId, attemptNo, status, scanner, scanResult, scannedAt, nextScanAt = null, purgedAt = null, purgeReason = null }) {
    const result = await connection.execute(
      `UPDATE bns_stored_file
          SET status = :status, scanner = :scanner, scan_result = :scanResult,
              scanned_at = CASE WHEN :status IN ('CLEAN', 'BLOCKED') THEN ${tsParam('scannedAt')} ELSE scanned_at END,
              next_scan_at = ${tsParam('nextScanAt')}, purged_at = ${tsParam('purgedAt')}, purge_reason = :purgeReason
        WHERE stored_file_id = :fileId AND status = 'PENDING' AND scan_attempts = :attemptNo`,
      { fileId, attemptNo, status, scanner, scanResult, scannedAt, nextScanAt, purgedAt, purgeReason },
    );
    return result.rowsAffected === 1;
  },

  /**
   * Files that were never attached to a research version or a post within the retention time.
   * Locks them (SKIP LOCKED), at most `limit`.
   */
  async lockAbandoned(connection, { before, limit }) {
    const result = await connection.execute(
      `SELECT ${FILE_COLUMNS} FROM bns_stored_file f
        WHERE f.purged_at IS NULL AND f.created_at < ${tsParam('before')}
          AND NOT EXISTS (SELECT 1 FROM bns_document_version v WHERE v.stored_file_id = f.stored_file_id)
          AND NOT EXISTS (SELECT 1 FROM bns_post_attachment a WHERE a.stored_file_id = f.stored_file_id)
          AND ROWNUM <= :limit
          FOR UPDATE SKIP LOCKED`,
      { before, limit },
    );
    return result.rows.map(toFile);
  },

  async markPurged(connection, { fileId, purgedAt, reason }) {
    await connection.execute(
      `UPDATE bns_stored_file SET purged_at = ${tsParam('purgedAt')}, purge_reason = :reason WHERE stored_file_id = :fileId AND purged_at IS NULL`,
      { fileId, purgedAt, reason },
    );
  },

  /** Is the file already used by a research version or a post (other than the given post)? */
  /**
   * Of the given storage keys (at most 100), the ones a row still points to, in any of the four
   * tables that hold files, whatever the row's status. Used by the orphaned-file cleanup.
   * @returns {Promise<Set<string>>}
   */
  async findReferencedKeys(connection, keys) {
    if (keys.length === 0) return new Set();
    if (keys.length > 100) throw new Error('findReferencedKeys takes at most 100 keys');
    const binds = Object.fromEntries(keys.map((key, i) => [`k${i}`, key]));
    const list = keys.map((_, i) => `:k${i}`).join(', ');
    const result = await connection.execute(
      `SELECT storage_key FROM bns_stored_file WHERE storage_key IN (${list})
       UNION SELECT storage_key FROM bns_generated_document WHERE storage_key IN (${list})
       UNION SELECT storage_key FROM bns_post_attachment WHERE storage_key IN (${list})
       UNION SELECT storage_key FROM bns_document_version WHERE storage_key IN (${list})`,
      binds,
    );
    return new Set(result.rows.map((row) => row.STORAGE_KEY));
  },

  async usage(connection, fileId) {
    const result = await connection.execute(
      `SELECT (SELECT COUNT(*) FROM bns_document_version WHERE stored_file_id = :fileId) AS versions,
              (SELECT MIN(r.post_id) FROM bns_post_attachment a JOIN bns_post_revision r ON r.post_revision_id = a.post_revision_id
                WHERE a.stored_file_id = :fileId) AS post_id
         FROM dual`,
      { fileId },
    );
    const row = result.rows[0];
    return { versions: toCount(row.VERSIONS), postId: row.POST_ID === null ? null : toId(row.POST_ID) };
  },
};
