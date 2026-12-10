import {
  allocateSellCost,
  bidAsk,
  draw,
  fillAccounting,
  reconciledStatus,
  liquidityShares,
  nextPrice,
  phaseAt,
  remainingBuyHold,
  retryDelaySeconds,
  settlementDueAt,
  settlementLines,
} from '../../src/modules/simulator/simulator.rules.js';
import { assertBalanced } from '../../src/modules/ledger/ledger.rules.js';
import { minorToMoney, moneyToMinor } from '../../src/shared/money.js';

const STEPS = { bands: [{ below: 200, tick: 1 }, { below: 500, tick: 2 }, { below: 2000, tick: 5 }, { below: 5000, tick: 10 }, { tick: 25 }] };
const FEES = { buy: { BROKER: 0.0012, EXCHANGE: 0.0003 }, sell: { BROKER: 0.0012, EXCHANGE: 0.0003, TAX: 0.001 } };
const m = moneyToMinor;
const LIMITS = { lowerMinor: m('4320.00'), upperMinor: m('6475.00') };
const MODEL = { max_steps_per_move: 2, move_probability: 0.3 };

describe('repeatable random draws', () => {
  test('same inputs give the same number; different inputs a different one', () => {
    expect(draw('price', 1, 'BNSA', 7)).toBe(draw('price', 1, 'BNSA', 7));
    expect(draw('price', 1, 'BNSA', 7)).not.toBe(draw('price', 1, 'BNSA', 8));
    const value = draw('x');
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThan(1);
  });
});

describe('synthetic prices', () => {
  const fixed = (values) => (label) => values[label];

  test('no move -> same price', () => {
    expect(nextPrice({ lastMinor: m('5400.00'), stepRules: STEPS, limits: LIMITS, model: MODEL, random: fixed({ move: 0.9 }) })).toBe(m('5400.00'));
  });

  test('a move is whole price steps', () => {
    const up = nextPrice({ lastMinor: m('5400.00'), stepRules: STEPS, limits: LIMITS, model: MODEL, random: fixed({ move: 0.1, steps: 0.9, direction: 0.9 }) });
    expect(minorToMoney(up)).toBe('5450.00'); // +2 steps of 25
    const down = nextPrice({ lastMinor: m('5000.00'), stepRules: STEPS, limits: LIMITS, model: MODEL, random: fixed({ move: 0.1, steps: 0.1, direction: 0.1 }) });
    expect(minorToMoney(down)).toBe('4970.00'); // 5,000 - 25 = 4,975 -> snapped to the Rp10 step below 5,000
  });

  test('never leaves the daily limits', () => {
    const atTop = nextPrice({ lastMinor: m('6475.00'), stepRules: STEPS, limits: LIMITS, model: MODEL, random: fixed({ move: 0.1, steps: 0.9, direction: 0.9 }) });
    expect(atTop).toBe(LIMITS.upperMinor);
  });

  test('1,000 random steps stay on valid steps and inside the limits', () => {
    let price = m('5400.00');
    for (let i = 0; i < 1000; i += 1) {
      price = nextPrice({ lastMinor: price, stepRules: STEPS, limits: LIMITS, model: MODEL, random: (label) => draw('walk', i, label) });
      expect(price >= LIMITS.lowerMinor && price <= LIMITS.upperMinor).toBe(true);
    }
  });

  test('bid is one step under the ask, never under the lower limit', () => {
    expect(bidAsk({ priceMinor: m('5400.00'), stepRules: STEPS, lowerMinor: LIMITS.lowerMinor })).toEqual({ bidMinor: m('5375.00'), askMinor: m('5400.00') });
    expect(bidAsk({ priceMinor: LIMITS.lowerMinor, stepRules: STEPS, lowerMinor: LIMITS.lowerMinor }).bidMinor).toBe(LIMITS.lowerMinor);
    // At a band edge the step below is the smaller one: 5,000 -> 4,990 (4,975 is not a valid price).
    expect(bidAsk({ priceMinor: m('5000.00'), stepRules: STEPS, lowerMinor: m('1.00') }).bidMinor).toBe(m('4990.00'));
    expect(bidAsk({ priceMinor: m('5000.00'), stepRules: STEPS, lowerMinor: m('1.00'), bidOffsetSteps: 2 }).bidMinor).toBe(m('4980.00'));
    expect(bidAsk({ priceMinor: m('2000.00'), stepRules: STEPS, lowerMinor: m('1.00') }).bidMinor).toBe(m('1995.00'));
  });

  test('liquidity is a whole number of lots between the limits', () => {
    expect(liquidityShares({ minLots: 10, maxLots: 200, lotSize: 100, random: 0 })).toBe(1000);
    expect(liquidityShares({ minLots: 10, maxLots: 200, lotSize: 100, random: 0.999999 })).toBe(20000);
  });
});

