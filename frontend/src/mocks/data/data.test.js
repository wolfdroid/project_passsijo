import { describe, expect, it } from 'vitest';
import { isCanonicalMoney, minorToMoney, moneyToMinor } from '../../utils/money.js';
import { RESEARCH_DOCUMENTS } from './researchDocuments.js';
import { isValidBusinessDate, parseUtcInstant } from '../../utils/dates.js';
import {
  ACCOUNT_ID,
  ACTIVE_RUN_ID,
  ARCHIVED_RUN_ID,
  MOCK_NOW,
  MOCK_TODAY,
  ORDER_STATUSES,
  TRADING_DAYS,
  account,
  accounts,
  barsByInstrument,
  cashByRun,
  freshCash,
  freshPerformance,
  instrumentDetail,
  instruments,
  orders,
  performanceByRun,
  positionsByRun,
  quotes,
  runs,
  user,
} from './index.js';
import { returnPercentOf } from '../transferLedger.js';
import { normalizePriceSteps, priceStepAt } from '../../utils/priceSteps.js';
import { feed, replies } from './community.js';
import { documents } from './documents.js';
import { TICK_SIZES } from './instruments.js';
import { notifications } from './notifications.js';
import { priceLimitsFor } from './priceRules.js';
import { research } from './research.js';
import { DEMO_SUPPORT_CASES } from './support.js';

const everything = { user, accounts, runs, instruments, quotes, barsByInstrument, orders, positionsByRun, cashByRun, performanceByRun };

/** Every [key, value] pair at any depth. */
function* walk(value, path = []) {
  if (value === null || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    yield [key, child, [...path, key]];
    yield* walk(child, [...path, key]);
  }
}

const MONEY_FIELDS = new Set([
  'limitPrice', 'costBasis', 'averageCost', 'realizedPnl', 'settledCash', 'reservedForBuyOrders', 'unsettledBuyPayables',
  'unsettledSellReceivables', 'pendingWithdrawals', 'buyingPower', 'withdrawableCash', 'marketValue', 'totalEquity',
  'netContributions', 'netProfitLoss', 'realizedProfitLoss', 'unrealizedProfitLoss', 'carryingCost', 'price', 'lastPrice',
  'bidPrice', 'askPrice', 'open', 'high', 'low', 'close', 'previousClose', 'lowerLimit', 'upperLimit', 'turnover', 'tickSize',
]);

