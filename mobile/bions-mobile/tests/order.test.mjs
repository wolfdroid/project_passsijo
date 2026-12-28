import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activePriceLimits,
  checkBuyOrder,
  maxLots,
  onlyDigits,
  stepLots,
  stepPrice,
} from '../src/utils/orderValidation.js';
import { orderIssueMessage } from '../src/utils/errors.js';
import { remainingAfterOrder } from '../src/utils/orders.js';

// Bentuk priceStepRules dari server (trading.rules.js).
const rules = {
  bands: [
    { below: 200, tick: 1 },
    { below: 500, tick: 2 },
    { below: 2000, tick: 5 },
    { below: 5000, tick: 10 },
    { tick: 25 },
  ],
};
const base = {
  lotSize: 100,
  stepRules: rules,
  limits: { lower: '4280.00', upper: '6420.00' },
  buyingPower: '4992500.00',
};

test('valid order: value = lots × 100 × price, no fee added', () => {
  const r = checkBuyOrder({ ...base, priceDigits: '5500', lotsDigits: '8' });
  assert.equal(r.isValid, true);
  assert.equal(r.value, '4400000.00');
  assert.equal(r.quantity, 800);
  assert.equal(r.limitPrice, '5500.00');
  assert.equal(r.tick, '25.00');
});

test('tick violation suggests nearest valid prices (frame S6)', () => {
  const r = checkBuyOrder({ ...base, priceDigits: '5510', lotsDigits: '1' });
  assert.equal(r.priceIssue.code, 'INVALID_PRICE_STEP');
  assert.equal(orderIssueMessage(r.priceIssue), 'Harga harus kelipatan 25. Coba 5.500 atau 5.525.');
  const edge = checkBuyOrder({ ...base, priceDigits: '4995', lotsDigits: '1', limits: null });
  assert.equal(edge.priceIssue.code, 'INVALID_PRICE_STEP');
  assert.equal(orderIssueMessage(edge.priceIssue), 'Harga harus kelipatan 10. Coba 4.990 atau 5.000.');
});

test('price outside today range, buying power, and max value', () => {
  const out = checkBuyOrder({ ...base, priceDigits: '6450', lotsDigits: '1' });
  assert.equal(orderIssueMessage(out.priceIssue), 'Harga harus di rentang 4.280–6.420');
  const bp = checkBuyOrder({ ...base, priceDigits: '5500', lotsDigits: '10' });
  assert.equal(bp.lotsIssue.code, 'INSUFFICIENT_BUYING_POWER');
  assert.equal(orderIssueMessage(bp.lotsIssue), 'Nilai order Rp5.500.000,00 melebihi daya beli Rp4.992.500,00');
  const max = checkBuyOrder({ ...base, buyingPower: null, priceDigits: '100000', lotsDigits: '100001' });
  assert.equal(max.lotsIssue.code, 'ORDER_VALUE_TOO_LARGE');
  const noChecks = checkBuyOrder({ ...base, limits: null, buyingPower: null, priceDigits: '9000', lotsDigits: '10' });
  assert.equal(noChecks.isValid, true, 'unknown limits/buying power are left to the server');
});

test('empty and zero inputs', () => {
  const r = checkBuyOrder({ ...base, priceDigits: '', lotsDigits: '' });
  assert.deepEqual([r.priceIssue.code, r.lotsIssue.code], ['PRICE_REQUIRED', 'LOTS_REQUIRED']);
  assert.equal(r.value, null);
  const z = checkBuyOrder({ ...base, priceDigits: '0', lotsDigits: '0' });
  assert.deepEqual([z.priceIssue.code, z.lotsIssue.code], ['PRICE_ZERO', 'LOTS_ZERO']);
});

test('stepper moves by tick, snaps off-step prices, respects band edges', () => {
  assert.equal(stepPrice(rules, '5500', 1), '5525');
  assert.equal(stepPrice(rules, '5500', -1), '5475');
  assert.equal(stepPrice(rules, '5000', -1), '4990');
  assert.equal(stepPrice(rules, '4990', 1), '5000');
  assert.equal(stepPrice(rules, '5510', 1), '5525');
  assert.equal(stepPrice(rules, '5510', -1), '5500');
  assert.equal(stepPrice(rules, '1', -1), '1');
  assert.equal(stepPrice(rules, '', 1), '1');
  assert.equal(stepLots('', 1), '1');
  assert.equal(stepLots('1', -1), '1');
  assert.equal(stepLots('8', 1), '9');
});

test('input sanitising keeps strings of digits only', () => {
  assert.equal(onlyDigits('5.500', 9), '5500');
  assert.equal(onlyDigits('1.000.000,00', 12), '1000000', 'a pasted amount does not become a hundred times larger');
  assert.equal(onlyDigits('5.500,', 9), '5500');
  assert.equal(onlyDigits('007', 9), '7');
  assert.equal(onlyDigits('12a3', 9), '123');
  assert.equal(onlyDigits('1234567890', 9), '123456789');
});