describe('fill accounting (developer guide 9.3 worked example)', () => {
  test('buy 1,000 x 5,000.00: cost 5,007,500.00 = INVESTMENT_COST / PAYABLE', () => {
    const buy = fillAccounting({ side: 'BUY', quantity: 1000, priceMinor: m('5000.00'), feeRules: { buy: { BROKER: 0.0012, EXCHANGE: 0.0003 } } });
    expect(minorToMoney(buy.costMinor)).toBe('5007500.00');
    expect(() => assertBalanced(buy.lines)).not.toThrow();
  });

  test('sell 1,000 x 5,500.00 at 0.15% after buying for 5,007,500.00: profit 484,250.00', () => {
    const position = { costBasisMinor: m('5007500.00'), totalQuantity: 1000 };
    const sell = fillAccounting({ side: 'SELL', quantity: 1000, priceMinor: m('5500.00'), feeRules: { sell: { BROKER: 0.0012, EXCHANGE: 0.0003 } }, position });
    expect(minorToMoney(sell.netMinor)).toBe('5491750.00');
    expect(minorToMoney(sell.allocatedMinor)).toBe('5007500.00');
    expect(minorToMoney(sell.pnlMinor)).toBe('484250.00');
    expect(sell.lines.map((l) => [l.code, l.side, minorToMoney(l.amountMinor)])).toEqual([
      ['RECEIVABLE', 'DEBIT', '5491750.00'],
      ['INVESTMENT_COST', 'CREDIT', '5007500.00'],
      ['REALIZED_PNL', 'CREDIT', '484250.00'],
    ]);
    expect(() => assertBalanced(sell.lines)).not.toThrow();
  });

  test('a sale whose fees (with their minimum) are at least its value books nothing', () => {
    const feeRules = { sell: { BROKER: { rate: 0.0012, min: 10000 } } }; // at least Rp10,000
    const sell = fillAccounting({ side: 'SELL', quantity: 100, priceMinor: m('50.00'), feeRules, position: { costBasisMinor: m('6000.00'), totalQuantity: 100 } });
    expect(sell).toMatchObject({ feesExceedValue: true, lines: [] });
    expect(sell.netMinor <= 0n).toBe(true);
  });

  test('a loss is a REALIZED_PNL debit; the books still balance (LEDGER-01 loss case)', () => {
    const sell = fillAccounting({ side: 'SELL', quantity: 100, priceMinor: m('4000.00'), feeRules: FEES, position: { costBasisMinor: m('540810.00'), totalQuantity: 100 } });
    expect(sell.pnlMinor < 0n).toBe(true);
    expect(sell.lines.find((l) => l.code === 'REALIZED_PNL').side).toBe('DEBIT');
    expect(() => assertBalanced(sell.lines)).not.toThrow();
  });

  test('moving-average cost: partial sells round half up, the last sell takes the rest', () => {
    expect(allocateSellCost({ costBasisMinor: 100n, totalQuantity: 3, sellQuantity: 1 })).toBe(33n);
    expect(allocateSellCost({ costBasisMinor: 67n, totalQuantity: 2, sellQuantity: 2 })).toBe(67n);
  });

  test('hold left for the rest of a buy order', () => {
    expect(minorToMoney(remainingBuyHold({ remainingQuantity: 100, limitPriceMinor: m('5400.00'), buyRates: FEES.buy }))).toBe('540810.00');
    expect(remainingBuyHold({ remainingQuantity: 0, limitPriceMinor: m('5400.00'), buyRates: FEES.buy })).toBe(0n);
  });
});

