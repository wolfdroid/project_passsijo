/**
 * SQL for orders, order events, reservations and the market facts an order needs.
 * Repository rules: connection from the service, bind variables only, no commits.
 */
import { returningId } from '../../db/oracle.js';
import { dbToMinor, minorToBind, minorToMoney, normalizeDecimal } from '../../shared/money.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const parseJson = (text) => (text ? JSON.parse(text) : null);

/** `AND status IN (:s0, :s1, ...)` for a list of statuses (no condition for an empty list). */
function statusFilter(statuses, column = 'status') {
  if (!statuses?.length) return { sql: '', binds: {} };
  return {
    sql: `AND ${column} IN (${statuses.map((_, i) => `:s${i}`).join(', ')})`,
    binds: Object.fromEntries(statuses.map((status, i) => [`s${i}`, status])),
  };
}

const ORDER_SELECT = `
  SELECT o.order_id, o.account_id, o.paper_run_id, o.instrument_id, i.symbol, o.side, o.order_type, o.quantity,
         o.limit_price, o.time_in_force, o.status, o.version, o.client_order_key,
         TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date,
         ${tsText('o.expires_at')} AS expires_at, ${tsText('o.submitted_at')} AS submitted_at,
         ${tsText('o.queued_at')} AS queued_at, ${tsText('o.cancel_requested_at')} AS cancel_requested_at,
         o.terminal_reason_code,
         (SELECT NVL(SUM(f.quantity), 0) FROM bns_execution_fill f WHERE f.order_id = o.order_id) AS filled_quantity
    FROM bns_trade_order o
    JOIN bns_investment_account a ON a.account_id = o.account_id
    JOIN bns_instrument i ON i.instrument_id = o.instrument_id
    JOIN bns_trading_session s ON s.session_id = o.session_id`;

function mapOrder(row) {
  return {
    orderId: toId(row.ORDER_ID),
    accountId: toId(row.ACCOUNT_ID),
    paperRunId: toId(row.PAPER_RUN_ID),
    instrumentId: toId(row.INSTRUMENT_ID),
    symbol: row.SYMBOL,
    side: row.SIDE,
    orderType: row.ORDER_TYPE,
    quantity: toCount(row.QUANTITY),
    limitPrice: normalizeDecimal(row.LIMIT_PRICE),
    timeInForce: row.TIME_IN_FORCE,
    status: row.STATUS,
    version: toCount(row.VERSION),
    sessionDate: row.SESSION_DATE,
    expiresAt: row.EXPIRES_AT,
    submittedAt: row.SUBMITTED_AT,
    queuedAt: row.QUEUED_AT,
    cancelRequestedAt: row.CANCEL_REQUESTED_AT,
    terminalReasonCode: row.TERMINAL_REASON_CODE,
    filledQuantity: toCount(row.FILLED_QUANTITY),
  };
}

const POSITION_SELECT = `
  SELECT position_id, total_quantity
    FROM bns_position
   WHERE paper_run_id = :paperRunId AND instrument_id = :instrumentId`;

const mapPosition = (row) =>
  row ? { positionId: toId(row.POSITION_ID), totalQuantity: toCount(row.TOTAL_QUANTITY) } : null;

