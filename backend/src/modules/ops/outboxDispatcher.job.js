/**
 * Job: outbox dispatcher (developer guide 16.2 and 16.3).
 *
 * 1. Claim a small batch of due events in a short transaction (lease + claim_version).
 * 2. Hand each event to its handler OUTSIDE any transaction (handlers may call slow outside
 *    services such as e-mail later).
 * 3. Finish with the claim_version we got: PUBLISHED on success; RETRY with a growing wait on
 *    failure; DEAD after OUTBOX_MAX_ATTEMPTS (an operator must look). If our lease ran out and
 *    another worker took the event meanwhile, our update matches nothing and is dropped.
 *
 * A claim counts as an attempt. An event whose worker stopped during its last allowed attempt
 * (lease expired, no result) becomes DEAD with LEASE_EXPIRED instead of being claimed forever:
 * an event that crashes the worker would otherwise never stop. Staff can replay a DEAD event
 * (POST /api/v1/staff/ops/outbox/{id}/replay, outboxOps.service.js).
 *
 * Delivery is "at least once": an event can be handled twice if a worker dies after the handler
 * but before step 3, so handlers must be safe to repeat: key every local effect on
 * `event.dedupeKey` (unique per event), and pass it to outside services as their idempotency key.
 * An outside service that ignores such a key can still receive the same message twice
 * (acceptance case JOB-02 shows both).
 *
 * Handlers: workerJobs.js passes one per event type that becomes an in-app notification (slice C1,
 * notification.service.js, keyed on the event's dedupe key). An event type without a handler is
 * simply marked PUBLISHED.
 */
import { addSeconds, toDbTimestamp } from '../../shared/time.js';
import { draw, retryDelaySeconds } from '../simulator/simulator.rules.js';

export function createOutboxDispatcherJob({ db, repository, clock, logger, workerConfig, handlers = {} }) {
  return {
    name: 'outbox_dispatcher',

    async run() {
      const now = clock.now();
      const { claimed, abandoned } = await db.withTransaction(async (connection) => {
        const nowText = toDbTimestamp(now);
        const maxAttempts = workerConfig.outboxMaxAttempts;
        return {
          abandoned: await repository.markAbandonedClaimsDead(connection, { now: nowText, maxAttempts, limit: workerConfig.batchSize }),
          claimed: await repository.claimDue(connection, {
            workerId: workerConfig.workerId,
            now: nowText,
            leaseUntil: toDbTimestamp(addSeconds(now, workerConfig.outboxLeaseSeconds)),
            limit: workerConfig.batchSize,
            maxAttempts,
          }),
        };
      });
      for (const outboxEventId of abandoned) logger.error({ event: 'outbox_event_dead', outboxEventId, errorCode: 'LEASE_EXPIRED' });

      let published = 0;
      for (const event of claimed) {
        // A fresh lease for this event, from now: the batch may have taken a while already.
        const stillOurs = await db.withTransaction((connection) =>
          repository.renewLease(connection, {
            outboxEventId: event.outboxEventId,
            claimVersion: event.claimVersion,
            leaseUntil: toDbTimestamp(addSeconds(clock.now(), workerConfig.outboxLeaseSeconds)),
          }),
        );
        if (!stillOurs) {
          logger.warn({ event: 'outbox_claim_lost', outboxEventId: event.outboxEventId });
          continue;
        }
        try {
          const handler = handlers[event.eventType];
          if (handler) await handler(event);
          const ok = await db.withTransaction((connection) =>
            repository.markPublished(connection, { outboxEventId: event.outboxEventId, claimVersion: event.claimVersion, now: toDbTimestamp(clock.now()) }),
          );
          if (ok) published += 1;
          else logger.warn({ event: 'outbox_claim_lost', outboxEventId: event.outboxEventId });
        } catch (error) {
          const dead = event.attemptCount >= workerConfig.outboxMaxAttempts;
          const wait = retryDelaySeconds(event.attemptCount, draw('outbox-retry', event.outboxEventId, event.attemptCount));
          await db.withTransaction((connection) =>
            repository.markFailed(connection, {
              outboxEventId: event.outboxEventId,
              claimVersion: event.claimVersion,
              dead,
              retryAt: toDbTimestamp(addSeconds(clock.now(), wait)),
              errorCode: error.code ?? 'HANDLER_FAILED',
            }),
          );
          logger[dead ? 'error' : 'warn']({ event: dead ? 'outbox_event_dead' : 'outbox_event_retry', outboxEventId: event.outboxEventId, eventType: event.eventType, attempt: event.attemptCount });
        }
      }
      return { claimed: claimed.length, published, dead: abandoned.length };
    },
  };
}
