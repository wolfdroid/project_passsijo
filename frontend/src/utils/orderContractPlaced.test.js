import { describe, expect, it } from 'vitest';
import { normalizePlacedOrder } from './orderContract.js';

const body = (over = {}) => ({
  orderId: 1000, accountId: 1, paperRunId: 2, instrumentId: 3, symbol: 'BNSA', side: 'BUY', orderType: 'LIMIT', quantity: 500, limitPrice: '5500.00', timeInForce: 'DAY', status: 'PENDING_ACK', version: 1,
  sessionDate: '2026-12-17', expiresAt: '2026-12-17T09:00:00Z', submittedAt: '2026-12-17T04:00:00Z', queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0,
  reservedCash: '551000.00', reservedQuantity: 0, estimatedFees: '1000.00', createdAt: '2026-12-17T04:00:00Z', ...over,
});

describe('normalizePlacedOrder: the 201 answer of POST /orders (Batch 14b)', () => {
  it('keeps the order and the four extra fields exactly as given', () => {
    expect(normalizePlacedOrder(body())).toMatchObject({ orderId: 1000, status: 'PENDING_ACK', reservedCash: '551000.00', reservedQuantity: 0, estimatedFees: '1000.00', createdAt: '2026-12-17T04:00:00Z' });
  });
  it('a SELL: estimatedFees null stays null, reservedCash "0.00" stays the amount "0.00" (null is never zero and zero is never null)', () => {
    const sell = normalizePlacedOrder(body({ side: 'SELL', reservedCash: '0.00', reservedQuantity: 500, estimatedFees: null }));
    expect(sell.estimatedFees).toBeNull();
    expect(sell.reservedCash).toBe('0.00');
    expect(sell.reservedQuantity).toBe(500);
  });
  it('a field the answer does not give is null: never zero, never a reason to doubt an order whose identity is verified', () => {
    const bare = Object.fromEntries(Object.entries(body()).filter(([field]) => !['reservedCash', 'reservedQuantity', 'estimatedFees', 'createdAt'].includes(field)));
    expect(normalizePlacedOrder(bare)).toMatchObject({ orderId: 1000, reservedCash: null, reservedQuantity: null, estimatedFees: null, createdAt: null });
  });
  it.each([
    ['reservedCash', '551000'], ['reservedCash', -5], ['reservedCash', '-1.00'], ['reservedQuantity', -1], ['reservedQuantity', 1.5], ['reservedQuantity', '5'],
    ['estimatedFees', '1000'], ['estimatedFees', 12], ['createdAt', 'yesterday'], ['createdAt', 5],
  ])('a %s that is %j is refused', (field, value) => {
    expect(() => normalizePlacedOrder(body({ [field]: value }))).toThrow(TypeError);
  });
  it.each([null, undefined, 'x', 5, []])('a body that is not an order (%j) is refused', (value) => {
    expect(() => normalizePlacedOrder(value)).toThrow(TypeError);
  });
  it('an order that is not well formed is refused (the service then treats the outcome as uncertain)', () => {
    expect(() => normalizePlacedOrder(body({ orderId: 0 }))).toThrow(TypeError);
    expect(() => normalizePlacedOrder(body({ side: 'HOLD' }))).toThrow(TypeError);
    expect(() => normalizePlacedOrder(body({ quantity: 0 }))).toThrow(TypeError);
  });
});
