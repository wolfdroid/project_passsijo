/**
 * Placing, viewing and cancelling orders (developer guide 9.4 and 9.5).
 *
 * Estimating an order (GET /orders/estimate) runs the same checks without locking or writing anything.
 *
 * Placing an order is ONE transaction:
 *  1. Check ORDER_SUBMISSION is not paused, lock the run and cash account (lock order steps 1-2).
 *  2. Check the instrument: exists, active, not suspended, has a rule in force.
 *  3. Check the order against that rule: lot multiple, price step, daily price limits, maximum value.
 *  4. Choose its session: today (PENDING_ACK) or a later trading day (QUEUED).
 *  5. BUY: hold value + estimated fees from buying power. SELL: lock the position (step 3) and hold
 *     shares. Not enough -> 409.
 *  6. Write the order, its first events, the reservation and an outbox event, plus the request
 *     receipt (see idempotency.service.js). All or nothing.
 * The worker (slice B2) acknowledges, matches, expires and settles orders later.
 *
 * Cancelling is also one transaction. In this simulation there is no outside exchange to ask, so
 * the open part of the order is canceled at once and its reservation released. A cancel that comes
 * after the order already finished is refused (409) and recorded as a CANCEL_REJECTED event.
 */
import { badRequest, conflict, temporaryConflict, notFound, serviceUnavailable } from '../../shared/errors.js';
import { minorToMoney, positiveMoneyToMinor } from '../../shared/money.js';
import { toOffset } from '../../shared/pagination.js';
import { jakartaDate, toDbTimestamp } from '../../shared/time.js';
import { computeCashView } from '../ledger/ledger.rules.js';
import { assertRunIsActive, findOwnedRun, lockActiveRun } from '../accounts/runContext.js';
import {
  FINAL_ORDER_STATES,
  OPEN_ORDER_STATES,
  ORDER_GROUPS,
  buyReservation,
  chooseTargetSession,
  feeBreakdown,
  isOnPriceStep,
  priceLimits,
  sumMinor,
  summarizeFills,
  tickFor,
} from './trading.rules.js';

/** The statuses one list request asks for: a tab (group) or a list of statuses; none = every order. */
const statusesOf = ({ statuses, group }) => (group ? [...ORDER_GROUPS[group]] : (statuses ?? []));

/** The fee schedule used for new orders (BNS_FEE_SCHEDULE.NAME); its newest version in force applies. */
export const FEE_SCHEDULE_NAME = 'SIM-FEE';

