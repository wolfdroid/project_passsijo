import { describe, expect, it } from 'vitest';
import { normalizeOrder, normalizeOrderDetail, normalizeOrderPage } from './orderContract.js';

const order = (over = {}) => ({
  orderId: 7, accountId: 1, paperRunId: 2, instrumentId: 2, symbol: 'BMDK', side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '1250.00', timeInForce: 'DAY', status: 'PARTIALLY_FILLED',
  version: 4, sessionDate: '2026-12-10', expiresAt: '2026-12-10T09:00:00Z', submittedAt: '2026-12-10T03:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 200, ...over,
});
const page = (over = {}) => ({ data: [order(), order({ orderId: 6 })], page: 1, pageSize: 10, total: 2, paperRunId: 2, ...over });

describe('normalizeOrder', () => {
  it('keeps the checked fields, with the price as exact money text, and the time the list shows (sent, else queued)', () => {
    const value = normalizeOrder(order());
    expect(value).toMatchObject({ orderId: 7, accountId: 1, paperRunId: 2, instrumentId: 2, symbol: 'BMDK', side: 'BUY', quantity: 500, filledQuantity: 200, limitPrice: '1250.00', status: 'PARTIALLY_FILLED', version: 4, placedAt: '2026-12-10T03:00:00Z' });
    expect(normalizeOrder(order({ submittedAt: null, queuedAt: '2026-12-10T07:00:00Z' })).placedAt).toBe('2026-12-10T07:00:00Z');
    expect(normalizeOrder(order({ submittedAt: null, queuedAt: null })).placedAt).toBeNull(); // never a made-up time
  });

  it('keeps the decimals of the price exactly (no floating point)', () => {
    expect(normalizeOrder(order({ limitPrice: '0.10' })).limitPrice).toBe('0.10');
    expect(normalizeOrder(order({ limitPrice: '123456789012.00' })).limitPrice).toBe('123456789012.00');
  });

  it('a missing filled quantity stays null (never zero); zero is zero', () => {
    expect(normalizeOrder(order({ filledQuantity: undefined })).filledQuantity).toBeNull();
    expect(normalizeOrder(order({ filledQuantity: null })).filledQuantity).toBeNull();
    expect(normalizeOrder(order({ filledQuantity: 0 })).filledQuantity).toBe(0);
    expect(normalizeOrder(order({ filledQuantity: 500 })).filledQuantity).toBe(500);
  });

  it('nullable fields stay null, and a missing version, session date or expiry is null', () => {
    const value = normalizeOrder(order({ version: undefined, sessionDate: null, expiresAt: undefined, orderType: undefined, timeInForce: null, terminalReasonCode: null }));
    expect([value.version, value.sessionDate, value.expiresAt, value.orderType, value.timeInForce, value.terminalReasonCode]).toEqual([null, null, null, null, null, null]);
  });

  it('any status text is kept as it is (the words are the presentation\'s), so one new status can not make a list unreadable', () => {
    for (const status of ['UNKNOWN', 'SETTLED_X', '__proto__', 'toString', 'constructor']) expect(normalizeOrder(order({ status })).status).toBe(status);
  });

  it.each([
    ['not an object', null],
    ['an array', []],
    ['a text order id', order({ orderId: '7' })],
    ['a zero order id', order({ orderId: 0 })],
    ['no account id', order({ accountId: undefined })],
    ['a text run id', order({ paperRunId: '2' })],
    ['no instrument id', order({ instrumentId: null })],
    ['no symbol', order({ symbol: '' })],
    ['a side that is not BUY or SELL', order({ side: 'HOLD' })],
    ['a lower case side', order({ side: 'buy' })],
    ['a zero quantity', order({ quantity: 0 })],
    ['a negative quantity', order({ quantity: -100 })],
    ['a fractional quantity', order({ quantity: 1.5 })],
    ['a text quantity', order({ quantity: '500' })],
    ['a negative filled quantity', order({ filledQuantity: -1 })],
    ['a fractional filled quantity', order({ filledQuantity: 1.5 })],
    ['a filled quantity ABOVE the quantity (a contradiction is refused, not corrected)', order({ filledQuantity: 501 })],
    ['a number price', order({ limitPrice: 1250 })],
    ['a price with one decimal', order({ limitPrice: '1250.5' })],
    ['a price with a comma', order({ limitPrice: '1.250,00' })],
    ['no price', order({ limitPrice: undefined })],
    ['no status', order({ status: undefined })],
    ['an empty status', order({ status: '' })],
    ['a number status', order({ status: 3 })],
    ['a negative version', order({ version: -1 })],
    ['a session date that is not a date', order({ sessionDate: '2026-02-30' })],
    ['a submitted time without Z', order({ submittedAt: '2026-12-10T03:00:00' })],
    ['an expiry that is not an instant', order({ expiresAt: 'soon' })],
    ['a very long symbol', order({ symbol: 'X'.repeat(41) })],
  ])('refuses %s', (_name, body) => {
    expect(() => normalizeOrder(body)).toThrow(TypeError);
  });

  it('drops what the contract does not give an order (internal keys) and the history, reservation and fills, which only the detail reads', () => {
    const value = normalizeOrder(order({ client_order_key: 'k', events: [{}], fills: [{}], reservation: { reservedCash: '1.00' } }));
    for (const key of ['client_order_key', 'events', 'fills', 'reservation']) expect(value).not.toHaveProperty(key);
  });
});

