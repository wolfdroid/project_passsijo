/**
 * Job: matching engine (developer guide 9.6).
 *
 * During phases that allow matching, every WORKING or PARTIALLY_FILLED order of today's session
 * is compared with the newest synthetic quote of its instrument:
 *   BUY  fills at the ask when ask <= limit price;
 *   SELL fills at the bid when bid >= limit price.
 * Users never trade with each other; each order trades with the simulated market. One quote offers
 * a random 10-200 lots to each order (simulator rules), so a big order fills in several parts.
 * A quote older than `max_quote_age_seconds` never fills anything.
 *
 * Each tick takes only the orders the current quotes can fill (oldest first, at most the batch
 * size). An order whose limit the market has not reached does not take a place in the batch, so
 * however many such orders wait, a newer order that can fill is still reached on the same tick.
 *
 * Each fill is ONE transaction, after locking run -> cash -> position -> order -> reservation and
 * checking again, with the clock read at that moment: the order's state and expiry, the matching
 * phase, the quote's age and a suspension of the instrument. Then:
 *   fill + fee lines + balanced trade journal + position change + smaller hold + T+2 settlement row
 *   + order status/event + outbox event.
 * The fill key is "quote:<quote id>", unique per order, so a retry or a second worker can never
 * fill the same order twice from the same quote.
 */
import { minorToMoney } from '../../shared/money.js';
import { toDbTimestamp } from '../../shared/time.js';
import { computeCashView } from '../ledger/ledger.rules.js';
import { loadMarketDay } from './marketDay.js';
import { lockOrderWithRun } from './orderLocks.js';
import { draw, fillAccounting, liquidityShares, remainingBuyHold, settlementDueAt } from './simulator.rules.js';

