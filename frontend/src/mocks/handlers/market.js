import { http } from 'msw';
import { BARS_AS_OF, MOCK_NOW, MOCK_TODAY, barsByInstrument, findInstrument, findQuote, indices, minuteBarsByInstrument } from '../data/index.js';
import { apiPath, clone, errorResponse, fieldIssue, jsonResponse, notFound, parseId, validationError } from '../http.js';
import { indexBars } from '../data/indices.js';
import { marketSummary } from '../data/marketDay.js';
import { withScenario } from '../scenarios.js';

const MAX_RANGE_DAYS = 366; // the contract: at most 366 days per request (400 RANGE_TOO_LONG)
const DEFAULT_RANGE_DAYS = 30; // the contract: default is the 30 days up to today

function isCalendarDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

const daysBetween = (from, to) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The date range of a bars request (both inclusive, Jakarta dates; default: the 30 days up to today), or the error answer the contract gives. */
function readRange(request) {
  const search = new URL(request.url).searchParams;
  const details = [];
  const read = (name) => {
    const raw = search.get(name);
    if (raw !== null && !isCalendarDate(raw)) {
      details.push(fieldIssue('query', name, 'INVALID_DATE', `${name} must be a calendar date (YYYY-MM-DD).`));
      return null;
    }
    return raw;
  };
  const rawFrom = read('from');
  const rawTo = read('to');
  if (details.length > 0) return { error: validationError(details) };

  const to = rawTo ?? MOCK_TODAY;
  const from = rawFrom ?? shiftDate(to, -(DEFAULT_RANGE_DAYS - 1));
  // ASUMSI: the contract writes "400 AFTER_TO" and "400 RANGE_TOO_LONG"; they are read as error codes
  // (not as `details[].issue`). Verify against the real answer in Batch 22.
  if (from > to) return { error: errorResponse({ status: 400, code: 'AFTER_TO', message: 'from must not be after to.' }) };
  if (daysBetween(from, to) + 1 > MAX_RANGE_DAYS) return { error: errorResponse({ status: 400, code: 'RANGE_TOO_LONG', message: `The range is at most ${MAX_RANGE_DAYS} days.` }) };
  return { from, to, inside: (bar) => bar.sessionDate >= from && bar.sessionDate <= to };
}

const phase = (phaseCode, startsAt, endsAt, acceptsOrders, allowsMatching) => ({ phaseCode, startsAt: `${MOCK_TODAY}T${startsAt}:00Z`, endsAt: `${MOCK_TODAY}T${endsAt}:00Z`, acceptsOrders, allowsMatching });
const tradingDay = {
  sessionDate: MOCK_TODAY, isTradingDay: true, currentPhase: 'SESSION_2', asOf: MOCK_NOW,
  phases: [
    phase('PRE_OPENING', '01:45', '02:00', true, false),
    phase('SESSION_1', '02:00', '05:00', true, true),
    phase('BREAK', '05:00', '06:30', true, false),
    phase('SESSION_2', '06:30', '08:50', true, true),
    phase('PRE_CLOSING', '08:50', '09:00', true, false),
    phase('POST_TRADING', '09:00', '09:15', false, false),
  ],
};

/**
 * GET /api/v1/instruments/{id}/quote -> Quote
 * GET /api/v1/instruments/{id}/bars?from&to -> { instrumentId, symbol, synthetic, from, to, asOf, data: [bar] }
 * GET /api/v1/instruments/{id}/minute-bars -> { instrumentId, symbol, synthetic, sessionDate, asOf, data: [minute] }
 * GET /api/v1/market/indices -> { synthetic, newestMarketSessionDate, asOf, data: [index] }  (the newest level of each)
 * GET /api/v1/market/indices/{id}/bars?from&to -> { indexId, code, name, synthetic, from, to, asOf, data: [bar] }
 * GET /api/v1/market/summary -> the newest trading day of the whole market  (the demo has no other day: `sessionDate` is not read)
 * GET /api/v1/market/sessions/today -> the phases of the demo's day; its clock stands in the second session
 *
 * Quote and bars have no "empty" state of their own that the contract describes (a missing quote is the
 * documented 404 QUOTE_NOT_FOUND), so only "empty" bars ({ data: [] }) is simulated.
 */
