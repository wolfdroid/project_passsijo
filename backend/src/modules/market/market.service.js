/**
 * Market data rules.
 *
 * - All prices are synthetic (simulated). Responses say so with `synthetic: true`.
 * - A quote older than the active simulator rule `max_quote_age_seconds` is marked `isStale`.
 *   The app shows it with a "stale" label; it must never be used to execute an order.
 * - "Today" is the calendar date in Jakarta, because the venue trades in Asia/Jakarta time.
 * - A missing calendar day is a setup problem, so it returns 503 CALENDAR_NOT_AVAILABLE instead of
 *   guessing.
 */
import { badRequest, notFound, serviceUnavailable } from '../../shared/errors.js';
import { minorToMoney, moneyToMinor } from '../../shared/money.js';
import { toOffset } from '../../shared/pagination.js';
import { addSeconds, jakartaDate, jakartaDayRange, toDbTimestamp } from '../../shared/time.js';
import { loadTradingStatus } from './tradingStatus.js';

const DEFAULT_BAR_DAYS = 30;
const MAX_BAR_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days from one YYYY-MM-DD date to another (negative when `to` is earlier). */
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

/** A YYYY-MM-DD date moved by a number of calendar days. */
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The from/to range of a bars request (Jakarta dates, both inclusive). Default: the 30 days up to
 * today. At most 366 days, so one call stays cheap.
 */
function barRange({ from, to }, now) {
  const toDate = to ?? jakartaDate(now);
  const fromDate = from ?? shiftDate(toDate, -(DEFAULT_BAR_DAYS - 1));
  const span = daysBetween(fromDate, toDate);
  if (span < 0) {
    throw badRequest('VALIDATION_FAILED', '`from` must not be after `to`.', [
      { location: 'query', field: 'from', issue: 'AFTER_TO', message: 'Choose a start date on or before the end date.' },
    ]);
  }
  if (span >= MAX_BAR_DAYS) {
    throw badRequest('VALIDATION_FAILED', `Ask for at most ${MAX_BAR_DAYS} days at a time.`, [
      { location: 'query', field: 'from', issue: 'RANGE_TOO_LONG', message: `The range has ${span + 1} days; the limit is ${MAX_BAR_DAYS}.` },
    ]);
  }
  return { fromDate, toDate };
}

/** Change from the previous close as a percentage with 2 decimals ("1.25", "-0.40"), or null. */
function percentChange(changeMinor, previousMinor) {
  if (previousMinor === 0n) return null;
  return (Math.round((Number(changeMinor) * 10000) / Number(previousMinor)) / 100).toFixed(2);
}

/**
 * The figures of one row of the stock list: the newest daily bar of the stock and its newest
 * quote. `lastPrice` is the newest quote (the feed also writes it into the bar's close), else the
 * bar's close. `change` is measured from the bar's previous close. Null when the stock has no bar.
 */
function latestDayFigures(bar, quote) {
  if (!bar) return null;
  const lastPrice = quote?.lastPrice ?? bar.close;
  const changeMinor = lastPrice !== null && bar.previousClose !== null ? moneyToMinor(lastPrice) - moneyToMinor(bar.previousClose) : null;
  return {
    sessionDate: bar.sessionDate,
    lastPrice,
    lastPriceAt: quote?.observedAt ?? null,
    previousClose: bar.previousClose,
    change: changeMinor === null ? null : minorToMoney(changeMinor),
    changePercent: changeMinor === null ? null : percentChange(changeMinor, moneyToMinor(bar.previousClose)),
    open: bar.open,
    high: bar.high,
    low: bar.low,
    volume: bar.volume,
    frequency: bar.frequency,
    turnover: bar.turnover,
    isFinal: bar.isFinal,
  };
}

