/**
 * SQL the worker uses to execute orders (developer guide 3.3: the trading module owns orders,
 * reservations, fills, charges and settlements): orders to process, locks, status changes, fills,
 * fill charges and T+2 settlements. Placing and cancelling orders through the API is in
 * trading.repository.js. Repository rules as everywhere: connection from the caller, bind
 * variables only, no commits. Money is written as whole sen (`:xSen / 100`).
 */
import { returningId } from '../../db/oracle.js';
import { dbToMinor, minorToBind } from '../../shared/money.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const parseJson = (text) => (text ? JSON.parse(text) : null);

/** Columns that identify an order and the run it belongs to (what the lock order needs). */
const ORDER_REF_COLUMNS = `o.order_id, o.account_id, a.user_id, o.paper_run_id, o.instrument_id, o.side, o.status,
  o.session_id, ${tsText('o.expires_at')} AS expires_at`;

function mapOrderRef(row) {
  return {
    orderId: toId(row.ORDER_ID),
    accountId: toId(row.ACCOUNT_ID),
    userId: toId(row.USER_ID),
    paperRunId: toId(row.PAPER_RUN_ID),
    instrumentId: toId(row.INSTRUMENT_ID),
    side: row.SIDE,
    status: row.STATUS,
    sessionId: toId(row.SESSION_ID),
    expiresAt: row.EXPIRES_AT,
  };
}

