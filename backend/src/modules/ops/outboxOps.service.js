/**
 * Operator actions on the outbox (developer guide 16.3: "DEAD -> alert; authorized
 * correction/replay with original event identity").
 *
 *   listDead()  DEAD events, newest first (the ops status page counts them as OUTBOX_DEAD)
 *   replay()    puts one DEAD event back in the queue
 *
 * A replay keeps the event's id, dedupe key and payload, so every handler still sees the same
 * business identity and its unique keys stop a second local effect. It gets a fresh attempt
 * budget. The operator, the reason, the previous attempt count and the last error are written to
 * the audit log in the same transaction. Before replaying, the operator must check whether the
 * effect may already have happened (an e-mail can have been sent before the worker died).
 */
import { conflict, notFound } from '../../shared/errors.js';
import { toDbTimestamp } from '../../shared/time.js';
import { toOffset } from '../../shared/pagination.js';

export function createOutboxOpsService({ db, repository, auditRepository, clock, logger }) {
  return {
    async listDead({ page }) {
      return db.withConnection((connection) => repository.listDead(connection, toOffset(page)));
    },

    /** Replays one DEAD event. 404 if it does not exist, 409 OUTBOX_EVENT_NOT_DEAD if it is not DEAD. */
    async replay({ actorUserId, outboxEventId, reason, requestId }) {
      const result = await db.withTransaction(async (connection) => {
        const event = await repository.lockEvent(connection, outboxEventId);
        if (!event) throw notFound('OUTBOX_EVENT_NOT_FOUND', 'Outbox event not found.');
        if (event.status !== 'DEAD') {
          throw conflict('OUTBOX_EVENT_NOT_DEAD', `Only a DEAD event can be replayed; this one is ${event.status}.`, { status: event.status });
        }
        const now = toDbTimestamp(clock.now());
        await repository.requeueDead(connection, { outboxEventId, now });
        await auditRepository.addEvent(connection, {
          actorUserId,
          action: 'OUTBOX_EVENT_REPLAYED',
          resourceType: 'outbox_event',
          resourceKey: outboxEventId,
          correlationId: requestId,
          occurredAt: now,
          metadata: {
            eventType: event.eventType,
            dedupeKey: event.dedupeKey,
            previousAttempts: event.attemptCount,
            lastErrorCode: event.lastErrorCode,
            reason,
          },
        });
        return repository.lockEvent(connection, outboxEventId);
      });
      logger.warn({ event: 'outbox_event_replayed', outboxEventId, eventType: result.eventType, actorUserId });
      return result;
    },
  };
}