export function createTradingService({
  db,
  repository,
  accountsRepository,
  ledgerRepository,
  marketRepository,
  outboxRepository,
  serviceControls,
  idempotency,
  clock,
  marketConfig,
}) {
  /**
   * Every check an order must pass, and what it would cost. Shared by placeOrder (inside its locked
   * transaction) and estimateOrder (reads only), so an estimate can never disagree with the order.
   * Writes nothing. Throws the same errors for both.
   *
   * @param {object} options
   * @param {object} options.run        the run context (locked when placing)
   * @param {'body'|'query'} options.location  where the order fields were sent (for the error details)
   * @param {boolean} options.lock      lock the position of a SELL (placing) or only read it (estimate)
   */
  async function assessOrder(connection, { run, order, now, location, lock }) {
    const { instrumentId, side, quantity } = order;
    const limitPriceMinor = positiveMoneyToMinor(order.limitPrice);
    const nowText = toDbTimestamp(now);
    const violation = (field, issue, message, extra = {}) =>
      badRequest('VALIDATION_FAILED', 'Please check the highlighted fields.', [{ location, field, issue, message, ...extra }]);

    const instrument = await repository.findInstrumentForOrder(connection, { instrumentId, now: nowText });
    if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND', 'Instrument not found.');
    if (instrument.isSuspended) throw conflict('INSTRUMENT_SUSPENDED', `${instrument.symbol} cannot be traded right now.`);
    if (!instrument.rule) throw serviceUnavailable('TRADING_RULES_MISSING', `Trading rules for ${instrument.symbol} are not available.`);

    const { rule } = instrument;
    if (quantity % rule.lotSize !== 0) {
      throw violation('quantity', 'INVALID_LOT_MULTIPLE', `Quantity must be a multiple of ${rule.lotSize} shares (1 lot).`, { lotSize: rule.lotSize });
    }
    const priceStepMinor = tickFor(limitPriceMinor, rule.stepRules);
    if (!isOnPriceStep(limitPriceMinor, rule.stepRules)) {
      const tick = minorToMoney(priceStepMinor);
      throw violation('limitPrice', 'INVALID_PRICE_STEP', `At this price level the price must move in steps of ${tick}.`, { priceStep: tick });
    }

    // Which session does the order belong to?
    const today = jakartaDate(now);
    const todaySession = await marketRepository.findSession(connection, { venueId: instrument.venueId, sessionDate: today });
    const todayPhases = todaySession ? await marketRepository.listPhases(connection, todaySession.sessionId) : [];
    const next = await repository.findNextTradingSession(connection, { venueId: instrument.venueId, afterDate: today });
    const target = chooseTargetSession({ now, today: todaySession, todayPhases, next });
    if (!target) throw serviceUnavailable('CALENDAR_NOT_AVAILABLE', 'The trading calendar has no upcoming trading day.');
    // A fill on that day must have a known T+2 date. No date is ever guessed (TRADE-13).
    const due = await marketRepository.findDueSession(connection, {
      venueId: instrument.venueId,
      tradeDate: target.session.sessionDate,
      settlementDays: rule.settlementDays,
    });
    if (!due) {
      throw serviceUnavailable('SETTLEMENT_CALENDAR_MISSING', 'The trading calendar does not include the settlement day for this order yet.');
    }

    // Daily price limits around the reference price of that session.
    const reference = await repository.findReferencePrice(connection, {
      instrumentId,
      sessionId: target.session.sessionId,
      datasetId: marketConfig.datasetId,
    });
    if (!reference) throw serviceUnavailable('MARKET_DATA_UNAVAILABLE', `No reference price is available for ${instrument.symbol} yet.`);
    const limits = priceLimits({
      referenceMinor: reference.priceMinor,
      method: rule.limitMethod,
      parameters: rule.limitParameters,
      stepRules: rule.stepRules,
    });
    if (limitPriceMinor < limits.lowerMinor || limitPriceMinor > limits.upperMinor) {
      throw violation('limitPrice', 'PRICE_OUTSIDE_LIMIT', 'The price is outside today\'s allowed range.', {
        lowerLimit: minorToMoney(limits.lowerMinor),
        upperLimit: minorToMoney(limits.upperMinor),
        referencePrice: minorToMoney(reference.priceMinor),
      });
    }

    const feeSchedule = await repository.findCurrentFeeSchedule(connection, { name: FEE_SCHEDULE_NAME, now: nowText });
    if (!feeSchedule) throw serviceUnavailable('FEE_SCHEDULE_MISSING', 'The fee schedule is not available.');

    // Value check (also protects the NUMBER(15,2) columns from overflow).
    const { grossMinor, reservedMinor } = buyReservation({ quantity, limitPriceMinor, buyRates: feeSchedule.rules.buy });
    if (grossMinor > run.policy.maxOrderValueMinor) {
      throw violation('quantity', 'ORDER_VALUE_TOO_LARGE', `One order may be worth at most ${minorToMoney(run.policy.maxOrderValueMinor)}.`, {
        maxOrderValue: minorToMoney(run.policy.maxOrderValueMinor),
      });
    }

    const assessed = { instrument, limitPriceMinor, priceStepMinor, target, due, reference, limits, feeSchedule, grossMinor };
    if (side === 'BUY') {
      const cash = computeCashView(await ledgerRepository.readCashParts(connection, run));
      if (reservedMinor > cash.buyingPower) {
        throw conflict('INSUFFICIENT_BUYING_POWER', 'The available virtual cash is not enough for this order.', {
          required: minorToMoney(reservedMinor),
          available: minorToMoney(cash.buyingPower),
        });
      }
      return { ...assessed, feesMinor: reservedMinor - grossMinor, reservation: { cashAccountId: run.cashAccountId, reservedMinor } };
    }
    const key = { paperRunId: run.paperRunId, instrumentId };
    const position = lock ? await repository.lockPosition(connection, key) : await repository.findPosition(connection, key);
    const held = position ? await repository.sumActiveSellReservations(connection, position.positionId) : 0;
    // Shares bought today may be sold today: they need not have settled (decision 0014).
    const sellable = position ? position.totalQuantity - held : 0;
    if (quantity > sellable) {
      throw conflict('INSUFFICIENT_SHARES', 'You do not have enough shares to sell.', { required: quantity, available: Math.max(sellable, 0) });
    }
    const feesMinor = sumMinor(feeBreakdown(grossMinor, feeSchedule.rules.sell));
    if (feesMinor >= grossMinor) {
      throw violation('quantity', 'FEES_EXCEED_VALUE', `The fees (${minorToMoney(feesMinor)}) would be at least the value of this sale.`);
    }
    return { ...assessed, feesMinor, reservation: { positionId: position.positionId, reservedQuantity: quantity } };
  }

  return {
    /** POST /orders. Idempotent: the Idempotency-Key is also stored as the order's client_order_key. */
    async placeOrder({ userId, idempotencyKey, order }) {
      const { accountId, paperRunId, instrumentId, side, quantity } = order;

      return idempotency.run({
        userId,
        operation: 'PLACE_ORDER',
        idempotencyKey,
        request: { route: 'POST /orders', accountId, paperRunId, body: order },

        work: async (connection) => {
          await serviceControls.assertEnabled(connection, 'ORDER_SUBMISSION');
          const run = await lockActiveRun(connection, accountsRepository, { userId, accountId, paperRunId });
          const now = clock.now();
          const nowText = toDbTimestamp(now);

          // While the run is locked: check everything, then hold cash (BUY) or shares (SELL).
          const { instrument, limitPriceMinor, target, due, reference, limits, feeSchedule, feesMinor, reservation } = await assessOrder(connection, {
            run,
            order,
            now,
            location: 'body',
            lock: true,
          });

          const orderId = await repository.insertOrder(connection, {
            accountId,
            paperRunId: run.paperRunId,
            instrumentId,
            instrumentRuleId: instrument.rule.instrumentRuleId,
            feeScheduleId: feeSchedule.feeScheduleId,
            clientOrderKey: idempotencyKey,
            side,
            quantity,
            limitPriceMinor,
            status: target.status,
            submittedAt: nowText,
            sessionId: target.session.sessionId,
            expiresAt: target.session.closesAt,
          });
          await repository.addOrderEvent(connection, {
            orderId,
            eventKey: 'submitted',
            eventType: 'SUBMITTED',
            occurredAt: nowText,
            payload: {
              estimatedFees: side === 'BUY' ? minorToMoney(feesMinor) : null,
              referenceSource: reference.source,
              // What this order was checked against (guide 9.4: record the snapshot/version used).
              marketCheck: {
                datasetId: marketConfig.datasetId,
                sessionDate: target.session.sessionDate,
                referenceSource: reference.source,
                referencePrice: minorToMoney(reference.priceMinor),
                ...(reference.source === 'DAILY_BAR'
                  ? { dailyBarId: reference.dailyBarId, dailyBarRevision: reference.revisionNo }
                  : { quoteId: reference.quoteId, quoteObservedAt: reference.observedAt }),
                lowerLimit: minorToMoney(limits.lowerMinor),
                upperLimit: minorToMoney(limits.upperMinor),
                instrumentRuleId: instrument.rule.instrumentRuleId,
                feeScheduleId: feeSchedule.feeScheduleId,
                settlementDate: due.sessionDate,
              },
            },
          });
          if (target.status === 'QUEUED') {
            await repository.addOrderEvent(connection, {
              orderId,
              eventKey: 'queued',
              eventType: 'QUEUED',
              occurredAt: nowText,
              reasonCode: 'OUTSIDE_TRADING_HOURS',
              payload: { sessionDate: target.session.sessionDate },
            });
          }
          await repository.insertReservation(connection, { orderId, ...reservation });
          await outboxRepository.addEvent(connection, {
            aggregateType: 'trade_order',
            aggregateKey: orderId,
            eventType: 'order.submitted',
            dedupeKey: `order.submitted:${orderId}`,
            payload: { orderId, accountId, paperRunId: run.paperRunId, status: target.status },
            availableAt: nowText,
          });

          return {
            httpStatus: 201,
            resourceType: 'trade_order',
            resourceKey: String(orderId),
            accountId,
            paperRunId: run.paperRunId,
            body: {
              orderId,
              accountId,
              paperRunId: run.paperRunId,
              instrumentId,
              symbol: instrument.symbol,
              side,
              orderType: 'LIMIT',
              quantity,
              limitPrice: minorToMoney(limitPriceMinor),
              timeInForce: 'DAY',
              status: target.status,
              sessionDate: target.session.sessionDate,
              expiresAt: target.session.closesAt,
              reservedCash: side === 'BUY' ? minorToMoney(reservation.reservedMinor) : '0.00',
              reservedQuantity: side === 'SELL' ? quantity : 0,
              estimatedFees: side === 'BUY' ? minorToMoney(feesMinor) : null,
              createdAt: nowText,
              version: 1,
            },
          };
        },
      });
    },

    /**
     * GET /orders/estimate: what this order would cost and which rules it meets, right now.
     * Runs the same checks as placeOrder in one read-only snapshot: nothing is locked, held or stored,
     * so it is a promise of nothing. Placing the order checks everything again.
     */
    async estimateOrder({ userId, order }) {
      const { accountId, paperRunId, instrumentId, side, quantity } = order;
      return db.withReadOnlySnapshot(async (connection) => {
        await serviceControls.assertEnabled(connection, 'ORDER_SUBMISSION');
        const run = await findOwnedRun(connection, accountsRepository, { userId, accountId, paperRunId });
        assertRunIsActive(run);
        const now = clock.now();
        const { instrument, limitPriceMinor, priceStepMinor, target, reference, limits, grossMinor, feesMinor } = await assessOrder(connection, {
          run,
          order,
          now,
          location: 'query',
          lock: false,
        });
        const buy = side === 'BUY';
        return {
          accountId,
          paperRunId: run.paperRunId,
          instrumentId,
          symbol: instrument.symbol,
          side,
          orderType: 'LIMIT',
          quantity,
          limitPrice: minorToMoney(limitPriceMinor),
          timeInForce: 'DAY',
          grossValue: minorToMoney(grossMinor),
          estimatedFees: minorToMoney(feesMinor),
          // BUY: the cash that would be held. SELL: what would come in after the fees.
          estimatedTotal: minorToMoney(buy ? grossMinor + feesMinor : grossMinor - feesMinor),
          lotSize: instrument.rule.lotSize,
          priceStep: minorToMoney(priceStepMinor),
          referencePrice: minorToMoney(reference.priceMinor),
          lowerLimit: minorToMoney(limits.lowerMinor),
          upperLimit: minorToMoney(limits.upperMinor),
          firstStatus: target.status,
          sessionDate: target.session.sessionDate,
          expiresAt: target.session.closesAt,
          asOf: toDbTimestamp(now),
        };
      });
    },

    /** POST /orders/{id}/cancel. Idempotent. */
    async cancelOrder({ userId, orderId, idempotencyKey, expectedVersion }) {
      return idempotency.run({
        userId,
        operation: 'CANCEL_ORDER',
        idempotencyKey,
        request: { route: 'POST /orders/{orderId}/cancel', orderId, body: { expectedVersion } },

        work: async (connection) => {
          const order = await repository.findOrderForUser(connection, { orderId, userId });
          if (!order) throw notFound('ORDER_NOT_FOUND', 'Order not found.');

          // Same lock order as placing: run -> cash account -> position -> order -> reservation.
          // A cancel is allowed even when the account is restricted, so we lock without the status checks.
          await accountsRepository.lockRunContext(connection, { userId, accountId: order.accountId, paperRunId: order.paperRunId });
          if (order.side === 'SELL') await repository.lockPosition(connection, { paperRunId: order.paperRunId, instrumentId: order.instrumentId });
          const locked = await repository.lockOrder(connection, orderId);

          // A finished order is refused (and the refusal kept in its history) before the version
          // is compared: the answer to "cancel a FILLED order" must not depend on a stale version.
          if (FINAL_ORDER_STATES.includes(locked.status)) {
            throw conflict('ORDER_NOT_CANCELABLE', `The order is already ${locked.status} and cannot be canceled.`, { status: locked.status });
          }
          if (locked.status === 'UNKNOWN') {
            // Temporary: the same cancel may succeed once the order's outcome is known, so it is not stored.
            throw temporaryConflict('ORDER_STATUS_UNCERTAIN', 'We are still confirming this order. Please wait before cancelling.');
          }
          if (!OPEN_ORDER_STATES.includes(locked.status)) {
            throw conflict('ORDER_NOT_CANCELABLE', `The order is ${locked.status} and cannot be canceled.`, { status: locked.status });
          }
          if (expectedVersion !== undefined && locked.version !== expectedVersion) {
            throw conflict('VERSION_CONFLICT', 'The order changed in the meantime. Refresh and try again.', { currentVersion: locked.version });
          }

          const nowText = toDbTimestamp(clock.now());
          // Guide 9.5: PENDING_ACK never goes straight to CANCELED. The simulated market answers
          // at once, so it first accepts the order (ACK, -> WORKING), then the cancel applies.
          let cancelFromVersion = locked.version;
          if (locked.status === 'PENDING_ACK') {
            if (!(await repository.acknowledgeOrder(connection, { orderId, expectedVersion: locked.version }))) {
              throw temporaryConflict('VERSION_CONFLICT', 'The order changed in the meantime. Refresh and try again.');
            }
            await repository.addOrderEvent(connection, { orderId, eventKey: 'ack', eventType: 'ACK', occurredAt: nowText, payload: { before: 'CANCEL' } });
            cancelFromVersion += 1;
          }
          if (!(await repository.markOrderCanceled(connection, { orderId, expectedVersion: cancelFromVersion, now: nowText }))) {
            // A race with the worker, not a different request: sending the same cancel again may work.
            throw temporaryConflict('VERSION_CONFLICT', 'The order changed in the meantime. Refresh and try again.');
          }
          await repository.addOrderEvent(connection, { orderId, eventKey: `cancel-requested:${idempotencyKey}`, eventType: 'CANCEL_REQUESTED', occurredAt: nowText, payload: {} });
          await repository.addOrderEvent(connection, {
            orderId,
            eventKey: `cancel-confirmed:${idempotencyKey}`,
            eventType: 'CANCEL_CONFIRMED',
            occurredAt: nowText,
            reasonCode: 'CUSTOMER_CANCEL',
            payload: { filledQuantity: order.filledQuantity },
          });
          // Only the open remainder is released; filled parts keep their payables/receivables.
          await repository.releaseReservation(connection, orderId);
          await outboxRepository.addEvent(connection, {
            aggregateType: 'trade_order',
            aggregateKey: orderId,
            eventType: 'order.canceled',
            dedupeKey: `order.canceled:${orderId}`,
            payload: { orderId, accountId: order.accountId, paperRunId: order.paperRunId },
            availableAt: nowText,
          });

          const updated = await repository.findOrderForUser(connection, { orderId, userId });
          return {
            httpStatus: 200,
            resourceType: 'trade_order',
            resourceKey: String(orderId),
            accountId: order.accountId,
            paperRunId: order.paperRunId,
            body: updated,
          };
        },

        // A refused cancel of a finished order is kept in the order's history (guide 9.5).
        onReject: async (connection, error) => {
          if (error.code !== 'ORDER_NOT_CANCELABLE') return;
          const locked = await repository.lockOrder(connection, orderId);
          if (!locked) return;
          await repository.addOrderEvent(connection, {
            orderId,
            eventKey: `cancel-rejected:${idempotencyKey}`,
            eventType: 'CANCEL_REJECTED',
            occurredAt: toDbTimestamp(clock.now()),
            reasonCode: locked.status === 'FILLED' ? 'ALREADY_FILLED' : 'ALREADY_FINAL',
            payload: { status: locked.status },
          });
        },
      });
    },

    /**
     * GET /orders?accountId=&paperRunId=&status=
     * The count and the page are read in one snapshot, so `total` always matches the pages.
     * Two queries per page, whatever the page size (filled quantity is summed inside the list query).
     */
    async listOrders({ userId, accountId, paperRunId, statuses, group, page }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const run = await findOwnedRun(connection, accountsRepository, { userId, accountId, paperRunId });
        const filter = { accountId, paperRunId: run.paperRunId, statuses: statusesOf({ statuses, group }) };
        const total = await repository.countOrders(connection, filter);
        const data = await repository.listOrders(connection, { ...filter, ...toOffset(page) });
        const groups = await repository.countOrdersByGroup(connection, { accountId, paperRunId: run.paperRunId, finalStatuses: FINAL_ORDER_STATES });
        return { data, total, paperRunId: run.paperRunId, counts: { all: groups.all, open: groups.all - groups.finished, finished: groups.finished } };
      });
    },

    /** GET /orders/{id}: the order with its history, reservation and fills. */
    async getOrder({ userId, orderId }) {
      return db.withConnection(async (connection) => {
        const order = await repository.findOrderForUser(connection, { orderId, userId });
        if (!order) throw notFound('ORDER_NOT_FOUND', 'Order not found.');
        const [events, reservation, fills, charges, marketCheck] = [
          await repository.listOrderEvents(connection, orderId),
          await repository.findReservation(connection, orderId),
          await repository.listFills(connection, orderId),
          await repository.listFillCharges(connection, orderId),
          await repository.findPlacementCheck(connection, orderId),
        ];
        return {
          ...order,
          reservation: reservation && {
            status: reservation.status,
            reservedCash: reservation.reservedCash,
            reservedQuantity: reservation.reservedQuantity,
            initialReservedCash: reservation.initialReservedCash,
            initialReservedQuantity: reservation.initialReservedQuantity,
          },
          marketCheck,
          fills: fills.map((fill) => ({ ...fill, charges: charges.get(fill.fillId) ?? [] })),
          fillSummary: summarizeFills(order.side, fills),
          events,
        };
      });
    },
  };
}
