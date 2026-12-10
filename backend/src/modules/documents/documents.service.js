/**
 * Generated documents: trade confirmations and monthly statements (developer guide 15.2, DOC-01).
 *
 * Life of a document:
 *   1. A request adds a PENDING row and a REQUESTED event. Confirmations are requested by the worker
 *      when an order ends with fills (outbox events order.filled / canceled / expired / reconciled);
 *      statements are requested by the customer (POST /accounts/{id}/statements).
 *      The unique keys on (order, version) and (run, period, version) make a repeated request
 *      harmless: it finds the existing document instead of adding a second one.
 *   2. The worker job `document_generation` works in three steps, so no row lock or connection is
 *      held while a PDF is made:
 *      a. claim: lock one due PENDING row (SKIP LOCKED) and commit a STARTED event for a new attempt.
 *         Other workers skip a document claimed in the last CLAIM_SECONDS;
 *      b. read the data up to the row's cutoff, render the PDF and store the file;
 *      c. finish, fenced: mark the row GENERATED with the file's key and SHA-256 only while it is
 *         PENDING and this is still its newest attempt, add SUCCEEDED and a `document.ready`
 *         outbox event (which becomes a DOCUMENT_READY notification), in one transaction.
 *   3. If anything fails, the stored file is deleted again and a FAILED event is written. The row
 *      stays PENDING and is tried again after 1, 2, 4 … minutes; after MAX_GENERATION_ATTEMPTS it
 *      becomes FAILED. A partial PDF is never marked GENERATED. When the finish's commit outcome
 *      is unknown, the row is read again first: a file the row already points to is kept.
 *
 * Downloads check ownership first, then that the file still matches its saved SHA-256.
 * If the process dies after storing the file but before the finish, that file has no row; the
 * `orphan_files` job removes it later.
 */
import { createHash } from 'node:crypto';
import { conflict, notFound, serviceUnavailable } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { toDbTimestamp } from '../../shared/time.js';
import { renderConfirmation, renderStatement } from './documents.render.js';
import {
  DOCUMENT_TEMPLATE_VERSION,
  downloadFileName,
  MAX_GENERATION_ATTEMPTS,
  CLAIM_SECONDS,
  monthOf,
  needsConfirmation,
  statementPeriod,
} from './documents.rules.js';

/** The document as the API shows it. The storage key and owner id stay inside the server. */
export function publicDocument(d) {
  return {
    documentId: d.documentId,
    accountId: d.accountId,
    paperRunId: d.paperRunId,
    documentType: d.documentType,
    orderId: d.orderId,
    period: d.periodStart ? { month: monthOf(d.periodStart), start: d.periodStart, end: d.periodEnd } : null,
    versionNo: d.versionNo,
    templateVersion: d.templateVersion,
    dataCutoffAt: d.dataCutoffAt,
    status: d.status,
    sha256: d.status === 'GENERATED' ? d.sha256 : null,
    isSimulated: true,
    createdAt: d.createdAt,
    generatedAt: d.generatedAt,
    downloadPath: d.status === 'GENERATED' ? `/api/v1/documents/${d.documentId}/download` : null,
  };
}

/**
 * @param {object} deps
 * @param {object} deps.db
 * @param {object} deps.repository        documents.repository.js
 * @param {object} deps.outboxRepository  for the document.ready event
 * @param {object} deps.storage           shared/fileStorage.js
 * @param {object} deps.clock
 * @param {object} [deps.logger]
 */
