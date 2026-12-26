import { describe, expect, it } from 'vitest';
import { minorToMoney, moneyToMinor } from '../utils/money.js';
import { normalizeOrderDetail } from '../utils/orderContract.js';
import { ACTIVE_RUN_ID } from './data/anchor.js';
import { cashByRun } from './data/cash.js';
import { orders } from './data/orders.js';
import { withDetail } from './orderDetail.js';
import { applyPlan, DEFAULT_ORDER_PLANS } from './orderSimulation.js';

const filled = (detail) => detail.fills.reduce((sum, fill) => sum + fill.quantity, 0);

describe('the detail of a demo order', () => {
  it('reads as the contract says for every order at every step of its plan, and the fills are as many as the order says', () => {
    for (const order of orders) {
      for (const elapsed of [0, 5_000, 6_000, 10_000]) {
        const now = applyPlan(order, DEFAULT_ORDER_PLANS[order.orderId] ?? [], elapsed);
        const detail = normalizeOrderDetail(withDetail(now));
        expect(filled(detail), `order ${order.orderId} after ${elapsed} ms`).toBe(now.filledQuantity);
        const times = detail.events.map((event) => Date.parse(event.occurredAt));
        expect(times, `order ${order.orderId} after ${elapsed} ms`).toEqual([...times].sort((a, b) => a - b));
      }
    }
  });

  it('the open orders hold together what the cash of the run says is reserved', () => {
    const held = orders.filter((order) => order.paperRunId === ACTIVE_RUN_ID).map((order) => withDetail(order).reservation).filter((reservation) => reservation.status === 'ACTIVE');
    expect(minorToMoney(held.reduce((sum, reservation) => sum + moneyToMinor(reservation.reservedCash), 0n))).toBe(cashByRun[ACTIVE_RUN_ID].reservedForBuyOrders);
  });

  it('the history of an order follows its status, also when it is cancelled before it was sent', () => {
    const types = (order) => withDetail(order).events.map((event) => event.eventType);
    const byId = (id) => orders.find((order) => order.orderId === id);
    expect(types(byId(7))).toEqual(['SUBMITTED', 'ACK', 'PARTIAL_FILL']);
    expect(types(byId(3))).toEqual(['SUBMITTED', 'ACK', 'FILL']);
    expect(types(byId(5))).toEqual(['SUBMITTED', 'REJECTED']);
    expect(types({ ...byId(10), status: 'CANCELED', cancelRequestedAt: '2026-12-10T07:06:01Z' })).toEqual(['QUEUED', 'CANCEL_REQUESTED', 'CANCEL_CONFIRMED']);
  });
});
