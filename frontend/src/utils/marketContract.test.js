import { describe, expect, it } from 'vitest';
import { normalizeBars, normalizeInstrument, normalizeInstrumentPage, normalizeMinuteBars, normalizeQuote, normalizeWatchlists } from './marketContract.js';

const instrument = (over = {}) => ({ instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', assetType: 'EQUITY', currency: 'IDR', venueCode: 'SIMX', lotSize: 100, settlementDays: 2, ...over });
const page = (over = {}) => ({ data: [instrument(), instrument({ instrumentId: 2, symbol: 'BMDK' })], page: 1, pageSize: 10, total: 2, ...over });
const quote = (over = {}) => ({ instrumentId: 1, symbol: 'BNSA', quoteId: 9, observedAt: '2026-12-10T07:05:00Z', asOf: '2026-12-10T07:06:00Z', lastPrice: '5500.00', bidPrice: null, askPrice: null, tradingStatus: 'TRADING', isStale: false, ageSeconds: 60, maxQuoteAgeSeconds: 300, ...over });

describe('normalizeInstrumentPage', () => {
  it('keeps the checked fields and the paging the server reports; drops what the contract does not promise to every list item', () => {
    const answer = normalizeInstrumentPage(page());
    expect(answer.items).toEqual([
      { instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', lotSize: 100, settlementDays: 2, latestDay: null },
      { instrumentId: 2, symbol: 'BMDK', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', lotSize: 100, settlementDays: 2, latestDay: null },
    ]);
    expect([answer.page, answer.pageSize, answer.total]).toEqual([1, 10, 2]);
    expect(answer.items[0]).not.toHaveProperty('venueCode');
  });

  it('latestDay keeps the previous close, high, low and volume; a price it does not have stays null; an unreadable one is refused', () => {
    const day = (over) => normalizeInstrumentPage(page({ data: [instrument({ latestDay: { sessionDate: '2026-12-10', lastPrice: '5500.00', previousClose: '5350.00', high: '5525.00', low: null, volume: 1248000, ...over } })] })).items[0].latestDay;
    expect(day()).toEqual({ previousClose: '5350.00', high: '5525.00', low: null, volume: 1248000 });
    expect(() => day({ high: 5525 })).toThrow(TypeError);
    expect(() => day({ volume: -1 })).toThrow(TypeError);
  });

  it('an empty page is valid (the total tells whether the catalogue is empty or the page is out of range)', () => {
    expect(normalizeInstrumentPage(page({ data: [], total: 0 }))).toEqual({ items: [], page: 1, pageSize: 10, total: 0 });
    expect(normalizeInstrumentPage(page({ data: [], page: 9, total: 25 })).total).toBe(25);
  });

  it('nullable lotSize and settlementDays stay null (never zero)', () => {
    const [item] = normalizeInstrumentPage(page({ data: [instrument({ lotSize: null, settlementDays: null })] })).items;
    expect(item.lotSize).toBeNull();
    expect(item.settlementDays).toBeNull();
  });

  it.each([
    ['not an object', null],
    ['no list', { page: 1, pageSize: 10, total: 0 }],
    ['page 0', page({ page: 0 })],
    ['page as text', page({ page: '1' })],
    ['pageSize above 100', page({ pageSize: 101 })],
    ['pageSize 0', page({ pageSize: 0 })],
    ['negative total', page({ total: -1 })],
    ['fractional total', page({ total: 1.5 })],
    ['more items than pageSize', page({ pageSize: 1 })],
    ['a repeated instrument', page({ data: [instrument(), instrument()] })],
    ['an item without an id', page({ data: [instrument({ instrumentId: undefined })] })],
    ['an item with a text id', page({ data: [instrument({ instrumentId: '1' })] })],
    ['an item with an unknown status', page({ data: [instrument({ status: 'MAYBE' })] })],
    ['an item without a name', page({ data: [instrument({ name: '' })] })],
    ['a zero lotSize', page({ data: [instrument({ lotSize: 0 })] })],
  ])('refuses %s', (_name, body) => {
    expect(() => normalizeInstrumentPage(body)).toThrow(TypeError);
  });
});

describe('normalizeInstrument', () => {
  it('reads one instrument with its price steps, and leaves out the price limit method (no range is made from it)', () => {
    const answer = normalizeInstrument(instrument({ priceStepRules: { bands: [{ below: 5000, tick: 10 }, { tick: 25 }] }, priceLimit: { method: 'PERCENT_OF_REFERENCE', parameters: { pct: 5 } } }));
    expect(answer).toEqual({ instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', lotSize: 100, settlementDays: 2, priceSteps: [{ below: '5000.00', tick: '10.00' }, { below: null, tick: '25.00' }] });
  });

  it('no rule in force is null; a rule of another shape is refused, never guessed', () => {
    expect(normalizeInstrument(instrument({ priceStepRules: null })).priceSteps).toBeNull();
    expect(() => normalizeInstrument(instrument({ priceStepRules: { tickSize: '5.00' } }))).toThrow(TypeError);
  });

  it('refuses a body that is not an instrument', () => {
    expect(() => normalizeInstrument([])).toThrow(TypeError);
    expect(() => normalizeInstrument({ error: { code: 'X' } })).toThrow(TypeError);
  });
});

describe('normalizeQuote', () => {
  it('keeps the price as exact money text, the instant, the freshness and the trading status', () => {
    expect(normalizeQuote(quote())).toEqual({ instrumentId: 1, symbol: 'BNSA', lastPrice: '5500.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', isStale: false, ageSeconds: 60, maxQuoteAgeSeconds: 300 });
  });

  it('does not carry the quote\'s own clock: the day of the chart ranges is not read from a quote', () => {
    expect(normalizeQuote(quote())).not.toHaveProperty('asOf');
  });

  it('a missing maxQuoteAgeSeconds stays null', () => {
    expect(normalizeQuote(quote({ maxQuoteAgeSeconds: null })).maxQuoteAgeSeconds).toBeNull();
  });

  it('has no change or percentage: the contract has none, so none is invented', () => {
    const answer = normalizeQuote(quote({ change: '150.00', changePercent: '2.8' }));
    expect(Object.keys(answer)).not.toContain('change');
    expect(Object.keys(answer)).not.toContain('changePercent');
  });

  it.each([
    ['a number price', quote({ lastPrice: 5500 })],
    ['a price with a float tail', quote({ lastPrice: '5500.1' })],
    ['no price', quote({ lastPrice: undefined })],
    ['a null price', quote({ lastPrice: null })],
    ['an instant without Z', quote({ observedAt: '2026-12-10T07:05:00' })],
    ['no instant', quote({ observedAt: undefined })],
    ['isStale as text', quote({ isStale: 'false' })],
    ['an unknown trading status', quote({ tradingStatus: 'OPEN' })],
    ['a negative age', quote({ ageSeconds: -1 })],
    ['a missing id', quote({ instrumentId: undefined })],
  ])('refuses %s', (_name, body) => {
    expect(() => normalizeQuote(body)).toThrow(TypeError);
  });
});

const bar = (over = {}) => ({ sessionDate: '2026-12-10', open: '5350.00', high: '5525.00', low: '5300.00', close: '5500.00', previousClose: '5350.00', lowerLimit: '4000.00', upperLimit: '6000.00', volume: 1248000, turnover: '1.00', isFinal: false, revisionNo: 1, availableAt: '2026-12-10T07:05:00Z', ...over });
const bars = (list, over = {}) => ({ instrumentId: 1, symbol: 'BNSA', synthetic: true, from: '2026-12-01', to: '2026-12-10', asOf: '2026-12-10T07:06:00Z', data: list, ...over });

describe('normalizeMinuteBars', () => {
  const minute = (over = {}) => ({ startsAt: '2026-12-10T07:04:00.000Z', open: '5475.00', high: '5500.00', low: '5475.00', close: '5500.00', isFinal: true, ...over });
  const answer = (list) => ({ instrumentId: 1, symbol: 'BNSA', synthetic: true, sessionDate: '2026-12-10', asOf: '2026-12-10T07:06:00Z', data: list });
  const next = minute({ startsAt: '2026-12-10T07:05:00.000Z', isFinal: false });

  it('keeps every minute as it came; no price yet is an empty list', () => {
    expect(normalizeMinuteBars(answer([minute(), next]))).toEqual({ instrumentId: 1, bars: [minute(), next] });
    expect(normalizeMinuteBars({ ...answer([]), sessionDate: null }).bars).toEqual([]);
  });

  it.each([
    ['the wrong order', [next, minute()]],
    ['the same minute twice', [minute(), minute()]],
    ['no instant', [minute({ startsAt: '2026-12-10' })]],
    ['a missing price', [minute({ open: null })]],
    ['no price at all', [minute({ open: null, high: null, low: null, close: null })]],
    ['a high below the close', [minute({ high: '5475.00' })]],
    ['no isFinal', [minute({ isFinal: undefined })]],
  ])('refuses %s', (_name, list) => {
    expect(() => normalizeMinuteBars(answer(list))).toThrow(TypeError);
  });
});

describe('normalizeBars', () => {
  it('keeps the checked fields of each bar, with the prices as exact money text, and drops what no screen needs', () => {
    const answer = normalizeBars(bars([bar()]));
    expect(answer).toEqual({ instrumentId: 1, from: '2026-12-01', to: '2026-12-10', bars: [{ sessionDate: '2026-12-10', open: '5350.00', high: '5525.00', low: '5300.00', close: '5500.00', previousClose: '5350.00', lowerLimit: '4000.00', upperLimit: '6000.00', volume: 1248000, isFinal: false }] });
  });

  it('price limits may be missing; malformed or contradicting ones are refused', () => {
    expect(normalizeBars(bars([bar({ lowerLimit: null, upperLimit: undefined })])).bars[0]).toMatchObject({ lowerLimit: null, upperLimit: null });
    expect(() => normalizeBars(bars([bar({ lowerLimit: 4000 })]))).toThrow(TypeError);
    expect(() => normalizeBars(bars([bar({ lowerLimit: '7000.00' })]))).toThrow(TypeError);
  });

  it('an empty list is valid (no history is not an error)', () => {
    expect(normalizeBars(bars([])).bars).toEqual([]);
  });

  it('a day without any price keeps its nulls (never zero); a null previous close stays null', () => {
    const [one] = normalizeBars(bars([bar({ open: null, high: null, low: null, close: null, previousClose: null, volume: 0 })])).bars;
    expect([one.open, one.high, one.low, one.close, one.previousClose]).toEqual([null, null, null, null, null]);
    expect(one.volume).toBe(0);
  });

  it('bars are put in ascending order of date, whatever order they came in', () => {
    const answer = normalizeBars(bars([bar({ sessionDate: '2026-12-10' }), bar({ sessionDate: '2026-12-08' }), bar({ sessionDate: '2026-12-09' })]));
    expect(answer.bars.map((item) => item.sessionDate)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
  });

  it('the dates the server used are kept (the `to` of a request with no `to` is the server\'s day); half an answer, a reversed pair or a non-date gives none', () => {
    expect(normalizeBars(bars([], { from: '2026-11-11', to: '2026-12-11' }))).toMatchObject({ from: '2026-11-11', to: '2026-12-11' });
    for (const over of [{ to: undefined }, { from: undefined }, { from: '2026-12-11', to: '2026-12-10' }, { to: '2026-02-30' }, { to: '2026-12-10T00:00:00Z' }, { to: 20261210 }, { to: null }]) {
      expect(normalizeBars(bars([], over))).toMatchObject({ from: null, to: null });
    }
  });

  it('keeps the decimals exactly (no floating point)', () => {
    const [one] = normalizeBars(bars([bar({ open: '0.10', high: '0.30', low: '0.10', close: '0.20' })])).bars;
    expect([one.open, one.high, one.low, one.close]).toEqual(['0.10', '0.30', '0.10', '0.20']);
  });

  it.each([
    ['not an object', null],
    ['no list', { instrumentId: 1 }],
    ['no instrument id', bars([], { instrumentId: undefined })],
    ['a text instrument id', bars([], { instrumentId: '1' })],
    ['a date that is not a calendar date', bars([bar({ sessionDate: '2026-02-30' })])],
    ['a date with a time', bars([bar({ sessionDate: '2026-12-10T00:00:00Z' })])],
    ['a number price', bars([bar({ open: 5350 })])],
    ['a price with one decimal', bars([bar({ close: '5500.5' })])],
    ['a price with a comma', bars([bar({ close: '5.500,00' })])],
    ['some prices missing (open null, the rest given)', bars([bar({ open: null })])],
    ['a close missing', bars([bar({ close: null })])],
    ['low above high', bars([bar({ low: '5600.00' })])],
    ['low above the open', bars([bar({ open: '5200.00', low: '5300.00' })])],
    ['high below the close', bars([bar({ high: '5400.00' })])],
    ['high below the open', bars([bar({ high: '5300.00', close: '5300.00', low: '5300.00' })])],
    ['a bad previous close', bars([bar({ previousClose: '5350' })])],
    ['a negative volume', bars([bar({ volume: -1 })])],
    ['a fractional volume', bars([bar({ volume: 1.5 })])],
    ['a text volume', bars([bar({ volume: '10' })])],
    ['no isFinal', bars([bar({ isFinal: undefined })])],
    ['a date twice', bars([bar(), bar()])],
    ['far too many bars', bars(Array.from({ length: 401 }, (_, i) => bar({ sessionDate: new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10) })))],
  ])('refuses %s', (_name, body) => {
    expect(() => normalizeBars(body)).toThrow(TypeError);
  });
});

const wquote = (over = {}) => ({ lastPrice: '5500.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 60, isStale: false, ...over });
const witem = (over = {}) => ({ instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', sortOrder: 1, addedAt: '2026-12-01T02:00:00Z', quote: wquote(), ...over });
const wlist = (over = {}) => ({ watchlistId: 1, name: 'Pantauan utama', createdAt: '2026-12-01T02:00:00Z', items: [witem(), witem({ instrumentId: 2, symbol: 'BMDK', sortOrder: 2 })], ...over });

describe('normalizeWatchlists', () => {
  it('keeps each list with its items in the server\'s order, and the quote that came WITH each item; drops what no screen needs', () => {
    const [list] = normalizeWatchlists({ data: [wlist()] });
    expect(list).toEqual({
      watchlistId: 1,
      name: 'Pantauan utama',
      items: [
        { instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', quote: { lastPrice: '5500.00', observedAt: '2026-12-10T07:05:00Z', tradingStatus: 'TRADING', ageSeconds: 60, isStale: false } },
        { instrumentId: 2, symbol: 'BMDK', name: 'PT Bank Nusa Sentosa Tbk (SIM)', status: 'ACTIVE', quote: expect.any(Object) },
      ],
    });
  });

  it('no watchlist at all, and a list without items, are valid (empty is not an error)', () => {
    expect(normalizeWatchlists({ data: [] })).toEqual([]);
    expect(normalizeWatchlists({ data: [wlist({ items: [] })] })[0].items).toEqual([]);
  });

  it('a missing quote stays null and a quote without a price keeps lastPrice null (never zero); there is no change or previous close on an item', () => {
    const [list] = normalizeWatchlists({ data: [wlist({ items: [witem({ quote: null }), witem({ instrumentId: 2, quote: wquote({ lastPrice: null }) }), witem({ instrumentId: 3, quote: undefined })] })] });
    expect(list.items[0].quote).toBeNull();
    expect(list.items[1].quote.lastPrice).toBeNull();
    expect(list.items[2].quote).toBeNull();
    for (const item of list.items) expect(Object.keys(item)).not.toEqual(expect.arrayContaining(['change', 'previousClose']));
  });

  it('keeps the stale flag, the age and the trading status of the item\'s own quote', () => {
    const [list] = normalizeWatchlists({ data: [wlist({ items: [witem({ quote: wquote({ isStale: true, ageSeconds: 900, tradingStatus: 'HALTED' }) })] })] });
    expect(list.items[0].quote).toMatchObject({ isStale: true, ageSeconds: 900, tradingStatus: 'HALTED' });
  });

  it.each([
    ['not an object', null],
    ['no list', {}],
    ['a list that is not a list', { data: 'x' }],
    ['more than 10 watchlists', { data: Array.from({ length: 11 }, (_, i) => wlist({ watchlistId: i + 1 })) }],
    ['a watchlist twice', { data: [wlist(), wlist()] }],
    ['a list without a text name', { data: [wlist({ name: '' })] }],
    ['a list with a text id', { data: [wlist({ watchlistId: '1' })] }],
    ['items that are not a list', { data: [wlist({ items: null })] }],
    ['more than 50 items', { data: [wlist({ items: Array.from({ length: 51 }, (_, i) => witem({ instrumentId: i + 1 })) })] }],
    ['an instrument twice in one list', { data: [wlist({ items: [witem(), witem()] })] }],
    ['an item with a text instrument id', { data: [wlist({ items: [witem({ instrumentId: '1' })] })] }],
    ['an item without a symbol', { data: [wlist({ items: [witem({ symbol: undefined })] })] }],
    ['a price as a number', { data: [wlist({ items: [witem({ quote: wquote({ lastPrice: 5500 }) })] })] }],
    ['a price with one decimal', { data: [wlist({ items: [witem({ quote: wquote({ lastPrice: '5500.5' }) })] })] }],
    ['a quote time that is not an instant', { data: [wlist({ items: [witem({ quote: wquote({ observedAt: 'soon' }) })] })] }],
    ['a stale flag as text', { data: [wlist({ items: [witem({ quote: wquote({ isStale: 'no' }) })] })] }],
    ['a negative age', { data: [wlist({ items: [witem({ quote: wquote({ ageSeconds: -5 }) })] })] }],
  ])('refuses %s', (_name, body) => {
    expect(() => normalizeWatchlists(body)).toThrow(TypeError);
  });

  it('the same instrument in two DIFFERENT lists is fine (it is the user\'s choice)', () => {
    expect(normalizeWatchlists({ data: [wlist(), wlist({ watchlistId: 2, name: 'Bank' })] })).toHaveLength(2);
  });
});
