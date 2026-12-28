import { describe, expect, it, vi } from 'vitest';
import { AppError, ERROR_CODES } from './appError.js';
import { createMarketApi } from './marketApi.js';

const instrument = (instrumentId = 1) => ({ instrumentId, symbol: `DEMO-${instrumentId}`, name: 'Saham', status: 'ACTIVE', lotSize: 100, settlementDays: 2 });
const quote = (instrumentId = 1) => ({ instrumentId, symbol: `DEMO-${instrumentId}`, observedAt: '2026-12-10T07:05:00Z', lastPrice: '5500.00', tradingStatus: 'TRADING', isStale: false, ageSeconds: 1, maxQuoteAgeSeconds: 300 });
const make = (data) => {
  const get = vi.fn(async () => ({ data }));
  return { get, api: createMarketApi({ get }) };
};

describe('the data service of Pasar and Detail saham', () => {
  it('needs a read transport', () => {
    expect(() => createMarketApi()).toThrow(TypeError);
    expect(() => createMarketApi({})).toThrow(TypeError);
  });

  it('listInstruments reads GET /instruments with page and pageSize, and q only for a search', async () => {
    const { get, api } = make({ data: [instrument()], page: 2, pageSize: 10, total: 11 });
    const signal = new AbortController().signal;
    const answer = await api.listInstruments({ page: 2, pageSize: 10, signal });
    expect(get).toHaveBeenCalledExactlyOnceWith('/instruments', { signal, query: { page: 2, pageSize: 10 } });
    expect(answer.total).toBe(11);
    await api.listInstruments({ page: 2, pageSize: 10, q: 'bank' });
    expect(get.mock.calls[1][1].query).toEqual({ page: 2, pageSize: 10, q: 'bank' });
  });

  it('listInstruments refuses an answer for another page than the one asked (it would be shown under the wrong number)', async () => {
    const { api } = make({ data: [instrument()], page: 1, pageSize: 10, total: 30 });
    await expect(api.listInstruments({ page: 2, pageSize: 10 })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('getInstrument and getQuote read the path of the contract, with the id encoded', async () => {
    const one = make(instrument(7));
    await one.api.getInstrument({ instrumentId: 7 });
    expect(one.get).toHaveBeenCalledWith('/instruments/7', { signal: undefined, query: undefined });
    const two = make(quote(7));
    await two.api.getQuote({ instrumentId: 7 });
    expect(two.get).toHaveBeenCalledWith('/instruments/7/quote', { signal: undefined, query: undefined });
  });

  it('an answer about another instrument than the one asked is INVALID_RESPONSE, never shown (no mixing of quotes)', async () => {
    await expect(make(quote(2)).api.getQuote({ instrumentId: 1 })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    await expect(make(instrument(2)).api.getInstrument({ instrumentId: 1 })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  describe('getMarketPhase reads GET /market/sessions/today: do prices move right now, on the server\'s clock', () => {
    const at = (time) => `2026-12-10T${time}.000Z`;
    const phase = (startsAt, endsAt, allowsMatching) => ({ phaseCode: 'X', startsAt: at(startsAt), endsAt: at(endsAt), acceptsOrders: true, allowsMatching });
    const day = (asOf, over = {}) => ({ isTradingDay: true, asOf: at(asOf), phases: [phase('01:45:00', '02:00:00', false), phase('02:00:00', '05:00:00', true), phase('05:00:00', '06:30:00', false), phase('06:30:00', '08:50:00', true)], ...over });

    it.each([
      ['before the first phase', '01:44:59', false, 1000],
      ['before the opening', '01:45:00', false, 900_000],
      ['the first moment of a session', '02:00:00', true, 10_800_000],
      ['the last second of a session', '04:59:59', true, 1000],
      ['the break', '05:00:00', false, 5_400_000],
      ['after the last phase', '08:50:00', false, null],
    ])('%s', async (_name, asOf, isMatching, msToNextPhase) => {
      const { get, api } = make(day(asOf));
      expect(await api.getMarketPhase()).toEqual({ isMatching, msToNextPhase });
      expect(get).toHaveBeenCalledExactlyOnceWith('/market/sessions/today', { signal: undefined, query: undefined });
    });

    it('a day without trading has no phase', async () => expect(await make(day('04:00:00', { isTradingDay: false, phases: [] })).api.getMarketPhase()).toEqual({ isMatching: false, msToNextPhase: null }));

    it.each([
      ['no phases', { phases: undefined }],
      ['no time of the answer', { asOf: undefined }],
      ['a phase without its hours', { phases: [{ allowsMatching: true }] }],
      ['a phase that does not say whether prices move', { phases: [{ ...phase('02:00:00', '05:00:00', true), allowsMatching: undefined }] }],
    ])('refuses %s', async (_name, over) => {
      await expect(make(day('04:00:00', over)).api.getMarketPhase()).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
    });
  });

  it('getBars with no dates sends NO query at all: the contract then means the 30 days up to the server\'s today, and the answer names the dates it used', async () => {
    const body = { instrumentId: 3, symbol: 'TLNK', from: '2026-11-11', to: '2026-12-10', data: [{ sessionDate: '2026-12-10', open: '900.00', high: '910.00', low: '895.00', close: '900.00', previousClose: '900.00', volume: 10, isFinal: false }] };
    const { get, api } = make(body);
    const signal = new AbortController().signal;
    const answer = await api.getBars({ instrumentId: 3, signal });
    expect(get).toHaveBeenCalledExactlyOnceWith('/instruments/3/bars', { signal, query: undefined });
    expect(answer.bars).toHaveLength(1);
    expect(answer.bars[0].close).toBe('900.00');
    expect([answer.from, answer.to]).toEqual(['2026-11-11', '2026-12-10']);
  });

  it('getBars sends `from` and `to` when a range is asked for, and nothing else; `to` alone is never sent', async () => {
    const { get, api } = make({ instrumentId: 3, data: [] });
    await api.getBars({ instrumentId: 3, from: '2026-09-12', to: '2026-12-10' });
    expect(get.mock.calls[0][1].query).toEqual({ from: '2026-09-12', to: '2026-12-10' });
    await api.getBars({ instrumentId: 3, from: '2026-09-12' });
    expect(get.mock.calls[1][1].query).toEqual({ from: '2026-09-12' });
    await api.getBars({ instrumentId: 3, to: '2026-12-10' });
    expect(get.mock.calls[2][1].query).toBeUndefined();
  });

  it('an answer that does not name its dates still gives the bars, with null dates (the longer ranges are then unavailable)', async () => {
    const answer = await make({ instrumentId: 3, data: [] }).api.getBars({ instrumentId: 3 });
    expect(answer).toEqual({ bars: [], from: null, to: null });
  });

  it('bars of ANOTHER instrument are refused (they would be drawn under the wrong name)', async () => {
    await expect(make({ instrumentId: 4, data: [] }).api.getBars({ instrumentId: 3, from: '2026-11-11' })).rejects.toMatchObject({ code: ERROR_CODES.INVALID_RESPONSE });
  });

  it('bars that contradict themselves are INVALID_RESPONSE and carry no server text', async () => {
    const bad = { instrumentId: 3, data: [{ sessionDate: '2026-12-10', open: '900.00', high: '800.00', low: '895.00', close: '900.00', previousClose: null, volume: 1, isFinal: true, note: 'secret server text' }] };
    const error = await make(bad).api.getBars({ instrumentId: 3, from: '2026-11-11' }).catch((caught) => caught);
    expect(error.code).toBe(ERROR_CODES.INVALID_RESPONSE);
    expect(String(error.message)).not.toMatch(/secret/);
  });

  it('listWatchlists reads GET /watchlists with no query, and nothing else (the lists come with their items and quotes)', async () => {
    const { get, api } = make({ data: [{ watchlistId: 1, name: 'Utama', items: [{ instrumentId: 1, symbol: 'BNSA', name: 'A', status: 'ACTIVE', quote: { lastPrice: '1.00', observedAt: '2026-12-10T07:05:00Z', isStale: false } }] }] });
    const signal = new AbortController().signal;
    const lists = await api.listWatchlists({ signal });
    expect(get).toHaveBeenCalledExactlyOnceWith('/watchlists', { signal, query: undefined });
    expect(lists[0].items[0].quote.lastPrice).toBe('1.00');
  });

  it('an unreadable watchlist answer is INVALID_RESPONSE and carries no server text', async () => {
    const error = await make({ data: [{ watchlistId: 1, name: 'x', items: 'secret server text' }] }).api.listWatchlists({}).catch((caught) => caught);
    expect(error.code).toBe(ERROR_CODES.INVALID_RESPONSE);
    expect(String(error.message)).not.toMatch(/secret/);
  });

  it('getIndices reads GET /market/indices', async () => {
    const { get, api } = make({ asOf: '2026-12-10T07:05:00Z', newestMarketSessionDate: null, data: [] });
    expect((await api.getIndices({})).indices).toEqual([]);
    expect(get).toHaveBeenCalledWith('/market/indices', { signal: undefined, query: undefined });
  });

  it('an unreadable body is INVALID_RESPONSE and carries no server text', async () => {
    const { api } = make({ data: 'secret server text' });
    const error = await api.listInstruments({ page: 1, pageSize: 10 }).catch((caught) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(ERROR_CODES.INVALID_RESPONSE);
    expect(String(error.message)).not.toMatch(/secret/);
  });

  it("a failure of the transport is passed on as it is (an AppError with the server's status)", async () => {
    const failure = new AppError('x', { code: 'NOT_FOUND', status: 404 });
    const api = createMarketApi({ get: vi.fn().mockRejectedValue(failure) });
    await expect(api.getQuote({ instrumentId: 1 })).rejects.toBe(failure);
  });

  it('offers reads only', () => {
    const api = createMarketApi({ get: vi.fn() });
    expect(Object.keys(api).sort()).toEqual(['getBars', 'getIndices', 'getInstrument', 'getMarketPhase', 'getMinuteBars', 'getQuote', 'listInstruments', 'listWatchlists']);
  });
});