export const marketHandlers = [
  http.get(
    apiPath('/market/indices'),
    withScenario('market', ({ empty }) => jsonResponse(empty ? { ...clone(indices), data: [] } : clone(indices))),
  ),

  http.get(apiPath('/market/sessions/today'), withScenario('market', () => jsonResponse(clone(tradingDay)))),

  http.get(apiPath('/market/summary'), withScenario('market', ({ empty }) => (empty ? notFound('MARKET_SUMMARY_NOT_FOUND', 'There are no prices for this day.') : jsonResponse(clone(marketSummary))))),

  http.get(
    apiPath('/market/indices/:indexId/bars'),
    withScenario('market', ({ params, request, empty }) => {
      const index = indices.data.find((item) => item.indexId === parseId(params.indexId));
      if (!index) return notFound('INDEX_NOT_FOUND', 'The index was not found.');
      const range = readRange(request);
      if (range.error) return range.error;
      return jsonResponse({ indexId: index.indexId, code: index.code, name: index.name, synthetic: true, from: range.from, to: range.to, asOf: BARS_AS_OF, data: empty ? [] : clone(indexBars.filter(range.inside)) });
    }),
  ),

  http.get(
    apiPath('/instruments/:instrumentId/quote'),
    withScenario('market', ({ params }) => {
      const instrumentId = parseId(params.instrumentId);
      if (instrumentId === null) {
        return validationError([fieldIssue('params', 'instrumentId', 'INVALID_ID', 'instrumentId must be a positive whole number.')]);
      }
      if (!findInstrument(instrumentId)) return notFound('INSTRUMENT_NOT_FOUND', 'The instrument was not found.');
      const quote = findQuote(instrumentId);
      return quote ? jsonResponse(clone(quote)) : notFound('QUOTE_NOT_FOUND', 'There is no quote for this instrument yet.');
    }),
  ),

  http.get(
    apiPath('/instruments/:instrumentId/bars'),
    withScenario('market', ({ params, request, empty }) => {
      const instrumentId = parseId(params.instrumentId);
      if (instrumentId === null) {
        return validationError([fieldIssue('params', 'instrumentId', 'INVALID_ID', 'instrumentId must be a positive whole number.')]);
      }
      const instrument = findInstrument(instrumentId);
      if (!instrument) return notFound('INSTRUMENT_NOT_FOUND', 'The instrument was not found.');

      const range = readRange(request);
      if (range.error) return range.error;
      const { from, to } = range;
      const bars = empty ? [] : barsByInstrument[instrumentId].filter(range.inside);
      return jsonResponse({
        instrumentId,
        symbol: instrument.symbol,
        synthetic: true,
        from,
        to,
        asOf: BARS_AS_OF,
        data: clone(bars),
      });
    }),
  ),

  http.get(
    apiPath('/instruments/:instrumentId/minute-bars'),
    withScenario('market', ({ params, empty }) => {
      const instrumentId = parseId(params.instrumentId);
      if (instrumentId === null) {
        return validationError([fieldIssue('params', 'instrumentId', 'INVALID_ID', 'instrumentId must be a positive whole number.')]);
      }
      const instrument = findInstrument(instrumentId);
      if (!instrument) return notFound('INSTRUMENT_NOT_FOUND', 'The instrument was not found.');
      const isEmpty = empty || !findQuote(instrumentId);
      return jsonResponse({ instrumentId, symbol: instrument.symbol, synthetic: true, sessionDate: isEmpty ? null : MOCK_TODAY, asOf: BARS_AS_OF, data: isEmpty ? [] : clone(minuteBarsByInstrument[instrumentId]) });
    }),
  ),
];
