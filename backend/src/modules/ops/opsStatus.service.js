/**
 * Operations status (developer guide 20.1 and its "initial alerts").
 *
 *   GET /api/v1/staff/ops/status    roles: TRADING_OPS, SECURITY_OPS or ADMIN
 *
 * Shows the backlogs that tell whether the worker keeps up, plus the data check and the
 * connection pool. `attention` lists what needs a person now:
 *
 *   OUTBOX_DEAD            an event gave up after all attempts
 *   OUTBOX_BACKLOG         an event has waited longer than ATTENTION_AFTER_SECONDS
 *   OUTBOX_EXPIRED_CLAIMS  a worker claimed events and stopped (the next tick takes them over)
 *   SETTLEMENT_OVERDUE     a settlement is still PENDING longer than ATTENTION_AFTER_SECONDS after due
 *   UNKNOWN_ORDERS         an order has been UNKNOWN longer than ATTENTION_AFTER_SECONDS
 *   DATA_VIOLATIONS        bns_cek_validasi has rows (run `npm run check:data` for details)
 *   POOL_FULL              every database connection is in use right now
 *
 * The worker's own liveness is on its health port (/health/ready); a backlog that keeps growing
 * here is how the API side notices a stopped worker.
 */

export const ATTENTION_AFTER_SECONDS = 300;
/** E-mail retries back off up to an hour (email.rules.js), so only a longer wait needs a person. */
export const EMAIL_ATTENTION_AFTER_SECONDS = 3900;

const ageSeconds = (iso, now) => (iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1000)) : null);

export function createOpsStatusService({ db, repository, clock, marketConfig, poolMax }) {
  return {
    async getStatus() {
      const now = clock.now();
      const { backlogs, violations } = await db.withReadOnlySnapshot(async (connection) => ({
        backlogs: await repository.readBacklogs(connection, { datasetId: marketConfig.datasetId, now: now.toISOString() }),
        violations: await repository.countValidationViolations(connection),
      }));
      const pool = { ...(db.poolStatistics?.() ?? {}), max: poolMax };

      const outboxOldestAge = ageSeconds(backlogs.outbox.oldestDueAt, now);
      const settlementOldestAge = ageSeconds(backlogs.settlements.oldestDueAt, now);
      const unknownOldestAge = ageSeconds(backlogs.unknownOrders.oldestSince, now);
      const documentsOldestAge = ageSeconds(backlogs.documents.oldestPendingAt, now);
      // An e-mail retry waits up to an hour on purpose, so a queued e-mail is only late after that.
      const emailOldestAge = ageSeconds(backlogs.email.oldestQueuedAt, now);
      const scansOldestAge = ageSeconds(backlogs.scans.oldestPendingAt, now);
      const late = (age, after = ATTENTION_AFTER_SECONDS) => age !== null && age > after;

      const attention = [
        backlogs.outbox.dead > 0 && 'OUTBOX_DEAD',
        late(outboxOldestAge) && 'OUTBOX_BACKLOG',
        backlogs.outbox.expiredClaims > 0 && 'OUTBOX_EXPIRED_CLAIMS',
        late(settlementOldestAge) && 'SETTLEMENT_OVERDUE',
        late(unknownOldestAge) && 'UNKNOWN_ORDERS',
        late(documentsOldestAge) && 'DOCUMENTS_BACKLOG',
        backlogs.documents.failed > 0 && 'DOCUMENTS_FAILED',
        late(emailOldestAge, EMAIL_ATTENTION_AFTER_SECONDS) && 'EMAIL_BACKLOG',
        late(scansOldestAge) && 'SCAN_BACKLOG',
        backlogs.scans.failed > 0 && 'SCANS_FAILED',
        violations > 0 && 'DATA_VIOLATIONS',
        pool.inUse !== undefined && pool.inUse >= poolMax && 'POOL_FULL',
      ].filter(Boolean);

      return {
        asOf: now.toISOString(),
        attention,
        attentionAfterSeconds: ATTENTION_AFTER_SECONDS,
        outbox: { ...backlogs.outbox, oldestDueAgeSeconds: outboxOldestAge },
        settlements: { ...backlogs.settlements, oldestDueAgeSeconds: settlementOldestAge },
        unknownOrders: { ...backlogs.unknownOrders, oldestAgeSeconds: unknownOldestAge },
        market: { ...backlogs.market, newestQuoteAgeSeconds: ageSeconds(backlogs.market.newestQuoteAt, now) },
        documents: { ...backlogs.documents, oldestPendingAgeSeconds: documentsOldestAge },
        email: { ...backlogs.email, oldestQueuedAgeSeconds: emailOldestAge },
        scans: { ...backlogs.scans, oldestPendingAgeSeconds: scansOldestAge },
        validation: { violations },
        databasePool: pool,
      };
    },
  };
}