const m = moneyToMinor;
const OPEN_STATUSES = ['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'UNKNOWN'];
const sum = (values) => values.reduce((total, value) => total + value, 0n);

describe('the dataset is fictional', () => {
  it('the demo user uses a reserved ".test" e-mail domain and has no credential of any kind', () => {
    expect(user.email.endsWith('@example.test')).toBe(true);
    expect(user.username).toBe('raka_demo');
    for (const [key] of walk(everything)) {
      expect(key, `key "${key}"`).not.toMatch(/password|passwd|secret|token|credential|apikey|otp|pin\b/i);
    }
  });

  it('instruments are the fictional companies of the database seed, each marked as a simulation', () => {
    expect(instruments.map((item) => item.symbol)).toEqual(['BNSA', 'BMDK', 'TLNK', 'PNGN']);
    for (const item of instruments) expect(item.name).toMatch(/^PT .+ Tbk \(SIM\)$/);
  });

  it('every quote and every bar response is marked synthetic', () => {
    for (const quote of quotes) {
      expect(quote.synthetic).toBe(true);
      expect(quote.dataMode).toBe('SYNTHETIC');
    }
  });

  it('no text value looks like an account number, phone number or other identifier', () => {
    const text = (value) => typeof value === 'string' && !isCanonicalMoney(value) && !parseUtcInstant(value) && !isValidBusinessDate(value);
    for (const [key, value] of walk(everything)) {
      if (text(value)) expect(value, `value of "${key}"`).not.toMatch(/\d{9,}/);
    }
  });

  it('the account is a paper account (a simulation), never a real one', () => {
    expect(account.mode).toBe('PAPER');
    expect(account.currency).toBe('IDR');
  });
});

describe('ids', () => {
  it('every field that ends in "Id" holds a positive safe integer', () => {
    let checked = 0;
    for (const [key, value] of walk(everything)) {
      if (/Id$/.test(key) && !Array.isArray(value)) {
        expect(Number.isSafeInteger(value) && value > 0, `${key} = ${value}`).toBe(true);
        checked += 1;
      }
      if (key === 'missingPriceInstrumentIds') for (const id of value) expect(Number.isSafeInteger(id) && id > 0).toBe(true);
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('ids are unique within each collection', () => {
    for (const [name, list, key] of [
      ['orders', orders, 'orderId'],
      ['instruments', instruments, 'instrumentId'],
      ['quotes', quotes, 'quoteId'],
      ['runs', runs, 'paperRunId'],
      ['accounts', accounts, 'accountId'],
    ]) {
      const ids = list.map((item) => item[key]);
      expect(new Set(ids).size, name).toBe(ids.length);
    }
  });
});

describe('relations between domains', () => {
  const instrumentById = new Map(instruments.map((item) => [item.instrumentId, item]));
  const runById = new Map(runs.map((run) => [run.paperRunId, run]));

  it('the account points at its active run, and there is exactly one active run', () => {
    expect(runs.filter((run) => run.status === 'ACTIVE')).toHaveLength(1);
    expect(account.activeRun.paperRunId).toBe(ACTIVE_RUN_ID);
    expect(runById.get(account.activeRun.paperRunId).startedAt).toBe(account.activeRun.startedAt);
    expect(runById.get(ARCHIVED_RUN_ID).status).toBe('ARCHIVED');
    expect(runById.get(ARCHIVED_RUN_ID).endedAt).not.toBeNull();
  });

  it('the archived run ended before the active run started', () => {
    expect(Date.parse(runById.get(ARCHIVED_RUN_ID).endedAt)).toBeLessThan(Date.parse(runById.get(ACTIVE_RUN_ID).startedAt));
  });

  it('every order belongs to the account, an existing run and an existing instrument, with the right symbol', () => {
    for (const order of orders) {
      expect(order.accountId).toBe(ACCOUNT_ID);
      expect(runById.has(order.paperRunId), `order ${order.orderId} run`).toBe(true);
      expect(instrumentById.get(order.instrumentId)?.symbol, `order ${order.orderId} symbol`).toBe(order.symbol);
    }
  });

  it('every quote and every set of bars belongs to an existing instrument', () => {
    expect(quotes.map((quote) => quote.instrumentId).sort()).toEqual(instruments.map((item) => item.instrumentId).sort());
    for (const quote of quotes) expect(instrumentById.get(quote.instrumentId).symbol).toBe(quote.symbol);
    expect(Object.keys(barsByInstrument).map(Number).sort()).toEqual(instruments.map((item) => item.instrumentId).sort());
  });

  it('positions and performance holdings refer to instruments with the same symbol, and agree with each other', () => {
    for (const [runId, positions] of Object.entries(positionsByRun)) {
      const holdings = performanceByRun[runId].holdings;
      expect(holdings.map((holding) => holding.instrumentId)).toEqual(positions.map((position) => position.instrumentId));
      for (const [index, position] of positions.entries()) {
        expect(instrumentById.get(position.instrumentId).symbol).toBe(position.symbol);
        expect(instrumentById.get(position.instrumentId).name).toBe(position.name);
        expect(holdings[index]).toMatchObject({ symbol: position.symbol, totalQuantity: position.totalQuantity, settledQuantity: position.settledQuantity, carryingCost: position.costBasis });
      }
    }
  });

  it('cash, positions and performance exist for exactly the runs of the account', () => {
    const runIds = runs.map((run) => String(run.paperRunId)).sort();
    expect(Object.keys(cashByRun).sort()).toEqual(runIds);
    expect(Object.keys(positionsByRun).sort()).toEqual(runIds);
    expect(Object.keys(performanceByRun).sort()).toEqual(runIds);
    for (const [runId, cash] of Object.entries(cashByRun)) {
      expect(cash).toMatchObject({ accountId: ACCOUNT_ID, paperRunId: Number(runId), runStatus: runById.get(Number(runId)).status });
      expect(performanceByRun[runId]).toMatchObject({ accountId: ACCOUNT_ID, paperRunId: Number(runId) });
    }
  });
});

describe('money, times and dates', () => {
  it('every money field is a canonical string with two decimals (or null where the contract allows it)', () => {
    let checked = 0;
    for (const [key, value] of walk(everything)) {
      if (MONEY_FIELDS.has(key) && value !== null) {
        expect(isCanonicalMoney(value), `${key} = ${JSON.stringify(value)}`).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(400);
  });

  it('money is never a number', () => {
    for (const [key, value] of walk(everything)) if (MONEY_FIELDS.has(key)) expect(typeof value === 'number', key).toBe(false);
  });

  it('every timestamp is a real UTC instant ending in Z', () => {
    let checked = 0;
    for (const [key, value] of walk({ ...everything, now: MOCK_NOW })) {
      if (/(At|asOf)$/.test(key) && value !== null) {
        expect(typeof value === 'string' && value.endsWith('Z'), `${key} = ${value}`).toBe(true);
        expect(parseUtcInstant(value), `${key} = ${value}`).not.toBeNull();
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(60);
  });

  it('every session date is a real calendar date', () => {
    for (const [key, value] of walk(everything)) if (key === 'sessionDate') expect(isValidBusinessDate(value), value).toBe(true);
    expect(isValidBusinessDate(MOCK_TODAY)).toBe(true);
  });

  it('timestamps never lie in the future of the snapshot, except what is scheduled', () => {
    const now = Date.parse(MOCK_NOW);
    for (const order of orders) {
      for (const field of ['submittedAt', 'queuedAt', 'cancelRequestedAt']) {
        if (order[field] !== null) expect(Date.parse(order[field]), `order ${order.orderId} ${field}`).toBeLessThanOrEqual(now);
      }
    }
    for (const run of runs) expect(Date.parse(run.startedAt)).toBeLessThanOrEqual(now);
  });
});

describe('orders', () => {
  it('every status is one the contract knows, and all nine are present', () => {
    for (const order of orders) expect(ORDER_STATUSES).toContain(order.status);
    expect(new Set(orders.map((order) => order.status))).toEqual(new Set(ORDER_STATUSES));
    expect(ORDER_STATUSES).toHaveLength(9);
  });

  it('quantities are whole lots, prices lie on the price step, and fills are consistent with the status', () => {
    for (const order of orders) {
      const instrument = instruments.find((item) => item.instrumentId === order.instrumentId);
      expect(order.quantity % instrument.lotSize, `order ${order.orderId} lot`).toBe(0);
      expect(m(order.limitPrice) % m(TICK_SIZES[order.instrumentId]), `order ${order.orderId} price step`).toBe(0n);
      expect(order.filledQuantity).toBeLessThanOrEqual(order.quantity);
      if (order.status === 'FILLED') expect(order.filledQuantity).toBe(order.quantity);
      if (order.status === 'PARTIALLY_FILLED') {
        expect(order.filledQuantity).toBeGreaterThan(0);
        expect(order.filledQuantity).toBeLessThan(order.quantity);
      }
      if (['QUEUED', 'PENDING_ACK', 'WORKING', 'UNKNOWN', 'EXPIRED', 'REJECTED', 'CANCELED'].includes(order.status)) {
        expect(order.filledQuantity, `order ${order.orderId}`).toBe(0);
      }
    }
  });

  it('only the final unsuccessful states carry a reason; a QUEUED order has queuedAt', () => {
    for (const order of orders) {
      if (['EXPIRED', 'REJECTED', 'CANCELED'].includes(order.status)) expect(order.terminalReasonCode, `order ${order.orderId}`).not.toBeNull();
      if (!['EXPIRED', 'REJECTED', 'CANCELED'].includes(order.status)) expect(order.terminalReasonCode).toBeNull();
      if (order.status === 'QUEUED') {
        expect(order.queuedAt).not.toBeNull();
        expect(order.submittedAt).toBeNull();
      }
      if (order.status === 'CANCELED') expect(order.cancelRequestedAt).not.toBeNull();
      expect(order.version).toBeGreaterThanOrEqual(1);
    }
  });

  it('the order type and time in force are the only ones of the contract', () => {
    for (const order of orders) {
      expect(order.orderType).toBe('LIMIT');
      expect(order.timeInForce).toBe('DAY');
      expect(['BUY', 'SELL']).toContain(order.side);
    }
  });

  it('only the fields of the Order schema are present (nothing invented)', () => {
    const schemaFields = [
      'orderId', 'accountId', 'paperRunId', 'instrumentId', 'symbol', 'side', 'orderType', 'quantity', 'limitPrice', 'timeInForce',
      'status', 'version', 'sessionDate', 'expiresAt', 'submittedAt', 'queuedAt', 'cancelRequestedAt', 'terminalReasonCode', 'filledQuantity',
    ];
    for (const order of orders) expect(Object.keys(order).sort()).toEqual([...schemaFields].sort());
  });
});

describe('market data', () => {
  it('bars are one per trading day, in order, weekdays only, ending today', () => {
    expect(TRADING_DAYS).toHaveLength(24);
    for (const day of TRADING_DAYS) expect([0, 6]).not.toContain(new Date(`${day}T00:00:00Z`).getUTCDay());
    expect([...TRADING_DAYS].sort()).toEqual([...TRADING_DAYS]);
    expect(TRADING_DAYS.at(-1)).toBe(MOCK_TODAY);
    for (const bars of Object.values(barsByInstrument)) expect(bars.map((bar) => bar.sessionDate)).toEqual(TRADING_DAYS);
  });

  it('each bar is internally consistent and on the price step', () => {
    for (const [instrumentId, bars] of Object.entries(barsByInstrument)) {
      const tick = m(TICK_SIZES[instrumentId]);
      for (const bar of bars) {
        const [open, high, low, close] = [bar.open, bar.high, bar.low, bar.close].map(m);
        expect(high, `${instrumentId} ${bar.sessionDate} high`).toBeGreaterThanOrEqual(open > close ? open : close);
        expect(low, `${instrumentId} ${bar.sessionDate} low`).toBeLessThanOrEqual(open < close ? open : close);
        expect(low).toBeLessThanOrEqual(high);
        for (const value of [open, high, low, close, m(bar.previousClose), m(bar.lowerLimit), m(bar.upperLimit)]) expect(value % tick).toBe(0n);
        expect(m(bar.lowerLimit)).toBeLessThanOrEqual(low);
        expect(m(bar.upperLimit)).toBeGreaterThanOrEqual(high);
        expect(bar.volume % 100, 'volume is whole lots of 100 shares').toBe(0);
        expect(bar.turnover).toBe(minorToMoney(BigInt(bar.volume) * close));
        expect({ lowerLimit: bar.lowerLimit, upperLimit: bar.upperLimit }).toEqual(priceLimitsFor(bar.previousClose, TICK_SIZES[instrumentId]));
      }
    }
  });

  it('each bar opens at the previous close, and only today\'s bar is not final', () => {
    for (const bars of Object.values(barsByInstrument)) {
      for (const [index, bar] of bars.entries()) {
        if (index > 0) expect(bar.previousClose).toBe(bars[index - 1].close);
        if (index > 0 && !bar.isFinal) expect(bar.open).toBe(bar.previousClose);
        expect(bar.isFinal).toBe(index !== bars.length - 1);
        expect(bar.revisionNo).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('the quote agrees with today\'s bar: same last price, between low and high', () => {
    for (const quote of quotes) {
      const today = barsByInstrument[quote.instrumentId].at(-1);
      expect(quote.lastPrice).toBe(today.close);
      expect(m(quote.lastPrice)).toBeGreaterThanOrEqual(m(today.low));
      expect(m(quote.lastPrice)).toBeLessThanOrEqual(m(today.high));
    }
  });

  it('bid is below and ask above the last price, the quote is fresh, and its age is exact', () => {
    for (const quote of quotes) {
      expect(m(quote.bidPrice)).toBeLessThan(m(quote.lastPrice));
      expect(m(quote.askPrice)).toBeGreaterThan(m(quote.lastPrice));
      expect(quote.ageSeconds).toBe((Date.parse(quote.asOf) - Date.parse(quote.observedAt)) / 1000);
      expect(quote.isStale).toBe(false);
      expect(quote.ageSeconds).toBeLessThanOrEqual(quote.maxQuoteAgeSeconds);
      expect(['TRADING', 'HALTED', 'SUSPENDED', 'CLOSED']).toContain(quote.tradingStatus);
    }
  });

  it('the quote has no change field (the contract has none): a change is read from the bars', () => {
    for (const quote of quotes) {
      for (const field of ['change', 'changePercent', 'percentChange', 'previousClose']) expect(quote).not.toHaveProperty(field);
    }
  });

  it('the price limits of BNSA match the range of the FigCraft prototype (5,075.00 to 5,625.00)', () => {
    expect(barsByInstrument[1].at(-1)).toMatchObject({ lowerLimit: '5075.00', upperLimit: '5625.00' });
    expect(priceLimitsFor('5350.00', '25.00')).toEqual({ lowerLimit: '5075.00', upperLimit: '5625.00' });
  });

  it('instrument detail adds only the two documented extra fields to the list item', () => {
    const detail = instrumentDetail(2);
    const { priceStepRules, priceLimit, ...rest } = detail;
    expect(rest).toEqual(instruments[1]);
    expect(Object.keys(priceStepRules)).toEqual(['bands']);
    expect(Object.keys(priceLimit)).toEqual(['method', 'parameters']);
    expect(instrumentDetail(99)).toBeNull();
  });

  it('the step each generated price uses is the step of the rules at that price', () => {
    for (const { instrumentId } of instruments) {
      expect(priceStepAt(barsByInstrument[instrumentId].at(-1).previousClose, normalizePriceSteps(instrumentDetail(instrumentId).priceStepRules)), String(instrumentId)).toBe(TICK_SIZES[instrumentId]);
    }
  });
});

describe('the ledger: cash, positions and performance agree with the orders (exact BigInt arithmetic)', () => {
  const FEE_NUMERATOR = 15n; // illustrative 0.15% per side
  const FEE_DENOMINATOR = 10_000n;
  const fee = (valueMinor) => {
    expect((valueMinor * FEE_NUMERATOR) % FEE_DENOMINATOR, 'the fee must be exact, so no rounding rule is assumed').toBe(0n);
    return (valueMinor * FEE_NUMERATOR) / FEE_DENOMINATOR;
  };
  const remaining = (order) => order.quantity - order.filledQuantity;
  const open = (runId) => orders.filter((order) => order.paperRunId === runId && OPEN_STATUSES.includes(order.status));

  it.each([[ARCHIVED_RUN_ID], [ACTIVE_RUN_ID]])('run %i: buyingPower = settledCash - reservedForBuyOrders - unsettledBuyPayables - pendingWithdrawals', (runId) => {
    const cash = cashByRun[runId];
    expect(m(cash.buyingPower)).toBe(m(cash.settledCash) - m(cash.reservedForBuyOrders) - m(cash.unsettledBuyPayables) - m(cash.pendingWithdrawals));
    expect(cash.withdrawableCash).toBe(cash.buyingPower);
  });

  it.each([[ARCHIVED_RUN_ID], [ACTIVE_RUN_ID]])('run %i: totalEquity = settledCash + receivables - payables + marketValue', (runId) => {
    const p = performanceByRun[runId];
    expect(m(p.totalEquity)).toBe(m(p.settledCash) + m(p.unsettledSellReceivables) - m(p.unsettledBuyPayables) + m(p.marketValue));
  });

  it.each([[ARCHIVED_RUN_ID], [ACTIVE_RUN_ID]])('run %i: netProfitLoss = totalEquity - netContributions = realized + unrealized', (runId) => {
    const p = performanceByRun[runId];
    expect(m(p.netProfitLoss)).toBe(m(p.totalEquity) - m(p.netContributions));
    expect(m(p.netProfitLoss)).toBe(m(p.realizedProfitLoss) + m(p.unrealizedProfitLoss));
  });

  it.each([[ARCHIVED_RUN_ID], [ACTIVE_RUN_ID]])('run %i: totals equal the sum of the holdings and the positions', (runId) => {
    const p = performanceByRun[runId];
    expect(m(p.marketValue)).toBe(sum(p.holdings.map((holding) => m(holding.marketValue))));
    expect(m(p.carryingCost)).toBe(sum(p.holdings.map((holding) => m(holding.carryingCost))));
    expect(m(p.unrealizedProfitLoss)).toBe(sum(p.holdings.map((holding) => m(holding.unrealizedProfitLoss))));
    expect(m(p.realizedProfitLoss)).toBe(sum(positionsByRun[runId].map((position) => m(position.realizedPnl))) + (runId === ARCHIVED_RUN_ID ? m('5091.00') : 0n));
  });

  it('each holding is valued at the quote: marketValue = quantity x price, unrealized = marketValue - cost', () => {
    for (const holding of performanceByRun[ACTIVE_RUN_ID].holdings) {
      const quote = quotes.find((item) => item.instrumentId === holding.instrumentId);
      expect(holding.price).toBe(quote.lastPrice);
      expect(holding.priceAsOf).toBe(quote.observedAt);
      expect(holding.isStale).toBe(quote.isStale);
      expect(m(holding.marketValue)).toBe(BigInt(holding.totalQuantity) * m(holding.price));
      expect(m(holding.unrealizedProfitLoss)).toBe(m(holding.marketValue) - m(holding.carryingCost));
    }
  });

  it('every position: average cost x quantity = cost basis; sellable = owned - reserved', () => {
    for (const position of positionsByRun[ACTIVE_RUN_ID]) {
      expect(m(position.averageCost) * BigInt(position.totalQuantity)).toBe(m(position.costBasis));
      expect(position.sellableQuantity).toBe(position.totalQuantity - position.reservedForSell);
      expect(position.settledQuantity).toBeLessThanOrEqual(position.totalQuantity);
    }
  });

  it('run 2: the filled orders explain the cost basis (value + 0.15% fee)', () => {
    const buy = (orderId, quantity, price) => {
      const value = BigInt(quantity) * m(price);
      return value + fee(value);
    };
    const [a, b] = positionsByRun[ACTIVE_RUN_ID];
    expect(m(a.costBasis)).toBe(buy(3, 1000, '5000.00')); // order 3: 1,000 shares at 5,000.00 -> 5,007,500.00
    expect(m(b.costBasis)).toBe(buy(7, 200, '1240.00')); // order 7: 200 filled at 1,240.00 -> 248,372.00
    expect(a.costBasis).toBe('5007500.00');
  });

  it('run 2: reservedForSell is the open part of the open SELL orders', () => {
    for (const position of positionsByRun[ACTIVE_RUN_ID]) {
      const reserved = open(ACTIVE_RUN_ID)
        .filter((order) => order.side === 'SELL' && order.instrumentId === position.instrumentId)
        .reduce((total, order) => total + remaining(order), 0);
      expect(position.reservedForSell, position.symbol).toBe(reserved);
    }
  });

  it('run 2: reservedForBuyOrders is the open part of the open BUY orders at their limit price plus the fee', () => {
    const reserved = sum(
      open(ACTIVE_RUN_ID)
        .filter((order) => order.side === 'BUY')
        .map((order) => {
          const value = BigInt(remaining(order)) * m(order.limitPrice);
          return value + fee(value);
        }),
    );
    expect(m(cashByRun[ACTIVE_RUN_ID].reservedForBuyOrders)).toBe(reserved);
    expect(cashByRun[ACTIVE_RUN_ID].reservedForBuyOrders).toBe('1316972.50');
  });

  it('run 2: unsettledBuyPayables is the cost of the shares not settled yet', () => {
    const payables = sum(positionsByRun[ACTIVE_RUN_ID].map((position) => (m(position.costBasis) * BigInt(position.totalQuantity - position.settledQuantity)) / BigInt(position.totalQuantity)));
    expect(m(cashByRun[ACTIVE_RUN_ID].unsettledBuyPayables)).toBe(payables);
  });

  it.each([[ARCHIVED_RUN_ID], [ACTIVE_RUN_ID]])('run %i: settledCash = contributions + realized profit - cost of the settled shares', (runId) => {
    const p = performanceByRun[runId];
    const settledCost = sum(
      positionsByRun[runId].map((position) => (m(position.costBasis) * BigInt(position.settledQuantity)) / BigInt(position.totalQuantity)),
    );
    expect(m(p.settledCash)).toBe(m(p.netContributions) + m(p.realizedProfitLoss) - settledCost);
  });

  it('run 1: the two filled orders give a realized profit of 5,091.00 (fee 0.15% on each side)', () => {
    const buyValue = 100n * m('3000.00');
    const sellValue = 100n * m('3060.00');
    const paid = buyValue + fee(buyValue);
    const received = sellValue - fee(sellValue);
    expect(minorToMoney(received - paid)).toBe('5091.00');
    expect(performanceByRun[ARCHIVED_RUN_ID].realizedProfitLoss).toBe('5091.00');
    expect(performanceByRun[ARCHIVED_RUN_ID].settledCash).toBe(minorToMoney(m('10000000.00') - paid + received));
  });

  it('run 2 reproduces the FE guide §14.5 fixture for the first order: 1,000 shares at 5,000.00 cost 5,007,500.00', () => {
    expect(minorToMoney(1000n * m('5000.00') + fee(1000n * m('5000.00')))).toBe('5007500.00');
  });

  it('returnPercent is the simple return of the contract: net profit or loss over what was paid in', () => {
    for (const p of [...Object.values(performanceByRun), freshPerformance(ACTIVE_RUN_ID)]) expect(p.returnPercent).toBe(returnPercentOf(p));
    expect(returnPercentOf({ netProfitLoss: '-5.00', netContributions: '1000.00' })).toBe('-0.50');
  });

  it('the "empty" states of cash and performance are a consistent fresh run', () => {
    const cash = freshCash(ACTIVE_RUN_ID, 'ACTIVE');
    expect(cash.buyingPower).toBe(cash.settledCash);
    const performance = freshPerformance(ACTIVE_RUN_ID);
    expect(performance.totalEquity).toBe(performance.netContributions);
    expect(performance.netProfitLoss).toBe('0.00');
    expect(performance.holdings).toEqual([]);
  });

  it('the performance valuation is complete and fresh for the active run', () => {
    const p = performanceByRun[ACTIVE_RUN_ID];
    expect(p.valuationComplete).toBe(true);
    expect(p.valuationStale).toBe(false);
    expect(p.missingPriceInstrumentIds).toEqual([]);
    expect(p.method).toBe('VAL-1.0');
  });
});

it('a notification that names an order, document, case, post or research names one that exists', () => {
  const ids = {
    orders: orders.map((item) => item.orderId),
    documents: documents.map((item) => item.documentId),
    'support/cases': DEMO_SUPPORT_CASES.map((item) => item.caseId),
    posts: [...feed, ...replies].map((item) => item.postId),
    research: research.map((item) => item.documentId),
  };
  const missing = notifications.filter(({ deepLink }) => {
    const [, kind, id] = /^\/(.+)\/(\d+)$/.exec(deepLink ?? '') ?? [];
    return ids[kind] && !ids[kind].includes(Number(id));
  });
  expect(missing.map((item) => item.deepLink)).toEqual([]);
});

it('research that a post cites exists, in that version and under that title', () => {
  for (const link of [...feed, ...replies].flatMap((post) => post.researchLinks).filter((item) => item.available)) {
    const document = RESEARCH_DOCUMENTS.find((item) => item.documentId === link.documentId);
    expect(document?.title).toBe(link.title);
    expect(document.versions.some((version) => version.versionNo === link.versionNo)).toBe(true);
  }
});

describe('the dataset can not be changed by accident', () => {
  it('is frozen at every depth', () => {
    for (const [key, value] of walk(everything)) {
      if (value !== null && typeof value === 'object') expect(Object.isFrozen(value), `${key} is not frozen`).toBe(true);
    }
    expect(Object.isFrozen(orders)).toBe(true);
  });

  it('refuses a change (strict mode)', () => {
    expect(() => {
      orders[0].status = 'CANCELED';
    }).toThrow(TypeError);
    expect(() => {
      orders.push({});
    }).toThrow(TypeError);
    expect(() => {
      cashByRun[ACTIVE_RUN_ID].settledCash = '0.00';
    }).toThrow(TypeError);
  });
});
