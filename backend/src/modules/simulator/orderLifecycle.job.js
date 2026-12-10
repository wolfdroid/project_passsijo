/**
 * Jobs that move orders between states (developer guide 9.5), each order in its own transaction:
 *
 * - activateQueued:  QUEUED -> PENDING_ACK when its session accepts orders. The order is checked
 *                    again first (instrument still tradable, price inside today's limits); if not,
 *                    it is REJECTED and its hold released.
 * - acknowledge:     PENDING_ACK -> WORKING (the simulated exchange accepted it).
 * - expire:          an open DAY order whose session ended -> EXPIRED. Only the unfilled part
 *                    expires; fills already made keep their settlements. The hold is released.
 * - reconcileUnknown: UNKNOWN -> the real state. The simulator is its own exchange, so its fill
 *                    records are the evidence: fully filled -> FILLED; session still open ->
 *                    WORKING / PARTIALLY_FILLED; session over -> EXPIRED. Never decided by a timer alone.
 */
import { toDbTimestamp } from '../../shared/time.js';
import { priceLimits } from '../trading/trading.rules.js';
import { loadMarketDay } from './marketDay.js';
import { lockOrderWithRun } from './orderLocks.js';
import { reconciledStatus } from './simulator.rules.js';

export function createOrderLifecycleJobs({
  db,
  executionRepository,
  positionsRepository,
  accountsRepository,
  tradingRepository,
  marketRepository,
  outboxRepository,
  clock,
  logger,
  marketConfig,
  batchSize,
  onlyAccountId = null,
}) {
  const repos = { accountsRepository, executionRepository, positionsRepository };

  /** Runs `work` for each order in its own transaction; one failure does not stop the others. */
  async function forEachOrder(jobName, orders, work) {
    let done = 0;
    for (const ref of orders) {
      try {
        if (await db.withTransaction((connection) => work(connection, ref))) done += 1;
      } catch (error) {
        logger.error({ event: 'order_job_failed', job: jobName, orderId: ref.orderId, code: error.code ?? error.message });
      }
    }
    return done;
  }

  /** Moves the order to `status`, writes its event and an outbox event. Returns false if it changed meanwhile. */
  async function transition(connection, { order, ref, status, eventType, eventKey, reasonCode, terminalReasonCode, payload, nowText, outboxType }) {
    const ok = await executionRepository.updateOrderStatus(connection, { orderId: order.orderId, expectedVersion: order.version, status, terminalReasonCode });
    if (!ok) return false;
    await tradingRepository.addOrderEvent(connection, { orderId: order.orderId, eventKey, eventType, occurredAt: nowText, reasonCode, payload: payload ?? {} });
    if (outboxType) {
      await outboxRepository.addEvent(connection, {
        aggregateType: 'trade_order',
        aggregateKey: order.orderId,
        eventType: outboxType,
        dedupeKey: `${outboxType}:${order.orderId}:${order.version + 1}`,
        payload: { orderId: order.orderId, accountId: ref.accountId, paperRunId: ref.paperRunId, status },
        availableAt: nowText,
      });
    }
    return true;
  }

  async function todayAccepting(now) {
    return db.withConnection(async (connection) => {
      const day = await loadMarketDay(connection, { marketRepository, venueId: marketConfig.venueId, now });
      return day?.phase?.acceptsOrders ? day : null;
    });
  }

  return {
    async activateQueued() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const day = await todayAccepting(now);
      if (!day) return { activated: 0 };
      const queued = await db.withConnection((connection) =>
        executionRepository.listOrders(connection, { statuses: ['QUEUED'], sessionId: day.session.sessionId, limit: batchSize, onlyAccountId }),
      );
      const activated = await forEachOrder('activate_queued', queued, async (connection, ref) => {
        const { order } = await lockOrderWithRun(connection, repos, ref);
        if (order?.status !== 'QUEUED') return false;

        const instrument = await tradingRepository.findInstrumentForOrder(connection, { instrumentId: order.instrumentId, now: nowText });
        const reference = await tradingRepository.findReferencePrice(connection, {
          instrumentId: order.instrumentId,
          sessionId: day.session.sessionId,
          datasetId: marketConfig.datasetId,
        });
        let rejectReason = null;
        if (!instrument || instrument.isSuspended || !instrument.rule) rejectReason = 'INSTRUMENT_NOT_TRADABLE';
        else if (reference) {
          const limits = priceLimits({
            referenceMinor: reference.priceMinor,
            method: instrument.rule.limitMethod,
            parameters: instrument.rule.limitParameters,
            stepRules: instrument.rule.stepRules,
          });
          if (order.limitPriceMinor < limits.lowerMinor || order.limitPriceMinor > limits.upperMinor) rejectReason = 'PRICE_OUTSIDE_LIMIT';
        } else {
          return false; // no reference price yet (feed paused): keep it queued and try again later
        }

        if (rejectReason) {
          const ok = await transition(connection, {
            order, ref, status: 'REJECTED', eventType: 'REJECTED', eventKey: 'rejected:activation', reasonCode: rejectReason,
            terminalReasonCode: rejectReason, nowText, outboxType: 'order.rejected',
          });
          if (ok) await tradingRepository.releaseReservation(connection, order.orderId);
          return ok;
        }
        return transition(connection, { order, ref, status: 'PENDING_ACK', eventType: 'DISPATCHED', eventKey: 'dispatched', nowText });
      });
      return { activated };
    },

    async acknowledge() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const day = await todayAccepting(now);
      if (!day) return { acknowledged: 0 };
      const pending = await db.withConnection((connection) =>
        executionRepository.listOrders(connection, { statuses: ['PENDING_ACK'], sessionId: day.session.sessionId, limit: batchSize, onlyAccountId }),
      );
      const acknowledged = await forEachOrder('acknowledge', pending, async (connection, ref) => {
        // No money changes here, so only the order itself is locked.
        const order = await executionRepository.lockOrder(connection, ref.orderId);
        if (order?.status !== 'PENDING_ACK') return false;
        return transition(connection, { order, ref, status: 'WORKING', eventType: 'ACK', eventKey: 'ack', nowText });
      });
      return { acknowledged };
    },

    async expire() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const due = await db.withConnection((connection) => executionRepository.listExpiredOrders(connection, { now: nowText, limit: batchSize, onlyAccountId }));
      const expired = await forEachOrder('expire', due, async (connection, ref) => {
        const { order } = await lockOrderWithRun(connection, repos, ref);
        const open = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED'].includes(order?.status);
        if (!open || new Date(order.expiresAt) > now) return false;
        if (order.status === 'PENDING_ACK') {
          // The session ended before the market accepted it: guide 9.5 allows only REJECTED here.
          const rejected = await transition(connection, {
            order, ref, status: 'REJECTED', eventType: 'REJECTED', eventKey: 'rejected:not-acknowledged', reasonCode: 'NOT_ACKNOWLEDGED',
            terminalReasonCode: 'NOT_ACKNOWLEDGED', nowText, outboxType: 'order.rejected',
          });
          if (rejected) await tradingRepository.releaseReservation(connection, order.orderId);
          return rejected;
        }
        const ok = await transition(connection, {
          order, ref, status: 'EXPIRED', eventType: 'EXPIRED', eventKey: 'expired', reasonCode: 'SESSION_END', terminalReasonCode: 'SESSION_END',
          payload: { filledQuantity: order.filledQuantity }, nowText, outboxType: 'order.expired',
        });
        if (ok) await tradingRepository.releaseReservation(connection, order.orderId);
        return ok;
      });
      return { expired };
    },

    async reconcileUnknown() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const unknown = await db.withConnection((connection) => executionRepository.listOrders(connection, { statuses: ['UNKNOWN'], limit: batchSize, onlyAccountId }));
      const reconciled = await forEachOrder('reconcile_unknown', unknown, async (connection, ref) => {
        const { order } = await lockOrderWithRun(connection, repos, ref);
        if (order?.status !== 'UNKNOWN') return false;
        const { status, terminalReasonCode } = reconciledStatus({
          filledQuantity: order.filledQuantity,
          quantity: order.quantity,
          sessionOpen: new Date(order.expiresAt) > now,
          lastConfirmedStatus: order.lastConfirmedStatus,
          acknowledged: order.acknowledged,
        });
        const ok = await transition(connection, {
          order, ref, status, eventType: 'STATUS_RECONCILED', eventKey: `reconciled:${order.version}`,
          reasonCode: 'ENGINE_RECORDS', terminalReasonCode,
          payload: {
            evidence: 'simulator fill records and order events', filledQuantity: order.filledQuantity, acknowledged: order.acknowledged,
            lastConfirmedStatus: order.lastConfirmedStatus, decided: status,
          },
          nowText,
          outboxType: 'order.reconciled',
        });
        if (ok && ['FILLED', 'EXPIRED', 'REJECTED'].includes(status)) await tradingRepository.releaseReservation(connection, order.orderId);
        return ok;
      });
      return { reconciled };
    },
  };
}