export function createMatchingJob({
  db,
  executionRepository,
  marketDataRepository,
  positionsRepository,
  accountsRepository,
  ledgerRepository,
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

  /** Tries to fill one order from one quote. Returns 'FILLED', 'PARTIAL' or a reason it did not. */
  async function fillOne(ref, quote, policy) {
    return db.withTransaction(async (connection) => {
      const { run, position, order } = await lockOrderWithRun(connection, repos, ref);
      if (!run || run.runStatus !== 'ACTIVE' || !order) return 'SKIPPED';
      // A tick can take a while, so the time, the phase, the quote's age and a suspension are
      // checked again for each fill, after the locks (guide 9.6).
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const day = await loadMarketDay(connection, { marketRepository, venueId: marketConfig.venueId, now });
      if (!day?.phase?.allowsMatching || day.session.sessionId !== ref.sessionId) return 'PHASE_ENDED';
      if ((now.getTime() - new Date(quote.observedAt).getTime()) / 1000 > policy.maxQuoteAgeSeconds) return 'QUOTE_STALE';
      const instrument = await tradingRepository.findInstrumentForOrder(connection, { instrumentId: order.instrumentId, now: nowText });
      if (!instrument || instrument.isSuspended) return 'INSTRUMENT_SUSPENDED';
      if (!['WORKING', 'PARTIALLY_FILLED'].includes(order.status) || new Date(order.expiresAt) <= now) return 'SKIPPED';
      const executionKey = `quote:${quote.quoteId}`;
      if (await executionRepository.fillExists(connection, { orderId: order.orderId, executionKey })) return 'ALREADY_FILLED_FROM_QUOTE';

      const priceMinor = order.side === 'BUY' ? quote.askMinor : quote.bidMinor;
      const crosses = order.side === 'BUY' ? priceMinor <= order.limitPriceMinor : priceMinor >= order.limitPriceMinor;
      if (!crosses) return 'NO_MATCH';

      const reservation = await executionRepository.lockReservation(connection, order.orderId);
      const remaining = order.quantity - order.filledQuantity;
      const offered = liquidityShares({
        minLots: policy.minLotsPerTick,
        maxLots: policy.maxLotsPerTick,
        lotSize: order.lotSize,
        random: draw('liquidity', quote.quoteId, order.orderId),
      });
      const quantity = Math.min(remaining, offered);

      if (order.side === 'SELL' && (!position || position.totalQuantity < quantity)) {
        logger.error({ event: 'sell_without_shares', orderId: order.orderId });
        return 'SKIPPED';
      }
      const money = fillAccounting({ side: order.side, quantity, priceMinor, feeRules: order.feeRules, position });
      if (money.feesExceedValue) {
        logger.warn({ event: 'fill_skipped_fees_exceed_value', orderId: order.orderId, quantity });
        return 'FEES_EXCEED_VALUE';
      }

      // BUY: actual cost + hold for the rest must still fit (fee rounding can differ by a few sen).
      let newHoldMinor = 0n;
      if (order.side === 'BUY') {
        newHoldMinor = remainingBuyHold({ remainingQuantity: remaining - quantity, limitPriceMinor: order.limitPriceMinor, buyRates: order.feeRules.buy });
        const cash = computeCashView(await ledgerRepository.readCashParts(connection, run));
        if (cash.buyingPower + reservation.reservedCashMinor - money.costMinor - newHoldMinor < 0n) {
          logger.warn({ event: 'fill_skipped_insufficient_cash', orderId: order.orderId });
          return 'INSUFFICIENT_CASH';
        }
      }

      // T+2: the due trading day must exist in the calendar, otherwise nothing is filled.
      const dueSession = await marketRepository.findDueSession(connection, { venueId: order.venueId, tradeDate: order.sessionDate, settlementDays: order.settlementDays });
      if (!dueSession) {
        logger.error({ event: 'settlement_calendar_missing', orderId: order.orderId, tradeDate: order.sessionDate });
        return 'CALENDAR_MISSING';
      }

      const fillId = await executionRepository.insertFill(connection, { orderId: order.orderId, executionKey, quantity, priceMinor, executedAt: nowText, quoteId: quote.quoteId });
      for (const fee of money.fees) {
        await executionRepository.insertFillCharge(connection, {
          fillId,
          code: fee.code,
          amountMinor: fee.amountMinor,
          detail: { base: minorToMoney(money.grossMinor), rate: fee.rate, rounding: 'HALF_UP_2', ...(fee.limit ? { applied: fee.limit } : {}) },
        });
      }
      const journalId = await ledgerRepository.postJournal(connection, {
        paperRunId: order.paperRunId,
        eventKey: `fill:${fillId}:trade`,
        eventType: 'TRADE',
        effectiveAt: nowText,
        lines: money.lines,
      });
      await executionRepository.setFillJournal(connection, { fillId, journalId });

      if (order.side === 'BUY') {
        // Bought shares can be sold at once; they count as settled only at T+2.
        if (position) {
          await positionsRepository.updatePosition(connection, {
            positionId: position.positionId,
            totalQuantity: position.totalQuantity + quantity,
            settledQuantity: position.settledQuantity,
            costBasisMinor: position.costBasisMinor + money.costMinor,
            realizedPnlMinor: position.realizedPnlMinor,
            now: nowText,
          });
        } else {
          await positionsRepository.insertPosition(connection, { paperRunId: order.paperRunId, instrumentId: order.instrumentId, totalQuantity: quantity, settledQuantity: 0, costBasisMinor: money.costMinor, now: nowText });
        }
        await executionRepository.updateReservation(connection, { reservationId: reservation.reservationId, reservedCashMinor: newHoldMinor, reservedQuantity: 0 });
      } else {
        // Sold shares leave the total at once, so they can never be sold twice. Settled shares go first.
        await positionsRepository.updatePosition(connection, {
          positionId: position.positionId,
          totalQuantity: position.totalQuantity - quantity,
          settledQuantity: Math.max(position.settledQuantity - quantity, 0),
          costBasisMinor: position.costBasisMinor - money.allocatedMinor,
          realizedPnlMinor: position.realizedPnlMinor + money.pnlMinor,
          now: nowText,
        });
        await executionRepository.updateReservation(connection, { reservationId: reservation.reservationId, reservedCashMinor: 0n, reservedQuantity: reservation.reservedQuantity - quantity });
      }

      await executionRepository.insertSettlement(connection, {
        fillId,
        dueSessionId: dueSession.sessionId,
        dueAt: toDbTimestamp(settlementDueAt({ sessionDate: dueSession.sessionDate, settlementLocalMinute: run.policy.settlementLocalMinute })),
      });

      const filledNow = order.filledQuantity + quantity;
      const status = filledNow >= order.quantity ? 'FILLED' : 'PARTIALLY_FILLED';
      if (!(await executionRepository.updateOrderStatus(connection, { orderId: order.orderId, expectedVersion: order.version, status }))) {
        throw new Error('ORDER_VERSION_CHANGED'); // roll back everything; try again next tick
      }
      await tradingRepository.addOrderEvent(connection, {
        orderId: order.orderId,
        eventKey: `fill:${fillId}`,
        eventType: status === 'FILLED' ? 'FILL' : 'PARTIAL_FILL',
        occurredAt: nowText,
        payload: { fillId, quantity, price: minorToMoney(priceMinor), filledQuantity: filledNow },
      });
      await marketDataRepository.addDailyBarVolume(connection, {
        instrumentId: order.instrumentId,
        datasetId: marketConfig.datasetId,
        sessionId: ref.sessionId,
        quantity,
        valueMinor: money.grossMinor,
      });
      await outboxRepository.addEvent(connection, {
        aggregateType: 'trade_order',
        aggregateKey: order.orderId,
        eventType: status === 'FILLED' ? 'order.filled' : 'order.partially_filled',
        dedupeKey: `order.fill:${fillId}`,
        payload: { orderId: order.orderId, fillId, accountId: ref.accountId, paperRunId: order.paperRunId, quantity, price: minorToMoney(priceMinor) },
        availableAt: nowText,
      });
      return status === 'FILLED' ? 'FILLED' : 'PARTIAL';
    });
  }

  return {
    name: 'matching',

    async run() {
      const now = clock.now();
      const nowText = toDbTimestamp(now);
      const setup = await db.withConnection(async (connection) => {
        const day = await loadMarketDay(connection, { marketRepository, venueId: marketConfig.venueId, now });
        if (!day?.phase?.allowsMatching) return null;
        const policy = await marketDataRepository.findActivePolicy(connection);
        if (!policy) return null;
        const sessionId = day.session.sessionId;
        const tradable = new Set((await marketDataRepository.listTradableInstruments(connection, { venueId: marketConfig.venueId, now: nowText })).map((i) => i.instrumentId));
        // The newest fresh quote of every instrument that has open orders (fills only from quotes of
        // our own dataset). Orders of an instrument without one are only counted (OPS-01).
        const open = await executionRepository.countMatchingOrdersByInstrument(connection, { sessionId, onlyAccountId });
        const quotes = new Map();
        let noFreshQuote = 0;
        for (const [instrumentId, count] of open) {
          const quote = await marketDataRepository.findLatestQuote(connection, { instrumentId, datasetId: marketConfig.datasetId, now: nowText });
          const fresh = quote && quote.datasetId === marketConfig.datasetId && quote.tradingStatus === 'TRADING' && quote.bidMinor !== null && quote.askMinor !== null &&
            (now.getTime() - new Date(quote.observedAt).getTime()) / 1000 <= policy.maxQuoteAgeSeconds;
          if (fresh && tradable.has(instrumentId)) quotes.set(instrumentId, quote);
          else noFreshQuote += count;
        }
        const orders = await executionRepository.listMatchableOrders(connection, {
          sessionId,
          quotes: [...quotes].map(([instrumentId, quote]) => ({ instrumentId, quoteId: quote.quoteId, bidMinor: quote.bidMinor, askMinor: quote.askMinor })),
          limit: batchSize,
          onlyAccountId,
        });
        return { policy, orders, quotes, noFreshQuote };
      });
      if (!setup) return { fills: 0 };

      // Besides fills, count the reasons orders could NOT fill, so the worker heartbeat shows them
      // (OPS-01 stale quotes, TRADE-12 cash, TRADE-13 calendar). A calendar gap is also logged as an error.
      const result = { fills: 0, noFreshQuote: setup.noFreshQuote, insufficientCash: 0, calendarMissing: 0, failed: 0 };
      for (const ref of setup.orders) {
        const quote = setup.quotes.get(ref.instrumentId);
        try {
          const outcome = await fillOne(ref, quote, setup.policy);
          if (outcome === 'FILLED' || outcome === 'PARTIAL') result.fills += 1;
          else if (outcome === 'INSUFFICIENT_CASH') result.insufficientCash += 1;
          else if (outcome === 'CALENDAR_MISSING') result.calendarMissing += 1;
        } catch (error) {
          result.failed += 1;
          logger.error({ event: 'fill_failed', orderId: ref.orderId, code: error.code ?? error.message });
        }
      }
      return result;
    },
  };
}
