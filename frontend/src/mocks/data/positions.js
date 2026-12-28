import { ACTIVE_RUN_ID, ARCHIVED_RUN_ID, MOCK_NOW } from './anchor.js';
import { deepFreeze } from './freeze.js';

/**
 * Positions of the two runs (GET /api/v1/accounts/{accountId}/positions, schema Position).
 * Consistent with the order ledger in orders.js; data.test.js proves it with exact BigInt arithmetic.
 */

const activeRunPositions = [
  {
    positionId: 1,
    instrumentId: 1,
    symbol: 'BNSA',
    name: 'PT Bank Nusa Sentosa Tbk (SIM)',
    totalQuantity: 1000,
    settledQuantity: 1000,
    reservedForSell: 300, // order 8
    sellableQuantity: 700,
    costBasis: '5007500.00',
    averageCost: '5007.50',
    realizedPnl: '0.00',
    asOf: MOCK_NOW,
  },
  {
    positionId: 2,
    instrumentId: 2,
    symbol: 'BMDK',
    name: 'PT Bank Mandala Kencana Tbk (SIM)',
    totalQuantity: 200, // the filled part of order 7
    settledQuantity: 0, // settles on 14 Dec 2026 (T+2), but can be sold already
    reservedForSell: 0,
    sellableQuantity: 200,
    costBasis: '248372.00',
    averageCost: '1241.86',
    realizedPnl: '0.00',
    asOf: MOCK_NOW,
  },
];

/**
 * ASUMSI: a position that was fully sold (quantity 0) is not listed. The archived run sold everything,
 * so its list is empty.
 */
export const positionsByRun = deepFreeze({
  [ARCHIVED_RUN_ID]: [],
  [ACTIVE_RUN_ID]: activeRunPositions,
});

