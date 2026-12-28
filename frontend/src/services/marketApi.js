import { AppError, ERROR_CODES } from './appError.js';
import { normalizeIndices } from '../utils/dashboardContract.js';
import { normalizeBars, normalizeInstrument, normalizeInstrumentPage, normalizeMarketPhase, normalizeMinuteBars, normalizeQuote, normalizeWatchlists } from '../utils/marketContract.js';

/**
 * Domain service of Pasar and Detail saham (Batch 10b; FE guide §8.2): one READ function per endpoint of the contract
 * (backend/docs/openapi.yaml, read only), on top of the read transport.
 *
 *   listInstruments   GET /instruments?page&pageSize[&q]  (q: the code starts with it, or the name contains it; each item with its newest trading day)
 *   getInstrument     GET /instruments/{instrumentId}
 *   getQuote          GET /instruments/{instrumentId}/quote
 *   getBars           GET /instruments/{instrumentId}/bars[?from[&to]]   (Jakarta dates, both inclusive; none = the last 30 days up to today; at most 366 days)
 *   getMinuteBars     GET /instruments/{instrumentId}/minute-bars        (one bar per minute of the newest trading day; no parameters)
 *   listWatchlists    GET /watchlists                                    (Batch 10d: the Pantauan strip; the lists come WITH their items and newest quotes)
 *   getIndices        GET /market/indices
 *   getMarketPhase    GET /market/sessions/today                         (do prices move right now, and until when that holds)
 *
 * Nothing here writes: the transport it receives offers `get` only. A failure is the transport's AppError; an answer that is not what the contract
 * promises is INVALID_RESPONSE, and a quote that answers for another instrument than the one asked is too (it would be shown under the wrong name).
 * Nothing is kept: no cache, no store.
 *
 * @param {{ get: (path: string, options?: object) => Promise<{ data: unknown }> }} transport the read transport (services/readTransport.js)
 */
export function createMarketApi(transport) {
  if (!transport || typeof transport.get !== 'function') throw new TypeError('createMarketApi needs a read transport.');

  async function read(path, normalize, { signal, query } = {}) {
    const { data } = await transport.get(path, { signal, query });
    try {
      return normalize(data);
    } catch (cause) {
      throw new AppError('The answer could not be read.', { code: ERROR_CODES.INVALID_RESPONSE, cause });
    }
  }

  const instrumentPath = (instrumentId, tail = '') => `/instruments/${encodeURIComponent(String(instrumentId))}${tail}`;
  const sameInstrument = (instrumentId, normalize) => (body) => {
    const value = normalize(body);
    if (value.instrumentId !== instrumentId) throw new TypeError('The answer is about another instrument.');
    return value;
  };

  return Object.freeze({
    // The page the server answers must be the page that was asked for: an answer for another page is never shown as this one.
    listInstruments: ({ page, pageSize, q = '', signal }) => read('/instruments', (body) => {
      const answer = normalizeInstrumentPage(body);
      if (answer.page !== page) throw new TypeError('The answer is about another page.');
      return answer;
    }, { signal, query: { page, pageSize, ...(q === '' ? {} : { q }) } }),
    getInstrument: ({ instrumentId, signal }) => read(instrumentPath(instrumentId), sameInstrument(instrumentId, normalizeInstrument), { signal }),
    getQuote: ({ instrumentId, signal }) => read(instrumentPath(instrumentId, '/quote'), sameInstrument(instrumentId, normalizeQuote), { signal }),
    // With NO `from` and NO `to` the contract answers the 30 days up to today on the SERVER's clock and says which dates it used: the answer's `to` is the server's day,
    // which is what the longer chart ranges count back from (no device clock is ever used). A longer range sends both `from` and `to`, so its length is exactly known.
    // Resolves to { bars, from, to } (the dates of the answer, null when it gave none).
    getBars: ({ instrumentId, from, to, signal }) => read(instrumentPath(instrumentId, '/bars'), (body) => {
      const answer = normalizeBars(body);
      if (answer.instrumentId !== instrumentId) throw new TypeError('The answer is about another instrument.');
      return { bars: answer.bars, from: answer.from, to: answer.to };
    }, { signal, query: from === undefined ? undefined : to === undefined ? { from } : { from, to } }),
    getMinuteBars: ({ instrumentId, signal }) => read(instrumentPath(instrumentId, '/minute-bars'), (body) => sameInstrument(instrumentId, normalizeMinuteBars)(body).bars, { signal }),
    listWatchlists: ({ signal } = {}) => read('/watchlists', normalizeWatchlists, { signal }),
    getIndices: ({ signal } = {}) => read('/market/indices', normalizeIndices, { signal }),
    getMarketPhase: ({ signal } = {}) => read('/market/sessions/today', normalizeMarketPhase, { signal }),
  });
}
