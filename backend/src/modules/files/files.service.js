/**
 * Uploads: receive, quarantine, scan, use and clean up (developer guide 15.1; decision D12).
 *
 *   Receive    authenticated route, purpose and type allowed, size limit, hourly limit;
 *              the server makes the storage key
 *   Quarantine the bytes are streamed into the private store while their size and SHA-256 are
 *              counted; the type is checked from the first bytes; the row starts as PENDING
 *   Scan       the worker streams the file to ClamAV and records the scanner version and result
 *   Promote    only CLEAN files can be attached, published, downloaded or (later) indexed
 *   Download   callers recheck their own permission first, then `readClean` checks status and hash
 *   Cleanup    files never attached are deleted after the retention time; the row stays as evidence
 *
 * Other modules (research, community) use `lockForAttach` and `readClean` with their own
 * connection, so the check and their write happen in one transaction.
 */
import { createHash } from 'node:crypto';
import { AppError, conflict, notFound, serviceUnavailable, tooManyRequests } from '../../shared/errors.js';
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import {
  ALLOWED_TYPES,
  EXTENSIONS,
  SCAN_MAX_ATTEMPTS,
  TEMP_MAX_AGE_MS,
  detectType,
  fileView,
  maxBytesFor,
  normalizeType,
  nextScanDelayMs,
  scanDecision,
} from './files.rules.js';

const unsupportedType = (purpose) =>
  new AppError(415, 'UNSUPPORTED_FILE_TYPE', `Allowed types for this upload: ${ALLOWED_TYPES[purpose].join(', ')}.`);
const tooLarge = (maxBytes) => new AppError(413, 'FILE_TOO_LARGE', `The file is larger than ${maxBytes} bytes.`, { maxBytes });

