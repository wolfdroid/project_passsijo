import { describe, expect, it } from 'vitest';
import { account, instruments, performance } from '../../test/dashboardSections.js';
import { buildCommunity, buildEquity, buildHero, buildIndex, buildOrders, buildPositions, buildResearch, buildSplit, describeSectionError, formatDateOnly } from './dashboardModel.js';

describe('hero', () => {
  it('names the account and the active run it shows', () => {
    expect(buildHero(account)).toEqual({ name: 'Akun simulasi utama', detail: 'Run 2, aktif sejak 1 Des 2026' });
    expect(buildHero({ ...account, activeRun: null })).toEqual({ name: 'Akun simulasi utama', detail: 'Belum ada run aktif' });
    expect(buildHero(null)).toBeNull();
  });
});

describe('equity', () => {
  it('shares of cash and shares add up to 100%, also when payables are not settled yet (the whole is cash plus shares)', () => {
    const withPayables = { ...performance, settledCash: '4992500.00', unsettledBuyPayables: '248372.00', marketValue: '5750000.00', totalEquity: '10494128.00', netProfitLoss: '494128.00' };
    const equity = buildEquity({ performance: withPayables, cash: null });
    expect(equity.consistent).toBe(true);
    expect(equity.cashShare).toBe('46,5%');
    expect(equity.stockShare).toBe('53,5%');
  });

  it('an unvalued holding gives no total, no share and no profit: null, never zero', () => {
    const equity = buildEquity({ performance: { ...performance, marketValue: null, totalEquity: null, netProfitLoss: null, valuationComplete: false }, cash: null });
    expect(equity).toMatchObject({ totalEquity: null, netProfitLoss: null, stocks: null, cashShare: null, stockShare: null, valuationComplete: false });
  });

  it('buying power comes from the cash read only; without it, it is null', () => {
    expect(buildEquity({ performance, cash: { buyingPower: '3427155.50' } }).buyingPower).toBe('3427155.50');
    expect(buildEquity({ performance, cash: null }).buyingPower).toBeNull();
  });

  it('takes the profit and the money put in as the contract gives them (no return percent)', () => {
    const equity = buildEquity({ performance, cash: null });
    expect(equity).toMatchObject({ netProfitLoss: '492500.00', netContributions: '10000000.00', realizedProfitLoss: '0.00' });
    expect(equity).not.toHaveProperty('returnPercent');
  });
});

describe('positions and orders', () => {
  const rows = [{ positionId: 5, instrumentId: 1, symbol: 'AAA-1', totalQuantity: 1000, averageCost: '5007.50' }];

  it('joins the valuation by instrument and the lot size by instrument', () => {
    expect(buildPositions({ positions: rows, performance, instruments })[0]).toMatchObject({ ticker: 'AAA-1', shares: 1000, lots: 10, averagePrice: '5007.50', lastPrice: '5500.00', marketValue: '5500000.00', unrealizedProfitLoss: '492500.00' });
  });

  it('without the valuation or the instrument rules the parts are null (the cells say "Belum tersedia")', () => {
    expect(buildPositions({ positions: rows, performance: null, instruments: null })[0]).toMatchObject({ lots: null, lastPrice: null, marketValue: null, unrealizedProfitLoss: null });
  });

  it('a quantity that is not a whole number of lots has no lot count', () => {
    expect(buildPositions({ positions: [{ ...rows[0], totalQuantity: 150 }], performance, instruments })[0].lots).toBeNull();
  });

  it('orders keep their words, the lot count and the time', () => {
    const [order] = buildOrders({ orders: [{ orderId: 3, instrumentId: 1, symbol: 'AAA-1', side: 'BUY', quantity: 500, limitPrice: '5500.00', status: 'WORKING', placedAt: null }], instruments });
    expect(order).toMatchObject({ id: '3', side: 'BUY', ticker: 'AAA-1', quantity: 500, lots: 5, limitPrice: '5500.00', status: 'WORKING', placedAt: null });
  });
});

