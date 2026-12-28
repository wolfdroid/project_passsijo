/**
 * SQL for market reference data: instruments, quotes, the trading calendar and the active
 * simulator rules. Everything here is read-only.
 */
import { normalizeDecimal } from '../../shared/money.js';
import { toBoolean, toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

/** Parses JSON stored in VARCHAR2 columns. The database already checks it is valid JSON. */
const parseJson = (text) => (text ? JSON.parse(text) : null);

const price = (value) => (value === null ? null : normalizeDecimal(value));

/**
 * The instrument search of the stock list: the code starts with `q`, or the name contains it (case
 * ignored). `%`, `_` and `\` in `q` are matched as themselves.
 */
function searchFilter(q) {
  if (!q) return { where: '', binds: {} };
  const escaped = q.toUpperCase().replace(/[\\%_]/g, (c) => `\\${c}`);
  return {
    where: `WHERE (UPPER(i.symbol) LIKE :qStart ESCAPE '\\' OR UPPER(i.name) LIKE :qAnywhere ESCAPE '\\')`,
    binds: { qStart: `${escaped}%`, qAnywhere: `%${escaped}%` },
  };
}

/** `:id0, :id1, ...` and their binds, for an IN list of ids. */
function idList(ids, prefix = 'id') {
  return { sql: ids.map((_, i) => `:${prefix}${i}`).join(', '), binds: Object.fromEntries(ids.map((id, i) => [`${prefix}${i}`, id])) };
}

// The rule version that is in force at :now. LEFT JOIN, so an instrument without a rule still shows.
const INSTRUMENT_SELECT = `
  SELECT i.instrument_id, i.symbol, i.name, i.status, i.currency, i.asset_type, v.code AS venue_code,
         r.lot_size, r.settlement_days, r.price_step_rules, r.price_limit_method, r.price_limit_parameters
    FROM bns_instrument i
    JOIN bns_venue v ON v.venue_id = i.venue_id
    LEFT JOIN bns_instrument_rule r
      ON r.instrument_id = i.instrument_id
     AND r.effective_from <= ${tsParam('now')}
     AND (r.effective_to IS NULL OR r.effective_to > ${tsParam('now')})`;

function mapInstrument(row, { withRules }) {
  const instrument = {
    instrumentId: toId(row.INSTRUMENT_ID),
    symbol: row.SYMBOL,
    name: row.NAME,
    status: row.STATUS,
    assetType: row.ASSET_TYPE,
    currency: row.CURRENCY,
    venueCode: row.VENUE_CODE,
    lotSize: toCount(row.LOT_SIZE),
    settlementDays: toCount(row.SETTLEMENT_DAYS),
  };
  if (withRules) {
    instrument.priceStepRules = parseJson(row.PRICE_STEP_RULES);
    instrument.priceLimit = row.PRICE_LIMIT_METHOD
      ? { method: row.PRICE_LIMIT_METHOD, parameters: parseJson(row.PRICE_LIMIT_PARAMETERS) }
      : null;
  }
  return instrument;
}

export const marketRepository = {
  /** How many instruments match the search `q` (all of them without one). */
  async countInstruments(connection, { q } = {}) {
    const search = searchFilter(q);
    const result = await connection.execute(`SELECT COUNT(*) AS total FROM bns_instrument i ${search.where}`, search.binds);
    return toCount(result.rows[0].TOTAL);
  },

  /** One page of instruments, sorted by symbol (instrument id breaks ties, so paging is stable). */
  async listInstruments(connection, { offset, limit, now, q }) {
    const search = searchFilter(q);
    const result = await connection.execute(
      `${INSTRUMENT_SELECT}
        ${search.where}
        ORDER BY i.symbol, i.instrument_id
       OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY`,
      { offset, limit, now, ...search.binds },
    );
    return result.rows.map((row) => mapInstrument(row, { withRules: false }));
  },

  async findInstrument(connection, { instrumentId, now }) {
    const result = await connection.execute(`${INSTRUMENT_SELECT} WHERE i.instrument_id = :instrumentId`, { instrumentId, now });
    return result.rows[0] ? mapInstrument(result.rows[0], { withRules: true }) : null;
  },

  /**
   * For each instrument: its newest daily bar (newest revision) and its newest quote, for the
   * figures of the stock list. Instruments without either are left out of that map.
   * @returns {Promise<{ bars: Map<number, object>, quotes: Map<number, object> }>}
   */
  async listLatestDayFigures(connection, { instrumentIds, datasetId }) {
    if (instrumentIds.length === 0) return { bars: new Map(), quotes: new Map() };
    const ids = idList(instrumentIds);
    const bars = await connection.execute(
      `SELECT b.instrument_id, TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date, b.open_price, b.high_price, b.low_price,
              b.close_price, b.previous_close, b.volume, b.frequency, b.turnover, b.is_final
         FROM bns_market_daily_bar b
         JOIN bns_trading_session s ON s.session_id = b.session_id
        WHERE b.dataset_id = :datasetId AND b.instrument_id IN (${ids.sql})
          AND (s.session_date, b.revision_no) = (
                SELECT s2.session_date, b2.revision_no FROM bns_market_daily_bar b2
                  JOIN bns_trading_session s2 ON s2.session_id = b2.session_id
                 WHERE b2.instrument_id = b.instrument_id AND b2.dataset_id = b.dataset_id
                 ORDER BY s2.session_date DESC, b2.revision_no DESC
                 FETCH FIRST 1 ROWS ONLY)`,
      { datasetId, ...ids.binds },
    );
    const quotes = await connection.execute(
      `SELECT instrument_id, last_price, observed_at FROM (
         SELECT q.instrument_id, q.last_price, ${tsText('q.observed_at')} AS observed_at,
                ROW_NUMBER() OVER (PARTITION BY q.instrument_id
                                   ORDER BY q.observed_at DESC, q.source_sequence DESC NULLS LAST, q.quote_id DESC) AS rn
           FROM bns_market_quote q
          WHERE q.dataset_id = :datasetId AND q.instrument_id IN (${ids.sql}))
        WHERE rn = 1`,
      { datasetId, ...ids.binds },
    );
    return {
      bars: new Map(
        bars.rows.map((row) => [
          toId(row.INSTRUMENT_ID),
          {
            sessionDate: row.SESSION_DATE,
            open: price(row.OPEN_PRICE),
            high: price(row.HIGH_PRICE),
            low: price(row.LOW_PRICE),
            close: price(row.CLOSE_PRICE),
            previousClose: price(row.PREVIOUS_CLOSE),
            volume: row.VOLUME === null ? null : toCount(row.VOLUME),
            frequency: row.FREQUENCY === null ? null : toCount(row.FREQUENCY),
            turnover: price(row.TURNOVER),
            isFinal: toBoolean(row.IS_FINAL),
          },
        ]),
      ),
      quotes: new Map(quotes.rows.map((row) => [toId(row.INSTRUMENT_ID), { lastPrice: normalizeDecimal(row.LAST_PRICE), observedAt: row.OBSERVED_AT }])),
    };
  },

  /** The newest quote of an instrument in one dataset, or null. Prices are exact strings. */
  async findLatestQuote(connection, { instrumentId, datasetId }) {
    const result = await connection.execute(
      `SELECT q.quote_id, ${tsText('q.observed_at')} AS observed_at, q.last_price, q.bid_price, q.ask_price,
              q.trading_status, q.source_sequence, d.data_mode, d.name AS dataset_name
         FROM bns_market_quote q
         JOIN bns_market_dataset d ON d.dataset_id = q.dataset_id
        WHERE q.instrument_id = :instrumentId AND q.dataset_id = :datasetId
        ORDER BY q.observed_at DESC, q.source_sequence DESC NULLS LAST, q.quote_id DESC
        FETCH FIRST 1 ROWS ONLY`,
      { instrumentId, datasetId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      quoteId: toId(row.QUOTE_ID),
      observedAt: row.OBSERVED_AT,
      lastPrice: normalizeDecimal(row.LAST_PRICE),
      bidPrice: normalizeDecimal(row.BID_PRICE),
      askPrice: normalizeDecimal(row.ASK_PRICE),
      tradingStatus: row.TRADING_STATUS,
      sourceSequence: row.SOURCE_SEQUENCE === null ? null : toCount(row.SOURCE_SEQUENCE),
      dataMode: row.DATA_MODE,
      datasetName: row.DATASET_NAME,
    };
  },

  /**
   * Daily bars of one instrument between two Jakarta dates (inclusive), oldest first. When a bar
   * was revised, only its newest revision is returned. Prices are exact strings (null when the
   * day has no trades yet).
   */
  async listDailyBars(connection, { instrumentId, datasetId, from, to }) {
    const result = await connection.execute(
      `SELECT TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date, b.open_price, b.high_price, b.low_price, b.close_price,
              b.previous_close, b.volume, b.turnover, b.lower_limit, b.upper_limit, b.is_final, b.revision_no,
              ${tsText('b.available_at')} AS available_at
         FROM bns_market_daily_bar b
         JOIN bns_trading_session s ON s.session_id = b.session_id
        WHERE b.instrument_id = :instrumentId AND b.dataset_id = :datasetId
          AND s.session_date BETWEEN TO_DATE(:fromDate, 'YYYY-MM-DD') AND TO_DATE(:toDate, 'YYYY-MM-DD')
          AND b.revision_no = (SELECT MAX(b2.revision_no) FROM bns_market_daily_bar b2
                                WHERE b2.instrument_id = b.instrument_id AND b2.dataset_id = b.dataset_id AND b2.session_id = b.session_id)
        ORDER BY s.session_date`,
      { instrumentId, datasetId, fromDate: from, toDate: to },
    );
    return result.rows.map((row) => ({
      sessionDate: row.SESSION_DATE,
      open: price(row.OPEN_PRICE),
      high: price(row.HIGH_PRICE),
      low: price(row.LOW_PRICE),
      close: price(row.CLOSE_PRICE),
      previousClose: price(row.PREVIOUS_CLOSE),
      lowerLimit: price(row.LOWER_LIMIT),
      upperLimit: price(row.UPPER_LIMIT),
      volume: row.VOLUME === null ? 0 : toCount(row.VOLUME),
      turnover: price(row.TURNOVER) ?? '0.00',
      isFinal: toBoolean(row.IS_FINAL),
      revisionNo: toCount(row.REVISION_NO),
      availableAt: row.AVAILABLE_AT,
    }));
  },

  /**
   * One-minute bars of one instrument between two instants (`to` not included), oldest first, made
   * from the stored quotes: the first, highest, lowest and last price of each minute. A minute
   * without a quote has no bar.
   */
  async listMinuteBars(connection, { instrumentId, datasetId, from, to }) {
    const result = await connection.execute(
      `SELECT TO_CHAR(observed_at, 'YYYY-MM-DD"T"HH24:MI') AS bar_minute,
              MIN(last_price) KEEP (DENSE_RANK FIRST ORDER BY observed_at, source_sequence NULLS FIRST, quote_id) AS open_price,
              MAX(last_price) AS high_price, MIN(last_price) AS low_price,
              MIN(last_price) KEEP (DENSE_RANK LAST ORDER BY observed_at, source_sequence NULLS FIRST, quote_id) AS close_price
         FROM bns_market_quote
        WHERE instrument_id = :instrumentId AND dataset_id = :datasetId
          AND observed_at >= ${tsParam('fromAt')} AND observed_at < ${tsParam('toAt')}
        GROUP BY TO_CHAR(observed_at, 'YYYY-MM-DD"T"HH24:MI')
        ORDER BY bar_minute`,
      { instrumentId, datasetId, fromAt: from, toAt: to },
    );
    return result.rows.map((row) => ({
      startsAt: `${row.BAR_MINUTE}:00.000Z`,
      open: price(row.OPEN_PRICE),
      high: price(row.HIGH_PRICE),
      low: price(row.LOW_PRICE),
      close: price(row.CLOSE_PRICE),
    }));
  },

  /**
   * Every index with its newest daily level in the dataset (null levels when it has none), plus
   * the newest session date that has an instrument bar, so the caller can tell a stale index.
   */
  async listIndexLevels(connection, { datasetId }) {
    const result = await connection.execute(
      `SELECT x.index_id, x.code, x.name, x.methodology_reference,
              TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date, b.open_level, b.high_level, b.low_level,
              b.close_level, b.previous_close, ${tsText('b.available_at')} AS available_at
         FROM bns_market_index x
         LEFT JOIN bns_index_daily_bar b
           ON b.index_id = x.index_id AND b.dataset_id = :datasetId
          AND (b.session_id, b.revision_no) = (
                SELECT b2.session_id, b2.revision_no FROM bns_index_daily_bar b2
                  JOIN bns_trading_session s2 ON s2.session_id = b2.session_id
                 WHERE b2.index_id = x.index_id AND b2.dataset_id = :datasetId
                 ORDER BY s2.session_date DESC, b2.revision_no DESC
                 FETCH FIRST 1 ROWS ONLY)
         LEFT JOIN bns_trading_session s ON s.session_id = b.session_id
        ORDER BY x.code`,
      { datasetId },
    );
    const newest = await connection.execute(
      `SELECT TO_CHAR(MAX(s.session_date), 'YYYY-MM-DD') AS session_date
         FROM bns_market_daily_bar b JOIN bns_trading_session s ON s.session_id = b.session_id
        WHERE b.dataset_id = :datasetId`,
      { datasetId },
    );
    const level = (value) => (value === null ? null : normalizeDecimal(value, 4));
    return {
      newestMarketSessionDate: newest.rows[0].SESSION_DATE,
      indices: result.rows.map((row) => ({
        indexId: toId(row.INDEX_ID),
        code: row.CODE,
        name: row.NAME,
        methodology: row.METHODOLOGY_REFERENCE,
        sessionDate: row.SESSION_DATE,
        open: level(row.OPEN_LEVEL),
        high: level(row.HIGH_LEVEL),
        low: level(row.LOW_LEVEL),
        close: level(row.CLOSE_LEVEL),
        previousClose: level(row.PREVIOUS_CLOSE),
        availableAt: row.AVAILABLE_AT,
      })),
    };
  },

  /** One index (code and name), or null. */
  async findIndex(connection, indexId) {
    const result = await connection.execute(
      'SELECT index_id, code, name, methodology_reference FROM bns_market_index WHERE index_id = :indexId',
      { indexId },
    );
    const row = result.rows[0];
    return row ? { indexId: toId(row.INDEX_ID), code: row.CODE, name: row.NAME, methodology: row.METHODOLOGY_REFERENCE } : null;
  },

  /** Daily levels of one index between two Jakarta dates (inclusive), oldest first, newest revision only. */
  async listIndexBars(connection, { indexId, datasetId, from, to }) {
    const result = await connection.execute(
      `SELECT TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date, b.open_level, b.high_level, b.low_level, b.close_level,
              b.previous_close, b.revision_no, ${tsText('b.available_at')} AS available_at
         FROM bns_index_daily_bar b
         JOIN bns_trading_session s ON s.session_id = b.session_id
        WHERE b.index_id = :indexId AND b.dataset_id = :datasetId
          AND s.session_date BETWEEN TO_DATE(:fromDate, 'YYYY-MM-DD') AND TO_DATE(:toDate, 'YYYY-MM-DD')
          AND b.revision_no = (SELECT MAX(b2.revision_no) FROM bns_index_daily_bar b2
                                WHERE b2.index_id = b.index_id AND b2.dataset_id = b.dataset_id AND b2.session_id = b.session_id)
        ORDER BY s.session_date`,
      { indexId, datasetId, fromDate: from, toDate: to },
    );
    const level = (value) => (value === null ? null : normalizeDecimal(value, 4));
    return result.rows.map((row) => ({
      sessionDate: row.SESSION_DATE,
      open: level(row.OPEN_LEVEL),
      high: level(row.HIGH_LEVEL),
      low: level(row.LOW_LEVEL),
      close: level(row.CLOSE_LEVEL),
      previousClose: level(row.PREVIOUS_CLOSE),
      revisionNo: toCount(row.REVISION_NO),
      availableAt: row.AVAILABLE_AT,
    }));
  },

  /**
   * Market breadth and totals of one session (newest revision of every stock's bar), or null when
   * the session has no bars. Without `sessionDate`: the newest session that has bars. A stock with
   * no price that day (no close or no previous close) counts as `notTraded`, never as unchanged.
   * Volume counts the simulator's fills, so a stock can move on quotes with volume 0.
   */
  async summarizeSession(connection, { datasetId, sessionDate }) {
    const result = await connection.execute(
      `WITH day AS (
         SELECT NVL(TO_DATE(:sessionDate, 'YYYY-MM-DD'),
                    (SELECT MAX(s0.session_date) FROM bns_market_daily_bar b0
                       JOIN bns_trading_session s0 ON s0.session_id = b0.session_id WHERE b0.dataset_id = :datasetId)) AS session_date
           FROM dual),
       bars AS (
         SELECT b.* FROM bns_market_daily_bar b
           JOIN bns_trading_session s ON s.session_id = b.session_id
           JOIN day ON s.session_date = day.session_date
          WHERE b.dataset_id = :datasetId
            AND b.revision_no = (SELECT MAX(b2.revision_no) FROM bns_market_daily_bar b2
                                  WHERE b2.instrument_id = b.instrument_id AND b2.dataset_id = b.dataset_id AND b2.session_id = b.session_id))
       SELECT TO_CHAR(day.session_date, 'YYYY-MM-DD') AS session_date,
              COUNT(b.instrument_id) AS stocks,
              COUNT(CASE WHEN b.close_price > b.previous_close THEN 1 END) AS advancers,
              COUNT(CASE WHEN b.close_price < b.previous_close THEN 1 END) AS decliners,
              COUNT(CASE WHEN b.close_price = b.previous_close THEN 1 END) AS unchanged,
              COUNT(CASE WHEN b.instrument_id IS NOT NULL AND (b.close_price IS NULL OR b.previous_close IS NULL) THEN 1 END) AS not_traded,
              NVL(SUM(b.volume), 0) AS volume, NVL(SUM(b.turnover), 0) AS turnover, NVL(SUM(b.frequency), 0) AS frequency,
              MIN(b.is_final) AS all_final
         FROM day LEFT JOIN bars b ON 1 = 1
        GROUP BY day.session_date`,
      { datasetId, sessionDate: sessionDate ?? null },
    );
    const row = result.rows[0];
    if (!row || toCount(row.STOCKS) === 0) return null;
    return {
      sessionDate: row.SESSION_DATE,
      stocks: toCount(row.STOCKS),
      advancers: toCount(row.ADVANCERS),
      decliners: toCount(row.DECLINERS),
      unchanged: toCount(row.UNCHANGED),
      notTraded: toCount(row.NOT_TRADED),
      volume: toCount(row.VOLUME),
      value: normalizeDecimal(row.TURNOVER),
      frequency: toCount(row.FREQUENCY),
      isFinal: toBoolean(row.ALL_FINAL),
    };
  },

  /** The ACTIVE simulator rules (BNS_SIMULATION_POLICY), or null if none is active. */
  async findActiveSimulationPolicy(connection) {
    const result = await connection.execute(
      `SELECT version_code, max_quote_age_seconds FROM bns_simulation_policy WHERE status = 'ACTIVE'`,
    );
    const row = result.rows[0];
    return row ? { versionCode: row.VERSION_CODE, maxQuoteAgeSeconds: toCount(row.MAX_QUOTE_AGE_SECONDS) } : null;
  },

  /**
   * The settlement (due) day of a trade: the Nth settlement day AFTER the trade date (T+0: the trade
   * date itself, if it is a settlement day, else the next one), counting
   * settlement days only, never calendar days (T+2 skips weekends and holidays).
   * Returns null when the calendar does not reach that far: the caller must then stop visibly,
   * never guess a date (developer guide 9.6, acceptance case TRADE-13).
   */
  async findDueSession(connection, { venueId, tradeDate, settlementDays }) {
    const result = await connection.execute(
      `SELECT session_id, TO_CHAR(session_date, 'YYYY-MM-DD') AS session_date
         FROM bns_trading_session
        WHERE venue_id = :venueId AND session_date >= TO_DATE(:tradeDate, 'YYYY-MM-DD') + :fromDay AND is_settlement_day = 1
        ORDER BY session_date
       OFFSET :skip ROWS FETCH NEXT 1 ROWS ONLY`,
      // T+0 settles on the trade date itself (when it is a settlement day); T+N on the Nth after it.
      { venueId, tradeDate, fromDay: settlementDays > 0 ? 1 : 0, skip: Math.max(settlementDays - 1, 0) },
    );
    const row = result.rows[0];
    return row ? { sessionId: toId(row.SESSION_ID), sessionDate: row.SESSION_DATE } : null;
  },

  /** The trading-calendar row of a venue for a local date ("YYYY-MM-DD"), or null. */
  async findSession(connection, { venueId, sessionDate }) {
    const result = await connection.execute(
      `SELECT s.session_id, v.code AS venue_code, v.time_zone, TO_CHAR(s.session_date, 'YYYY-MM-DD') AS session_date,
              s.is_settlement_day, ${tsText('s.opens_at')} AS opens_at, ${tsText('s.closes_at')} AS closes_at
         FROM bns_trading_session s
         JOIN bns_venue v ON v.venue_id = s.venue_id
        WHERE s.venue_id = :venueId AND s.session_date = TO_DATE(:sessionDate, 'YYYY-MM-DD')`,
      { venueId, sessionDate },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      sessionId: toId(row.SESSION_ID),
      venueCode: row.VENUE_CODE,
      timeZone: row.TIME_ZONE,
      sessionDate: row.SESSION_DATE,
      isSettlementDay: toBoolean(row.IS_SETTLEMENT_DAY),
      opensAt: row.OPENS_AT,
      closesAt: row.CLOSES_AT,
    };
  },

  /** The intraday phases of a session, in order. */
  async listPhases(connection, sessionId) {
    const result = await connection.execute(
      `SELECT phase_code, sequence_no, ${tsText('starts_at')} AS starts_at, ${tsText('ends_at')} AS ends_at,
              accepts_orders, allows_matching
         FROM bns_session_phase
        WHERE session_id = :sessionId
        ORDER BY sequence_no`,
      { sessionId },
    );
    return result.rows.map((row) => ({
      phaseCode: row.PHASE_CODE,
      sequenceNo: toCount(row.SEQUENCE_NO),
      startsAt: row.STARTS_AT,
      endsAt: row.ENDS_AT,
      acceptsOrders: toBoolean(row.ACCEPTS_ORDERS),
      allowsMatching: toBoolean(row.ALLOWS_MATCHING),
    }));
  },
};