export function createFilesService({ db, repository, communityRepository, storage, scanner = null, serviceControls, config, clock, logger }) {
  const now = () => clock.now();

  return {
    /**
     * Receives one upload. Responds only after the whole body was stored and checked.
     * @param {{ userId: number, purpose: string, contentType: string, contentLength: number | null, body: import('node:stream').Readable }} input
     */
    async receive({ userId, purpose, contentType, contentLength, body }) {
      if (!config.uploads.enabled) throw serviceUnavailable('UPLOADS_DISABLED', 'Uploads are switched off on this server.');
      const declaredType = normalizeType(contentType);
      if (!ALLOWED_TYPES[purpose].includes(declaredType)) throw unsupportedType(purpose);
      const maxBytes = maxBytesFor(declaredType, config.uploads.maxBytes);
      // Refuse early when the client already says the body is too big.
      if (contentLength !== null && contentLength > maxBytes) throw tooLarge(maxBytes);

      await db.withConnection(async (connection) => {
        await serviceControls.assertEnabled(connection, 'UPLOADS');
        const since = toDbTimestamp(addSeconds(now(), -3600));
        const recent = await repository.countUploadsSince(connection, { userId, since });
        if (recent >= config.uploads.perHour) {
          throw tooManyRequests('TOO_MANY_UPLOADS', `At most ${config.uploads.perHour} uploads per hour.`, 3600);
        }
      });

      const storageKey = storage.newKey('uploads', EXTENSIONS[declaredType]);
      let stored;
      try {
        stored = await storage.putStream(storageKey, body, { maxBytes });
      } catch (error) {
        if (error.code === 'FILE_TOO_LARGE') throw tooLarge(maxBytes);
        // The client went away or the stream broke: nothing was stored (putStream cleans up).
        logger?.warn({ event: 'upload_receive_failed', code: error.code ?? 'error' });
        throw new AppError(400, 'UPLOAD_INCOMPLETE', 'The file did not arrive completely. Please try again.');
      }

      const detectedType = detectType(stored.head);
      const problem =
        stored.size === 0
          ? new AppError(400, 'EMPTY_FILE', 'The file is empty.')
          : detectedType !== declaredType
            ? new AppError(415, 'FILE_TYPE_MISMATCH', 'The content of the file does not match its type.', { declaredType, detectedType })
            : null;
      if (problem) {
        await storage.delete(storageKey);
        throw problem;
      }

      try {
        return await db.withTransaction(async (connection) => {
          const fileId = await repository.insertFile(connection, {
            purpose,
            userId,
            storageKey,
            declaredType: String(contentType ?? ''),
            detectedType,
            sizeBytes: stored.size,
            sha256: stored.sha256,
            createdAt: toDbTimestamp(now()),
          });
          return fileView(await repository.findFile(connection, fileId));
        });
      } catch (error) {
        await storage.delete(storageKey); // no row, so the file would never be found again
        throw error;
      }
    },

    /** One of my uploads (status of its scan). Another user's file is "not found". */
    async getMine({ userId, fileId }) {
      const file = await db.withConnection((connection) => repository.findFile(connection, fileId));
      if (!file || file.uploadedByUserId !== userId) throw notFound('FILE_NOT_FOUND', 'File not found.');
      return fileView(file);
    },

    /**
     * Locks one of my uploads so it can be attached in the caller's transaction.
     * PENDING and CLEAN files can be attached (a PENDING one is shown once it is CLEAN);
     * BLOCKED, FAILED and deleted files cannot.
     * @returns {Promise<object>} the file row
     */
    async lockForAttach(connection, { userId, fileId, purpose }) {
      const file = await repository.lockFile(connection, fileId);
      if (!file || file.uploadedByUserId !== userId) throw notFound('FILE_NOT_FOUND', `File ${fileId} not found.`);
      if (file.purpose !== purpose) throw conflict('FILE_WRONG_PURPOSE', `File ${fileId} was uploaded for something else.`, { purpose: file.purpose });
      if (file.purgedAt || file.status === 'BLOCKED' || file.status === 'FAILED') {
        throw conflict('FILE_NOT_USABLE', `File ${fileId} cannot be used.`, { fileId, status: file.status });
      }
      return file;
    },

    /** Where the file is used already: { versions, postId }. */
    usage(connection, fileId) {
      return repository.usage(connection, fileId);
    },

    /**
     * Reads a CLEAN file for a download, after the caller checked its own permission.
     * The content must still match the saved SHA-256.
     * @returns {Promise<{ content: Buffer, sha256: string, type: string }>}
     */
    async readClean(connection, fileId) {
      const file = await repository.findFile(connection, fileId);
      if (!file || file.status !== 'CLEAN' || file.purgedAt) {
        throw conflict('FILE_NOT_AVAILABLE', 'This file is not available.', { status: file?.purgedAt ? 'DELETED' : (file?.status ?? null) });
      }
      let content;
      try {
        content = await storage.read(file.storageKey);
      } catch (error) {
        logger?.error({ event: 'stored_file_missing', fileId, code: error.code });
        throw serviceUnavailable('FILE_UNAVAILABLE', 'The file cannot be read right now.');
      }
      if (createHash('sha256').update(content).digest('hex') !== file.sha256) {
        logger?.error({ event: 'stored_file_damaged', fileId });
        throw serviceUnavailable('FILE_UNAVAILABLE', 'The file cannot be read right now.');
      }
      return { content, sha256: file.sha256, type: file.detectedType };
    },

    /**
     * Scans the next due file (worker). Returns null when nothing is due.
     * The claim and the result are two short transactions; the scan itself runs between them,
     * so no database lock is held while ClamAV reads the file.
     */
    async scanNext() {
      if (!scanner) return null;
      const startedAt = now();
      const leaseUntil = toDbTimestamp(new Date(startedAt.getTime() + config.scanner.timeoutMs + 60_000));
      const file = await db.withTransaction((connection) =>
        repository.claimNextScan(connection, { now: toDbTimestamp(startedAt), leaseUntil, maxAttempts: SCAN_MAX_ATTEMPTS }),
      );
      if (!file) return null;
      const attemptNo = file.scanAttempts;

      let result = null;
      let errorCode = null;
      let scannerName = null;
      if (file.attemptsUsedUp) {
        // Every attempt was interrupted (the worker stopped mid-scan): give up, the file stays quarantined.
        errorCode = 'SCAN_INTERRUPTED';
      } else {
        try {
          scannerName = await scanner.version();
          result = await scanner.scan(await storage.openReadStream(file.storageKey));
        } catch (error) {
          errorCode = error.code ?? 'SCANNER_ERROR';
        }
      }
      const decision = scanDecision({ result, errorCode, attemptNo });
      const finishedAt = now();

      // A threat is deleted from storage before the row says BLOCKED.
      if (decision.status === 'BLOCKED') await storage.delete(file.storageKey);

      const changed = await db.withTransaction(async (connection) => {
        const recorded = await repository.recordScan(connection, {
          fileId: file.fileId,
          attemptNo,
          status: decision.status,
          scanner: scannerName ? scannerName.slice(0, 120) : null,
          scanResult: decision.scanResult,
          scannedAt: toDbTimestamp(finishedAt),
          nextScanAt: decision.retry ? toDbTimestamp(new Date(finishedAt.getTime() + nextScanDelayMs(attemptNo))) : null,
          purgedAt: decision.status === 'BLOCKED' ? toDbTimestamp(finishedAt) : null,
          purgeReason: decision.status === 'BLOCKED' ? 'BLOCKED' : null,
        });
        if (recorded) await communityRepository.syncAttachmentScan(connection, { fileId: file.fileId, status: decision.status });
        return recorded;
      });

      const event = { CLEAN: 'file_clean', BLOCKED: 'file_blocked', FAILED: 'file_scan_failed', PENDING: 'file_scan_retry' }[decision.status];
      (decision.status === 'CLEAN' ? logger?.info : logger?.warn)?.call(logger, {
        event,
        fileId: file.fileId,
        attemptNo,
        result: decision.scanResult,
        stale: !changed,
      });
      return { fileId: file.fileId, status: decision.status, attemptNo, recorded: changed };
    },

    /**
     * Deletes files never attached within the retention time, and temporary files left by a crash.
     * The rows stay (purged_at, purge_reason ABANDONED) as evidence.
     */
    async cleanup({ limit = 20 } = {}) {
      const before = toDbTimestamp(addSeconds(now(), -config.uploads.retentionHours * 3600));
      const purgedAt = toDbTimestamp(now());
      const purged = await db.withTransaction(async (connection) => {
        const files = await repository.lockAbandoned(connection, { before, limit });
        for (const file of files) {
          await storage.delete(file.storageKey);
          await repository.markPurged(connection, { fileId: file.fileId, purgedAt, reason: 'ABANDONED' });
        }
        return files.map((file) => file.fileId);
      });
      const tempRemoved = await storage.removeOldTemp(TEMP_MAX_AGE_MS);
      if (purged.length || tempRemoved) logger?.info({ event: 'upload_cleanup', purged: purged.length, tempRemoved });
      return { purged, tempRemoved };
    },
  };
}
