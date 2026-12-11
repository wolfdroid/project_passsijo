/**
 * Writes events to the transactional outbox (BNS_OUTBOX_EVENT).
 *
 * An event is inserted in the SAME transaction as the business change it describes, so it can
 * never be lost or sent for a change that was rolled back. The background worker (slice B2)
 * picks events up later, for example to send notifications. `dedupeKey` is unique, so the same
 * event cannot be queued twice.
 */
import { returningId } from '../../db/oracle.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const EVENT_COLUMNS = `outbox_event_id, aggregate_type, aggregate_key, event_type, dedupe_key, status, attempt_count,
  last_error_code, ${tsText('last_attempt_at')} AS last_attempt_at, ${tsText('available_at')} AS available_at,
  ${tsText('created_at')} AS created_at`;

function toEventSummary(row) {
  return {
    outboxEventId: toId(row.OUTBOX_EVENT_ID),
    aggregateType: row.AGGREGATE_TYPE,
    aggregateKey: row.AGGREGATE_KEY,
    eventType: row.EVENT_TYPE,
    dedupeKey: row.DEDUPE_KEY,
    status: row.STATUS,
    attemptCount: toCount(row.ATTEMPT_COUNT),
    lastErrorCode: row.LAST_ERROR_CODE,
    lastAttemptAt: row.LAST_ATTEMPT_AT,
    availableAt: row.AVAILABLE_AT,
    createdAt: row.CREATED_AT,
  };
}

export const outboxRepository = {
  /**
   * Claims up to `limit` events that are due, for one worker. Due means: PENDING or RETRY whose
   * available_at has passed, or PROCESSING whose lease ran out (its worker probably died).
   *
   * SKIP LOCKED lets several workers claim at the same time without waiting for each other or
   * taking the same event. Each claim raises claim_version; the worker must quote it when it
   * finishes ("fencing"), so a worker whose lease ran out cannot overwrite a newer claim.
   * Call inside a short transaction and commit right away.
   */
  async claimDue(connection, { workerId, now, leaseUntil, limit, maxAttempts }) {
    const due = await connection.execute(
      `SELECT outbox_event_id
         FROM bns_outbox_event
        WHERE ((status IN ('PENDING', 'RETRY') AND available_at <= ${tsParam('now')})
               OR (status = 'PROCESSING' AND lease_expires_at < ${tsParam('now')} AND attempt_count < :maxAttempts))
        ORDER BY available_at, outbox_event_id
          FOR UPDATE SKIP LOCKED`,
      { now, maxAttempts },
      // Oldest first. With SKIP LOCKED a row is locked when it is fetched, so fetching only
      // `limit` rows locks only those (ROWNUM would cut before the ORDER BY).
      { maxRows: limit, prefetchRows: limit, fetchArraySize: limit },
    );
    const claimed = [];
    for (const row of due.rows) {
      const id = toId(row.OUTBOX_EVENT_ID);
      await connection.execute(
        `UPDATE bns_outbox_event
            SET status = 'PROCESSING', claimed_by = :workerId, lease_expires_at = ${tsParam('leaseUntil')},
                claim_version = claim_version + 1, attempt_count = attempt_count + 1, last_attempt_at = ${tsParam('now')}
          WHERE outbox_event_id = :id`,
        { id, workerId, leaseUntil, now },
      );
      const event = await connection.execute(
        `SELECT outbox_event_id, aggregate_type, aggregate_key, event_type, dedupe_key, payload, claim_version, attempt_count
           FROM bns_outbox_event WHERE outbox_event_id = :id`,
        { id },
      );
      const e = event.rows[0];
      claimed.push({
        outboxEventId: id,
        aggregateType: e.AGGREGATE_TYPE,
        aggregateKey: e.AGGREGATE_KEY,
        eventType: e.EVENT_TYPE,
        // Stable for the life of the event: handlers pass it on as their idempotency key.
        dedupeKey: e.DEDUPE_KEY,
        payload: JSON.parse(e.PAYLOAD),
        claimVersion: toCount(e.CLAIM_VERSION),
        attemptCount: toCount(e.ATTEMPT_COUNT),
      });
    }
    return claimed;
  },

  /**
   * Gives up on events whose worker stopped during their LAST allowed attempt: PROCESSING, lease
   * expired, attempt_count already at `maxAttempts`. Such an event most likely crashes the worker
   * itself (a "poison" event), so claiming it again would never end. It becomes DEAD with error
   * LEASE_EXPIRED and a new claim_version (the lost worker is fenced out); an operator can replay
   * it. Call in the claim transaction, before claimDue. Returns the ids, at most `limit`.
   */
  async markAbandonedClaimsDead(connection, { now, maxAttempts, limit }) {
    const result = await connection.execute(
      `UPDATE bns_outbox_event
          SET status = 'DEAD', claimed_by = NULL, lease_expires_at = NULL, claim_version = claim_version + 1,
              last_error_code = 'LEASE_EXPIRED'
        WHERE status = 'PROCESSING' AND lease_expires_at < ${tsParam('now')} AND attempt_count >= :maxAttempts
          AND ROWNUM <= :limit
       RETURNING outbox_event_id INTO :ids`,
      { now, maxAttempts, limit, ids: returningId() },
    );
    return (result.outBinds.ids ?? []).map(toId);
  },

  /**
   * Renews the lease of one claimed event right before its handler runs, so the events late in a
   * batch do not run on a lease that started when the whole batch was claimed. Returns false when
   * the claim is no longer ours (fenced out): then the event must not be handled.
   */
  async renewLease(connection, { outboxEventId, claimVersion, leaseUntil }) {
    const result = await connection.execute(
      `UPDATE bns_outbox_event SET lease_expires_at = ${tsParam('leaseUntil')}
        WHERE outbox_event_id = :outboxEventId AND claim_version = :claimVersion AND status = 'PROCESSING'`,
      { outboxEventId, claimVersion, leaseUntil },
    );
    return result.rowsAffected === 1;
  },

  /** Marks a claimed event done. Returns false when the claim is no longer ours (fenced out). */
  async markPublished(connection, { outboxEventId, claimVersion, now }) {
    const result = await connection.execute(
      `UPDATE bns_outbox_event
          SET status = 'PUBLISHED', published_at = ${tsParam('now')}, claimed_by = NULL, lease_expires_at = NULL, last_error_code = NULL
        WHERE outbox_event_id = :outboxEventId AND claim_version = :claimVersion AND status = 'PROCESSING'`,
      { outboxEventId, claimVersion, now },
    );
    return result.rowsAffected === 1;
  },

  /**
   * Records a failure: RETRY at `retryAt`, or DEAD when out of attempts (an operator must look).
   * Returns false when the claim is no longer ours.
   */
  async markFailed(connection, { outboxEventId, claimVersion, dead, retryAt, errorCode }) {
    const result = await connection.execute(
      `UPDATE bns_outbox_event
          SET status = :status, available_at = ${tsParam('retryAt')}, claimed_by = NULL, lease_expires_at = NULL,
              last_error_code = :errorCode
        WHERE outbox_event_id = :outboxEventId AND claim_version = :claimVersion AND status = 'PROCESSING'`,
      { outboxEventId, claimVersion, status: dead ? 'DEAD' : 'RETRY', retryAt, errorCode: String(errorCode).slice(0, 40) },
    );
    return result.rowsAffected === 1;
  },

  /** DEAD events, newest first, for the operator page. */
  async listDead(connection, { offset, limit }) {
    const total = await connection.execute(`SELECT COUNT(*) AS n FROM bns_outbox_event WHERE status = 'DEAD'`);
    const rows = await connection.execute(
      `SELECT ${EVENT_COLUMNS} FROM bns_outbox_event WHERE status = 'DEAD'
        ORDER BY outbox_event_id DESC OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { offset, limit },
    );
    return { total: toCount(total.rows[0].N), data: rows.rows.map(toEventSummary) };
  },

  /** Locks one event (FOR UPDATE) and returns its summary, or null. */
  async lockEvent(connection, outboxEventId) {
    const result = await connection.execute(
      `SELECT ${EVENT_COLUMNS} FROM bns_outbox_event WHERE outbox_event_id = :outboxEventId FOR UPDATE`,
      { outboxEventId },
    );
    return result.rows[0] ? toEventSummary(result.rows[0]) : null;
  },

  /**
   * Puts a DEAD event back in the queue with the SAME id, dedupe key and payload (its business
   * identity), a fresh attempt budget and a new claim_version. The last error code stays until the
   * next attempt. Returns false when the event is not DEAD (any more).
   */
  async requeueDead(connection, { outboxEventId, now }) {
    const result = await connection.execute(
      `UPDATE bns_outbox_event
          SET status = 'RETRY', available_at = ${tsParam('now')}, attempt_count = 0, claim_version = claim_version + 1
        WHERE outbox_event_id = :outboxEventId AND status = 'DEAD'`,
      { outboxEventId, now },
    );
    return result.rowsAffected === 1;
  },

  async addEvent(connection, { aggregateType, aggregateKey, eventType, dedupeKey, payload, availableAt }) {
    await connection.execute(
      `INSERT INTO bns_outbox_event (aggregate_type, aggregate_key, event_type, dedupe_key, payload, available_at, attempt_count, status)
       VALUES (:aggregateType, :aggregateKey, :eventType, :dedupeKey, :payload, ${tsParam('availableAt')}, 0, 'PENDING')`,
      {
        aggregateType,
        aggregateKey: String(aggregateKey),
        eventType,
        dedupeKey,
        payload: JSON.stringify({ ...payload, sim: true }),
        availableAt,
      },
    );
  },
};