export function createMarketService({ db, repository, clock, marketConfig }) {
  return {
    /**
     * One page of instruments, each with `latestDay`: the figures of its newest trading day.
     * `q` searches the code (starts with) and the name (contains), case ignored.
     */
    async listInstruments({ q, ...page }) {
      const now = toDbTimestamp(clock.now());
      return db.withConnection(async (connection) => {
        const total = await repository.countInstruments(connection, { q });
        const instruments = await repository.listInstruments(connection, { ...toOffset(page), now, q });
        const { bars, quotes } = await repository.listLatestDayFigures(connection, {
          instrumentIds: instruments.map((instrument) => instrument.instrumentId),
          datasetId: marketConfig.datasetId,
        });
        const data = instruments.map((instrument) => ({
          ...instrument,
          latestDay: latestDayFigures(bars.get(instrument.instrumentId), quotes.get(instrument.instrumentId)),
        }));
        return { data, total };
      });
    },

    async getInstrument(instrumentId) {
      const now = toDbTimestamp(clock.now());
      const instrument = await db.withConnection((connection) => repository.findInstrument(connection, { instrumentId, now }));
      if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND', 'Instrument not found.');
      return instrument;
    },

    async getLatestQuote(instrumentId) {
      const now = clock.now();
      return db.withConnection(async (connection) => {
        const instrument = await repository.findInstrument(connection, { instrumentId, now: toDbTimestamp(now) });
        if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND', 'Instrument not found.');
        const quote = await repository.findLatestQuote(connection, { instrumentId, datasetId: marketConfig.datasetId });
        if (!quote) throw notFound('QUOTE_NOT_FOUND', 'No price is available for this instrument yet.');
        const policy = await repository.findActiveSimulationPolicy(connection);
        const statusNow = await loadTradingStatus(connection, { marketRepository: repository, venueId: marketConfig.venueId, now });

        const ageSeconds = Math.max(0, Math.floor((now.getTime() - new Date(quote.observedAt).getTime()) / 1000));
        // Without an active policy we cannot judge freshness, so we play safe and call it stale.
        const isStale = policy ? ageSeconds > policy.maxQuoteAgeSeconds : true;
        return {
          instrumentId: instrument.instrumentId,
          symbol: instrument.symbol,
          ...quote,
          tradingStatus: statusNow(quote.tradingStatus),
          synthetic: quote.dataMode === 'SYNTHETIC',
          ageSeconds,
          isStale,
          maxQuoteAgeSeconds: policy?.maxQuoteAgeSeconds ?? null,
          asOf: now.toISOString(),
        };
      });
    },

    /**
     * Daily bars of an instrument (dates are Jakarta calendar dates, both inclusive).
     * Default: the 30 days up to today. At most 366 days per request, so one call stays cheap.
     */
    async getBars(instrumentId, query = {}) {
      const now = clock.now();
      const { fromDate, toDate } = barRange(query, now);
      return db.withConnection(async (connection) => {
        const instrument = await repository.findInstrument(connection, { instrumentId, now: toDbTimestamp(now) });
        if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND', 'Instrument not found.');
        const data = await repository.listDailyBars(connection, { instrumentId, datasetId: marketConfig.datasetId, from: fromDate, to: toDate });
        return { instrumentId, symbol: instrument.symbol, synthetic: true, from: fromDate, to: toDate, data, asOf: now.toISOString() };
      });
    },

    /**
     * One-minute bars of the newest day that has a price, so there is something to show before the
     * opening and on a holiday too. No volume: the quotes do not carry one. The minute that is still
     * running is not final.
     */
    async getMinuteBars(instrumentId) {
      const now = clock.now();
      return db.withConnection(async (connection) => {
        const instrument = await repository.findInstrument(connection, { instrumentId, now: toDbTimestamp(now) });
        if (!instrument) throw notFound('INSTRUMENT_NOT_FOUND', 'Instrument not found.');
        const answer = { instrumentId, symbol: instrument.symbol, synthetic: true, sessionDate: null, data: [], asOf: now.toISOString() };
        const newest = await repository.findLatestQuote(connection, { instrumentId, datasetId: marketConfig.datasetId });
        if (!newest) return answer;
        const observedAt = new Date(newest.observedAt);
        const { start, end } = jakartaDayRange(observedAt);
        const bars = await repository.listMinuteBars(connection, { instrumentId, datasetId: marketConfig.datasetId, from: toDbTimestamp(start), to: toDbTimestamp(end) });
        return {
          ...answer,
          sessionDate: jakartaDate(observedAt),
          data: bars.map((bar) => ({ ...bar, isFinal: addSeconds(new Date(bar.startsAt), 60) <= now })),
        };
      });
    },

    /**
     * Daily levels of one index, for the dashboard chart. Same range rules as the stock bars.
     * The worker calculates each live day's level from the member stocks (index_levels job).
     */
    async getIndexBars(indexId, query = {}) {
      const now = clock.now();
      const { fromDate, toDate } = barRange(query, now);
      return db.withConnection(async (connection) => {
        const index = await repository.findIndex(connection, indexId);
        if (!index) throw notFound('INDEX_NOT_FOUND', 'Index not found.');
        const data = await repository.listIndexBars(connection, { indexId, datasetId: marketConfig.datasetId, from: fromDate, to: toDate });
        return { indexId, code: index.code, name: index.name, synthetic: true, from: fromDate, to: toDate, data, asOf: now.toISOString() };
      });
    },

    /**
     * How the market did on one session: how many stocks rose, fell, stayed the same or had no
     * price, with total volume (shares), value (Rp) and number of trades. Default: the newest
     * session with prices. 404 MARKET_SUMMARY_NOT_FOUND when that session has no prices.
     */
    async getMarketSummary({ sessionDate } = {}) {
      const now = clock.now();
      const summary = await db.withConnection((connection) => repository.summarizeSession(connection, { datasetId: marketConfig.datasetId, sessionDate }));
      if (!summary) throw notFound('MARKET_SUMMARY_NOT_FOUND', 'There are no prices for that trading day.');
      return { ...summary, synthetic: true, asOf: now.toISOString() };
    },

    /**
     * The newest level of every index. The worker calculates a level for every live trading day
     * from the member stocks; a level is still marked `isStale` when it is older than the newest
     * day that has stock prices (for example while the worker is off). A stale level is shown as
     * it is, never guessed.
     */
    async listIndices() {
      const now = clock.now();
      const { newestMarketSessionDate, indices } = await db.withConnection((connection) =>
        repository.listIndexLevels(connection, { datasetId: marketConfig.datasetId }),
      );
      return {
        synthetic: true,
        newestMarketSessionDate,
        data: indices.map((index) => ({
          ...index,
          isStale: index.sessionDate === null || (newestMarketSessionDate !== null && index.sessionDate < newestMarketSessionDate),
        })),
        asOf: now.toISOString(),
      };
    },

    async getTodaySession() {
      const now = clock.now();
      const sessionDate = jakartaDate(now);
      return db.withConnection(async (connection) => {
        const session = await repository.findSession(connection, { venueId: marketConfig.venueId, sessionDate });
        if (!session) {
          throw serviceUnavailable('CALENDAR_NOT_AVAILABLE', 'The trading calendar does not cover today. Operations has been asked to fix it.');
        }
        const phases = await repository.listPhases(connection, session.sessionId);
        const nowMs = now.getTime();
        const current = phases.find((phase) => new Date(phase.startsAt).getTime() <= nowMs && nowMs < new Date(phase.endsAt).getTime());
        return {
          ...session,
          isTradingDay: session.opensAt !== null,
          currentPhase: current?.phaseCode ?? null,
          phases,
          asOf: now.toISOString(),
        };
      });
    },
  };
}