describe('index', () => {
  const answer = (index) => ({ indices: [{ indexId: 1, code: 'X', name: 'Indeks', sessionDate: '2026-03-02', close: '1248.3700', previousClose: '1228.5200', isStale: true, ...index }] });

  it('the change comes from the two closes the service gave', () => {
    expect(buildIndex({ indices: answer({}) })).toMatchObject({ title: 'Indeks', close: 1248.37, change: 19.85, percent: 1.62, isStale: true });
  });

  it('without a previous close there is no change and no percent (not computed from nothing)', () => {
    expect(buildIndex({ indices: answer({ previousClose: null }) })).toMatchObject({ close: 1248.37, change: null, percent: null });
    expect(buildIndex({ indices: answer({ previousClose: '0.0000' }) })).toMatchObject({ change: null, percent: null });
  });

  it('shows the composite index wherever it is in the answer; without it, the first one, not called the composite', () => {
    const item = (code) => answer({ code }).indices[0];
    expect(buildIndex({ indices: { indices: [item('SIM30'), item('SIMBANK'), item('SIMCOMP')] } })).toMatchObject({ code: 'SIMCOMP', isComposite: true });
    expect(buildIndex({ indices: { indices: [item('SIM30'), item('SIMBANK')] } })).toMatchObject({ code: 'SIM30', isComposite: false });
  });

  it('without a level there is no level; with no index at all, nothing', () => {
    expect(buildIndex({ indices: answer({ close: null }) }).close).toBeNull();
    expect(buildIndex({ indices: { indices: [] } })).toBeNull();
  });

  it('builds no history and no breadth: the model has nothing the contract does not give', () => {
    expect(Object.keys(buildIndex({ indices: answer({}) })).sort()).toEqual(['change', 'close', 'code', 'isComposite', 'isStale', 'percent', 'sessionDate', 'title']);
  });
});

describe('research and community', () => {
  it('research meta is publisher, date and version, only what exists', () => {
    expect(buildResearch([{ documentId: 1, title: 'T', publisher: 'P', versionNo: 2, publishedAt: '2026-12-08T03:00:00Z' }])[0]).toEqual({ id: '1', title: 'T', meta: 'P, 8 Des 2026, versi 2' });
    expect(buildResearch([{ documentId: 1, title: 'T', publisher: 'P', versionNo: null, publishedAt: null }])[0].meta).toBe('P');
  });

  it('a post gets initials, a plain-text body, and its title when it has one', () => {
    const [post] = buildCommunity([{ postId: 7, authorName: 'Nadia P.', publishedAt: '2026-12-10T05:06:00Z', title: 'Judul', body: 'Isi', replyCount: 8 }]);
    expect(post).toMatchObject({ id: '7', initials: 'NP', replies: 8, text: 'Judul. Isi' });
    expect(buildCommunity([{ postId: 8, authorName: '', publishedAt: null, title: null, body: 'x', replyCount: 0 }])[0]).toMatchObject({ initials: '?', when: null });
  });

  it('dates are in Jakarta time', () => {
    expect(formatDateOnly('2026-12-31T20:00:00Z')).toBe('1 Jan 2027');
    expect(formatDateOnly(null)).toBeNull();
  });
});

describe('words for a failed read', () => {
  it.each([
    [{ status: 403, code: 'FORBIDDEN', message: 'server text' }, /tidak memiliki akses/],
    [{ status: 404, code: 'ACCOUNT_NOT_FOUND', message: 'server text' }, /tidak ditemukan/],
    [{ status: 409, code: 'CONFLICT', message: 'server text' }, /Run simulasi sudah diganti/],
    [{ status: 429, code: 'TOO_MANY_REQUESTS', message: 'server text' }, /Terlalu banyak permintaan/],
    [{ status: 503, code: 'SERVICE_UNAVAILABLE', message: 'server text' }, /belum dapat dimuat/],
    [{ status: null, code: 'NETWORK_ERROR', message: 'server text' }, /belum dapat dimuat/],
    [{ status: 200, code: 'INVALID_RESPONSE', message: 'server text' }, /tidak dapat dibaca/],
    [null, /belum dapat dimuat/],
  ])('%j is said safely', (error, pattern) => {
    const text = describeSectionError(error);
    expect(text).toMatch(pattern);
    expect(text).not.toMatch(/server text|SERVICE_UNAVAILABLE|FORBIDDEN|503|403/);
  });
});

