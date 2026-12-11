/**
 * SQL for the operations status page (developer guide 20.1). Read-only counts, no customer data.
 */
import { toCount } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

export const opsStatusRepository = {
  /**
   * Backlogs that need attention, measured at :now.
   * - outbox: events waiting to be sent (PENDING or RETRY and due), their oldest due time,
   *   events whose claim lease ran out, and DEAD events;
   * - settlements still PENDING after their due time;
   * - orders in UNKNOWN, and since when the oldest one is unknown;
   * - the newest quote of the market dataset.
   */
  async readBacklogs(connection, { datasetId, now }) {
    const result = await connection.execute(
      `SELECT
         (SELECT COUNT(*) FROM bns_outbox_event WHERE status IN ('PENDING', 'RETRY') AND available_at <= ${tsParam('now')}) AS outbox_due,
         (SELECT ${tsText('MIN(available_at)')} FROM bns_outbox_event WHERE status IN ('PENDING', 'RETRY') AND available_at <= ${tsParam('now')}) AS outbox_oldest_due,
         (SELECT COUNT(*) FROM bns_outbox_event WHERE status = 'PROCESSING' AND lease_expires_at < ${tsParam('now')}) AS outbox_expired_claims,
         (SELECT COUNT(*) FROM bns_outbox_event WHERE status = 'DEAD') AS outbox_dead,
         (SELECT COUNT(*) FROM bns_trade_settlement WHERE status = 'PENDING' AND due_at <= ${tsParam('now')}) AS settlements_overdue,
         (SELECT ${tsText('MIN(due_at)')} FROM bns_trade_settlement WHERE status = 'PENDING' AND due_at <= ${tsParam('now')}) AS settlements_oldest_due,
         (SELECT COUNT(*) FROM bns_trade_order WHERE status = 'UNKNOWN') AS unknown_orders,
         (SELECT ${tsText('MIN(uncertain_since)')} FROM bns_trade_order WHERE status = 'UNKNOWN') AS unknown_oldest_since,
         (SELECT ${tsText('MAX(observed_at)')} FROM bns_market_quote WHERE dataset_id = :datasetId) AS newest_quote_at,
         (SELECT COUNT(*) FROM bns_generated_document WHERE status = 'PENDING') AS documents_pending,
         (SELECT ${tsText('MIN(created_at)')} FROM bns_generated_document WHERE status = 'PENDING') AS documents_oldest,
         (SELECT COUNT(*) FROM bns_generated_document WHERE status = 'FAILED') AS documents_failed,
         (SELECT COUNT(*) FROM bns_notification_delivery WHERE channel = 'EMAIL' AND status = 'QUEUED') AS email_queued,
         (SELECT ${tsText('MIN(created_at)')} FROM bns_notification_delivery WHERE channel = 'EMAIL' AND status = 'QUEUED') AS email_oldest,
         (SELECT COUNT(*) FROM bns_stored_file WHERE status = 'PENDING' AND purged_at IS NULL) AS scans_pending,
         (SELECT ${tsText('MIN(created_at)')} FROM bns_stored_file WHERE status = 'PENDING' AND purged_at IS NULL) AS scans_oldest,
         (SELECT COUNT(*) FROM bns_stored_file WHERE status = 'FAILED' AND purged_at IS NULL) AS scans_failed
       FROM dual`,
      { datasetId, now },
    );
    const row = result.rows[0];
    return {
      outbox: {
        due: toCount(row.OUTBOX_DUE),
        oldestDueAt: row.OUTBOX_OLDEST_DUE,
        expiredClaims: toCount(row.OUTBOX_EXPIRED_CLAIMS),
        dead: toCount(row.OUTBOX_DEAD),
      },
      settlements: { overdue: toCount(row.SETTLEMENTS_OVERDUE), oldestDueAt: row.SETTLEMENTS_OLDEST_DUE },
      unknownOrders: { count: toCount(row.UNKNOWN_ORDERS), oldestSince: row.UNKNOWN_OLDEST_SINCE },
      market: { newestQuoteAt: row.NEWEST_QUOTE_AT },
      documents: { pending: toCount(row.DOCUMENTS_PENDING), oldestPendingAt: row.DOCUMENTS_OLDEST, failed: toCount(row.DOCUMENTS_FAILED) },
      email: { queued: toCount(row.EMAIL_QUEUED), oldestQueuedAt: row.EMAIL_OLDEST },
      scans: { pending: toCount(row.SCANS_PENDING), oldestPendingAt: row.SCANS_OLDEST, failed: toCount(row.SCANS_FAILED) },
    };
  },

  /** Number of rows in the validation view (0 = healthy data). The view checks 22 rules. */
  async countValidationViolations(connection) {
    const result = await connection.execute('SELECT COUNT(*) AS n FROM bns_cek_validasi');
    return toCount(result.rows[0].N);
  },
};
