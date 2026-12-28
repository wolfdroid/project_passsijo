import test from 'node:test';
import assert from 'node:assert/strict';

const { refreshWait } = await import('../src/utils/refresh.js');
const { canStillChange } = await import('../src/utils/orders.js');

test('wait: 5 s, doubled per failure up to 40 s, never shorter than Retry-After', () => {
  assert.deepEqual([0, 1, 2, 3, 9].map((n) => refreshWait(n)), [5000, 10000, 20000, 40000, 40000]);
  assert.equal(refreshWait(1, 60), 60000);
  assert.equal(refreshWait(1, 2), 10000);
  assert.equal(refreshWait(0, 60), 5000);
  assert.equal(refreshWait(1, 86400), 15 * 60 * 1000);
  assert.deepEqual([0, 1, 5].map((n) => refreshWait(n, undefined, 60000)), [60000, 60000, 60000]);
});

test('an order is read again until it is finished; UNKNOWN and new statuses count as unfinished', () => {
  for (const status of ['QUEUED', 'WORKING', 'PARTIALLY_FILLED', 'UNKNOWN', 'SOMETHING_NEW']) {
    assert.equal(canStillChange({ status }), true, status);
  }
  for (const status of ['FILLED', 'CANCELED', 'REJECTED', 'EXPIRED']) {
    assert.equal(canStillChange({ status }), false, status);
  }
  assert.equal(canStillChange(null), false);
});