export const tradingRepository = {
  /**
   * The instrument, the rule version in force at `now`, and whether a suspension is in force.
   * Returns null when the instrument does not exist.
   */
  async findInstrumentForOrder(connection, { instrumentId, now }) {
    const result = await connection.execute(
      `SELECT i.instrument_id, i.symbol, i.status, i.venue_id,
              r.instrument_rule_id, r.lot_size, r.settlement_days, r.price_step_rules, r.price_limit_method, r.price_limit_parameters,
              (SELECT COUNT(*) FROM bns_instrument_suspension su
                WHERE su.instrument_id = i.instrument_id AND su.starts_at <= ${tsParam('now')}
                  AND (su.ends_at IS NULL OR su.ends_at > ${tsParam('now')})) AS active_suspensions
         FROM bns_instrument i
         LEFT JOIN bns_instrument_rule r
           ON r.instrument_id = i.instrument_id
          AND r.effective_from <= ${tsParam('now')}
          AND (r.effective_to IS NULL OR r.effective_to > ${tsParam('now')})
        WHERE i.instrument_id = :instrumentId`,
      { instrumentId, now },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      instrumentId: toId(row.INSTRUMENT_ID),
      symbol: row.SYMBOL,
      status: row.STATUS,
      venueId: toId(row.VENUE_ID),
      isSuspended: row.STATUS !== 'ACTIVE' || toCount(row.ACTIVE_SUSPENSIONS) > 0,
      rule: row.INSTRUMENT_RULE_ID
        ? {
            instrumentRuleId: toId(row.INSTRUMENT_RULE_ID),
            lotSize: toCount(row.LOT_SIZE),
            settlementDays: toCount(row.SETTLEMENT_DAYS),
            stepRules: parseJson(row.PRICE_STEP_RULES),
            limitMethod: row.PRICE_LIMIT_METHOD,
            limitParameters: parseJson(row.PRICE_LIMIT_PARAMETERS),
          }
        : null,
    };
  },

  /** The newest version of the named fee schedule that is already in force. */
  async findCurrentFeeSchedule(connection, { name, now }) {
    const result = await connection.execute(
      `SELECT fee_schedule_id, version, rules
         FROM bns_fee_schedule
        WHERE name = :name AND effective_from <= ${tsParam('now')}
        ORDER BY effective_from DESC, version DESC
        FETCH FIRST 1 ROWS ONLY`,
      { name, now },
    );
    const row = result.rows[0];
    return row ? { feeScheduleId: toId(row.FEE_SCHEDULE_ID), version: toCount(row.VERSION), rules: parseJson(row.RULES) } : null;
  },

  /** The first trading day (market opens) after `afterDate` ("YYYY-MM-DD"), or null. */
  async findNextTradingSession(connection, { venueId, afterDate }) {
    const result = await connection.execute(
      `SELECT session_id, TO_CHAR(session_date, 'YYYY-MM-DD') AS session_date,
              ${tsText('opens_at')} AS opens_at, ${tsText('closes_at')} AS closes_at
         FROM bns_trading_session
        WHERE venue_id = :venueId AND session_date > TO_DATE(:afterDate, 'YYYY-MM-DD') AND opens_at IS NOT NULL
        ORDER BY session_date
        FETCH FIRST 1 ROWS ONLY`,
      { venueId, afterDate },
    );
    const row = result.rows[0];
    return row ? { sessionId: toId(row.SESSION_ID), sessionDate: row.SESSION_DATE, opensAt: row.OPENS_AT, closesAt: row.CLOSES_AT } : null;
  },

  /**
   * The price that daily limits are based on, for a session:
   * 1. the session's daily bar (its limit reference price, or previous close), if one exists;
   * 2. otherwise the newest synthetic quote's last price.
   * Returns null when neither exists.
   */
  async findReferencePrice(connection, { instrumentId, sessionId, datasetId }) {
    const bar = await connection.execute(
      `SELECT NVL(limit_reference_price, previous_close) AS reference_price, market_daily_bar_id, revision_no
         FROM bns_market_daily_bar
        WHERE instrument_id = :instrumentId AND dataset_id = :datasetId AND session_id = :sessionId
          AND NVL(limit_reference_price, previous_close) IS NOT NULL
        ORDER BY revision_no DESC
        FETCH FIRST 1 ROWS ONLY`,
      { instrumentId, datasetId, sessionId },
    );
    if (bar.rows[0]) {
      const row = bar.rows[0];
      return { priceMinor: dbToMinor(row.REFERENCE_PRICE), source: 'DAILY_BAR', dailyBarId: toId(row.MARKET_DAILY_BAR_ID), revisionNo: toCount(row.REVISION_NO) };
    }
    const quote = await connection.execute(
      `SELECT last_price, quote_id, ${tsText('observed_at')} AS observed_at FROM bns_market_quote
        WHERE instrument_id = :instrumentId AND dataset_id = :datasetId
        ORDER BY observed_at DESC, source_sequence DESC NULLS LAST, quote_id DESC
        FETCH FIRST 1 ROWS ONLY`,
      { instrumentId, datasetId },
    );
    const row = quote.rows[0];
    return row ? { priceMinor: dbToMinor(row.LAST_PRICE), source: 'LAST_QUOTE', quoteId: toId(row.QUOTE_ID), observedAt: row.OBSERVED_AT } : null;
  },

  /** Locks the run's position in one instrument (lock order step 3). Returns null if none. */
  async lockPosition(connection, { paperRunId, instrumentId }) {
    const result = await connection.execute(`${POSITION_SELECT} FOR UPDATE`, { paperRunId, instrumentId });
    return mapPosition(result.rows[0]);
  },

  /** The same position without a lock (for an estimate). Returns null if none. */
  async findPosition(connection, { paperRunId, instrumentId }) {
    const result = await connection.execute(POSITION_SELECT, { paperRunId, instrumentId });
    return mapPosition(result.rows[0]);
  },

  /** Shares already held for open SELL orders on a position. */
  async sumActiveSellReservations(connection, positionId) {
    const result = await connection.execute(
      `SELECT NVL(SUM(reserved_quantity), 0) AS total FROM bns_order_reservation WHERE position_id = :positionId AND status = 'ACTIVE'`,
      { positionId },
    );
    return toCount(result.rows[0].TOTAL);
  },

  /** Inserts a new LIMIT DAY order (version 1) and returns its id. */
  async insertOrder(connection, order) {
    const result = await connection.execute(
      `INSERT INTO bns_trade_order (account_id, paper_run_id, instrument_id, instrument_rule_id, fee_schedule_id, client_order_key,
                                    side, order_type, quantity, limit_price, status, submitted_at, version, time_in_force,
                                    session_id, expires_at, queued_at)
       VALUES (:accountId, :paperRunId, :instrumentId, :instrumentRuleId, :feeScheduleId, :clientOrderKey,
               :side, 'LIMIT', :quantity, :limitPriceSen / 100, :status, ${tsParam('submittedAt')}, 1, 'DAY',
               :sessionId, ${tsParam('expiresAt')}, ${order.status === 'QUEUED' ? tsParam('submittedAt') : 'NULL'})
       RETURNING order_id INTO :id`,
      {
        accountId: order.accountId,
        paperRunId: order.paperRunId,
        instrumentId: order.instrumentId,
        instrumentRuleId: order.instrumentRuleId,
        feeScheduleId: order.feeScheduleId,
        clientOrderKey: order.clientOrderKey,
        side: order.side,
        quantity: order.quantity,
        limitPriceSen: minorToBind(order.limitPriceMinor),
        status: order.status,
        submittedAt: order.submittedAt,
        sessionId: order.sessionId,
        expiresAt: order.expiresAt,
        id: returningId(),
      },
    );
    return toId(result.outBinds.id[0]);
  },

  /**
   * Appends an event to the order's history with the next sequence number.
   * Call while the order is locked (or just created) so two events never get the same number.
   */
  async addOrderEvent(connection, { orderId, eventKey, eventType, occurredAt, reasonCode, payload }) {
    await connection.execute(
      `INSERT INTO bns_order_event (order_id, event_key, sequence_no, event_type, occurred_at, reason_code, payload)
       SELECT :orderId, :eventKey, NVL(MAX(sequence_no), 0) + 1, :eventType, ${tsParam('occurredAt')}, :reasonCode, :payload
         FROM bns_order_event WHERE order_id = :orderId`,
      { orderId, eventKey, eventType, occurredAt, reasonCode: reasonCode ?? null, payload: JSON.stringify({ ...payload, sim: true }) },
    );
  },

  /**
   * Holds cash (BUY: cashAccountId + reservedMinor) or shares (SELL: positionId + reservedQuantity).
   * The initial_* columns keep what was held at placement; reserved_* go down as fills use them.
   */
  async insertReservation(connection, { orderId, cashAccountId, positionId, reservedMinor, reservedQuantity }) {
    await connection.execute(
      `INSERT INTO bns_order_reservation (order_id, cash_account_id, position_id, reserved_cash, reserved_quantity, status,
                                          initial_reserved_cash, initial_reserved_quantity)
       VALUES (:orderId, :cashAccountId, :positionId, :reservedSen / 100, :reservedQuantity, 'ACTIVE', :reservedSen / 100, :reservedQuantity)`,
      {
        orderId,
        cashAccountId: cashAccountId ?? null,
        positionId: positionId ?? null,
        reservedSen: minorToBind(reservedMinor ?? 0n),
        reservedQuantity: reservedQuantity ?? 0,
      },
    );
  },

  /** One order of the user, or null (another user's order looks exactly like a missing one). */
  async findOrderForUser(connection, { orderId, userId }) {
    const result = await connection.execute(`${ORDER_SELECT} WHERE o.order_id = :orderId AND a.user_id = :userId`, { orderId, userId });
    return result.rows[0] ? mapOrder(result.rows[0]) : null;
  },

  /** Locks one order row (lock order step 4) and returns its current state. */
  async lockOrder(connection, orderId) {
    const result = await connection.execute(
      'SELECT order_id, status, version FROM bns_trade_order WHERE order_id = :orderId FOR UPDATE',
      { orderId },
    );
    const row = result.rows[0];
    return row ? { orderId: toId(row.ORDER_ID), status: row.STATUS, version: toCount(row.VERSION) } : null;
  },

  /** How many orders of one run have one of `statuses` (all of them when the list is empty). */
  async countOrders(connection, { accountId, paperRunId, statuses }) {
    const filter = statusFilter(statuses);
    const result = await connection.execute(
      `SELECT COUNT(*) AS n FROM bns_trade_order
        WHERE account_id = :accountId AND paper_run_id = :paperRunId ${filter.sql}`,
      { accountId, paperRunId, ...filter.binds },
    );
    return toCount(result.rows[0].N);
  },

  /** All orders of one run, and how many of them have one of `finalStatuses` (for the list tabs). */
  async countOrdersByGroup(connection, { accountId, paperRunId, finalStatuses }) {
    const filter = statusFilter(finalStatuses).sql.replace('AND status IN', 'status IN');
    const result = await connection.execute(
      `SELECT COUNT(*) AS total, COUNT(CASE WHEN ${filter} THEN 1 END) AS finished
         FROM bns_trade_order WHERE account_id = :accountId AND paper_run_id = :paperRunId`,
      { accountId, paperRunId, ...statusFilter(finalStatuses).binds },
    );
    return { all: toCount(result.rows[0].TOTAL), finished: toCount(result.rows[0].FINISHED) };
  },

  /** Orders of one run, newest first (order id breaks ties so paging is stable). */
  async listOrders(connection, { accountId, paperRunId, statuses, offset, limit }) {
    const filter = statusFilter(statuses, 'o.status');
    const result = await connection.execute(
      `${ORDER_SELECT}
        WHERE o.account_id = :accountId AND o.paper_run_id = :paperRunId ${filter.sql}
        ORDER BY o.submitted_at DESC NULLS LAST, o.order_id DESC
       OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { accountId, paperRunId, ...filter.binds, offset, limit },
    );
    return result.rows.map(mapOrder);
  },

  async listOrderEvents(connection, orderId) {
    const result = await connection.execute(
      `SELECT sequence_no, event_type, ${tsText('occurred_at')} AS occurred_at, reason_code
         FROM bns_order_event WHERE order_id = :orderId ORDER BY sequence_no`,
      { orderId },
    );
    return result.rows.map((row) => ({
      sequenceNo: toCount(row.SEQUENCE_NO),
      eventType: row.EVENT_TYPE,
      occurredAt: row.OCCURRED_AT,
      reasonCode: row.REASON_CODE,
    }));
  },

  /** The fee lines of every fill of an order, by fill id: [{ code, amount }], in the order they were written. */
  async listFillCharges(connection, orderId) {
    const result = await connection.execute(
      `SELECT c.fill_id, c.charge_code, c.amount
         FROM bns_fill_charge c JOIN bns_execution_fill f ON f.fill_id = c.fill_id
        WHERE f.order_id = :orderId ORDER BY c.fill_id, c.fill_charge_id`,
      { orderId },
    );
    const byFill = new Map();
    for (const row of result.rows) {
      const fillId = toId(row.FILL_ID);
      if (!byFill.has(fillId)) byFill.set(fillId, []);
      byFill.get(fillId).push({ code: row.CHARGE_CODE, amount: normalizeDecimal(row.AMOUNT) });
    }
    return byFill;
  },

  /** The market data the order was checked against when placed (SUBMITTED payload), or null for older orders. */
  async findPlacementCheck(connection, orderId) {
    const result = await connection.execute(
      `SELECT payload FROM bns_order_event WHERE order_id = :orderId AND event_type = 'SUBMITTED'`,
      { orderId },
    );
    const payload = result.rows[0]?.PAYLOAD;
    if (!payload) return null;
    try {
      return JSON.parse(payload).marketCheck ?? null;
    } catch {
      return null;
    }
  },

  async findReservation(connection, orderId) {
    const result = await connection.execute(
      `SELECT order_reservation_id, cash_account_id, position_id, reserved_cash, reserved_quantity, status,
              initial_reserved_cash, initial_reserved_quantity
         FROM bns_order_reservation WHERE order_id = :orderId`,
      { orderId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      reservationId: toId(row.ORDER_RESERVATION_ID),
      positionId: toId(row.POSITION_ID),
      status: row.STATUS,
      reservedCash: normalizeDecimal(row.RESERVED_CASH),
      reservedQuantity: toCount(row.RESERVED_QUANTITY),
      initialReservedCash: normalizeDecimal(row.INITIAL_RESERVED_CASH),
      initialReservedQuantity: toCount(row.INITIAL_RESERVED_QUANTITY),
    };
  },

  async listFills(connection, orderId) {
    const result = await connection.execute(
      `SELECT f.fill_id, f.quantity, f.price, ${tsText('f.executed_at')} AS executed_at,
              (SELECT NVL(SUM(c.amount), 0) FROM bns_fill_charge c WHERE c.fill_id = f.fill_id) AS fees,
              s.status AS settlement_status, ${tsText('s.due_at')} AS due_at, TO_CHAR(ds.session_date, 'YYYY-MM-DD') AS due_date,
              ${tsText('s.settled_at')} AS settled_at
         FROM bns_execution_fill f
         LEFT JOIN bns_trade_settlement s ON s.fill_id = f.fill_id
         LEFT JOIN bns_trading_session ds ON ds.session_id = s.due_session_id
        WHERE f.order_id = :orderId ORDER BY f.executed_at, f.fill_id`,
      { orderId },
    );
    return result.rows.map((row) => ({
      fillId: toId(row.FILL_ID),
      quantity: toCount(row.QUANTITY),
      price: normalizeDecimal(row.PRICE),
      executedAt: row.EXECUTED_AT,
      // quantity x price; fees = the sum of the fill's fee lines (bns_fill_charge), as written at the fill
      value: minorToMoney(BigInt(toCount(row.QUANTITY)) * dbToMinor(row.PRICE)),
      fees: normalizeDecimal(row.FEES),
      // T+2 (guide 9.5): the day and time it settles, and whether it has. Never guessed: a fill
      // always gets its settlement row in the same transaction.
      settlement: row.SETTLEMENT_STATUS
        ? { status: row.SETTLEMENT_STATUS, dueDate: row.DUE_DATE, dueAt: row.DUE_AT, settledAt: row.SETTLED_AT }
        : null,
    }));
  },

  /**
   * Cancels the open part of an order. Only succeeds when the version still matches, so a
   * change made in between (for example a fill) is never overwritten. Returns true on success.
   */
  /** PENDING_ACK -> WORKING: the simulated market accepts the order. False if it changed meanwhile. */
  async acknowledgeOrder(connection, { orderId, expectedVersion }) {
    const result = await connection.execute(
      `UPDATE bns_trade_order SET status = 'WORKING', version = version + 1
        WHERE order_id = :orderId AND version = :expectedVersion AND status = 'PENDING_ACK'`,
      { orderId, expectedVersion },
    );
    return result.rowsAffected === 1;
  },

  async markOrderCanceled(connection, { orderId, expectedVersion, now }) {
    const result = await connection.execute(
      `UPDATE bns_trade_order
          SET status = 'CANCELED', cancel_requested_at = ${tsParam('now')}, terminal_reason_code = 'CUSTOMER_CANCEL',
              version = version + 1
        WHERE order_id = :orderId AND version = :expectedVersion`,
      { orderId, expectedVersion, now },
    );
    return result.rowsAffected === 1;
  },

  /** Releases an order's reservation: the held cash or shares can be used again. */
  async releaseReservation(connection, orderId) {
    await connection.execute(
      `UPDATE bns_order_reservation SET status = 'RELEASED', version = version + 1
        WHERE order_id = :orderId AND status = 'ACTIVE'`,
      { orderId },
    );
  },
};
