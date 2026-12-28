import { fingerprintOf, isPlaceOrderRequest } from '../utils/placeOrderContract.js';
import { minorToMoney, moneyToMinor } from '../utils/money.js';
import { isOnPriceStep, normalizePriceSteps, priceStepAt } from '../utils/priceSteps.js';
import { isCancelled } from './cancelledOrders.js';
import { barsByInstrument, findInstrument, instrumentDetail } from './data/index.js';
import { MOCK_NOW, MOCK_TODAY } from './data/anchor.js';
import { errorResponse, fieldIssue, jsonResponse, notFound, validationError } from './http.js';
import { applyPlan, elapsedMs } from './orderSimulation.js';
import { baseCashOf, basePositionsOf } from './runState.js';

/**
 * Orders placed against the mock API: the estimate, the placement and the stored outcomes, in memory of THIS page. Loading the page again starts from the dataset, like every other part of the mock.
 *
 * The checks, their order and their codes follow the contract (GET /orders/estimate and POST /orders). ASUMSI: the fees are the dataset's illustrative 0.15% on each side, the limits are those of today's bar, one order
 * may be worth at most 1 billion, and the mock session is always open. A placed order is acknowledged after a moment and then waits: nothing here fills it, because the mock has no matching engine.
 *
 * `trading` says whose accounts, runs and money an order is about (handlers/tradingScope.js): the demo customer's, or those of a customer who registered.
 */
const FEE_PER_TEN_THOUSAND = 15n;
const MAX_ORDER_VALUE = 100_000_000_000n; // Rp1.000.000.000,00 in sen
const FIRST_ORDER_ID = 1001;
const ACKNOWLEDGE_PLAN = Object.freeze([{ afterMs: 2_000, to: 'WORKING' }]);

let placed = []; // { order, at }
let outcomes = new Map(); // the customer's Idempotency-Key (trading.slot) -> { fingerprint, status, body }

/** Forgets every placed order (tests and the developer controls). */
export function resetOrderPlacement() {
  placed = [];
  outcomes = new Map();
}

const asShown = ({ order, at }) => applyPlan(order, ACKNOWLEDGE_PLAN, elapsedMs() - at);

/** The placed orders of a run as the API would show them now. */
export const placedOrders = (paperRunId) => placed.filter(({ order }) => order.paperRunId === paperRunId).map(asShown);
export const findPlacedOrder = (orderId) => {
  const found = placed.find(({ order }) => order.orderId === orderId);
  return found ? asShown(found) : null;
};

const costOf = (gross) => (gross * FEE_PER_TEN_THOUSAND + 5_000n) / 10_000n;
const grossOf = (order) => moneyToMinor(order.limitPrice) * BigInt(order.quantity);
const holds = (order, paperRunId) => order.paperRunId === paperRunId && !isCancelled(order.orderId); // a cancelled order holds nothing any more
const heldCash = (paperRunId) => placed.filter(({ order }) => holds(order, paperRunId) && order.side === 'BUY').reduce((sum, { order }) => sum + grossOf(order) + costOf(grossOf(order)), 0n);
const heldShares = (paperRunId, instrumentId) => placed.filter(({ order }) => holds(order, paperRunId) && order.side === 'SELL' && order.instrumentId === instrumentId).reduce((sum, { order }) => sum + order.quantity, 0);

/** `cash` of a run with what its placed BUY orders hold. */
export function withHeldCash(cash, paperRunId) {
  const held = heldCash(paperRunId);
  const less = (value) => minorToMoney(moneyToMinor(value) - held);
  return { ...cash, reservedForBuyOrders: minorToMoney(moneyToMinor(cash.reservedForBuyOrders) + held), buyingPower: less(cash.buyingPower), withdrawableCash: less(cash.withdrawableCash) };
}

/** The dataset's cash of a run with what the placed BUY orders hold. */
export const cashWithPlaced = (paperRunId) => withHeldCash(baseCashOf(paperRunId), paperRunId);

