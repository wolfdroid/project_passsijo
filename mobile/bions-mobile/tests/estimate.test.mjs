import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { useAuthStore } = await import('../src/store/useAuthStore.js');
const { estimateOrder } = await import('../src/services/orderService.js');
const { isOrderRefusal, orderErrorMessage } = await import('../src/utils/errors.js');
const { averageFillPrice, fillsValue } = await import('../src/utils/orders.js');

const realFetch = globalThis.fetch;
const order = {
  accountId: 1,
  paperRunId: 2,
  instrumentId: 3,
  side: 'BUY',
  orderType: 'LIMIT',
  quantity: 800,
  limitPrice: '5425.00',
  timeInForce: 'DAY',
};
const respond = (status, body) => new Response(JSON.stringify(body), { status });
let calls;

beforeEach(() => {
  calls = [];
  useAuthStore.setState({ status: 'signedIn', accessToken: 'tok', user: { userId: 1 } });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

function fakeFetch(handler) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, body: init.body });
    return handler();
  };
}

test('estimateOrder: GET /orders/estimate with the order in the query, no body, no Idempotency-Key', async () => {
  fakeFetch(() => respond(200, { grossValue: '4340000.00', estimatedFees: '6510.00', estimatedTotal: '4346510.00' }));
  const result = await estimateOrder(order);
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.pathname, '/api/v1/orders/estimate');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].body, undefined);
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    accountId: '1',
    paperRunId: '2',
    instrumentId: '3',
    side: 'BUY',
    quantity: '800',
    limitPrice: '5425.00',
  });
  assert.equal(result.estimatedTotal, '4346510.00');
});

test('estimate refusals (400/404/409) need a change; 503 and no answer can be tried again', () => {
  assert.equal(isOrderRefusal({ status: 400 }), true);
  assert.equal(isOrderRefusal({ status: 404 }), true);
  assert.equal(isOrderRefusal({ status: 409 }), true);
  assert.equal(isOrderRefusal({ status: 503 }), false);
  assert.equal(isOrderRefusal({ status: 0, code: 'NETWORK_ERROR' }), false);
  assert.equal(isOrderRefusal(null), false);
});

test('estimate 400 details (upstream backend shape) map to messages', () => {
  const error = (issue, extra) => ({
    status: 400,
    code: 'VALIDATION_FAILED',
    details: [{ location: 'query', field: 'limitPrice', issue, message: 'English text', ...extra }],
  });
  assert.equal(orderErrorMessage(error('INVALID_PRICE_STEP', { priceStep: '25.00' })), 'Harga harus kelipatan 25');
  assert.equal(
    orderErrorMessage(error('PRICE_OUTSIDE_LIMIT', { lowerLimit: '4280.00', upperLimit: '6420.00', referencePrice: '5350.00' })),
    'Harga harus di rentang 4.280–6.420',
  );
  assert.equal(
    orderErrorMessage(error('ORDER_VALUE_TOO_LARGE', { maxOrderValue: '1000000000.00' })),
    'Nilai order melebihi batas Rp1.000.000.000,00 per order',
  );
  assert.equal(orderErrorMessage(error('INVALID_LOT_MULTIPLE', { lotSize: 100 })), 'Jumlah harus kelipatan 1 lot (100 lembar)');
  assert.match(orderErrorMessage(error('FEES_EXCEED_VALUE')), /Biaya jual/);
});

test('estimate 409 details map to messages', () => {
  assert.equal(
    orderErrorMessage({ status: 409, code: 'INSUFFICIENT_BUYING_POWER', details: { required: '5508137.50', available: '4992500.00' } }),
    'Dana yang perlu ditahan Rp5.508.137,50, termasuk biaya, melebihi daya beli Rp4.992.500,00',
  );
  assert.equal(
    orderErrorMessage({ status: 409, code: 'INSUFFICIENT_SHARES', details: { required: 500, available: 300 } }),
    'Saham yang bisa dijual hanya 3 lot',
  );
  assert.match(orderErrorMessage({ status: 409, code: 'INSUFFICIENT_SHARES', details: { required: 100, available: 0 } }), /ditahan order jual lain/);
});

test('fillsValue: average fill price from fills when the server sends no filledValue', () => {
  const fills = [
    { quantity: 100, price: '5400.00' },
    { quantity: 300, price: '5425.00' },
  ];
  assert.equal(fillsValue(fills), '2167500.00');
  assert.equal(averageFillPrice(fillsValue(fills), 400), '5418.75');
  assert.equal(fillsValue([]), null);
  assert.equal(fillsValue([{ quantity: 100, price: 'x' }]), null);
});