export function createDocumentsService({ db, repository, outboxRepository, storage, clock, logger }) {
  /** Reads the data of one document and renders its PDF. */
  async function render(connection, document) {
    const holder = await repository.findHolder(connection, document.accountId);
    const common = { ...holder, versionNo: document.versionNo, templateVersion: document.templateVersion, cutoffAt: document.dataCutoffAt };
    if (document.documentType === 'TRADE_CONFIRMATION') {
      const data = await repository.confirmationData(connection, { orderId: document.orderId, cutoffAt: document.dataCutoffAt });
      return renderConfirmation({ ...data, ...common });
    }
    const period = statementPeriod(monthOf(document.periodStart));
    const data = await repository.statementData(connection, {
      paperRunId: document.paperRunId,
      startsAt: toDbTimestamp(period.startsAt),
      cutoffAt: document.dataCutoffAt,
    });
    return renderStatement({ ...data, ...common, accountId: document.accountId, paperRunId: document.paperRunId, period });
  }

  /** Writes the failed attempt (STARTED + FAILED) and gives up after the last allowed attempt. */
  /** The storage key the row points to now (after a commit whose outcome was unknown). */
  const storedKeyOf = (documentId) => db.withConnection(async (connection) => (await repository.findDocument(connection, documentId))?.storageKey ?? null);

  async function recordFailure(document, attemptNo, error, { started = false } = {}) {
    const at = toDbTimestamp(clock.now());
    const errorCode = String(error.code ?? 'GENERATION_ERROR').slice(0, 40);
    // Keep the message short and free of server paths; it is shown to operators only.
    const errorDetail = String(error.message ?? '').replaceAll(storage.root, '<storage>').slice(0, 300) || null;
    const gaveUp = attemptNo >= MAX_GENERATION_ATTEMPTS;
    await db.withTransaction(async (connection) => {
      // The claim already saved STARTED for this attempt (unless the claim itself failed).
      if (!started) await repository.addEvent(connection, { documentId: document.documentId, attemptNo, eventType: 'STARTED', occurredAt: at });
      await repository.addEvent(connection, { documentId: document.documentId, attemptNo, eventType: 'FAILED', occurredAt: at, errorCode, errorDetail });
      if (gaveUp) await repository.markFailed(connection, document.documentId);
    });
    logger?.error({ event: 'document_generation_failed', documentId: document.documentId, attemptNo, gaveUp, code: errorCode });
    return gaveUp;
  }

  return {
    publicDocument,

    /**
     * Requests the confirmation of an order, if it needs one (outbox handler, at least once).
     * @returns {Promise<{ requested: boolean, documentId?: number, reason?: string }>}
     */
    async requestConfirmation(orderId) {
      return db.withTransaction(async (connection) => {
        const order = await repository.findOrderForConfirmation(connection, orderId);
        if (!order || !needsConfirmation(order)) return { requested: false, reason: 'NOT_APPLICABLE' };
        const existing = await repository.findConfirmation(connection, orderId);
        if (existing) return { requested: false, reason: 'DUPLICATE', documentId: existing.documentId };
        const now = toDbTimestamp(clock.now());
        const documentId = await repository.insertDocument(connection, {
          accountId: order.accountId,
          paperRunId: order.paperRunId,
          documentType: 'TRADE_CONFIRMATION',
          orderId,
          versionNo: 1,
          templateVersion: DOCUMENT_TEMPLATE_VERSION,
          cutoffAt: now,
        });
        if (documentId === null) return { requested: false, reason: 'DUPLICATE' };
        await repository.addEvent(connection, { documentId, attemptNo: 1, eventType: 'REQUESTED', occurredAt: now });
        return { requested: true, documentId };
      });
    },

    /**
     * A customer asks for the statement of one finished month.
     * @returns {Promise<{ created: boolean, document: object }>} created=false when it already existed
     */
    async requestStatement({ userId, accountId, month, paperRunId }) {
      const period = statementPeriod(month);
      const now = clock.now();
      return db.withTransaction(async (connection) => {
        const runs = await repository.findAccountRuns(connection, { accountId, userId });
        if (!runs) throw notFound('ACCOUNT_NOT_FOUND', 'Account not found.');
        const run = paperRunId ? runs.find((r) => r.paperRunId === paperRunId) : runs[0];
        if (!run) throw notFound('RUN_NOT_FOUND', 'This account has no such paper run.');
        if (now < period.cutoffAt) {
          throw conflict('PERIOD_NOT_FINISHED', 'A statement can only be made after the month has ended (Asia/Jakarta).', { availableFrom: period.cutoffAt.toISOString() });
        }
        if (run.startedOn > period.periodEnd || (run.endedOn && run.endedOn < period.periodStart)) {
          throw conflict('PERIOD_OUTSIDE_RUN', 'The paper run was not active in this month.', { runStartedOn: run.startedOn, runEndedOn: run.endedOn });
        }
        const key = { paperRunId: run.paperRunId, periodStart: period.periodStart, periodEnd: period.periodEnd };
        const existing = await repository.findStatement(connection, key);
        if (existing) return { created: false, document: publicDocument(existing) };

        const at = toDbTimestamp(now);
        const documentId = await repository.insertDocument(connection, {
          accountId,
          paperRunId: run.paperRunId,
          documentType: 'MONTHLY_STATEMENT',
          periodStart: period.periodStart,
          periodEnd: period.periodEnd,
          versionNo: 1,
          templateVersion: DOCUMENT_TEMPLATE_VERSION,
          cutoffAt: toDbTimestamp(period.cutoffAt),
        });
        if (documentId === null) {
          // Another request for the same statement won the race.
          return { created: false, document: publicDocument(await repository.findStatement(connection, key)) };
        }
        await repository.addEvent(connection, { documentId, attemptNo: 1, eventType: 'REQUESTED', occurredAt: at });
        return { created: true, document: publicDocument(await repository.findDocument(connection, documentId)) };
      });
    },

    async listDocuments({ userId, accountId, documentType, paperRunId, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const runs = await repository.findAccountRuns(connection, { accountId, userId });
        if (!runs) throw notFound('ACCOUNT_NOT_FOUND', 'Account not found.');
        const filter = { accountId, documentType, paperRunId };
        const total = await repository.countDocuments(connection, filter);
        const rows = await repository.listDocuments(connection, filter, toOffset(page));
        return { data: rows.map(publicDocument), total };
      });
    },

    /** One of my documents. Another customer's document is "not found", never "forbidden". */
    async getDocument({ userId, documentId }) {
      const document = await db.withConnection((connection) => repository.findDocument(connection, documentId));
      if (!document || document.userId !== userId) throw notFound('DOCUMENT_NOT_FOUND', 'Document not found.');
      return publicDocument(document);
    },

    /**
     * The file of one of my documents, checked against its saved SHA-256.
     * @returns {Promise<{ fileName: string, content: Buffer, sha256: string }>}
     */
    async download({ userId, documentId }) {
      const document = await db.withConnection((connection) => repository.findDocument(connection, documentId));
      if (!document || document.userId !== userId) throw notFound('DOCUMENT_NOT_FOUND', 'Document not found.');
      if (document.status !== 'GENERATED') {
        throw conflict('DOCUMENT_NOT_READY', 'This document is not ready yet.', { status: document.status });
      }
      let content;
      try {
        content = await storage.read(document.storageKey);
      } catch (error) {
        logger?.error({ event: 'document_file_missing', documentId, code: error.code });
        throw serviceUnavailable('DOCUMENT_FILE_UNAVAILABLE', 'The document file cannot be read right now.');
      }
      const sha256 = createHash('sha256').update(content).digest('hex');
      if (sha256 !== document.sha256) {
        logger?.error({ event: 'document_file_damaged', documentId });
        throw serviceUnavailable('DOCUMENT_FILE_UNAVAILABLE', 'The document file cannot be read right now.');
      }
      return { fileName: downloadFileName(document), content, sha256 };
    },

    /**
     * Makes the next due PENDING document (worker). Returns null when nothing is due.
     * @returns {Promise<null | { documentId: number, generated: boolean, gaveUp?: boolean }>}
     */
    async generateNext() {
      // 1. Claim: lock the next due PENDING document and save STARTED for a new attempt. Committed
      //    at once, so no row lock or connection is held while the PDF is made. A claimed document
      //    is skipped by other workers for CLAIM_SECONDS (lockNextPending).
      const claim = await db.withTransaction(async (connection) => {
        const now = toDbTimestamp(clock.now());
        const next = await repository.lockNextPending(connection, { now, claimSeconds: CLAIM_SECONDS });
        if (!next) return null;
        const attempt = (await repository.lastAttemptNo(connection, next.documentId)) + 1;
        await repository.addEvent(connection, { documentId: next.documentId, attemptNo: attempt, eventType: 'STARTED', occurredAt: now });
        return { document: next, attemptNo: attempt };
      });
      if (!claim) return null;
      const { document, attemptNo } = claim;

      let storedKey = null;
      try {
        // 2. Make and store the file outside any transaction.
        const pdf = await db.withConnection((connection) => render(connection, document));
        const key = storage.newKey('documents', 'pdf');
        const saved = await storage.put(key, pdf);
        storedKey = key;

        // 3. Finish, fenced: only while the document is PENDING and this is still its newest attempt.
        return await db.withTransaction(async (connection) => {
          const now = toDbTimestamp(clock.now());
          if (!(await repository.markGenerated(connection, { documentId: document.documentId, storageKey: key, sha256: saved.sha256, attemptNo }))) {
            throw Object.assign(new Error('Document is no longer PENDING for this attempt'), { code: 'DOCUMENT_NOT_PENDING' });
          }
          await repository.addEvent(connection, { documentId: document.documentId, attemptNo, eventType: 'SUCCEEDED', occurredAt: now });
          await outboxRepository.addEvent(connection, {
            aggregateType: 'generated_document',
            aggregateKey: document.documentId,
            eventType: 'document.ready',
            dedupeKey: `document.ready:${document.documentId}`,
            payload: { documentId: document.documentId, accountId: document.accountId, documentType: document.documentType },
            availableAt: now,
          });
          logger?.info({ event: 'document_generated', documentId: document.documentId, documentType: document.documentType, bytes: saved.size });
          return { documentId: document.documentId, generated: true };
        });
      } catch (error) {
        // The finish did not happen: remove the stored file, so no file is left without a row.
        // When the commit's outcome is unknown, look first: if the row already points to this
        // file, the commit went through and the file must stay.
        if (storedKey) {
          const kept = error.code === 'OUTCOME_UNCONFIRMED' && (await storedKeyOf(document.documentId).catch(() => storedKey)) === storedKey;
          if (kept) return { documentId: document.documentId, generated: true };
          await storage.delete(storedKey).catch(() => {});
        }
        if (error.code === 'DOCUMENT_NOT_PENDING') return { documentId: document.documentId, generated: false, gaveUp: false };
        const gaveUp = await recordFailure(document, attemptNo, error, { started: true });
        return { documentId: document.documentId, generated: false, gaveUp };
      }
    },
  };
}
