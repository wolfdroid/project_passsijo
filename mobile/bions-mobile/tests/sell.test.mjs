import test from 'node:test';
import assert from 'node:assert/strict';
process.env.EXPO_PUBLIC_API_BASE_URL = 'http://api.test';
const { checkOrder, checkBuyOrder } = await import('../src/utils/orderValidation.js');
const { orderIssueMessage } = await import('../src/utils/errors.js');
const { texts } = await import('../src/i18n/texts.js');

const base = { priceDigits: '5500', lotSize: 100, stepRules: null, limits: null };

test('SELL: lots above sellable shares → INSUFFICIENT_SHARES with sellable lots', () => {
  const check = checkOrder({ ...base, side: 'SELL', lotsDigits: '11', sellableQuantity: 1000 });
  assert.deepEqual(check.lotsIssue, { code: 'INSUFFICIENT_SHARES', sellableLots: '10' });
  assert.equal(check.isValid, false);
  assert.equal(orderIssueMessage(check.lotsIssue), 'Saham yang bisa dijual hanya 10 lot');
});

test('SELL: within sellable is valid and ignores buying power', () => {
  const check = checkOrder({ ...base, side: 'SELL', lotsDigits: '10', sellableQuantity: 1000, buyingPower: '0.00' });
  assert.equal(check.isValid, true);
  assert.equal(check.value, '5500000.00');
  assert.equal(check.quantity, 1000);
});

test('SELL: nothing sellable names the hold of other orders; unknown sellable is left to the server', () => {
  const none = checkOrder({ ...base, side: 'SELL', lotsDigits: '1', sellableQuantity: 0 });
  assert.match(orderIssueMessage(none.lotsIssue), /ditahan order jual lain/);
  assert.equal(checkOrder({ ...base, side: 'SELL', lotsDigits: '99', sellableQuantity: null }).isValid, true);
});

test('BUY wrapper still checks buying power, not shares', () => {
  const check = checkBuyOrder({ ...base, lotsDigits: '2', buyingPower: '1000000.00', sellableQuantity: 0 });
  assert.equal(check.lotsIssue.code, 'INSUFFICIENT_BUYING_POWER');
});

test('side texts', () => {
  assert.equal(texts.orderTitle('SELL', 'BMDK'), 'Jual BMDK');
  assert.equal(texts.orderTitle('BUY', 'BMDK'), 'Beli BMDK');
  assert.equal(texts.orderShort('SELL', 'BMDK', '5'), 'Jual BMDK, 5 lot');
  assert.equal(texts.sellableValue('10'), '10 lot');
});
