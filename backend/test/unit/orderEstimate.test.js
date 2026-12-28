/**
 * GET /orders/estimate at the service: it runs the checks of placeOrder, reads only, and gives the
 * same figures and the same errors as placing the order. The stubs have no write methods in the
 * estimate tests, so any attempt to write fails the test.
 */
import { jest } from '@jest/globals';
import { createTradingService } from '../../src/modules/trading/trading.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { moneyToMinor } from '../../src/shared/money.js';

const RULE = {
  instrumentRuleId: 1,
  lotSize: 100,
  settlementDays: 2,
  stepRules: { bands: [{ below: 5000, tick: 10 }, { tick: 25 }] },
  limitMethod: 'PERCENT_OF_REFERENCE',
  limitParameters: { pct: 20 },
};
const TODAY = { sessionId: 5, sessionDate: '2026-12-02', opensAt: '2026-12-02T01:30:00.000Z', closesAt: '2026-12-02T09:00:00.000Z' };
const NEXT = { sessionId: 6, sessionDate: '2026-12-03', opensAt: '2026-12-03T01:30:00.000Z', closesAt: '2026-12-03T09:00:00.000Z' };
const PHASES = [{ startsAt: '2026-12-02T02:00:00.000Z', endsAt: '2026-12-02T05:00:00.000Z', acceptsOrders: true }];

const order = (extra = {}) => ({ accountId: 1, paperRunId: 2, instrumentId: 3, side: 'BUY', quantity: 100, limitPrice: '5400.00', ...extra });

function setup({ now = '2026-12-02T03:00:00.000Z', runStatus = 'ACTIVE', suspended = false, settledCash = 100_000_000n, position = null, sellHeld = 0, paused = false } = {}) {
  const run = { accountId: 1, paperRunId: 2, cashAccountId: 9, runStatus, accountStatus: 'ACTIVE', policy: { maxOrderValueMinor: moneyToMinor('1000000000.00') } };
  const writes = { insertOrder: jest.fn(async () => 77), addOrderEvent: jest.fn(), insertReservation: jest.fn() };
  const repository = {
    findInstrumentForOrder: async () => ({ instrumentId: 3, symbol: 'BNSA', venueId: 1, isSuspended: suspended, rule: RULE }),
    findNextTradingSession: async () => NEXT,
    findReferencePrice: async () => ({ priceMinor: moneyToMinor('5400.00'), source: 'DAILY_BAR' }),
    findCurrentFeeSchedule: async () => ({ feeScheduleId: 1, rules: { buy: { BROKER: 0.0012, EXCHANGE: 0.0003 }, sell: { BROKER: 0.0012, EXCHANGE: 0.0003, TAX: 0.001 } } }),
    findPosition: jest.fn(async () => position),
    lockPosition: jest.fn(async () => position),
    sumActiveSellReservations: async () => sellHeld,
    ...writes,
  };
  const accountsRepository = { findRunContext: jest.fn(async () => run), lockRunContext: jest.fn(async () => run) };
  const snapshot = jest.fn((work) => work({}));
  const service = createTradingService({
    db: { withReadOnlySnapshot: snapshot },
    repository,
    accountsRepository,
    ledgerRepository: { readCashParts: async () => ({ settledCashNet: settledCash, payableNet: 0n, receivableNet: 0n, reservedForBuys: 0n, pendingWithdrawals: 0n }) },
    marketRepository: { findSession: async () => TODAY, listPhases: async () => PHASES, findDueSession: async () => NEXT },
    outboxRepository: { addEvent: jest.fn() },
    serviceControls: {
      assertEnabled: async () => {
        if (paused) throw Object.assign(new Error('paused'), { code: 'SERVICE_PAUSED' });
      },
    },
    idempotency: { run: ({ work }) => work({}) },
    clock: createFixedClock(now),
    marketConfig: { datasetId: 1 },
  });
  return { service, repository, accountsRepository, writes, snapshot };
}
const estimate = (t, extra) => t.service.estimateOrder({ userId: 1, order: order(extra) });
const place = (t, extra) => t.service.placeOrder({ userId: 1, idempotencyKey: 'k', order: { ...order(extra), orderType: 'LIMIT', timeInForce: 'DAY' } });

