import { ACCOUNT_ID, ACTIVE_RUN_ID, ARCHIVED_RUN_ID, MOCK_NOW, QUOTE_OBSERVED_AT, STARTING_CASH } from './anchor.js';
import { deepFreeze } from './freeze.js';

/**
 * Equity and profit/loss of the two runs (GET /api/v1/accounts/{accountId}/performance).
 * Consistent with cash, positions and quotes; data.test.js proves it with exact BigInt arithmetic.
 */

/**
 * totalEquity = settledCash + unsettledSellReceivables - unsettledBuyPayables + marketValue
 * netProfitLoss = totalEquity - netContributions = realizedProfitLoss + unrealizedProfitLoss
 * returnPercent is always null (the contract: "until a method ... is approved").
 */
export const performanceByRun = deepFreeze({
  [ARCHIVED_RUN_ID]: {
    accountId: ACCOUNT_ID,
    paperRunId: ARCHIVED_RUN_ID,
    currency: 'IDR',
    asOf: MOCK_NOW,
    method: 'VAL-1.0',
    valuationComplete: true,
    valuationStale: false,
    missingPriceInstrumentIds: [],
    settledCash: '10005091.00',
    unsettledSellReceivables: '0.00',
    unsettledBuyPayables: '0.00',
    marketValue: '0.00',
    totalEquity: '10005091.00',
    netContributions: STARTING_CASH,
    netProfitLoss: '5091.00',
    realizedProfitLoss: '5091.00',
    unrealizedProfitLoss: '0.00',
    carryingCost: '0.00',
    returnPercent: null,
    holdings: [],
  },
  [ACTIVE_RUN_ID]: {
    accountId: ACCOUNT_ID,
    paperRunId: ACTIVE_RUN_ID,
    currency: 'IDR',
    asOf: MOCK_NOW,
    method: 'VAL-1.0',
    valuationComplete: true,
    valuationStale: false,
    missingPriceInstrumentIds: [],
    settledCash: '4992500.00',
    unsettledSellReceivables: '0.00',
    unsettledBuyPayables: '248372.00',
    marketValue: '5750000.00', // 1000 x 5500.00 + 200 x 1250.00
    totalEquity: '10494128.00', // 4,992,500.00 + 0.00 - 248,372.00 + 5,750,000.00
    netContributions: STARTING_CASH,
    netProfitLoss: '494128.00',
    realizedProfitLoss: '0.00',
    unrealizedProfitLoss: '494128.00',
    carryingCost: '5255872.00', // ASUMSI: carryingCost is the sum of the costs of the holdings
    returnPercent: null,
    holdings: [
      {
        instrumentId: 1,
        symbol: 'BNSA',
        totalQuantity: 1000,
        settledQuantity: 1000,
        price: '5500.00',
        priceAsOf: QUOTE_OBSERVED_AT,
        isStale: false,
        marketValue: '5500000.00',
        carryingCost: '5007500.00',
        unrealizedProfitLoss: '492500.00',
      },
      {
        instrumentId: 2,
        symbol: 'BMDK',
        totalQuantity: 200,
        settledQuantity: 0,
        price: '1250.00',
        priceAsOf: QUOTE_OBSERVED_AT,
        isStale: false,
        marketValue: '250000.00',
        carryingCost: '248372.00',
        unrealizedProfitLoss: '1628.00',
      },
    ],
  },
});

/** The "empty" state of performance: a fresh run, no holdings, no profit or loss. */
export function freshPerformance(paperRunId) {
  return {
    accountId: ACCOUNT_ID,
    paperRunId,
    currency: 'IDR',
    asOf: MOCK_NOW,
    method: 'VAL-1.0',
    valuationComplete: true,
    valuationStale: false,
    missingPriceInstrumentIds: [],
    settledCash: STARTING_CASH,
    unsettledSellReceivables: '0.00',
    unsettledBuyPayables: '0.00',
    marketValue: '0.00',
    totalEquity: STARTING_CASH,
    netContributions: STARTING_CASH,
    netProfitLoss: '0.00',
    realizedProfitLoss: '0.00',
    unrealizedProfitLoss: '0.00',
    carryingCost: '0.00',
    returnPercent: null,
    holdings: [],
  };
}
