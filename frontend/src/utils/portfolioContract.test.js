import { describe, expect, it } from 'vitest';
import { normalizeAccountRuns, normalizePortfolioCash, normalizePortfolioPerformance, normalizePortfolioPositions } from './portfolioContract.js';

const NOW = '2026-12-10T07:06:00Z';
const performance = (over = {}) => ({
  accountId: 1, paperRunId: 2, currency: 'IDR', asOf: NOW, method: 'VAL-1.0', valuationComplete: true, valuationStale: false, missingPriceInstrumentIds: [],
  settledCash: '4992500.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '248372.00', marketValue: '5750000.00', totalEquity: '10494128.00', netContributions: '10000000.00',
  netProfitLoss: '494128.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '494128.00', carryingCost: '5255872.00', returnPercent: '4.94',
  holdings: [{ instrumentId: 1, symbol: 'BNSA', totalQuantity: 1000, settledQuantity: 1000, price: '5500.00', priceAsOf: NOW, isStale: false, marketValue: '5500000.00', carryingCost: '5007500.00', unrealizedProfitLoss: '492500.00' }],
  ...over,
});
const cash = (over = {}) => ({ accountId: 1, paperRunId: 2, runStatus: 'ACTIVE', currency: 'IDR', settledCash: '4992500.00', reservedForBuyOrders: '0.00', unsettledBuyPayables: '0.00', unsettledSellReceivables: '0.00', pendingWithdrawals: '0.00', buyingPower: '4992500.00', withdrawableCash: '4992500.00', asOf: NOW, ...over });
const position = (over = {}) => ({ positionId: 1, instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', totalQuantity: 1000, settledQuantity: 1000, reservedForSell: 300, sellableQuantity: 700, costBasis: '5007500.00', averageCost: '5007.50', realizedPnl: '0.00', asOf: NOW, ...over });
const positions = (data = [position()], over = {}) => ({ accountId: 1, paperRunId: 2, data, ...over });

describe('the performance answer', () => {
  it('is read as it is: identity, money as exact strings, flags, and the valuation of each holding', () => {
    const answer = normalizePortfolioPerformance(performance());
    expect(answer).toMatchObject({ accountId: 1, paperRunId: 2, totalEquity: '10494128.00', marketValue: '5750000.00', netProfitLoss: '494128.00', realizedProfitLoss: '0.00', valuationComplete: true, valuationStale: false });
    expect(answer.holdings).toEqual([{ instrumentId: 1, symbol: 'BNSA', totalQuantity: 1000, price: '5500.00', priceAsOf: NOW, isStale: false, marketValue: '5500000.00', unrealizedProfitLoss: '492500.00' }]);
    expect(answer.returnPercent).toBe('4.94');
    expect(normalizePortfolioPerformance(performance({ returnPercent: null })).returnPercent).toBeNull();
    expect(() => normalizePortfolioPerformance(performance({ returnPercent: 4.94 }))).toThrow(TypeError);
  });

  it('keeps null as null and zero as zero: an incomplete valuation has null totals, a flat one has 0.00', () => {
    const incomplete = normalizePortfolioPerformance(performance({ valuationComplete: false, marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null, holdings: [{ instrumentId: 1, symbol: 'X', totalQuantity: 5, price: null, priceAsOf: null, isStale: false, marketValue: null, unrealizedProfitLoss: null }] }));
    expect(incomplete).toMatchObject({ marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null });
    expect(incomplete.holdings[0]).toMatchObject({ price: null, marketValue: null, unrealizedProfitLoss: null });
    expect(normalizePortfolioPerformance(performance({ marketValue: '0.00', realizedProfitLoss: '0.00' }))).toMatchObject({ marketValue: '0.00', realizedProfitLoss: '0.00' });
  });

  it('keeps a negative amount exactly and a huge one without rounding (no floating point)', () => {
    const answer = normalizePortfolioPerformance(performance({ netProfitLoss: '-125000.50', totalEquity: '123456789012345678.99' }));
    expect(answer.netProfitLoss).toBe('-125000.50');
    expect(answer.totalEquity).toBe('123456789012345678.99');
  });

  it.each([
    ['money that is a number', { totalEquity: 10494128 }],
    ['money with one decimal', { settledCash: '4992500.0' }],
    ['money with an exponent', { marketValue: '1e6' }],
    ['a required amount that is null', { settledCash: null }],
    ['a currency that is not IDR', { currency: 'USD' }],
    ['a flag that is not a boolean', { valuationComplete: 'true' }],
    ['an account that is not a positive whole number', { accountId: 0 }],
    ['a run that is a text', { paperRunId: '2' }],
    ['an instant without a zone', { asOf: '2026-12-10T07:06:00' }],
    ['holdings that are not a list', { holdings: null }],
    ['a body that is not an object', null],
  ])('refuses %s', (_name, over) => {
    expect(() => normalizePortfolioPerformance(over === null ? [] : performance(over))).toThrow(TypeError);
  });

  it('refuses a holding listed twice, a holding with a value but no price, and a quantity that is not whole', () => {
    const one = performance().holdings[0];
    expect(() => normalizePortfolioPerformance(performance({ holdings: [one, one] }))).toThrow(/twice/);
    expect(() => normalizePortfolioPerformance(performance({ holdings: [{ ...one, price: null }] }))).toThrow(/no price/);
    expect(() => normalizePortfolioPerformance(performance({ holdings: [{ ...one, totalQuantity: 1.5 }] }))).toThrow(TypeError);
    expect(() => normalizePortfolioPerformance(performance({ holdings: [{ ...one, totalQuantity: -1 }] }))).toThrow(TypeError);
  });

  it('ignores fields the contract does not have (they are never carried to the screen)', () => {
    const answer = normalizePortfolioPerformance(performance({ secretNote: 'x', holdings: [{ ...performance().holdings[0], extra: 1 }] }));
    expect(JSON.stringify(answer)).not.toMatch(/secretNote|extra/);
  });
});

describe('the cash answer', () => {
  it('is read as it is, with the run status', () => {
    expect(normalizePortfolioCash(cash())).toEqual({ accountId: 1, paperRunId: 2, runStatus: 'ACTIVE', asOf: NOW, settledCash: '4992500.00', unsettledBuyPayables: '0.00', unsettledSellReceivables: '0.00', buyingPower: '4992500.00', withdrawableCash: '4992500.00' });
  });
  it.each([['a missing buying power', { buyingPower: undefined }], ['a withdrawable amount that is null', { withdrawableCash: null }], ['an unknown run status', { runStatus: 'PAUSED' }], ['another currency', { currency: 'EUR' }], ['a run that is zero', { paperRunId: 0 }]])('refuses %s', (_name, over) => {
    expect(() => normalizePortfolioCash(cash(over))).toThrow(TypeError);
  });
});

describe('the positions answer', () => {
  it('carries the identity and each holding, with the quantities as whole numbers and an absent sellable quantity as null (never zero)', () => {
    const answer = normalizePortfolioPositions(positions([position(), position({ positionId: 2, instrumentId: 2, symbol: 'BMDK', sellableQuantity: undefined, averageCost: null, name: undefined })]));
    expect(answer.accountId).toBe(1);
    expect(answer.paperRunId).toBe(2);
    expect(answer.positions[0]).toEqual({ positionId: 1, instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', totalQuantity: 1000, settledQuantity: 1000, sellableQuantity: 700, averageCost: '5007.50' });
    expect(answer.positions[1]).toMatchObject({ sellableQuantity: null, averageCost: null, name: null });
  });
  it('an empty list is a valid answer: no holdings', () => {
    expect(normalizePortfolioPositions(positions([])).positions).toEqual([]);
  });
  it.each([
    ['settled above owned', position({ settledQuantity: 1100 })],
    ['sellable above owned', position({ sellableQuantity: 1100 })],
    ['a fractional quantity', position({ totalQuantity: 10.5 })],
    ['a negative quantity', position({ totalQuantity: -10, settledQuantity: undefined, sellableQuantity: undefined })],
    ['an average cost with one decimal', position({ averageCost: '5007.5' })],
    ['a symbol that is empty', position({ symbol: '' })],
  ])('refuses %s', (_name, item) => {
    expect(() => normalizePortfolioPositions(positions([item]))).toThrow(TypeError);
  });
  it('refuses a position id listed twice (it is the key of a row)', () => {
    expect(() => normalizePortfolioPositions(positions([position(), position({ instrumentId: 9, symbol: 'X' })]))).toThrow(/position is listed twice/);
  });

  it('refuses a holding listed twice and a list that is not a list', () => {
    expect(() => normalizePortfolioPositions(positions([position(), position({ positionId: 9 })]))).toThrow(/twice/);
    expect(() => normalizePortfolioPositions({ accountId: 1, paperRunId: 2, data: {} })).toThrow(TypeError);
  });
});

describe('zero-share positions and quantities that contradict each other (12c)', () => {
  it('shares that have not settled can be sellable: they were bought today', () => {
    expect(normalizePortfolioPositions(positions([position({ settledQuantity: 0, reservedForSell: 0, sellableQuantity: 1000 })])).positions[0]).toMatchObject({ settledQuantity: 0, sellableQuantity: 1000 });
  });

  const zero = position({ positionId: 2, instrumentId: 2, symbol: 'BMDK', totalQuantity: 0, settledQuantity: 0, reservedForSell: 0, sellableQuantity: 0, averageCost: null, costBasis: '0.00', realizedPnl: '12000.00' });

  it('a position of zero shares is a VALID answer and is carried as it is: zero shares, null average cost, nothing inferred from it', () => {
    const answer = normalizePortfolioPositions(positions([position(), zero]));
    expect(answer.positions[1]).toEqual({ positionId: 2, instrumentId: 2, symbol: 'BMDK', name: 'PT Bank Nusa Sentosa Tbk (SIM)', totalQuantity: 0, settledQuantity: 0, sellableQuantity: 0, averageCost: null });
  });

  it('a zero position never has sellable shares: sellable above owned, and settled above owned, are refused', () => {
    expect(() => normalizePortfolioPositions(positions([{ ...zero, sellableQuantity: 1 }]))).toThrow(/Sellable/);
    expect(() => normalizePortfolioPositions(positions([{ ...zero, settledQuantity: 1 }]))).toThrow(/Settled/);
  });

  it('a holding of zero shares in the performance answer is valid, and so is one with a missing price', () => {
    const answer = normalizePortfolioPerformance(performance({ holdings: [{ ...performance().holdings[0], totalQuantity: 0, price: null, priceAsOf: null, marketValue: null, unrealizedProfitLoss: null }] }));
    expect(answer.holdings[0]).toMatchObject({ totalQuantity: 0, price: null, marketValue: null });
  });

  it('an instrument id that is zero, negative, fractional or a text is refused for the whole answer (no link could be made from it)', () => {
    for (const bad of [0, -1, 1.5, '1', null]) expect(() => normalizePortfolioPositions(positions([position({ instrumentId: bad })])), String(bad)).toThrow(TypeError);
  });

  it('a decimal with a thousand separator, a sign in front of a positive, or a missing fraction is not money (no repair)', () => {
    for (const bad of ['1,000.00', '+5.00', '5', '5.', '.50', '٥.00']) expect(() => normalizePortfolioPositions(positions([position({ averageCost: bad })])), bad).toThrow(TypeError);
  });
});

describe('the account answer (its runs)', () => {
  const runs = [{ paperRunId: 1, runNumber: 1, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z', endedAt: '2026-12-01T01:59:00Z' }, { paperRunId: 2, runNumber: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z', endedAt: null }];
  it('reads every run with its status and times', () => {
    expect(normalizeAccountRuns({ accountId: 1, runs })).toEqual({ accountId: 1, runs });
  });
  it.each([['a run status outside the contract', [{ ...runs[0], status: 'DELETED' }]], ['a run listed twice', [runs[0], runs[0]]], ['a start that is not an instant', [{ ...runs[0], startedAt: 'yesterday' }]]])('refuses %s', (_name, bad) => {
    expect(() => normalizeAccountRuns({ accountId: 1, runs: bad })).toThrow(TypeError);
  });
  it('refuses an answer without runs', () => {
    expect(() => normalizeAccountRuns({ accountId: 1 })).toThrow(TypeError);
  });
});