describe('hardening (Batch 9c): the split of cash and shares', () => {
  const split = (settledCash, marketValue) => buildSplit(settledCash, marketValue);

  it('exact shares that add up to 100%', () => {
    expect(split('4992500.00', '5500000.00')).toEqual({ cashShare: '47,6%', stockShare: '52,4%' });
    expect(split('100.00', '100.00')).toEqual({ cashShare: '50,0%', stockShare: '50,0%' });
    expect(split('0.00', '100.00')).toEqual({ cashShare: '0,0%', stockShare: '100,0%' });
  });

  it.each([
    ['cash is null', [null, '100.00']],
    ['shares are null', ['100.00', null]],
    ['both are zero', ['0.00', '0.00']],
    ['cash is negative', ['-50.00', '100.00']],
    ['shares are negative', ['100.00', '-50.00']],
    ['the whole is negative', ['-100.00', '-100.00']],
  ])('%s: no share at all (never a share above 100%% or below 0%%)', (_name, [cash, stocks]) => {
    expect(split(cash, stocks)).toEqual({ cashShare: null, stockShare: null });
  });

  it('numbers that contradict the contract identities are marked and give no split, and the figures are not corrected', () => {
    const wrongTotal = buildEquity({ performance: { ...performance, totalEquity: '1.00' }, cash: null });
    expect(wrongTotal).toMatchObject({ consistent: false, cashShare: null, stockShare: null, totalEquity: '1.00' });
    const wrongProfit = buildEquity({ performance: { ...performance, netProfitLoss: '1.00' }, cash: null });
    expect(wrongProfit).toMatchObject({ consistent: false, netProfitLoss: '1.00' });
  });

  it('values that cannot be checked (null) are not called inconsistent', () => {
    expect(buildEquity({ performance: { ...performance, marketValue: null, totalEquity: null, netProfitLoss: null }, cash: null }).consistent).toBe(true);
  });

  it('negative equity and a loss are kept as given', () => {
    const loss = buildEquity({ performance: { ...performance, settledCash: '1000.00', marketValue: '0.00', totalEquity: '1000.00', netProfitLoss: '-9999000.00' }, cash: null });
    expect(loss).toMatchObject({ consistent: true, netProfitLoss: '-9999000.00', cashShare: '100,0%', stockShare: '0,0%' });
  });
});

describe('hardening (Batch 9c): the index change is exact', () => {
  const change = (close, previousClose) => buildIndex({ indices: { indices: [{ indexId: 1, code: 'X', name: 'I', sessionDate: null, close, previousClose, isStale: false }] } });

  it('rounds half away from zero at two decimals, from integer arithmetic (no floating point drift)', () => {
    expect(change('1248.3700', '1228.5200')).toMatchObject({ change: 19.85, percent: 1.62 });
    expect(change('1000.0050', '1000.0000')).toMatchObject({ change: 0.01, percent: 0 });
    expect(change('1000.0000', '1000.0050')).toMatchObject({ change: -0.01 });
    expect(change('0.3000', '0.1000')).toMatchObject({ change: 0.2, percent: 200 });
    expect(change('1.1', '1.0')).toMatchObject({ change: 0.1, percent: 10 });
  });

  it('a decrease is negative and exact', () => {
    expect(change('1228.5200', '1248.3700')).toMatchObject({ change: -19.85, percent: -1.59 });
  });

  it.each([
    ['previous is zero', ['100.0000', '0.0000']],
    ['previous is negative', ['100.0000', '-5.0000']],
    ['close is zero', ['0.0000', '100.0000']],
    ['close is null', [null, '100.0000']],
    ['previous is null', ['100.0000', null]],
  ])('%s: no change and no percent', (_name, [close, previous]) => {
    expect(change(close, previous)).toMatchObject({ change: null, percent: null });
  });
});

describe('hardening (Batch 9c): the hero shows the run the cards show', () => {
  it('names the selected run, active or archived', () => {
    expect(buildHero(account, { paperRunId: 42, runNumber: 2, startedAt: '2026-12-01T02:00:00Z', status: 'ACTIVE' }).detail).toBe('Run 2, aktif sejak 1 Des 2026');
    expect(buildHero(account, { paperRunId: 41, runNumber: 1, startedAt: '2026-11-01T02:00:00Z', status: 'ARCHIVED' }).detail).toBe('Run 1, diarsipkan, dimulai 1 Nov 2026');
    expect(buildHero(account, null).detail).toBe('Belum ada run aktif');
  });

  it('positions carry the time of an old price', () => {
    const [row] = buildPositions({ positions: [{ positionId: 5, instrumentId: 1, symbol: 'AAA-1', totalQuantity: 1000, averageCost: '5007.50' }], performance: { ...performance, holdings: [{ ...performance.holdings[0], isStale: true }] }, instruments });
    expect(row).toMatchObject({ priceStale: true, priceAsOf: '2026-12-10T07:05:00Z' });
  });
});