test('price limits only apply until the close of their own session', () => {
  const bar = { sessionDate: '2026-12-16', lowerLimit: '4280.00', upperLimit: '6420.00' };
  const closesAt = '2026-12-16T09:00:00Z';
  assert.deepEqual(activePriceLimits(bar, closesAt, Date.parse('2026-12-16T05:00:00Z')), {
    lower: '4280.00',
    upper: '6420.00',
    sessionDate: '2026-12-16',
  });
  assert.equal(activePriceLimits(bar, closesAt, Date.parse('2026-12-16T10:00:00Z')), null);
  assert.equal(activePriceLimits(bar, null, 0), null, 'a holiday has no close');
  assert.equal(activePriceLimits(null, closesAt, 0), null);
  // On a Saturday the estimate answers for Monday's session.
  const estimate = { ...bar, sessionDate: '2026-12-21', expiresAt: '2026-12-21T09:00:00Z' };
  const saturday = Date.parse('2026-12-19T05:00:00Z');
  assert.equal(activePriceLimits(estimate, estimate.expiresAt, saturday).sessionDate, '2026-12-21');
});

test('server issue codes map to Indonesian messages', () => {
  assert.equal(orderIssueMessage({ code: 'INVALID_PRICE_STEP', priceStep: '25.00' }), 'Harga harus kelipatan 25');
  assert.equal(
    orderIssueMessage({ code: 'PRICE_OUTSIDE_LIMIT', lowerLimit: '4280.00', upperLimit: '6420.00' }),
    'Harga harus di rentang 4.280–6.420',
  );
  for (const code of [
    'INVALID_LOT_MULTIPLE',
    'INSUFFICIENT_SHARES',
    'SERVICE_PAUSED',
    'PAPER_RUN_CLOSED',
    'ORDER_NOT_CANCELABLE',
    'INSUFFICIENT_BUYING_POWER',
    'ORDER_VALUE_TOO_LARGE',
  ]) {
    assert.notEqual(orderIssueMessage({ code }), 'Terjadi gangguan. Coba lagi.', code);
  }
});

test('server issue details (real backend shape) map to messages', () => {
  const issues = [
    {
      field: 'quantity',
      issue: 'INVALID_LOT_MULTIPLE',
      message: 'Quantity must be a multiple of 100 shares (1 lot).',
      lotSize: 100,
    },
    {
      field: 'limitPrice',
      issue: 'INVALID_PRICE_STEP',
      message: 'At this price level the price must move in steps of 25.00.',
      priceStep: '25.00',
    },
  ];
  assert.deepEqual(
    issues.map((item) => orderIssueMessage({ ...item, code: item.issue })),
    ['Jumlah harus kelipatan 1 lot (100 lembar)', 'Harga harus kelipatan 25'],
  );
});

test('remainingAfterOrder: sisa daya beli dan sisa lot, null bila tidak cukup atau belum dimuat', () => {
  const buy = { side: 'BUY', quantity: 100 };
  assert.deepEqual(remainingAfterOrder({ ...buy, buyingPower: '188687.00', reserved: '142213.50' }), { money: '46473.50' });
  assert.deepEqual(remainingAfterOrder({ ...buy, buyingPower: '100.00', reserved: '100.00' }), { money: '0.00' });
  assert.equal(remainingAfterOrder({ ...buy, buyingPower: '100.00', reserved: '142213.50' }), null);
  assert.equal(remainingAfterOrder({ ...buy, buyingPower: null, reserved: '1.00' }), null);
  const sell = { side: 'SELL', quantity: 300 };
  assert.deepEqual(remainingAfterOrder({ ...sell, sellableQuantity: 1000 }), { lots: 7 });
  assert.deepEqual(remainingAfterOrder({ ...sell, sellableQuantity: 300 }), { lots: 0 });
  assert.equal(remainingAfterOrder({ ...sell, sellableQuantity: 100 }), null);
  assert.equal(remainingAfterOrder({ ...sell, sellableQuantity: null }), null);
});

test('maxLots: beli dibatasi daya beli, jual dibatasi lembar yang bisa dijual', () => {
  assert.equal(maxLots({ side: 'BUY', priceDigits: '5600', lotSize: 100, buyingPower: '8833931.00' }), '15');
  assert.equal(maxLots({ side: 'BUY', priceDigits: '5600', lotSize: 100, buyingPower: '500000.00' }), null);
  assert.equal(maxLots({ side: 'BUY', priceDigits: '', lotSize: 100, buyingPower: '8833931.00' }), null);
  assert.equal(maxLots({ side: 'BUY', priceDigits: '50', lotSize: 100, buyingPower: '9999999999.00' }), '200000');
  assert.equal(maxLots({ side: 'SELL', priceDigits: '5600', lotSize: 100, sellableQuantity: 1250 }), '12');
  assert.equal(maxLots({ side: 'SELL', priceDigits: '5600', lotSize: 100, sellableQuantity: null }), null);
});