describe('estimateOrder', () => {
  test('BUY: value, fees, the cash that would be held, and the rules it was checked against', async () => {
    const t = setup();
    expect(await estimate(t)).toEqual({
      accountId: 1, paperRunId: 2, instrumentId: 3, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', quantity: 100, limitPrice: '5400.00', timeInForce: 'DAY',
      grossValue: '540000.00', estimatedFees: '810.00', estimatedTotal: '540810.00',
      lotSize: 100, priceStep: '25.00', referencePrice: '5400.00', lowerLimit: '4320.00', upperLimit: '6475.00',
      firstStatus: 'PENDING_ACK', sessionDate: '2026-12-02', expiresAt: '2026-12-02T09:00:00.000Z', asOf: '2026-12-02T03:00:00.000Z',
    });
  });

  test('SELL: the total is what comes in after the fees', async () => {
    const t = setup({ position: { positionId: 4, totalQuantity: 300 }, sellHeld: 200 });
    expect(await estimate(t, { side: 'SELL' })).toMatchObject({ grossValue: '540000.00', estimatedFees: '1350.00', estimatedTotal: '538650.00' });
    await expect(estimate(t, { side: 'SELL', quantity: 200 })).rejects.toMatchObject({ code: 'INSUFFICIENT_SHARES', details: { required: 200, available: 100 } });
  });

  test('reads in one snapshot and locks, holds and writes nothing', async () => {
    const t = setup({ position: { positionId: 4, totalQuantity: 300 } });
    await estimate(t, { side: 'SELL' });
    await estimate(t);
    expect(t.snapshot).toHaveBeenCalledTimes(2);
    expect(t.repository.lockPosition).not.toHaveBeenCalled();
    expect(t.accountsRepository.lockRunContext).not.toHaveBeenCalled();
    for (const write of Object.values(t.writes)) expect(write).not.toHaveBeenCalled();
  });

  test('outside trading hours the order would be QUEUED for the next trading day', async () => {
    expect(await estimate(setup({ now: '2026-12-02T10:00:00.000Z' }))).toMatchObject({ firstStatus: 'QUEUED', sessionDate: '2026-12-03', expiresAt: NEXT.closesAt });
  });

  test('the details of a refused price say which limits apply, and point at the query', async () => {
    await expect(estimate(setup(), { limitPrice: '6500.00' })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ location: 'query', field: 'limitPrice', issue: 'PRICE_OUTSIDE_LIMIT', lowerLimit: '4320.00', upperLimit: '6475.00', referencePrice: '5400.00' }],
    });
  });
});

describe('an estimate and the order itself never disagree', () => {
  test('the cash held by the order is the total of the estimate', async () => {
    const t = setup();
    const { body } = await place(t);
    const told = await estimate(t);
    expect(body).toMatchObject({ reservedCash: told.estimatedTotal, estimatedFees: told.estimatedFees, status: told.firstStatus, sessionDate: told.sessionDate, expiresAt: told.expiresAt });
  });

  test.each([
    ['a wrong lot', {}, { quantity: 150 }],
    ['a wrong price step', {}, { limitPrice: '5410.00' }],
    ['a price outside the limits', {}, { limitPrice: '9000.00' }],
    ['a too large value', { settledCash: 10n ** 15n }, { quantity: 1_000_000 }],
    ['not enough cash', { settledCash: 100n }, {}],
    ['no shares', {}, { side: 'SELL' }],
    ['a suspended instrument', { suspended: true }, {}],
    ['a closed run', { runStatus: 'ARCHIVED' }, {}],
    ['orders paused', { paused: true }, {}],
  ])('%s is refused with the same code', async (_name, options, extra) => {
    const told = await estimate(setup(options), extra).catch((error) => error);
    const placed = await place(setup(options), extra).catch((error) => error);
    expect(told).toBeInstanceOf(Error);
    expect(told.code).toBe(placed.code);
    expect(told.details?.[0]?.issue).toBe(placed.details?.[0]?.issue);
  });
});