/** The dataset's positions of a run with what the placed SELL orders hold. */
export function positionsWithPlaced(paperRunId) {
  return basePositionsOf(paperRunId).map((position) => {
    const held = heldShares(paperRunId, position.instrumentId);
    return { ...position, reservedForSell: position.reservedForSell + held, sellableQuantity: position.sellableQuantity - held };
  });
}

const refusedField = (location, field, issue, message, values = {}) => ({ response: validationError([{ ...fieldIssue(location, field, issue, message), ...values }]) });
const conflict = (code, message, details) => ({ response: errorResponse({ status: 409, code, message, details }), stored: { status: 409, body: { error: { code, message, details, requestId: 'mock-stored' } } } });

/** Every check of an order, in the order of the backend. @returns {{ response: Response, stored?: object } | { estimate: object }} */
function assess(order, location, trading) {
  if (!trading.ownsAccount(order.accountId)) return { response: notFound('ACCOUNT_NOT_FOUND', 'The account was not found.') };
  const run = trading.run(order.accountId, order.paperRunId);
  if (!run) return { response: notFound('PAPER_RUN_NOT_FOUND', 'The simulation run was not found.') };
  if (run.status !== 'ACTIVE') return conflict('PAPER_RUN_CLOSED', 'This simulation run has ended.', []);
  const instrument = findInstrument(order.instrumentId);
  if (!instrument) return { response: notFound('INSTRUMENT_NOT_FOUND', 'Instrument not found.') };

  if (order.quantity % instrument.lotSize !== 0) return refusedField(location, 'quantity', 'INVALID_LOT_MULTIPLE', 'Quantity must be a multiple of the lot size.', { lotSize: instrument.lotSize });
  const steps = normalizePriceSteps(instrumentDetail(order.instrumentId).priceStepRules);
  const priceStep = priceStepAt(order.limitPrice, steps);
  if (!isOnPriceStep(order.limitPrice, steps)) return refusedField(location, 'limitPrice', 'INVALID_PRICE_STEP', 'The price is not on its price step.', { priceStep });
  const { lowerLimit, upperLimit, previousClose } = barsByInstrument[order.instrumentId].at(-1);
  const price = moneyToMinor(order.limitPrice);
  if (price < moneyToMinor(lowerLimit) || price > moneyToMinor(upperLimit)) return refusedField(location, 'limitPrice', 'PRICE_OUTSIDE_LIMIT', 'The price is outside the allowed range.', { lowerLimit, upperLimit, referencePrice: previousClose });

  const gross = grossOf(order);
  const fees = costOf(gross);
  if (gross > MAX_ORDER_VALUE) return refusedField(location, 'quantity', 'ORDER_VALUE_TOO_LARGE', 'The order is too large.', { maxOrderValue: minorToMoney(MAX_ORDER_VALUE) });
  const buy = order.side === 'BUY';
  if (buy) {
    const available = trading.cash(order.accountId, order.paperRunId).buyingPower;
    if (gross + fees > moneyToMinor(available)) return conflict('INSUFFICIENT_BUYING_POWER', 'The available virtual cash is not enough for this order.', { required: minorToMoney(gross + fees), available });
  } else {
    const available = trading.positions(order.accountId, order.paperRunId).find((item) => item.instrumentId === order.instrumentId)?.sellableQuantity ?? 0;
    if (order.quantity > available) return conflict('INSUFFICIENT_SHARES', 'You do not have enough shares to sell.', { required: order.quantity, available });
  }
  return {
    estimate: {
      accountId: order.accountId, paperRunId: order.paperRunId, instrumentId: order.instrumentId, symbol: instrument.symbol, side: order.side, orderType: 'LIMIT', quantity: order.quantity, limitPrice: order.limitPrice, timeInForce: 'DAY',
      grossValue: minorToMoney(gross), estimatedFees: minorToMoney(fees), estimatedTotal: minorToMoney(buy ? gross + fees : gross - fees),
      lotSize: instrument.lotSize, priceStep, referencePrice: previousClose, lowerLimit, upperLimit,
      firstStatus: 'PENDING_ACK', sessionDate: MOCK_TODAY, expiresAt: `${MOCK_TODAY}T09:00:00Z`, asOf: MOCK_NOW,
    },
  };
}