export const executionRepository = {
  /** Orders in the given states, optionally only for one session, oldest first (UNKNOWN included when asked). */
  async listOrders(connection, { statuses, sessionId, limit, onlyAccountId = null }) {
    const binds = Object.fromEntries(statuses.map((status, i) => [`s${i}`, status]));
    const result = await connection.execute(
      `SELECT ${ORDER_REF_COLUMNS}
         FROM bns_trade_order o JOIN bns_investment_account a ON a.account_id = o.account_id
        WHERE o.status IN (${statuses.map((_, i) => `:s${i}`).join(', ')})
          AND (:sessionId IS NULL OR o.session_id = :sessionId)
          AND (:onlyAccountId IS NULL OR o.account_id = :onlyAccountId)
        ORDER BY o.submitted_at, o.order_id
        FETCH FIRST :limit ROWS ONLY`,
      { ...binds, sessionId: sessionId ?? null, limit, onlyAccountId },
    );
    return result.rows.map(mapOrderRef);
  },

  /** How many orders of a session are open for matching (WORKING or PARTIALLY_FILLED), per instrument. */
  async countMatchingOrdersByInstrument(connection, { sessionId, onlyAccountId = null }) {
    const result = await connection.execute(
      `SELECT instrument_id, COUNT(*) AS n
         FROM bns_trade_order
        WHERE status IN ('WORKING', 'PARTIALLY_FILLED') AND session_id = :sessionId
          AND (:onlyAccountId IS NULL OR account_id = :onlyAccountId)
        GROUP BY instrument_id`,
      { sessionId, onlyAccountId },
    );
    return new Map(result.rows.map((row) => [toId(row.INSTRUMENT_ID), toCount(row.N)]));
  },

  /**
   * The open orders of a session that the given quotes can fill: a BUY whose limit is at or above
   * the ask, a SELL whose limit is at or below the bid, and not filled from that quote yet. Oldest
   * first, at most `limit`. An order the quote cannot fill is never returned, so it cannot take a
   * place in the batch from a newer order that can fill (guide 9.6).
   * @param {{ instrumentId: number, quoteId: number, bidMinor: bigint, askMinor: bigint }[]} args.quotes
   */
  async listMatchableOrders(connection, { sessionId, quotes, limit, onlyAccountId = null }) {
    if (quotes.length === 0) return [];
    const binds = {};
    const conditions = quotes.map((quote, i) => {
      Object.assign(binds, {
        [`i${i}`]: quote.instrumentId,
        [`ask${i}`]: minorToBind(quote.askMinor),
        [`bid${i}`]: minorToBind(quote.bidMinor),
        [`key${i}`]: `quote:${quote.quoteId}`,
      });
      return `(o.instrument_id = :i${i}
               AND ((o.side = 'BUY' AND o.limit_price >= :ask${i} / 100) OR (o.side = 'SELL' AND o.limit_price <= :bid${i} / 100))
               AND NOT EXISTS (SELECT 1 FROM bns_execution_fill f WHERE f.order_id = o.order_id AND f.execution_key = :key${i}))`;
    });
    const result = await connection.execute(
      `SELECT ${ORDER_REF_COLUMNS}
         FROM bns_trade_order o JOIN bns_investment_account a ON a.account_id = o.account_id
        WHERE o.status IN ('WORKING', 'PARTIALLY_FILLED') AND o.session_id = :sessionId
          AND (:onlyAccountId IS NULL OR o.account_id = :onlyAccountId)
          AND (${conditions.join('\n               OR ')})
        ORDER BY o.submitted_at, o.order_id
        FETCH FIRST :limit ROWS ONLY`,
      { ...binds, sessionId, onlyAccountId, limit },
    );
    return result.rows.map(mapOrderRef);
  },

  /** Open orders whose DAY validity has ended. */
  async listExpiredOrders(connection, { now, limit, onlyAccountId = null }) {
    const result = await connection.execute(
      `SELECT ${ORDER_REF_COLUMNS}
         FROM bns_trade_order o JOIN bns_investment_account a ON a.account_id = o.account_id
        WHERE o.status IN ('QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED')
          AND o.expires_at <= ${tsParam('now')}
          AND (:onlyAccountId IS NULL OR o.account_id = :onlyAccountId)
        ORDER BY o.expires_at, o.order_id
        FETCH FIRST :limit ROWS ONLY`,
      { now, limit, onlyAccountId },
    );
    return result.rows.map(mapOrderRef);
  },

  /**
   * Locks one order (lock order step 4) and returns everything the worker needs: amounts, filled
   * quantity, its session date, the settlement days of its rule and its frozen fee schedule.
   */
  async lockOrder(connection, orderId) {
    const result = await connection.execute(
      `SELECT o.order_id, o.status, o.version, o.side, o.quantity, o.limit_price, o.instrument_id, o.paper_run_id,
              o.client_order_key, TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date, ${tsText('o.expires_at')} AS expires_at,
              i.venue_id, r.settlement_days, r.lot_size, fs.rules AS fee_rules, o.last_confirmed_status,
              (SELECT NVL(SUM(f.quantity), 0) FROM bns_execution_fill f WHERE f.order_id = o.order_id) AS filled_quantity,
              (SELECT COUNT(*) FROM bns_order_event e WHERE e.order_id = o.order_id AND e.event_type = 'ACK') AS ack_events
         FROM bns_trade_order o
         JOIN bns_trading_session s ON s.session_id = o.session_id
         JOIN bns_instrument i ON i.instrument_id = o.instrument_id
         JOIN bns_instrument_rule r ON r.instrument_rule_id = o.instrument_rule_id
         JOIN bns_fee_schedule fs ON fs.fee_schedule_id = o.fee_schedule_id
        WHERE o.order_id = :orderId
          FOR UPDATE OF o.status`,
      { orderId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      orderId: toId(row.ORDER_ID),
      status: row.STATUS,
      version: toCount(row.VERSION),
      side: row.SIDE,
      quantity: toCount(row.QUANTITY),
      limitPriceMinor: dbToMinor(row.LIMIT_PRICE),
      instrumentId: toId(row.INSTRUMENT_ID),
      paperRunId: toId(row.PAPER_RUN_ID),
      sessionDate: row.SESSION_DATE,
      expiresAt: row.EXPIRES_AT,
      venueId: toId(row.VENUE_ID),
      settlementDays: toCount(row.SETTLEMENT_DAYS),
      lotSize: toCount(row.LOT_SIZE),
      feeRules: parseJson(row.FEE_RULES),
      filledQuantity: toCount(row.FILLED_QUANTITY),
      lastConfirmedStatus: row.LAST_CONFIRMED_STATUS,
      acknowledged: toCount(row.ACK_EVENTS) > 0,
    };
  },

  /**
   * Moves an order to a new status. Only works when the version still matches, so a change made
   * in between is never overwritten. Returns true on success.
   */
  async updateOrderStatus(connection, { orderId, expectedVersion, status, terminalReasonCode = null }) {
    const result = await connection.execute(
      `UPDATE bns_trade_order
          SET status = :status, version = version + 1,
              terminal_reason_code = NVL(:terminalReasonCode, terminal_reason_code)
        WHERE order_id = :orderId AND version = :expectedVersion`,
      { orderId, expectedVersion, status, terminalReasonCode },
    );
    return result.rowsAffected === 1;
  },

  async fillExists(connection, { orderId, executionKey }) {
    const result = await connection.execute(
      'SELECT COUNT(*) AS n FROM bns_execution_fill WHERE order_id = :orderId AND execution_key = :executionKey',
      { orderId, executionKey },
    );
    return toCount(result.rows[0].N) > 0;
  },

  /** Locks an order's reservation (lock order step 5). */
  async lockReservation(connection, orderId) {
    const result = await connection.execute(
      `SELECT order_reservation_id, reserved_cash, reserved_quantity, status
         FROM bns_order_reservation WHERE order_id = :orderId FOR UPDATE`,
      { orderId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      reservationId: toId(row.ORDER_RESERVATION_ID),
      reservedCashMinor: dbToMinor(row.RESERVED_CASH),
      reservedQuantity: toCount(row.RESERVED_QUANTITY),
      status: row.STATUS,
    };
  },

  /** Sets what the reservation still holds; RELEASED when nothing is held any more. */
  async updateReservation(connection, { reservationId, reservedCashMinor, reservedQuantity }) {
    const released = reservedCashMinor === 0n && reservedQuantity === 0;
    await connection.execute(
      `UPDATE bns_order_reservation
          SET reserved_cash = :cashSen / 100, reserved_quantity = :reservedQuantity,
              status = :status, version = version + 1
        WHERE order_reservation_id = :reservationId`,
      { reservationId, cashSen: minorToBind(reservedCashMinor), reservedQuantity, status: released ? 'RELEASED' : 'ACTIVE' },
    );
  },

  async insertFill(connection, { orderId, executionKey, quantity, priceMinor, executedAt, quoteId }) {
    const result = await connection.execute(
      `INSERT INTO bns_execution_fill (order_id, execution_key, quantity, price, executed_at, quote_id)
       VALUES (:orderId, :executionKey, :quantity, :priceSen / 100, ${tsParam('executedAt')}, :quoteId)
       RETURNING fill_id INTO :id`,
      { orderId, executionKey, quantity, priceSen: minorToBind(priceMinor), executedAt, quoteId, id: returningId() },
    );
    return toId(result.outBinds.id[0]);
  },

  async setFillJournal(connection, { fillId, journalId }) {
    await connection.execute('UPDATE bns_execution_fill SET trade_journal_id = :journalId WHERE fill_id = :fillId', { fillId, journalId });
  },

  async insertFillCharge(connection, { fillId, code, amountMinor, detail }) {
    await connection.execute(
      `INSERT INTO bns_fill_charge (fill_id, charge_code, currency, amount, calculation_detail)
       VALUES (:fillId, :code, 'IDR', :amountSen / 100, :detail)`,
      { fillId, code, amountSen: minorToBind(amountMinor), detail: JSON.stringify(detail) },
    );
  },

  async insertSettlement(connection, { fillId, dueSessionId, dueAt }) {
    await connection.execute(
      `INSERT INTO bns_trade_settlement (fill_id, due_session_id, due_at, status)
       VALUES (:fillId, :dueSessionId, ${tsParam('dueAt')}, 'PENDING')`,
      { fillId, dueSessionId, dueAt },
    );
  },

  /** PENDING settlements that are due, with what is needed to lock their run. Oldest first. */
  async listDueSettlements(connection, { now, limit, onlyAccountId = null }) {
    const result = await connection.execute(
      `SELECT st.trade_settlement_id, f.fill_id, f.quantity, f.trade_journal_id, o.order_id, o.side, o.instrument_id,
              o.paper_run_id, o.account_id, a.user_id
         FROM bns_trade_settlement st
         JOIN bns_execution_fill f ON f.fill_id = st.fill_id
         JOIN bns_trade_order o ON o.order_id = f.order_id
         JOIN bns_investment_account a ON a.account_id = o.account_id
        WHERE st.status = 'PENDING' AND st.due_at <= ${tsParam('now')}
          AND (:onlyAccountId IS NULL OR o.account_id = :onlyAccountId)
        ORDER BY st.due_at, st.trade_settlement_id
        FETCH FIRST :limit ROWS ONLY`,
      { now, limit, onlyAccountId },
    );
    return result.rows.map((row) => ({
      settlementId: toId(row.TRADE_SETTLEMENT_ID),
      fillId: toId(row.FILL_ID),
      quantity: toCount(row.QUANTITY),
      tradeJournalId: toId(row.TRADE_JOURNAL_ID),
      orderId: toId(row.ORDER_ID),
      side: row.SIDE,
      instrumentId: toId(row.INSTRUMENT_ID),
      paperRunId: toId(row.PAPER_RUN_ID),
      accountId: toId(row.ACCOUNT_ID),
      userId: toId(row.USER_ID),
    }));
  },

  /** Locks a settlement and returns its status (lock order: after the run and position). */
  async lockSettlement(connection, settlementId) {
    const result = await connection.execute(
      'SELECT status FROM bns_trade_settlement WHERE trade_settlement_id = :settlementId FOR UPDATE',
      { settlementId },
    );
    return result.rows[0]?.STATUS ?? null;
  },

  /** Shares of one instrument bought in a run whose purchase has not settled, without one settlement. */
  async sumWaitingBuys(connection, { paperRunId, instrumentId, exceptSettlementId }) {
    const result = await connection.execute(
      `SELECT NVL(SUM(f.quantity), 0) AS quantity
         FROM bns_trade_settlement st
         JOIN bns_execution_fill f ON f.fill_id = st.fill_id
         JOIN bns_trade_order o ON o.order_id = f.order_id
        WHERE o.paper_run_id = :paperRunId AND o.instrument_id = :instrumentId AND o.side = 'BUY'
          AND st.status <> 'SETTLED' AND st.trade_settlement_id <> :exceptSettlementId`,
      { paperRunId, instrumentId, exceptSettlementId },
    );
    return toCount(result.rows[0].QUANTITY);
  },

  async markSettled(connection, { settlementId, journalId, now }) {
    await connection.execute(
      `UPDATE bns_trade_settlement
          SET status = 'SETTLED', settled_at = ${tsParam('now')}, settlement_journal_id = :journalId
        WHERE trade_settlement_id = :settlementId AND status = 'PENDING'`,
      { settlementId, journalId, now },
    );
  },
};