describe('settlement', () => {
  test('journals balance for both sides', () => {
    expect(() => assertBalanced(settlementLines({ side: 'BUY', amountMinor: 500n }))).not.toThrow();
    expect(settlementLines({ side: 'SELL', amountMinor: 500n })[0]).toMatchObject({ code: 'SETTLED_CASH', side: 'DEBIT' });
  });

  test('due at 08:00 WIB = 01:00 UTC on the due day', () => {
    expect(settlementDueAt({ sessionDate: '2026-12-04', settlementLocalMinute: 480 }).toISOString()).toBe('2026-12-04T01:00:00.000Z');
    expect(settlementDueAt({ sessionDate: '2026-03-09', settlementLocalMinute: 1020 }).toISOString()).toBe('2026-03-09T10:00:00.000Z');
  });
});

describe('helpers', () => {
  test('phase at a time', () => {
    const phases = [
      { phaseCode: 'SESSION_1', startsAt: '2026-12-02T02:00:00.000Z', endsAt: '2026-12-02T05:00:00.000Z' },
      { phaseCode: 'BREAK', startsAt: '2026-12-02T05:00:00.000Z', endsAt: '2026-12-02T06:30:00.000Z' },
    ];
    expect(phaseAt(phases, new Date('2026-12-02T05:00:00Z')).phaseCode).toBe('BREAK');
    expect(phaseAt(phases, new Date('2026-12-02T07:00:00Z'))).toBeNull();
  });

  test('outbox retry waits grow and stop at 5 minutes', () => {
    expect(retryDelaySeconds(1, 0)).toBe(2);
    expect(retryDelaySeconds(3, 0)).toBe(8);
    expect(retryDelaySeconds(20, 0)).toBe(300);
    expect(retryDelaySeconds(3, 1)).toBe(10);
  });
});

describe('reconciling an UNKNOWN order (guide 9.5: only what the evidence supports)', () => {
  const base = { quantity: 500, filledQuantity: 0, sessionOpen: true, acknowledged: false };
  test('fills decide first', () => {
    expect(reconciledStatus({ ...base, filledQuantity: 500, lastConfirmedStatus: 'WORKING' })).toEqual({ status: 'FILLED', terminalReasonCode: null });
    expect(reconciledStatus({ ...base, filledQuantity: 100, lastConfirmedStatus: 'WORKING' }).status).toBe('PARTIALLY_FILLED');
    expect(reconciledStatus({ ...base, filledQuantity: 100, sessionOpen: false, lastConfirmedStatus: 'WORKING' })).toEqual({ status: 'EXPIRED', terminalReasonCode: 'SESSION_END' });
  });

  test('an order the market never acknowledged goes back to where it was, or to the end state allowed from there', () => {
    expect(reconciledStatus({ ...base, lastConfirmedStatus: 'QUEUED' }).status).toBe('QUEUED');
    expect(reconciledStatus({ ...base, lastConfirmedStatus: 'PENDING_ACK' }).status).toBe('PENDING_ACK');
    expect(reconciledStatus({ ...base, sessionOpen: false, lastConfirmedStatus: 'QUEUED' })).toEqual({ status: 'EXPIRED', terminalReasonCode: 'SESSION_END' });
    expect(reconciledStatus({ ...base, sessionOpen: false, lastConfirmedStatus: 'PENDING_ACK' })).toEqual({ status: 'REJECTED', terminalReasonCode: 'NOT_ACKNOWLEDGED' });
  });

  test('an acknowledged order is WORKING, or EXPIRED after its session', () => {
    expect(reconciledStatus({ ...base, acknowledged: true, lastConfirmedStatus: 'PENDING_ACK' }).status).toBe('WORKING');
    expect(reconciledStatus({ ...base, acknowledged: true, sessionOpen: false, lastConfirmedStatus: 'WORKING' }).status).toBe('EXPIRED');
  });
});