/** GET /orders/estimate */
export function estimateAnswer(search, trading) {
  const number = (name) => (/^[1-9]\d{0,14}$/.test(search.get(name) ?? '') ? Number(search.get(name)) : null);
  const order = { accountId: number('accountId'), paperRunId: number('paperRunId'), instrumentId: number('instrumentId'), side: search.get('side'), orderType: 'LIMIT', quantity: number('quantity'), limitPrice: search.get('limitPrice'), timeInForce: 'DAY' };
  if (!isPlaceOrderRequest(order)) return validationError([fieldIssue('query', null, 'INVALID_VALUE', 'The order fields are not valid.')]);
  const result = assess(order, 'query', trading);
  return result.response ?? jsonResponse(result.estimate);
}

/** POST /orders: the same key with the same order answers with its first outcome and makes nothing new. */
export function placeAnswer(key, order, trading) {
  if (!key) return errorResponse({ status: 400, code: 'IDEMPOTENCY_KEY_REQUIRED', message: 'Send an Idempotency-Key header (a UUID) with this request.' });
  if (!isPlaceOrderRequest(order)) return validationError([fieldIssue('body', null, 'INVALID_VALUE', 'The order is not valid.')]);
  const fingerprint = fingerprintOf(order);
  const slot = trading.slot(key);
  const earlier = outcomes.get(slot);
  if (earlier) {
    if (earlier.fingerprint !== fingerprint) return errorResponse({ status: 409, code: 'IDEMPOTENCY_KEY_REUSED', message: 'This Idempotency-Key was already used for a different request.' });
    return jsonResponse(earlier.body, { status: earlier.status, headers: { 'Idempotency-Replayed': 'true' } });
  }
  const result = assess(order, 'body', trading);
  if (result.response) {
    if (result.stored) outcomes.set(slot, { fingerprint, ...result.stored });
    return result.response;
  }
  const { estimate } = result;
  const at = elapsedMs();
  const body = {
    orderId: FIRST_ORDER_ID + placed.length, accountId: order.accountId, paperRunId: order.paperRunId, instrumentId: order.instrumentId, symbol: estimate.symbol, side: order.side, orderType: 'LIMIT', quantity: order.quantity,
    limitPrice: order.limitPrice, timeInForce: 'DAY', status: 'PENDING_ACK', version: 1, sessionDate: estimate.sessionDate, expiresAt: estimate.expiresAt, submittedAt: new Date(Date.parse(MOCK_NOW) + at).toISOString(),
    queuedAt: null, cancelRequestedAt: null, terminalReasonCode: null, filledQuantity: 0,
  };
  placed.push({ order: body, at });
  const answer = { ...body, reservedCash: order.side === 'BUY' ? estimate.estimatedTotal : '0.00', reservedQuantity: order.side === 'SELL' ? order.quantity : 0, estimatedFees: order.side === 'BUY' ? estimate.estimatedFees : null, createdAt: body.submittedAt };
  outcomes.set(slot, { fingerprint, status: 201, body: answer });
  return jsonResponse(answer, { status: 201 });
}

/** GET /requests/{key}?operation=PLACE_ORDER */
export function outcomeAnswer(key, operation, trading) {
  const found = operation === 'PLACE_ORDER' ? outcomes.get(trading.slot(key)) : null;
  if (!found) return notFound('REQUEST_NOT_FOUND', 'No finished request with this key yet.');
  const made = found.status === 201;
  return jsonResponse({ operation, idempotencyKey: key, outcome: made ? 'COMPLETED' : 'REJECTED', httpStatus: found.status, response: found.body, resourceType: made ? 'trade_order' : null, resourceKey: made ? String(found.body.orderId) : null, completedAt: MOCK_NOW });
}