describe('normalizeOrderDetail', () => {
  const at = '2026-12-10T03:00:00Z';
  const detail = (over = {}) => order({
    reservation: { status: 'ACTIVE', reservedCash: '375562.50', reservedQuantity: 0 },
    fills: [{ fillId: 1, quantity: 200, price: '1240.00', executedAt: at }],
    events: [{ sequenceNo: 1, eventType: 'SUBMITTED', occurredAt: at, reasonCode: null }],
    ...over,
  });

  it('reads the order with what it holds, its fills and its history', () => {
    expect(normalizeOrderDetail(detail())).toMatchObject({
      orderId: order().orderId,
      reservation: { status: 'ACTIVE', reservedCash: '375562.50', reservedQuantity: 0 },
      fills: [{ fillId: 1, quantity: 200, price: '1240.00', executedAt: at }],
      events: [{ sequenceNo: 1, eventType: 'SUBMITTED', occurredAt: at }],
    });
  });

  it('keeps "not given" apart from "none"', () => {
    expect(normalizeOrderDetail(order())).toMatchObject({ reservation: undefined, fills: null, events: null });
    expect(normalizeOrderDetail(detail({ reservation: null, fills: [], events: [] }))).toMatchObject({ reservation: null, fills: [], events: [] });
  });

  it.each([
    ['a reservation status outside the contract', { reservation: { status: 'HELD', reservedCash: '1.00', reservedQuantity: 0 } }],
    ['a negative reserved amount', { reservation: { status: 'ACTIVE', reservedCash: '-1.00', reservedQuantity: 0 } }],
    ['fills that are not a list', { fills: {} }],
    ['a fill of nothing', { fills: [{ fillId: 1, quantity: 0, price: '1.00', executedAt: at }] }],
    ['a fill without a time', { fills: [{ fillId: 1, quantity: 1, price: '1.00', executedAt: null }] }],
    ['a fill listed twice', { fills: [1, 1].map((fillId) => ({ fillId, quantity: 1, price: '1.00', executedAt: at })) }],
    ['an event listed twice', { events: [1, 1].map((sequenceNo) => ({ sequenceNo, eventType: 'ACK', occurredAt: at })) }],
    ['an event without a type', { events: [{ sequenceNo: 1, occurredAt: at }] }],
  ])('refuses %s', (_name, over) => {
    expect(() => normalizeOrderDetail(detail(over))).toThrow(TypeError);
  });
});

describe('normalizeOrderPage', () => {
  it('keeps the orders in the server\'s order and the paging and run the server reports', () => {
    const answer = normalizeOrderPage(page());
    expect(answer.orders.map((item) => item.orderId)).toEqual([7, 6]);
    expect([answer.page, answer.pageSize, answer.total, answer.paperRunId]).toEqual([1, 10, 2, 2]);
  });

  it('an empty page is valid (the total tells an empty list from a page beyond the last)', () => {
    expect(normalizeOrderPage(page({ data: [], total: 0 })).orders).toEqual([]);
    expect(normalizeOrderPage(page({ data: [], page: 9, total: 25 })).total).toBe(25);
  });

  it.each([
    ['not an object', null],
    ['no list', { page: 1, pageSize: 10, total: 0, paperRunId: 2 }],
    ['page 0', page({ page: 0 })],
    ['page as text', page({ page: '1' })],
    ['pageSize 0', page({ pageSize: 0 })],
    ['pageSize above 100', page({ pageSize: 101 })],
    ['a negative total', page({ total: -1 })],
    ['a fractional total', page({ total: 1.5 })],
    ['no run', page({ paperRunId: undefined })],
    ['a text run', page({ paperRunId: '2' })],
    ['more orders than pageSize', page({ pageSize: 1 })],
    ['an order twice', page({ data: [order(), order()] })],
    ['one malformed order among good ones (the whole page is refused)', page({ data: [order(), order({ orderId: 8, quantity: -5 })] })],
  ])('refuses %s', (_name, body) => {
    expect(() => normalizeOrderPage(body)).toThrow(TypeError);
  });
});
