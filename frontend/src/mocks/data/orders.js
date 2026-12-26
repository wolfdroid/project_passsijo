import { ACTIVE_RUN_ID, ACCOUNT_ID, ARCHIVED_RUN_ID } from './anchor.js';
import { deepFreeze } from './freeze.js';
import { findInstrument } from './instruments.js';

/**
 * Orders (GET /api/v1/orders and /api/v1/orders/{orderId}, schema Order). Only the fields of the
 * schema are present; the history, the reservation and the fills of the detail route are added in src/mocks/orderDetail.js.
 *
 * The ledger behind these orders (all amounts exact, illustrative fee of 0.15% per side):
 *
 *  Run 1 (ARCHIVED)
 *   1  BUY  PNGN 100 @ 3000.00  FILLED       cost 300,000.00 + fee 450.00 = payable 300,450.00 (settled)
 *   2  SELL PNGN 100 @ 3060.00  FILLED       proceeds 306,000.00 - fee 459.00 = 305,541.00 (settled)
 *                                               realized profit 305,541.00 - 300,450.00 = 5,091.00
 *
 *  Run 2 (ACTIVE) at the snapshot 10 Dec 2026 14.06 WIB
 *   3  BUY  BNSA 1000 @ 5000.00 FILLED       cost 5,000,000.00 + fee 7,500.00 = 5,007,500.00 (settled 4 Dec)
 *   4  BUY  BMDK  500 @ 1200.00 EXPIRED      nothing happened, nothing reserved
 *   5  BUY  TLNK  200 @  900.00 REJECTED     nothing reserved
 *   6  BUY  PNGN  100 @ 3000.00 CANCELED     reservation released
 *   7  BUY  BMDK  500 @ 1250.00 PARTIALLY_FILLED, 200 filled at 1240.00 (a better price than the limit)
 *                                               filled part: 248,000.00 + fee 372.00 = 248,372.00 (not settled yet, due 14 Dec)
 *                                               open part: 300 x 1250.00 = 375,000.00 + fee 562.50 = 375,562.50 reserved
 *   8  SELL BNSA  300 @ 5600.00 WORKING      300 shares reserved
 *   9  BUY  TLNK  100 @  900.00 PENDING_ACK  90,000.00 + fee 135.00 = 90,135.00 reserved
 *  10  BUY  PNGN  100 @ 3100.00 QUEUED       310,000.00 + fee 465.00 = 310,465.00 reserved
 *  11  BUY  BNSA  100 @ 5400.00 UNKNOWN      540,000.00 + fee 810.00 = 540,810.00 reserved (kept until reconciled)
 *
 * The cash, positions and performance datasets are derived from exactly this ledger, and the tests check it.
 *
 * ASUMSI (not in the contract): the mix of statuses is illustrative and not a realistic timeline;
 * `version` counts the events of the order; `expiresAt` is 16.00 WIB (09:00Z) of the session day;
 * the reason codes below are invented; the average fill price is not part of the Order schema.
 */

function order(fields) {
  const instrument = findInstrument(fields.instrumentId);
  return {
    orderId: fields.orderId,
    accountId: ACCOUNT_ID,
    paperRunId: fields.paperRunId,
    instrumentId: fields.instrumentId,
    symbol: instrument.symbol,
    side: fields.side,
    orderType: 'LIMIT',
    quantity: fields.quantity,
    limitPrice: fields.limitPrice,
    timeInForce: 'DAY',
    status: fields.status,
    version: fields.version,
    sessionDate: fields.sessionDate,
    expiresAt: `${fields.sessionDate}T09:00:00Z`,
    submittedAt: fields.submittedAt ?? null,
    queuedAt: fields.queuedAt ?? null,
    cancelRequestedAt: fields.cancelRequestedAt ?? null,
    terminalReasonCode: fields.terminalReasonCode ?? null,
    filledQuantity: fields.filledQuantity ?? 0,
  };
}

