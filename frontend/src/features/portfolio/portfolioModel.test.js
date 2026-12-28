import { describe, expect, it } from 'vitest';
import { buildAllocation, buildEquity, buildHoldings, buildRun, isPerformanceConsistent, ledgerReadsDiffer } from './portfolioModel.js';

const NOW = '2026-12-10T07:06:00Z';
const performance = (over = {}) => ({
  accountId: 1, paperRunId: 2, asOf: NOW, valuationComplete: true, valuationStale: false, settledCash: '4992500.00', unsettledSellReceivables: '0.00', unsettledBuyPayables: '248372.00',
  marketValue: '5750000.00', totalEquity: '10494128.00', netContributions: '10000000.00', netProfitLoss: '494128.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '494128.00', returnPercent: '4.94',
  holdings: [{ instrumentId: 1, symbol: 'BNSA', totalQuantity: 1000, price: '5500.00', priceAsOf: NOW, isStale: false, marketValue: '5500000.00', unrealizedProfitLoss: '492500.00' }], ...over,
});
const cash = { settledCash: '4992500.00', buyingPower: '3427155.50', withdrawableCash: '3427155.50' };

describe('the equity card is COPIED from the contract fields, never computed', () => {
  it('maps each figure to the field the contract names for it', () => {
    const equity = buildEquity({ performance: performance(), cash });
    expect(equity.totalEquity).toBe('10494128.00');
    expect(equity.cash).toEqual({ settled: '4992500.00', buyingPower: '3427155.50', withdrawable: '3427155.50' });
    expect(equity.stocks).toEqual({ marketValue: '5750000.00', payableUnsettled: '248372.00', receivableUnsettled: '0.00' });
    expect(equity.profitLoss).toEqual({ unrealized: '494128.00', realized: '0.00', returnPercent: '4.94' });
  });

  it('the formula line appears only when the contract identities hold for the numbers that came', () => {
    expect(buildEquity({ performance: performance(), cash }).formulaNote).toMatch(/piutang jual/);
    const broken = buildEquity({ performance: performance({ totalEquity: '10494129.00' }), cash });
    expect(broken.formulaNote).toBeNull();
    expect(broken.notes.join(' ')).toMatch(/tidak sesuai dengan rumus/);
    expect(broken.totalEquity).toBe('10494129.00'); // shown as given, with the warning; never "fixed"
  });

  it('checks the identities with exact integer arithmetic (a one-cent difference is caught; a large amount does not lose a digit)', () => {
    expect(isPerformanceConsistent(performance())).toBe(true);
    expect(isPerformanceConsistent(performance({ netProfitLoss: '494128.01' }))).toBe(false);
    const big = performance({ settledCash: '9007199254740993.00', unsettledBuyPayables: '0.00', unsettledSellReceivables: '0.00', marketValue: '1.00', totalEquity: '9007199254740994.00', netContributions: '0.00', netProfitLoss: '9007199254740994.00', unrealizedProfitLoss: '9007199254740994.00' });
    expect(isPerformanceConsistent(big)).toBe(true);
    expect(isPerformanceConsistent({ ...big, totalEquity: '9007199254740995.00' })).toBe(false);
  });

  it('an incomplete valuation keeps its null totals and says so; an old price says so; nothing is replaced by zero', () => {
    const equity = buildEquity({ performance: performance({ valuationComplete: false, valuationStale: true, marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null }), cash });
    expect(equity.totalEquity).toBeNull();
    expect(equity.stocks.marketValue).toBeNull();
    expect(equity.profitLoss.unrealized).toBeNull();
    expect(equity.formulaNote).toBeNull();
    expect(equity.notes.join(' ')).toMatch(/belum lengkap/);
    expect(equity.notes.join(' ')).toMatch(/sudah lama/);
  });

  it('a read that did not answer leaves ITS figures null and the others untouched (no composite from what is left)', () => {
    const noCash = buildEquity({ performance: performance(), cash: null });
    expect(noCash.cash).toEqual({ settled: null, buyingPower: null, withdrawable: null });
    expect(noCash.totalEquity).toBe('10494128.00');
    expect(noCash.partial).toEqual({ performanceMissing: false, cashMissing: true });
    const noPerformance = buildEquity({ performance: null, cash });
    expect(noPerformance.totalEquity).toBeNull();
    expect(noPerformance.stocks).toEqual({ marketValue: null, payableUnsettled: null, receivableUnsettled: null });
    expect(noPerformance.profitLoss).toEqual({ unrealized: null, realized: null, returnPercent: null });
    expect(noPerformance.cash.settled).toBe('4992500.00');
    expect(noPerformance.partial.performanceMissing).toBe(true);
  });
});

