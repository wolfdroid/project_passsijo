import { account, accounts, findAccount } from './accounts.js';
import { ACCOUNT_ID, ACTIVE_RUN_ID, ARCHIVED_RUN_ID, MOCK_NOW, MOCK_TODAY } from './anchor.js';
import { BARS_AS_OF, TRADING_DAYS, barsByInstrument, minuteBarsByInstrument } from './bars.js';
import { feed, replies, topics } from './community.js';
import { UNAVAILABLE_FILE_DOCUMENT_ID, documents } from './documents.js';
import { cashByRun, freshCash } from './cash.js';
import { INDEX_SESSION_DATE, indices } from './indices.js';
import { notifications } from './notifications.js';
import { consents, devices, notificationPreferences } from './settings.js';
import { PRICE_STEP_RULES, findInstrument, instruments } from './instruments.js';
import { ORDER_STATUSES, findOrder, orders } from './orders.js';
import { freshPerformance, performanceByRun } from './performance.js';
import { positionsByRun } from './positions.js';
import { research } from './research.js';
import { findQuote, quotes } from './quotes.js';
import { activeRun, findRun, runs } from './runs.js';
import { user } from './users.js';
import { watchlists } from './watchlists.js';

/** The whole dataset in one place (everything is frozen). */
export {
  ACCOUNT_ID,
  ACTIVE_RUN_ID,
  ARCHIVED_RUN_ID,
  BARS_AS_OF,
  MOCK_NOW,
  MOCK_TODAY,
  ORDER_STATUSES,
  UNAVAILABLE_FILE_DOCUMENT_ID,
  TRADING_DAYS,
  account,
  accounts,
  activeRun,
  barsByInstrument,
  minuteBarsByInstrument,
  cashByRun,
  findAccount,
  findInstrument,
  findOrder,
  findQuote,
  findRun,
  freshCash,
  freshPerformance,
  documents,
  feed,
  replies,
  topics,
  INDEX_SESSION_DATE,
  indices,
  research,
  instruments,
  notifications,
  devices,
  notificationPreferences,
  consents,
  orders,
  performanceByRun,
  positionsByRun,
  quotes,
  runs,
  user,
  watchlists,
};

/**
 * One instrument for the single-instrument route: the list fields plus the two rules in force.
 *
 * The shapes are the contract's (schemas PriceStepRules and PriceLimitRule). ASUMSI: the mock limits are 5% around the
 * previous close (see priceRules.js); the figures of today are in today's bar.
 */
export function instrumentDetail(instrumentId) {
  const base = findInstrument(instrumentId);
  if (!base) return null;
  return {
    ...base,
    priceStepRules: PRICE_STEP_RULES,
    priceLimit: { method: 'PERCENT_OF_REFERENCE', parameters: { pct: 5 } },
  };
}