/** Oldest first. The route returns them newest first. */
export const orders = deepFreeze([
  order({ orderId: 1, paperRunId: ARCHIVED_RUN_ID, instrumentId: 4, side: 'BUY', quantity: 100, limitPrice: '3000.00', status: 'FILLED', version: 3, sessionDate: '2026-11-09', submittedAt: '2026-11-09T02:30:00Z', filledQuantity: 100 }),
  order({ orderId: 2, paperRunId: ARCHIVED_RUN_ID, instrumentId: 4, side: 'SELL', quantity: 100, limitPrice: '3060.00', status: 'FILLED', version: 3, sessionDate: '2026-11-24', submittedAt: '2026-11-24T03:10:00Z', filledQuantity: 100 }),
  order({ orderId: 3, paperRunId: ACTIVE_RUN_ID, instrumentId: 1, side: 'BUY', quantity: 1000, limitPrice: '5000.00', status: 'FILLED', version: 3, sessionDate: '2026-12-02', submittedAt: '2026-12-02T02:15:00Z', filledQuantity: 1000 }),
  order({ orderId: 4, paperRunId: ACTIVE_RUN_ID, instrumentId: 2, side: 'BUY', quantity: 500, limitPrice: '1200.00', status: 'EXPIRED', version: 3, sessionDate: '2026-12-03', submittedAt: '2026-12-03T03:02:00Z', terminalReasonCode: 'DAY_EXPIRED' }),
  order({ orderId: 5, paperRunId: ACTIVE_RUN_ID, instrumentId: 3, side: 'BUY', quantity: 200, limitPrice: '900.00', status: 'REJECTED', version: 2, sessionDate: '2026-12-04', submittedAt: '2026-12-04T06:40:00Z', terminalReasonCode: 'REJECTED_BY_VENUE' }),
  order({ orderId: 6, paperRunId: ACTIVE_RUN_ID, instrumentId: 4, side: 'BUY', quantity: 100, limitPrice: '3000.00', status: 'CANCELED', version: 4, sessionDate: '2026-12-07', submittedAt: '2026-12-07T02:20:00Z', cancelRequestedAt: '2026-12-07T04:00:00Z', terminalReasonCode: 'USER_CANCELED' }),
  order({ orderId: 7, paperRunId: ACTIVE_RUN_ID, instrumentId: 2, side: 'BUY', quantity: 500, limitPrice: '1250.00', status: 'PARTIALLY_FILLED', version: 4, sessionDate: '2026-12-10', submittedAt: '2026-12-10T03:00:00Z', filledQuantity: 200 }),
  order({ orderId: 8, paperRunId: ACTIVE_RUN_ID, instrumentId: 1, side: 'SELL', quantity: 300, limitPrice: '5600.00', status: 'WORKING', version: 3, sessionDate: '2026-12-10', submittedAt: '2026-12-10T04:00:00Z' }),
  order({ orderId: 9, paperRunId: ACTIVE_RUN_ID, instrumentId: 3, side: 'BUY', quantity: 100, limitPrice: '900.00', status: 'PENDING_ACK', version: 1, sessionDate: '2026-12-10', submittedAt: '2026-12-10T07:05:30Z' }),
  order({ orderId: 10, paperRunId: ACTIVE_RUN_ID, instrumentId: 4, side: 'BUY', quantity: 100, limitPrice: '3100.00', status: 'QUEUED', version: 1, sessionDate: '2026-12-11', queuedAt: '2026-12-10T07:00:00Z' }),
  order({ orderId: 11, paperRunId: ACTIVE_RUN_ID, instrumentId: 1, side: 'BUY', quantity: 100, limitPrice: '5400.00', status: 'UNKNOWN', version: 3, sessionDate: '2026-12-10', submittedAt: '2026-12-10T06:50:00Z' }),
]);

/** The fills by order id, oldest first; the later ones belong to the plans of orderSimulation.js. An order shows as many of them as its filledQuantity covers. */
export const ILLUSTRATIVE_FILLS = deepFreeze({
  1: [{ fillId: 1, quantity: 100, price: '3000.00', executedAt: '2026-11-09T02:34:00Z' }],
  2: [{ fillId: 2, quantity: 100, price: '3060.00', executedAt: '2026-11-24T03:21:00Z' }],
  3: [{ fillId: 3, quantity: 1000, price: '5000.00', executedAt: '2026-12-02T02:19:00Z' }],
  7: [
    { fillId: 4, quantity: 200, price: '1240.00', executedAt: '2026-12-10T03:12:00Z' },
    { fillId: 5, quantity: 300, price: '1250.00', executedAt: '2026-12-10T07:06:06Z' },
  ],
  8: [
    { fillId: 6, quantity: 100, price: '5600.00', executedAt: '2026-12-10T07:06:05Z' },
    { fillId: 7, quantity: 200, price: '5600.00', executedAt: '2026-12-10T07:06:10Z' },
  ],
});

export function findOrder(orderId) {
  return orders.find((item) => item.orderId === orderId) ?? null;
}

/** The order statuses the contract knows (schema Order.status). */
export const ORDER_STATUSES = Object.freeze(['QUEUED', 'PENDING_ACK', 'WORKING', 'PARTIALLY_FILLED', 'FILLED', 'CANCELED', 'REJECTED', 'EXPIRED', 'UNKNOWN']);
