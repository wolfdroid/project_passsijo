/**
 * SQL for the simulated market data the worker produces and reads (developer guide 3.3: the market
 * module owns instruments, quotes and daily bars): tradable instruments with their rule, the active
 * simulation policy, quotes and daily bars. The API's read-only market queries are in
 * market.repository.js. Repository rules as everywhere: connection from the caller, bind
 * variables only, no commits. Money is written as whole sen (`:xSen / 100`).
 */
import { returningId } from '../../db/oracle.js';
import { dbToMinor, minorToBind } from '../../shared/money.js';
import { toCount, toId } from '../../shared/ids.js';
import { sqlTimestampParam as tsParam, sqlTimestampText as tsText } from '../../shared/time.js';

const parseJson = (text) => (text ? JSON.parse(text) : null);

export const marketDataRepository = {
  /** Active, not suspended instruments of a venue, with the rule in force. */
  async listTradableInstruments(connection, { venueId, now }) {
    const result = await connection.execute(
      `SELECT i.instrument_id, i.symbol, r.instrument_rule_id, r.price_step_rules, r.price_limit_method, r.price_limit_parameters
         FROM bns_instrument i
         JOIN bns_instrument_rule r
           ON r.instrument_id = i.instrument_id
          AND r.effective_from <= ${tsParam('now')}
          AND (r.effective_to IS NULL OR r.effective_to > ${tsParam('now')})
        WHERE i.venue_id = :venueId AND i.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM bns_instrument_suspension su
                           WHERE su.instrument_id = i.instrument_id AND su.starts_at <= ${tsParam('now')}
                             AND (su.ends_at IS NULL OR su.ends_at > ${tsParam('now')}))
        ORDER BY i.instrument_id`,
      { venueId, now },
    );
    return result.rows.map((row) => ({
      instrumentId: toId(row.INSTRUMENT_ID),
      symbol: row.SYMBOL,
      instrumentRuleId: toId(row.INSTRUMENT_RULE_ID),
      stepRules: parseJson(row.PRICE_STEP_RULES),
      limitMethod: row.PRICE_LIMIT_METHOD,
      limitParameters: parseJson(row.PRICE_LIMIT_PARAMETERS),
    }));
  },

  /** The ACTIVE simulator rules with everything the worker needs, or null. */
  async findActivePolicy(connection) {
    const result = await connection.execute(
      `SELECT version_code, quote_interval_seconds, max_quote_age_seconds, min_lots_per_tick, max_lots_per_tick, price_model
         FROM bns_simulation_policy WHERE status = 'ACTIVE'`,
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      versionCode: row.VERSION_CODE,
      quoteIntervalSeconds: toCount(row.QUOTE_INTERVAL_SECONDS),
      maxQuoteAgeSeconds: toCount(row.MAX_QUOTE_AGE_SECONDS),
      minLotsPerTick: toCount(row.MIN_LOTS_PER_TICK),
      maxLotsPerTick: toCount(row.MAX_LOTS_PER_TICK),
      priceModel: parseJson(row.PRICE_MODEL) ?? {},
    };
  },

  /**
   * Newest quote of an instrument observed at or before `now`. Looks in `datasetId` first; when
   * that dataset has no quote yet, any dataset is used (only as a starting price).
   * Quotes stamped after `now` are ignored, so a test clock set in the past never sees them.
   */
  async findLatestQuote(connection, { instrumentId, datasetId, now }) {
    const result = await connection.execute(
      `SELECT quote_id, dataset_id, ${tsText('observed_at')} AS observed_at, last_price, bid_price, ask_price, trading_status, source_sequence
         FROM bns_market_quote
        WHERE instrument_id = :instrumentId AND observed_at <= ${tsParam('now')}
        ORDER BY CASE WHEN dataset_id = :datasetId THEN 0 ELSE 1 END, observed_at DESC, source_sequence DESC NULLS LAST, quote_id DESC
        FETCH FIRST 1 ROWS ONLY`,
      { instrumentId, datasetId, now },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      quoteId: toId(row.QUOTE_ID),
      datasetId: toId(row.DATASET_ID),
      observedAt: row.OBSERVED_AT,
      lastMinor: dbToMinor(row.LAST_PRICE),
      bidMinor: row.BID_PRICE === null ? null : dbToMinor(row.BID_PRICE),
      askMinor: row.ASK_PRICE === null ? null : dbToMinor(row.ASK_PRICE),
      tradingStatus: row.TRADING_STATUS,
      sourceSequence: row.SOURCE_SEQUENCE === null ? 0 : toCount(row.SOURCE_SEQUENCE),
    };
  },

  async insertQuote(connection, quote) {
    const result = await connection.execute(
      `INSERT INTO bns_market_quote (dataset_id, instrument_id, source_event_key, observed_at, received_at, last_price, bid_price, ask_price,
                                     session_phase_id, trading_status, source_sequence)
       VALUES (:datasetId, :instrumentId, :sourceEventKey, ${tsParam('observedAt')}, ${tsParam('observedAt')}, :lastSen / 100, :bidSen / 100,
               :askSen / 100, :sessionPhaseId, 'TRADING', :sourceSequence)
       RETURNING quote_id INTO :id`,
      {
        datasetId: quote.datasetId,
        instrumentId: quote.instrumentId,
        sourceEventKey: quote.sourceEventKey,
        observedAt: quote.observedAt,
        lastSen: minorToBind(quote.lastMinor),
        bidSen: minorToBind(quote.bidMinor),
        askSen: minorToBind(quote.askMinor),
        sessionPhaseId: quote.sessionPhaseId,
        sourceSequence: quote.sourceSequence,
        id: returningId(),
      },
    );
    return toId(result.outBinds.id[0]);
  },

  /** Today's daily bar (newest revision) with its reference price and limits, or null. */
  async findDailyBar(connection, { instrumentId, datasetId, sessionId }) {
    const result = await connection.execute(
      `SELECT market_daily_bar_id, NVL(limit_reference_price, previous_close) AS reference_price, upper_limit, lower_limit
         FROM bns_market_daily_bar
        WHERE instrument_id = :instrumentId AND dataset_id = :datasetId AND session_id = :sessionId
        ORDER BY revision_no DESC
        FETCH FIRST 1 ROWS ONLY`,
      { instrumentId, datasetId, sessionId },
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      dailyBarId: toId(row.MARKET_DAILY_BAR_ID),
      referenceMinor: row.REFERENCE_PRICE === null ? null : dbToMinor(row.REFERENCE_PRICE),
      upperMinor: row.UPPER_LIMIT === null ? null : dbToMinor(row.UPPER_LIMIT),
      lowerMinor: row.LOWER_LIMIT === null ? null : dbToMinor(row.LOWER_LIMIT),
    };
  },

  /**
   * Locks today's bar of one instrument. The market feed takes this lock before it reads the
   * newest quote, so two workers cannot both write the next quote of the same instrument: the
   * second waits, then sees the first one's quote and finds it too soon for another.
   */
  async lockDailyBar(connection, dailyBarId) {
    await connection.execute('SELECT market_daily_bar_id FROM bns_market_daily_bar WHERE market_daily_bar_id = :dailyBarId FOR UPDATE', { dailyBarId });
  },

  /** Opens today's bar: previous close, reference price and the day's price limits. */
  async insertDailyBar(connection, { instrumentId, datasetId, sessionId, instrumentRuleId, referenceMinor, upperMinor, lowerMinor, now }) {
    await connection.execute(
      `INSERT INTO bns_market_daily_bar (instrument_id, dataset_id, session_id, revision_no, previous_close, limit_reference_price,
                                         upper_limit, lower_limit, volume, instrument_rule_id, is_final, available_at)
       VALUES (:instrumentId, :datasetId, :sessionId, 1, :refSen / 100, :refSen / 100, :upperSen / 100, :lowerSen / 100, 0,
               :instrumentRuleId, 0, ${tsParam('now')})`,
      {
        instrumentId,
        datasetId,
        sessionId,
        refSen: minorToBind(referenceMinor),
        upperSen: minorToBind(upperMinor),
        lowerSen: minorToBind(lowerMinor),
        instrumentRuleId,
        now,
      },
    );
  },

  /**
   * Marks the daily bars of every session that has closed as final (`is_final = 1`): their prices
   * can no longer change. Catches up on older sessions too (for example after a weekend with the
   * worker off). Returns how many bars changed.
   */
  async finalizeClosedBars(connection, { datasetId, now }) {
    const result = await connection.execute(
      `UPDATE bns_market_daily_bar b
          SET b.is_final = 1
        WHERE b.dataset_id = :datasetId
          AND b.is_final = 0
          AND EXISTS (SELECT 1 FROM bns_trading_session s
                       WHERE s.session_id = b.session_id AND s.closes_at <= ${tsParam('now')})`,
      { datasetId, now },
    );
    return result.rowsAffected ?? 0;
  },

  /** Updates open / high / low / close of today's bar with a new last price. */
  async updateDailyBarPrice(connection, { dailyBarId, priceMinor }) {
    await connection.execute(
      `UPDATE bns_market_daily_bar
          SET open_price = NVL(open_price, :priceSen / 100),
              high_price = GREATEST(NVL(high_price, :priceSen / 100), :priceSen / 100),
              low_price = LEAST(NVL(low_price, :priceSen / 100), :priceSen / 100),
              close_price = :priceSen / 100
        WHERE market_daily_bar_id = :dailyBarId`,
      { dailyBarId, priceSen: minorToBind(priceMinor) },
    );
  },

  /** Adds traded shares and value to today's bar (after a fill). */
  async addDailyBarVolume(connection, { instrumentId, datasetId, sessionId, quantity, valueMinor }) {
    await connection.execute(
      `UPDATE bns_market_daily_bar
          SET volume = NVL(volume, 0) + :quantity, frequency = NVL(frequency, 0) + 1,
              turnover = NVL(turnover, 0) + :valueSen / 100
        WHERE instrument_id = :instrumentId AND dataset_id = :datasetId AND session_id = :sessionId`,
      { instrumentId, datasetId, sessionId, quantity, valueSen: minorToBind(valueMinor) },
    );
  },
};