describe('the holdings are the positions, valued by the performance and sized by the instruments', () => {
  const positions = [
    { positionId: 1, instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', totalQuantity: 1000, settledQuantity: 1000, sellableQuantity: 700, averageCost: '5007.50' },
    { positionId: 2, instrumentId: 2, symbol: 'BMDK', name: null, totalQuantity: 200, settledQuantity: 0, sellableQuantity: 0, averageCost: null },
  ];
  const lotSizes = new Map([[1, 100]]);

  it('joins by instrument id; a holding without a valuation has null valuation (never zero); an unknown lot size is null (shares)', () => {
    const { rows } = buildHoldings({ positions, performance: performance(), lotSizes });
    expect(rows[0]).toEqual({ id: 1, instrumentId: 1, symbol: 'BNSA', name: 'PT Bank Nusa Sentosa Tbk (SIM)', ownedShares: 1000, sellableShares: 700, zero: false, lotSize: 100, averagePrice: '5007.50', lastPrice: '5500.00', priceAsOf: NOW, priceStale: false, marketValue: '5500000.00', unrealizedProfitLoss: '492500.00' });
    expect(rows[1]).toMatchObject({ symbol: 'BMDK', lotSize: null, averagePrice: null, lastPrice: null, marketValue: null, unrealizedProfitLoss: null, sellableShares: 0 });
  });

  it('with no performance the quantities stay and the valuation is flagged unavailable; the price note is absent', () => {
    const view = buildHoldings({ positions, performance: null, lotSizes });
    expect(view.valuationUnavailable).toBe(true);
    expect(view.priceNote).toBeNull();
    expect(view.rows).toHaveLength(2);
    expect(view.rows.every((row) => row.marketValue === null && row.lastPrice === null)).toBe(true);
  });

  it('the price is the performance price (not a quote), the note says when the value was worked out and from "harga terakhir yang tersedia" (not "penutupan"), and the contract definition of "bisa dijual" is the only rule stated', () => {
    const view = buildHoldings({ positions, performance: performance(), lotSizes });
    expect(view.priceNote).toMatch(/^Dihitung 10 Des 2026.*dari harga terakhir yang tersedia$/); // asOf of the read is the time of the REQUEST, so the note does not call it the price's time
    expect(view.priceNote).not.toMatch(/penutupan|Harga terakhir yang tersedia, per/);
    expect(view.note).toMatch(/yang dimiliki dikurangi yang ditahan/);
    expect(view.note).not.toMatch(/T\+2|08\.00/);
  });

  it('an empty list is no holdings (a row list of zero), not "unavailable"', () => {
    const view = buildHoldings({ positions: [], performance: performance(), lotSizes });
    expect(view.rows).toEqual([]);
    expect(view.valuationUnavailable).toBe(false);
  });

  it('an old price is flagged on its own row', () => {
    const stale = performance({ holdings: [{ ...performance().holdings[0], isStale: true }] });
    expect(buildHoldings({ positions, performance: stale, lotSizes }).rows[0].priceStale).toBe(true);
  });
});

describe('the run card', () => {
  const run = { paperRunId: 2, runNumber: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z' };
  const runs = [
    { paperRunId: 1, runNumber: 1, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z', endedAt: '2026-12-01T01:59:00Z' },
    { paperRunId: 2, runNumber: 2, status: 'ACTIVE', startedAt: '2026-12-01T02:00:00Z', endedAt: null },
  ];
  it('names the run, labels the amount for what it is (net contributions), and finds the run before it', () => {
    const view = buildRun({ run, runs, performance: performance() });
    expect(view).toEqual({ active: 'Run 2, sejak 1 Des 2026', capitalLabel: 'Modal bersih run', netContributions: '10000000.00', previous: 'Run 1, ditutup 1 Des 2026' });
  });
  it('previous is undefined while the runs are unknown and null when there is none; no performance means no amount', () => {
    expect(buildRun({ run, runs: null, performance: null })).toMatchObject({ previous: undefined, netContributions: null });
    expect(buildRun({ run, runs: [runs[1]], performance: null }).previous).toBeNull();
  });
  it('an archived run on screen says so and does not count itself as the previous one', () => {
    const view = buildRun({ run: { ...run, paperRunId: 1, runNumber: 1, status: 'ARCHIVED', startedAt: '2026-11-01T02:00:00Z' }, runs, performance: null });
    expect(view.active).toBe('Run 1, diarsipkan, dimulai 1 Nov 2026');
    expect(view.previous).toBeNull();
  });
  it('no run on screen is no text (the card says "Belum tersedia")', () => {
    expect(buildRun({ run: null, runs: null, performance: null }).active).toBeNull();
  });
});

describe('the identities of the contract (12c): which are checked, with what, and what is NOT checked', () => {
  it('(3) netProfitLoss = realizedProfitLoss + unrealizedProfitLoss is checked when all three are given, and a one-sen difference is a contradiction', () => {
    expect(isPerformanceConsistent(performance())).toBe(true);
    expect(isPerformanceConsistent(performance({ realizedProfitLoss: '0.01' }))).toBe(false);
    expect(isPerformanceConsistent(performance({ unrealizedProfitLoss: '494127.99' }))).toBe(false);
  });

  it('an identity that needs an amount that is null is NOT checked (null is "not known", never zero): an incomplete valuation is not a contradiction', () => {
    const incomplete = performance({ valuationComplete: false, marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null });
    expect(isPerformanceConsistent(incomplete)).toBe(true);
    expect(isPerformanceConsistent(performance({ netProfitLoss: null, unrealizedProfitLoss: null }))).toBe(true);
  });

  it('"marketValue is the sum of the holdings" is not stated by the contract text, so it is not enforced: figures of the holdings that do not add up to the market value are not called inconsistent', () => {
    const odd = performance({ holdings: [{ ...performance().holdings[0], marketValue: '1.00' }] });
    expect(isPerformanceConsistent(odd)).toBe(true);
  });

  it('negative amounts and a loss are checked the same way', () => {
    const loss = performance({ totalEquity: '9000000.00', marketValue: '4255872.00', netProfitLoss: '-1000000.00', realizedProfitLoss: '0.00', unrealizedProfitLoss: '-1000000.00', netContributions: '10000000.00' });
    expect(isPerformanceConsistent(loss)).toBe(true);
  });
});

describe('a valuation that is not complete has no value figures (12d)', () => {
  const incomplete = (over = {}) => performance({ valuationComplete: false, marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null, ...over });
  it('is consistent when every value figure is null, and a figure given with `valuationComplete` false contradicts the contract', () => {
    expect(isPerformanceConsistent(incomplete())).toBe(true);
    for (const over of [{ marketValue: '1.00' }, { totalEquity: '1.00' }, { netProfitLoss: '1.00' }, { unrealizedProfitLoss: '1.00' }]) expect(isPerformanceConsistent(incomplete(over)), JSON.stringify(over)).toBe(false);
  });
  it('a complete valuation is not required to have them (only the documented direction is enforced), and the cash balances never matter here', () => {
    expect(isPerformanceConsistent(performance({ valuationComplete: true }))).toBe(true);
  });
  it('the equity card then shows the figures as given with the warning, and no formula line', () => {
    const view = buildEquity({ performance: incomplete({ marketValue: '5.00' }), cash });
    expect(view.notes.join(' ')).toMatch(/tidak sesuai dengan rumus/);
    expect(view.formulaNote).toBeNull();
    expect(view.stocks.marketValue).toBe('5.00');
  });
});

describe('the split of cash and shares', () => {
  it('gives the shares of the Beranda with the two amounts of the contract', () => {
    expect(buildAllocation(performance()).slices).toEqual([
      { id: 'cash', label: 'Kas', share: 46.5, amount: '4992500.00' },
      { id: 'stocks', label: 'Saham', share: 53.5, amount: '5750000.00' },
    ]);
  });

  it('is not drawn when the value of the shares is not known or the figures contradict each other', () => {
    expect(buildAllocation(performance({ valuationComplete: false, marketValue: null, totalEquity: null, netProfitLoss: null, unrealizedProfitLoss: null }))).toBeNull();
    expect(buildAllocation(performance({ totalEquity: '1.00' }))).toBeNull();
  });
});

describe('two reads of one ledger (12c)', () => {
  it('the cash read and the performance read agree when they give the same balances; any difference in the three they share is "differs"', () => {
    const cashSame = { ...cash, settledCash: '4992500.00', unsettledBuyPayables: '248372.00', unsettledSellReceivables: '0.00' };
    expect(ledgerReadsDiffer(performance(), cashSame)).toBe(false);
    expect(ledgerReadsDiffer(performance(), { ...cashSame, settledCash: '4992501.00' })).toBe(true);
    expect(ledgerReadsDiffer(performance(), { ...cashSame, unsettledBuyPayables: '0.00' })).toBe(true);
    expect(ledgerReadsDiffer(performance(), { ...cashSame, unsettledSellReceivables: '1.00' })).toBe(true);
  });
  it('with one read missing there is nothing to compare (no claim)', () => {
    expect(ledgerReadsDiffer(null, cash)).toBe(false);
    expect(ledgerReadsDiffer(performance(), null)).toBe(false);
  });
  it('the equity card carries the verdict (and nothing else about it)', () => {
    const same = { ...cash, unsettledBuyPayables: '248372.00', unsettledSellReceivables: '0.00' };
    expect(buildEquity({ performance: performance(), cash: same }).readsDiffer).toBe(false);
    expect(buildEquity({ performance: performance(), cash: { ...same, settledCash: '1.00' } }).readsDiffer).toBe(true);
    expect(buildEquity({ performance: performance(), cash: null }).readsDiffer).toBe(false);
  });
});

describe('holdings across two reads and zero-share positions (12c)', () => {
  const owned = { positionId: 1, instrumentId: 1, symbol: 'BNSA', name: 'A', totalQuantity: 1000, settledQuantity: 1000, sellableQuantity: 700, averageCost: '5007.50' };
  const sold = { positionId: 2, instrumentId: 2, symbol: 'BMDK', name: 'B', totalQuantity: 0, settledQuantity: 0, sellableQuantity: 0, averageCost: null };
  const lotSizes = new Map([[1, 100], [2, 100]]);

  it('a position of zero shares is a row as given: zero shares, flagged, no valuation (null, not zero), no average price; nothing is inferred', () => {
    const view = buildHoldings({ positions: [owned, sold], performance: performance(), lotSizes });
    expect(view.rows[1]).toMatchObject({ symbol: 'BMDK', ownedShares: 0, sellableShares: 0, zero: true, averagePrice: null, lastPrice: null, marketValue: null, unrealizedProfitLoss: null });
    expect(view.readsDiffer).toBe(false); // the performance does not value what is not owned: that is not a disagreement
  });

  it('a zero position is kept in the order the service gave (not sorted away, not filtered)', () => {
    const view = buildHoldings({ positions: [sold, owned], performance: performance(), lotSizes });
    expect(view.rows.map((row) => row.symbol)).toEqual(['BMDK', 'BNSA']);
  });

  it('when the two reads disagree about the shares of a holding, its valuation is NOT combined with the other read\'s quantity, and the disagreement is reported', () => {
    const view = buildHoldings({ positions: [{ ...owned, totalQuantity: 1100, settledQuantity: 1100, sellableQuantity: 800 }], performance: performance(), lotSizes });
    expect(view.rows[0]).toMatchObject({ ownedShares: 1100, lastPrice: null, marketValue: null, unrealizedProfitLoss: null, priceAsOf: null });
    expect(view.readsDiffer).toBe(true);
  });

  it('an owned position the performance did not value, and a valued holding the positions do not list, are disagreements too', () => {
    expect(buildHoldings({ positions: [owned], performance: performance({ holdings: [] }), lotSizes }).readsDiffer).toBe(true);
    const extra = { instrumentId: 9, symbol: 'X', totalQuantity: 5, price: '1.00', priceAsOf: NOW, isStale: false, marketValue: '5.00', unrealizedProfitLoss: '0.00' };
    expect(buildHoldings({ positions: [owned], performance: performance({ holdings: [...performance().holdings, extra] }), lotSizes }).readsDiffer).toBe(true);
  });

  it('without the performance there is nothing to disagree with (the valuation is unavailable instead)', () => {
    const view = buildHoldings({ positions: [owned], performance: null, lotSizes });
    expect(view.readsDiffer).toBe(false);
    expect(view.valuationUnavailable).toBe(true);
  });

  it('the time the price was observed is carried as given; an old price keeps its flag', () => {
    const stale = performance({ holdings: [{ ...performance().holdings[0], isStale: true, priceAsOf: '2026-12-09T03:00:00Z' }] });
    expect(buildHoldings({ positions: [owned], performance: stale, lotSizes }).rows[0]).toMatchObject({ priceStale: true, priceAsOf: '2026-12-09T03:00:00Z' });
  });
});
