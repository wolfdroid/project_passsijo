import { describe, expect, it } from 'vitest';
import {
  normalizeAccounts, normalizeCash, normalizeFeed, normalizeIndices, normalizeInstruments, normalizeOrders, normalizePerformance, normalizePositions,
  normalizeResearch,
} from './dashboardContract.js';

const performance = (over = {}) => ({
  accountId: 1, paperRunId: 2, currency: 'IDR', asOf: '2026-12-10T07:06:00Z', method: 'VAL-1.0', valuationComplete: true, valuationStale: false, missingPriceInstrumentIds: [],
  settledCash: '4992500.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '0.00', marketValue: '5500000.00', totalEquity: '10492500.00',
  netContributions: '10000000.00', netProfitLoss: '492500.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '492500.00', carryingCost: '5007500.00', returnPercent: null,
  holdings: [{ instrumentId: 1, symbol: 'AAA', totalQuantity: 1000, settledQuantity: 1000, price: '5500.00', priceAsOf: '2026-12-10T07:05:00Z', isStale: false, marketValue: '5500000.00', carryingCost: '5007500.00', unrealizedProfitLoss: '492500.00' }],
  ...over,
});

describe('accounts', () => {
  it('keeps a UI-safe subset and the active run', () => {
    const [account] = normalizeAccounts({ data: [{ accountId: 1, label: 'Akun', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', createdAt: '2026-11-01T02:00:00Z', secret: 'x', activeRun: { paperRunId: 2, runNumber: 1, startedAt: '2026-12-01T02:00:00Z', rulesVersion: 'R', cashAvailabilityPolicy: 'SETTLED_ONLY', extra: 1 } }] });
    expect(account).toEqual({ accountId: 1, label: 'Akun', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: { paperRunId: 2, runNumber: 1, startedAt: '2026-12-01T02:00:00Z', rulesVersion: 'R', cashAvailabilityPolicy: 'SETTLED_ONLY' } });
    expect(JSON.stringify(account)).not.toMatch(/secret|createdAt|extra/);
  });

  it('accepts no active run, and refuses a bad id, a non-list, or a missing label', () => {
    expect(normalizeAccounts({ data: [{ accountId: 1, label: 'A', mode: 'PAPER', currency: 'IDR', status: 'ACTIVE', activeRun: null }] })[0].activeRun).toBeNull();
    expect(normalizeAccounts({ data: [] })).toEqual([]);
    expect(() => normalizeAccounts({ data: [{ accountId: 0, label: 'A', mode: 'P', currency: 'IDR', status: 'ACTIVE' }] })).toThrow(TypeError);
    expect(() => normalizeAccounts({ data: 'x' })).toThrow(TypeError);
    expect(() => normalizeAccounts(null)).toThrow(TypeError);
    expect(() => normalizeAccounts({ data: [{ accountId: 1, mode: 'P', currency: 'IDR', status: 'A' }] })).toThrow(TypeError);
  });
});

describe('performance', () => {
  it('keeps money as strings and the valuation of each holding', () => {
    const result = normalizePerformance(performance());
    expect(result).toMatchObject({ totalEquity: '10492500.00', netProfitLoss: '492500.00', settledCash: '4992500.00', marketValue: '5500000.00', valuationComplete: true });
    expect(result.holdings[0]).toMatchObject({ instrumentId: 1, symbol: 'AAA', price: '5500.00', marketValue: '5500000.00', unrealizedProfitLoss: '492500.00' });
    expect(result).not.toHaveProperty('returnPercent');
  });

  it('keeps null as null (an unvalued holding is not zero)', () => {
    const result = normalizePerformance(performance({ marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null, valuationComplete: false, holdings: [{ instrumentId: 1, symbol: 'AAA', totalQuantity: 10, price: null, priceAsOf: null, isStale: false, marketValue: null, unrealizedProfitLoss: null }] }));
    expect(result.totalEquity).toBeNull();
    expect(result.netProfitLoss).toBeNull();
    expect(result.holdings[0].price).toBeNull();
  });

  it.each([
    ['a number instead of money', { totalEquity: 10492500 }],
    ['money with the wrong decimals', { settledCash: '4992500.5' }],
    ['a required amount that is null', { settledCash: null }],
    ['a flag that is not a boolean', { valuationComplete: 'yes' }],
    ['a bad time', { asOf: 'yesterday' }],
    ['holdings that are not a list', { holdings: null }],
  ])('refuses %s', (_name, over) => {
    expect(() => normalizePerformance(performance(over))).toThrow(TypeError);
  });
});

describe('cash, positions, instruments, orders', () => {
  it('cash keeps buying power as money', () => {
    expect(normalizeCash({ asOf: '2026-12-10T07:06:00Z', settledCash: '1.00', buyingPower: '0.50' })).toEqual({ asOf: '2026-12-10T07:06:00Z', settledCash: '1.00', buyingPower: '0.50' });
    expect(() => normalizeCash({ asOf: '2026-12-10T07:06:00Z', settledCash: '1.00', buyingPower: null })).toThrow(TypeError);
  });

  it('positions keep the average cost, which may be null', () => {
    const [position] = normalizePositions({ data: [{ positionId: 5, instrumentId: 1, symbol: 'AAA', name: 'x', totalQuantity: 1000, averageCost: null, asOf: '2026-12-10T07:06:00Z' }] });
    expect(position).toMatchObject({ positionId: 5, instrumentId: 1, totalQuantity: 1000, averageCost: null });
    expect(() => normalizePositions({ data: [{ positionId: 5, instrumentId: 1, symbol: 'AAA', totalQuantity: -1 }] })).toThrow(TypeError);
  });

  it('instruments keep the lot size, or null', () => {
    expect(normalizeInstruments({ data: [{ instrumentId: 1, symbol: 'AAA', lotSize: 100 }, { instrumentId: 2, symbol: 'BBB', lotSize: null }] }).map((i) => i.lotSize)).toEqual([100, null]);
    expect(() => normalizeInstruments({ data: [{ instrumentId: 1, symbol: 'AAA', lotSize: 0 }] })).toThrow(TypeError);
  });

  it('orders keep side, quantity, limit and the time of submission (else of queueing, else null)', () => {
    const base = { orderId: 9, instrumentId: 1, symbol: 'AAA', side: 'BUY', quantity: 500, limitPrice: '5000.00', status: 'WORKING' };
    const rows = normalizeOrders({ data: [{ ...base, submittedAt: '2026-12-10T07:00:00Z', queuedAt: null }, { ...base, orderId: 8, submittedAt: null, queuedAt: '2026-12-10T06:00:00Z' }, { ...base, orderId: 7, submittedAt: null, queuedAt: null }] });
    expect(rows.map((row) => row.placedAt)).toEqual(['2026-12-10T07:00:00Z', '2026-12-10T06:00:00Z', null]);
    expect(() => normalizeOrders({ data: [{ ...base, side: 'HOLD' }] })).toThrow(TypeError);
    expect(normalizeOrders({ data: [{ ...base, filledQuantity: 200 }, base] }).map((row) => row.filledQuantity)).toEqual([200, null]); // a filled quantity that is not given is not zero
    expect(() => normalizeOrders({ data: [{ ...base, filledQuantity: -1 }] })).toThrow(TypeError);
  });
});

describe('indices, research, feed', () => {
  it('index levels stay decimal strings; a missing level is null', () => {
    const answer = normalizeIndices({ asOf: '2026-12-10T07:06:00Z', newestMarketSessionDate: '2026-12-10', data: [{ indexId: 1, code: 'X', name: 'Indeks', sessionDate: '2026-03-02', close: '1248.3700', previousClose: null, isStale: true }] });
    expect(answer.indices[0]).toMatchObject({ close: '1248.3700', previousClose: null, isStale: true });
    expect(() => normalizeIndices({ asOf: '2026-12-10T07:06:00Z', data: [{ indexId: 1, code: 'X', name: 'I', close: 'abc', isStale: false }] })).toThrow(TypeError);
    expect(() => normalizeIndices({ asOf: '2026-12-10T07:06:00Z', data: [{ indexId: 1, code: 'X', name: 'I', close: '1.0', isStale: 'true' }] })).toThrow(TypeError);
  });

  it('research keeps title, publisher and the current version', () => {
    const [item] = normalizeResearch({ data: [{ documentId: 3, title: 'T', publisher: 'P', currentVersion: { versionNo: 2, publishedAt: '2026-12-08T03:00:00Z' } }, { documentId: 4, title: 'U', publisher: 'P', currentVersion: null }] });
    expect(item).toEqual({ documentId: 3, title: 'T', publisher: 'P', versionNo: 2, publishedAt: '2026-12-08T03:00:00Z' });
    expect(normalizeResearch({ data: [{ documentId: 4, title: 'U', publisher: 'P', currentVersion: null }] })[0]).toMatchObject({ versionNo: null, publishedAt: null });
  });

  it('feed keeps plain text as text and drops everything else', () => {
    const [post] = normalizeFeed({ data: [{ postId: 7, author: { displayName: 'Nadia', handle: 'n', badge: 'B' }, publishedAt: '2026-12-10T05:06:00Z', content: { title: null, body: '<b>halo</b>', conflictDisclosure: '' }, replyCount: 8, isMine: true, myReaction: 'LIKE' }] });
    expect(post).toEqual({ postId: 7, authorName: 'Nadia', authorHandle: 'n', publishedAt: '2026-12-10T05:06:00Z', title: null, body: '<b>halo</b>', replyCount: 8 });
    expect(() => normalizeFeed({ data: [{ postId: 7, author: null, content: { body: 'x' }, replyCount: 0 }] })).toThrow(TypeError);
  });
});
